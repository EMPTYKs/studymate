import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { validateDpqb } from '../miniprogram/engines/import/dpqb';
import { gradeQuestion } from '../miniprogram/engines/grading/grade';
import { parseImportText } from '../miniprogram/engines/import/parse';

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

const context = {
  subject: 'math',
  stage: 'primary' as const,
  grade: 3,
  term: 'first' as const,
};

describe('示例文件可真实导入', () => {
  it('DPQB 示例通过校验并包含图形资产', () => {
    const raw = JSON.parse(read('fixtures/dpqb/sample_primary_math.dpqb.json'));
    const result = validateDpqb(raw);
    expect(result.issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(result.acceptedQuestionIds).toEqual(['q1', 'q2', 'q3']);
    expect(result.document.assets).toHaveLength(1);
    expect(result.document.assets[0].type).toBe('diagram');
    expect(result.document.bank.title).toContain('三年级数学');
    expect(result.document.policies.showAnswerBeforeSubmit).toBe(false);
  });

  it('标准文本示例解析并校验', () => {
    const outcome = parseImportText(read('fixtures/text/sample_chinese.txt'), {
      ...context,
      subject: 'chinese',
    });
    expect(outcome.errors.filter((e) => e.level === 'error')).toEqual([]);
    expect(outcome.raw).toBeTruthy();
    const result = validateDpqb(outcome.raw);
    expect(result.acceptedQuestionIds).toHaveLength(3);
    expect(result.document.questions.map((q) => q.type)).toEqual([
      'single_choice',
      'fill_blank',
      'true_false',
    ]);
    expect(result.document.bank.title).toBe('三年级语文小练习');
  });

  it('JSONL 示例解析并校验', () => {
    const outcome = parseImportText(read('fixtures/jsonl/sample_english.jsonl'), {
      ...context,
      subject: 'english',
    });
    expect(outcome.format).toBe('jsonl');
    expect(outcome.errors.filter((e) => e.level === 'error')).toEqual([]);
    const result = validateDpqb(outcome.raw);
    expect(result.acceptedQuestionIds).toEqual(['jl1', 'jl2']);
    expect(result.document.knowledgePoints).toHaveLength(1);
    expect(result.document.answerKeys).toHaveLength(2);
    expect(result.document.explanations).toHaveLength(2);
  });

  it('AI 回复示例（说明文字 + Markdown + 内联答案）可识别', () => {
    const text = read('fixtures/ai-reply/sample_ai_reply.txt');
    const outcome = parseImportText(text, context);
    expect(outcome.format).toBe('mixed_json');
    expect(outcome.errors.filter((e) => e.level === 'error')).toEqual([]);
    expect(outcome.notes.join()).toContain('代码块');
    const result = validateDpqb(outcome.raw);
    expect(result.acceptedQuestionIds).toEqual(['q1', 'q2']);
    expect(result.document.answerKeys).toHaveLength(2);
    expect(result.document.bank.title).toBe('AI 回复示例 · 二年级数学');
  });

  it('兼容 AI 常见答案规则/选项内容/blank 块的题库', () => {
    const raw = JSON.parse(read('fixtures/dpqb/ai_generated_quirks.dpqb.json'));
    const result = validateDpqb(raw);
    expect(result.issues.filter((i) => i.level === 'error')).toEqual([]);
    expect(result.acceptedQuestionIds).toEqual(['q1', 'q2', 'q3', 'q4']);

    const q2 = result.document.questions.find((q) => q.id === 'q2');
    expect(q2?.interaction.options?.map((o) => o.text)).toEqual(['15米', '15厘米', '2米']);
    const q3 = result.document.questions.find((q) => q.id === 'q3');
    const q3Text = q3?.content.map((b) => b.value ?? '').join('');
    expect(q3Text).toContain('（　　）');
    expect(q3?.interaction.blanks?.map((b) => b.kind)).toEqual(['number', 'number']);

    const q2Key = result.document.answerKeys.find((k) => k.questionId === 'q2');
    expect(q2Key?.answer.rule).toBe('choice');
    if (q2Key?.answer.rule === 'choice') expect(q2Key.answer.values).toEqual(['q2_opt_b']);
    const q3Key = result.document.answerKeys.find((k) => k.questionId === 'q3');
    expect(q3Key?.answer.rule).toBe('blanks');

    expect(result.issues.some((i) => i.code === 'ANSWER_RULE_COMPAT')).toBe(true);
    expect(result.issues.some((i) => i.code === 'BLANK_BLOCK_COMPAT')).toBe(true);
    expect(result.issues.some((i) => i.code === 'BLANK_KIND_DEFAULT')).toBe(true);

    // 修复后的答案键可以真实批改
    if (q2 && q2Key) {
      const grade = gradeQuestion({
        question: q2,
        answerKey: q2Key,
        response: { kind: 'choice', optionIds: ['q2_opt_b'] },
      });
      expect(grade.status).toBe('correct');
    }
    if (q3 && q3Key) {
      const grade = gradeQuestion({
        question: q3,
        answerKey: q3Key,
        response: {
          kind: 'blanks',
          values: { q3_blank_1: '24', q3_blank_2: '3' },
        },
      });
      expect(grade.status).toBe('correct');
    }
  });

  it('Schema 文件为合法 JSON', () => {
    const schema = JSON.parse(read('schemas/dpqb-3.0.schema.json'));
    expect(schema.$schema).toContain('json-schema');
    expect(schema.title).toContain('DPQB');
    expect(schema.$defs.question).toBeTruthy();
  });
});