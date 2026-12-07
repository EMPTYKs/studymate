/**
 * 平台适配：所有 wx API 访问集中在此，便于降级与测试。
 */

export function hasWx(): boolean {
  return typeof wx !== 'undefined' && !!wx.getStorageSync;
}

export function getWx(): WechatMiniprogram.Wx {
  if (!hasWx()) throw new Error('当前环境不支持微信小程序 API');
  return wx;
}

export function userDataPath(): string {
  const w = getWx();
  return w.env.USER_DATA_PATH;
}

export function toast(title: string, icon: 'none' | 'success' | 'error' = 'none'): void {
  if (!hasWx()) return;
  wx.showToast({ title, icon, duration: 2000 });
}

export function showModal(
  title: string,
  content: string,
  confirmText = '确定',
  cancelText = '取消',
): Promise<boolean> {
  if (!hasWx()) return Promise.resolve(false);
  return new Promise((resolve) => {
    wx.showModal({
      title,
      content,
      confirmText,
      cancelText,
      success: (res) => resolve(!!res.confirm),
      fail: () => resolve(false),
    });
  });
}

export async function clipboardText(): Promise<string> {
  if (!hasWx()) return '';
  return new Promise((resolve) => {
    wx.getClipboardData({
      success: (res) => resolve(res.data || ''),
      fail: () => resolve(''),
    });
  });
}

export async function setClipboard(text: string): Promise<boolean> {
  if (!hasWx()) return false;
  return new Promise((resolve) => {
    wx.setClipboardData({
      data: text,
      success: () => resolve(true),
      fail: () => resolve(false),
    });
  });
}

export function navigate(url: string): void {
  if (!hasWx()) return;
  wx.navigateTo({ url });
}

export function switchTab(url: string): void {
  if (!hasWx()) return;
  wx.switchTab({ url });
}

export function redirect(url: string): void {
  if (!hasWx()) return;
  wx.redirectTo({ url });
}

export function back(delta = 1): void {
  if (!hasWx()) return;
  wx.navigateBack({ delta });
}

export function vibrate(): void {
  if (!hasWx()) return;
  try {
    wx.vibrateShort({ type: 'light' });
  } catch {
    // 忽略不支持的设备
  }
}