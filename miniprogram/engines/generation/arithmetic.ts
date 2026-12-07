/**
 * 本地确定性数学题生成器：口算四则、分数、比较大小。
 * 使用种子随机数保证可复现；答案由算法精确计算，不依赖浮点相等。
 */
import type {
  AnswerKey,
  BankPolicies,
  Explanation,
  KnowledgePoint,
  Question,
  QuestionBank,
  Stage,
  Term,
  Difficulty,
} from '../../core/domain/types';
import type { BankDocument } from '../../core/domain/types';
import { deterministicId } from '../../core/utils/ids';
import { createRng, randInt, shuffle } from '../../core/utils/random';
import { fnv1a32, stableStringify } from '../../core/utils/hash';
import { makeRational, rationalToString, Rational } from '../grading/numeric';

export type ArithmeticOp = 'add' | 'sub' | 'mul' | 'div';

export interface ArithmeticOptions {
  questionCount: number;
  /** 操作数范围 [min, max]；加法/减法以 max 作为结果上限之一 */
  min: number;
  max: number;
  operations: ArithmeticOp[];
  terms: 2 | 3;
  allowNegative: boolean;
  /** true 只出进位题，false 只出不进位题，undefined 不限 */
  carry?: boolean;
  borrow?: boolean;
  allowRemainder: boolean;
  seed: number;
  stage: Stage;
  grade: number;
  term: Term;
  scorePerQuestion?: number;
  difficulty?: Difficulty;
  title?: string;
}

const OP_SYMBOL: Record<ArithmeticOp, string> = {
  add: '+',
  sub: '−',
  mul: '×',
  div: '÷',
};

const OP_NAME: Record<ArithmeticOp, string> = {
  add: '加法',
  sub: '减法',
  mul: '乘法',
  div: '除法',
};

function digitCarry(a: number, b: number): boolean {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (x > 0 || y > 0) {
    if ((x % 10) + (y % 10) >= 10) return true;
    x = Math.floor(x / 10);
    y = Math.floor(y / 10);
  }
  return false;
}

function digitBorrow(a: number, b: number): boolean {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y > 0) {
    if (x % 10 < y % 10) return true;
    x = Math.floor(x / 10);
    y = Math.floor(y / 10);
  }
  return false;
}

interface ExpressionResult {
  text: string;
  value: number;
  hasRemainder: boolean;
}

