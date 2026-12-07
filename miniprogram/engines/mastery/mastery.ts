/**
 * 掌握度算法（版本化、可解释）。
 * 权重：历史正确率 30%、近期 30%、覆盖 20%、间隔复习 15%、难度 5%。
 * 样本不足时明确标记 insufficient，不作为正式教育测评。
 */
import type { MasteryLevel, MasteryRecord } from '../../core/domain/session';

export const MASTERY_ALGORITHM_VERSION = '1.0.0';
export const MIN_SAMPLES = 5;

export interface MasteryInput {
  profileId: string;
  knowledgePointId: string;
  subject: string;
  historicalCorrect: number;
  historicalTotal: number;
  recentCorrect: number;
  recentTotal: number;
  distinctQuestions: number;
  targetQuestions?: number;
  reviewCorrect: number;
  reviewTotal: number;
  averageDifficulty: number;
}

export interface MasteryBreakdown {
  historicalAccuracy: number;
  recentAccuracy: number;
  coverage: number;
  reviewScore: number;
  difficultyScore: number;
  score: number;
  level: MasteryLevel;
  sampleCount: number;
}

export function computeMastery(input: MasteryInput): MasteryRecord {
  const breakdown = masteryBreakdown(input);
  return {
    profileId: input.profileId,
    knowledgePointId: input.knowledgePointId,
    subject: input.subject,
    score: breakdown.score,
    level: breakdown.level,
    sampleCount: breakdown.sampleCount,
    historicalAccuracy: breakdown.historicalAccuracy,
    recentAccuracy: breakdown.recentAccuracy,
    coverage: breakdown.coverage,
    reviewScore: breakdown.reviewScore,
    difficultyScore: breakdown.difficultyScore,
    updatedAt: Date.now(),
    algorithmVersion: MASTERY_ALGORITHM_VERSION,
  };
}

export function masteryBreakdown(input: MasteryInput): MasteryBreakdown {
  const historicalAccuracy = ratio(input.historicalCorrect, input.historicalTotal);
  const recentAccuracy = ratio(input.recentCorrect, input.recentTotal);
  const target = input.targetQuestions ?? 5;
  const coverage = Math.min(1, input.distinctQuestions / Math.max(1, target));
  // 无复习样本时使用历史正确率作为中性回退，避免无端惩罚
  const reviewScore =
    input.reviewTotal > 0 ? ratio(input.reviewCorrect, input.reviewTotal) : historicalAccuracy;
  const difficultyScore = Math.max(0, Math.min(1, input.averageDifficulty / 5));
  const sampleCount = input.historicalTotal + input.reviewTotal;

  let score =
    historicalAccuracy * 0.3 +
    recentAccuracy * 0.3 +
    coverage * 0.2 +
    reviewScore * 0.15 +
    difficultyScore * 0.05;
  if (sampleCount < MIN_SAMPLES) {
    // 样本不足：仍计算分数，但采用冷启动收缩，避免 1 题就满格
    const shrink = sampleCount / MIN_SAMPLES;
    score = score * shrink + 0.3 * (1 - shrink);
  }
  const normalized = Math.round(Math.max(0, Math.min(1, score)) * 100);

  let level: MasteryLevel;
  if (sampleCount < MIN_SAMPLES) level = 'insufficient';
  else if (normalized >= 85) level = 'mastered';
  else if (normalized >= 70) level = 'consolidating';
  else level = 'weak';

  return {
    historicalAccuracy,
    recentAccuracy,
    coverage,
    reviewScore,
    difficultyScore,
    score: normalized,
    level,
    sampleCount,
  };
}

export function levelLabel(level: MasteryLevel): string {
  const map: Record<MasteryLevel, string> = {
    mastered: '已掌握',
    consolidating: '巩固中',
    weak: '薄弱',
    unlearned: '未学习',
    insufficient: '数据不足',
  };
  return map[level];
}

/** 前置知识 DAG 循环检测。 */
export function detectPrerequisiteCycle(
  nodes: Array<{ id: string; prerequisiteIds?: string[] }>,
): string[] | null {
  const adjacency = new Map<string, string[]>();
  for (const node of nodes) {
    adjacency.set(node.id, node.prerequisiteIds ?? []);
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];

  const visit = (id: string): string[] | null => {
    if (visiting.has(id)) {
      const start = stack.indexOf(id);
      return stack.slice(start).concat(id);
    }
    if (visited.has(id)) return null;
    visiting.add(id);
    stack.push(id);
    for (const pre of adjacency.get(id) ?? []) {
      if (!adjacency.has(pre)) continue;
      const cycle = visit(pre);
      if (cycle) return cycle;
    }
    stack.pop();
    visiting.delete(id);
    visited.add(id);
    return null;
  };

  for (const id of adjacency.keys()) {
    const cycle = visit(id);
    if (cycle) return cycle;
  }
  return null;
}

/** 根据薄弱前置知识点推荐练习顺序（拓扑排序）。 */
export function recommendLearningOrder(
  nodes: Array<{ id: string; name: string; prerequisiteIds?: string[]; masteryScore?: number }>,
): string[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const result: string[] = [];
  const visited = new Set<string>();
  const visit = (id: string): void => {
    if (visited.has(id)) return;
    visited.add(id);
    const node = byId.get(id);
    if (!node) return;
    for (const pre of node.prerequisiteIds ?? []) visit(pre);
    result.push(id);
  };
  const sorted = nodes.slice().sort((a, b) => (a.masteryScore ?? 50) - (b.masteryScore ?? 50));
  sorted.forEach((n) => visit(n.id));
  return result;
}

function ratio(num: number, den: number): number {
  if (den <= 0) return 0;
  return Math.max(0, Math.min(1, num / den));
}