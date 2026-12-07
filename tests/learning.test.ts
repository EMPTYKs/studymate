import { describe, expect, it } from 'vitest';
import { assemblePaper, PoolEntry } from '../miniprogram/engines/assembly/paper';
import { nextReview, initialReview, isDue, isDueByDate, REVIEW_INTERVALS_DAYS } from '../miniprogram/engines/review/schedule';
import { computeMastery, detectPrerequisiteCycle, recommendLearningOrder, MIN_SAMPLES } from '../miniprogram/engines/mastery/mastery';
import { buildReport, rangeFor, customRange } from '../miniprogram/engines/report/report';
import type { Question } from '../miniprogram/core/domain/types';

function makeQuestion(id: string, overrides: Partial<Question> = {}): Question {
  return {
    id,
    revision: 1,
    subject: 'math',
    type: 'number_input',
    difficulty: 2,
    score: 5,
    knowledgePointIds: ['k1'],
    content: [{ type: 'text', value: id }],
    interaction: { type: 'number_input' },
    ...overrides,
  };
}

function pool(count: number, opts: { mistakes?: number; review?: number } = {}): PoolEntry[] {
  const entries: PoolEntry[] = [];
  for (let i = 0; i < count; i++) {
    entries.push({
      question: makeQuestion(`q${i}`),
      bankId: 'bank1',
      isMistake: i < (opts.mistakes ?? 0),
      dueForReview: i >= (opts.mistakes ?? 0) && i < (opts.mistakes ?? 0) + (opts.review ?? 0),
      lastPracticedAt: i,
    });
  }
  return entries;
}

describe('组卷', () => {
  it('按比例抽取并补齐', () => {
    const result = assemblePaper(pool(30, { mistakes: 5, review: 5 }), {
      count: 10,
      seed: 1,
      ratios: { fresh: 0.5, mistake: 0.3, review: 0.2 },
    });
    expect(result.picked).toHaveLength(10);
    expect(result.shortage).toBe(0);
    expect(result.actualMix.mistake).toBe(3);
    expect(result.actualMix.review).toBe(2);
    expect(result.actualMix.fresh).toBe(5);
  });

  it('候选不足时如实报告', () => {
    const result = assemblePaper(pool(4), { count: 10, seed: 1 });
    expect(result.picked).toHaveLength(4);
    expect(result.shortage).toBe(6);
    expect(result.warnings.join()).toContain('不足');
  });

  it('种子确定性', () => {
    const a = assemblePaper(pool(30, { mistakes: 5, review: 5 }), { count: 10, seed: 42 });
    const b = assemblePaper(pool(30, { mistakes: 5, review: 5 }), { count: 10, seed: 42 });
    expect(a.picked.map((p) => p.entry.question.id)).toEqual(b.picked.map((p) => p.entry.question.id));
  });

  it('按科目与难度过滤', () => {
    const entries = [
      ...pool(5),
      { question: makeQuestion('eng1', { subject: 'english', difficulty: 4 }), bankId: 'b2' },
      { question: makeQuestion('math4', { difficulty: 4 }), bankId: 'b2' },
    ];
    const result = assemblePaper(entries, {
      count: 10,
      seed: 1,
      subject: 'english',
    });
    expect(result.picked).toHaveLength(1);
    expect(result.picked[0].entry.question.subject).toBe('english');

    const hard = assemblePaper(entries, { count: 20, seed: 1, difficultyMin: 4 });
    expect(hard.picked.every((p) => p.entry.question.difficulty >= 4)).toBe(true);
  });

  it('排除已练题目', () => {
    const entries = pool(5);
    const result = assemblePaper(entries, {
      count: 5,
      seed: 1,
      excludeQuestionIds: ['q0', 'q1'],
    });
    expect(result.picked.map((p) => p.entry.question.id)).not.toContain('q0');
  });
});

describe('间隔复习', () => {
  const now = new Date(2026, 0, 10, 12).getTime();
  it('初始为当天到期', () => {
    const state = initialReview(now);
    expect(state.intervalDays).toBe(0);
    expect(isDue(state.dueAt, now)).toBe(true);
  });

  it('答对延长，答错缩短', () => {
    const fresh = initialReview(now);
    const first = nextReview(fresh, true, now);
    expect(first.intervalDays).toBe(REVIEW_INTERVALS_DAYS[1]);
    const second = nextReview(first, true, now);
    expect(second.intervalDays).toBe(REVIEW_INTERVALS_DAYS[2]);
    const third = nextReview(second, true, now);
    // 连续三次答对额外前进一档
    expect(third.intervalDays).toBe(REVIEW_INTERVALS_DAYS[4]);
    const wrong = nextReview(third, false, now);
    expect(wrong.intervalDays).toBe(1);
    expect(wrong.consecutiveCorrect).toBe(0);
  });

  it('间隔封顶', () => {
    let state = initialReview(now);
    for (let i = 0; i < 20; i++) state = nextReview(state, true, now);
    expect(state.intervalDays).toBe(30);
    expect(state.stepIndex).toBe(REVIEW_INTERVALS_DAYS.length - 1);
  });

  it('按自然日判断到期', () => {
    const dueSoon = new Date(2026, 0, 10, 23, 59).getTime();
    const nextMorning = new Date(2026, 0, 11, 0, 1).getTime();
    expect(isDueByDate(dueSoon, nextMorning)).toBe(true);
    expect(isDueByDate(nextMorning, dueSoon)).toBe(false);
  });
});

