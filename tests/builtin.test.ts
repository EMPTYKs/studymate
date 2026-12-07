import { describe, expect, it } from 'vitest';
import { getBuiltinBanks, BUILTIN_VERSION } from '../miniprogram/data/builtin';
import { gradeQuestion } from '../miniprogram/engines/grading/grade';
import type { PracticeResponseValue } from '../miniprogram/core/domain/responses';
import { blocksToPlainText } from '../miniprogram/core/utils/text';

function correctResponse(rule: NonNullable<ReturnType<typeof getBuiltinBanks>[number]['answerKeys'][number]>['answer']): PracticeResponseValue {
  switch (rule.rule) {
    case 'number':
      return { kind: 'number', value: rule.value };
    case 'fraction':
      return { kind: 'text', value: `${rule.numerator}/${rule.denominator}` };
    case 'choice':
      return { kind: 'choice', optionIds: rule.values };
    case 'boolean':
      return { kind: 'boolean', value: rule.value };
    case 'blanks':
      return { kind: 'blanks', values: Object.fromEntries(rule.blanks.map((b) => [b.id, b.value])) };
    case 'ordering':
      return { kind: 'ordering', values: rule.values };
    case 'matching':
      return { kind: 'matching', pairs: rule.pairs };
    default:
      return { kind: 'free_text', value: '参考答案' };
  }
}

describe('内置题库', () => {
  const banks = getBuiltinBanks();

  it('包含五个学段/科目题库', () => {
    expect(BUILTIN_VERSION).toBeGreaterThan(0);
    expect(banks.length).toBe(5);
    const ids = banks.map((b) => b.bank.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('builtin_math_g2_add_sub');
    expect(ids).toContain('builtin_kindergarten_cognition');
    expect(ids).toContain('builtin_math_g7_rational');
  });

  it('每个题库元数据一致', () => {
    for (const doc of banks) {
      expect(doc.bank.questionCount).toBe(doc.questions.length);
      expect(doc.questions.length).toBeGreaterThan(0);
      expect(doc.policies.showAnswerBeforeSubmit).toBe(false);
      expect(doc.policies.gradingMode).toBe('final_submit');
      expect(doc.bank.verificationStatus).toBe('verified');
    }
  });

  it('题目、答案、解析引用完整且 ID 唯一', () => {
    for (const doc of banks) {
      const qids = new Set<string>();
      const kpIds = new Set(doc.knowledgePoints.map((k) => k.id));
      for (const q of doc.questions) {
        expect(qids.has(q.id)).toBe(false);
        qids.add(q.id);
        expect(q.content.length).toBeGreaterThan(0);
        expect(blocksToPlainText(q.content).trim().length).toBeGreaterThan(0);
        expect(q.knowledgePointIds.length).toBeGreaterThan(0);
        for (const kp of q.knowledgePointIds) {
          expect(kpIds.has(kp)).toBe(true);
        }
        const key = doc.answerKeys.find((k) => k.questionId === q.id);
        expect(key).toBeTruthy();
        expect(key?.revision).toBe(q.revision);
        const explanation = doc.explanations.find((e) => e.questionId === q.id);
        expect(explanation).toBeTruthy();
        expect((explanation?.summary ?? '').trim().length).toBeGreaterThan(0);
        expect(q.verificationStatus).toBe('verified');
        expect(q.score).toBeGreaterThan(0);
      }
      expect(new Set(doc.answerKeys.map((k) => k.questionId)).size).toBe(doc.questions.length);
    }
  });

  it('标答可以批改为正确（自检答案键与题型匹配）', () => {
    for (const doc of banks) {
      for (const q of doc.questions) {
        const key = doc.answerKeys.find((k) => k.questionId === q.id);
        if (!key) continue;
        const response = correctResponse(key.answer);
        const grade = gradeQuestion({ question: q, answerKey: key, response });
        if (grade.status !== 'correct') {
          console.error('内置题批改失败', doc.bank.id, q.id, grade.status, JSON.stringify(key.answer));
        }
        expect(grade.status).toBe('correct');
        expect(grade.scoreEarned).toBe(q.score);
      }
    }
  });

  it('选择题答案引用现有选项', () => {
    for (const doc of banks) {
      for (const q of doc.questions) {
        if (q.type !== 'single_choice' && q.type !== 'multiple_choice') continue;
        const key = doc.answerKeys.find((k) => k.questionId === q.id);
        if (!key || key.answer.rule !== 'choice') continue;
        const optionIds = new Set((q.interaction.options ?? []).map((o) => o.id));
        for (const value of key.answer.values) {
          expect(optionIds.has(value)).toBe(true);
        }
      }
    }
  });

  it('题目不重复（同题库内）', () => {
    for (const doc of banks) {
      const texts = doc.questions.map((q) => blocksToPlainText(q.content));
      expect(new Set(texts).size).toBe(texts.length);
    }
  });
});