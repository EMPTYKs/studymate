import { beforeEach, describe, expect, it } from 'vitest';
import { createMemoryStore, AppStore } from '../miniprogram/data/store';
import { EXPERIENCE_BANK_ID } from '../miniprogram/data/builtin';
import {
  startSession,
  saveResponse,
  submitSession,
  retrySession,
  pauseSession,
  resumeSession,
  accumulateTime,
  unansweredCount,
} from '../miniprogram/services/practice-service';
import { prepareImport, commitImport } from '../miniprogram/services/import-service';
import { createBackup, parseBackup, restoreBackup } from '../miniprogram/services/backup-service';
import { buildDailyTask, dailyProgress } from '../miniprogram/services/daily-service';
import { createPromptTask } from '../miniprogram/services/prompt-service';
import { profileReport, weekRange } from '../miniprogram/services/report-service';
import { loadDashboard } from '../miniprogram/services/dashboard-service';
import type { PracticeResponseValue } from '../miniprogram/core/domain/responses';

let store: AppStore;

beforeEach(async () => {
  store = createMemoryStore();
  await store.ensureInitialized();
});

async function startFromBuiltin(count = 3) {
  const profile = store.getCurrentProfile();
  expect(profile).toBeTruthy();
  const bank = await store.loadBank(EXPERIENCE_BANK_ID);
  expect(bank).toBeTruthy();
  if (!profile || !bank) throw new Error('setup failed');
  const session = await startSession(store, {
    profileId: profile.id,
    bank,
    questionIds: bank.questions.slice(0, count).map((q) => q.id),
    source: 'bank',
    seed: 1,
  });
  return { profile, bank, session };
}

function correctResponseFor(
  bank: NonNullable<Awaited<ReturnType<AppStore['loadBank']>>>,
  questionId: string,
): PracticeResponseValue {
  const question = bank.questions.find((q) => q.id === questionId);
  const key = bank.answerKeys.find((k) => k.questionId === questionId);
  if (!question || !key) throw new Error('missing question');
  const rule = key.answer;
  if (rule.rule === 'number') return { kind: 'number', value: rule.value };
  if (rule.rule === 'fraction') return { kind: 'text', value: `${rule.numerator}/${rule.denominator}` };
  if (rule.rule === 'choice') return { kind: 'choice', optionIds: rule.values };
  if (rule.rule === 'boolean') return { kind: 'boolean', value: rule.value };
  if (rule.rule === 'blanks') {
    return {
      kind: 'blanks',
      values: Object.fromEntries(rule.blanks.map((b) => [b.id, b.value])),
    };
  }
  return { kind: 'text', value: '' };
}

describe('初始化', () => {
  it('首次启动创建体验档案与内置题库', () => {
    expect(store.getProfiles()).toHaveLength(1);
    const index = store.getBankIndex();
    expect(index.length).toBeGreaterThanOrEqual(5);
    const ids = index.map((b) => b.id);
    expect(ids).toContain(EXPERIENCE_BANK_ID);
    expect(index.find((b) => b.id === EXPERIENCE_BANK_ID)?.questionCount).toBeGreaterThan(0);
  });

  it('重复初始化不会重复安装题库', async () => {
    const before = store.getBankIndex().length;
    await store.ensureInitialized();
    expect(store.getBankIndex().length).toBe(before);
  });
});

describe('首页聚合', () => {
  it('包含近 7 天记录与可执行建议', async () => {
    const data = await loadDashboard(store);
    expect(data).toBeTruthy();
    expect(data?.week).toHaveLength(7);
    expect(data?.week.filter((d) => d.today)).toHaveLength(1);
    expect(data?.suggestion.title).toBeTruthy();
    expect(['continue', 'review', 'practice', 'report']).toContain(data?.suggestion.action);
    expect(data?.daily.items.length).toBeGreaterThan(0);
  });
});

