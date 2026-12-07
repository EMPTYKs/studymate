/**
 * 导入服务：解析 → 校验 → 去重预览 → 用户确认 → 提交索引。
 * 预览与提交分离；资源在预览阶段按内容哈希写入本地文件。
 */
import type { ImportIssue, ImportPreview } from '../core/domain/import';
import type { BankDocument, Stage, Term } from '../core/domain/types';
import type { AppStore, ImportTaskRecord } from '../data/store';
import { parseImportText } from '../engines/import/parse';
import { validateDpqb } from '../engines/import/dpqb';
import { questionFingerprint } from '../core/utils/hash';
import { createId } from '../core/utils/ids';
import { filePaths, extForMime } from '../infrastructure/files';

export interface ImportRequest {
  text: string;
  fileName?: string;
  subject: string;
  stage: Stage;
  grade: number;
  term: Term;
  title?: string;
}

export async function prepareImport(store: AppStore, request: ImportRequest): Promise<ImportPreview> {
  if (request.text.length > 8 * 1024 * 1024) {
    throw new Error('导入内容超过 8MB，请拆分文件后重试');
  }
  const taskId = createId('import');
  const parseOutcome = parseImportText(request.text, {
    subject: request.subject,
    stage: request.stage,
    grade: request.grade,
    term: request.term,
    title: request.title,
  });

  const issues: ImportIssue[] = parseOutcome.errors.map((e) => ({ ...e }));
  let document: BankDocument | undefined;
  let accepted: string[] = [];
  let rejected: string[] = [];
  const notes = [...parseOutcome.notes];

  if (parseOutcome.raw) {
    const validated = validateDpqb(parseOutcome.raw);
    issues.push(...validated.issues);
    document = validated.document;
    accepted = [...validated.acceptedQuestionIds];
    rejected = [...validated.rejectedQuestionIds];

    if (document.questions.length > 0 && document.answerKeys.length < document.questions.length) {
      const missing = document.questions.length - document.answerKeys.length;
      issues.push({
        level: 'warning',
        code: 'ANSWER_COVERAGE_INCOMPLETE',
        message: `识别到 ${document.questions.length} 道题，仅匹配到 ${document.answerKeys.length} 个答案键，${missing} 道题可能被隔离`,
        path: '$.answerKeys',
        suggestion:
          '请检查 AI 输出的答案字段（answer、correctAnswer、正确答案、answerIndex，或顶层 answers/answerKeys），题目 ID 与答案 questionId 需一致。',
      });
    }

    // 与已有题库完全重复的题目：跳过并提示，不自动删除其他数据
    const existing = await store.allBanks();
    const fingerprints = new Map<string, string>();
    for (const bank of existing) {
      for (const q of bank.questions) {
        fingerprints.set(questionFingerprint(q), bank.bank.id);
      }
    }
    let duplicates = 0;
    const keptQuestions: BankDocument['questions'] = [];
    for (const question of document.questions) {
      const fp = questionFingerprint(question);
      if (fingerprints.has(fp)) {
        duplicates++;
        accepted = accepted.filter((id) => id !== question.id);
        rejected = rejected.filter((id) => id !== question.id);
        continue;
      }
      keptQuestions.push(question);
    }
    if (duplicates > 0) {
      issues.push({
        level: 'warning',
        code: 'DUPLICATE_QUESTION_SKIPPED',
        message: `检测到 ${duplicates} 道与现有题库完全重复的题目，已跳过`,
        path: '$.questions',
        suggestion: '如需保留，可先编辑原题库或使用不同题目 ID',
      });
    }
    document.questions = keptQuestions;
    document.answerKeys = document.answerKeys.filter((k) =>
      keptQuestions.some((q) => q.id === k.questionId),
    );
    document.explanations = document.explanations.filter((e) =>
      keptQuestions.some((q) => q.id === e.questionId),
    );
    document.rubrics = document.rubrics.filter((r) =>
      keptQuestions.some((q) => q.id === r.questionId),
    );
    document.bank.questionCount = keptQuestions.length;

    // 资源转存：内容寻址，预览中不保留 Base64
    for (const asset of document.assets) {
      if (asset.type === 'image' || asset.type === 'audio') {
        if (asset.data) {
          const ext = extForMime(asset.mimeType);
          const path = filePaths.asset(asset.sha256 ?? createId('asset'), ext);
          await store.writeAsset(path, asset.data);
          asset.path = path;
          delete asset.data;
        }
      }
    }
  }

  const duplicateCount = countDuplicates(issues);
  const preview: ImportPreview = {
    taskId,
    fileName: request.fileName,
    format: parseOutcome.format,
    bankTitle: document?.bank.title ?? request.title ?? '未识别题库',
    totalQuestions: document ? document.questions.length + rejected.length : rejected.length,
    validQuestions: accepted.length,
    duplicateQuestions: duplicateCount,
    issues: issues.filter((i) => i.level === 'error'),
    warnings: issues.filter((i) => i.level === 'warning'),
    acceptedQuestionIds: accepted,
    rejectedQuestionIds: rejected,
    document,
    notes,
    createdAt: Date.now(),
  };

  await store.saveImportPreview(preview);
  const record: ImportTaskRecord = {
    id: taskId,
    fileName: request.fileName,
    format: parseOutcome.format,
    status: issues.some((i) => i.level === 'error') && !document ? 'failed' : 'validated',
    createdAt: Date.now(),
    accepted: accepted.length,
    rejected: rejected.length,
  };
  store.saveImportTask(record);
  return preview;
}

function countDuplicates(issues: ImportIssue[]): number {
  const hit = issues.find((i) => i.code === 'DUPLICATE_QUESTION_SKIPPED');
  if (!hit) return 0;
  const match = hit.message.match(/(\d+)\s*道/);
  return match ? Number(match[1]) : 0;
}

export interface CommitImportResult {
  bankId: string;
  imported: number;
  renamedBank: boolean;
}

export async function commitImport(store: AppStore, taskId: string): Promise<CommitImportResult> {
  const preview = await store.loadImportPreview(taskId);
  if (!preview || !preview.document) throw new Error('导入预览不存在或已失效，请重新解析');
  if (preview.acceptedQuestionIds.length === 0) throw new Error('没有可导入的有效题目');
  if (preview.issues.some((i) => i.level === 'error' && i.code === 'NO_VALID_QUESTION')) {
    throw new Error('导入校验未通过');
  }
  const document = preview.document;
  let renamedBank = false;
  const existing = await store.loadBank(document.bank.id);
  if (existing) {
    document.bank.id = `${document.bank.id}_${Date.now().toString(36)}`;
    document.bank.title = `${document.bank.title}（导入副本）`;
    renamedBank = true;
  }
  document.bank.updatedAt = Date.now();
  document.bank.createdAt = Date.now();
  document.bank.questionCount = document.questions.length;
  await store.saveBank(document);
  const record: ImportTaskRecord = {
    id: taskId,
    format: preview.format,
    status: 'committed',
    createdAt: preview.createdAt,
    accepted: preview.acceptedQuestionIds.length,
    rejected: preview.rejectedQuestionIds.length,
    bankId: document.bank.id,
  };
  store.saveImportTask(record);
  await store.removeImportPreview(taskId);
  return {
    bankId: document.bank.id,
    imported: document.questions.length,
    renamedBank,
  };
}

export function summarizeIssues(issues: ImportIssue[]): string {
  if (issues.length === 0) return '无问题';
  const errors = issues.filter((i) => i.level === 'error').length;
  const warnings = issues.length - errors;
  return `${errors} 个错误，${warnings} 个提示`;
}