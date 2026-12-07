import { getStore } from '../../data/store';
import { subjectName, subjectFamily } from '../../config/subjects';
import { modeOf } from '../../config/stages';
import { isBuiltinBankId } from '../../data/builtin';
import { navigate, switchTab } from '../../infrastructure/platform';
import { sourceLabel } from '../../utils/format';

interface BankCard {
  id: string;
  title: string;
  subject: string;
  grade: number;
  count: number;
  source: string;
  verified: boolean;
  tags: string;
  updated: string;
}

Page({
  data: {
    fontScale: 1,
    mode: 'kids' as 'kids' | 'adult',
    keyword: '',
    subjectFilter: 'all',
    subjectChips: [] as Array<{ key: string; label: string; count: number; active: boolean }>,
    banks: [] as BankCard[],
    totalBanks: 0,
    totalQuestions: 0,
    loading: true,
  },

  onShow() {
    void this.load();
  },

  async load() {
    try {
      const store = getStore();
      this.setData({ fontScale: store.getSettings().fontScale });
      await store.ensureInitialized();
      const profile = store.getCurrentProfile();
      const mode = profile ? modeOf(profile.stage) : 'kids';
      const index = store
        .getBankIndex()
        .filter((b) => (mode === 'adult' ? !isBuiltinBankId(b.id) : true));
      const families = new Map<string, number>();
      index.forEach((b) => {
        const family = subjectFamily(b.subject);
        families.set(family, (families.get(family) ?? 0) + b.questionCount);
      });
      const chips = [
        { key: 'all', label: '全部', count: index.reduce((s, b) => s + b.questionCount, 0), active: this.data.subjectFilter === 'all' },
        ...Array.from(families.entries()).map(([key, count]) => ({
          key,
          label: subjectName(key),
          count,
          active: this.data.subjectFilter === key,
        })),
      ];
      const keyword = this.data.keyword.trim().toLowerCase();
      const banks = index
        .filter((b) => {
          if (this.data.subjectFilter !== 'all' && subjectFamily(b.subject) !== this.data.subjectFilter) return false;
          if (!keyword) return true;
          return (
            b.title.toLowerCase().includes(keyword) ||
            b.tags.some((t) => t.toLowerCase().includes(keyword)) ||
            subjectName(b.subject).includes(keyword)
          );
        })
        .map((b) => ({
          id: b.id,
          title: b.title,
          subject: subjectName(b.subject),
          grade: b.grade,
          count: b.questionCount,
          source: sourceLabel(b.source),
          verified: b.verificationStatus === 'verified',
          tags: b.tags.slice(0, 2).join(' · '),
          updated: new Date(b.updatedAt).toLocaleDateString?.() ?? '',
        }));
      this.setData({
        loading: false,
        mode,
        subjectChips: chips,
        banks,
        totalBanks: index.length,
        totalQuestions: index.reduce((s, b) => s + b.questionCount, 0),
      });
    } catch {
      this.setData({ loading: false });
    }
  },

  onSearchInput(e: WechatMiniprogram.Input) {
    this.setData({ keyword: e.detail.value }, () => {
      void this.load();
    });
  },

  onSearchClear() {
    this.setData({ keyword: '' }, () => {
      void this.load();
    });
  },

  onChipTap(e: WechatMiniprogram.TouchEvent) {
    const key = String(e.currentTarget.dataset.key ?? 'all');
    this.setData({ subjectFilter: key }, () => {
      void this.load();
    });
  },

  onBankTap(e: WechatMiniprogram.TouchEvent) {
    const id = String(e.currentTarget.dataset.id ?? '');
    if (id) navigate(`/packages/banks/pages/detail/index?id=${id}`);
  },

  onImport() {
    navigate('/packages/importer/pages/index/index');
  },

  onAi() {
    if (this.data.mode === 'adult') {
      switchTab('/pages/specialty/index');
      return;
    }
    navigate('/packages/ai/pages/index/index');
  },
});