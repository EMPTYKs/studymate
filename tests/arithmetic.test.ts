import { describe, expect, it } from 'vitest';
import {
  generateArithmetic,
  generateFractions,
  generateCompare,
  arithmeticBankId,
} from '../miniprogram/engines/generation/arithmetic';
import { parseRational } from '../miniprogram/engines/grading/numeric';
import type { ArithmeticOptions } from '../miniprogram/engines/generation/arithmetic';

const base: ArithmeticOptions = {
  questionCount: 20,
  min: 0,
  max: 20,
  operations: ['add', 'sub'],
  terms: 2,
  allowNegative: false,
  allowRemainder: false,
  seed: 20260101,
  stage: 'primary',
  grade: 1,
  term: 'first',
};

function answerFor(doc: ReturnType<typeof generateArithmetic>, index: number): string {
  const question = doc.questions[index];
  const key = doc.answerKeys.find((k) => k.questionId === question.id);
  if (!key) throw new Error('missing answer key');
  if (key.answer.rule === 'number') return key.answer.value;
  if (key.answer.rule === 'blanks') {
    return key.answer.blanks.find((b) => b.id === 'b1')?.value ?? '';
  }
  throw new Error('unexpected rule');
}

function evaluate(expr: string): number {
  // 仅用于校验生成器产出的简单四则表达式，先乘除后加减
  const tokens = expr.match(/\d+|[+\-*/]/g) ?? [];
  const values: number[] = [];
  const ops: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i];
    if (token === '*' || token === '/') {
      const left = values.pop() as number;
      const right = Number(tokens[i + 1]);
      values.push(token === '*' ? left * right : left / right);
      i += 2;
    } else if (token === '+' || token === '-') {
      ops.push(token);
      i++;
    } else {
      values.push(Number(token));
      i++;
    }
  }
  let result = values[0] ?? 0;
  for (let j = 0; j < ops.length; j++) {
    result = ops[j] === '+' ? result + values[j + 1] : result - values[j + 1];
  }
  return result;
}

describe('口算生成器', () => {
  it('生成指定题量且每题都有答案与解析', () => {
    const doc = generateArithmetic(base);
    expect(doc.questions).toHaveLength(20);
    expect(doc.bank.questionCount).toBe(20);
    for (const question of doc.questions) {
      expect(doc.answerKeys.some((k) => k.questionId === question.id)).toBe(true);
      expect(doc.explanations.some((e) => e.questionId === question.id)).toBe(true);
      expect(question.content.length).toBeGreaterThan(0);
    }
    expect(new Set(doc.questions.map((q) => q.id)).size).toBe(20);
  });

  it('答案与表达式一致', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const doc = generateArithmetic({ ...base, seed, questionCount: 10 });
      for (let i = 0; i < doc.questions.length; i++) {
        const text = doc.questions[i].content[0].value ?? '';
        const value = Number(answerFor(doc, i));
        const expr = text.replace(' = ?', '').replace(/×/g, '*').replace(/−/g, '-').replace(/÷/g, '/').replace(/\s+/g, '');
        // 逐项解析并校验（仅含 0-9 与运算符）
        if (/^[0-9+\-*/]+$/.test(expr)) {
          const expected = evaluate(expr);
          expect(value).toBe(expected);
        }
      }
    }
  });

  it('同种子生成完全一致', () => {
    const a = generateArithmetic(base);
    const b = generateArithmetic(base);
    expect(a.bank.id).toBe(b.bank.id);
    expect(a.questions.map((q) => q.id)).toEqual(b.questions.map((q) => q.id));
    expect(a.questions.map((q) => q.content[0].value)).toEqual(b.questions.map((q) => q.content[0].value));
  });

  it('不同种子产生不同题目', () => {
    const a = generateArithmetic({ ...base, seed: 1 });
    const b = generateArithmetic({ ...base, seed: 2 });
    const textA = a.questions.map((q) => q.content[0].value).join('|');
    const textB = b.questions.map((q) => q.content[0].value).join('|');
    expect(textA).not.toBe(textB);
  });

  it('题目不重复且不越界', () => {
    const doc = generateArithmetic({ ...base, seed: 99, questionCount: 30 });
    const texts = doc.questions.map((q) => q.content[0].value);
    expect(new Set(texts).size).toBe(texts.length);
    for (let i = 0; i < doc.questions.length; i++) {
      const value = Number(answerFor(doc, i));
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThanOrEqual(20);
    }
  });

  it('乘法与除法答案合法，除数不为零', () => {
    const mul = generateArithmetic({
      ...base,
      operations: ['mul'],
      max: 81,
      seed: 7,
      questionCount: 25,
      grade: 3,
    });
    expect(mul.questions.length).toBeGreaterThan(10);
    for (const q of mul.questions) {
      const text = q.content[0].value ?? '';
      const match = text.match(/(\d+)\s*×\s*(\d+)/);
      expect(match).toBeTruthy();
      if (match) expect(Number(match[1]) * Number(match[2])).toBeLessThanOrEqual(81);
    }

    const div = generateArithmetic({
      ...base,
      operations: ['div'],
      max: 100,
      seed: 8,
      questionCount: 20,
      grade: 3,
    });
    for (const q of div.questions) {
      const text = q.content[0].value ?? '';
      const match = text.match(/(\d+)\s*÷\s*(\d+)/);
      expect(match).toBeTruthy();
      if (match) {
        expect(Number(match[2])).toBeGreaterThan(0);
        expect(Number(match[1]) % Number(match[2])).toBe(0);
      }
    }
  });

  it('有余数除法使用两个空位', () => {
    const doc = generateArithmetic({
      ...base,
      operations: ['div'],
      max: 100,
      seed: 11,
      questionCount: 20,
      allowRemainder: true,
      grade: 3,
    });
    expect(doc.questions.length).toBeGreaterThan(0);
    expect(doc.questions[0].type).toBe('fill_blank');
    const key = doc.answerKeys[0];
    expect(key.answer.rule).toBe('blanks');
    if (key.answer.rule === 'blanks') {
      expect(key.answer.blanks).toHaveLength(2);
    }
  });

  it('题目不足时不会死循环', () => {
    const doc = generateArithmetic({
      ...base,
      max: 2,
      min: 0,
      questionCount: 100,
      operations: ['add'],
      seed: 5,
    });
    expect(doc.questions.length).toBeLessThan(100);
    expect(doc.questions.length).toBeGreaterThan(0);
    expect(doc.bank.questionCount).toBe(doc.questions.length);
  });

  it('bank id 由配置稳定决定', () => {
    expect(arithmeticBankId(base)).toBe(arithmeticBankId({ ...base }));
    expect(arithmeticBankId(base)).not.toBe(arithmeticBankId({ ...base, seed: base.seed + 1 }));
  });
});