describe('练习会话闭环', () => {
  it('答题、交卷、错题与复习数据更新', async () => {
    const { profile, bank, session } = await startFromBuiltin(3);
    const ids = session.questionIds;
    expect(ids).toHaveLength(3);

    await saveResponse(store, session.id, ids[0], correctResponseFor(bank, ids[0]));
    await saveResponse(store, session.id, ids[1], { kind: 'number', value: '999' });
    // 第三题不答

    const submitted = await submitSession(store, session.id);
    expect(submitted.session.state).toBe('GRADED');
    expect(submitted.session.result).toBeTruthy();
    expect(submitted.session.result?.correctCount).toBe(1);
    expect(submitted.session.result?.gradableCount).toBe(3);
    expect(submitted.session.result?.unansweredCount).toBe(1);
    expect(submitted.session.result?.accuracy).toBeCloseTo(1 / 3, 2);

    const review = await store.loadReviewData(profile.id);
    expect(review.mistakes).toHaveLength(2);
    expect(review.schedules.length).toBe(2);
    expect(review.mistakes.every((m) => m.lastWrongAt > 0)).toBe(true);
    expect(Object.keys(review.stats).length).toBeGreaterThan(0);
    const stat = Object.values(review.stats)[0];
    expect(stat.total).toBe(3);
    expect(stat.correct).toBe(1);
    expect(review.mastery.length).toBe(1);
    expect(review.mastery[0].level).toBe('insufficient');
  });

  it('重复提交幂等，不重复计分与累计错题', async () => {
    const { profile, bank, session } = await startFromBuiltin(2);
    await saveResponse(store, session.id, session.questionIds[0], { kind: 'number', value: '999' });
    await saveResponse(store, session.id, session.questionIds[1], { kind: 'number', value: '999' });
    const first = await submitSession(store, session.id);
    const reviewAfterFirst = await store.loadReviewData(profile.id);
    const wrongCounts = reviewAfterFirst.mistakes.map((m) => m.wrongCount);

    const second = await submitSession(store, session.id);
    const reviewAfterSecond = await store.loadReviewData(profile.id);
    expect(second.session.result?.totalScore).toBe(first.session.result?.totalScore);
    expect(second.session.state).toBe(first.session.state);
    expect(reviewAfterSecond.mistakes.map((m) => m.wrongCount)).toEqual(wrongCounts);
    expect(reviewAfterSecond.schedules.length).toBe(reviewAfterFirst.schedules.length);
  });

  it('答题页面快照不包含答案键与解析', async () => {
    const { session, bank } = await startFromBuiltin(2);
    const raw = await store.loadSession(session.id);
    expect(raw).toBeTruthy();
    const sessionText = JSON.stringify(raw);
    expect(sessionText).not.toContain('answerKeys');
    expect(sessionText).not.toContain('explanations');
    // 答案键在独立文件中，只有提交时读取
    const bundle = await store.loadSessionAnswers(session.id);
    expect(bundle?.answerKeys.length).toBe(2);
    expect(bank.explanations.length).toBeGreaterThan(0);
  });

  it('标记答案可见性内容块不会进入答题快照', async () => {
    const { session } = await startFromBuiltin(1);
    const raw = await store.loadSession(session.id);
    const content = raw?.snapshots[0].content as Array<{ visibility?: string }>;
    expect(content.every((c) => c.visibility !== 'answer' && c.visibility !== 'explanation')).toBe(true);
  });

  it('暂停与恢复累计计时', async () => {
    const { session } = await startFromBuiltin(1);
    const t0 = Date.now();
    const paused = await pauseSession(store, session.id, t0 + 5000);
    expect(paused?.state).toBe('PAUSED');
    const resumed = await resumeSession(store, session.id, t0 + 10000);
    expect(resumed?.state).toBe('IN_PROGRESS');
    const timed = accumulateTime(resumed!, t0 + 13000);
    expect(timed.accumulatedMs).toBeGreaterThanOrEqual(8000);
  });

  it('交卷后不可再修改作答', async () => {
    const { session, bank } = await startFromBuiltin(1);
    await submitSession(store, session.id);
    await expect(
      saveResponse(store, session.id, session.questionIds[0], correctResponseFor(bank, session.questionIds[0])),
    ).rejects.toThrow();
  });

  it('未答题统计准确', async () => {
    const { session, bank } = await startFromBuiltin(3);
    await saveResponse(store, session.id, session.questionIds[0], correctResponseFor(bank, session.questionIds[0]));
    const raw = await store.loadSession(session.id);
    expect(unansweredCount(raw!)).toBe(2);
  });

  it('重练创建新会话且保留题目', async () => {
    const { session } = await startFromBuiltin(2);
    await submitSession(store, session.id);
    const retry = await retrySession(store, session.id);
    expect(retry.id).not.toBe(session.id);
    expect(retry.questionIds).toEqual(session.questionIds);
    expect(retry.source).toBe('review');
    expect(retry.state).toBe('IN_PROGRESS');
    expect(retry.responses).toEqual({});
  });
});

