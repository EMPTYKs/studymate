import { getStore } from '../../../../data/store';
import {
  createBackup,
  parseBackup,
  restoreBackup,
  inspectBackup,
  BackupPayload,
} from '../../../../services/backup-service';
import { requireParent } from '../../../../services/parent-guard';
import { showModal, toast } from '../../../../infrastructure/platform';
import { formatTime } from '../../../../utils/format';

Page({
  data: {
    fontScale: 1,
    authorized: false,
    loading: true,
    lastBackupText: '尚未备份',
    profileCount: 0,
    bankCount: 0,
    questionCount: 0,
    sessionCount: 0,
    creating: false,
    restoring: false,
    lastCreatedName: '',
    lastCreatedSize: '',
    shareable: false,
    restoreResult: '',
    error: '',
  },

  createdPath: '',

  onShow() {
    void this.init();
  },

  async init() {
    const store = getStore();
    this.setData({ fontScale: store.getSettings().fontScale });
    await store.ensureInitialized();
    if (!(await requireParent(store, '备份与恢复需要家长验证'))) {
      wx.navigateBack();
      return;
    }
    const settings = store.getSettings();
    const index = store.getBankIndex();
    const sessions = store.getSessionIndex();
    this.setData({
      authorized: true,
      loading: false,
      lastBackupText: settings.lastBackupAt ? formatTime(settings.lastBackupAt) : '尚未备份',
      profileCount: store.getProfiles().length,
      bankCount: index.length,
      questionCount: index.reduce((sum, b) => sum + b.questionCount, 0),
      sessionCount: sessions.length,
      shareable: typeof wx.shareFileMessage === 'function',
    });
  },

  async onCreate() {
    if (this.data.creating) return;
    const ok = await showModal(
      '创建本地备份',
      '备份包含档案（昵称与年级）、题库、练习记录、错题与复习数据，属于儿童学习数据。文件只保存在本机，请勿随意转发。',
      '创建备份',
      '取消',
    );
    if (!ok) return;
    this.setData({ creating: true, error: '', restoreResult: '' });
    try {
      const result = await createBackup(getStore());
      this.createdPath = result.path;
      this.setData({
        creating: false,
        lastCreatedName: result.fileName,
        lastCreatedSize: `${(result.sizeBytes / 1024).toFixed(1)} KB`,
        lastBackupText: formatTime(Date.now()),
      });
      toast('备份已创建', 'success');
      if (result.warning) {
        wx.showModal({ title: '备份提示', content: result.warning, showCancel: false });
      }
    } catch (err) {
      this.setData({
        creating: false,
        error: err instanceof Error ? err.message : '备份失败',
      });
      toast('备份失败');
    }
  },

  onShare() {
    if (!this.createdPath) {
      toast('请先创建备份');
      return;
    }
    if (typeof wx.shareFileMessage !== 'function') {
      wx.showModal({
        title: '当前微信版本不支持',
        content: '请使用「选择聊天文件」的方式保存备份，或升级微信后重试。',
        showCancel: false,
      });
      return;
    }
    wx.shareFileMessage({
      filePath: this.createdPath,
      fileName: this.data.lastCreatedName,
      success: () => toast('已打开转发面板'),
      fail: () => toast('转发未完成，备份文件仍保留在本机'),
    });
  },

  onChooseRestore() {
    wx.chooseMessageFile({
      count: 1,
      type: 'file',
      extension: ['json'],
      success: (res) => {
        const file = res.tempFiles[0];
        if (!file) return;
        if (file.size > 16 * 1024 * 1024) {
          toast('备份文件超过 16MB，无法恢复');
          return;
        }
        void this.prepareRestore(file.path, file.name);
      },
      fail: () => {
        // 用户取消
      },
    });
  },

  async prepareRestore(path: string, fileName: string) {
    this.setData({ restoring: true, error: '', restoreResult: '' });
    try {
      const text = await getStore().readExternalFile(path);
      if (!text) throw new Error('读取备份文件失败');
      const payload: BackupPayload = parseBackup(text);
      const info = inspectBackup(payload);
      this.setData({ restoring: false });
      const ok = await showModal(
        '恢复预览',
        `文件：${fileName}\n备份时间：${formatTime(info.createdAt)}\n档案 ${info.profiles} 个 · 题库 ${info.banks} 个 · 题目 ${info.questions} 道 · 练习 ${info.sessions} 次。\n\n恢复采用合并策略：同 ID 数据保留本地，缺失项补入，不会覆盖现有记录。`,
        '开始恢复',
        '取消',
      );
      if (!ok) return;
      this.setData({ restoring: true });
      const result = await restoreBackup(getStore(), payload);
      this.setData({
        restoring: false,
        restoreResult: `已补入：档案 ${result.addedProfiles}、题库 ${result.addedBanks}、练习 ${result.addedSessions}、学习记录 ${result.addedReviews}、计划 ${result.addedPlans}；跳过 ${result.skipped} 项冲突。`,
      });
      toast('恢复完成', 'success');
      await this.init();
    } catch (err) {
      this.setData({
        restoring: false,
        error: err instanceof Error ? err.message : '恢复失败',
      });
      toast('恢复失败');
    }
  },

  onPrivacy() {
    wx.showModal({
      title: '备份与隐私',
      content:
        '备份默认不上传云端。微信清理、卸载或换机可能丢失本地数据，建议定期创建备份并妥善保存。导出包含儿童数据的文件前，请确认接收方与用途。',
      showCancel: false,
    });
  },
});