function buildExpression(
  rng: () => number,
  options: ArithmeticOptions,
): { text: string; value: number; hasRemainder: boolean } | null {
  const { min, max, operations, terms, allowNegative, allowRemainder } = options;
  const op = operations[Math.floor(rng() * operations.length)];
  const lo = Math.max(0, min);

  if (terms === 3) {
    // 三项混合：仅加减，保证每步在范围内
    const ops: ArithmeticOp[] = [];
    for (let i = 0; i < 2; i++) {
      const pool = operations.filter((o) => o === 'add' || o === 'sub');
      ops.push(pool.length ? pool[Math.floor(rng() * pool.length)] : 'add');
    }
    const first = randInt(rng, lo, Math.max(lo, max));
    let value = first;
    const parts: string[] = [String(first)];
    for (const current of ops) {
      if (current === 'add') {
        const upper = Math.max(lo, max - value);
        if (upper < lo) return null;
        const b = randInt(rng, lo, upper);
        if (options.carry !== undefined && digitCarry(value, b) !== options.carry) return null;
        value += b;
        parts.push('+', String(b));
      } else {
        const lower = allowNegative ? -max : lo;
        const upper = allowNegative ? max : value;
        if (upper < lower) return null;
        const b = randInt(rng, Math.min(lower, upper), upper);
        if (options.borrow !== undefined && digitBorrow(value, b) !== options.borrow) return null;
        value -= b;
        parts.push('−', String(b));
      }
    }
    return { text: parts.join(' ') + ' = ?', value, hasRemainder: false };
  }

  if (op === 'add') {
    const a = randInt(rng, lo, Math.max(lo, max));
    const b = randInt(rng, lo, Math.max(lo, max - a));
    if (options.carry !== undefined && digitCarry(a, b) !== options.carry) return null;
    return { text: `${a} + ${b} = ?`, value: a + b, hasRemainder: false };
  }
  if (op === 'sub') {
    let a = randInt(rng, lo, Math.max(lo, max));
    let b = randInt(rng, allowNegative ? -max : lo, allowNegative ? max : a);
    if (!allowNegative && a < b) {
      const t = a;
      a = b;
      b = t;
    }
    if (options.borrow !== undefined && digitBorrow(a, b) !== options.borrow) return null;
    return { text: `${a} − ${b} = ?`, value: a - b, hasRemainder: false };
  }
  if (op === 'mul') {
    const upper = Math.max(2, Math.floor(Math.sqrt(max)));
    const a = randInt(rng, Math.max(1, lo), upper);
    const b = randInt(rng, Math.max(1, lo), Math.max(1, Math.min(upper, Math.floor(max / a))));
    if (a * b > max || a * b < min) return null;
    return { text: `${a} × ${b} = ?`, value: a * b, hasRemainder: false };
  }
  // 除法
  const divisorMax = Math.max(2, Math.min(12, Math.floor(Math.sqrt(max))));
  const b = randInt(rng, 2, divisorMax);
  if (allowRemainder) {
    const q = randInt(rng, 1, Math.max(1, Math.floor(max / b)));
    const r = randInt(rng, 1, b - 1);
    const a = b * q + r;
    if (a > max) return null;
    return { text: `${a} ÷ ${b} = ?`, value: q, hasRemainder: true };
  }
  const q = randInt(rng, 1, Math.max(1, Math.floor(max / b)));
  const a = b * q;
  if (a > max || a < min) return null;
  return { text: `${a} ÷ ${b} = ?`, value: q, hasRemainder: false };
}

function configHash(options: ArithmeticOptions): string {
  return fnv1a32(stableStringify(options));
}

export function arithmeticBankId(options: ArithmeticOptions): string {
  return `bank_arith_${configHash(options)}`;
}

