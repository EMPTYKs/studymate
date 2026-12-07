/**
 * 备份与迁移：本地文件备份，不默认上传云端。
 * 恢复采用合并策略：同 ID 保留本地，缺失项从备份补入，并如实报告冲突数。
 */
import type { AppStore, PromptTaskRecord, ReviewData, SessionAnswerBundle } from '../data/store';
import type { BankDocument, StudentProfile } from '../core/domain/types';
import type { PracticeSession, StudyPlan } from '../core/domain/session';
import { dateKey } from '../core/utils/date';
import { filePaths, extForMime } from '../infrastructure/files';

export const BACKUP_FORMAT = 'studymate-backup';
export const BACKUP_VERSION = 1;
export const BACKUP_SIZE_WARNING = 8 * 1024 * 1024;
export const BACKUP_SIZE_LIMIT = 16 * 1024 * 1024;

export interface BackupPayload {
  format: typeof BACKUP_FORMAT;
  version: number;
  createdAt: number;
  appVersion: string;
  counts: {
    profiles: number;
    banks: number;
    sessions: number;
    reviews: number;
    promptTasks: number;
  };
  data: {
    profiles: StudentProfile[];
    banks: BankDocument[];
    sessions: PracticeSession[];
    sessionAnswers: SessionAnswerBundle[];
    reviews: ReviewData[];
    plans: StudyPlan[];
    promptTasks: PromptTaskRecord[];
  };
}

export interface BackupResult {
  fileName: string;
  path: string;
  sizeBytes: number;
  counts: BackupPayload['counts'];
  warning?: string;
}

export async function createBackup(store: AppStore): Promise<BackupResult> {
  const profiles = store.getProfiles();
  const rawBanks = await store.allBanks();
  const assetWarnings: string[] = [];
  const banks: BankDocument[] = [];
  for (const doc of rawBanks) {
    const assets: BankDocument['assets'] = [];
    for (const asset of doc.assets) {
      if (asset.type === 'diagram') {
        assets.push(asset);
        continue;
      }
      if (asset.data) {
        assets.push(asset);
        continue;
      }
      if (!asset.path) {
        assetWarnings.push(`资源 ${asset.id} 缺少本地路径，未写入备份。`);
        assets.push(asset);
        continue;
      }
      const base64 = await store.readAsset(asset.path);
      if (!base64) {
        assetWarnings.push(`资源 ${asset.id} 文件缺失，未写入备份。`);
        assets.push(asset);
        continue;
      }
      assets.push({ ...asset, data: base64, path: undefined });
    }
    banks.push({ ...doc, assets });
  }
  const sessions: PracticeSession[] = [];
  const sessionAnswers: SessionAnswerBundle[] = [];
  const reviews: ReviewData[] = [];
  const plans: StudyPlan[] = [];

  for (const summary of store.getSessionIndex()) {
    const session = await store.loadSession(summary.id);
    if (!session) continue;
    sessions.push(session);
    const bundle = await store.loadSessionAnswers(summary.id);
    if (bundle) sessionAnswers.push(bundle);
  }
  for (const profile of profiles) {
    if (await store.reviewExists(profile.id)) {
      reviews.push(await store.loadReviewData(profile.id));
    }
    const plan = store.getPlan(profile.id);
    if (plan) plans.push(plan);
  }

  const payload: BackupPayload = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: Date.now(),
    appVersion: '0.1.0',
    counts: {
      profiles: profiles.length,
      banks: banks.length,
      sessions: sessions.length,
      reviews: reviews.length,
      promptTasks: store.getPromptTasks().length,
    },
    data: {
      profiles,
      banks,
      sessions,
      sessionAnswers,
      reviews,
      plans,
      promptTasks: store.getPromptTasks(),
    },
  };

  const text = JSON.stringify(payload);
  if (text.length > BACKUP_SIZE_LIMIT) {
    throw new Error(
      `备份数据约 ${(text.length / 1024 / 1024).toFixed(1)} MB，超过单文件建议上限。请先删除不用的题库或导出题库后重试。`,
    );
  }
  const fileName = `backup-${dateKey()}-${Date.now().toString(36)}.json`;
  const path = filePaths.backup(fileName);
  await store.writeBackupFile(path, text);
  const sizeBytes = await store.backupFileSize(path);
  store.patchSettings({ lastBackupAt: Date.now() });
  const warningParts: string[] = [];
  if (text.length > BACKUP_SIZE_WARNING) {
    warningParts.push('备份文件较大，建议尽快转移到电脑或聊天文件保存。');
  }
  if (assetWarnings.length > 0) {
    warningParts.push(`${assetWarnings.length} 个资源未能打包：${assetWarnings.slice(0, 3).join('；')}`);
  }
  return {
    fileName,
    path,
    sizeBytes,
    counts: payload.counts,
    warning: warningParts.length > 0 ? warningParts.join(' ') : undefined,
  };
}

