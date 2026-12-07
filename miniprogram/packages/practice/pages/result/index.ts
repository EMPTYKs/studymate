import { getStore } from '../../../../data/store';
import type { PracticeSession } from '../../../../core/domain/session';
import type { Question } from '../../../../core/domain/types';
import type { SessionAnswerBundle } from '../../../../data/store';
import {
  submitSession,
  retrySession,
  responseSummary,
} from '../../../../services/practice-service';
import { describeAnswerRule } from '../../../../engines/grading/grade';
import { modeOf } from '../../../../config/stages';
import { blocksToPlainText, truncate } from '../../../../core/utils/text';
import { formatTime, formatSeconds, stateLabel, questionTypeLabel } from '../../../../utils/format';
import { navigate, switchTab, toast } from '../../../../infrastructure/platform';

interface ResultItem {
  questionId: string;
  index: number;
  preview: string;
  typeLabel: string;
  status: 'correct' | 'incorrect' | 'partial' | 'unanswered' | 'pending_manual' | 'invalid';
  statusText: string;
  scoreText: string;
  userAnswer: string;
  correctAnswer: string;
  explanation: string;
  steps: string[];
  mistakes: string[];
  knowledgePoints: string;
}

Page({
  data: {
    fontScale: 1,
    isAdult: false,
    loading: true,
    error: '',
    sessionId: '',
    title: '',
    stateText: '',
    scoreText: '0',
    maxScoreText: '0',
    accuracyText: '0%',
    pendingCount: 0,
    unansweredCount: 0,
    durationText: '',
    submittedText: '',
    items: [] as ResultItem[],
    filteredItems: [] as ResultItem[],
    filter: 'all' as 'all' | 'wrong' | 'pending',
    wrongCount: 0,
    pendingOnly: false,
    retrying: false,
  },

  onLoad(query: Record<string, string | undefined>) {
    const id = query.id ?? '';
    const store = getStore();
    const profile = store.getCurrentProfile();
    this.setData({
      sessionId: id,
      fontScale: store.getSettings().fontScale,
      isAdult: profile ? modeOf(profile.stage) === 'adult' : false,
    });
    if (!id) {
      this.setData({ loading: false, error: '缺少会话参数' });
      return;
    }
    void this.load(id);
  },

  async load(id: string) {
    try {
      const store = getStore();
      let session = await store.loadSession(id);
      if (!session) {
        this.setData({ loading: false, error: '找不到本次练习记录' });
        return;
      }
      if (session.state === 'SUBMITTING' || (session.state === 'SUBMITTED' && !session.result)) {
        const submitted = await submitSession(store, id);
        session = submitted.session;
      }
      if (!session.result) {
        this.setData({ loading: false, error: '本次练习尚未交卷，无法查看结果' });
        return;
      }
      const bundle = await store.loadSessionAnswers(id);
      if (!bundle) {
        this.setData({ loading: false, error: '答案快照已缺失，无法展示解析' });
        return;
      }
      this.apply(session, bundle);
    } catch (err) {
      this.setData({
        loading: false,
        error: err instanceof Error ? err.message : '加载结果失败',
      });
    }
  },

  apply(session: PracticeSession, bundle: SessionAnswerBundle) {
    const result = session.result;
    if (!result) return;
    const questionMap = new Map(bundle.questions.map((q) => [q.id, q]));
    const explainMap = new Map(bundle.explanations.map((e) => [e.questionId, e]));
    const keyMap = new Map(bundle.answerKeys.map((k) => [k.questionId, k]));
    const kpMap = new Map(bundle.knowledgePoints.map((k) => [k.id, k.name]));
    const rubricMap = new Map(bundle.rubrics.map((r) => [r.questionId, r]));

    const items: ResultItem[] = result.questions.map((grade, index) => {
      const question = questionMap.get(grade.questionId);
      const explanation = explainMap.get(grade.questionId);
      const key = keyMap.get(grade.questionId);
      const rubric = rubricMap.get(grade.questionId);
      const text = question ? blocksToPlainText(question.content) : '';
      const preview = question ? truncate(this.withOptions(text, question), 140) : '题目已删除';
      let correctAnswer = key ? describeAnswerRule(key.answer) : '待人工评分';
      if (key?.answer.rule === 'manual' && rubric?.referenceAnswer) {
        correctAnswer = rubric.referenceAnswer;
      }
      return {
        questionId: grade.questionId,
        index: index + 1,
        preview,
        typeLabel: question ? questionTypeLabel(question.type) : '',
        status: grade.status,
        statusText: this.statusText(grade.status),
        scoreText: `${grade.scoreEarned}/${grade.maxScore}`,
        userAnswer: responseSummary(session, grade.questionId),
        correctAnswer,
        explanation: explanation?.summary ?? '暂无解析',
        steps: explanation?.steps ?? [],
        mistakes: explanation?.commonMistakes ?? [],
        knowledgePoints: (question?.knowledgePointIds ?? [])
          .map((id) => kpMap.get(id) ?? id)
          .join('、'),
      };
    });

    const wrongCount = items.filter(
      (item) =>
        item.status === 'incorrect' ||
        item.status === 'partial' ||
        item.status === 'unanswered',
    ).length;

    wx.setNavigationBarTitle({ title: '练习结果' });
    this.setData({
      loading: false,
      error: '',
      title: session.title,
      stateText: stateLabel(session.state),
      scoreText: String(result.totalScore),
      maxScoreText: String(result.maxScore),
      accuracyText: `${Math.round(result.accuracy * 1000) / 10}%`,
      pendingCount: result.pendingManualCount,
      unansweredCount: result.unansweredCount,
      durationText: formatSeconds(session.accumulatedMs),
      submittedText: session.submittedAt ? formatTime(session.submittedAt) : '',
      items,
      filteredItems: items,
      filter: 'all',
      wrongCount,
      pendingOnly: session.state === 'PENDING_MANUAL',
    });
  },

  onFilterTap(e: WechatMiniprogram.TouchEvent) {
    const filter = String(e.currentTarget.dataset.filter ?? 'all') as
      | 'all'
      | 'wrong'
      | 'pending';
    const all = this.data.items;
    const filteredItems =
      filter === 'all'
        ? all
        : filter === 'wrong'
          ? all.filter(
              (item) =>
                item.status === 'incorrect' ||
                item.status === 'partial' ||
                item.status === 'unanswered',
            )
          : all.filter((item) => item.status === 'pending_manual');
    this.setData({ filter, filteredItems });
  },

  withOptions(text: string, question: Question): string {
    const options = question.interaction.options ?? [];
    if (options.length === 0) return text;
    return `${text}\n${options.map((o) => `${o.id}. ${o.text}`).join('  ')}`;
  },

  statusText(status: string): string {
    const map: Record<string, string> = {
      correct: '正确',
      incorrect: '错误',
      partial: '部分正确',
      unanswered: '未作答',
      pending_manual: '待批改',
      invalid: '无效题',
    };
    return map[status] ?? status;
  },

  async onRetry() {
    if (this.data.retrying) return;
    this.setData({ retrying: true });
    try {
      const session = await retrySession(getStore(), this.data.sessionId);
      wx.redirectTo({ url: `/packages/practice/pages/session/index?id=${session.id}` });
    } catch (err) {
      toast(err instanceof Error ? err.message : '无法重练');
      this.setData({ retrying: false });
    }
  },

  onReview() {
    switchTab('/pages/review/index');
  },

  onHome() {
    switchTab('/pages/home/index');
  },

  onParentGrading() {
    navigate('/packages/parent/pages/grading/index');
  },
});