describe('每日任务', () => {
  it('根据真实会话计算进度', async () => {
    const { profile, session } = await startFromBuiltin(3);
    await submitSession(store, session.id);
    const sessionsToday = store.getTodaySessions(profile.id);
    const task = buildDailyTask({
      profile,
      plan: null,
      dueCount: 0,
      mistakeCount: 0,
      sessionsToday,
    });
    const progress = dailyProgress(task);
    expect(progress.total).toBe(10);
    expect(progress.done).toBe(3);
    expect(progress.percent).toBe(30);
  });
});

describe('导入闭环', () => {
  const text = `
# 题库：单元测试导入
1. 3 + 4 = ?
答案：7
知识点：加法
2. 下面哪个是水果？
A. 苹果
B. 桌子
答案：A
知识点：常识
`;
  it('直接导入整段 AI 回复（说明文字 + Markdown + JSON）', async () => {
    const dpqb = {
      format: 'DPQB',
      schemaVersion: '3.0.0',
      manifest: {
        packageId: 'pkg_ai_reply',
        revision: 1,
        source: 'ai_generated',
        verificationStatus: 'unverified',
      },
      bank: {
        id: 'bank_ai_reply',
        title: 'AI 回复题库',
        stage: 'primary',
        grade: 2,
        term: 'first',
        subject: 'math',
      },
      questions: [
        {
          id: 'q1',
          revision: 1,
          subject: 'math',
          type: 'number_input',
          difficulty: 1,
          score: 5,
          knowledgePointIds: [],
          content: [{ type: 'text', value: '1 + 1 = ?' }],
          interaction: { type: 'number_input' },
          answer: '2',
          explanation: '1+1=2',
        },
      ],
      knowledgePoints: [],
      policies: {},
    };
    const aiReply = `好的，以下是题目：\n\n\`\`\`json\n${JSON.stringify(dpqb, null, 2)}\n\`\`\`\n\n希望有帮助。`;
    const preview = await prepareImport(store, {
      text: aiReply,
      subject: 'math',
      stage: 'primary',
      grade: 2,
      term: 'first',
    });
    expect(preview.issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(preview.format).toBe('mixed_json');
    expect(preview.validQuestions).toBe(1);
    expect(preview.notes?.join()).toContain('代码块');
    const result = await commitImport(store, preview.taskId);
    expect(result.imported).toBe(1);
    const doc = await store.loadBank(result.bankId);
    expect(doc?.bank.title).toBe('AI 回复题库');
    expect(doc?.answerKeys[0].answer.rule).toBe('number');
  });

  it('预览 → 提交 → 题库可读', async () => {
    const preview = await prepareImport(store, {
      text,
      fileName: 'demo.txt',
      subject: 'math',
      stage: 'primary',
      grade: 2,
      term: 'first',
    });
    expect(preview.issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(preview.validQuestions).toBe(2);
    const result = await commitImport(store, preview.taskId);
    expect(result.imported).toBe(2);
    const doc = await store.loadBank(result.bankId);
    expect(doc?.questions).toHaveLength(2);
    expect(doc?.answerKeys).toHaveLength(2);
    expect(store.getBankIndex().some((b) => b.id === result.bankId)).toBe(true);
  });

  it('完全重复的导入被跳过', async () => {
    const first = await prepareImport(store, {
      text,
      subject: 'math',
      stage: 'primary',
      grade: 2,
      term: 'first',
    });
    await commitImport(store, first.taskId);
    const second = await prepareImport(store, {
      text,
      subject: 'math',
      stage: 'primary',
      grade: 2,
      term: 'first',
    });
    expect(second.acceptedQuestionIds).toHaveLength(0);
    await expect(commitImport(store, second.taskId)).rejects.toThrow();
  });
});

describe('报告', () => {
  it('报告只统计已交卷会话', async () => {
    const { profile, bank, session } = await startFromBuiltin(4);
    for (const [i, qid] of session.questionIds.entries()) {
      const response =
        i < 2
          ? correctResponseFor(bank, qid)
          : ({ kind: 'number', value: 'x' } as PracticeResponseValue);
      await saveResponse(store, session.id, qid, response);
    }
    await submitSession(store, session.id);
    const report = await profileReport(store, profile.id, weekRange());
    expect(report.hasData).toBe(true);
    expect(report.totals.questions).toBe(4);
    expect(report.totals.correct).toBe(2);
    expect(report.totals.activeDays).toBe(1);
  });
});

describe('提示词任务', () => {
  it('生成任务并保存可复制提示词', () => {
    const profile = store.getCurrentProfile();
    if (!profile) throw new Error('no profile');
    const task = createPromptTask(store, {
      profile,
      taskType: 'new_questions',
      subjectKey: 'math',
      count: 10,
      includeSpeech: false,
    });
    expect(task.id).toBeTruthy();
    expect(task.promptText).toContain('DPQB');
    expect(task.promptText).toContain('数学');
    expect(store.getPromptTasks().some((t) => t.id === task.id)).toBe(true);
  });
});

describe('备份与恢复', () => {
  const MINI_PNG =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lA1cHQAAAABJRU5ErkJggg==';

  it('备份包含资源二进制并可恢复到新设备', async () => {
    const raw = {
      format: 'DPQB',
      schemaVersion: '3.0.0',
      manifest: {
        packageId: 'pkg_asset_backup',
        revision: 1,
        source: 'user_created',
        verificationStatus: 'unverified',
      },
      bank: {
        id: 'bank_asset_backup',
        title: '资源备份测试',
        stage: 'primary',
        grade: 3,
        term: 'first',
        subject: 'math',
      },
      assets: [
        {
          id: 'img1',
          type: 'image',
          mimeType: 'image/png',
          encoding: 'base64',
          data: MINI_PNG,
          visibility: 'question',
        },
      ],
      questions: [
        {
          id: 'q1',
          revision: 1,
          subject: 'math',
          type: 'number_input',
          difficulty: 1,
          score: 5,
          knowledgePointIds: [],
          content: [
            { type: 'text', value: '看图回答' },
            { type: 'image', assetId: 'img1' },
          ],
          interaction: { type: 'number_input' },
        },
      ],
      answerKeys: [{ questionId: 'q1', revision: 1, answer: { rule: 'number', value: '1' } }],
      explanations: [{ questionId: 'q1', revision: 1, summary: '1' }],
      knowledgePoints: [],
      policies: {},
    };
    const preview = await prepareImport(store, {
      text: JSON.stringify(raw),
      subject: 'math',
      stage: 'primary',
      grade: 3,
      term: 'first',
    });
    expect(preview.issues.filter((i) => i.level === 'error')).toEqual([]);
    await commitImport(store, preview.taskId);
    const backup = await createBackup(store);
    const text = await store.readExternalFile(backup.path);
    const payload = parseBackup(text!);
    const backupBank = payload.data.banks.find((b) => b.bank.id === 'bank_asset_backup');
    const backupAsset = backupBank?.assets[0];
    expect(backupAsset?.type).toBe('image');
    if (backupAsset?.type === 'image') {
      expect(backupAsset.data?.length).toBeGreaterThan(0);
    }

    const fresh = createMemoryStore();
    await fresh.ensureInitialized();
    const result = await restoreBackup(fresh, payload);
    expect(result.addedBanks).toBeGreaterThanOrEqual(1);
    const restoredBank = await fresh.loadBank('bank_asset_backup');
    const restoredAsset = restoredBank?.assets[0];
    expect(restoredAsset?.type).toBe('image');
    if (restoredAsset?.type === 'image') {
      expect(restoredAsset.path).toBeTruthy();
      expect(await fresh.assetExists(restoredAsset.path as string)).toBe(true);
    }
  });

  it('完整备份包含题库、会话与学习记录', async () => {
    const { session } = await startFromBuiltin(2);
    await submitSession(store, session.id);
    const backup = await createBackup(store);
    expect(backup.sizeBytes).toBeGreaterThan(0);
    expect(backup.counts.banks).toBeGreaterThan(0);
    expect(backup.counts.sessions).toBe(1);
    const text = await store.readExternalFile(backup.path);
    expect(text).toBeTruthy();
    const payload = parseBackup(text!);
    expect(payload.data.sessions).toHaveLength(1);
    expect(payload.data.sessionAnswers).toHaveLength(1);
  });

  it('恢复到全新设备时补齐缺失数据', async () => {
    const { session } = await startFromBuiltin(2);
    await submitSession(store, session.id);
    const backup = await createBackup(store);
    const text = await store.readExternalFile(backup.path);
    const payload = parseBackup(text!);

    const fresh = createMemoryStore();
    await fresh.ensureInitialized();
    const beforeBanks = fresh.getBankIndex().length;
    const result = await restoreBackup(fresh, payload);
    expect(result.addedProfiles).toBeGreaterThanOrEqual(1);
    expect(result.addedSessions).toBeGreaterThanOrEqual(1);
    expect(fresh.getBankIndex().length).toBeGreaterThanOrEqual(beforeBanks);
    const restored = await fresh.loadSession(session.id);
    expect(restored?.state).toBe('GRADED');
  });

  it('拒绝非法备份文件', () => {
    expect(() => parseBackup('{}')).toThrow();
    expect(() => parseBackup('not json')).toThrow();
  });
});