export function generateArithmetic(options: ArithmeticOptions): BankDocument {
  const rng = createRng(options.seed);
  const count = Math.max(1, Math.min(200, options.questionCount));
  const score = options.scorePerQuestion ?? 5;
  const difficulty: Difficulty = options.difficulty ?? 1;
  const bankId = arithmeticBankId(options);
  const seen = new Set<string>();
  const questions: Question[] = [];
  const answerKeys: AnswerKey[] = [];
  const explanations: Explanation[] = [];
  const knowledgePoints: KnowledgePoint[] = [];
  const now = Date.now();

  const kpNames = Array.from(new Set(options.operations.map((o) => OP_NAME[o])));
  const kpId = deterministicId('kp', ['arith', options.stage, options.grade, options.operations.join('-')]);
  knowledgePoints.push({
    id: kpId,
    name: `${options.grade}年级${kpNames.join('、')}`,
    subject: 'math',
    stage: options.stage,
    grade: options.grade,
  });

  let attempts = 0;
  const maxAttempts = count * 60 + 200;
  while (questions.length < count && attempts < maxAttempts) {
    attempts++;
    const expr = buildExpression(rng, options);
    if (!expr) continue;
    if (seen.has(expr.text)) continue;
    seen.add(expr.text);
    const index = questions.length + 1;
    const questionId = `${bankId}_q${index}`;

    if (expr.hasRemainder) {
      // 有余数除法：商与余数两个空
      const divisorMatch = expr.text.match(/÷\s*(\d+)/);
      const divisor = divisorMatch ? Number(divisorMatch[1]) : 1;
      const remainder = (() => {
        const dividendMatch = expr.text.match(/^(\d+)/);
        return dividendMatch ? Number(dividendMatch[1]) % divisor : 0;
      })();
      questions.push({
        id: questionId,
        revision: 1,
        subject: 'math',
        type: 'fill_blank',
        difficulty,
        score,
        knowledgePointIds: [kpId],
        content: [{ type: 'text', value: expr.text }],
        interaction: {
          type: 'fill_blank',
          blanks: [
            { id: 'b1', label: '商', kind: 'number', width: 90 },
            { id: 'b2', label: '余数', kind: 'number', width: 90 },
          ],
          keyboard: 'number',
        },
        source: 'local_generator',
        verificationStatus: 'unverified',
      });
      answerKeys.push({
        questionId,
        revision: 1,
        answer: {
          rule: 'blanks',
          blanks: [
            { id: 'b1', rule: 'number', value: String(expr.value) },
            { id: 'b2', rule: 'number', value: String(remainder) },
          ],
        },
      });
      explanations.push({
        questionId,
        revision: 1,
        summary: `先求商，再求余数。${expr.text.replace(' = ?', '')} = ${expr.value} 余 ${remainder}。`,
        steps: [`商：${expr.value}`, `余数：${remainder}`, '余数必须比除数小'],
      });
      continue;
    }

    questions.push({
      id: questionId,
      revision: 1,
      subject: 'math',
      type: 'number_input',
      difficulty,
      score,
      knowledgePointIds: [kpId],
      content: [{ type: 'text', value: expr.text }],
      interaction: { type: 'number_input', unit: '', keyboard: 'number' },
      source: 'local_generator',
      verificationStatus: 'unverified',
    });
    answerKeys.push({
      questionId,
      revision: 1,
      answer: { rule: 'number', value: String(expr.value), tolerance: 0 },
    });
    explanations.push({
      questionId,
      revision: 1,
      summary: `按运算顺序计算，结果是 ${expr.value}。`,
      steps: [expr.text.replace(' = ?', ' = ' + expr.value)],
    });
  }

  const opLabels = options.operations.map((o) => OP_SYMBOL[o]).join('、');
  const title = options.title ?? `口算练习 · ${opLabels} · ${options.max}以内`;
  const bank: QuestionBank = {
    id: bankId,
    title,
    stage: options.stage,
    grade: options.grade,
    term: options.term,
    subject: 'math',
    tags: ['口算', '本地生成', options.term === 'first' ? '上册' : '下册'],
    source: 'generated',
    verificationStatus: 'unverified',
    questionCount: questions.length,
    revision: 1,
    createdAt: now,
    updatedAt: now,
    description: `本地算法生成，种子 ${options.seed}。通用教学范围，非精确教材目录。`,
  };

  const policies: BankPolicies = {
    mode: 'practice',
    gradingMode: 'final_submit',
    shuffleQuestions: false,
    shuffleOptions: true,
    showAnswerBeforeSubmit: false,
    showAnalysisBeforeSubmit: false,
  };

  return {
    bank,
    questions,
    answerKeys,
    explanations,
    rubrics: [],
    knowledgePoints,
    assets: [],
    policies,
  };
}

// —— 分数练习 ——

export interface FractionOptions {
  questionCount: number;
  denominatorMax: number;
  operations: Array<'+' | '-'>;
  sameDenominator: boolean;
  seed: number;
  stage: Stage;
  grade: number;
  term: Term;
  scorePerQuestion?: number;
}

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

