/** 默认档案与设置。 */
import type { StudentProfile, Term, Stage, TextbookConfig } from '../core/domain/types';
import { createId } from '../core/utils/ids';

export interface PinRecord {
  salt: string;
  hash: string;
  failedAttempts: number;
  lockedUntil: number;
}

export interface AppSettings {
  theme: 'light' | 'dark' | 'system';
  fontScale: number;
  reduceMotion: boolean;
  parentPin: PinRecord | null;
  onboarding: Record<string, { version: number; doneAt: number; skipped: boolean }>;
  builtinVersion: number;
  lastBackupAt?: number;
  reviewIntervals?: number[];
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  fontScale: 1,
  reduceMotion: false,
  parentPin: null,
  onboarding: {},
  builtinVersion: 0,
};

export const PROFILE_COLORS = ['#4DB3FF', '#FF9F43', '#5AC8A8', '#B57BFF', '#FF7B9C'];

export function createProfile(
  name: string,
  stage: Stage,
  grade: number,
  term: Term,
  schoolSystem: StudentProfile['schoolSystem'] = '6-3',
): StudentProfile {
  const now = Date.now();
  return {
    id: createId('profile'),
    name: name.trim() || '小朋友',
    stage,
    grade,
    term,
    schoolSystem,
    textbooks: [],
    createdAt: now,
    updatedAt: now,
    avatarColor: PROFILE_COLORS[Math.floor(Math.random() * PROFILE_COLORS.length)],
  };
}

export function defaultTextbookConfig(
  subject: string,
  grade: number,
  term: Term,
): TextbookConfig {
  return {
    subject,
    edition: '不指定教材（通用范围）',
    editionVerified: false,
    grade,
    term,
    scopeMode: 'synced',
    verifiedScope: '',
    academicYear: '2026-2027',
  };
}