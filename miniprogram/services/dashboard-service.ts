/** 首页聚合数据。 */
import type { StudentProfile, QuestionBank } from '../core/domain/types';
import type { DailyTask } from '../core/domain/session';
import type { AppStore, SessionSummary } from '../data/store';
import { getOrCreateDailyTask, dailyProgress, defaultPlan } from './daily-service';
import { countDueReviews, countActiveMistakes } from './review-service';
import { dateKey, recentDateKeys } from '../core/utils/date';

export interface WeekDay {
  date: string;
  label: string;
  active: boolean;
  today: boolean;
}

export interface DashboardSuggestion {
  title: string;
  desc: string;
  action: 'continue' | 'review' | 'practice' | 'report';
}

export interface DashboardData {
  profile: StudentProfile;
  profiles: StudentProfile[];
  daily: DailyTask;
  progress: { done: number; total: number; percent: number };
  dueCount: number;
  mistakeCount: number;
  continueSession: SessionSummary | null;
  recentBanks: QuestionBank[];
  week: WeekDay[];
  suggestion: DashboardSuggestion;
  stats: {
    totalQuestions: number;
    totalSessions: number;
    activeDays: number;
    studyMinutes: number;
  };
}

export async function loadDashboard(store: AppStore): Promise<DashboardData | null> {
  const profile = store.getCurrentProfile();
  if (!profile) return null;
  const [review, sessions] = await Promise.all([
    store.loadReviewData(profile.id),
    Promise.resolve(store.listSessions(profile.id)),
  ]);
  const dueCount = countDueReviews(review);
  const mistakeCount = countActiveMistakes(review);
  const plan = store.getPlan(profile.id) ?? defaultPlan(profile.id);
  const todaySessions = sessions.filter((s) => dateKey(s.createdAt) === dateKey());
  const daily = await getOrCreateDailyTask(store, {
    profile,
    plan,
    dueCount,
    mistakeCount,
    sessionsToday: todaySessions,
  });
  const progress = dailyProgress(daily);
  const continueSession =
    sessions.find((s) => s.state === 'PAUSED') ??
    sessions.find((s) => s.state === 'IN_PROGRESS') ??
    null;
  const bankIndex = store.getBankIndex();
  const recentBanks = bankIndex.slice(0, 3);

  const completed = sessions.filter((s) => !!s.result);
  const activeDays = new Set(sessions.map((s) => dateKey(s.createdAt))).size;
  const totalQuestions = completed.reduce((sum, s) => sum + (s.result?.gradableCount ?? 0), 0);
  const studyMs = completed.reduce((sum, s) => sum + s.durationMs, 0);

  const activeDates = new Set(sessions.map((s) => dateKey(s.createdAt)));
  const today = dateKey();
  const weekday = ['日', '一', '二', '三', '四', '五', '六'];
  const week: WeekDay[] = recentDateKeys(7).map((key) => {
    const date = new Date(`${key}T00:00:00`);
    return {
      date: key,
      label: `周${weekday[date.getDay()]}`,
      active: activeDates.has(key),
      today: key === today,
    };
  });

  let suggestion: DashboardSuggestion;
  if (continueSession) {
    suggestion = {
      title: '继续未完成的练习',
      desc: `${continueSession.title} · ${continueSession.questionCount} 题`,
      action: 'continue',
    };
  } else if (progress.percent < 100 && dueCount > 0) {
    suggestion = {
      title: '先清掉到期复习',
      desc: `有 ${dueCount} 道题到了复习时间，先复习再练新题`,
      action: 'review',
    };
  } else if (progress.percent < 100) {
    suggestion = {
      title: '开始今日练习',
      desc: `今日还有 ${Math.max(0, progress.total - progress.done)} 题，建议先做 10 题热身`,
      action: 'practice',
    };
  } else {
    suggestion = {
      title: '今日任务已完成',
      desc: mistakeCount > 0 ? `还有 ${mistakeCount} 道错题待巩固，或查看学习报告` : '看看学习报告，了解今天的收获',
      action: 'report',
    };
  }

  return {
    profile,
    profiles: store.getProfiles(),
    daily,
    progress,
    dueCount,
    mistakeCount,
    continueSession,
    recentBanks,
    week,
    suggestion,
    stats: {
      totalQuestions,
      totalSessions: completed.length,
      activeDays,
      studyMinutes: Math.round(studyMs / 60000),
    },
  };
}