/**
 * 会话状态机：所有提交/批改都必须经过合法转换，避免重复计分与提前泄题。
 */
import type { SessionState } from '../../core/domain/session';

const TRANSITIONS: Record<SessionState, SessionState[]> = {
  CREATED: ['IN_PROGRESS', 'ABANDONED'],
  IN_PROGRESS: ['PAUSED', 'SUBMITTING', 'ABANDONED'],
  PAUSED: ['IN_PROGRESS', 'SUBMITTING', 'ABANDONED'],
  SUBMITTING: ['SUBMITTED', 'IN_PROGRESS'],
  SUBMITTED: ['GRADED', 'PENDING_MANUAL'],
  GRADED: ['REVIEWED', 'PENDING_MANUAL'],
  PENDING_MANUAL: ['GRADED', 'REVIEWED'],
  REVIEWED: [],
  ABANDONED: [],
};

export class InvalidSessionTransitionError extends Error {
  constructor(
    public readonly from: SessionState,
    public readonly to: SessionState,
  ) {
    super(`非法会话状态转换：${from} → ${to}`);
    this.name = 'InvalidSessionTransitionError';
  }
}

export function canTransition(from: SessionState, to: SessionState): boolean {
  return TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertTransition(from: SessionState, to: SessionState): void {
  if (!canTransition(from, to)) throw new InvalidSessionTransitionError(from, to);
}

export function isTerminal(state: SessionState): boolean {
  return state === 'GRADED' || state === 'REVIEWED' || state === 'ABANDONED';
}

export function isSubmitted(state: SessionState): boolean {
  return (
    state === 'SUBMITTED' ||
    state === 'GRADED' ||
    state === 'PENDING_MANUAL' ||
    state === 'REVIEWED'
  );
}

export function canEditResponses(state: SessionState): boolean {
  return state === 'CREATED' || state === 'IN_PROGRESS' || state === 'PAUSED';
}

export function stateLabel(state: SessionState): string {
  const map: Record<SessionState, string> = {
    CREATED: '待开始',
    IN_PROGRESS: '进行中',
    PAUSED: '已暂停',
    SUBMITTING: '提交中',
    SUBMITTED: '已交卷',
    GRADED: '已批改',
    PENDING_MANUAL: '待人工批改',
    REVIEWED: '已查看解析',
    ABANDONED: '已放弃',
  };
  return map[state];
}