describe('掌握度', () => {
  it('权重计算与等级', () => {
    const record = computeMastery({
      profileId: 'p1',
      knowledgePointId: 'k1',
      subject: 'math',
      historicalCorrect: 9,
      historicalTotal: 10,
      recentCorrect: 4,
      recentTotal: 5,
      distinctQuestions: 5,
      reviewCorrect: 3,
      reviewTotal: 3,
      averageDifficulty: 3,
    });
    expect(record.sampleCount).toBe(13);
    expect(record.score).toBeGreaterThanOrEqual(85);
    expect(record.level).toBe('mastered');
    expect(record.algorithmVersion).toBeTruthy();
  });

  it('样本不足标记 insufficient 并收缩分数', () => {
    const record = computeMastery({
      profileId: 'p1',
      knowledgePointId: 'k1',
      subject: 'math',
      historicalCorrect: 1,
      historicalTotal: 1,
      recentCorrect: 1,
      recentTotal: 1,
      distinctQuestions: 1,
      reviewCorrect: 0,
      reviewTotal: 0,
      averageDifficulty: 1,
    });
    expect(record.sampleCount).toBeLessThan(MIN_SAMPLES);
    expect(record.level).toBe('insufficient');
    expect(record.score).toBeLessThan(70);
  });

  it('前置知识循环检测', () => {
    expect(
      detectPrerequisiteCycle([
        { id: 'a', prerequisiteIds: ['b'] },
        { id: 'b', prerequisiteIds: ['a'] },
      ]),
    ).not.toBeNull();
    expect(
      detectPrerequisiteCycle([
        { id: 'a' },
        { id: 'b', prerequisiteIds: ['a'] },
        { id: 'c', prerequisiteIds: ['b'] },
      ]),
    ).toBeNull();
  });

  it('拓扑推荐顺序', () => {
    const order = recommendLearningOrder([
      { id: 'c', name: 'C', prerequisiteIds: ['b'], masteryScore: 20 },
      { id: 'b', name: 'B', prerequisiteIds: ['a'], masteryScore: 40 },
      { id: 'a', name: 'A', masteryScore: 60 },
    ]);
    expect(order.indexOf('a')).toBeLessThan(order.indexOf('b'));
    expect(order.indexOf('b')).toBeLessThan(order.indexOf('c'));
  });
});

describe('学习报告', () => {
  const now = new Date(2026, 0, 10, 20).getTime();
  const session = (date: number, overrides: Partial<Parameters<typeof buildReport>[0][number]> = {}) => ({
    sessionId: 's1',
    profileId: 'p1',
    date,
    subject: 'math',
    questionCount: 10,
    gradableCount: 10,
    correctCount: 8,
    pendingManualCount: 0,
    unansweredCount: 1,
    durationMs: 5 * 60 * 1000,
    totalScore: 40,
    gradableMaxScore: 50,
    ...overrides,
  });

  it('聚合真实数据', () => {
    const range = rangeFor(7, now);
    const report = buildReport(
      [
        session(now),
        session(now - 86400000, { subject: 'english', correctCount: 5, gradableCount: 10 }),
        session(now - 8 * 86400000),
      ],
      range,
      (key) => (key === 'math' ? '数学' : '英语'),
    );
    expect(report.hasData).toBe(true);
    expect(report.totals.sessions).toBe(2);
    expect(report.totals.questions).toBe(20);
    expect(report.totals.correct).toBe(13);
    expect(report.totals.accuracy).toBe(65);
    expect(report.totals.activeDays).toBe(2);
    expect(report.subjects.map((s) => s.subject)).toEqual(['math', 'english']);
    expect(report.daily.some((d) => d.hasData)).toBe(true);
  });

  it('无数据时返回空状态而非假趋势', () => {
    const report = buildReport([], rangeFor(7, now), (k) => k);
    expect(report.hasData).toBe(false);
    expect(report.totals.questions).toBe(0);
    expect(report.suggestions[0]).toContain('还没有学习记录');
  });

  it('自定义区间过滤', () => {
    const range = customRange('2026-01-01', '2026-01-05');
    const report = buildReport(
      [session(new Date(2026, 0, 2, 10).getTime()), session(new Date(2026, 0, 9, 10).getTime())],
      range,
      (k) => k,
    );
    expect(report.totals.sessions).toBe(1);
  });

  it('待批改提示与报告重算入口', () => {
    const report = buildReport([session(now, { pendingManualCount: 2 })], rangeFor(7, now), (k) => k);
    expect(report.suggestions.join()).toContain('待家长批改');
  });
});