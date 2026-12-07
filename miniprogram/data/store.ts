/**
 * 数据仓库：集中管理档案、题库索引、会话、复习数据与设置。
 * 大对象写文件；KV 只放索引。
 */
import type {
  AnswerKey,
  Asset,
  BankDocument,
  Explanation,
  KnowledgePoint,
  Question,
  QuestionBank,
  Rubric,
  StudentProfile,
} from '../core/domain/types';
import type {
  DailyTask,
  MasteryRecord,
  MistakeRecord,
  PracticeSession,
  ReviewSchedule,
  SessionResult,
  SessionState,
  StudyPlan,
} from '../core/domain/session';
import type { ImportPreview } from '../core/domain/import';
import { createId } from '../core/utils/ids';
import { dateKey } from '../core/utils/date';
import { KeyValueStore, MemoryKeyValueStore, WxKeyValueStore } from '../infrastructure/kv';
import {
  FileStore,
  MemoryFileStore,
  WxFileStore,
  filePaths,
} from '../infrastructure/files';
import { AppSettings, DEFAULT_SETTINGS, createProfile } from './defaults';
import { getBuiltinBanks, BUILTIN_VERSION } from './builtin';

const K = {
  profiles: 'sm.profiles',
  currentProfile: 'sm.currentProfile',
  settings: 'sm.settings',
  bankIndex: 'sm.bankIndex',
  sessionIndex: 'sm.sessionIndex',
  plan: (profileId: string) => `sm.plan.${profileId}`,
  daily: (profileId: string, date: string) => `sm.daily.${profileId}.${date}`,
  promptTasks: 'sm.promptTasks',
  importTasks: 'sm.importTasks',
};

export interface SessionSummary {
  id: string;
  profileId: string;
  title: string;
  subject: string;
  source: PracticeSession['source'];
  state: SessionState;
  questionCount: number;
  createdAt: number;
  updatedAt: number;
  submittedAt?: number;
  durationMs: number;
  result?: Pick<
    SessionResult,
    | 'totalScore'
    | 'maxScore'
    | 'correctCount'
    | 'gradableCount'
    | 'pendingManualCount'
    | 'accuracy'
    | 'unansweredCount'
  >;
}

export interface SessionAnswerBundle {
  sessionId: string;
  bankId: string;
  bankTitle: string;
  bankVerification: string;
  questions: Question[];
  answerKeys: AnswerKey[];
  explanations: Explanation[];
  rubrics: Rubric[];
  knowledgePoints: KnowledgePoint[];
  assets: Asset[];
}

export interface KnowledgeStat {
  knowledgePointId: string;
  subject: string;
  correct: number;
  total: number;
  recentCorrect: number;
  recentTotal: number;
  reviewCorrect: number;
  reviewTotal: number;
  distinctQuestionIds: string[];
  difficultySum: number;
}

export interface ReviewData {
  profileId: string;
  mistakes: MistakeRecord[];
  schedules: ReviewSchedule[];
  mastery: MasteryRecord[];
  stats: Record<string, KnowledgeStat>;
  updatedAt: number;
}

export interface PromptTaskRecord {
  id: string;
  type: string;
  title: string;
  profileId: string;
  subject: string;
  stage: string;
  grade: number;
  term: string;
  count: number;
  batchIndex: number;
  totalBatches: number;
  promptVersion: string;
  protocolVersion: string;
  outputMode: 'json' | 'jsonl' | 'text';
  status: 'draft' | 'generated' | 'imported' | 'cancelled';
  createdAt: number;
  updatedAt: number;
  promptText: string;
  importedCount: number;
  bankId?: string;
}

export interface ImportTaskRecord {
  id: string;
  fileName?: string;
  format: string;
  status: string;
  createdAt: number;
  accepted: number;
  rejected: number;
  bankId?: string;
}

export class AppStore {
  constructor(
    private readonly kv: KeyValueStore,
    private readonly files: FileStore,
  ) {}

  // —— 档案 ——

  getProfiles(): StudentProfile[] {
    return this.kv.get<StudentProfile[]>(K.profiles, []);
  }

