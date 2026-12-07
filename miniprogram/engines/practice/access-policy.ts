/**
 * 答案访问策略：集中裁决何时允许读取答案/解析。
 * 正式练习与考试必须整卷提交后才允许展示。
 */
import type { AnswerAccessContext, QuestionSnapshot, SessionState } from '../../core/domain/session';
import type { Question } from '../../core/domain/types';
import { isSubmitted } from './state-machine';

export class AnswerAccessDeniedError extends Error {
  constructor(message = '交卷前不可查看答案与解析') {
    super(message);
    this.name = 'AnswerAccessDeniedError';
  }
}

/** 提交前永远拒绝；提交后（含待人工批改）允许。 */
export function canAccessAnswers(ctx: AnswerAccessContext): boolean {
  if (ctx.state === 'ABANDONED') return false;
  return isSubmitted(ctx.state) || ctx.isReviewAfterSubmit;
}

export function assertAnswerAccess(ctx: AnswerAccessContext): void {
  if (!canAccessAnswers(ctx)) throw new AnswerAccessDeniedError();
}

export function canAccessAnswersForState(state: SessionState): boolean {
  return isSubmitted(state);
}

/** 去除带有 answer/explanation 可见性的内容块，防止朗读或 UI 泄漏。 */
export function sanitizeContentForClient(question: Question): Question {
  return {
    ...question,
    content: question.content.filter(
      (block) => block.visibility !== 'answer' && block.visibility !== 'explanation',
    ),
  };
}

/** 答题界面只接收快照，不含答案键与解析。 */
export function toClientQuestion(question: Question): Question {
  return sanitizeContentForClient(question);
}

/** 解析页快照：仅提交后可构造。 */
export function toResultSnapshot(question: Question): QuestionSnapshot {
  return {
    id: question.id,
    revision: question.revision,
    subject: question.subject,
    type: question.type,
    difficulty: question.difficulty,
    score: question.score,
    knowledgePointIds: question.knowledgePointIds,
    content: question.content,
    interaction: question.interaction as unknown as Record<string, unknown>,
    speech: question.speech as unknown as Record<string, unknown> | undefined,
  };
}