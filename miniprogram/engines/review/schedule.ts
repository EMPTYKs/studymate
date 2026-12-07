/**
 * 间隔复习调度：默认当天、1、3、7、14、30 天。
 * 答对延长间隔，答错缩短到次日；不因重复练习虚增掌握度。
 */
import { DAY_MS } from '../../core/utils/date';

export const REVIEW_INTERVALS_DAYS = [0, 1, 3, 7, 14, 30];

export interface ReviewState {
  stepIndex: number;
  intervalDays: number;
  consecutiveCorrect: number;
  dueAt: number;
  lastReviewedAt?: number;
}

export interface ReviewDecision extends ReviewState {
  /** 本次调度后的说明，用于 UI。 */
  reason: string;
}

export function initialReview(now: number = Date.now()): ReviewState {
  return {
    stepIndex: 0,
    intervalDays: 0,
    consecutiveCorrect: 0,
    dueAt: now,
  };
}

export function isDue(dueAt: number, now: number = Date.now()): boolean {
  return dueAt <= now;
}

/**
 * 计算下一次复习计划。
 * @param correct 本次复习是否答对（客观题）；主观题由家长评分后传入。
 */
export function nextReview(
  state: Pick<ReviewState, 'stepIndex' | 'consecutiveCorrect'>,
  correct: boolean,
  now: number = Date.now(),
  intervals: number[] = REVIEW_INTERVALS_DAYS,
): ReviewDecision {
  const safeIntervals = intervals.length > 1 ? intervals : REVIEW_INTERVALS_DAYS;
  const maxStep = safeIntervals.length - 1;
  let step: number;
  let consecutiveCorrect: number;
  let reason: string;

  if (correct) {
    const prev = Math.min(Math.max(0, Math.floor(state.stepIndex)), maxStep);
    step = Math.min(maxStep, prev + 1);
    consecutiveCorrect = Math.max(0, state.consecutiveCorrect) + 1;
    if (consecutiveCorrect >= 3 && step < maxStep) {
      // 连续三次答对额外前进一档
      step = Math.min(maxStep, step + 1);
      reason = '连续答对，延长复习间隔';
    } else {
      reason = '答对，进入下一复习间隔';
    }
  } else {
    step = 1;
    consecutiveCorrect = 0;
    reason = '答错，缩短到次日复习';
  }

  const intervalDays = safeIntervals[step];
  return {
    stepIndex: step,
    intervalDays,
    consecutiveCorrect,
    dueAt: now + intervalDays * DAY_MS,
    lastReviewedAt: now,
    reason,
  };
}

/** 是否到了需要复习的日期（按自然日，避免时刻抖动）。 */
export function isDueByDate(dueAt: number, now: number = Date.now()): boolean {
  const due = new Date(dueAt);
  const today = new Date(now);
  const dueKey = due.getFullYear() * 10000 + (due.getMonth() + 1) * 100 + due.getDate();
  const todayKey = today.getFullYear() * 10000 + (today.getMonth() + 1) * 100 + today.getDate();
  return dueKey <= todayKey;
}

export function dueBucketLabel(dueAt: number, now: number = Date.now()): string {
  const diffDays = Math.floor((dueAt - now) / DAY_MS);
  if (diffDays < 0) return `已逾期 ${Math.abs(diffDays)} 天`;
  if (diffDays === 0) return '今天';
  if (diffDays === 1) return '明天';
  return `${diffDays} 天后`;
}