  saveProfiles(profiles: StudentProfile[]): void {
    this.kv.set(K.profiles, profiles);
  }

  getCurrentProfileId(): string {
    const id = this.kv.get<string>(K.currentProfile, '');
    if (id) return id;
    const profiles = this.getProfiles();
    return profiles[0]?.id ?? '';
  }

  getCurrentProfile(): StudentProfile | null {
    const id = this.getCurrentProfileId();
    return this.getProfiles().find((p) => p.id === id) ?? null;
  }

  setCurrentProfile(profileId: string): void {
    this.kv.set(K.currentProfile, profileId);
  }

  upsertProfile(profile: StudentProfile): void {
    const profiles = this.getProfiles();
    const index = profiles.findIndex((p) => p.id === profile.id);
    profile.updatedAt = Date.now();
    if (index >= 0) profiles[index] = profile;
    else profiles.push(profile);
    this.saveProfiles(profiles);
    if (!this.kv.get<string>(K.currentProfile, '')) this.setCurrentProfile(profile.id);
  }

  /**
   * 首次启动：确保至少一个档案与内置题库。
   * 返回是否发生了初始化（用于引导页）。
   */
  async ensureInitialized(): Promise<boolean> {
    let initialized = false;
    if (this.getProfiles().length === 0) {
      const profile = createProfile('体验学员', 'primary', 2, 'first');
      this.upsertProfile(profile);
      this.setCurrentProfile(profile.id);
      initialized = true;
    }
    const settings = this.getSettings();
    if (settings.builtinVersion < BUILTIN_VERSION) {
      await this.installBuiltinBanks();
      settings.builtinVersion = BUILTIN_VERSION;
      this.saveSettings(settings);
      initialized = true;
    }
    return initialized;
  }

  // —— 设置 ——

  getSettings(): AppSettings {
    return { ...DEFAULT_SETTINGS, ...this.kv.get<Partial<AppSettings>>(K.settings, {}) };
  }

  saveSettings(settings: AppSettings): void {
    this.kv.set(K.settings, settings);
  }

  patchSettings(patch: Partial<AppSettings>): AppSettings {
    const next = { ...this.getSettings(), ...patch };
    this.saveSettings(next);
    return next;
  }

  // —— 题库 ——

  getBankIndex(): QuestionBank[] {
    return this.kv.get<QuestionBank[]>(K.bankIndex, []);
  }

  saveBankIndex(index: QuestionBank[]): void {
    this.kv.set(K.bankIndex, index);
  }

  async loadBank(bankId: string): Promise<BankDocument | null> {
    const text = await this.files.readText(filePaths.bank(bankId));
    if (!text) return null;
    try {
      return JSON.parse(text) as BankDocument;
    } catch {
      return null;
    }
  }

  async saveBank(document: BankDocument): Promise<void> {
    await this.files.writeText(filePaths.bank(document.bank.id), JSON.stringify(document));
    const index = this.getBankIndex().filter((b) => b.id !== document.bank.id);
    index.unshift(document.bank);
    this.saveBankIndex(index);
  }

  async deleteBank(bankId: string): Promise<void> {
    await this.files.remove(filePaths.bank(bankId));
    this.saveBankIndex(this.getBankIndex().filter((b) => b.id !== bankId));
  }

  async allBanks(): Promise<BankDocument[]> {
    const index = this.getBankIndex();
    const result: BankDocument[] = [];
    for (const bank of index) {
      const doc = await this.loadBank(bank.id);
      if (doc) result.push(doc);
    }
    return result;
  }

  async installBuiltinBanks(): Promise<void> {
    const banks = getBuiltinBanks();
    for (const doc of banks) {
      const existing = await this.loadBank(doc.bank.id);
      if (!existing) await this.saveBank(doc);
    }
  }

  /** 内容寻址资源写入（导入时解码 Base64 后调用）。 */
  async writeAsset(path: string, base64: string): Promise<void> {
    await this.files.writeBase64(path, base64);
  }

  async readAsset(path: string): Promise<string | null> {
    return this.files.readBase64(path);
  }

  async assetExists(path: string): Promise<boolean> {
    return this.files.exists(path);
  }

