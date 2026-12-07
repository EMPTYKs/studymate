import { getStore } from '../../../../data/store';
import type { PracticeSession } from '../../../../core/domain/session';
import type { PracticeResponseValue } from '../../../../core/domain/responses';
import {
  abandonSession,
  answeredCount,
  pauseSession,
  resumeSession,
  saveResponse,
  setCurrentIndex,
  submitSession,
  toggleFlag,
  unansweredCount,
} from '../../../../services/practice-service';
import { buildQuestionView, isQuestionAnswered, QuestionView } from '../../../../utils/session-view';
import { modeOf } from '../../../../config/stages';
import { formatSeconds } from '../../../../utils/format';
import { showModal, toast } from '../../../../infrastructure/platform';

interface CardItem {
  index: number;
  answered: boolean;
  flagged: boolean;
  current: boolean;
}

interface SessionPageData {
  fontScale: number;
  loading: boolean;
  error: string;
  sessionId: string;
  title: string;
  index: number;
  total: number;
  question: QuestionView | null;
  answeredCount: number;
  unansweredCount: number;
  flagged: boolean;
  showCard: boolean;
  cardItems: CardItem[];
  elapsed: string;
  remaining: string;
  hasTimer: boolean;
  submitting: boolean;
  playedCount: number;
  playing: boolean;
  isLast: boolean;
}

