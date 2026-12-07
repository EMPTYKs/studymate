/** 家长人工批改：保留审计记录并重算报告。 */
import type { AppStore, SessionSummary } from '../data/store';
import type { PracticeSession } from '../core/domain/session';
import { summarizeGrades, GRADING_ALGORITHM_VERSION } from '../engines/grading/grade';

export function listPendingSessions(store: AppStore): SessionSummary[] {
  return store
    .getSessionIndex()
    .filter((s) => s.state === 'PENDING_MANUAL')
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function gradeManualQuestion(
  store: AppStore,
  sessionId: string,
  questionId: string,
  score: number,
  now: number = Date.now(),
): Promise<PracticeSession> {
  const session = await store.loadSession(sessionId);
  if (!session || !session.result) throw new Error('会话或批改结果不存在');
  if (session.state !== 'PENDING_MANUAL' && session.state !== 'GRADED') {
    throw new Error('当前会话不可人工批改');
  }
  const grade = session.result.questions.find((q) => q.questionId === questionId);
  if (!grade) throw new Error('题目不在本卷中');
  if (grade.status !== 'pending_manual') throw new Error('该题不是待批改状态');
  const clamped = Math.max(0, Math.min(grade.maxScore, Math.round(score * 100) / 100));
  grade.scoreEarned = clamped;
  grade.status = clamped >= grade.maxScore ? 'correct' : clamped <= 0 ? 'incorrect' : 'partial';
  grade.detail = `家长评分 ${clamped}/${grade.maxScore}`;

  const summary = summarizeGrades(session.result.questions, now);
  session.result = {
    ...summary,
    gradedAt: now,
    questions: session.result.questions,
    algorithmVersion: GRADING_ALGORITHM_VERSION,
  };
  session.manualGrades = session.manualGrades ?? [];
  session.manualGrades.push({
    questionId,
    score: clamped,
    maxScore: grade.maxScore,
    gradedAt: now,
    by: 'parent',
  });
  session.state = summary.pendingManualCount > 0 ? 'PENDING_MANUAL' : 'GRADED';
  session.updatedAt = now;
  await store.saveSession(session);
  return session;
}

export async function pendingCount(store: AppStore): Promise<number> {
  return listPendingSessions(store).reduce(
    (sum, s) => sum + (s.result?.pendingManualCount ?? 0),
    0,
  );
}