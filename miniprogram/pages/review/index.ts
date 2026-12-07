import { getStore } from '../../data/store';
import type { ReviewData } from '../../data/store';
import type { BankDocument } from '../../core/domain/types';
import { subjectName } from '../../config/subjects';
import { modeOf } from '../../config/stages';
import { navigate, switchTab, showModal, toast } from '../../infrastructure/platform';
import { startQuestionSession } from '../../services/review-runner';
import { archiveMistake } from '../../services/review-service';
import { blocksToPlainText, truncate } from '../../core/utils/text';
import { dueBucketLabel } from '../../engines/review/schedule';
import { masteryLabel, masteryColor, formatTime } from '../../utils/format';

interface MistakeView {
  id: string;
  questionId: string;
  bankId: string;
  preview: string;
  subject: string;
  wrongCount: number;
  mastered: boolean;
  lastAt: string;
  hasQuestion: boolean;
}

interface DueView {
  id: string;
  questionId: string;
  bankId: string;
  preview: string;
  subject: string;
  dueLabel: string;
  intervalDays: number;
  hasQuestion: boolean;
}

interface MasteryView {
  knowledgePointId: string;
  name: string;
  subject: string;
  score: number;
  level: string;
  levelColor: string;
  sampleCount: number;
  advice: string;
}

interface ReviewPageData {
  fontScale: number;
  mode: 'kids' | 'adult';
  tab: 'mistakes' | 'due' | 'mastery';
  mistakes: MistakeView[];
  due: DueView[];
  mastery: MasteryView[];
  mistakeCount: number;
  dueCount: number;
  masteryCount: number;
  loading: boolean;
  hasMistakes: boolean;
  hasDue: boolean;
  hasMastery: boolean;
  starting: boolean;
  profileName: string;
}