export function generateFractions(options: FractionOptions): BankDocument {
  const rng = createRng(options.seed);
  const bankId = `bank_frac_${configHash(options as unknown as ArithmeticOptions)}`;
  const now = Date.now();
  const score = options.scorePerQuestion ?? 5;
  const kpId = deterministicId('kp', ['fraction', options.grade]);
  const questions: Question[] = [];
  const answerKeys: AnswerKey[] = [];
  const explanations: Explanation[] = [];
  const seen = new Set<string>();
  const denMax = Math.max(2, Math.min(24, options.denominatorMax));
  let guard = 0;

  while (questions.length < options.questionCount && guard < options.questionCount * 80) {
    guard++;
    const op = options.operations[Math.floor(rng() * options.operations.length)];
    const d1 = randInt(rng, 2, denMax);
    const d2 = options.sameDenominator ? d1 : randInt(rng, 2, denMax);
    const n1 = randInt(rng, 1, d1 - 1);
    const n2 = randInt(rng, 1, d2 - 1);
    let result: Rational | null;
    let numeric: string;
    if (op === '+') {
      result = makeRational(n1 * d2 + n2 * d1, d1 * d2);
      numeric = `${n1}/${d1} + ${n2}/${d2}`;
    } else {
      const left = makeRational(n1, d1);
      const right = makeRational(n2, d2);
      if (!left || !right) continue;
      result = makeRational(n1 * d2 - n2 * d1, d1 * d2);
      numeric = `${n1}/${d1} − ${n2}/${d2}`;
    }
    if (!result) continue;
    if (result.n < 0) continue; // 小学阶段默认结果非负
    if (result.n === 0) continue;
    if (seen.has(numeric)) continue;
    seen.add(numeric);
    const qid = `${bankId}_q${questions.length + 1}`;
    const a = makeRational(n1, d1);
    const b = makeRational(n2, d2);
    if (!a || !b) continue;
    questions.push({
      id: qid,
      revision: 1,
      subject: 'math',
      type: 'fraction_input',
      difficulty: 2,
      score,
      knowledgePointIds: [kpId],
      content: [
        { type: 'math', value: `${n1}/${d1} ${op === '+' ? '+' : '-'} ${n2}/${d2} = ?` },
      ],
      interaction: { type: 'fraction_input', keyboard: 'fraction' },
      source: 'local_generator',
      verificationStatus: 'unverified',
    });
    answerKeys.push({
      questionId: qid,
      revision: 1,
      answer: {
        rule: 'fraction',
        numerator: result.n,
        denominator: result.d,
        allowEquivalent: true,
      },
    });
    explanations.push({
      questionId: qid,
      revision: 1,
      summary: `通分后计算，结果 ${rationalToString(result)}。`,
      steps: [
        `${n1}/${d1} ${op === '+' ? '+' : '-'} ${n2}/${d2}`,
        `通分为 ${(n1 * d2)}/${d1 * d2} ${op === '+' ? '+' : '-'} ${(n2 * d1)}/${d1 * d2}`,
        `结果 ${rationalToString(result)}`,
      ],
      commonMistakes: ['分母直接相加', '忘记约分'],
    });
  }

  const bank: QuestionBank = {
    id: bankId,
    title: `分数练习 · ${options.sameDenominator ? '同分母' : '异分母'}${options.operations.join('')}`,
    stage: options.stage,
    grade: options.grade,
    term: options.term,
    subject: 'math',
    tags: ['分数', '本地生成'],
    source: 'generated',
    verificationStatus: 'unverified',
    questionCount: questions.length,
    revision: 1,
    createdAt: now,
    updatedAt: now,
    description: '本地算法生成，答案使用精确有理数计算。',
  };

  return {
    bank,
    questions,
    answerKeys,
    explanations,
    rubrics: [],
    knowledgePoints: [
      {
        id: kpId,
        name: `${options.grade}年级分数${options.operations.includes('+') ? '加减' : '运算'}`,
        subject: 'math',
        stage: options.stage,
        grade: options.grade,
      },
    ],
    assets: [],
    policies: {
      mode: 'practice',
      gradingMode: 'final_submit',
      shuffleQuestions: false,
      shuffleOptions: true,
      showAnswerBeforeSubmit: false,
      showAnalysisBeforeSubmit: false,
    },
  };
}

// —— 比较大小 ——

