import { getStore } from '../../../../data/store';
import { createPinRecord, validatePinFormat, verifyPin } from '../../../../services/pin';
import { isParentUnlocked, lockParent, markParentUnlocked } from '../../../../services/parent-guard';
import { listPendingSessions } from '../../../../services/manual-grading';
import { formatTime } from '../../../../utils/format';
import { navigate, showModal, switchTab, toast } from '../../../../infrastructure/platform';

Page({
  data: {
    fontScale: 1,
    loading: true,
    pinSet: false,
    unlocked: false,
    pinInput: '',
    pinConfirm: '',
    pinError: '',
    pendingCount: 0,
    pendingSessions: [] as Array<{ id: string; title: string; pending: number; time: string }>,
    profileCount: 0,
    lastBackupText: '尚未备份',
    backingUp: false,
  },

  onShow() {
    void this.load();
  },

  async load() {
    const store = getStore();
    const settings = store.getSettings();
    await store.ensureInitialized();
    const pending = listPendingSessions(store);
    const profiles = store.getProfiles();
    this.setData({
      fontScale: settings.fontScale,
      loading: false,
      pinSet: !!settings.parentPin,
      unlocked: isParentUnlocked(),
      pendingCount: pending.reduce((sum, s) => sum + (s.result?.pendingManualCount ?? 0), 0),
      pendingSessions: pending.slice(0, 10).map((s) => ({
        id: s.id,
        title: s.title,
        pending: s.result?.pendingManualCount ?? 0,
        time: formatTime(s.updatedAt),
      })),
      profileCount: profiles.length,
      lastBackupText: settings.lastBackupAt ? formatTime(settings.lastBackupAt) : '尚未备份',
    });
  },

  enterParent() {
    markParentUnlocked();
    this.setData({ unlocked: true, pinSet: true, pinInput: '', pinConfirm: '', pinError: '' });
  },

  onPinInput(e: WechatMiniprogram.Input) {
    this.setData({ pinInput: e.detail.value.replace(/\D/g, '').slice(0, 4), pinError: '' });
  },

  onPinConfirmInput(e: WechatMiniprogram.Input) {
    this.setData({ pinConfirm: e.detail.value.replace(/\D/g, '').slice(0, 4), pinError: '' });
  },

  onSetupPin() {
    const pin = this.data.pinInput;
    const error = validatePinFormat(pin);
    if (error) {
      this.setData({ pinError: error });
      return;
    }
    if (pin !== this.data.pinConfirm) {
      this.setData({ pinError: '两次输入的 PIN 不一致' });
      return;
    }
    const store = getStore();
    store.patchSettings({ parentPin: createPinRecord(pin) });
    this.enterParent();
    toast('家长 PIN 已设置', 'success');
  },

  onVerifyPin() {
    const store = getStore();
    const settings = store.getSettings();
    if (!settings.parentPin) return;
    const result = verifyPin(this.data.pinInput, settings.parentPin);
    if (result.record) store.patchSettings({ parentPin: result.record });
    if (result.ok) {
      this.enterParent();
      return;
    }
    if (result.reason === 'locked') {
      this.setData({ pinError: '尝试次数过多，请 5 分钟后再试', pinInput: '' });
    } else {
      this.setData({
        pinError: `PIN 错误，还可尝试 ${result.remaining ?? 0} 次`,
        pinInput: '',
      });
    }
  },

  onLock() {
    lockParent();
    this.setData({ unlocked: false, pinInput: '', pinError: '' });
    toast('已退出家长模式');
  },

  onGrading() {
    navigate('/packages/parent/pages/grading/index');
  },

  onGradingSession(e: WechatMiniprogram.TouchEvent) {
    const id = String(e.currentTarget.dataset.id ?? '');
    navigate(`/packages/parent/pages/grading/index?id=${id}`);
  },

  onEditProfile() {
    navigate('/packages/profile/pages/edit/index');
  },

  onBackup() {
    navigate('/packages/profile/pages/backup/index');
  },

  onReport() {
    navigate('/packages/report/pages/index/index');
  },

  onPrivacy() {
    void showModal(
      '数据与隐私',
      '所有学习数据保存在本机。家长 PIN 仅用于防误操作，采用加盐哈希保存，并非高安全认证。清除数据会删除档案、题库、练习记录、复习数据与备份，且无法恢复；如需保留请先备份。',
      '知道了',
      '关闭',
    );
  },

  async onClearData() {
    const first = await showModal(
      '清除全部本地数据',
      '将删除所有档案、题库、练习记录、错题、复习计划与备份文件。此操作不可恢复。请确认已备份需要保留的内容。',
      '继续',
      '取消',
    );
    if (!first) return;
    const second = await showModal(
      '再次确认',
      '真的要清除全部数据吗？清除后内置题库会在下次启动时重新安装，但学习记录不会恢复。',
      '确认清除',
      '取消',
    );
    if (!second) return;
    try {
      await getStore().clearAll();
      toast('已清除', 'success');
      wx.reLaunch({ url: '/pages/home/index' });
    } catch (err) {
      toast(err instanceof Error ? err.message : '清除失败');
    }
  },

  onGoBanks() {
    switchTab('/pages/banks/index');
  },
});