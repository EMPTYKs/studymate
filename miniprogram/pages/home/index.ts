import type { DashboardData } from '../../services/dashboard-service';
import { loadDashboard } from '../../services/dashboard-service';
import { getStore } from '../../data/store';
import { EXPERIENCE_BANK_ID, isBuiltinBankId } from '../../data/builtin';
import { startSession } from '../../services/practice-service';
import { greeting, profileSummary, stateLabel } from '../../utils/format';
import { subjectName } from '../../config/subjects';
import { gradeLabel } from '../../config/labels';
import { modeOf } from '../../config/stages';
import { navigate, showModal, switchTab, toast } from '../../infrastructure/platform';

interface HomeTask {
  id: string;
  title: string;
  targetCount: number;
  doneCount: number;
  percent: number;
  state: 'done' | 'doing' | 'todo';
  route: string;
}

interface HomeTile {
  key: string;
  label: string;
  sub: string;
  icon: string;
  color: string;
}

interface HomeData {
  fontScale: number;
  loading: boolean;
  error: string;
  hasProfile: boolean;
  mode: 'kids' | 'adult';
  greeting: string;
  profileName: string;
  profileInitial: string;
  profileSummary: string;
  progressDone: number;
  progressTotal: number;
  progressPercent: number;
  dueCount: number;
  mistakeCount: number;
  dailyItems: HomeTask[];
  hasContinue: boolean;
  continueTitle: string;
  continueId: string;
  continueState: string;
  recentBanks: Array<{ id: string; title: string; count: number; subjectLabel: string; badge: string }>;
  tiles: HomeTile[];
  stats: { totalQuestions: number; activeDays: number; totalSessions: number; studyMinutes: number };
  week: Array<{ date: string; label: string; active: boolean; today: boolean }>;
  suggestion: { title: string; desc: string; action: string };
  /** 成人模式 */
  adultBanks: Array<{ id: string; title: string; count: number; subjectLabel: string; updated: string }>;
  adultStats: { answered: number; accuracy: number; mistakes: number; days: number };
}

const ADULT_TILES: HomeTile[] = [
  { key: 'create', label: '出题', sub: '写要求生成题目', icon: '/images/icons/sparkle-white.png', color: '#6366f1' },
  { key: 'banks', label: '我的题包', sub: '生成与导入的题', icon: '/images/icons/library-white.png', color: '#0ea5e9' },
  { key: 'review', label: '错题本', sub: '重练与到期复习', icon: '/images/icons/refresh-white.png', color: '#f59e0b' },
  { key: 'import', label: '导入题目', sub: '粘贴 AI 回复', icon: '/images/icons/import-white.png', color: '#10b981' },
  { key: 'report', label: '学习报告', sub: '刷题数据与趋势', icon: '/images/icons/chart-white.png', color: '#ec4899' },
  { key: 'backup', label: '备份数据', sub: '导出与恢复', icon: '/images/icons/backup-white.png', color: '#64748b' },
];

const TILES: HomeTile[] = [
  { key: 'arithmetic', label: '口算练习', sub: '加减乘除 · 自定义', icon: '/images/icons/calculator-white.png', color: '#3d6bff' },
  { key: 'banks', label: '题库练习', sub: '按科目选题库', icon: '/images/icons/library-white.png', color: '#1fb99a' },
  { key: 'review', label: '错题复习', sub: '到期与薄弱点', icon: '/images/icons/refresh-white.png', color: '#f29a3f' },
  { key: 'ai', label: 'AI 出题', sub: '生成提示词', icon: '/images/icons/sparkle-white.png', color: '#8b5cf6' },
  { key: 'import', label: '导入题库', sub: 'DPQB / 文本', icon: '/images/icons/import-white.png', color: '#4f8cff' },
  { key: 'report', label: '学习报告', sub: '真实学习统计', icon: '/images/icons/chart-white.png', color: '#e85c8a' },
];

