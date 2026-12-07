/**
 * 每日练 V4.0 小程序入口。
 * 单机优先：启动时确保本地档案与内置题库可用，不发起网络请求。
 */
import { getStore } from './data/store';

let appReady = false;

App({
  onLaunch() {
    const store = getStore();
    store
      .ensureInitialized()
      .then(() => {
        appReady = true;
      })
      .catch((err: unknown) => {
        // 只记录错误类型，不输出儿童数据
        console.error('[studymate] 初始化失败', err instanceof Error ? err.message : 'unknown');
      });
  },
  onShow() {
    // 从后台恢复时刷新每日任务由页面自行处理
  },
  onHide() {
    // 无后台定时器依赖
  },
});

export function isAppReady(): boolean {
  return appReady;
}