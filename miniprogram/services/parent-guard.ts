/**
 * 家长验证守卫：涉及档案、导入、备份、批改与删除的入口先验证 PIN。
 * 未设置 PIN 时不做拦截（家长尚未启用保护）。
 */
import type { AppStore } from '../data/store';
import { isAdultStage } from '../config/labels';
import { verifyPin } from './pin';
import { toast } from '../infrastructure/platform';

const UNLOCK_KEY = 'sm.parentUnlockAt';
const UNLOCK_TTL = 10 * 60 * 1000;

export function isParentUnlocked(): boolean {
  try {
    const at = Number(wx.getStorageSync(UNLOCK_KEY) ?? 0);
    return Date.now() - at < UNLOCK_TTL;
  } catch {
    return false;
  }
}

export function markParentUnlocked(): void {
  try {
    wx.setStorageSync(UNLOCK_KEY, Date.now());
  } catch {
    // 忽略
  }
}

export function lockParent(): void {
  try {
    wx.removeStorageSync(UNLOCK_KEY);
  } catch {
    // 忽略
  }
}

function askPin(title: string): Promise<string | null> {
  return new Promise((resolve) => {
    wx.showModal({
      title,
      editable: true,
      placeholderText: '请输入家长 PIN',
      confirmText: '确认',
      cancelText: '取消',
      success: (res) => resolve(res.confirm ? (res.content ?? '') : null),
      fail: () => resolve(null),
    } as WechatMiniprogram.ShowModalOption);
  });
}

export async function requireParent(store: AppStore, reason = '家长验证'): Promise<boolean> {
  // 成人模式下使用者即本人，不再叠加家长 PIN 门禁。
  const current = store.getCurrentProfile();
  if (current && isAdultStage(current.stage)) return true;
  const settings = store.getSettings();
  if (!settings.parentPin) return true;
  if (isParentUnlocked()) return true;
  const pin = await askPin(reason);
  if (pin === null) return false;
  const result = verifyPin(pin, settings.parentPin);
  if (result.ok) {
    if (result.record) store.patchSettings({ parentPin: result.record });
    markParentUnlocked();
    return true;
  }
  if (result.record) store.patchSettings({ parentPin: result.record });
  if (result.reason === 'locked') {
    toast('尝试次数过多，请 5 分钟后再试');
  } else if (result.reason === 'wrong') {
    toast(`PIN 错误，还可尝试 ${result.remaining ?? 0} 次`);
  } else {
    toast('请先设置家长 PIN');
  }
  return false;
}