export function parseBackup(text: string): BackupPayload {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('备份文件不是合法 JSON');
  }
  if (!raw || typeof raw !== 'object') throw new Error('备份文件结构无效');
  const payload = raw as Partial<BackupPayload>;
  if (payload.format !== BACKUP_FORMAT) throw new Error('不是「每日练」备份文件');
  if (typeof payload.version !== 'number' || payload.version > BACKUP_VERSION) {
    throw new Error('备份版本高于当前应用，请升级后再恢复');
  }
  const data = payload.data;
  if (
    !data ||
    !Array.isArray(data.profiles) ||
    !Array.isArray(data.banks) ||
    !Array.isArray(data.sessions) ||
    !Array.isArray(data.sessionAnswers) ||
    !Array.isArray(data.reviews)
  ) {
    throw new Error('备份数据缺少必要字段');
  }
  if (
    data.profiles.length > 20 ||
    data.banks.length > 200 ||
    data.sessions.length > 5000 ||
    data.sessionAnswers.length > 5000 ||
    data.reviews.length > 20
  ) {
    throw new Error('备份条目数量超出合理范围，可能不是有效备份或已损坏');
  }
  return payload as BackupPayload;
}

export interface RestoreResult {
  addedProfiles: number;
  addedBanks: number;
  addedSessions: number;
  addedReviews: number;
  addedPlans: number;
  addedPromptTasks: number;
  skipped: number;
  warnings: string[];
}

export async function restoreBackup(store: AppStore, payload: BackupPayload): Promise<RestoreResult> {
  const result: RestoreResult = {
    addedProfiles: 0,
    addedBanks: 0,
    addedSessions: 0,
    addedReviews: 0,
    addedPlans: 0,
    addedPromptTasks: 0,
    skipped: 0,
    warnings: [],
  };
  const localProfiles = store.getProfiles();
  const profileIds = new Set(localProfiles.map((p) => p.id));
  for (const profile of payload.data.profiles) {
    if (profileIds.has(profile.id)) {
      result.skipped++;
      continue;
    }
    store.upsertProfile({ ...profile, updatedAt: Date.now() });
    profileIds.add(profile.id);
    result.addedProfiles++;
  }

  const bankIndex = store.getBankIndex();
  const bankIds = new Set(bankIndex.map((b) => b.id));
  for (const bank of payload.data.banks) {
    if (bankIds.has(bank.bank.id)) {
      result.skipped++;
      continue;
    }
    // 恢复资源：Base64 写回内容寻址文件，二进制不进入银行索引
    const assets: BankDocument['assets'] = [];
    for (const asset of bank.assets) {
      if (asset.type === 'diagram') {
        assets.push(asset);
        continue;
      }
      if (asset.data) {
        const sha = asset.sha256;
        if (!sha) {
          result.warnings.push(`题库 ${bank.bank.id} 的资源 ${asset.id} 缺少 sha256，已跳过。`);
          continue;
        }
        const path = filePaths.asset(sha, extForMime(asset.mimeType));
        if (!(await store.assetExists(path))) {
          await store.writeAsset(path, asset.data);
        }
        assets.push({ ...asset, path, data: undefined });
        continue;
      }
      if (asset.path && !(await store.assetExists(asset.path))) {
        result.warnings.push(`题库 ${bank.bank.id} 的资源 ${asset.id} 在本机缺失。`);
      }
      assets.push(asset);
    }
    await store.saveBank({ ...bank, assets });
    bankIds.add(bank.bank.id);
    result.addedBanks++;
  }

  const answerMap = new Map(payload.data.sessionAnswers.map((b) => [b.sessionId, b]));
  const localSessionIds = new Set(store.getSessionIndex().map((s) => s.id));
  for (const session of payload.data.sessions) {
    if (localSessionIds.has(session.id)) {
      result.skipped++;
      continue;
    }
    await store.saveSession(session);
    const bundle = answerMap.get(session.id);
    if (bundle) {
      const assets = bundle.assets.map((asset) => {
        if (asset.type === 'diagram' || !asset.sha256) return asset;
        return { ...asset, path: filePaths.asset(asset.sha256, extForMime(asset.mimeType)) };
      });
      await store.saveSessionAnswers({ ...bundle, assets });
    }
    localSessionIds.add(session.id);
    result.addedSessions++;
  }

  for (const review of payload.data.reviews) {
    if (await store.reviewExists(review.profileId)) {
      result.skipped++;
      result.warnings.push(`档案 ${review.profileId} 已有学习记录，备份中的记录未覆盖本地。`);
      continue;
    }
    await store.saveReviewData(review);
    result.addedReviews++;
  }

  for (const plan of payload.data.plans) {
    if (store.getPlan(plan.profileId)) {
      result.skipped++;
      continue;
    }
    store.savePlan(plan);
    result.addedPlans++;
  }

  const localTaskIds = new Set(store.getPromptTasks().map((t) => t.id));
  for (const task of payload.data.promptTasks ?? []) {
    if (localTaskIds.has(task.id)) {
      result.skipped++;
      continue;
    }
    store.savePromptTask(task);
    result.addedPromptTasks++;
  }

  // 不恢复 PIN 与设备级设置，避免覆盖本地家长的隐私配置
  result.warnings.push('PIN 与隐私设置不会从备份恢复。');
  return result;
}

export function inspectBackup(payload: BackupPayload): {
  profiles: number;
  banks: number;
  sessions: number;
  questions: number;
  createdAt: number;
} {
  return {
    profiles: payload.counts.profiles,
    banks: payload.counts.banks,
    sessions: payload.counts.sessions,
    questions: payload.data.banks.reduce((sum, b) => sum + b.questions.length, 0),
    createdAt: payload.createdAt,
  };
}