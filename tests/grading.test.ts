import { describe, expect, it } from 'vitest';
import { gradeQuestion, summarizeGrades, GRADING_ALGORITHM_VERSION } from '../miniprogram/engines/grading/grade';
import type { AnswerKey, Question } from '../miniprogram/core/domain/types';
import type { PracticeResponseValue } from '../miniprogram/core/domain/responses';

function q(partial: Partial<Question> = {}): Question {
  return {
    id: 'q1',
    revision: 1,
    subject: 'math',
    type: 'number_input',
    difficulty: 2,
    score: 5,
    knowledgePointIds: ['k1'],
    content: [{ type: 'text', value: '3+5=?' }],
    interaction: { type: 'number_input' },
    ...partial,
  } as Question;
}

function key(answer: AnswerKey['answer'], id = 'q1', revision = 1): AnswerKey {
  return { questionId: id, revision, answer };
}

function grade(question: Question, answer: AnswerKey | undefined, response?: PracticeResponseValue) {
  return gradeQuestion({ question, answerKey: answer, response });
}

describe('批改：选择题', () => {
  const question = q({
    type: 'single_choice',
    interaction: { type: 'single_choice', options: [{ id: 'A', text: '7' }, { id: 'B', text: '8' }] },
  });
  it('正确与错误', () => {
    const answer = key({ rule: 'choice', values: ['B'] });
    expect(grade(question, answer, { kind: 'choice', optionIds: ['B'] }).status).toBe('correct');
    expect(grade(question, answer, { kind: 'choice', optionIds: ['A'] }).status).toBe('incorrect');
  });

  it('未作答', () => {
    const result = grade(question, key({ rule: 'choice', values: ['B'] }), { kind: 'choice', optionIds: [] });
    expect(result.status).toBe('unanswered');
    expect(result.scoreEarned).toBe(0);
  });

  it('多选题按选项给部分分', () => {
    const multi = q({
      type: 'multiple_choice',
      score: 10,
      interaction: {
        type: 'multiple_choice',
        options: [{ id: 'A', text: '1' }, { id: 'B', text: '2' }, { id: 'C', text: '3' }],
      },
    });
    const answer = key({ rule: 'choice', values: ['A', 'B'], partialCredit: 'per_option' });
    const full = grade(multi, answer, { kind: 'choice', optionIds: ['A', 'B'] });
    expect(full.status).toBe('correct');
    const partial = grade(multi, answer, { kind: 'choice', optionIds: ['A'] });
    expect(partial.status).toBe('partial');
    expect(partial.scoreEarned).toBe(5);
    const wrong = grade(multi, answer, { kind: 'choice', optionIds: ['A', 'C'] });
    expect(wrong.status).toBe('incorrect');
    expect(wrong.scoreEarned).toBe(0);
  });

  it('题型与作答类型不匹配为 invalid', () => {
    const result = grade(question, key({ rule: 'choice', values: ['B'] }), {
      kind: 'number',
      value: '8',
    });
    expect(result.status).toBe('invalid');
  });
});

describe('批改：数值与分数', () => {
  it('精确数值与容差', () => {
    const question = q();
    const answer = key({ rule: 'number', value: '8', tolerance: 0 });
    expect(grade(question, answer, { kind: 'number', value: '8' }).status).toBe('correct');
    expect(grade(question, answer, { kind: 'number', value: '8.0' }).status).toBe('correct');
    expect(grade(question, answer, { kind: 'number', value: ' 8 ' }).status).toBe('correct');
    expect(grade(question, answer, { kind: 'number', value: '9' }).status).toBe('incorrect');
    const tolerant = key({ rule: 'number', value: '3.14', tolerance: 0.01 });
    expect(grade(question, tolerant, { kind: 'number', value: '3.145' }).status).toBe('correct');
    expect(grade(question, tolerant, { kind: 'number', value: '3.2' }).status).toBe('incorrect');
  });

  it('非法数值判错而非崩溃', () => {
    const result = grade(q(), key({ rule: 'number', value: '8' }), { kind: 'text', value: '八' });
    expect(result.status).toBe('incorrect');
  });

  it('分数等价与未约分', () => {
    const question = q({ type: 'fraction_input', interaction: { type: 'fraction_input' } });
    const answer = key({ rule: 'fraction', numerator: 1, denominator: 2, allowEquivalent: true });
    expect(grade(question, answer, { kind: 'text', value: '2/4' }).status).toBe('correct');
    expect(grade(question, answer, { kind: 'text', value: '0.5' }).status).toBe('correct');
    const strict = key({ rule: 'fraction', numerator: 1, denominator: 2, allowEquivalent: false });
    expect(grade(question, strict, { kind: 'text', value: '2/4' }).status).toBe('incorrect');
  });
});

