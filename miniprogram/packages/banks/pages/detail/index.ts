import { getStore } from '../../../../data/store';
import { startSession } from '../../../../services/practice-service';
import { requireParent } from '../../../../services/parent-guard';
import { subjectName } from '../../../../config/subjects';
import { modeOf } from '../../../../config/stages';
import { blocksToPlainText, truncate } from '../../../../core/utils/text';
import { questionTypeLabel, sourceLabel } from '../../../../utils/format';
import { back, redirect, showModal, toast, switchTab } from '../../../../infrastructure/platform';

interface QuestionRow {
  index: number;
  id: string;
  preview: string;
  typeLabel: string;
  difficulty: number;
}

/** 成人刷题随机抽题；儿童端保持顺序，便于按教材进度练习。 */
function randomTake<T>(items: T[], count: number): T[] {
  const pool = [...items];
  const picked: T[] = [];
  const target = Math.min(count, pool.length);
  while (picked.length < target) {
    const index = Math.floor(Math.random() * pool.length);
    const [item] = pool.splice(index, 1);
    if (item !== undefined) picked.push(item);
  }
  return picked;
}

Page({
  data: {
    fontScale: 1,
    mode: 'kids' as 'kids' | 'adult',
    loading: true,
    error: '',
    bankId: '',
    title: '',
    subject: '',
    grade: 0,
    count: 0,
    tags: '',
    description: '',
    source: '',
    verified: false,
    verifiedText: '',
    questions: [] as QuestionRow[],
    filtered: [] as QuestionRow[],
    keyword: '',
    starting: false,
  },

  onLoad(query: Record<string, string | undefined>) {
    const bankId = query.id ?? '';
    this.setData({ bankId, fontScale: getStore().getSettings().fontScale });
    if (!bankId) {
      this.setData({ loading: false, error: '缺少题库参数' });
      return;
    }
    void this.load(bankId);
  },

  async load(bankId: string) {
    try {
      const store = getStore();
      await store.ensureInitialized();
      const doc = await store.loadBank(bankId);
      if (!doc) {
        this.setData({ loading: false, error: '题库不存在或已被删除' });
        return;
      }
      const questions: QuestionRow[] = doc.questions.map((q, index) => ({
        index,
        id: q.id,
        preview: truncate(blocksToPlainText(q.content), 110),
        typeLabel: questionTypeLabel(q.type),
        difficulty: q.difficulty,
      }));
      const profile = store.getCurrentProfile();
      const mode = profile ? modeOf(profile.stage) : 'kids';
      wx.setNavigationBarTitle({ title: doc.bank.title });
      this.setData({
        loading: false,
        error: '',
        mode,
        title: doc.bank.title,
        subject: subjectName(doc.bank.subject),
        grade: doc.bank.grade,
        count: doc.questions.length,
        tags: doc.bank.tags.join(' · '),
        description: doc.bank.description ?? '',
        source: sourceLabel(doc.bank.source),
        verified: doc.bank.verificationStatus === 'verified',
        verifiedText:
          mode === 'adult'
            ? 'AI 生成 / 导入'
            : doc.bank.verificationStatus === 'verified'
              ? '已核验'
              : doc.bank.verificationStatus === 'user_confirmed'
                ? '家长确认'
                : '未核验',
        questions,
        filtered: questions,
      });
    } catch (err) {
      this.setData({
        loading: false,
        error: err instanceof Error ? err.message : '加载题库失败',
      });
    }
  },

  onSearchInput(e: WechatMiniprogram.Input) {
    const keyword = e.detail.value.trim().toLowerCase();
    this.setData({
      keyword,
      filtered: keyword
        ? this.data.questions.filter((q) => q.preview.toLowerCase().includes(keyword))
        : this.data.questions,
    });
  },

  onSearchClear() {
    this.setData({ keyword: '', filtered: this.data.questions });
  },

  async start(count: number) {
    if (this.data.starting) return;
    if (count <= 0) {
      toast('题库没有题目');
      return;
    }
    this.setData({ starting: true });
    try {
      const store = getStore();
      const profile = store.getCurrentProfile();
      if (!profile) throw new Error('请先创建档案');
      const doc = await store.loadBank(this.data.bankId);
      if (!doc) throw new Error('题库不存在');
      const questions =
        this.data.mode === 'adult' ? randomTake(doc.questions, count) : doc.questions.slice(0, count);
      const ids = new Set(questions.map((q) => q.id));
      const session = await startSession(store, {
        profileId: profile.id,
        bank: {
          ...doc,
          questions,
          answerKeys: doc.answerKeys.filter((k) => ids.has(k.questionId)),
          explanations: doc.explanations.filter((e) => ids.has(e.questionId)),
          rubrics: doc.rubrics.filter((r) => ids.has(r.questionId)),
        },
        questionIds: questions.map((q) => q.id),
        source: 'bank',
        title: doc.bank.title,
        seed: Date.now() % 0x7fffffff,
        shuffleOptions: true,
      });
      redirect(`/packages/practice/pages/session/index?id=${session.id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : '无法开始练习');
      this.setData({ starting: false });
    }
  },

  onStartAll() {
    void this.start(this.data.count);
  },

  onStartTen() {
    void this.start(Math.min(10, this.data.count));
  },

  async onDelete() {
    if (!(await requireParent(getStore(), '删除题库需要家长验证'))) return;
    const ok = await showModal(
      '删除题库',
      '删除后题库文件会移除，但历史练习记录不会改变。此操作不可撤销。',
      '删除',
      '取消',
    );
    if (!ok) return;
    await getStore().deleteBank(this.data.bankId);
    toast('已删除');
    switchTab('/pages/banks/index');
  },

  onBack() {
    back();
  },
});