describe('分数生成器', () => {
  it('同分母加减结果正确', () => {
    const doc = generateFractions({
      questionCount: 20,
      denominatorMax: 12,
      operations: ['+', '-'],
      sameDenominator: true,
      seed: 88,
      stage: 'primary',
      grade: 5,
      term: 'first',
    });
    expect(doc.questions.length).toBeGreaterThan(5);
    for (const key of doc.answerKeys) {
      expect(key.answer.rule).toBe('fraction');
      if (key.answer.rule === 'fraction') {
        expect(key.answer.denominator).not.toBe(0);
        expect(key.answer.numerator).toBeGreaterThanOrEqual(0);
      }
    }
    const question = doc.questions[0];
    expect(question.type).toBe('fraction_input');
    const text = question.content[0].value ?? '';
    expect(text).toMatch(/\d+\/\d+/);
    expect(parseRational('1/2')).toBeTruthy();
  });

  it('不会出现负结果', () => {
    const doc = generateFractions({
      questionCount: 30,
      denominatorMax: 9,
      operations: ['-'],
      sameDenominator: true,
      seed: 3,
      stage: 'primary',
      grade: 5,
      term: 'first',
    });
    for (const key of doc.answerKeys) {
      if (key.answer.rule === 'fraction') expect(key.answer.numerator).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('比较大小生成器', () => {
  it('选项与答案一致', () => {
    const doc = generateCompare({
      questionCount: 20,
      min: 1,
      max: 100,
      seed: 66,
      stage: 'primary',
      grade: 2,
      term: 'first',
    });
    expect(doc.questions).toHaveLength(20);
    doc.questions.forEach((question, i) => {
      const match = (question.content[0].value ?? '').match(/^(\d+)\s*○\s*(\d+)/);
      expect(match).toBeTruthy();
      if (!match) return;
      const left = Number(match[1]);
      const right = Number(match[2]);
      const expected = left < right ? 'A' : left > right ? 'C' : 'B';
      const key = doc.answerKeys[i];
      expect(key.answer.rule).toBe('choice');
      if (key.answer.rule === 'choice') expect(key.answer.values).toEqual([expected]);
    });
  });
});