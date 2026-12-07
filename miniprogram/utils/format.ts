/** 页面展示格式化工具。 */
import type { StudentProfile } from '../core/domain/types';
import type { SessionState } from '../core/domain/session';
import type { MasteryLevel } from '../core/domain/session';
import { gradeLabel, isAdultStage, stageLabel, termLabel } from '../config/labels';

export function profileSummary(profile: StudentProfile): string {
  if (isAdultStage(profile.stage)) return `${stageLabel(profile.stage)} · 自定义刷题`;
  return `${stageLabel(profile.stage)} · ${gradeLabel(profile.stage, profile.grade)} · ${termLabel(profile.term)}`;
}

export function profileShort(profile: StudentProfile): string {
  return `${gradeLabel(profile.stage, profile.grade)}${profile.stage === 'kindergarten' ? '' : ''}`;
}

export function formatMinutes(ms: number): string {
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return '不足1分钟';
  if (minutes < 60) return `${minutes} 分钟`;
  return `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分`;
}

export function formatSeconds(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m < 10 ? '0' : ''}${m}:${s < 10 ? '0' : ''}${s}`;
}

export function formatTime(ts: number): string {
  const d = new Date(ts);
  const pad = (n: number) => (n < 10 ? '0' + n : String(n));
  return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function stateLabel(state: SessionState): string {
  const map: Record<SessionState, string> = {
    CREATED: '待开始',
    IN_PROGRESS: '进行中',
    PAUSED: '已暂停',
    SUBMITTING: '提交中',
    SUBMITTED: '已交卷',
    GRADED: '已批改',
    PENDING_MANUAL: '待批改',
    REVIEWED: '已复习',
    ABANDONED: '已放弃',
  };
  return map[state] ?? state;
}

export function masteryLabel(level: MasteryLevel): string {
  const map: Record<MasteryLevel, string> = {
    mastered: '已掌握',
    consolidating: '巩固中',
    weak: '薄弱',
    unlearned: '未学习',
    insufficient: '数据不足',
  };
  return map[level] ?? level;
}

export function masteryColor(level: MasteryLevel): string {
  const map: Record<MasteryLevel, string> = {
    mastered: '#15803d',
    consolidating: '#2563eb',
    weak: '#b91c1c',
    unlearned: '#6b7280',
    insufficient: '#b45309',
  };
  return map[level] ?? '#6b7280';
}

export function percent(value: number): string {
  return `${Math.round(value)}%`;
}

export function greeting(now: number = Date.now()): string {
  const hour = new Date(now).getHours();
  if (hour < 6) return '夜深了';
  if (hour < 11) return '早上好';
  if (hour < 14) return '中午好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

export function sourceLabel(source: string): string {
  const map: Record<string, string> = {
    builtin: '内置题库',
    generated: '本地生成',
    ai_generated: 'AI 生成',
    imported: '导入',
    user_created: '自建',
  };
  return map[source] ?? source;
}

export function verificationLabel(status: string): string {
  if (status === 'verified') return '已核验';
  if (status === 'user_confirmed') return '家长确认';
  return '未核验';
}

export function questionTypeLabel(type: string): string {
  const map: Record<string, string> = {
    single_choice: '单选',
    multiple_choice: '多选',
    true_false: '判断',
    fill_blank: '填空',
    number_input: '数字',
    fraction_input: '分数',
    ordering: '排序',
    matching: '匹配',
    short_answer: '简答',
    essay: '作文',
    listening: '听力',
  };
  return map[type] ?? type;
}