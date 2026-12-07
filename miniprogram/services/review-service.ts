/**
 * 批改后的学习数据更新：错题、间隔复习、知识点统计与掌握度。
 * 所有更新基于真实会话结果，重复提交由调用方保证幂等。
 */
import type { PracticeSession } from '../core/domain/session';
import type { AppStore, KnowledgeStat, ReviewData, SessionAnswerBundle } from '../data/store';
import { describeResponse } from '../engines/grading/grade';
import { initialReview, nextReview } from '../engines/review/schedule';
import { computeMastery } from '../engines/mastery/mastery';
import { isAutoGradable } from '../engines/question/registry';
import type { QuestionType } from '../core/domain/types';

const RECENT_WINDOW = 40;

export function applySessionToReview(
  data: ReviewData,
  session: PracticeSession,
  bundle: SessionAnswerBundle,
  now: number = Date.now(),
): ReviewData {
  if (!session.result) return data;
  const isReviewSession = session.source === 'review';
  const questionMap = new Map(bundle.questions.map((q) => [q.id, q]));
  const gradeMap = new Map(session.result.questions.map((g) => [g.questionId, g]));

  for (const questionId of session.questionIds) {
    const grade = gradeMap.get(questionId);
    const question = questionMap.get(questionId);
    if (!grade || !question) continue;
    const autoGradable = isAutoGradable(question.type as QuestionType);
    if (!autoGradable || grade.status === 'pending_manual' || grade.status === 'invalid') {
      continue;
    }
    const correct = grade.status === 'correct';

    // —— 知识点统计 ——
    for (const kpId of question.knowledgePointIds) {
      const stat = ensureStat(data, kpId, question.subject);
      stat.total += 1;
      if (correct) stat.correct += 1;
      stat.recentTotal += 1;
      if (correct) stat.recentCorrect += 1;
      if (stat.recentTotal > RECENT_WINDOW) {
        stat.recentTotal = Math.ceil(stat.recentTotal / 2);
        stat.recentCorrect = Math.ceil(stat.recentCorrect / 2);
      }
      if (isReviewSession) {
        stat.reviewTotal += 1;
        if (correct) stat.reviewCorrect += 1;
      }
      if (!stat.distinctQuestionIds.includes(questionId)) {
        stat.distinctQuestionIds.push(questionId);
      }
      stat.difficultySum += question.difficulty;
    }

    // —— 错题记录 ——
    const mistakeId = `mistake_${session.profileId}_${questionId}`;
    const existingMistake = data.mistakes.find((m) => m.id === mistakeId);
    if (!correct) {
      if (existingMistake) {
        existingMistake.wrongCount += 1;
        existingMistake.lastWrongAt = now;
        existingMistake.lastPracticedAt = now;
        existingMistake.lastUserAnswer = describeResponse(session.responses[questionId]?.value);
        existingMistake.mastered = false;
        existingMistake.archived = false;
      } else {
        data.mistakes.push({
          id: mistakeId,
          profileId: session.profileId,
          questionId,
          bankId: session.bankId,
          revision: session.revisions[questionId] ?? question.revision,
          subject: question.subject,
          knowledgePointIds: question.knowledgePointIds,
          lastUserAnswer: describeResponse(session.responses[questionId]?.value),
          wrongCount: 1,
          lastWrongAt: now,
          lastPracticedAt: now,
          mastered: false,
          archived: false,
        });
      }
    } else if (existingMistake) {
      existingMistake.lastPracticedAt = now;
    }

    // —— 复习调度 ——
    const existingSchedule = data.schedules.find((s) => s.questionId === questionId && s.profileId === session.profileId);
    if (existingSchedule) {
      const next = nextReview(existingSchedule, correct, now);
      existingSchedule.stepIndex = next.stepIndex;
      existingSchedule.intervalDays = next.intervalDays;
      existingSchedule.consecutiveCorrect = next.consecutiveCorrect;
      existingSchedule.dueAt = next.dueAt;
      existingSchedule.lastReviewedAt = now;
      if (next.consecutiveCorrect >= 2 && existingMistake) {
        existingMistake.mastered = true;
      }
    } else if (!correct) {
      const init = initialReview(now);
      const next = nextReview(init, false, now);
      data.schedules.push({
        id: `review_${session.profileId}_${questionId}`,
        profileId: session.profileId,
        questionId,
        bankId: session.bankId,
        dueAt: next.dueAt,
        intervalDays: next.intervalDays,
        stepIndex: next.stepIndex,
        consecutiveCorrect: next.consecutiveCorrect,
        lastReviewedAt: now,
        createdAt: now,
      });
    }
  }

  // —— 掌握度重算（仅涉及的 KP） ——
  const touchedKps = new Set<string>();
  session.result.questions.forEach((grade) => {
    if (grade.status === 'pending_manual' || grade.status === 'invalid') return;
    const q = questionMap.get(grade.questionId);
    q?.knowledgePointIds.forEach((id) => touchedKps.add(id));
  });
  for (const kpId of touchedKps) {
    const stat = data.stats[kpId];
    if (!stat) continue;
    const record = computeMastery({
      profileId: session.profileId,
      knowledgePointId: kpId,
      subject: stat.subject,
      historicalCorrect: stat.correct,
      historicalTotal: stat.total,
      recentCorrect: stat.recentCorrect,
      recentTotal: stat.recentTotal,
      distinctQuestions: stat.distinctQuestionIds.length,
      reviewCorrect: stat.reviewCorrect,
      reviewTotal: stat.reviewTotal,
      averageDifficulty: stat.total > 0 ? stat.difficultySum / stat.total : 1,
    });
    const index = data.mastery.findIndex((m) => m.knowledgePointId === kpId);
    if (index >= 0) data.mastery[index] = record;
    else data.mastery.push(record);
  }

  data.updatedAt = now;
  return data;
}

function ensureStat(data: ReviewData, kpId: string, subject: string): KnowledgeStat {
  let stat = data.stats[kpId];
  if (!stat) {
    stat = {
      knowledgePointId: kpId,
      subject,
      correct: 0,
      total: 0,
      recentCorrect: 0,
      recentTotal: 0,
      reviewCorrect: 0,
      reviewTotal: 0,
      distinctQuestionIds: [],
      difficultySum: 0,
    };
    data.stats[kpId] = stat;
  }
  return stat;
}

/** 到期复习题数量（用于首页与每日计划）。 */
export function countDueReviews(data: ReviewData, now: number = Date.now()): number {
  return data.schedules.filter((s) => s.dueAt <= now).length;
}

export function countActiveMistakes(data: ReviewData): number {
  return data.mistakes.filter((m) => !m.mastered && !m.archived).length;
}

export async function updateMistakeReason(
  store: AppStore,
  profileId: string,
  mistakeId: string,
  reason: string,
): Promise<void> {
  const data = await store.loadReviewData(profileId);
  const mistake = data.mistakes.find((m) => m.id === mistakeId);
  if (mistake) {
    mistake.reason = reason;
    await store.saveReviewData(data);
  }
}

export async function archiveMistake(
  store: AppStore,
  profileId: string,
  mistakeId: string,
  archived: boolean,
): Promise<void> {
  const data = await store.loadReviewData(profileId);
  const mistake = data.mistakes.find((m) => m.id === mistakeId);
  if (mistake) {
    mistake.archived = archived;
    await store.saveReviewData(data);
  }
}