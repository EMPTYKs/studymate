import { describe, expect, it } from 'vitest';
import { base64ToBytes, bytesToBase64, sha256Bytes, sha256Text, utf8Encode } from '../miniprogram/core/utils/sha256';
import { stableStringify, fnv1a32, textSimilarity, questionFingerprint } from '../miniprogram/core/utils/hash';
import { normalizeNumber, textMatches, toNumber } from '../miniprogram/core/utils/text';
import { makeRational, parseRational, rationalEquals, rationalToString } from '../miniprogram/engines/grading/numeric';
import { dateKey, addDays, daysBetween, recentDateKeys } from '../miniprogram/core/utils/date';
import { createRng, shuffle, randInt } from '../miniprogram/core/utils/random';

describe('sha256', () => {
  it('计算已知向量', () => {
    expect(sha256Text('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Text('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256Text('中文')).toHaveLength(64);
  });

  it('base64 往返', () => {
    const original = 'Hello 每日练!';
    const bytes = utf8Encode(original);
    const encoded = bytesToBase64(bytes);
    const decoded = base64ToBytes(encoded);
    expect(new TextDecoder().decode(decoded)).toBe(original);
    expect(sha256Bytes(decoded)).toBe(sha256Bytes(bytes));
  });

  it('拒绝非法 base64', () => {
    expect(() => base64ToBytes('abc')).toThrow();
    expect(() => base64ToBytes('中文')).toThrow();
  });
});

describe('hash utils', () => {
  it('稳定序列化忽略键顺序', () => {
    expect(stableStringify({ b: 2, a: 1 })).toBe(stableStringify({ a: 1, b: 2 }));
    expect(fnv1a32('abc')).toBe(fnv1a32('abc'));
    expect(fnv1a32('abc')).not.toBe(fnv1a32('abd'));
  });

  it('题目指纹忽略 ID 与版本', () => {
    const a = questionFingerprint({
      subject: 'math',
      type: 'single_choice',
      content: [{ id: 'x', type: 'text', value: '1+1=?' }],
      interaction: { type: 'single_choice', options: [{ id: 'o1', text: '2' }] },
    });
    const b = questionFingerprint({
      subject: 'math',
      type: 'single_choice',
      content: [{ id: 'y', type: 'text', value: '1+1=?' }],
      interaction: { type: 'single_choice', options: [{ id: 'o2', text: '2' }] },
    });
    expect(a).toBe(b);
  });

  it('文本相似度', () => {
    expect(textSimilarity('长方形周长', '长方形周长')).toBe(1);
    expect(textSimilarity('长方形周长', '正方形面积')).toBeLessThan(0.5);
  });
});

describe('text utils', () => {
  it('数值归一与解析', () => {
    expect(toNumber(' 1,234 ')).toBe(1234);
    expect(toNumber('26厘米')).toBe(26);
    expect(normalizeNumber('3.50')).toBe('3.50');
    expect(toNumber('三')).toBeNull();
    expect(toNumber('1/2')).toBeNull();
  });

  it('答案匹配支持同义与大小写', () => {
    expect(textMatches('Apple', 'apple')).toBe(true);
    expect(textMatches('APPLE', 'apple', { caseSensitive: true })).toBe(false);
    expect(textMatches('苹果', '苹果', { alternatives: ['果实'] })).toBe(true);
    expect(textMatches(' 对 ', '对')).toBe(true);
  });
});

describe('rational', () => {
  it('分数化简与等价', () => {
    const a = makeRational(2, 4);
    const b = makeRational(50, 100);
    expect(a).toEqual({ n: 1, d: 2 });
    expect(b).toEqual({ n: 1, d: 2 });
    expect(rationalEquals(a!, b!)).toBe(true);
    expect(rationalToString(a!)).toBe('1/2');
  });

  it('解析小数、分数、带分数、负数', () => {
    expect(parseRational('0.5')).toEqual({ n: 1, d: 2 });
    expect(parseRational('3/4')).toEqual({ n: 3, d: 4 });
    expect(parseRational('1 1/2')).toEqual({ n: 3, d: 2 });
    expect(parseRational('-1.25')).toEqual({ n: -5, d: 4 });
    expect(parseRational('abc')).toBeNull();
    expect(makeRational(1, 0)).toBeNull();
  });
});

describe('date & random', () => {
  it('日期键与加减', () => {
    const key = dateKey(new Date(2026, 0, 31).getTime());
    expect(key).toBe('2026-01-31');
    expect(addDays(key, 1)).toBe('2026-02-01');
    expect(daysBetween('2026-01-01', '2026-01-31')).toBe(30);
    expect(recentDateKeys(3, new Date(2026, 0, 3).getTime())).toEqual([
      '2026-01-01',
      '2026-01-02',
      '2026-01-03',
    ]);
  });

  it('种子随机可复现', () => {
    const rng1 = createRng(42);
    const rng2 = createRng(42);
    const values1 = Array.from({ length: 10 }, () => rng1());
    const values2 = Array.from({ length: 10 }, () => rng2());
    expect(values1).toEqual(values2);
    expect(new Set(values1).size).toBeGreaterThan(1);
    const rng = createRng(7);
    for (let i = 0; i < 50; i++) {
      const n = randInt(rng, 3, 9);
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(9);
    }
    const shuffled = shuffle([1, 2, 3, 4, 5, 6, 7, 8], createRng(1));
    expect(shuffled.slice().sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});