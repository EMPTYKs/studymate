/**
 * 精确有理数运算。小学/初中口算范围内使用整数分子分母，避免浮点相等误差。
 */

export interface Rational {
  n: number;
  d: number;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

export function makeRational(n: number, d: number): Rational | null {
  if (!Number.isFinite(n) || !Number.isFinite(d) || d === 0) return null;
  if (!Number.isSafeInteger(n) || !Number.isSafeInteger(d)) return null;
  if (!Number.isSafeInteger((n / gcd(n, d)) * (d / gcd(n, d))) && Math.abs(n / gcd(n, d)) > 1e15) {
    return null;
  }
  const sign = d < 0 ? -1 : 1;
  const g = gcd(n, d);
  return { n: (sign * n) / g, d: (sign * d) / g };
}

/**
 * 解析数值答案：整数、小数、分数（a/b）、带分数（1 1/2、1又1/2）。
 * 返回 null 表示不可解析。
 */
export function parseRational(input: string): Rational | null {
  const text = input
    .normalize('NFKC')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/又/g, ' ');
  if (!text) return null;

  // 带分数：2 1/3
  const mixed = text.match(/^([+-]?\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixed) {
    const whole = Number(mixed[1]);
    const num = Number(mixed[2]);
    const den = Number(mixed[3]);
    if (!Number.isSafeInteger(whole) || !Number.isSafeInteger(num) || !Number.isSafeInteger(den))
      return null;
    if (den === 0) return null;
    const sign = whole < 0 ? -1 : 1;
    return makeRational(whole * den + sign * num, den);
  }

  // 分数：3/4
  const fraction = text.match(/^([+-]?\d+)\s*\/\s*([+-]?\d+)$/);
  if (fraction) {
    return makeRational(Number(fraction[1]), Number(fraction[2]));
  }

  // 小数
  const decimal = text.match(/^([+-]?)(\d*)\.(\d+)$/);
  if (decimal) {
    const sign = decimal[1] === '-' ? -1 : 1;
    const intPart = decimal[2] || '0';
    const fracPart = decimal[3];
    if (fracPart.length > 12) return null;
    const den = Math.pow(10, fracPart.length);
    const num = Number(intPart) * den + Number(fracPart);
    if (!Number.isSafeInteger(num)) return null;
    return makeRational(sign * num, den);
  }

  // 整数
  if (/^[+-]?\d+$/.test(text)) {
    const n = Number(text);
    return Number.isSafeInteger(n) ? makeRational(n, 1) : null;
  }

  return null;
}

export function rationalEquals(a: Rational, b: Rational): boolean {
  return a.n * b.d === b.n * a.d;
}

export function rationalToNumber(r: Rational): number {
  return r.n / r.d;
}

export function rationalToString(r: Rational): string {
  return r.d === 1 ? String(r.n) : `${r.n}/${r.d}`;
}

/** 判断绝对值是否在安全范围内。 */
export function isSafeRational(r: Rational): boolean {
  return Number.isSafeInteger(r.n) && Number.isSafeInteger(r.d) && r.d !== 0;
}