/** AI 工坊服务：生成提示词、保存任务记录，不调用任何外部模型。 */
import type { StudentProfile } from '../core/domain/types';
import type { AppStore, PromptTaskRecord } from '../data/store';
import {
  buildPrompt,
  PROMPT_TASKS,
  PromptTaskType,
  PromptDistributionItem,
} from '../engines/prompt/prompt-builder';
import { SUBJECT_MAP, subjectFamily } from '../config/subjects';
import { gradeLabel, stageLabel, termLabel } from '../config/labels';
import { scopeFor, scopePromptText } from '../config/scope';
import { createId } from '../core/utils/ids';

export interface CreatePromptInput {
  profile: StudentProfile;
  taskType: PromptTaskType;
  subjectKey: string;
  count: number;
  batchIndex?: number;
  totalBatches?: number;
  userRequirements?: string;
  includeSpeech?: boolean;
  includeImages?: boolean;
  outputMode?: 'json' | 'jsonl' | 'text';
  variationLevel?: 1 | 2 | 3 | 4 | 5;
}

export function defaultDistribution(subjectKey: string, count: number): PromptDistributionItem[] {
  const subject = SUBJECT_MAP[subjectKey];
  const types = subject?.types.filter((t) => t !== 'essay') ?? ['single_choice', 'fill_blank'];
  const usable = types.slice(0, 3);
  const each = Math.floor(count / Math.max(1, usable.length));
  const remainder = count - each * usable.length;
  return usable.map((type, i) => ({
    type,
    count: each + (i === 0 ? remainder : 0),
    difficulty: i === 0 ? 1 : Math.min(3, i + 1),
  }));
}

export interface CreateCustomPromptInput {
  profile: StudentProfile;
  /** 考试/学习场景，例如：公务员考试（行测）、考博英语、教师资格证 */
  scenario: string;
  /** 科目或内容，例如：行测、申论、考博英语、专业课 */
  subjectLabel: string;
  /** 考察范围/补充要求 */
  scope: string;
  /** 自定义题型/配比，例如“单选50%、判断20%、填空30%” */
  typePlan?: string;
  /** 用户自己写的提示词正文 */
  promptBody: string;
  count: number;
  batchIndex?: number;
  totalBatches?: number;
  includeSpeech?: boolean;
  includeImages?: boolean;
  outputMode?: 'json' | 'jsonl' | 'text';
}

export function createPromptTask(store: AppStore, input: CreatePromptInput): PromptTaskRecord {
  const taskId = createId('prompt');
  const subject = SUBJECT_MAP[input.subjectKey];
  const textbook = input.profile.textbooks.find((t) => t.subject === input.subjectKey);
  const family = subjectFamily(input.subjectKey);
  const scope = scopeFor(input.profile.stage, input.profile.grade, family);
  const taskDef = PROMPT_TASKS.find((t) => t.key === input.taskType);
  const count = Math.max(1, Math.min(200, Math.floor(input.count)));

  const built = buildPrompt({
    taskType: input.taskType,
    stage: input.profile.stage,
    stageLabel: stageLabel(input.profile.stage),
    gradeLabel: gradeLabel(input.profile.stage, input.profile.grade),
    termLabel: termLabel(input.profile.term),
    subjectLabel: subject?.name ?? input.subjectKey,
    subjectKey: input.subjectKey,
    edition: textbook?.edition ?? '自定义/未绑定',
    region: '本地通用',
    schoolSystem: input.profile.schoolSystem,
    verifiedScope: textbook?.editionVerified ? textbook.verifiedScope : '无（教材未核验）',
    scope: scopePromptText(scope),
    excludedScope: textbook?.excludedScope ?? (scope ? scope.excluded.join('、') : undefined),
    count,
    batchIndex: input.batchIndex ?? 1,
    totalBatches: input.totalBatches ?? 1,
    taskId,
    distribution: defaultDistribution(input.subjectKey, count),
    outputMode: input.outputMode ?? 'json',
    userRequirements: input.userRequirements,
    includeSpeech: input.includeSpeech ?? false,
    includeImages: input.includeImages ?? false,
    variationLevel: input.variationLevel,
  });

  const now = Date.now();
  const record: PromptTaskRecord = {
    id: taskId,
    type: input.taskType,
    title: `${taskDef?.label ?? input.taskType} · ${subject?.name ?? input.subjectKey} · ${count}题`,
    profileId: input.profile.id,
    subject: input.subjectKey,
    stage: input.profile.stage,
    grade: input.profile.grade,
    term: input.profile.term,
    count,
    batchIndex: input.batchIndex ?? 1,
    totalBatches: input.totalBatches ?? 1,
    promptVersion: built.promptVersion,
    protocolVersion: '3.0.0',
    outputMode: built.outputMode,
    status: 'generated',
    createdAt: now,
    updatedAt: now,
    promptText: built.prompt,
    importedCount: 0,
  };
  store.savePromptTask(record);
  return record;
}

/** 考公、考博、职业考试或任意自定义场景的提示词。 */
export function createCustomPromptTask(
  store: AppStore,
  input: CreateCustomPromptInput,
): PromptTaskRecord {
  const taskId = createId('prompt');
  const count = Math.max(1, Math.min(200, Math.floor(input.count)));
  const scenario = input.scenario.trim() || '自定义考试/学习场景';
  const subjectLabel = input.subjectLabel.trim() || '综合';
  const scope = input.scope.trim() || '按自定义要求与典型考点';
  const promptBody =
    input.promptBody.trim() ||
    '请按场景与科目正常出题，覆盖典型考点，难度递进，题目原创且无歧义。';

  const built = buildPrompt({
    taskType: 'custom_prompt',
    stage: 'custom',
    stageLabel: '自定义',
    gradeLabel: '',
    termLabel: '',
    subjectLabel,
    subjectKey: 'custom',
    scope,
    excludedScope: undefined,
    count,
    batchIndex: input.batchIndex ?? 1,
    totalBatches: input.totalBatches ?? 1,
    taskId,
    distribution: [],
    outputMode: input.outputMode ?? 'json',
    includeSpeech: input.includeSpeech ?? false,
    includeImages: input.includeImages ?? false,
    customScenario: scenario,
    customSubjectLabel: subjectLabel,
    customTypePlan: input.typePlan?.trim() || undefined,
    customPromptBody: promptBody,
  });

  const now = Date.now();
  const record: PromptTaskRecord = {
    id: taskId,
    type: 'custom_prompt',
    title: `${scenario} · ${subjectLabel} · ${count}题`,
    profileId: input.profile.id,
    subject: 'custom',
    stage: 'custom',
    grade: 0,
    term: input.profile.term,
    count,
    batchIndex: input.batchIndex ?? 1,
    totalBatches: input.totalBatches ?? 1,
    promptVersion: built.promptVersion,
    protocolVersion: '3.0.0',
    outputMode: built.outputMode,
    status: 'generated',
    createdAt: now,
    updatedAt: now,
    promptText: built.prompt,
    importedCount: 0,
  };
  store.savePromptTask(record);
  return record;
}

export function promptTaskLabel(task: PromptTaskRecord): string {
  return task.title;
}

export function updatePromptTask(
  store: AppStore,
  taskId: string,
  patch: Partial<PromptTaskRecord>,
): PromptTaskRecord | null {
  const tasks = store.getPromptTasks();
  const task = tasks.find((t) => t.id === taskId);
  if (!task) return null;
  const updated = { ...task, ...patch, updatedAt: Date.now() };
  store.savePromptTask(updated);
  return updated;
}

export const PROMPT_TASK_OPTIONS = PROMPT_TASKS;