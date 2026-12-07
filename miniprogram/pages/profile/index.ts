import { getStore } from '../../data/store';
import { modeOf, profileSummary } from '../../config/stages';
import { navigate, showModal, switchTab, toast } from '../../infrastructure/platform';
import { formatTime } from '../../utils/format';

interface ProfileRow {
  id: string;
  name: string;
  initial: string;
  color: string;
  summary: string;
  active: boolean;
}

Page({
  data: {
    fontScale: 1,
    profiles: [] as ProfileRow[],
    currentName: '',
    currentInitial: '',
    currentColor: '#4DB3FF',
    currentSummary: '',
    mode: 'kids' as 'kids' | 'adult',
    bankCount: 0,
    questionCount: 0,
    sessionCount: 0,
    storageText: '',
    lastBackupText: '尚未备份',
    parentPinSet: false,
    themeText: '跟随系统',
    fontSizeText: '标准',
  },

  onShow() {
    void this.load();
  },

  async load() {
    try {
      const store = getStore();
      const settings = store.getSettings();
      await store.ensureInitialized();
      const profiles = store.getProfiles();
      const current = store.getCurrentProfile();
      const rows: ProfileRow[] = profiles.map((p) => ({
        id: p.id,
        name: p.name,
        initial: p.name.slice(0, 1) || '学',
        color: p.avatarColor ?? '#4DB3FF',
        summary: profileSummary(p.stage, p.grade, p.term),
        active: p.id === current?.id,
      }));
      const index = store.getBankIndex();
      const sessions = current ? store.listSessions(current.id) : [];
      const info = store.storageInfo();
      const mode = current ? modeOf(current.stage) : 'kids';
      this.setData({
        fontScale: settings.fontScale,
        mode,
        profiles: rows,
        currentName: current?.name ?? '',
        currentInitial: current?.name.slice(0, 1) ?? '学',
        currentColor: current?.avatarColor ?? '#4DB3FF',
        currentSummary: current ? profileSummary(current.stage, current.grade, current.term) : '',
        bankCount: index.length,
        questionCount: index.reduce((s, b) => s + b.questionCount, 0),
        sessionCount: sessions.filter((s) => !!s.result).length,
        storageText: info.approximateBytes > 0 ? `${Math.max(1, Math.round(info.approximateBytes / 1024))} KB 索引` : '—',
        lastBackupText: settings.lastBackupAt ? formatTime(settings.lastBackupAt) : '尚未备份',
        parentPinSet: !!settings.parentPin,
        fontSizeText: settings.fontScale >= 1.2 ? '最大' : settings.fontScale >= 1.1 ? '较大' : '标准',
      });
    } catch {
      toast('加载失败');
    }
  },

  onSwitchProfile(e: WechatMiniprogram.TouchEvent) {
    const id = String(e.currentTarget.dataset.id ?? '');
    if (!id) return;
    getStore().setCurrentProfile(id);
    void this.load();
  },

  onEditProfile() {
    navigate('/packages/profile/pages/edit/index');
  },

  onParent() {
    navigate('/packages/parent/pages/index/index');
  },

  onReport() {
    navigate('/packages/report/pages/index/index');
  },

  onBackup() {
    navigate('/packages/profile/pages/backup/index');
  },

  onAi() {
    navigate('/packages/ai/pages/index/index');
  },

  onOnboarding() {
    navigate('/packages/onboarding/pages/index/index');
  },

  onMenu(e: WechatMiniprogram.TouchEvent) {
    const key = String(e.currentTarget.dataset.key ?? '');
    switch (key) {
      case 'edit':
        this.onEditProfile();
        break;
      case 'parent':
        this.onParent();
        break;
      case 'report':
        this.onReport();
        break;
      case 'backup':
        this.onBackup();
        break;
      case 'ai':
        this.onAi();
        break;
      case 'onboarding':
        this.onOnboarding();
        break;
      case 'privacy':
        void this.showPrivacy();
        break;
      case 'about':
        void this.showAbout();
        break;
      case 'font':
        this.chooseFontSize();
        break;
      default:
        break;
    }
  },

  chooseFontSize() {
    const options = ['标准', '较大', '最大'];
    const scales = [1, 1.1, 1.2];
    wx.showActionSheet({
      itemList: options,
      success: (res) => {
        const scale = scales[res.tapIndex] ?? 1;
        getStore().patchSettings({ fontScale: scale });
        this.setData({ fontScale: scale, fontSizeText: options[res.tapIndex] });
      },
    });
  },

  async showPrivacy() {
    await showModal(
      '隐私说明',
      '每日练默认完全本地运行：档案只填昵称与年级，不要求真实姓名、生日、学校或手机号；练习记录、错题、语音文本与题库保存在本机。小程序不内置第三方 SDK，也不默认上传任何数据。使用 AI 工坊时，提示词由你复制到外部 AI，是否发送由你决定；导出备份前会再次确认。可在家长中心清除本地数据。',
      '知道了',
      '关闭',
    );
  },

  async showAbout() {
    await showModal(
      '关于每日练',
      '版本 0.1.0（V4.0 单机版）。原创题库与本地算法生成题目均可离线使用。教材精确目录需核验后导入，未核验内容按通用范围使用。成绩与掌握度仅供家庭学习参考，不作为正式教育测评或考试依据。',
      '知道了',
      '关闭',
    );
  },

  onGoReview() {
    switchTab('/pages/review/index');
  },

  onGoBanks() {
    switchTab('/pages/banks/index');
  },
});