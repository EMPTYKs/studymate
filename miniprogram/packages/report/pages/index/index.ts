import { getStore } from '../../../../data/store';
import { profileReport, todayRange, weekRange, monthRange } from '../../../../services/report-service';
import type { ReportData, ReportRange } from '../../../../engines/report/report';
import { buildPrompt } from '../../../../engines/prompt/prompt-builder';
import { stageLabel, gradeLabel, termLabel } from '../../../../config/labels';
import { setClipboard, toast } from '../../../../infrastructure/platform';

interface DailyBar {
  label: string;
  questions: number;
  accuracy: number;
  height: number;
  hasData: boolean;
}

interface SubjectRow {
  label: string;
  questions: number;
  accuracy: number;
  minutes: number;
  percent: number;
}

Page({
  data: {
    fontScale: 1,
    loading: true,
    profileName: '',
    rangeIndex: 1,
    rangeLabel: '',
    ranges: ['今天', '最近7天', '最近30天'],
    hasData: false,
    totals: {
      questions: 0,
      correct: 0,
      accuracy: 0,
      pendingManual: 0,
      activeDays: 0,
      sessions: 0,
      minutes: 0,
    },
    daily: [] as DailyBar[],
    subjects: [] as SubjectRow[],
    suggestions: [] as string[],
    copying: false,
  },

  onShow() {
    void this.load();
  },

  onRangeTap(e: WechatMiniprogram.TouchEvent) {
    const index = Number(e.currentTarget.dataset.index);
    this.setData({ rangeIndex: index }, () => {
      void this.load();
    });
  },

  currentRange(): ReportRange {
    if (this.data.rangeIndex === 0) return todayRange();
    if (this.data.rangeIndex === 2) return monthRange();
    return weekRange();
  },

  async load() {
    try {
      const store = getStore();
      this.setData({ fontScale: store.getSettings().fontScale });
      await store.ensureInitialized();
      const profile = store.getCurrentProfile();
      if (!profile) {
        this.setData({ loading: false });
        return;
      }
      const range = this.currentRange();
      const report = await profileReport(store, profile.id, range);
      this.apply(report, profile.name);
    } catch (err) {
      this.setData({ loading: false });
      toast(err instanceof Error ? err.message : '加载报告失败');
    }
  },

  apply(report: ReportData, profileName: string) {
    const maxQuestions = Math.max(1, ...report.daily.map((d) => d.questions));
    const daily: DailyBar[] = report.daily.map((d) => ({
      label: d.label,
      questions: d.questions,
      accuracy: d.accuracy,
      height: Math.max(4, Math.round((d.questions / maxQuestions) * 100)),
      hasData: d.hasData,
    }));
    const maxSubject = Math.max(1, ...report.subjects.map((s) => s.questions));
    const subjects: SubjectRow[] = report.subjects.map((s) => ({
      label: s.label,
      questions: s.questions,
      accuracy: s.accuracy,
      minutes: s.minutes,
      percent: Math.round((s.questions / maxSubject) * 100),
    }));
    this.setData({
      loading: false,
      profileName,
      rangeLabel: report.range.label,
      hasData: report.hasData,
      totals: {
        questions: report.totals.questions,
        correct: report.totals.correct,
        accuracy: report.totals.accuracy,
        pendingManual: report.totals.pendingManual,
        activeDays: report.totals.activeDays,
        sessions: report.totals.sessions,
        minutes: Math.round(report.totals.durationMs / 60000),
      },
      daily,
      subjects,
      suggestions: report.suggestions,
    });
  },

  async onCopyAnalysis() {
    if (!this.data.hasData || this.data.copying) return;
    this.setData({ copying: true });
    try {
      const store = getStore();
      const profile = store.getCurrentProfile();
      if (!profile) return;
      const t = this.data.totals;
      const subjectText = this.data.subjects
        .map((s) => `${s.label} ${s.questions}题/正确率${s.accuracy}%`)
        .join('；');
      const stats = `区间：${this.data.rangeLabel}；总题量：${t.questions}；正确：${t.correct}；客观正确率：${t.accuracy}%；待批改：${t.pendingManual}；活跃天数：${t.activeDays}；学习时长：${t.minutes} 分钟；科目：${subjectText}。不含姓名、学校、照片或原始答题文本。`;
      const built = buildPrompt({
        taskType: 'report_analysis',
        stage: profile.stage,
        stageLabel: stageLabel(profile.stage),
        gradeLabel: gradeLabel(profile.stage, profile.grade),
        termLabel: termLabel(profile.term),
        subjectLabel: '综合',
        scope: '不适用',
        count: 0,
        batchIndex: 1,
        totalBatches: 1,
        taskId: `report_${Date.now()}`,
        outputMode: 'text',
        anonymizedStats: stats,
      });
      const ok = await setClipboard(built.prompt);
      toast(ok ? '匿名分析提示词已复制' : '复制失败');
    } finally {
      this.setData({ copying: false });
    }
  },
});