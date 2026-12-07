/**
 * 练习会话服务：创建、保存作答、计时、提交批改、重练。
 * 答案键仅写入独立文件，答题页面永不读取。
 */
import type {
  BankDocument,
  ContentBlock,
  Question,
} from '../core/domain/types';
import type {
  PracticeSession,
  QuestionSnapshot,
  SessionAsset,
  SessionResult,
  SessionState,
} from '../core/domain/session';
import type { PracticeResponseValue } from '../core/domain/responses';
import { isAnswered } from '../core/domain/responses';
import type { AppStore, SessionAnswerBundle } from '../data/store';
import { createId } from '../core/utils/ids';
import { createRng, shuffle } from '../core/utils/random';
import { gradeQuestion, summarizeGrades, GRADING_ALGORITHM_VERSION, describeResponse } from '../engines/grading/grade';
import { canEditResponses, isSubmitted } from '../engines/practice/state-machine';
import { sanitizeContentForClient } from '../engines/practice/access-policy';
import { expandMaterials } from '../utils/materials';
import { applySessionToReview } from './review-service';

export interface StartSessionOptions {
  profileId: string;
  bank: BankDocument;
  questionIds?: string[];
  source: PracticeSession['source'];
  title?: string;
  mode?: 'practice' | 'exam';
  seed?: number;
  shuffleOptions?: boolean;
  timeLimitMs?: number | null;
}

function toSnapshot(question: Question, content?: ContentBlock[]): QuestionSnapshot {
  const sanitized = sanitizeContentForClient({
    ...question,
    content: content ?? question.content,
  });
  return {
    id: sanitized.id,
    revision: sanitized.revision,
    subject: sanitized.subject,
    type: sanitized.type,
    difficulty: sanitized.difficulty,
    score: sanitized.score,
    knowledgePointIds: sanitized.knowledgePointIds,
    content: sanitized.content,
    interaction: sanitized.interaction as unknown as Record<string, unknown>,
    speech: sanitized.speech as unknown as Record<string, unknown> | undefined,
  };
}

export function buildSession(
  options: StartSessionOptions,
): { session: PracticeSession; bundle: SessionAnswerBundle } {
  const now = Date.now();
  const seed = options.seed ?? Math.floor(Math.random() * 0x7fffffff);
  const rng = createRng(seed);
  const byId = new Map(options.bank.questions.map((q) => [q.id, q]));
  let questions: Question[];
  if (options.questionIds && options.questionIds.length > 0) {
    questions = options.questionIds
      .map((id) => byId.get(id))
      .filter((q): q is Question => !!q);
  } else {
    questions = options.bank.questions.slice();
  }
  if (questions.length === 0) throw new Error('题库中没有可用题目');

  const shuffleOptions = options.shuffleOptions ?? options.bank.policies.shuffleOptions;
  const optionOrders: Record<string, string[]> = {};
  for (const question of questions) {
    const optionsList = question.interaction.options;
    if (!optionsList || optionsList.length === 0) continue;
    const order = (shuffleOptions ? shuffle(optionsList, rng) : optionsList).map((o) => o.id);
    optionOrders[question.id] = order;
  }

  // 材料组展开：把 material_ref 替换为材料内容，保证答题端与结果页可显示
  const materialMap = new Map((options.bank.materials ?? []).map((m) => [m.id, m]));
  const expandedQuestions = questions.map((q) => expandMaterials(q, Array.from(materialMap.values())));
  const expandedMap = new Map(expandedQuestions.map((q) => [q.id, q.content]));

  // 只携带答题可用的资源，排除 answer/explanation/parent_only 可见性
  const referencedAssetIds = new Set<string>();
  for (const question of questions) {
    const blocks = expandedMap.get(question.id) ?? question.content;
    for (const block of blocks) {
      if (block.assetId) referencedAssetIds.add(block.assetId);
    }
  }
  const clientAssets: SessionAsset[] = [];
  for (const asset of options.bank.assets) {
    if (!referencedAssetIds.has(asset.id)) continue;
    if (asset.visibility === 'answer' || asset.visibility === 'explanation' || asset.visibility === 'parent_only') {
      continue;
    }
    if (asset.type === 'diagram') {
      clientAssets.push({
        id: asset.id,
        type: 'diagram',
        alt: asset.alt,
        diagramType: asset.diagramType,
        parameters: asset.parameters,
      });
    } else {
      clientAssets.push({
        id: asset.id,
        type: asset.type,
        mimeType: asset.mimeType,
        path: asset.path,
        alt: asset.alt,
        width: asset.width,
        height: asset.height,
        duration: asset.duration,
      });
    }
  }

  const session: PracticeSession = {
    id: createId('session'),
    profileId: options.profileId,
    title: options.title ?? options.bank.bank.title,
    bankId: options.bank.bank.id,
    source: options.source,
    questionIds: questions.map((q) => q.id),
    revisions: Object.fromEntries(questions.map((q) => [q.id, q.revision])),
    state: 'CREATED',
    responses: {},
    flagged: [],
    currentIndex: 0,
    createdAt: now,
    updatedAt: now,
    startedAt: now,
    accumulatedMs: 0,
    seed,
    policy: {
      mode: options.mode ?? options.bank.policies.mode,
      gradingMode: 'final_submit',
      showAnswerBeforeSubmit: false,
      showAnalysisBeforeSubmit: false,
      shuffleQuestions: options.bank.policies.shuffleQuestions,
      shuffleOptions,
      timeLimitMs: options.timeLimitMs ?? null,
    },
    optionOrders,
    snapshots: questions.map((q) => toSnapshot(q, expandedMap.get(q.id))),
    assets: clientAssets,
  };

  const bundle: SessionAnswerBundle = {
    sessionId: session.id,
    bankId: options.bank.bank.id,
    bankTitle: options.bank.bank.title,
    bankVerification: options.bank.bank.verificationStatus,
    questions: questions.map((q) => {
      const expanded = expandedMap.get(q.id);
      return expanded ? { ...q, content: expanded } : { ...q };
    }),
    answerKeys: options.bank.answerKeys.filter((k) =>
      questions.some((q) => q.id === k.questionId),
    ),
    explanations: options.bank.explanations.filter((e) =>
      questions.some((q) => q.id === e.questionId),
    ),
    rubrics: options.bank.rubrics.filter((r) =>
      questions.some((q) => q.id === r.questionId),
    ),
    knowledgePoints: options.bank.knowledgePoints,
    assets: options.bank.assets,
  };

  return { session, bundle };
}

