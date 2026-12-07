/**
 * 键值存储：仅存放小型索引与配置；大对象存文件系统。
 */

export interface KeyValueStore {
  get<T>(key: string, fallback: T): T;
  set(key: string, value: unknown): void;
  remove(key: string): void;
  keys(): string[];
}

export class WxKeyValueStore implements KeyValueStore {
  get<T>(key: string, fallback: T): T {
    try {
      const value = wx.getStorageSync(key);
      if (value === '' || value === undefined || value === null) return fallback;
      return value as T;
    } catch {
      return fallback;
    }
  }

  set(key: string, value: unknown): void {
    try {
      wx.setStorageSync(key, value);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new Error(`本地存储写入失败：${message}。请清理空间或先备份。`);
    }
  }

  remove(key: string): void {
    try {
      wx.removeStorageSync(key);
    } catch {
      // 忽略
    }
  }

  keys(): string[] {
    try {
      return wx.getStorageInfoSync().keys ?? [];
    } catch {
      return [];
    }
  }
}

export class MemoryKeyValueStore implements KeyValueStore {
  private map = new Map<string, unknown>();

  get<T>(key: string, fallback: T): T {
    return this.map.has(key) ? (this.map.get(key) as T) : fallback;
  }

  set(key: string, value: unknown): void {
    this.map.set(key, JSON.parse(JSON.stringify(value)));
  }

  remove(key: string): void {
    this.map.delete(key);
  }

  keys(): string[] {
    return Array.from(this.map.keys());
  }
}