Page({
  data: {
    fontScale: 1,
    loading: true,
    error: '',
    hasProfile: false,
    mode: 'kids',
    greeting: '',
    profileName: '',
    profileInitial: '',
    profileSummary: '',
    progressDone: 0,
    progressTotal: 0,
    progressPercent: 0,
    dueCount: 0,
    mistakeCount: 0,
    dailyItems: [],
    hasContinue: false,
    continueTitle: '',
    continueId: '',
    continueState: '',
    recentBanks: [],
    tiles: TILES,
    stats: { totalQuestions: 0, activeDays: 0, totalSessions: 0, studyMinutes: 0 },
    week: [],
    suggestion: { title: '', desc: '', action: '' },
    adultBanks: [],
    adultStats: { answered: 0, accuracy: 0, mistakes: 0, days: 0 },
  } as HomeData,

  onShow() {
    void this.refresh(false);
  },

  onPullDownRefresh() {
    void this.refresh(true);
  },

  async refresh(fromPull: boolean) {
    try {
      const store = getStore();
      this.setData({ fontScale: store.getSettings().fontScale });
      await store.ensureInitialized();
      const data = await loadDashboard(store);
      if (!data) {
        this.setData({ loading: false, hasProfile: false, error: '' });
        if (fromPull) wx.stopPullDownRefresh();
        return;
      }
      this.apply(data);
      this.setData({ loading: false, error: '', hasProfile: true });
    } catch (err) {
      this.setData({
        loading: false,
        error: err instanceof Error ? err.message : '加载失败，请稍后重试',
      });
      toast('加载失败');
    } finally {
      if (fromPull) wx.stopPullDownRefresh();
    }
  },

  apply(data: DashboardData) {
    const mode = modeOf(data.profile.stage);
    const isAdult = mode === 'adult';
    const store = getStore();
    const adultIndex = isAdult ? store.getBankIndex().filter((b) => !isBuiltinBankId(b.id)) : [];
    const completed = isAdult ? store.listSessions(data.profile.id).filter((s) => !!s.result) : [];
    const graded = completed.reduce((sum, s) => sum + (s.result?.gradableCount ?? 0), 0);
    const correct = completed.reduce((sum, s) => sum + (s.result?.correctCount ?? 0), 0);
    const items: HomeTask[] = data.daily.items.map((item) => {
      const percent = item.targetCount > 0 ? Math.min(100, Math.round((item.doneCount / item.targetCount) * 100)) : 0;
      return {
        id: item.id,
        title: item.title,
        targetCount: item.targetCount,
        doneCount: Math.min(item.doneCount, item.targetCount),
        percent,
        state: item.doneCount >= item.targetCount ? 'done' : item.doneCount > 0 ? 'doing' : 'todo',
        route: item.route ?? '',
      };
    });
    this.setData({
      mode,
      greeting: greeting(),
      profileName: data.profile.name,
      profileInitial: data.profile.name.slice(0, 1) || '学',
      profileSummary: profileSummary(data.profile),
      progressDone: data.progress.done,
      progressTotal: data.progress.total,
      progressPercent: data.progress.percent,
      dueCount: data.dueCount,
      mistakeCount: data.mistakeCount,
      dailyItems: items,
      hasContinue: !!data.continueSession,
      continueTitle: data.continueSession?.title ?? '',
      continueId: data.continueSession?.id ?? '',
      continueState: data.continueSession ? stateLabel(data.continueSession.state) : '',
      recentBanks: data.recentBanks.map((b) => ({
        id: b.id,
        title: b.title,
        count: b.questionCount,
        subjectLabel: subjectName(b.subject),
        badge: b.verificationStatus === 'verified' ? '已核验' : '未核验',
      })),
      stats: {
        totalQuestions: data.stats.totalQuestions,
        activeDays: data.stats.activeDays,
        totalSessions: data.stats.totalSessions,
        studyMinutes: data.stats.studyMinutes,
      },
      week: data.week,
      suggestion: data.suggestion,
      adultBanks: adultIndex.slice(0, 6).map((b) => ({
        id: b.id,
        title: b.title,
        count: b.questionCount,
        subjectLabel: subjectName(b.subject),
        updated: new Date(b.updatedAt).toLocaleDateString?.() ?? '',
      })),
      adultStats: {
        answered: data.stats.totalQuestions,
        accuracy: graded > 0 ? Math.round((correct / graded) * 100) : 0,
        mistakes: data.mistakeCount,
        days: data.stats.activeDays,
      },
    });
  },

  async onSwitchProfile() {
    const profiles = getStore().getProfiles();
    if (profiles.length <= 1) {
      const ok = await showModal('管理档案', '目前只有一个学习档案。是否前往编辑档案？', '去编辑');
      if (ok) navigate('/packages/profile/pages/edit/index');
      return;
    }
    const items = profiles.map((p) => `${p.name}（${gradeLabel(p.stage, p.grade)}）`);
    wx.showActionSheet({
      itemList: items,
      success: (res) => {
        const target = profiles[res.tapIndex];
        if (!target) return;
        getStore().setCurrentProfile(target.id);
        this.refresh(false);
      },
    });
  },

  onTaskTap(e: WechatMiniprogram.TouchEvent) {
    const route = String(e.currentTarget.dataset.route ?? '');
    if (!route) return;
    if (route.startsWith('tab:')) {
      const tab = route.slice(4);
      const map: Record<string, string> = {
        specialty: '/pages/specialty/index',
        review: '/pages/review/index',
        home: '/pages/home/index',
      };
      const url = map[tab];
      if (url) switchTab(url);
      return;
    }
    navigate(route);
  },

  onTileTap(e: WechatMiniprogram.TouchEvent) {
    const key = String(e.currentTarget.dataset.key ?? '');
    switch (key) {
      case 'arithmetic':
        navigate('/packages/practice/pages/config/index?preset=math');
        break;
      case 'banks':
        switchTab('/pages/banks/index');
        break;
      case 'review':
        switchTab('/pages/review/index');
        break;
      case 'ai':
        navigate('/packages/ai/pages/index/index');
        break;
      case 'import':
        navigate('/packages/importer/pages/index/index');
        break;
      case 'report':
        navigate('/packages/report/pages/index/index');
        break;
      default:
        break;
    }
  },

  async onQuickStart() {
    if (this.data.loading) return;
    this.setData({ loading: true });
    try {
      const store = getStore();
      const profile = store.getCurrentProfile();
      if (!profile) {
        toast('请先创建档案');
        return;
      }
      const bank = await store.loadBank(EXPERIENCE_BANK_ID);
      if (!bank) {
        toast('体验题库缺失，请到题库中导入');
        return;
      }
      const session = await startSession(store, {
        profileId: profile.id,
        bank,
        questionIds: bank.questions.slice(0, 10).map((q) => q.id),
        source: 'bank',
        title: '10 题体验',
        seed: Date.now() % 0x7fffffff,
        shuffleOptions: true,
      });
      navigate(`/packages/practice/pages/session/index?id=${session.id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : '开始失败');
    } finally {
      this.setData({ loading: false });
    }
  },

  onContinue() {
    const id = this.data.continueId;
    if (!id) return;
    navigate(`/packages/practice/pages/session/index?id=${id}`);
  },

  onSuggestion() {
    switch (this.data.suggestion.action) {
      case 'continue':
        this.onContinue();
        break;
      case 'review':
        switchTab('/pages/review/index');
        break;
      case 'practice':
        switchTab('/pages/specialty/index');
        break;
      case 'report':
        navigate('/packages/report/pages/index/index');
        break;
      default:
        break;
    }
  },

  onBankTap(e: WechatMiniprogram.TouchEvent) {
    const id = String(e.currentTarget.dataset.id ?? '');
    if (!id) return;
    navigate(`/packages/banks/pages/detail/index?id=${id}`);
  },

  onSeeAllBanks() {
    switchTab('/pages/banks/index');
  },

  onSeeReview() {
    switchTab('/pages/review/index');
  },

  onAdultTileTap(e: WechatMiniprogram.TouchEvent) {
    const key = String(e.currentTarget.dataset.key ?? '');
    switch (key) {
      case 'create':
        switchTab('/pages/specialty/index');
        break;
      case 'banks':
        switchTab('/pages/banks/index');
        break;
      case 'review':
        switchTab('/pages/review/index');
        break;
      case 'import':
        navigate('/packages/importer/pages/index/index');
        break;
      case 'report':
        navigate('/packages/report/pages/index/index');
        break;
      case 'backup':
        navigate('/packages/profile/pages/backup/index');
        break;
      default:
        break;
    }
  },

  /** 成人模式：从已有题包直接开练；没有题包时引导先出题。 */
  async onAdultStart() {
    if (this.data.loading) return;
    this.setData({ loading: true });
    try {
      const store = getStore();
      const profile = store.getCurrentProfile();
      if (!profile) {
        toast('请先创建档案');
        return;
      }
      const adultBanks = store.getBankIndex().filter((b) => !isBuiltinBankId(b.id));
      if (adultBanks.length === 0) {
        toast('还没有题包，先出一套题');
        switchTab('/pages/specialty/index');
        return;
      }
      const bank = await store.loadBank(adultBanks[0].id);
      if (!bank || bank.questions.length === 0) {
        toast('题包为空，请重新生成或导入');
        return;
      }
      // 成人模式随机抽题，避免每次都是同一组前 10 题
      const pool = [...bank.questions];
      const picked: typeof pool = [];
      const target = Math.min(10, pool.length);
      while (picked.length < target) {
        const index = Math.floor(Math.random() * pool.length);
        const [question] = pool.splice(index, 1);
        if (question) picked.push(question);
      }
      const questionIds = picked.map((q) => q.id);
      const session = await startSession(store, {
        profileId: profile.id,
        bank,
        questionIds,
        source: 'bank',
        title: `${bank.bank.title} · ${questionIds.length} 题`,
        seed: Date.now() % 0x7fffffff,
        shuffleOptions: true,
      });
      navigate(`/packages/practice/pages/session/index?id=${session.id}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : '开始失败');
    } finally {
      this.setData({ loading: false });
    }
  },

  onOpenProfile() {
    switchTab('/pages/profile/index');
  },
});