  async removeImportPreview(taskId: string): Promise<void> {
    await this.files.remove(filePaths.importPreview(taskId));
  }

  // —— 会话 ——

  getSessionIndex(): SessionSummary[] {
    return this.kv.get<SessionSummary[]>(K.sessionIndex, []);
  }

  listSessions(profileId: string): SessionSummary[] {
    return this.getSessionIndex()
      .filter((s) => s.profileId === profileId)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async loadSession(sessionId: string): Promise<PracticeSession | null> {
    const text = await this.files.readText(filePaths.session(sessionId));
    if (!text) return null;
    try {
      return JSON.parse(text) as PracticeSession;
    } catch {
      return null;
    }
  }

  async saveSession(session: PracticeSession): Promise<void> {
    await this.files.writeText(filePaths.session(session.id), JSON.stringify(session));
    const summary: SessionSummary = {
      id: session.id,
      profileId: session.profileId,
      title: session.title,
      subject: this.sessionSubject(session),
      source: session.source,
      state: session.state,
      questionCount: session.questionIds.length,
      createdAt: session.createdAt,
      updatedAt: session.updatedAt,
      submittedAt: session.submittedAt,
      durationMs: session.accumulatedMs,
      result: session.result
        ? {
            totalScore: session.result.totalScore,
            maxScore: session.result.maxScore,
            correctCount: session.result.correctCount,
            gradableCount: session.result.gradableCount,
            pendingManualCount: session.result.pendingManualCount,
            accuracy: session.result.accuracy,
            unansweredCount: session.result.unansweredCount,
          }
        : undefined,
    };
    const index = this.getSessionIndex().filter((s) => s.id !== session.id);
    index.unshift(summary);
    this.kv.set(K.sessionIndex, index.slice(0, 500));
  }

  private sessionSubject(session: PracticeSession): string {
    return session.snapshots[0]?.subject ?? 'mixed';
  }

  async saveSessionAnswers(bundle: SessionAnswerBundle): Promise<void> {
    await this.files.writeText(
      filePaths.sessionAnswers(bundle.sessionId),
      JSON.stringify(bundle),
    );
  }

  async loadSessionAnswers(sessionId: string): Promise<SessionAnswerBundle | null> {
    const text = await this.files.readText(filePaths.sessionAnswers(sessionId));
    if (!text) return null;
    try {
      return JSON.parse(text) as SessionAnswerBundle;
    } catch {
      return null;
    }
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.files.remove(filePaths.session(sessionId));
    await this.files.remove(filePaths.sessionAnswers(sessionId));
    this.kv.set(
      K.sessionIndex,
      this.getSessionIndex().filter((s) => s.id !== sessionId),
    );
  }

  // —— 复习数据 ——

  async loadReviewData(profileId: string): Promise<ReviewData> {
    const text = await this.files.readText(filePaths.review(profileId));
    if (text) {
      try {
        return JSON.parse(text) as ReviewData;
      } catch {
        // 回退为空数据
      }
    }
    return {
      profileId,
      mistakes: [],
      schedules: [],
      mastery: [],
      stats: {},
      updatedAt: Date.now(),
    };
  }

  async saveReviewData(data: ReviewData): Promise<void> {
    data.updatedAt = Date.now();
    await this.files.writeText(filePaths.review(data.profileId), JSON.stringify(data));
  }

  async reviewExists(profileId: string): Promise<boolean> {
    return this.files.exists(filePaths.review(profileId));
  }

  // —— 计划与每日任务 ——

  getPlan(profileId: string): StudyPlan | null {
    return this.kv.get<StudyPlan | null>(K.plan(profileId), null);
  }

  savePlan(plan: StudyPlan): void {
    this.kv.set(K.plan(plan.profileId), plan);
  }

  getDailyTask(profileId: string, date: string): DailyTask | null {
    return this.kv.get<DailyTask | null>(K.daily(profileId, date), null);
  }

  saveDailyTask(task: DailyTask): void {
    this.kv.set(K.daily(task.profileId, task.date), task);
  }

  // —— AI 任务 ——

  getPromptTasks(): PromptTaskRecord[] {
    return this.kv.get<PromptTaskRecord[]>(K.promptTasks, []);
  }

  savePromptTask(task: PromptTaskRecord): void {
    const tasks = this.getPromptTasks().filter((t) => t.id !== task.id);
    tasks.unshift(task);
    this.kv.set(K.promptTasks, tasks.slice(0, 100));
  }

  removePromptTask(id: string): void {
    this.kv.set(K.promptTasks, this.getPromptTasks().filter((t) => t.id !== id));
  }

  // —— 导入任务 ——

  getImportTasks(): ImportTaskRecord[] {
    return this.kv.get<ImportTaskRecord[]>(K.importTasks, []);
  }

  saveImportTask(record: ImportTaskRecord): void {
    const tasks = this.getImportTasks().filter((t) => t.id !== record.id);
    tasks.unshift(record);
    this.kv.set(K.importTasks, tasks.slice(0, 50));
  }

  async saveImportPreview(preview: ImportPreview): Promise<void> {
    const text = JSON.stringify(preview);
    await this.files.writeText(filePaths.importPreview(preview.taskId), text);
  }

  async loadImportPreview(taskId: string): Promise<ImportPreview | null> {
    const text = await this.files.readText(filePaths.importPreview(taskId));
    if (!text) return null;
    try {
      return JSON.parse(text) as ImportPreview;
    } catch {
      return null;
    }
  }

  // —— 统计 ——

  getTodaySessions(profileId: string, now: number = Date.now()): SessionSummary[] {
    const today = dateKey(now);
    return this.getSessionIndex().filter(
      (s) => s.profileId === profileId && dateKey(s.createdAt) === today,
    );
  }

  storageInfo(): { keys: number; approximateBytes: number } {
    let bytes = 0;
    const keys = this.kv.keys();
    for (const key of keys) {
      try {
        const value = this.kv.get<unknown>(key, null);
        bytes += JSON.stringify(value)?.length ?? 0;
      } catch {
        // 忽略读取失败项
      }
    }
    return { keys: keys.length, approximateBytes: bytes };
  }

  async bankFileSize(bankId: string): Promise<number> {
    return this.files.size(filePaths.bank(bankId));
  }

  async writeBackupFile(path: string, content: string): Promise<void> {
    await this.files.writeText(path, content);
  }

  async backupFileSize(path: string): Promise<number> {
    return this.files.size(path);
  }

  async readExternalFile(path: string): Promise<string | null> {
    return this.files.readText(path);
  }

  /** 删除档案及其全部学习数据（不可恢复，调用方必须二次确认）。 */
  async deleteProfileData(profileId: string): Promise<void> {
    const sessions = this.getSessionIndex().filter((s) => s.profileId === profileId);
    for (const session of sessions) {
      await this.deleteSession(session.id);
    }
    await this.files.remove(filePaths.review(profileId));
    this.kv.remove(`sm.plan.${profileId}`);
    for (const key of this.kv.keys()) {
      if (key.startsWith(`sm.daily.${profileId}.`)) this.kv.remove(key);
    }
    const remaining = this.getProfiles().filter((p) => p.id !== profileId);
    this.saveProfiles(remaining);
    if (this.getCurrentProfileId() === profileId) {
      this.setCurrentProfile(remaining[0]?.id ?? '');
    }
  }

  /** 完全清除本机数据（含设置、题库、会话、备份与资源）。 */
  async clearAll(): Promise<void> {
    for (const key of this.kv.keys()) {
      if (key.startsWith('sm.')) this.kv.remove(key);
    }
    await this.files.removeDir(filePaths.root());
    this.kv.remove('sm.parentUnlockAt');
  }
}

let store: AppStore | null = null;

export function getStore(): AppStore {
  if (!store) {
    store = new AppStore(new WxKeyValueStore(), new WxFileStore());
  }
  return store;
}

/** 仅供测试与预览：注入内存实现。 */
export function setStore(instance: AppStore): void {
  store = instance;
}

export function createMemoryStore(): AppStore {
  return new AppStore(new MemoryKeyValueStore(), new MemoryFileStore());
}

export { createId };