Page({
  data: {
    fontScale: 1,
    mode: 'kids' as 'kids' | 'adult',
    tab: 'mistakes',
    mistakes: [],
    due: [],
    mastery: [],
    mistakeCount: 0,
    dueCount: 0,
    masteryCount: 0,
    loading: true,
    hasMistakes: false,
    hasDue: false,
    hasMastery: false,
    starting: false,
    profileName: '',
  } as ReviewPageData,

  onShow() {
    void this.load();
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
      const data: ReviewData = await store.loadReviewData(profile.id);
      const bankCache = new Map<string, BankDocument>();
      for (const bankId of new Set([
        ...data.mistakes.map((m) => m.bankId),
        ...data.schedules.map((s) => s.bankId),
      ])) {
        const doc = await store.loadBank(bankId);
        if (doc) bankCache.set(bankId, doc);
      }
      const kpNames = new Map<string, string>();
      for (const doc of bankCache.values()) {
        doc.knowledgePoints.forEach((kp) => kpNames.set(kp.id, kp.name));
      }
      const now = Date.now();

      const mistakes: MistakeView[] = data.mistakes
        .filter((m) => !m.archived)
        .sort((a, b) => b.lastWrongAt - a.lastWrongAt)
        .map((m) => {
          const doc = bankCache.get(m.bankId);
          const question = doc?.questions.find((q) => q.id === m.questionId);
          return {
            id: m.id,
            questionId: m.questionId,
            bankId: m.bankId,
            preview: question
              ? truncate(blocksToPlainText(question.content), 90)
              : '题目已删除（学习记录保留）',
            subject: subjectName(m.subject),
            wrongCount: m.wrongCount,
            mastered: m.mastered,
            lastAt: formatTime(m.lastWrongAt),
            hasQuestion: !!question,
          };
        });

      const due: DueView[] = data.schedules
        .filter((s) => s.dueAt <= now)
        .sort((a, b) => a.dueAt - b.dueAt)
        .map((s) => {
          const doc = bankCache.get(s.bankId);
          const question = doc?.questions.find((q) => q.id === s.questionId);
          return {
            id: s.id,
            questionId: s.questionId,
            bankId: s.bankId,
            preview: question
              ? truncate(blocksToPlainText(question.content), 90)
              : '题目已删除（学习记录保留）',
            subject: question ? subjectName(question.subject) : '未知',
            dueLabel: dueBucketLabel(s.dueAt, now),
            intervalDays: s.intervalDays,
            hasQuestion: !!question,
          };
        });

      const mastery: MasteryView[] = data.mastery
        .slice()
        .sort((a, b) => a.score - b.score)
        .map((m) => ({
          knowledgePointId: m.knowledgePointId,
          name: kpNames.get(m.knowledgePointId) ?? m.knowledgePointId,
          subject: subjectName(m.subject),
          score: m.score,
          level: masteryLabel(m.level),
          levelColor: masteryColor(m.level),
          sampleCount: m.sampleCount,
          advice:
            m.level === 'insufficient'
              ? '样本不足，继续练习后再评估'
              : m.level === 'weak'
                ? '建议先复习该知识点的错题'
                : m.level === 'consolidating'
                  ? '保持间隔复习，巩固正确率'
                  : '保持即可，可尝试变式题',
        }));

      this.setData({
        loading: false,
        mode: modeOf(profile.stage),
        profileName: profile.name,
        mistakes,
        due,
        mastery,
        mistakeCount: mistakes.filter((m) => !m.mastered).length,
        dueCount: due.length,
        masteryCount: mastery.length,
        hasMistakes: mistakes.length > 0,
        hasDue: due.length > 0,
        hasMastery: mastery.length > 0,
      });
    } catch (err) {
      this.setData({ loading: false });
      toast(err instanceof Error ? err.message : '加载失败');
    }
  },

  onTabTap(e: WechatMiniprogram.TouchEvent) {
    const tab = String(e.currentTarget.dataset.tab ?? 'mistakes') as ReviewPageData['tab'];
    this.setData({ tab });
  },

  async onRetryMistake(e: WechatMiniprogram.TouchEvent) {
    const questionId = String(e.currentTarget.dataset.qid ?? '');
    const bankId = String(e.currentTarget.dataset.bid ?? '');
    if (!questionId || !bankId) return;
    await this.start([{ bankId, questionId }], '错题重练');
  },

  async onRetryAllMistakes() {
    const refs = this.data.mistakes
      .filter((m) => m.hasQuestion && !m.mastered)
      .slice(0, 20)
      .map((m) => ({ bankId: m.bankId, questionId: m.questionId }));
    if (refs.length === 0) {
      toast('没有可重练的错题');
      return;
    }
    await this.start(refs, '错题巩固');
  },

  async onStartDue() {
    const refs = this.data.due
      .filter((d) => d.hasQuestion)
      .map((d) => ({ bankId: d.bankId, questionId: d.questionId }));
    if (refs.length === 0) {
      toast('没有到期复习题');
      return;
    }
    await this.start(refs, '到期复习');
  },

  async start(refs: Array<{ bankId: string; questionId: string }>, title: string) {
    if (this.data.starting) return;
    this.setData({ starting: true });
    try {
      const store = getStore();
      const profile = store.getCurrentProfile();
      if (!profile) throw new Error('请先创建档案');
      const result = await startQuestionSession(store, profile.id, refs, title, 'review');
      if (result.missing.length > 0) {
        toast(`${result.missing.length} 道题已删除，已跳过`);
      }
      navigate(`/packages/practice/pages/session/index?id=${result.session.id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : '无法开始练习');
    } finally {
      this.setData({ starting: false });
    }
  },

  async onArchive(e: WechatMiniprogram.TouchEvent) {
    const mistakeId = String(e.currentTarget.dataset.id ?? '');
    if (!mistakeId) return;
    const ok = await showModal('移出错题本', '移出后历史学习记录仍保留，可在需要时重新产生。', '移出');
    if (!ok) return;
    const store = getStore();
    const profile = store.getCurrentProfile();
    if (!profile) return;
    await archiveMistake(store, profile.id, mistakeId, true);
    await this.load();
  },

  onGoPractice() {
    switchTab('/pages/specialty/index');
  },

  onGoReport() {
    navigate('/packages/report/pages/index/index');
  },
});