describe('批改：判断与填空', () => {
  it('判断题', () => {
    const question = q({ type: 'true_false', interaction: { type: 'true_false' } });
    const answer = key({ rule: 'boolean', value: true });
    expect(grade(question, answer, { kind: 'boolean', value: true }).status).toBe('correct');
    expect(grade(question, answer, { kind: 'boolean', value: false }).status).toBe('incorrect');
  });

  it('多空填空部分分与空白空位', () => {
    const question = q({
      type: 'fill_blank',
      score: 10,
      interaction: {
        type: 'fill_blank',
        blanks: [
          { id: 'b1', kind: 'text' },
          { id: 'b2', kind: 'text' },
        ],
      },
    });
    const answer = key({
      rule: 'blanks',
      blanks: [
        { id: 'b1', rule: 'text', value: '苹果' },
        { id: 'b2', rule: 'text', value: '香蕉' },
      ],
    });
    const full = grade(question, answer, { kind: 'blanks', values: { b1: '苹果', b2: '香蕉' } });
    expect(full.status).toBe('correct');
    expect(full.scoreEarned).toBe(10);
    const partial = grade(question, answer, { kind: 'blanks', values: { b1: '苹果', b2: '梨' } });
    expect(partial.status).toBe('partial');
    expect(partial.scoreEarned).toBe(5);
    expect(partial.blankResults?.filter((b) => b.correct)).toHaveLength(1);
    const blank = grade(question, answer, { kind: 'blanks', values: { b1: '', b2: '' } });
    expect(blank.status).toBe('unanswered');
  });
});

describe('批改：排序、匹配、人工与缺答案', () => {
  it('排序与匹配', () => {
    const ordering = q({ type: 'ordering', interaction: { type: 'ordering', items: ['a', 'b', 'c'] } });
    const orderingKey = key({ rule: 'ordering', values: ['b', 'c', 'a'] });
    expect(grade(ordering, orderingKey, { kind: 'ordering', values: ['b', 'c', 'a'] }).status).toBe('correct');
    expect(grade(ordering, orderingKey, { kind: 'ordering', values: ['a', 'b', 'c'] }).status).toBe('incorrect');

    const matching = q({ type: 'matching', interaction: { type: 'matching' } });
    const matchingKey = key({
      rule: 'matching',
      pairs: [{ left: 'L1', right: 'R1' }, { left: 'L2', right: 'R2' }],
    });
    expect(
      grade(matching, matchingKey, {
        kind: 'matching',
        pairs: [{ left: 'L1', right: 'R1' }, { left: 'L2', right: 'R2' }],
      }).status,
    ).toBe('correct');
    expect(
      grade(matching, matchingKey, {
        kind: 'matching',
        pairs: [{ left: 'L1', right: 'R2' }, { left: 'L2', right: 'R1' }],
      }).status,
    ).toBe('incorrect');
  });

  it('主观题与缺答案键进入人工批改', () => {
    const essay = q({ type: 'essay', interaction: { type: 'essay', multiline: true } });
    expect(grade(essay, key({ rule: 'manual' }), { kind: 'free_text', value: '作文' }).status).toBe(
      'pending_manual',
    );
    expect(grade(q(), undefined, { kind: 'number', value: '8' }).status).toBe('pending_manual');
    expect(grade(q(), key({ rule: 'manual' }), { kind: 'number', value: '8' }).status).toBe(
      'pending_manual',
    );
  });

  it('答案键版本不一致判为 invalid', () => {
    const result = grade(q({ revision: 2 }), key({ rule: 'number', value: '8' }, 'q1', 1), {
      kind: 'number',
      value: '8',
    });
    expect(result.status).toBe('invalid');
  });
});

describe('汇总', () => {
  it('正确率不含待批改与无效题', () => {
    const question = q();
    const answer = key({ rule: 'number', value: '8' });
    const grades = [
      grade(question, answer, { kind: 'number', value: '8' }),
      grade(question, answer, { kind: 'number', value: '9' }),
      grade(question, answer, { kind: 'number', value: '' }),
      gradeQuestion({ question: q({ id: 'q2', type: 'essay', score: 10 }), answerKey: key({ rule: 'manual' }, 'q2'), response: { kind: 'free_text', value: 'x' } }),
    ];
    const summary = summarizeGrades(grades, Date.now());
    expect(summary.maxScore).toBe(25);
    expect(summary.pendingManualCount).toBe(1);
    expect(summary.correctCount).toBe(1);
    expect(summary.gradableCount).toBe(3);
    expect(summary.unansweredCount).toBe(1);
    expect(summary.accuracy).toBeCloseTo(1 / 3, 3);
    expect(GRADING_ALGORITHM_VERSION).toBeTruthy();
  });
});