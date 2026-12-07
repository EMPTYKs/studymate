import { getStore } from '../../../../data/store';
import { listPendingSessions, gradeManualQuestion } from '../../../../services/manual-grading';
import { requireParent } from '../../../../services/parent-guard';
import { describeResponse } from '../../../../engines/grading/grade';
import { blocksToPlainText, truncate } from '../../../../core/utils/text';
import { questionTypeLabel, formatTime } from '../../../../utils/format';
import { toast } from '../../../../infrastructure/platform';

interface PendingItem {
  questionId: string;
  index: number;
  preview: string;
  typeLabel: string;
  userAnswer: string;
  maxScore: number;
  reference: string;
  rubricText: string;
}

interface SessionRow {
  id: string;
  title: string;
  profileName: string;
  pending: number;
  time: string;
}

Page({
  data: {
    fontScale: 1,
    authorized: false,
    loading: true,
    sessions: [] as SessionRow[],
    selectedId: '',
    selectedTitle: '',
    selectedProfile: '',
    selectedSessionId: '',
    items: [] as PendingItem[],
    sessionState: '',
    saving: false,
  },

  scores: {} as Record<string, string>,

  onLoad(query: Record<string, string | undefined>) {
    const store = getStore();
    this.setData({ fontScale: store.getSettings().fontScale });
    void this.init(query.id);
  },

  async init(preselectedId?: string) {
    const store = getStore();
    await store.ensureInitialized();
    if (!(await requireParent(store, '人工批改需要家长验证'))) {
      wx.navigateBack();
      return;
    }
    const profiles = store.getProfiles();
    const nameMap = new Map(profiles.map((p) => [p.id, p.name]));
    const sessions: SessionRow[] = listPendingSessions(store).map((s) => ({
      id: s.id,
      title: s.title,
      profileName: nameMap.get(s.profileId) ?? '未知档案',
      pending: s.result?.pendingManualCount ?? 0,
      time: formatTime(s.updatedAt),
    }));
    this.setData({ authorized: true, loading: false, sessions });
    if (preselectedId) {
      await this.openSession(preselectedId);
    } else if (sessions.length === 1) {
      await this.openSession(sessions[0].id);
    }
  },

  onSessionTap(e: WechatMiniprogram.TouchEvent) {
    const id = String(e.currentTarget.dataset.id ?? '');
    if (id) void this.openSession(id);
  },

  async openSession(sessionId: string) {
    try {
      const store = getStore();
      const session = await store.loadSession(sessionId);
      const bundle = await store.loadSessionAnswers(sessionId);
      if (!session || !session.result || !bundle) {
        toast('会话数据缺失');
        return;
      }
      const profile = store.getProfiles().find((p) => p.id === session.profileId);
      const questionMap = new Map(bundle.questions.map((q) => [q.id, q]));
      const rubricMap = new Map(bundle.rubrics.map((r) => [r.questionId, r]));
      const items: PendingItem[] = [];
      session.result.questions.forEach((grade, index) => {
        if (grade.status !== 'pending_manual') return;
        const question = questionMap.get(grade.questionId);
        const rubric = rubricMap.get(grade.questionId);
        items.push({
          questionId: grade.questionId,
          index: index + 1,
          preview: question ? truncate(blocksToPlainText(question.content), 220) : '题目已删除',
          typeLabel: question ? questionTypeLabel(question.type) : '',
          userAnswer: describeResponse(session.responses[grade.questionId]?.value),
          maxScore: grade.maxScore,
          reference: rubric?.referenceAnswer ?? '（无参考答案）',
          rubricText: (rubric?.items ?? [])
            .map((i) => `${i.label}（${i.points}分）`)
            .join('；'),
        });
      });
      this.scores = {};
      this.setData({
        selectedId: sessionId,
        selectedSessionId: sessionId,
        selectedTitle: session.title,
        selectedProfile: profile?.name ?? '',
        sessionState: session.state,
        items,
      });
    } catch (err) {
      toast(err instanceof Error ? err.message : '加载批改数据失败');
    }
  },

  onScoreInput(e: WechatMiniprogram.Input) {
    const qid = String(e.currentTarget.dataset.qid ?? '');
    if (!qid) return;
    this.scores[qid] = e.detail.value;
  },

  async onSaveScore(e: WechatMiniprogram.TouchEvent) {
    if (this.data.saving) return;
    const qid = String(e.currentTarget.dataset.qid ?? '');
    const maxScore = Number(e.currentTarget.dataset.max ?? 0);
    const raw = this.scores[qid];
    const score = Number(raw);
    if (raw === undefined || raw === '' || !Number.isFinite(score)) {
      toast('请输入有效分数');
      return;
    }
    if (score < 0 || score > maxScore) {
      toast(`分数需在 0-${maxScore} 之间`);
      return;
    }
    this.setData({ saving: true });
    try {
      await gradeManualQuestion(getStore(), this.data.selectedSessionId, qid, score);
      toast('已保存评分', 'success');
      await this.openSession(this.data.selectedSessionId);
      await this.refreshList();
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存失败');
    } finally {
      this.setData({ saving: false });
    }
  },

  async refreshList() {
    const store = getStore();
    const profiles = store.getProfiles();
    const nameMap = new Map(profiles.map((p) => [p.id, p.name]));
    const sessions: SessionRow[] = listPendingSessions(store).map((s) => ({
      id: s.id,
      title: s.title,
      profileName: nameMap.get(s.profileId) ?? '未知档案',
      pending: s.result?.pendingManualCount ?? 0,
      time: formatTime(s.updatedAt),
    }));
    this.setData({ sessions });
  },

  onBackToList() {
    this.setData({ selectedId: '', items: [] });
  },
});