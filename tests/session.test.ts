import { describe, expect, it } from 'vitest';
import {
  assertTransition,
  canTransition,
  isSubmitted,
  canEditResponses,
  InvalidSessionTransitionError,
} from '../miniprogram/engines/practice/state-machine';
import {
  canAccessAnswers,
  assertAnswerAccess,
  AnswerAccessDeniedError,
  sanitizeContentForClient,
} from '../miniprogram/engines/practice/access-policy';
import type { SessionState } from '../miniprogram/core/domain/session';
import type { Question } from '../miniprogram/core/domain/types';

describe('会话状态机', () => {
  it('正常流程', () => {
    expect(canTransition('CREATED', 'IN_PROGRESS')).toBe(true);
    expect(canTransition('IN_PROGRESS', 'PAUSED')).toBe(true);
    expect(canTransition('PAUSED', 'IN_PROGRESS')).toBe(true);
    expect(canTransition('IN_PROGRESS', 'SUBMITTING')).toBe(true);
    expect(canTransition('SUBMITTING', 'SUBMITTED')).toBe(true);
    expect(canTransition('SUBMITTED', 'GRADED')).toBe(true);
    expect(canTransition('SUBMITTED', 'PENDING_MANUAL')).toBe(true);
    expect(canTransition('PENDING_MANUAL', 'GRADED')).toBe(true);
    expect(canTransition('GRADED', 'REVIEWED')).toBe(true);
  });

  it('非法流程抛出异常', () => {
    expect(() => assertTransition('CREATED', 'GRADED')).toThrow(InvalidSessionTransitionError);
    expect(() => assertTransition('GRADED', 'IN_PROGRESS')).toThrow();
    expect(() => assertTransition('ABANDONED', 'IN_PROGRESS')).toThrow();
    expect(canTransition('CREATED', 'SUBMITTED')).toBe(false);
  });

  it('提交后不可编辑', () => {
    expect(canEditResponses('IN_PROGRESS')).toBe(true);
    expect(canEditResponses('PAUSED')).toBe(true);
    expect(canEditResponses('SUBMITTED')).toBe(false);
    expect(canEditResponses('GRADED')).toBe(false);
  });

  it('isSubmitted 覆盖已交卷状态', () => {
    const submitted: SessionState[] = ['SUBMITTED', 'GRADED', 'PENDING_MANUAL', 'REVIEWED'];
    const notSubmitted: SessionState[] = ['CREATED', 'IN_PROGRESS', 'PAUSED', 'SUBMITTING', 'ABANDONED'];
    submitted.forEach((s) => expect(isSubmitted(s)).toBe(true));
    notSubmitted.forEach((s) => expect(isSubmitted(s)).toBe(false));
  });
});

describe('答案访问策略', () => {
  it('交卷前一律拒绝，包括家长模式', () => {
    const states: SessionState[] = ['CREATED', 'IN_PROGRESS', 'PAUSED', 'SUBMITTING', 'ABANDONED'];
    for (const state of states) {
      expect(canAccessAnswers({ state, isParentMode: false, isReviewAfterSubmit: false })).toBe(false);
      expect(canAccessAnswers({ state, isParentMode: true, isReviewAfterSubmit: false })).toBe(false);
      expect(() =>
        assertAnswerAccess({ state, isParentMode: true, isReviewAfterSubmit: false }),
      ).toThrow(AnswerAccessDeniedError);
    }
  });

  it('交卷后允许，含待人工批改', () => {
    const states: SessionState[] = ['SUBMITTED', 'GRADED', 'PENDING_MANUAL', 'REVIEWED'];
    for (const state of states) {
      expect(canAccessAnswers({ state, isParentMode: false, isReviewAfterSubmit: false })).toBe(true);
    }
  });

  it('过滤 answer/explanation 可见性内容块', () => {
    const question: Question = {
      id: 'q1',
      revision: 1,
      subject: 'math',
      type: 'number_input',
      difficulty: 1,
      score: 5,
      knowledgePointIds: [],
      content: [
        { type: 'text', value: '题干' },
        { type: 'text', value: '答案：8', visibility: 'answer' },
        { type: 'text', value: '解析', visibility: 'explanation' },
        { type: 'text', value: '家长提示', visibility: 'parent_only' },
      ],
      interaction: { type: 'number_input' },
    };
    const sanitized = sanitizeContentForClient(question);
    expect(sanitized.content.map((c) => c.value)).toEqual(['题干', '家长提示']);
  });
});