Page({
  data: {
    fontScale: 1,
    isAdult: false,
    loading: true,
    error: '',
    sessionId: '',
    title: '',
    index: 0,
    total: 0,
    question: null,
    answeredCount: 0,
    unansweredCount: 0,
    flagged: false,
    showCard: false,
    cardItems: [],
    elapsed: '00:00',
    remaining: '',
    hasTimer: false,
    submitting: false,
    playedCount: 0,
    playing: false,
    isLast: false,
    saveState: 'saved',
  } as SessionPageData,

  sessionRef: null as PracticeSession | null,
  draft: null as PracticeResponseValue | null,
  draftQid: '',
  saveTimer: null as ReturnType<typeof setTimeout> | null,
  tickTimer: null as ReturnType<typeof setInterval> | null,
  saveChain: Promise.resolve() as Promise<void>,
  audio: null as ReturnType<typeof wx.createInnerAudioContext> | null,
  playedMap: {} as Record<string, number>,
  autoSubmitting: false,
  loaded: false,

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
      this.setData({ loading: false, error: '缺少练习会话参数' });
      return;
    }
    void this.loadSessionById(id);
  },

  async loadSessionById(id: string) {
    try {
      const store = getStore();
      let session = await store.loadSession(id);
      if (!session) {
        this.setData({ loading: false, error: '练习记录不存在，可能已被清理' });
        return;
      }
      if (session.state === 'SUBMITTED' || session.state === 'GRADED' || session.state === 'PENDING_MANUAL' || session.state === 'REVIEWED') {
        wx.redirectTo({ url: `/packages/practice/pages/result/index?id=${id}` });
        return;
      }
      if (session.state === 'ABANDONED') {
        this.setData({ loading: false, error: '本次练习已放弃' });
        return;
      }
      if (session.state === 'PAUSED' || session.state === 'CREATED') {
        const resumed = await resumeSession(store, id);
        if (resumed) session = resumed;
      }
      this.sessionRef = session;
      this.loaded = true;
      wx.setNavigationBarTitle({ title: session.title });
      this.renderCurrent();
      this.startTicker();
      this.setData({ loading: false, error: '', title: session.title });
    } catch (err) {
      this.setData({
        loading: false,
        error: err instanceof Error ? err.message : '加载会话失败',
      });
    }
  },

  onShow() {
    if (!this.loaded) return;
    const session = this.sessionRef;
    if (!session) return;
    if (session.state === 'PAUSED' || (session.state === 'IN_PROGRESS' && !session.lastResumeAt)) {
      void resumeSession(getStore(), session.id).then((resumed) => {
        if (resumed) this.sessionRef = resumed;
        this.startTicker();
      });
    } else if (session.state === 'IN_PROGRESS') {
      this.startTicker();
    }
  },

  onHide() {
    this.stopTicker();
    const session = this.sessionRef;
    if (session && session.state === 'IN_PROGRESS') {
      // 先落盘当前草稿，再暂停，避免隐藏期间计时继续累计
      void this.flush()
        .then(() => pauseSession(getStore(), session.id))
        .then((paused) => {
          if (paused && this.sessionRef && this.sessionRef.id === paused.id) {
            this.sessionRef = paused;
          }
        });
    }
  },

  onUnload() {
    this.stopTicker();
    this.destroyAudio();
    const session = this.sessionRef;
    if (session && session.state === 'IN_PROGRESS') {
      // 尽力保存最后一个草稿与计时；失败时已有先前自动保存
      void this.flush().then(() => pauseSession(getStore(), session.id));
    } else if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
  },

  // —— 渲染 ——

  renderCurrent() {
    const session = this.sessionRef;
    if (!session) return;
    const built = buildQuestionView(session, session.currentIndex, this.playedMap);
    const qid = session.questionIds[session.currentIndex] ?? '';
    this.draft = built?.response ?? null;
    this.draftQid = qid;
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    this.setData({
      index: session.currentIndex,
      total: session.questionIds.length,
      question: built?.view ?? null,
      isLast: session.currentIndex === session.questionIds.length - 1,
      flagged: session.flagged.includes(qid),
      answeredCount: answeredCount(session),
      unansweredCount: unansweredCount(session),
      cardItems: this.buildCardItems(session),
      playedCount: this.playedMap[qid] ?? 0,
      playing: false,
      showCard: false,
      saveState: 'saved',
    });
    this.updateClock();
  },

  buildCardItems(session: PracticeSession): CardItem[] {
    return session.questionIds.map((qid, index) => {
      const value = index === session.currentIndex
        ? this.draft ?? session.responses[qid]?.value
        : session.responses[qid]?.value;
      return {
        index,
        answered: isQuestionAnswered(value ?? null),
        flagged: session.flagged.includes(qid),
        current: index === session.currentIndex,
      };
    });
  },

  refreshCounts() {
    const session = this.sessionRef;
    if (!session) return;
    let answered = 0;
    for (let i = 0; i < session.questionIds.length; i++) {
      const qid = session.questionIds[i];
      const value = i === session.currentIndex ? this.draft : session.responses[qid]?.value;
      if (isQuestionAnswered(value ?? null)) answered++;
    }
    this.setData({
      answeredCount: answered,
      unansweredCount: session.questionIds.length - answered,
      cardItems: this.buildCardItems(session),
    });
  },

  // —— 存储 ——

  setDraft(value: PracticeResponseValue) {
    this.draft = value;
    this.setData({ saveState: 'saving' });
    this.refreshCounts();
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.persistDraft();
    }, 350);
  },

  async persistDraft() {
    const session = this.sessionRef;
    const qid = this.draftQid;
    const draft = this.draft;
    if (!session || !qid || !draft) {
      await this.saveChain;
      return;
    }
    this.saveChain = this.saveChain
      .then(async () => {
        const updated = await saveResponse(getStore(), session.id, qid, draft);
        if (updated && this.sessionRef && this.sessionRef.id === updated.id) {
          this.sessionRef.responses = updated.responses;
          this.sessionRef.updatedAt = updated.updatedAt;
        }
        this.setData({ saveState: 'saved' });
      })
      .catch((err: unknown) => {
        this.setData({ saveState: 'error' });
        toast(err instanceof Error ? err.message : '保存作答失败');
      });
    await this.saveChain;
  },

  async flush() {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    await this.persistDraft();
  },

  // —— 计时 ——

  startTicker() {
    this.stopTicker();
    this.updateClock();
    this.tickTimer = setInterval(() => {
      this.updateClock();
    }, 1000);
  },

  stopTicker() {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  },

  updateClock() {
    const session = this.sessionRef;
    if (!session) return;
    const elapsed =
      session.accumulatedMs + (session.lastResumeAt ? Math.max(0, Date.now() - session.lastResumeAt) : 0);
    const limit = session.policy.timeLimitMs;
    let remaining = '';
    let timeUp = false;
    if (limit && limit > 0) {
      const rem = limit - elapsed;
      remaining = formatSeconds(Math.max(0, rem));
      timeUp = rem <= 0;
    }
    this.setData({
      elapsed: formatSeconds(elapsed),
      remaining,
      hasTimer: !!limit && limit > 0,
    });
    if (timeUp && !this.autoSubmitting) {
      this.autoSubmitting = true;
      toast('时间到，自动交卷');
      void this.submitInternal(true);
    }
  },

  // —— 作答交互 ——

  onOptionTap(e: WechatMiniprogram.TouchEvent) {
    const q = this.data.question;
    if (!q) return;
    const id = String(e.currentTarget.dataset.id ?? '');
    let selected: string[];
    if (q.isMulti) {
      selected = q.options.filter((o) => o.selected).map((o) => o.id);
      if (selected.includes(id)) selected = selected.filter((x) => x !== id);
      else selected.push(id);
    } else {
      selected = [id];
    }
    const options = q.options.map((o) => ({ ...o, selected: selected.includes(o.id) }));
    this.setData({ question: { ...q, options } });
    this.setDraft({ kind: 'choice', optionIds: selected });
  },

  onBooleanTap(e: WechatMiniprogram.TouchEvent) {
    const q = this.data.question;
    if (!q) return;
    const value = String(e.currentTarget.dataset.value) === 'true';
    this.setData({ question: { ...q, booleanValue: value } });
    this.setDraft({ kind: 'boolean', value });
  },

  onNumberInput(e: WechatMiniprogram.Input) {
    this.setDraft({ kind: 'number', value: e.detail.value });
  },

  onBlankInput(e: WechatMiniprogram.Input) {
    const q = this.data.question;
    if (!q) return;
    const id = String(e.currentTarget.dataset.id ?? '');
    const current = this.draft?.kind === 'blanks'
      ? this.draft.values
      : Object.fromEntries(q.blanks.map((b) => [b.id, b.value]));
    this.setDraft({ kind: 'blanks', values: { ...current, [id]: e.detail.value } });
  },

  onFreeTextInput(e: WechatMiniprogram.Input) {
    this.setDraft({ kind: 'free_text', value: e.detail.value });
  },

  onFractionInput(e: WechatMiniprogram.Input) {
    const q = this.data.question;
    if (!q) return;
    const part = String(e.currentTarget.dataset.part ?? 'num');
    const value = e.detail.value;
    const num = part === 'num' ? value : q.fractionNum;
    const den = part === 'den' ? value : q.fractionDen;
    this.setData({ question: { ...q, fractionNum: num, fractionDen: den } });
    const combined = den.trim() ? `${num}/${den}` : num;
    this.setDraft({ kind: 'text', value: combined });
  },

  onOrderMove(e: WechatMiniprogram.TouchEvent) {
    const q = this.data.question;
    if (!q) return;
    const index = Number(e.currentTarget.dataset.index);
    const dir = Number(e.currentTarget.dataset.dir);
    const target = index + dir;
    if (target < 0 || target >= q.orderingItems.length) return;
    const items = q.orderingItems.slice();
    const tmp = items[index];
    items[index] = items[target];
    items[target] = tmp;
    this.setData({ question: { ...q, orderingItems: items } });
    this.setDraft({ kind: 'ordering', values: items.map((i) => i.id) });
  },

  onMatchPick(e: WechatMiniprogram.PickerChange) {
    const q = this.data.question;
    if (!q) return;
    const leftId = String(e.currentTarget.dataset.left ?? '');
    const rightIndex = Number(e.detail.value);
    const rightText = q.matchingRightTexts[rightIndex] ?? '';
    const updated = q.matchingLeft.map((left) =>
      left.id === leftId ? { ...left, pickIndex: rightIndex, pickLabel: rightText } : left,
    );
    this.setData({ question: { ...q, matchingLeft: updated } });
    const pairs = updated
      .filter((l) => l.pickIndex >= 0)
      .map((l) => ({
        left: l.id,
        right: q.matchingRightIds[l.pickIndex] ?? '',
      }))
      .filter((p) => p.right);
    this.setDraft({ kind: 'matching', pairs });
  },

  async onFlag() {
    const session = this.sessionRef;
    if (!session) return;
    await this.flush();
    const updated = await toggleFlag(getStore(), session.id, this.draftQid);
    if (updated) {
      this.sessionRef = updated;
      this.setData({
        flagged: updated.flagged.includes(this.draftQid),
        cardItems: this.buildCardItems(updated),
      });
    }
  },

  // —— 音频 ——

  onPlayAudio() {
    const q = this.data.question;
    if (!q || !q.audioPath) return;
    const qid = q.id;
    const played = this.playedMap[qid] ?? 0;
    if (q.playLimit > 0 && played >= q.playLimit) {
      toast(`本题最多播放 ${q.playLimit} 次`);
      return;
    }
    this.destroyAudio();
    const audio = wx.createInnerAudioContext();
    this.audio = audio;
    audio.src = q.audioPath;
    audio.onEnded(() => {
      this.setData({ playing: false });
    });
    audio.onError(() => {
      this.setData({ playing: false });
      toast('音频播放失败，请检查资源');
    });
    audio.play();
    this.playedMap[qid] = played + 1;
    this.setData({ playedCount: played + 1, playing: true });
  },

  destroyAudio() {
    if (this.audio) {
      try {
        this.audio.stop();
        this.audio.destroy();
      } catch {
        // 忽略
      }
      this.audio = null;
    }
  },

  // —— 导航与提交 ——

  async goTo(index: number) {
    const session = this.sessionRef;
    if (!session) return;
    await this.flush();
    const clamped = Math.max(0, Math.min(session.questionIds.length - 1, index));
    if (clamped === session.currentIndex) {
      this.renderCurrent();
      return;
    }
    await setCurrentIndex(getStore(), session.id, clamped);
    session.currentIndex = clamped;
    this.renderCurrent();
  },

  onPrev() {
    void this.goTo(this.data.index - 1);
  },

  onNext() {
    if (this.data.isLast) {
      void this.onSubmit();
      return;
    }
    void this.goTo(this.data.index + 1);
  },

  onShowCard() {
    this.setData({ showCard: true });
  },

  onHideCard() {
    this.setData({ showCard: false });
  },

  onCardItemTap(e: WechatMiniprogram.TouchEvent) {
    const index = Number(e.currentTarget.dataset.index ?? 0);
    void this.goTo(index);
  },

  noop() {
    // 阻止遮罩点击穿透
  },

  async onSubmit() {
    await this.submitInternal(false);
  },

  async submitInternal(auto: boolean) {
    const session = this.sessionRef;
    if (!session || this.data.submitting) return;
    if (!auto) {
      const un = unansweredCount(session);
      const message = un > 0
        ? `还有 ${un} 题未作答。交卷后将不能修改，并立即显示答案与解析。`
        : '交卷后将立即批改并显示答案与解析，确认交卷吗？';
      const ok = await showModal('确认交卷', message, '交卷', '继续答题');
      if (!ok) return;
    }
    this.stopTicker();
    await this.flush();
    this.setData({ submitting: true });
    try {
      await submitSession(getStore(), session.id);
      wx.redirectTo({ url: `/packages/practice/pages/result/index?id=${session.id}` });
    } catch (err) {
      this.setData({ submitting: false });
      toast(err instanceof Error ? err.message : '交卷失败');
      this.startTicker();
    }
  },

  onExit() {
    wx.showActionSheet({
      itemList: ['保存并退出', '放弃本次练习'],
      success: (res) => {
        if (res.tapIndex === 0) {
          void this.exitWithSave();
        } else if (res.tapIndex === 1) {
          void this.exitAbandon();
        }
      },
    });
  },

  async exitWithSave() {
    const session = this.sessionRef;
    if (!session) {
      wx.navigateBack();
      return;
    }
    await this.flush();
    await pauseSession(getStore(), session.id);
    wx.navigateBack();
  },

  async exitAbandon() {
    const session = this.sessionRef;
    if (!session) {
      wx.navigateBack();
      return;
    }
    const ok = await showModal(
      '放弃本次练习',
      '放弃后本次作答不计入报告，也不会更新错题与复习计划。',
      '确认放弃',
      '继续答题',
    );
    if (!ok) return;
    await abandonSession(getStore(), session.id);
    wx.navigateBack();
  },

  onBackHome() {
    wx.switchTab({ url: '/pages/home/index' });
  },
});