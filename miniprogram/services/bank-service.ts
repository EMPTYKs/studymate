/** 题库服务：列表过滤、组卷候选池、题目搜索。 */
import type { BankDocument, Question, QuestionBank } from '../core/domain/types';
import type { AppStore } from '../data/store';
import type { PoolEntry } from '../engines/assembly/paper';
import { blocksToPlainText, truncate } from '../core/utils/text';
import { subjectName } from '../config/subjects';

export async function buildPool(store: AppStore, profileId: string): Promise<PoolEntry[]> {
  const [banks, review] = await Promise.all([
    store.allBanks(),
    store.loadReviewData(profileId),
  ]);
  const mistakeByQuestion = new Map(
    review.mistakes.filter((m) => !m.archived).map((m) => [m.questionId, m]),
  );
  const scheduleByQuestion = new Map(review.schedules.map((s) => [s.questionId, s]));
  const now = Date.now();
  const entries: PoolEntry[] = [];
  for (const doc of banks) {
    for (const question of doc.questions) {
      const mistake = mistakeByQuestion.get(question.id);
      const schedule = scheduleByQuestion.get(question.id);
      entries.push({
        question,
        bankId: doc.bank.id,
        isMistake: !!mistake && !mistake.mastered,
        dueForReview: !!schedule && schedule.dueAt <= now,
        lastPracticedAt: schedule?.lastReviewedAt ?? mistake?.lastPracticedAt ?? 0,
      });
    }
  }
  return entries;
}

export function filterBanks(
  index: QuestionBank[],
  options: { keyword?: string; subject?: string; stage?: string } = {},
): QuestionBank[] {
  const keyword = (options.keyword ?? '').trim().toLowerCase();
  return index.filter((bank) => {
    if (options.subject && bank.subject !== options.subject) return false;
    if (options.stage && bank.stage !== options.stage) return false;
    if (!keyword) return true;
    return (
      bank.title.toLowerCase().includes(keyword) ||
      bank.tags.some((tag) => tag.toLowerCase().includes(keyword)) ||
      subjectName(bank.subject).includes(keyword)
    );
  });
}

export interface BankQuestionHit {
  bankId: string;
  bankTitle: string;
  question: Question;
  preview: string;
}

export async function searchQuestions(
  store: AppStore,
  keyword: string,
  limit = 50,
): Promise<BankQuestionHit[]> {
  const term = keyword.trim().toLowerCase();
  if (!term) return [];
  const banks = await store.allBanks();
  const hits: BankQuestionHit[] = [];
  for (const doc of banks) {
    for (const question of doc.questions) {
      const text = blocksToPlainText(question.content).toLowerCase();
      if (text.includes(term)) {
        hits.push({
          bankId: doc.bank.id,
          bankTitle: doc.bank.title,
          question,
          preview: truncate(blocksToPlainText(question.content), 80),
        });
        if (hits.length >= limit) return hits;
      }
    }
  }
  return hits;
}

export async function loadBankWithQuestions(
  store: AppStore,
  bankId: string,
): Promise<BankDocument | null> {
  return store.loadBank(bankId);
}

export function totalQuestionCount(index: QuestionBank[]): number {
  return index.reduce((sum, b) => sum + b.questionCount, 0);
}

export function subjectBreakdown(index: QuestionBank[]): Array<{ subject: string; label: string; count: number }> {
  const map = new Map<string, number>();
  index.forEach((b) => map.set(b.subject, (map.get(b.subject) ?? 0) + b.questionCount));
  return Array.from(map.entries())
    .map(([subject, count]) => ({ subject, label: subjectName(subject), count }))
    .sort((a, b) => b.count - a.count);
}

export async function findQuestion(
  store: AppStore,
  bankId: string,
  questionId: string,
): Promise<Question | null> {
  const doc = await store.loadBank(bankId);
  return doc?.questions.find((q) => q.id === questionId) ?? null;
}