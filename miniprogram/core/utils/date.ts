/** 本地日期与时间工具，全部基于设备本地时区。 */

const DAY_MS = 24 * 60 * 60 * 1000;

function pad(n: number): string {
  return n < 10 ? '0' + n : String(n);
}

/** 返回 yyyy-MM-dd */
export function dateKey(ts: number = Date.now()): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 返回 HH:mm */
export function timeKey(ts: number = Date.now()): string {
  const d = new Date(ts);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function dateKeyToTimestamp(key: string): number {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1).getTime();
}

export function startOfDay(ts: number = Date.now()): number {
  return dateKeyToTimestamp(dateKey(ts));
}

export function daysBetween(fromKey: string, toKey: string): number {
  return Math.round((dateKeyToTimestamp(toKey) - dateKeyToTimestamp(fromKey)) / DAY_MS);
}

export function addDays(key: string, days: number): string {
  return dateKey(dateKeyToTimestamp(key) + days * DAY_MS);
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    return `${hours}小时${minutes % 60}分`;
  }
  return minutes > 0 ? `${minutes}分${seconds}秒` : `${seconds}秒`;
}

export function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${pad(minutes)}:${pad(seconds)}`;
}

export function formatDate(ts: number): string {
  const d = new Date(ts);
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

/** 最近 n 天日期键（从旧到新，含今天）。 */
export function recentDateKeys(days: number, endTs: number = Date.now()): string[] {
  const keys: string[] = [];
  for (let i = days - 1; i >= 0; i--) {
    keys.push(dateKey(startOfDay(endTs) - i * DAY_MS));
  }
  return keys;
}

export { DAY_MS };