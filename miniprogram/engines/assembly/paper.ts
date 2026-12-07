/**
 * 组卷引擎：按比例从新题 / 错题 / 到期复习题中抽取，保持可复现。
 * 不足时如实报告实际比例，不悄悄超纲或重复补题。
 */
import type { Question, QuestionType } from '../../core/domain/types';
import { createRng, shuffle } from '../../core/utils/random';

export interface PoolEntry {
  question: Question;
  bankId: string;
  isMistake?: boolean;
  dueForReview?: boolean;
  lastPracticedAt?: number;
}

export interface AssemblyRatios {
  fresh: number;
  mistake: number;
  review: number;
}

export interface AssemblyRequest {
  count: number;
  seed: number;
  subject?: string;
  types?: QuestionType[];
  difficultyMin?: number;
  difficultyMax?: number;
  knowledgePointIds?: string[];
  excludeQuestionIds?: string[];
  ratios?: AssemblyRatios;
  onlyVerified?: boolean;
  shuffleResult?: boolean;
}

export type PickReason = 'fresh' | 'mistake' | 'review' | 'fill';

export interface AssemblyResult {
  picked: Array<{ entry: PoolEntry; reason: PickReason }>;
  requested: number;
  actualMix: { fresh: number; mistake: number; review: number };
  shortage: number;
  totalCandidates: number;
  warnings: string[];
  seed: number;
}

const DEFAULT_RATIOS: AssemblyRatios = { fresh: 0.5, mistake: 0.3, review: 0.2 };

function normalizeRatios(input?: AssemblyRatios): AssemblyRatios {
  const raw = input ?? DEFAULT_RATIOS;
  const total = raw.fresh + raw.mistake + raw.review;
  if (total <= 0) return { ...DEFAULT_RATIOS };
  return {
    fresh: raw.fresh / total,
    mistake: raw.mistake / total,
    review: raw.review / total,
  };
}

function matchesFilters(entry: PoolEntry, req: AssemblyRequest): boolean {
  const q = entry.question;
  if (req.subject && q.subject !== req.subject) return false;
  if (req.types && req.types.length > 0 && !req.types.includes(q.type)) return false;
  if (req.difficultyMin !== undefined && q.difficulty < req.difficultyMin) return false;
  if (req.difficultyMax !== undefined && q.difficulty > req.difficultyMax) return false;
  if (req.onlyVerified && q.verificationStatus !== 'verified') return false;
  if (req.knowledgePointIds && req.knowledgePointIds.length > 0) {
    const set = new Set(req.knowledgePointIds);
    if (!q.knowledgePointIds.some((id) => set.has(id))) return false;
  }
  if (req.excludeQuestionIds && req.excludeQuestionIds.includes(q.id)) return false;
  return true;
}

export function assemblePaper(pool: PoolEntry[], request: AssemblyRequest): AssemblyResult {
  const rng = createRng(request.seed);
  const ratios = normalizeRatios(request.ratios);
  const warnings: string[] = [];
  const seenIds = new Set<string>();
  const candidates: PoolEntry[] = [];
  for (const entry of pool) {
    if (seenIds.has(entry.question.id)) continue;
    if (!matchesFilters(entry, request)) continue;
    seenIds.add(entry.question.id);
    candidates.push(entry);
  }
  const count = Math.max(0, Math.floor(request.count));

  const mistake = candidates.filter((e) => e.isMistake);
  const review = candidates.filter((e) => !e.isMistake && e.dueForReview);
  const fresh = candidates.filter((e) => !e.isMistake && !e.dueForReview);

  const takeFrom = (
    group: PoolEntry[],
    amount: number,
    reason: PickReason,
    picked: Array<{ entry: PoolEntry; reason: PickReason }>,
  ): void => {
    if (amount <= 0) return;
    const sorted = shuffle(group, rng).sort(
      (a, b) => (a.lastPracticedAt ?? 0) - (b.lastPracticedAt ?? 0),
    );
    sorted.slice(0, amount).forEach((entry) => picked.push({ entry, reason }));
  };

  const targetMistake = Math.round(count * ratios.mistake);
  const targetReview = Math.round(count * ratios.review);
  const targetFresh = Math.max(0, count - targetMistake - targetReview);

  const picked: Array<{ entry: PoolEntry; reason: PickReason }> = [];
  takeFrom(mistake, Math.min(targetMistake, mistake.length), 'mistake', picked);
  takeFrom(review, Math.min(targetReview, review.length), 'review', picked);

  const selectedIds = new Set(picked.map((p) => p.entry.question.id));
  takeFrom(
    fresh.filter((e) => !selectedIds.has(e.question.id)),
    Math.min(targetFresh, fresh.length),
    'fresh',
    picked,
  );

  // 不足时按 错题 → 到期复习 → 新题 的顺序补齐
  if (picked.length < count) {
    const remaining = count - picked.length;
    const fillPool = shuffle([...mistake, ...review, ...fresh], rng).filter(
      (e) => !picked.some((p) => p.entry.question.id === e.question.id),
    );
    fillPool.slice(0, remaining).forEach((entry) => picked.push({ entry, reason: 'fill' }));
  }

  const shortage = Math.max(0, count - picked.length);
  if (shortage > 0) {
    warnings.push(
      `可用题目不足：需要 ${count} 题，实际组卷 ${picked.length} 题，缺少 ${shortage} 题。`,
    );
  }
  if (picked.length > count) {
    picked.length = count;
  }
  if (request.shuffleResult !== false) {
    const shuffled = shuffle(picked, rng);
    picked.length = 0;
    picked.push(...shuffled);
  }

  const actualMix = { fresh: 0, mistake: 0, review: 0 };
  for (const item of picked) {
    if (item.entry.isMistake) actualMix.mistake++;
    else if (item.entry.dueForReview) actualMix.review++;
    else actualMix.fresh++;
  }
  if (picked.length > 0 && shortage === 0) {
    const targetM = Math.round((targetMistake / count) * 100);
    const actualM = Math.round((actualMix.mistake / picked.length) * 100);
    if (Math.abs(targetM - actualM) >= 15) {
      warnings.push(`错题占比实际为 ${actualM}%，与目标 ${targetM}% 有差异。`);
    }
  }

  return {
    picked,
    requested: count,
    actualMix,
    shortage,
    totalCandidates: candidates.length,
    warnings,
    seed: request.seed,
  };
}