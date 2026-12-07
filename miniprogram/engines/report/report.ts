/**
 * 学习报告聚合：只使用真实会话数据；无数据返回空状态，不生成虚假趋势。
 */
import { DAY_MS, dateKey, recentDateKeys, startOfDay } from '../../core/utils/date';

export interface ReportSessionInput {
  sessionId: string;
  profileId: string;
  date: number;
  subject: string;
  questionCount: number;
  gradableCount: number;
  correctCount: number;
  pendingManualCount: number;
  unansweredCount: number;
  durationMs: number;
  totalScore: number;
  gradableMaxScore: number;
}

export interface ReportRange {
  fromTs: number;
  toTs: number;
  label: string;
}

export interface DailyPoint {
  date: string;
  label: string;
  questions: number;
  correct: number;
  minutes: number;
  accuracy: number;
  hasData: boolean;
}

export interface SubjectStat {
  subject: string;
  label: string;
  questions: number;
  correct: number;
  minutes: number;
  accuracy: number;
}

export interface ReportData {
  range: ReportRange;
  totals: {
    sessions: number;
    questions: number;
    correct: number;
    pendingManual: number;
    durationMs: number;
    accuracy: number;
    activeDays: number;
  };
  daily: DailyPoint[];
  subjects: SubjectStat[];
  hasData: boolean;
  suggestions: string[];
}

export function rangeFor(days: number, now: number = Date.now()): ReportRange {
  const end = startOfDay(now) + DAY_MS - 1;
  const start = startOfDay(now) - (days - 1) * DAY_MS;
  return { fromTs: start, toTs: end, label: `最近${days}天` };
}

export function customRange(fromKey: string, toKey: string): ReportRange {
  const from = new Date(fromKey + 'T00:00:00').getTime();
  const to = new Date(toKey + 'T23:59:59').getTime();
  return { fromTs: from, toTs: to, label: `${fromKey} 至 ${toKey}` };
}

export function buildReport(
  sessions: ReportSessionInput[],
  range: ReportRange,
  subjectLabel: (key: string) => string,
): ReportData {
  const filtered = sessions.filter(
    (s) => s.date >= range.fromTs && s.date <= range.toTs && s.questionCount > 0,
  );

  const days = Math.max(
    1,
    Math.round((startOfDay(range.toTs) - startOfDay(range.fromTs)) / DAY_MS) + 1,
  );
  const keys = recentDateKeys(Math.min(days, 62), range.toTs);
  const byDay = new Map<string, { q: number; c: number; ms: number }>();
  const bySubject = new Map<string, { q: number; c: number; ms: number }>();
  let questions = 0;
  let correct = 0;
  let pendingManual = 0;
  let durationMs = 0;
  const activeDates = new Set<string>();

  for (const s of filtered) {
    const key = dateKey(s.date);
    const day = byDay.get(key) ?? { q: 0, c: 0, ms: 0 };
    day.q += s.gradableCount;
    day.c += s.correctCount;
    day.ms += s.durationMs;
    byDay.set(key, day);

    const subject = bySubject.get(s.subject) ?? { q: 0, c: 0, ms: 0 };
    subject.q += s.gradableCount;
    subject.c += s.correctCount;
    subject.ms += s.durationMs;
    bySubject.set(s.subject, subject);

    questions += s.gradableCount;
    correct += s.correctCount;
    pendingManual += s.pendingManualCount;
    durationMs += s.durationMs;
    if (s.questionCount > 0) activeDates.add(key);
  }

  const daily: DailyPoint[] = keys.map((key) => {
    const data = byDay.get(key);
    const q = data?.q ?? 0;
    return {
      date: key,
      label: key.slice(5).replace('-', '/'),
      questions: q,
      correct: data?.c ?? 0,
      minutes: Math.round((data?.ms ?? 0) / 60000),
      accuracy: q > 0 ? Math.round(((data?.c ?? 0) / q) * 100) : 0,
      hasData: q > 0,
    };
  });

  const subjects: SubjectStat[] = Array.from(bySubject.entries())
    .map(([subject, v]) => ({
      subject,
      label: subjectLabel(subject),
      questions: v.q,
      correct: v.c,
      minutes: Math.round(v.ms / 60000),
      accuracy: v.q > 0 ? Math.round((v.c / v.q) * 100) : 0,
    }))
    .sort((a, b) => b.questions - a.questions);

  const accuracy = questions > 0 ? Math.round((correct / questions) * 1000) / 10 : 0;
  const suggestions: string[] = [];
  if (filtered.length === 0) {
    suggestions.push('还没有学习记录，先完成一次练习吧。');
  } else {
    if (pendingManual > 0) {
      suggestions.push(`有 ${pendingManual} 道主观题待家长批改，批改后报告会自动重算。`);
    }
    const weakSubject = subjects
      .filter((s) => s.questions >= 5)
      .sort((a, b) => a.accuracy - b.accuracy)[0];
    if (weakSubject && weakSubject.accuracy < 70) {
      suggestions.push(
        `${weakSubject.label}正确率 ${weakSubject.accuracy}%，建议在「复习」中集中练习薄弱知识点。`,
      );
    }
    if (questions >= 20 && accuracy >= 85) {
      suggestions.push('近期正确率稳定，可适当提高难度或尝试综合组卷。');
    }
    if (durationMs > 0 && questions > 0) {
      const perQuestion = durationMs / questions / 1000;
      if (perQuestion > 90) {
        suggestions.push('平均每题用时偏长，可先做限时口算练习提升熟练度。');
      }
    }
  }

  return {
    range,
    totals: {
      sessions: filtered.length,
      questions,
      correct,
      pendingManual,
      durationMs,
      accuracy,
      activeDays: activeDates.size,
    },
    daily,
    subjects,
    hasData: filtered.length > 0,
    suggestions,
  };
}