export interface CompareOptions {
  questionCount: number;
  min: number;
  max: number;
  seed: number;
  stage: Stage;
  grade: number;
  term: Term;
}

export function generateCompare(options: CompareOptions): BankDocument {
  const rng = createRng(options.seed);
  const bankId = `bank_cmp_${configHash(options as unknown as ArithmeticOptions)}`;
  const now = Date.now();
  const kpId = deterministicId('kp', ['compare', options.grade]);
  const questions: Question[] = [];
  const answerKeys: AnswerKey[] = [];
  const explanations: Explanation[] = [];
  const seen = new Set<string>();
  let guard = 0;

  while (questions.length < options.questionCount && guard < options.questionCount * 40) {
    guard++;
    const left = randInt(rng, options.min, options.max);
    const right = randInt(rng, options.min, options.max);
    const key = `${left}|${right}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const qid = `${bankId}_q${questions.length + 1}`;
    const relation = left < right ? '<' : left > right ? '>' : '=';
    const optionId = relation === '<' ? 'A' : relation === '>' ? 'C' : 'B';
    questions.push({
      id: qid,
      revision: 1,
      subject: 'math',
      type: 'single_choice',
      difficulty: 1,
      score: 5,
      knowledgePointIds: [kpId],
      content: [{ type: 'text', value: `${left} ○ ${right}，○ 里应填什么？` }],
      interaction: {
        type: 'single_choice',
        options: [
          { id: 'A', text: '<' },
          { id: 'B', text: '=' },
          { id: 'C', text: '>' },
        ],
      },
      source: 'local_generator',
      verificationStatus: 'unverified',
    });
    answerKeys.push({
      questionId: qid,
      revision: 1,
      answer: { rule: 'choice', values: [optionId] },
    });
    explanations.push({
      questionId: qid,
      revision: 1,
      summary: `${left} ${relation} ${right}`,
      steps: ['比较两个数的大小，从高位比起。'],
    });
  }

  return {
    bank: {
      id: bankId,
      title: `比较大小 · ${options.max}以内`,
      stage: options.stage,
      grade: options.grade,
      term: options.term,
      subject: 'math',
      tags: ['比较大小', '本地生成'],
      source: 'generated',
      verificationStatus: 'unverified',
      questionCount: questions.length,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    },
    questions,
    answerKeys,
    explanations,
    rubrics: [],
    knowledgePoints: [
      {
        id: kpId,
        name: `${options.grade}年级比较大小`,
        subject: 'math',
        stage: options.stage,
        grade: options.grade,
      },
    ],
    assets: [],
    policies: {
      mode: 'practice',
      gradingMode: 'final_submit',
      shuffleQuestions: false,
      shuffleOptions: true,
      showAnswerBeforeSubmit: false,
      showAnalysisBeforeSubmit: false,
    },
  };
}

/** 用于卡片展示的题目摘要 */
export function questionPreview(question: Question, max = 60): string {
  const text = question.content
    .filter((b) => b.type === 'text' || b.type === 'math')
    .map((b) => b.value ?? '')
    .join(' ');
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

/** 生成题组快照的稳定 ID */export function generatedBankRevision(doc: BankDocument): string {
  return `${doc.bank.id}:${doc.bank.revision}`;
}

/** 打乱选项顺序并保留稳定映射（提交前只展示顺序）。 */
export function shuffleOptionsFor(
  question: Question,
  rng: () => number,
): { order: string[]; options: Array<{ id: string; text: string }> } {
  const options = question.interaction.options ?? [];
  const shuffled = shuffle(options, rng);
  return {
    order: shuffled.map((o) => o.id),
    options: shuffled.map((o) => ({ id: o.id, text: o.text })),
  };
}

/** 供测试使用的随机条目生成（不产出题目）。 */
export function pickSeeded<T>(items: T[], seed: number): T | null {
  const rng = createRng(seed);
  return items.length ? items[Math.floor(rng() * items.length)] : null;
}