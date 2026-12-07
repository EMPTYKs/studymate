/**
 * 批改引擎：纯函数，输入题目 + 答案键 + 作答，输出评分结果。
 * 规则明确、可测试；主观题一律进入待人工批改，不伪造自动理解。
 */
import type {
  AnswerKey,
  AnswerRule,
  BlankAnswer,
  Question,
} from '../../core/domain/types';
import type {
  GradeStatus,
  QuestionGrade,
} from '../../core/domain/session';
import type { PracticeResponseValue } from '../../core/domain/responses';
import { isAnswered } from '../../core/domain/responses';
import {
  normalizeAnswer,
  normalizeNumber,
  toNumber,
  textMatches,
} from '../../core/utils/text';
import { makeRational, parseRational, rationalEquals } from './numeric';

export const GRADING_ALGORITHM_VERSION = '1.0.0';

export interface GradeInput {
  question: Question;
  answerKey?: AnswerKey;
  response?: PracticeResponseValue;
}

export interface GradeOptions {
  /** 多选部分分策略，默认按选项比例 */
  multipleChoicePartial?: boolean;
}

export function gradeQuestion(
  input: GradeInput,
  options: GradeOptions = {},
): QuestionGrade {
  const { question, answerKey, response } = input;
  const maxScore = question.score;
  const base = { questionId: question.id, maxScore };

  if (!answerKey) {
    return {
      ...base,
      status: 'pending_manual',
      scoreEarned: 0,
      detail: '该题缺少答案键，待人工批改',
    };
  }
  if (answerKey.questionId !== question.id) {
    return { ...base, status: 'invalid', scoreEarned: 0, detail: '答案键与题目不匹配' };
  }
  if (answerKey.revision !== question.revision) {
    return {
      ...base,
      status: 'invalid',
      scoreEarned: 0,
      detail: '答案键版本与题目版本不一致',
    };
  }

  const rule = answerKey.answer;
  if (rule.rule === 'manual') {
    return {
      ...base,
      status: 'pending_manual',
      scoreEarned: 0,
      detail: '主观题待人工批改',
    };
  }

  if (!response || !isAnswered(response)) {
    return { ...base, status: 'unanswered', scoreEarned: 0, detail: '未作答' };
  }

  try {
    return gradeByRule(rule, response, options, base);
  } catch (err) {
    return {
      ...base,
      status: 'invalid',
      scoreEarned: 0,
      detail: `作答格式无法识别：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

function gradeByRule(
  rule: AnswerRule,
  response: PracticeResponseValue,
  options: GradeOptions,
  base: { questionId: string; maxScore: number },
): QuestionGrade {
  switch (rule.rule) {
    case 'choice': {
      if (response.kind !== 'choice') {
        return { ...base, status: 'invalid', scoreEarned: 0, detail: '作答类型不是选择' };
      }
      const correct = new Set(rule.values);
      const selected = new Set(response.optionIds);
      let hits = 0;
      let wrong = 0;
      correct.forEach((id) => {
        if (selected.has(id)) hits++;
      });
      selected.forEach((id) => {
        if (!correct.has(id)) wrong++;
      });
      const exact = hits === correct.size && wrong === 0;
      if (exact) {
        return {
          ...base,
          status: 'correct',
          scoreEarned: base.maxScore,
          detail: '回答正确',
        };
      }
      const allowPartial =
        options.multipleChoicePartial !== false && rule.partialCredit === 'per_option';
      if (allowPartial && correct.size > 0) {
        const ratio = Math.max(0, hits - wrong) / correct.size;
        const score = roundScore(base.maxScore * Math.min(1, ratio));
        return {
          ...base,
          status: score > 0 ? 'partial' : 'incorrect',
          scoreEarned: score,
          detail: `选对 ${hits} 项，选错 ${wrong} 项`,
        };
      }
      return {
        ...base,
        status: 'incorrect',
        scoreEarned: 0,
        detail: '回答错误',
      };
    }
    case 'boolean': {
      if (response.kind !== 'boolean') {
        return { ...base, status: 'invalid', scoreEarned: 0, detail: '作答类型不是判断' };
      }
      const correct = response.value === rule.value;
      return {
        ...base,
        status: correct ? 'correct' : 'incorrect',
        scoreEarned: correct ? base.maxScore : 0,
        detail: correct ? '回答正确' : '回答错误',
      };
    }
    case 'number': {
      if (response.kind !== 'number' && response.kind !== 'text') {
        return { ...base, status: 'invalid', scoreEarned: 0, detail: '作答类型不是数值' };
      }
      const raw = response.value;
      const expected = parseRational(rule.value);
      const actual = parseRational(normalizeNumber(raw));
      if (!expected) {
        return { ...base, status: 'invalid', scoreEarned: 0, detail: '答案键数值非法' };
      }
      if (!actual) {
        return { ...base, status: 'incorrect', scoreEarned: 0, detail: '答案不是有效数值' };
      }
      // 容差按题意（默认 0）
      if (rule.tolerance && rule.tolerance > 0) {
        const diff = Math.abs(actual.n / actual.d - expected.n / expected.d);
        const ok = diff <= rule.tolerance + 1e-9;
        return {
          ...base,
          status: ok ? 'correct' : 'incorrect',
          scoreEarned: ok ? base.maxScore : 0,
          detail: ok ? '回答正确' : `差值超出容差 ${rule.tolerance}`,
        };
      }
      const ok = rationalEquals(actual, expected);
      return {
        ...base,
        status: ok ? 'correct' : 'incorrect',
        scoreEarned: ok ? base.maxScore : 0,
        detail: ok ? '回答正确' : '回答错误',
      };
    }
    case 'fraction': {
      if (response.kind !== 'number' && response.kind !== 'text') {
        return { ...base, status: 'invalid', scoreEarned: 0, detail: '作答类型不是分数' };
      }
      const expected = makeRational(rule.numerator, rule.denominator);
      const actual = parseRational(response.value);
      if (!expected) {
        return { ...base, status: 'invalid', scoreEarned: 0, detail: '答案键分数非法' };
      }
      if (!actual) {
        return { ...base, status: 'incorrect', scoreEarned: 0, detail: '答案不是有效分数' };
      }
      let ok: boolean;
      if (rule.allowEquivalent === false) {
        // 严格模式要求分子分母与答案键完全一致
        const rawMatch = response.value.trim().match(/^([+-]?\d+)\s*\/\s*([+-]?\d+)$/);
        ok =
          !!rawMatch &&
          Number(rawMatch[1]) === rule.numerator &&
          Number(rawMatch[2]) === rule.denominator;
        if (!ok) {
          return {
            ...base,
            status: 'incorrect',
            scoreEarned: 0,
            detail: '分数与答案不一致',
          };
        }
      } else {
        ok = rationalEquals(actual, expected);
      }
      return {
        ...base,
        status: ok ? 'correct' : 'incorrect',
        scoreEarned: ok ? base.maxScore : 0,
        detail: ok ? '回答正确' : '回答错误',
      };
    }
    case 'blanks': {
      if (response.kind !== 'blanks') {
        return { ...base, status: 'invalid', scoreEarned: 0, detail: '作答类型不是填空' };
      }
      const blanks = rule.blanks;
      if (blanks.length === 0) {
        return { ...base, status: 'invalid', scoreEarned: 0, detail: '答案键缺少空位' };
      }
      const results = blanks.map((blank) => {
        const raw = response.values[blank.id] ?? '';
        const ok = checkBlank(blank, raw);
        return {
          id: blank.id,
          correct: ok,
          detail: ok ? '正确' : raw.trim() ? '错误' : '未填写',
        };
      });
      const hits = results.filter((r) => r.correct).length;
      const score = roundScore((hits / blanks.length) * base.maxScore);
      const status: GradeStatus =
        hits === blanks.length ? 'correct' : hits === 0 ? 'incorrect' : 'partial';
      return {
        ...base,
        status,
        scoreEarned: status === 'correct' ? base.maxScore : score,
        detail: `答对 ${hits}/${blanks.length} 空`,
        blankResults: results,
      };
    }
    case 'ordering': {
      if (response.kind !== 'ordering') {
        return { ...base, status: 'invalid', scoreEarned: 0, detail: '作答类型不是排序' };
      }
      const ok =
        response.values.length === rule.values.length &&
        response.values.every((v, i) => v === rule.values[i]);
      return {
        ...base,
        status: ok ? 'correct' : 'incorrect',
        scoreEarned: ok ? base.maxScore : 0,
        detail: ok ? '顺序正确' : '顺序错误',
      };
    }
    case 'matching': {
      if (response.kind !== 'matching') {
        return { ...base, status: 'invalid', scoreEarned: 0, detail: '作答类型不是匹配' };
      }
      const expectedMap = new Map(rule.pairs.map((p) => [p.left, p.right]));
      const ok =
        response.pairs.length === rule.pairs.length &&
        response.pairs.every((p) => expectedMap.get(p.left) === p.right);
      return {
        ...base,
        status: ok ? 'correct' : 'incorrect',
        scoreEarned: ok ? base.maxScore : 0,
        detail: ok ? '匹配正确' : '匹配错误',
      };
    }
    case 'manual': {
      return { ...base, status: 'pending_manual', scoreEarned: 0, detail: '待人工批改' };
    }
    default: {
      const exhaustive: never = rule;
      throw new Error(`未知答案规则: ${JSON.stringify(exhaustive)}`);
    }
  }
}

function checkBlank(blank: BlankAnswer, raw: string): boolean {
  if (!raw.trim()) return false;
  if (blank.rule === 'number') {
    const expected = parseRational(blank.value);
    const actual = parseRational(normalizeNumber(raw));
    if (!expected || !actual) return false;
    if (blank.tolerance && blank.tolerance > 0) {
      return Math.abs(actual.n / actual.d - expected.n / expected.d) <= blank.tolerance + 1e-9;
    }
    return rationalEquals(actual, expected);
  }
  if (blank.rule === 'fraction') {
    const expected = parseRational(blank.value);
    const actual = parseRational(raw);
    return !!expected && !!actual && rationalEquals(actual, expected);
  }
  return textMatches(raw, blank.value, {
    caseSensitive: blank.caseSensitive,
    alternatives: blank.alternatives,
  });
}

function roundScore(value: number): number {
  return Math.round(value * 100) / 100;
}

export function summarizeGrades(
  grades: QuestionGrade[],
  gradedAt: number,
): {
  totalScore: number;
  maxScore: number;
  gradableMaxScore: number;
  correctCount: number;
  gradableCount: number;
  pendingManualCount: number;
  unansweredCount: number;
  invalidCount: number;
  accuracy: number;
} {
  let totalScore = 0;
  let maxScore = 0;
  let gradableMaxScore = 0;
  let correctCount = 0;
  let gradableCount = 0;
  let pendingManualCount = 0;
  let unansweredCount = 0;
  let invalidCount = 0;
  for (const grade of grades) {
    totalScore += grade.scoreEarned;
    maxScore += grade.maxScore;
    if (grade.status === 'pending_manual') {
      pendingManualCount++;
    } else if (grade.status === 'invalid') {
      invalidCount++;
    } else {
      gradableMaxScore += grade.maxScore;
      gradableCount++;
      if (grade.status === 'correct') correctCount++;
      if (grade.status === 'unanswered') unansweredCount++;
    }
  }
  const accuracy = gradableMaxScore > 0 ? totalScore / gradableMaxScore : 0;
  return {
    totalScore: roundScore(totalScore),
    maxScore: roundScore(maxScore),
    gradableMaxScore: roundScore(gradableMaxScore),
    correctCount,
    gradableCount,
    pendingManualCount,
    unansweredCount,
    invalidCount,
    accuracy: Math.round(accuracy * 1000) / 1000,
  };
}

/** 用户答案的可读摘要（用于历史记录，不含答案键）。 */
export function describeResponse(response: PracticeResponseValue | undefined): string {
  if (!response) return '未作答';
  switch (response.kind) {
    case 'choice':
      return response.optionIds.length ? response.optionIds.join(',') : '未作答';
    case 'boolean':
      return response.value ? '正确' : '错误';
    case 'text':
    case 'free_text':
      return response.value.trim() || '未作答';
    case 'number':
      return `${response.value}${response.unit ?? ''}`;
    case 'blanks':
      return Object.entries(response.values)
        .map(([k, v]) => `${k}:${v}`)
        .join('; ') || '未作答';
    case 'ordering':
      return response.values.join(' → ');
    case 'matching':
      return response.pairs.map((p) => `${p.left}-${p.right}`).join('; ');
    default:
      return '未作答';
  }
}

/** 供人工批改参考：把答案规则格式化为可读文本。 */
export function describeAnswerRule(rule: AnswerRule): string {
  switch (rule.rule) {
    case 'choice':
      return rule.values.join('、');
    case 'boolean':
      return rule.value ? '正确' : '错误';
    case 'number':
      return `${rule.value}${rule.unit ?? ''}`;
    case 'fraction':
      return `${rule.numerator}/${rule.denominator}`;
    case 'blanks':
      return rule.blanks.map((b) => `${b.id}: ${b.value}`).join('；');
    case 'ordering':
      return rule.values.join(' → ');
    case 'matching':
      return rule.pairs.map((p) => `${p.left} → ${p.right}`).join('；');
    case 'manual':
      return '人工评分';
    default:
      return '';
  }
}

export function normalizeExact(input: string): string {
  return normalizeAnswer(input, true);
}

export { toNumber };