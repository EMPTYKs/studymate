/**
 * 文件存储：题库、会话、答案隔离文件、备份等大对象。
 * 统一 Promise 化；路径均在 USER_DATA_PATH/studymate 下。
 */
import { userDataPath } from './platform';
import { hasWx } from './platform';
import { base64ToBytes } from '../core/utils/sha256';

export interface FileStore {
  readText(path: string): Promise<string | null>;
  writeText(path: string, content: string): Promise<void>;
  writeBase64(path: string, base64: string): Promise<void>;
  readBase64(path: string): Promise<string | null>;
  exists(path: string): Promise<boolean>;
  remove(path: string): Promise<void>;
  removeDir(dir: string): Promise<void>;
  list(dir: string): Promise<string[]>;
  size(path: string): Promise<number>;
  ensureDir(dir: string): Promise<void>;
}

type Fsm = ReturnType<typeof wx.getFileSystemManager>;

function fsm(): Fsm {
  return wx.getFileSystemManager();
}

export class WxFileStore implements FileStore {
  async readText(path: string): Promise<string | null> {
    return new Promise((resolve) => {
      fsm().readFile({
        filePath: path,
        encoding: 'utf8',
        success: (res) => resolve(typeof res.data === 'string' ? res.data : null),
        fail: () => resolve(null),
      });
    });
  }

  async writeText(path: string, content: string): Promise<void> {
    await this.ensureDir(dirOf(path));
    return new Promise((resolve, reject) => {
      fsm().writeFile({
        filePath: path,
        data: content,
        encoding: 'utf8',
        success: () => resolve(),
        fail: (err) => reject(new Error(err.errMsg || '写入文件失败')),
      });
    });
  }

  async writeBase64(path: string, base64: string): Promise<void> {
    await this.ensureDir(dirOf(path));
    const bytes = base64ToBytes(base64);
    const buffer = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(buffer).set(bytes);
    return new Promise((resolve, reject) => {
      fsm().writeFile({
        filePath: path,
        data: buffer,
        success: () => resolve(),
        fail: (err: { errMsg?: string }) => reject(new Error(err?.errMsg || '写入资源失败')),
      });
    });
  }

  async readBase64(path: string): Promise<string | null> {
    return new Promise((resolve) => {
      fsm().readFile({
        filePath: path,
        encoding: 'base64',
        success: (res) => resolve(typeof res.data === 'string' ? res.data : null),
        fail: () => resolve(null),
      });
    });
  }

  async exists(path: string): Promise<boolean> {
    return new Promise((resolve) => {
      fsm().access({
        path,
        success: () => resolve(true),
        fail: () => resolve(false),
      });
    });
  }

  async remove(path: string): Promise<void> {
    return new Promise((resolve) => {
      fsm().unlink({
        filePath: path,
        success: () => resolve(),
        fail: () => resolve(),
      });
    });
  }

  async removeDir(dir: string): Promise<void> {
    return new Promise((resolve) => {
      fsm().rmdir({
        dirPath: dir,
        recursive: true,
        success: () => resolve(),
        fail: () => resolve(),
      });
    });
  }

  async list(dir: string): Promise<string[]> {
    return new Promise((resolve) => {
      fsm().readdir({
        dirPath: dir,
        success: (res) => resolve(res.files ?? []),
        fail: () => resolve([]),
      });
    });
  }

  async size(path: string): Promise<number> {
    return new Promise((resolve) => {
      fsm().stat({
        path,
        success: (res) => {
          const stats = res.stats;
          if (Array.isArray(stats)) resolve(stats[0]?.stats?.size ?? 0);
          else resolve(stats.size ?? 0);
        },
        fail: () => resolve(0),
      });
    });
  }

  async ensureDir(dir: string): Promise<void> {
    if (!dir) return;
    return new Promise((resolve, reject) => {
      fsm().mkdir({
        dirPath: dir,
        recursive: true,
        success: () => resolve(),
        fail: (err) => {
          const msg = err?.errMsg ?? '';
          if (msg.includes('already exists') || msg.includes('file already exists')) resolve();
          else reject(new Error(msg || '创建目录失败'));
        },
      });
    });
  }
}

export class MemoryFileStore implements FileStore {
  private map = new Map<string, string>();
  private binary = new Map<string, string>();

  async readText(path: string): Promise<string | null> {
    return this.map.has(path) ? (this.map.get(path) as string) : null;
  }

  async writeText(path: string, content: string): Promise<void> {
    this.map.set(path, content);
  }

  async writeBase64(path: string, base64: string): Promise<void> {
    this.binary.set(path, base64);
    this.map.set(path, '');
  }

  async readBase64(path: string): Promise<string | null> {
    return this.binary.get(path) ?? null;
  }

  async exists(path: string): Promise<boolean> {
    return this.map.has(path) || this.binary.has(path);
  }

  async remove(path: string): Promise<void> {
    this.map.delete(path);
    this.binary.delete(path);
  }

  async removeDir(dir: string): Promise<void> {
    const prefix = dir.endsWith('/') ? dir : dir + '/';
    for (const key of Array.from(this.map.keys())) {
      if (key.startsWith(prefix)) this.map.delete(key);
    }
    for (const key of Array.from(this.binary.keys())) {
      if (key.startsWith(prefix)) this.binary.delete(key);
    }
  }

  async list(dir: string): Promise<string[]> {
    const result: string[] = [];
    const prefix = dir.endsWith('/') ? dir : dir + '/';
    const keys = [...Array.from(this.map.keys()), ...Array.from(this.binary.keys())];
    for (const key of keys) {
      if (key.startsWith(prefix)) {
        const rest = key.slice(prefix.length);
        if (!rest.includes('/')) result.push(rest);
      }
    }
    return Array.from(new Set(result));
  }

  async size(path: string): Promise<number> {
    const text = this.map.get(path);
    return text ? text.length : 0;
  }

  async ensureDir(): Promise<void> {
    return;
  }
}

function dirOf(path: string): string {
  const index = path.lastIndexOf('/');
  return index > 0 ? path.slice(0, index) : path;
}

let rootCache: string | null = null;

export function dataRoot(): string {
  if (rootCache) return rootCache;
  rootCache = hasWx() ? `${userDataPath()}/studymate` : '/memory/studymate';
  return rootCache;
}

export const filePaths = {
  root: () => dataRoot(),
  bank: (bankId: string) => `${dataRoot()}/banks/${bankId}.json`,
  session: (sessionId: string) => `${dataRoot()}/sessions/${sessionId}.json`,
  sessionAnswers: (sessionId: string) => `${dataRoot()}/sessions/${sessionId}.key.json`,
  review: (profileId: string) => `${dataRoot()}/review/${profileId}.json`,
  importPreview: (taskId: string) => `${dataRoot()}/imports/${taskId}.preview.json`,
  backup: (name: string) => `${dataRoot()}/backups/${name}`,
  asset: (sha256: string, ext: string) => `${dataRoot()}/assets/${sha256}.${ext}`,
};

export function extForMime(mime: string): string {
  const map: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/webp': 'webp',
    'audio/mpeg': 'mp3',
    'audio/mp4': 'm4a',
    'audio/aac': 'aac',
    'audio/wav': 'wav',
    'audio/ogg': 'ogg',
    'audio/x-m4a': 'm4a',
  };
  return map[mime] ?? 'bin';
}