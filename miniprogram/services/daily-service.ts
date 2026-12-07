/** 每日任务：按本地日期幂等生成，不依赖后台定时器。 */
import type { DailyTask, DailyTaskItem, SessionState, StudyPlan } from '../core/domain/session';
import type { StudentProfile } from '../core/domain/types';
import type { AppStore, SessionSummary } from '../data/store';
import { dateKey } from '../core/utils/date';
import { deterministicId } from '../core/utils/ids';

export interface DailyTaskContext {
  profile: StudentProfile;
  plan: StudyPlan | null;
  dueCount: number;
  mistakeCount: number;
  sessionsToday: SessionSummary[];
  now?: number;
}

const DEFAULT_DAILY_QUESTIONS = 10;

export function buildDailyTask(context: DailyTaskContext): DailyTask {
  const now = context.now ?? Date.now();
  const date = dateKey(now);
  const target = clamp(context.plan?.dailyQuestions ?? DEFAULT_DAILY_QUESTIONS, 3, 100);
  const practiceSessions = context.sessionsToday.filter((s) => s.source !== 'review');
  const reviewSessions = context.sessionsToday.filter((s) => s.source === 'review');
  const practiceDone = Math.min(
    target,
    practiceSessions.reduce((sum, s) => sum + s.questionCount, 0),
  );
  const items: DailyTaskItem[] = [
    {
      id: 'practice',
      kind: 'practice',
      title: '每日练习',
      subject: context.plan?.subjectKeys[0] ?? 'math',
      targetCount: target,
      doneCount: practiceDone,
      route: 'tab:specialty',
    },
  ];
  if (context.dueCount > 0) {
    items.push({
      id: 'review',
      kind: 'review',
      title: '到期复习',
      subject: 'mixed',
      targetCount: context.dueCount,
      doneCount: Math.min(
        context.dueCount,
        reviewSessions.reduce((sum, s) => sum + s.questionCount, 0),
      ),
      route: 'tab:review',
    });
  }
  if (context.mistakeCount > 0 && context.dueCount === 0) {
    items.push({
      id: 'mistakes',
      kind: 'review',
      title: '错题巩固',
      subject: 'mixed',
      targetCount: Math.min(context.mistakeCount, 10),
      doneCount: 0,
      route: 'tab:review',
    });
  }
  const id = deterministicId('daily', [context.profile.id, date]);
  return {
    id,
    profileId: context.profile.id,
    date,
    items,
    createdAt: now,
    updatedAt: now,
  };
}

export async function getOrCreateDailyTask(
  store: AppStore,
  context: DailyTaskContext,
): Promise<DailyTask> {
  const now = context.now ?? Date.now();
  const date = dateKey(now);
  const existing = store.getDailyTask(context.profile.id, date);
  const computed = buildDailyTask(context);
  if (existing) {
    // 保持当天任务 ID 与目标稳定，仅刷新完成进度与过期复习数量
    const updated: DailyTask = {
      ...existing,
      items: computed.items,
      updatedAt: now,
    };
    store.saveDailyTask(updated);
    return updated;
  }
  store.saveDailyTask(computed);
  return computed;
}

export function dailyProgress(task: DailyTask): { done: number; total: number; percent: number } {
  const done = task.items.reduce((sum, i) => sum + Math.min(i.doneCount, i.targetCount), 0);
  const total = task.items.reduce((sum, i) => sum + i.targetCount, 0);
  return {
    done,
    total,
    percent: total > 0 ? Math.round((done / total) * 100) : 0,
  };
}

export function defaultPlan(profileId: string): StudyPlan {
  const now = Date.now();
  return {
    id: deterministicId('plan', [profileId, 'default']),
    profileId,
    template: 'daily_20',
    name: '每日 20 题',
    dailyQuestions: 20,
    minutes: 15,
    subjectKeys: ['math', 'chinese', 'english'],
    active: true,
    createdAt: now,
    updatedAt: now,
  };
}

export function taskItemState(item: DailyTaskItem): 'done' | 'doing' | 'todo' {
  if (item.doneCount >= item.targetCount) return 'done';
  if (item.doneCount > 0) return 'doing';
  return 'todo';
}

export function sessionCountsFor(
  sessions: SessionSummary[],
  state: SessionState | null = null,
): number {
  return sessions.filter((s) => (state ? s.state === state : true)).length;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.floor(value)));
}