/** 家长模式本地 PIN：加盐哈希，仅用于防止儿童误操作，不宣称高安全性。 */
import { sha256Text } from '../core/utils/sha256';
import type { PinRecord } from '../data/defaults';

const PIN_LENGTH = 4;
const MAX_ATTEMPTS = 5;
const LOCK_MS = 5 * 60 * 1000;

export function validatePinFormat(pin: string): string | null {
  if (!new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin)) return `请输入 ${PIN_LENGTH} 位数字 PIN`;
  if (/^(\d)\1{3}$/.test(pin)) return 'PIN 不能是四位相同数字';
  if (['1234', '0000', '1111', '4321'].includes(pin)) return 'PIN 过于简单，请更换';
  return null;
}

function hash(pin: string, salt: string): string {
  return sha256Text(`${salt}:${pin}:studymate`);
}

export function createPinRecord(pin: string): PinRecord {
  const salt = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  return {
    salt,
    hash: hash(pin, salt),
    failedAttempts: 0,
    lockedUntil: 0,
  };
}

export type PinVerifyResult =
  | { ok: true; record: PinRecord }
  | { ok: false; reason: 'locked' | 'wrong' | 'missing'; record?: PinRecord; remaining?: number; lockedUntil?: number };

export function verifyPin(pin: string, record: PinRecord | null, now: number = Date.now()): PinVerifyResult {
  if (!record) return { ok: false, reason: 'missing' };
  if (record.lockedUntil > now) {
    return { ok: false, reason: 'locked', record, lockedUntil: record.lockedUntil };
  }
  if (hash(pin, record.salt) === record.hash) {
    return {
      ok: true,
      record: { ...record, failedAttempts: 0, lockedUntil: 0 },
    };
  }
  const failedAttempts = record.failedAttempts + 1;
  if (failedAttempts >= MAX_ATTEMPTS) {
    const lockedUntil = now + LOCK_MS;
    return {
      ok: false,
      reason: 'locked',
      record: { ...record, failedAttempts: 0, lockedUntil },
      lockedUntil,
    };
  }
  return {
    ok: false,
    reason: 'wrong',
    record: { ...record, failedAttempts },
    remaining: MAX_ATTEMPTS - failedAttempts,
  };
}

export function resetPinRecord(): PinRecord | null {
  return null;
}

export const PIN_RULES = { length: PIN_LENGTH, maxAttempts: MAX_ATTEMPTS, lockMs: LOCK_MS };