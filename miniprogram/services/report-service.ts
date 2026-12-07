/** 报告服务：把会话索引转换为报告引擎输入。 */
import type { ReportData, ReportRange, ReportSessionInput } from '../engines/report/report';
import { buildReport, rangeFor, customRange } from '../engines/report/report';
import type { AppStore } from '../data/store';
import { subjectName } from '../config/subjects';

export async function profileReport(
  store: AppStore,
  profileId: string,
  range: ReportRange,
): Promise<ReportData> {
  const sessions = store.listSessions(profileId);
  const inputs: ReportSessionInput[] = sessions
    .filter((s) => !!s.result)
    .map((s) => ({
      sessionId: s.id,
      profileId: s.profileId,
      date: s.submittedAt ?? s.createdAt,
      subject: s.subject,
      questionCount: s.questionCount,
      gradableCount: s.result?.gradableCount ?? 0,
      correctCount: s.result?.correctCount ?? 0,
      pendingManualCount: s.result?.pendingManualCount ?? 0,
      unansweredCount: s.result?.unansweredCount ?? 0,
      durationMs: s.durationMs,
      totalScore: s.result?.totalScore ?? 0,
      gradableMaxScore: s.result?.maxScore ?? 0,
    }));
  return buildReport(inputs, range, (key) => subjectName(key));
}

export function weekRange(now: number = Date.now()): ReportRange {
  return rangeFor(7, now);
}

export function monthRange(now: number = Date.now()): ReportRange {
  return rangeFor(30, now);
}

export function todayRange(now: number = Date.now()): ReportRange {
  return rangeFor(1, now);
}

export { customRange };