export async function startSession(
  store: AppStore,
  options: StartSessionOptions,
): Promise<PracticeSession> {
  const { session, bundle } = buildSession(options);
  await store.saveSessionAnswers(bundle);
  session.state = 'IN_PROGRESS';
  session.lastResumeAt = Date.now();
  await store.saveSession(session);
  return session;
}

export function accumulateTime(session: PracticeSession, now: number = Date.now()): PracticeSession {
  if (!session.lastResumeAt) return session;
  const elapsed = now - session.lastResumeAt;
  if (elapsed > 0) session.accumulatedMs += elapsed;
  session.lastResumeAt = now;
  return session;
}

export async function pauseSession(
  store: AppStore,
  sessionId: string,
  now: number = Date.now(),
): Promise<PracticeSession | null> {
  const session = await store.loadSession(sessionId);
  if (!session) return null;
  if (session.state === 'IN_PROGRESS') {
    accumulateTime(session, now);
    session.lastResumeAt = undefined;
    session.state = 'PAUSED';
    session.updatedAt = now;
    await store.saveSession(session);
  }
  return session;
}

export async function resumeSession(
  store: AppStore,
  sessionId: string,
  now: number = Date.now(),
): Promise<PracticeSession | null> {
  const session = await store.loadSession(sessionId);
  if (!session) return null;
  if (session.state === 'PAUSED' || session.state === 'CREATED') {
    session.state = 'IN_PROGRESS';
    session.lastResumeAt = now;
    session.updatedAt = now;
    await store.saveSession(session);
  } else if (session.state === 'IN_PROGRESS' && !session.lastResumeAt) {
    session.lastResumeAt = now;
  }
  return session;
}

/** 明确放弃：独立终态，不再进入复习或报告统计。 */
export async function abandonSession(
  store: AppStore,
  sessionId: string,
  now: number = Date.now(),
): Promise<PracticeSession | null> {
  const session = await store.loadSession(sessionId);
  if (!session) return null;
  if (isSubmitted(session.state) || session.state === 'ABANDONED') return session;
  accumulateTime(session, now);
  session.lastResumeAt = undefined;
  session.state = 'ABANDONED';
  session.updatedAt = now;
  await store.saveSession(session);
  return session;
}

export async function saveResponse(
  store: AppStore,
  sessionId: string,
  questionId: string,
  value: PracticeResponseValue,
  now: number = Date.now(),
): Promise<PracticeSession | null> {
  const session = await store.loadSession(sessionId);
  if (!session) return null;
  if (!canEditResponses(session.state)) throw new Error('当前状态不可修改作答');
  if (!session.questionIds.includes(questionId)) throw new Error('题目不属于当前会话');
  const revision = session.revisions[questionId] ?? 1;
  session.responses[questionId] = {
    questionId,
    revision,
    value,
    updatedAt: now,
  };
  session.updatedAt = now;
  session.state = 'IN_PROGRESS';
  if (!session.lastResumeAt) session.lastResumeAt = now;
  await store.saveSession(session);
  return session;
}

export async function setCurrentIndex(
  store: AppStore,
  sessionId: string,
  index: number,
  now: number = Date.now(),
): Promise<void> {
  const session = await store.loadSession(sessionId);
  if (!session) return;
  const clamped = Math.max(0, Math.min(session.questionIds.length - 1, index));
  if (clamped === session.currentIndex) return;
  accumulateTime(session, now);
  session.currentIndex = clamped;
  session.updatedAt = now;
  await store.saveSession(session);
}

