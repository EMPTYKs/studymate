/**
 * 提示词导出：写入本地 txt 文件，并优先调用微信文件转发。
 * 不支持转发时回退到剪贴板，保证用户始终能拿到内容。
 */
import { hasWx, setClipboard } from '../infrastructure/platform';

export type PromptExportMode = 'shared' | 'clipboard' | 'failed';

export interface PromptExportResult {
  mode: PromptExportMode;
  filePath?: string;
  error?: string;
}

function fs(): WechatMiniprogram.FileSystemManager {
  return wx.getFileSystemManager();
}

function writeText(filePath: string, content: string): Promise<void> {
  return new Promise((resolve, reject) => {
    fs().writeFile({
      filePath,
      data: content,
      encoding: 'utf8',
      success: () => resolve(),
      fail: (err) => reject(new Error(err.errMsg || '写入文件失败')),
    });
  });
}

function mkdir(dir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    fs().mkdir({
      dirPath: dir,
      recursive: true,
      success: () => resolve(),
      fail: (err) => {
        const msg = err?.errMsg ?? '';
        if (msg.includes('already exists')) resolve();
        else reject(new Error(msg || '创建目录失败'));
      },
    });
  });
}

export async function exportPromptText(content: string, titleHint = ''): Promise<PromptExportResult> {
  if (!hasWx()) return { mode: 'failed', error: '当前环境不支持文件导出' };
  try {
    const dir = `${wx.env.USER_DATA_PATH}/exports`;
    await mkdir(dir);
    const stamp = new Date();
    const pad = (n: number) => (n < 10 ? '0' + n : String(n));
    const date = `${stamp.getFullYear()}${pad(stamp.getMonth() + 1)}${pad(stamp.getDate())}-${pad(stamp.getHours())}${pad(stamp.getMinutes())}`;
    const safeTitle = titleHint.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 20);
    const fileName = `${safeTitle || 'prompt'}-${date}.txt`;
    const filePath = `${dir}/${fileName}`;
    await writeText(filePath, content);

    if (typeof wx.shareFileMessage === 'function') {
      try {
        await new Promise<void>((resolve, reject) => {
          wx.shareFileMessage({
            filePath,
            fileName,
            success: () => resolve(),
            fail: () => reject(new Error('文件转发未完成')),
          });
        });
        return { mode: 'shared', filePath };
      } catch {
        // 用户取消或平台不支持时回退剪贴板
      }
    }
    const copied = await setClipboard(content);
    return copied
      ? { mode: 'clipboard', filePath }
      : { mode: 'failed', filePath, error: '文件已保存，但转发与剪贴板均不可用' };
  } catch (err) {
    const copied = await setClipboard(content);
    if (copied) return { mode: 'clipboard' };
    return {
      mode: 'failed',
      error: err instanceof Error ? err.message : '导出失败',
    };
  }
}