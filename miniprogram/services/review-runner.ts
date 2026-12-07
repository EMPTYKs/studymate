/** 从多个题库组合题目并开始复习/重练会话。 */
import type { BankDocument, QuestionBank } from '../core/domain/types';
import type { AppStore } from '../data/store';
import type { PracticeSession } from '../core/domain/session';
import { startSession } from './practice-service';
import { expandMaterials } from '../utils/materials';

export interface QuestionRef {
  bankId: string;
  questionId: string;
}

export interface CombinedResult {
  bank: BankDocument;
  missing: QuestionRef[];
  duplicate: number;
}

export async function combineQuestionRefs(
  store: AppStore,
  refs: QuestionRef[],
  meta: { title: string; stage: QuestionBank['stage']; grade: number; term: QuestionBank['term'] },
): Promise<CombinedResult> {
  const bankIds = Array.from(new Set(refs.map((r) => r.bankId)));
  const docs = new Map<string, BankDocument>();
  for (const id of bankIds) {
    const doc = await store.loadBank(id);
    if (doc) docs.set(id, doc);
  }
  const questions: BankDocument['questions'] = [];
  const answerKeys: BankDocument['answerKeys'] = [];
  const explanations: BankDocument['explanations'] = [];
  const rubrics: BankDocument['rubrics'] = [];
  const assets: BankDocument['assets'] = [];
  const knowledgePoints = new Map<string, BankDocument['knowledgePoints'][number]>();
  const missing: QuestionRef[] = [];
  const seen = new Set<string>();
  let duplicate = 0;
  const now = Date.now();

  for (const ref of refs) {
    const key = `${ref.bankId}:${ref.questionId}`;
    if (seen.has(key)) {
      duplicate++;
      continue;
    }
    seen.add(key);
    const doc = docs.get(ref.bankId);
    const rawQuestion = doc?.questions.find((q) => q.id === ref.questionId);
    if (!doc || !rawQuestion) {
      missing.push(ref);
      continue;
    }
    const question =
      doc.materials && doc.materials.length > 0
        ? expandMaterials(rawQuestion, doc.materials)
        : rawQuestion;
    questions.push(question);
    const key1 = doc.answerKeys.find((k) => k.questionId === ref.questionId);
    if (key1) answerKeys.push(key1);
    const exp = doc.explanations.find((e) => e.questionId === ref.questionId);
    if (exp) explanations.push(exp);
    const rubric = doc.rubrics.find((r) => r.questionId === ref.questionId);
    if (rubric) rubrics.push(rubric);
    question.knowledgePointIds.forEach((kpId) => {
      const kp = doc.knowledgePoints.find((k) => k.id === kpId);
      if (kp) knowledgePoints.set(kp.id, kp);
    });
    draftAssets(doc, question, assets);
  }

  const bank: BankDocument = {
    bank: {
      id: `bank_review_${now}`,
      title: meta.title,
      stage: meta.stage,
      grade: meta.grade,
      term: meta.term,
      subject: questions[0]?.subject ?? 'mixed',
      tags: ['复习', '组卷'],
      source: 'generated',
      verificationStatus: 'unverified',
      questionCount: questions.length,
      revision: 1,
      createdAt: now,
      updatedAt: now,
      description: '由错题/到期复习题目组合生成，用于本次练习。',
    },
    questions,
    answerKeys,
    explanations,
    rubrics,
    knowledgePoints: Array.from(knowledgePoints.values()),
    assets,
    policies: {
      mode: 'practice',
      gradingMode: 'final_submit',
      shuffleQuestions: false,
      shuffleOptions: true,
      showAnswerBeforeSubmit: false,
      showAnalysisBeforeSubmit: false,
    },
  };
  return { bank, missing, duplicate };
}

function draftAssets(
  doc: BankDocument,
  question: BankDocument['questions'][number],
  target: BankDocument['assets'],
) {
  question.content.forEach((block) => {
    if (!block.assetId) return;
    if (target.some((a) => a.id === block.assetId)) return;
    const asset = doc.assets.find((a) => a.id === block.assetId);
    if (asset) target.push(asset);
  });
}

export async function startQuestionSession(
  store: AppStore,
  profileId: string,
  refs: QuestionRef[],
  title: string,
  source: PracticeSession['source'],
  seed?: number,
): Promise<{ session: PracticeSession; missing: QuestionRef[] }> {
  const profile = store.getProfiles().find((p) => p.id === profileId);
  if (!profile) throw new Error('档案不存在');
  const combined = await combineQuestionRefs(store, refs, {
    title,
    stage: profile.stage,
    grade: profile.grade,
    term: profile.term,
  });
  if (combined.bank.questions.length === 0) {
    throw new Error('相关题目已不存在，无法开始练习');
  }
  const session = await startSession(store, {
    profileId,
    bank: combined.bank,
    source,
    title,
    seed: seed ?? Date.now() % 0x7fffffff,
    shuffleOptions: true,
  });
  return { session, missing: combined.missing };
}