export async function toggleFlag(
  store: AppStore,
  sessionId: string,
  questionId: string,
  now: number = Date.now(),
): Promise<PracticeSession | null> {
  const session = await store.loadSession(sessionId);
  if (!session) return null;
  if (!canEditResponses(session.state)) return session;
  const index = session.flagged.indexOf(questionId);
  if (index >= 0) session.flagged.splice(index, 1);
  else session.flagged.push(questionId);
  session.updatedAt = now;
  await store.saveSession(session);
  return session;
}

export interface SubmitResult {
  session: PracticeSession;
  bundle: SessionAnswerBundle;
}

/**
 * 最终交卷：原子冻结作答并批改，幂等。
 * 重复调用返回同一结果，不重复计分或累计错题。
 */
export async function submitSession(
  store: AppStore,
  sessionId: string,
  now: number = Date.now(),
): Promise<SubmitResult> {
  const existing = await store.loadSession(sessionId);
  if (!existing) throw new Error('会话不存在');
  if (isSubmitted(existing.state)) {
    const bundle = await store.loadSessionAnswers(sessionId);
    if (!bundle) throw new Error('答案快照缺失，无法展示解析');
    return { session: existing, bundle };
  }
  const bundle = await store.loadSessionAnswers(sessionId);
  if (!bundle) throw new Error('答案快照缺失，无法批改');

  const previousState = existing.state;
  const session = existing;
  accumulateTime(session, now);
  session.lastResumeAt = undefined;
  session.state = 'SUBMITTING';
  session.updatedAt = now;
  await store.saveSession(session);

  try {
    const questions = bundle.questions;
    const keyMap = new Map(bundle.answerKeys.map((k) => [k.questionId, k]));
    const grades = session.questionIds.map((id) => {
      const question = questions.find((q) => q.id === id);
      if (!question) {
        return {
          questionId: id,
          status: 'invalid' as const,
          scoreEarned: 0,
          maxScore: 0,
          detail: '题目快照缺失',
        };
      }
      return gradeQuestion({
        question,
        answerKey: keyMap.get(id),
        response: session.responses[id]?.value,
      });
    });
    const summary = summarizeGrades(grades, now);
    const result: SessionResult = {
      ...summary,
      gradedAt: now,
      questions: grades,
      algorithmVersion: GRADING_ALGORITHM_VERSION,
    };
    session.result = result;
    session.submittedAt = now;
    session.gradedAt = now;
    session.updatedAt = now;
    session.state = summary.pendingManualCount > 0 ? 'PENDING_MANUAL' : 'GRADED';
    await store.saveSession(session);

    const reviewData = await store.loadReviewData(session.profileId);
    const updated = applySessionToReview(reviewData, session, bundle, now);
    await store.saveReviewData(updated);

    return { session, bundle };
  } catch (err) {
    // 回滚到可继续作答状态，避免数据处于 SUBMITTING
    session.state = previousState;
    session.lastResumeAt = now;
    session.updatedAt = now;
    await store.saveSession(session);
    throw err;
  }
}

export async function retrySession(
  store: AppStore,
  sessionId: string,
  now: number = Date.now(),
): Promise<PracticeSession> {
  const original = await store.loadSession(sessionId);
  const bundle = await store.loadSessionAnswers(sessionId);
  if (!original || !bundle) throw new Error('原会话不存在');
  const bank: BankDocument = {
    bank: {
      id: bundle.bankId,
      title: bundle.bankTitle,
      stage: 'custom',
      grade: 0,
      term: 'first',
      subject: bundle.questions[0]?.subject ?? 'mixed',
      tags: [],
      source: 'builtin',
      verificationStatus: 'unverified',
      questionCount: bundle.questions.length,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    },
    questions: bundle.questions,
    answerKeys: bundle.answerKeys,
    explanations: bundle.explanations,
    rubrics: bundle.rubrics,
    knowledgePoints: bundle.knowledgePoints,
    assets: bundle.assets,
    policies: {
      mode: original.policy.mode,
      gradingMode: 'final_submit',
      shuffleQuestions: false,
      shuffleOptions: original.policy.shuffleOptions,
      showAnswerBeforeSubmit: false,
      showAnalysisBeforeSubmit: false,
    },
  };
  return startSession(store, {
    profileId: original.profileId,
    bank,
    questionIds: original.questionIds,
    source: 'review',
    title: `${original.title} · 重练`,
    mode: original.policy.mode,
    seed: now % 0x7fffffff,
    shuffleOptions: original.policy.shuffleOptions,
  });
}

export function answeredCount(session: PracticeSession): number {
  return session.questionIds.filter((id) => {
    const response = session.responses[id];
    return !!response && isAnswered(response.value);
  }).length;
}

export function unansweredCount(session: PracticeSession): number {
  return session.questionIds.length - answeredCount(session);
}

export function responseSummary(session: PracticeSession, questionId: string): string {
  return describeResponse(session.responses[questionId]?.value);
}

export function stateAfterSubmit(result: SessionResult): SessionState {
  return result.pendingManualCount > 0 ? 'PENDING_MANUAL' : 'GRADED';
}