// Generated from tabby-spots/minigame by sync-runtime.cjs
const factories = {
"./game": function (require, module) {
const { uiFont } = require('./font');
const { fetchNewCatalog } = require('./catalog');
const { Journal, newRun, savedRun, MAX_HP } = require('./journal');
const { CloudProgress, requestProgress, visitGiftSlot } = require('./progress');
const { ComparisonBoard } = require('./board');
const { PanGuide } = require('./pan-guide');
const { GameAssets, Sound } = require('./assets');
const { bindInput } = require('./input');
const { COLORS: C, rounded, box, text, cover, icon, cat, cheeringCat, heart, driedFish, makeDefaultCover } = require('./draw');
const { paragraphLines, drawParagraphLine } = require('./modal-text');
const { drawVisitGift, ENTRANCE_MS: GIFT_ENTRANCE_MS } = require('./visit-gift');

const pad = value => String(value).padStart(2, '0');
const timeText = seconds => pad(Math.floor(seconds / 60)) + ':' + pad(seconds % 60);
const HOME_TITLE = '橘猫陪你找不同';
const hintParts = ending => ['给橘猫喂', {label:'一条', icon:'fish', suffix:'，'}, '它就能帮你找一处不同' + ending];
const PLAY_GUIDE = [
  {number:1, parts:['对照上下两幅画，点出不同之处。画卷可以拖动，也可以双指放大。']},
  {number:2, parts:['每个关卡首次通关后可获得', {label:'一条', icon:'fish', suffix:'。'}]},
  {number:3, parts:hintParts('。')}
];
const FLING_DECAY_MS = 240;
const FOUND_MARK_SETTLE_MS = 500;
const FOUND_MARK_SHRINK_MS = 100;
const eventTime = event => Number.isFinite(event.timeStamp) ? event.timeStamp : Date.now();
const contains = (rect, point) => point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;
const touchPoints = event => {
  const touches = event.changedTouches?.length ? event.changedTouches : event.touches;
  return Array.from(touches || [], t => ({ id: t.identifier, x: t.clientX ?? t.pageX, y: t.clientY ?? t.pageY }));
};

class Game {
  constructor(visitClock = Date.now, { assets = new GameAssets(), bindControls = bindInput } = {}) {
    this.visitClock = visitClock;
    this.visitSlot = visitGiftSlot(visitClock());
    this.canvas = wx.createCanvas();
    GameGlobal.canvas = this.canvas;
    this.ctx = this.canvas.getContext('2d');
    this.assets = assets;
    this.sound = new Sound(false);
    this.board = new ComparisonBoard({
      onTap: (point, pane) => this.inspect(point, pane),
      onDrag: () => this.panGuide?.dismissPaw(),
      onView: view => { if (this.run) { this.run.view = view; this.needsSave = true; } }
    });
    this.foundAt = new Map();
    this.screen = 'catalog';
    this.scroll = 0;
    this.scrollLimit = 0;
    this.scrollSpeed = 0;
    this.hits = [];
    this.covers = new Map();
    this.defaultCover = makeDefaultCover(wx.createCanvas());
    this.catalogVersion = 0;
    this.loadId = 0;
    this.active = true;
    this.lastSave = Date.now();
    this.lastFrame = 0;
    this.resize();
    bindControls(this);
    wx.onHide(() => this.hide());
    this.sharedScene = wx.getLaunchOptionsSync?.()?.query?.chapter;
    wx.showShareMenu?.({});
    wx.onShareAppMessage?.(() => this.shareCard());
    wx.onShow(options => this.show(options));
    if (wx.onWindowResize) wx.onWindowResize(() => this.resize());
    GameGlobal.previewVisitGift = period => {
      if (period !== 'morning' && period !== 'evening') return;
      if (this.screen === 'catalog') return;
      if (this.modal?.kind === 'visit-gift') this.modal.dismiss();
      this.openVisitGift(period === 'morning' ? 0 : 1, true);
    };
    this.startup = this.startCatalog();
    wx.onNetworkStatusChange?.(network => {
      this.offline = !network.isConnected;
      if (this.progress) this.progress.offline = this.offline;
      if (network.isConnected && this.chapters) {
        this.loadCovers();
        if (this.active) this.progress?.sync(true);
      }
    });
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  startCatalog() {
    if (this.catalogRequest) return this.catalogRequest;
    if (!this.catalogVersion) {
      const cached = this.assets.readCachedCatalog();
      if (cached) this.applyCatalog(cached);
      else {
        this.catalogError = false;
        this.hits = [];
        this.lastSignature = null;
      }
    }
    this.catalogRequest = fetchNewCatalog(this.assets, this.catalogVersion).then(catalog => {
      if (catalog) this.applyCatalog(catalog);
    }).catch(error => {
      this.catalogError = !this.catalogVersion;
      console.warn('[TABBY] Catalog refresh unavailable', error);
    }).finally(() => { this.catalogRequest = null; });
    return this.catalogRequest;
  }

  applyCatalog(catalog) {
    const updating = this.catalogVersion > 0;
    this.catalogVersion = catalog.version;
    this.chapters = catalog.chapters;
    this.levels = this.chapters.reduce((levels, chapter) => levels.concat(chapter.levels), []);
    if (!updating) {
      this.journal = new Journal(this.chapters, {
        getItem: key => { const value = wx.getStorageSync(key); return value === '' ? null : value; },
        setItem: (key, value) => wx.setStorageSync(key, value),
        keys: wx.getStorageInfoSync && (() => wx.getStorageInfoSync().keys),
        removeItem: key => wx.removeStorageSync ? wx.removeStorageSync(key) : wx.setStorageSync(key, '')
      });
      this.sound.enabled = this.journal.read('sound', true);
      const music = this.journal.read('music');
      this.sound.musicEnabled = music ?? this.sound.enabled;
      if (music === null) this.journal.write('music', this.sound.musicEnabled);
      this.screen = 'home';
      const request = this.assets.config.progressService && wx.cloud?.callContainer
        ? (payload, migrationAt) => requestProgress(this.assets, payload, migrationAt) : null;
      this.progress = new CloudProgress(this.journal, request, reset => this.restoreProgress(reset));
      this.progress.offline = this.offline;
      this.refreshVisitProgress();
    } else {
      this.journal.chapters = this.chapters;
      const coverPaths = new Set(this.chapters.map(chapter => chapter.cover));
      for (const path of this.covers.keys()) {
        if (!coverPaths.has(path)) this.covers.delete(path);
      }
      this.assets.releaseImages('assets/covers/', coverPaths);
      if (this.screen === 'scene') {
        this.chapter = this.chapters.find(c => c.id === this.chapter.id);
        if (this.chapter) {
          const first = this.chapter.levels[0];
          this.assets.releaseLevel([first.a, first.b]);
          this.assets.preload(first);
        } else this.home();
      } else if (this.screen === 'game') {
        // Keep this round's artwork and targets together. Navigation uses the new edition.
        const next = this.nextLevel();
        this.assets.releaseLevel([this.level.a, this.level.b, next?.a, next?.b]);
        if (this.ready) this.assets.preload(next);
        if (this.modal?.kind === 'result') this.result();
      }
      this.catalogNoticePending = true;
    }
    if (this.screen !== 'game') {
      this.hits = [];
      this.uiTouch = null;
      this.listLayer = null;
      this.listHeaderHits = null;
    }
    this.lastSignature = null;
    this.loadCovers();
    this.showCatalogNotice();
    this.openSharedScene();
    console.info('[TABBY] Catalog v' + catalog.version, this.chapters.length, 'scenes,', this.levels.length, 'levels');
  }

  shareCard() {
    if (!this.chapter) return {title: HOME_TITLE};
    const imageUrl = this.pictures?.[0]?.src || this.covers.get(this.chapter.cover)?.src;
    return {title: HOME_TITLE + ' · ' + this.chapter.name, query: 'chapter=' + encodeURIComponent(this.chapter.id),
      ...(imageUrl && {imageUrl})};
  }

  openSharedScene() {
    if (!this.sharedScene || !this.chapters) return;
    const chapter = this.chapters.find(c => c.id === this.sharedScene);
    this.sharedScene = null;
    if (chapter) this.scene(chapter);
  }

  restoreProgress(reset) {
    this.listLayer = this.listHeaderHits = this.lastSignature = null;
    this.hits = [];
    this.uiTouch = null;
    if (this.modal?.kind === 'visit-gift' && !this.modal.preview && !this.progress.canClaimGift(this.modal.slot)) this.modal.dismiss();
    if (this.screen === 'game' && (reset || !this.journal.unlocked(this.level) ||
        (this.run?.status === 'won' && !this.journal.cleared(this.level)))) {
      // Leaving a level usually saves it. Discard the obsolete run first.
      this.clockStart = null;
      this.run = null;
      this.home();
      wx.showToast?.({ title: '游玩进度已重置', icon: 'none' });
      return;
    }
    if (this.modal?.kind === 'result') this.result();
    if (this.modal?.kind === 'hint-confirm') this.showHintDialog();
  }

  showCatalogNotice() {
    if (this.active && this.catalogNoticePending) {
      this.catalogNoticePending = false;
      wx.showToast({ title: '关卡场景信息已更新', icon: 'none', mask: false, duration: 2200 });
    }
  }

  async loadCovers() {
    const chapters = this.chapters;
    if (this.loadingCovers === chapters) return;
    this.loadingCovers = chapters;
    const paths = [...new Set(chapters.map(chapter => chapter.cover))].filter(path => !this.covers.has(path));
    const worker = async () => {
      while (paths.length && this.chapters === chapters) {
        const path = paths.shift();
        try {
          const image = await this.assets.image(path);
          if (this.chapters === chapters) this.covers.set(path, image);
        } catch (error) { console.warn('[TABBY] Cover unavailable', path, error); }
      }
    };
    try { await Promise.all([worker(), worker(), worker()]); }
    finally { if (this.loadingCovers === chapters) this.loadingCovers = null; }
  }

  catalogPage() {
    const state = 'catalog-' + this.catalogError;
    if (this.lastSignature === state) return;
    this.lastSignature = state;
    this.hits = [];
    const ctx = this.ctx, x = this.width / 2, y = this.height / 2;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.background();
    cat(ctx, x - 35, y - 89, 70);
    const message = this.catalogError ? '场景图鉴暂时未能加载' : '正在展开场景图鉴…';
    text(ctx, message, x, y + 2, 17, C.ink, 'bold', this.width - 40, 'center');
    if (this.catalogError) this.button({ x: x - 58, y: y + 33, w: 116, h: 44 }, '重新加载', () => this.startCatalog(), true);
  }

  resize() {
    const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
    this.width = info.windowWidth || info.screenWidth;
    this.height = info.windowHeight || info.screenHeight;
    this.dpr = Math.min(info.pixelRatio || 1, this.screen === 'game' ? 3 : 2);
    const pixelWidth = Math.round(this.width * this.dpr), pixelHeight = Math.round(this.height * this.dpr);
    if (this.canvas.width !== pixelWidth) this.canvas.width = pixelWidth;
    if (this.canvas.height !== pixelHeight) this.canvas.height = pixelHeight;
    this.safeBottom = Math.max(6, this.height - (info.safeArea?.bottom || this.height));
    let menu = {};
    try { menu = wx.getMenuButtonBoundingClientRect() || {}; } catch (_) {}
    const menuHeight = menu.height > 0 ? menu.height : 32;
    this.top = Number.isFinite(menu.top) ? menu.top : Number.isFinite(menu.bottom) ? menu.bottom - menuHeight : Math.max(8, info.safeArea?.top || 0);
    this.menuRect = {
      x: menu.left > 0 ? menu.left : this.width - 94,
      y: this.top, w: menu.width > 0 ? menu.width : 87, h: menuHeight
    };
    this.homeTop = this.top;
    this.headerHeight = this.top + menuHeight + 8;
    this.listLayer = null;
    this.listHeaderHits = null;
    this.dragBlend = null;
    this.scrollSpeed = 0;
    this.uiTouch = null;
    this.lastSignature = null;
    this.preparePaper();
    this.positionPanes();
    if (this.ready && this.level) {
      this.board.setScene(this.level, this.panes, this.run.view);
      if (this.panGuide && !this.panGuide.pawGone) {
        const elapsed = this.panGuide.elapsed;
        this.panGuide = new PanGuide(this.board);
        this.panGuide.advance(this.board, elapsed);
      }
    }
  }

  positionPanes() {
    const header = this.headerHeight;
    const bottom = this.height - this.safeBottom - 62;
    const y = header + 5, paneHeight = (bottom - y - 13) / 2;
    this.panes = [
      { x: 10, y: y + 3, w: this.width - 20, h: paneHeight },
      { x: 10, y: y + paneHeight + 13, w: this.width - 20, h: paneHeight }
    ];
    this.boardRect = { x: 6, y, w: this.width - 12, h: bottom - y + 3 };
    this.footerRect = { x: 6, y: bottom + 10, w: this.width - 12, h: 46 };
  }

  canPlay() {
    return this.active && this.screen === 'game' && this.ready && this.run?.status === 'playing' && !this.modal;
  }

  save() {
    if (this.run && this.level) this.journal.save(this.level, this.run);
    this.needsSave = false;
    this.lastSave = Date.now();
  }

  debit(now = Date.now()) {
    if (this.clockStart != null) this.run.remaining = Math.max(0, this.run.remaining - Math.max(0, now - this.clockStart));
    this.clockStart = this.canPlay() ? now : null;
  }

  pauseClock() { this.debit(); this.clockStart = null; }

  leave(keep = []) {
    this.panGuide = null;
    this.foundAt.clear();
    this.cheeredAt = null;
    this.winReward = '';
    this.sound.music(false);
    this.pauseClock();
    this.save();
    this.board.cancel();
    this.uiTouch = null;
    this.hits = [];
    this.listLayer = null;
    this.scrollSpeed = 0;
    this.ready = false;
    this.loadId++;
    this.modal = null;
    this.toast = null;
    this.miss = null;
    this.pictures = null;
    this.level = this.run = null;
    this.assets.releaseLevel(keep);
  }

  home() {
    this.leave();
    this.screen = 'home';
    this.chapter = null;
    this.scroll = 0;
    this.scrollLimit = 0;
    this.resize();
  }

  scene(chapter) {
    const current = this.chapters.find(c => c.id === chapter?.id);
    if (!current) { this.home(); return; }
    const first = current.levels[0];
    this.leave([first.a, first.b]);
    this.screen = 'scene';
    this.chapter = current;
    this.scroll = 0;
    this.scrollLimit = 0;
    this.resize();
    this.assets.preload(first);
  }

  nextLevel() {
    const chapter = this.chapters.find(c => c.id === this.level.chapter);
    const current = chapter?.levels.find(l => l.id === this.level.id);
    return current && chapter.levels[current.number];
  }

  back() {
    if (this.screen === 'game') this.scene(this.chapter);
    else this.home();
  }

  async openLevel(candidate, restart = false) {
    const level = this.levels.find(l => l.id === candidate?.id);
    if (!level || !this.journal.unlocked(level)) {
      if (this.screen === 'game') this.scene(this.chapter);
      return;
    }
    this.leave([level.a, level.b]);
    const ticket = ++this.loadId;
    this.screen = 'game';
    if (this.listCanvas && this.listCanvas.height > 1) this.listCanvas.height = 1;
    this.chapter = this.chapters.find(c => c.id === level.chapter);
    this.level = level;
    this.run = restart ? newRun(level) : this.journal.restore(level);
    this.journal.remember(level);
    this.loadError = '';
    this.scroll = 0;
    this.resize();
    this.save();
    try {
      const pictures = await this.assets.level(level);
      if (ticket !== this.loadId) return;
      this.pictures = pictures;
      this.board.setScene(level, this.panes, this.run.view);
      this.ready = true;
      if (this.run.status === 'playing') {
        this.run.started = true;
        if (this.journal.recordLevelVisit(level.id)) {
          this.panGuide = new PanGuide(this.board);
          this.frameTime = null;
        }
      }
      this.save();
      this.clockStart = this.canPlay() ? Date.now() : null;
      console.info('[TABBY] Level ready', level.id, pictures[0].width, pictures[0].height);
      if (this.run.status === 'won') this.result();
      else this.sound.music(this.canPlay());
      this.assets.preload(this.nextLevel());
    } catch (error) {
      if (ticket !== this.loadId) return;
      console.error('[TABBY] Illustration error', error);
      this.loadError = '画卷未能加载，请重试';
    }
  }

  inspect(point, pane) {
    if (!this.canPlay()) return;
    this.debit();
    if (this.run.remaining <= 0) { this.finish('lost'); return; }
    const index = this.board.hit(point, this.level.spots);
    if (index >= 0) {
      if (this.run.found.includes(index)) { this.notify('这处已经找到了'); return; }
      this.run.found.push(index);
      this.foundAt.set(index, Date.now());
      if (index === this.run.hinted) this.run.hinted = null;
      this.sound.play('found');
      if (this.run.found.length === this.level.count) { this.finish('won'); return; }
      this.notify('找到一处！' + this.level.spots[index].label);
    } else {
      this.run.hp--;
      this.sound.play('miss');
      if (wx.vibrateShort) wx.vibrateShort({ type: 'light', fail() {} });
      this.miss = { point, pane, until: Date.now() + 700 };
      if (this.run.hp === 0) { this.finish('lost'); return; }
      this.notify('这里相同，体力 −1');
    }
    this.save();
  }

  hint() {
    if (!this.canPlay()) return;
    this.debit();
    if (this.run.remaining <= 0) { this.finish('lost'); return; }
    this.showHintDialog();
  }

  showHintDialog() {
    const run = this.run;
    const spots = this.level.spots;
    const previous = run.hinted ?? -1;
    let next = -1;
    for (let offset = 1; offset <= spots.length; offset++) {
      const index = (previous + offset) % spots.length;
      if (index !== previous && !run.found.includes(index)) { next = index; break; }
    }
    const canSpend = this.progress.fish > 0 && next >= 0;
    const confirmation = {
      kind: 'hint-confirm', title: '橘猫提示', cat: 'center',
      paragraphs: [{parts:hintParts('')}, {parts:[{icon:'fish', label:'当前', count:this.progress.fish}]}],
      buttons: [{label: canSpend ? '取消' : '继续找不同', primary: !canSpend,
        action: () => { if (this.modal === confirmation) this.closeModal(); }}]
    };
    if (next < 0) confirmation.paragraphs.push('最后一处已经圈出啦。');
    if (canSpend) confirmation.buttons.push({label: '确认', primary: true, action: () => {
      if (this.modal !== confirmation || this.run !== run || !this.active) return;
      try {
        if (!this.progress.spendHint(this.level, run, next)) { this.showHintDialog(); return; }
      } catch (_) { this.closeModal(); this.notify('存档暂时无法保存，请重试'); return; }
      this.closeModal();
      this.panGuide = null;
      this.board.focus(spots[next]);
      this.save();
      this.sound.play('hint');
      this.notify('喵，看看「' + spots[next].label + '」！', true);
    }});
    this.openModal(confirmation);
  }

  finish(status) {
    this.pauseClock();
    this.run.status = status;
    if (status === 'won') {
      try {
        const firstClear = this.progress.complete(this.level.id, savedRun(this.level, this.run));
        this.winReward = firstClear ? {parts:['首次通关获得', {label:'一条', icon:'fish'}]} : '';
      }
      catch (_) { this.winReward = '本次通关暂未保存'; }
    }
    this.save();
    this.panGuide = null;
    if (status === 'won') this.cheeredAt = Date.now();
    this.sound.play(status);
    this.result();
  }

  result() {
    const won = this.run.status === 'won';
    const next = this.nextLevel();
    const chapter = this.chapters.find(item => item.id === this.level.chapter);
    const sceneCleared = won && chapter?.levels.every(level => this.journal.cleared(level));
    const replay = () => this.openLevel(this.level, true);
    let primary = { label: '重新开始', action: replay };
    if (won) {
      primary = next ? { label: '下一关', action: () => this.openLevel(next) }
                     : { label: '回到首页', action: () => this.home() };
    }
    this.openModal({
      title: won ? '这一关找齐啦！' : this.run.hp <= 0 ? '体力用完啦' : '本关时间已到',
      cat: won && 'victory',
      paragraphs: [(sceneCleared ? '场景已通关 · ' : '') + this.level.name + ' · 已找到 ' + this.run.found.length + ' / ' + this.level.count + ' 处不同。', ...(won && this.winReward ? [this.winReward] : [])],
      buttons: [
        { label: '返回场景', action: () => this.scene(this.chapter) },
        { ...primary, primary: true }
      ],
      links: won ? [{ label: '再次游玩', action: replay, outlined: true }] : undefined,
      kind: 'result'
    });
  }

  pause() {
    if (this.screen !== 'game' || this.run?.status !== 'playing') return;
    const guide = { icon: 'help', label: '玩法说明', expanded: false, detail: PLAY_GUIDE,
      action: () => { guide.expanded = !guide.expanded; this.lastSignature = null; } };
    this.openModal({
      title: '观察暂停', kind: 'pause',
      caption: '剩余 ' + timeText(Math.ceil(this.run.remaining / 1000)),
      paragraphs: [], rows: [this.soundRow(), this.musicRow(), guide],
      buttons: [{ label: '继续观察', primary: true, action: () => this.closeModal() }],
      links: [
        { label: '返回场景', action: () => this.scene(this.chapter) },
        { label: '重新开始', action: () => this.confirmRestart() }
      ]
    });
  }

  confirmRestart() {
    this.openModal({
      title: '重新开始？',
      paragraphs: ['重新开始会清空本次闯关进度。'],
      buttons: [
        { label: '取消', action: () => this.pause() },
        { label: '确认重开', primary: true, action: () => this.openLevel(this.level, true) }
      ]
    });
  }

  soundRow() {
    const soundRow = {
      icon: this.sound.enabled ? 'sound' : 'mute', label: '游戏音效', toggle: this.sound.enabled,
      action: () => {
        this.sound.enabled = !this.sound.enabled;
        this.journal.write('sound', this.sound.enabled);
        if (this.sound.enabled) this.sound.play('button');
        else this.sound.stopEffects();
        soundRow.toggle = this.sound.enabled;
        soundRow.icon = this.sound.enabled ? 'sound' : 'mute';
      }
    };
    return soundRow;
  }

  musicRow() {
    const row = {
      icon: 'music', label: '背景音乐', toggle: this.sound.musicEnabled,
      action: () => {
        this.sound.musicEnabled = !this.sound.musicEnabled;
        row.toggle = this.sound.musicEnabled;
        this.journal.write('music', row.toggle);
        this.sound.music(this.canPlay());
      }
    };
    return row;
  }

  settings(cacheNote = '', progressNote = '') {
    this.openModal({
      title: '设置', paragraphs: [], kind: 'settings', cat: 'center',
      rows: [this.soundRow(), this.musicRow(), { icon: 'help', label: '玩法说明', action: () => this.help() },
        { icon: 'photos', label: '清除图片缓存', note: cacheNote, action: () => this.confirmClearCache() },
        { icon: 'clear', label: '清除游玩进度', note: progressNote, action: () => this.confirmClearProgress() }],
      buttons: [{ label: '完成', primary: true, action: () => this.closeModal() }]
    });
  }

  confirmClearProgress() {
    const confirm = {
      title: '清除全部游玩进度？', kind: 'progress-confirm',
      paragraphs: ['已通关 ' + this.levels.filter(level => this.journal.cleared(level)).length +
        ' 关，小鱼干剩余 ' + (this.progress?.fish || 0) + ' 条。', '确认后，当前账号的关卡进度和小鱼干都将清零，无法恢复。重新闯关可再次获得首通奖励。'],
      buttons: [
        { label: '取消', primary: true, action: () => this.settings() },
        { label: '确认清除', action: () => {
          if (this.modal !== confirm || !this.active) return;
          try {
            this.progress.clear();
            this.settings('', '已清除');
          } catch (_) { this.settings('', '存档暂时无法清除，请重试'); }
        } }
      ]
    };
    this.openModal(confirm);
  }

  confirmClearCache() {
    const confirm = {
      title: '清除图片缓存？', kind: 'cache-confirm',
      paragraphs: ['将清除已下载的关卡图片。下次进入这些关卡时，图片会重新加载。你的游玩进度会保留。'],
      buttons: [
        { label: '取消', action: () => this.settings() },
        { label: '确认清除', primary: true, action: async () => {
          if (this.modal !== confirm) return;
          const busy = { title: '正在清除图片…', paragraphs: [], buttons: [] };
          this.openModal(busy);
          try {
            await this.assets.clearStageCache();
            if (this.modal === busy) this.settings('已清除');
          } catch (_) {
            if (this.modal === busy) this.settings('清除失败，请重试');
          }
        } }
      ]
    };
    this.openModal(confirm);
  }

  help() {
    this.openModal({
      title: '橘猫陪你找不同',
      cat: true,
      paragraphs: PLAY_GUIDE,
      buttons: [{ label: '返回设置', primary: true, action: () => this.settings() }]
    });
  }

  refreshVisitProgress() {
    const slot = this.visitSlot;
    const ready = this.progress.sync(true).then(() => {
      if (!this.active || this.progressReady !== ready) return;
      this.pendingGift = slot;
      this.offerVisitGift();
    });
    this.progressReady = ready;
  }

  offerVisitGift() {
    const slot = this.pendingGift;
    if (slot == null) return;
    if (slot !== visitGiftSlot(this.visitClock()) || !this.progress.canClaimGift(slot)) {
      this.pendingGift = null;
      return;
    }
    // Let a player finish an existing interaction or load the level before showing the gift.
    if (this.screen === 'catalog' || (this.modal && this.modal.kind !== 'pause') || (this.screen === 'game' && !this.ready && !this.loadError)) return;
    this.pendingGift = null;
    this.openVisitGift(slot);
  }

  openVisitGift(slot, preview = false) {
    const previous = this.modal;
    const gift = {
      kind:'visit-gift', preview, previous, slot, title:slot % 2 === 0 ? '早上好' : '晚上好', message:'送你一条',
      openedAt:Date.now(), reducedMotion:typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches,
      dismiss:() => { if (previous) this.openModal(previous); else this.closeModal(); },
      buttons:[{label:'开心收下', primary:true, action:() => {
        if (!this.active || this.modal !== gift) return;
        try {
          if (!preview) this.progress.claimGift(slot, this.visitClock());
          gift.dismiss();
        } catch (_) {
          gift.caption = '暂时无法保存，请再试一次';
          this.lastSignature = null;
        }
      }}]
    };
    this.openModal(gift);
  }

  openModal(modal) {
    this.sound.music(false);
    this.pauseClock();
    this.save();
    this.board.cancel();
    this.modal = modal;
    this.uiTouch = null;
    this.hits = [];
    this.scrollSpeed = 0;
    this.dragBlend = null;
    this.listHeaderHits = null;
    this.lastSignature = null;
  }

  closeModal() {
    this.modal = null;
    if (this.panGuide) this.frameTime = null;
    this.sound.music(this.canPlay());
    this.hits = [];
    this.lastSignature = null;
    this.clockStart = this.canPlay() ? Date.now() : null;
  }

  notify(message, fromCat = false) {
    this.toast = { message, fromCat, until: Date.now() + (fromCat ? 4000 : 2400) };
  }

  hide() {
    this.pauseClock();
    this.active = false;
    this.pendingGift = null;
    if (this.modal?.kind === 'visit-gift') this.modal.dismiss();
    this.board.cancel();
    this.uiTouch = null;
    this.scrollSpeed = 0;
    this.dragBlend = null;
    this.sound.stop();
    this.save();
    this.progress?.suspend();
  }

  show(options) {
    if (options?.query?.chapter) this.sharedScene = options.query.chapter;
    const returning = !this.active;
    this.active = true;
    if (returning) {
      this.visitSlot = visitGiftSlot(this.visitClock());
      this.startCatalog();
      if (this.progress) {
        this.progress.suspended = false;
        this.refreshVisitProgress();
      }
    }
    this.showCatalogNotice();
    if (this.chapters) this.loadCovers();
    this.listHeaderHits = null;
    this.lastSignature = null;
    this.openSharedScene();
    if (returning && this.run?.status === 'lost') this.openLevel(this.level, true);
    else if (this.ready && this.run?.status === 'playing' && !this.modal) this.pause();
  }

  get listTop() {
    return this.headerHeight;
  }

  setScroll(value) {
    this.scroll = Math.max(0, Math.min(this.scrollLimit, value));
  }

  listOffset(clock) {
    const blend = this.dragBlend;
    if (!blend) return this.scroll;
    const remaining = 1 - (clock - blend.start) / blend.duration;
    if (remaining <= 0) {
      this.dragBlend = null;
      return this.scroll;
    }
    return Math.max(0, Math.min(this.scrollLimit, this.scroll + blend.delta * Math.min(1, remaining)));
  }

  advanceScroll(now) {
    if (!this.scrollSpeed) return;
    const elapsed = this.flingFrame == null ? 0 : Math.min(64, Math.max(0, now - this.flingFrame));
    this.flingFrame = now;
    const decay = Math.exp(-elapsed / FLING_DECAY_MS);
    this.setScroll(this.scroll + this.scrollSpeed * FLING_DECAY_MS * (1 - decay));
    this.scrollSpeed *= decay;
    const atEdge = this.scrollSpeed > 0 ? this.scroll === this.scrollLimit : this.scroll === 0;
    if (atEdge || Math.abs(this.scrollSpeed) < .025) this.scrollSpeed = 0;
  }

  wheel(event) {
    if (!this.active || this.modal) return false;
    const dx = Number.isFinite(event.deltaX) ? event.deltaX : 0;
    const dy = Number.isFinite(event.deltaY) ? event.deltaY : 0;
    if (!dx && !dy) return false;
    if (this.screen !== 'game') {
      if (event.y < this.listTop) return false;
      this.scrollSpeed = 0;
      this.dragBlend = null;
      this.setScroll(this.scroll + (dy || dx));
      return true;
    }
    if (!this.canPlay() || this.board.points.size) return false;
    const index = this.board.paneAt(event);
    if (index < 0) return false;
    const { z, cx, cy } = this.board.view;
    const pane = this.panes[index];
    const point = { x: event.x - pane.x, y: event.y - pane.y };
    if (!event.ctrlKey && (event.shiftKey || Math.abs(dx) > Math.abs(dy))) {
      this.board.view.cx += (dx || dy) / this.board.worldW;
      this.board.layout();
    } else {
      this.board.zoom(this.board.view.z * Math.exp(-dy * .0025), point, this.board.world(point));
    }
    if (z !== this.board.view.z || cx !== this.board.view.cx || cy !== this.board.view.cy) this.panGuide?.dismissPaw();
    return true;
  }

  touchStart(event) {
    const points = touchPoints(event);
    if (this.canPlay() && points.some(point => this.board.paneAt(point) >= 0)) {
      this.board.start(points);
      return;
    }
    if (!points.length || this.board.points.size || this.uiTouch) return;
    const point = points[0];
    const list = this.screen !== 'game' && !this.modal && point.y >= this.listTop;
    const stopping = list && this.scrollSpeed !== 0;
    if (list && this.dragBlend) this.setScroll(this.listOffset(Date.now()));
    this.dragBlend = null;
    this.scrollSpeed = 0;
    this.uiTouch = { id: point.id, start: point, dragY: point.y, moved: false, stopping,
      samples: list ? [{ y: point.y, at: eventTime(event) }] : null };
  }

  touchMove(event) {
    const points = touchPoints(event);
    if (this.board.points.size) { this.board.move(points); return; }
    const gesture = this.uiTouch;
    const point = points.find(point => point.id === gesture?.id);
    if (!gesture || !point) return;
    const dy = point.y - gesture.start.y;
    if (Math.hypot(point.x - gesture.start.x, dy) > 6 || (gesture.samples && Math.abs(dy) > 3)) gesture.moved = true;
    if (gesture.samples && gesture.moved) {
      const at = eventTime(event);
      const samples = gesture.samples;
      const interval = at - samples[samples.length - 1].at;
      if (point.y !== gesture.dragY) {
        const clock = Date.now();
        const from = this.listOffset(clock);
        this.setScroll(this.scroll + gesture.dragY - point.y);
        gesture.dragY = point.y;
        // Fill display frames between sparse phone touch events. Never predict past the finger.
        this.dragBlend = null;
        if (point.id !== 'mouse' && interval > this.frameInterval * 1.35 && interval <= 70) {
          this.dragBlend = { delta: from - this.scroll, start: clock - this.frameInterval / 2, duration: Math.min(32, interval) };
        }
      }
      while (samples.length && at - samples[0].at > 100) samples.shift();
      if (samples.length && at === samples[samples.length - 1].at) samples.pop();
      samples.push({ y: point.y, at });
    }
  }

  touchEnd(event, allowTap = true) {
    const points = touchPoints(event);
    if (this.board.points.size) {
      this.board.end(points, allowTap && this.canPlay());
      return;
    }
    const gesture = this.uiTouch;
    const point = points.find(point => point.id === gesture?.id);
    if (!point) return;
    if (allowTap && gesture.samples && point.id !== 'mouse') this.touchMove(event);
    this.uiTouch = null;
    if (!allowTap) return;
    if (gesture.moved && gesture.samples && point.id !== 'mouse') {
      const first = gesture.samples[0], elapsed = eventTime(event) - first.at;
      const speed = elapsed > 0 ? (first.y - point.y) / elapsed : 0;
      if (Math.abs(speed) >= .12 && (speed > 0 ? this.scroll < this.scrollLimit : this.scroll > 0)) {
        this.scrollSpeed = Math.max(-3, Math.min(3, speed));
        this.flingFrame = this.frameTime;
      }
    }
    if (gesture.stopping || gesture.moved || Math.hypot(point.x - gesture.start.x, point.y - gesture.start.y) > 6) return;
    const hit = [...this.hits].reverse().find(hit => contains(hit, point) && (!hit.clip || contains(hit.clip, point)));
    if (hit) { this.sound.play('button'); hit.action(); }
  }

  register(rect, action, enabled = true) {
    if (enabled) this.hits.push({ ...rect, action });
  }

  button(rect, label, action, primary = false, enabled = true) {
    const ctx = this.ctx;
    ctx.save();
    if (!enabled) ctx.globalAlpha = .48;
    box(ctx, rect, primary ? '#ffce87' : '#fff6e9', primary ? C.buttonBorder : C.line, 7);
    text(ctx, label, rect.x + rect.w / 2, rect.y + rect.h / 2, 14, C.ink, 'bold', rect.w - 14, 'center');
    ctx.restore();
    this.register({ ...rect, label }, action, enabled);
  }

  headerButton(kind, x, y, size, action) {
    icon(this.ctx, kind, x, y, size, C.buttonBorder);
    this.register({ x: x - 22, y: y - 22, w: 44, h: 44, label: kind === 'back' ? '返回' : '暂停' }, action);
  }

  preparePaper() {
    const scale = Math.min(this.dpr, 2);
    const size = this.width + 'x' + this.height + '@' + scale;
    if (this.paperSize === size) return;
    if (!this.paperCanvas) this.paperCanvas = wx.createCanvas();
    this.paperCanvas.width = Math.ceil(this.width * scale);
    this.paperCanvas.height = Math.ceil(this.height * scale);
    const ctx = this.paperCanvas.getContext('2d');
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.fillStyle = C.paper;
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.fillStyle = '#66493323';
    ctx.beginPath();
    for (let y = 3; y < this.height; y += 6) {
      for (let x = 3; x < this.width; x += 6) {
        ctx.moveTo(x + .6, y);
        ctx.arc(x, y, .6, 0, Math.PI * 2);
      }
    }
    ctx.fill();
    this.paperSize = size;
  }

  background() {
    this.ctx.drawImage(this.paperCanvas, 0, 0, this.width, this.height);
  }

  paintHomeCat(now) {
    const size = this.menuRect.h + 4;
    cat(this.ctx, 10, this.top - 2, size, now, true);
  }

  header(now, refreshPaper = true) {
    const ctx = this.ctx, width = this.width;
    const home = this.screen === 'home';
    const top = this.top;
    const rowHeight = this.menuRect.h;
    const middle = top + rowHeight / 2;
    const navX = 25;
    const bottom = this.headerHeight;
    if (refreshPaper) {
      ctx.save(); ctx.beginPath();
      ctx.rect(0, 0, width, this.headerHeight);
      ctx.clip(); this.background(); ctx.restore();
    }
    if (home) {
      const catSize = rowHeight + 4, titleX = 14 + catSize;
      const titleWidth = this.menuRect.x - titleX - 8;
      const titleSize = Math.min(18, Math.floor(titleWidth / HOME_TITLE.length));
      this.paintHomeCat(now);
      this.register({ x: 10 + catSize / 2 - 22, y: middle - 22, w: 44, h: 44, label: '设置' }, () => this.settings());
      text(ctx, HOME_TITLE, titleX, middle - 5, titleSize, C.ink, 'bold', titleWidth);
      text(ctx, 'TABBY SPOTS', titleX + 1, middle + 10, 7, '#805337', 'bold');
    } else if (this.screen === 'scene') {
      this.headerButton('back', navX, middle, 24, () => this.back());
      const count = this.chapter.levels.filter(level => this.journal.cleared(level)).length;
      const progress = count + '/' + this.chapter.levels.length;
      ctx.font = uiFont(11);
      const progressWidth = ctx.measureText(progress).width;
      const titleX = navX + 22;
      const titleWidth = this.menuRect.x - titleX - progressWidth - 16;
      ctx.font = uiFont(16, 'bold');
      const nameWidth = Math.min(titleWidth, ctx.measureText(this.chapter.name).width);
      text(ctx, this.chapter.name, titleX, middle, 16, C.ink, 'bold', titleWidth);
      text(ctx, progress, titleX + nameWidth + 8, middle + 1, 11, C.muted);
    } else {
      this.headerButton('pause', navX, middle, 28, () => this.pause());
      const remaining = Math.ceil(this.run.remaining / 1000), statusLeft = navX + 23;
      ctx.font = uiFont(18, 'bold', 'monospace');
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = remaining <= 30 ? '#aa422c' : C.ink;
      ctx.fillText(timeText(remaining), statusLeft, middle - 9);
      const balance = String(this.progress.fish);
      const rowY = middle + 11;
      ctx.font = uiFont(12, 'bold');
      const timesWidth = ctx.measureText('×').width;
      const countWidth = ctx.measureText(balance).width;
      const timesGap = 2;
      const heartSize = Math.min(14, (this.menuRect.x - statusLeft - 60 - 2 * timesGap - timesWidth - countWidth) / MAX_HP);
      for (let i = 0; i < MAX_HP; i++) {
        heart(ctx, statusLeft + heartSize / 2 + i * (heartSize + 3), rowY, heartSize, i < this.run.hp);
      }
      const divider = statusLeft + MAX_HP * (heartSize + 3) + 4;
      ctx.fillStyle = '#d8c9b8';
      ctx.fillRect(divider, rowY - 5, 1, 10);
      const fishLeft = divider + 8;
      driedFish(ctx, fishLeft + 10, rowY, 20, this.progress.fish > 0);
      const timesX = fishLeft + 20 + timesGap;
      text(ctx, '×', timesX, rowY, 12, C.deep, 'bold');
      text(ctx, balance, timesX + timesWidth + timesGap, rowY, 12, C.deep, 'bold');
    }
    ctx.beginPath(); ctx.moveTo(0, bottom); ctx.lineTo(width, bottom);
    ctx.strokeStyle = '#ddc9b3'; ctx.lineWidth = .7; ctx.stroke();
  }

  buildListLayer(coverState) {
    const home = this.screen === 'home';
    const top = 14, cardsTop = top + (home ? 42 + 228 : 244);
    const rowHeight = home ? 170 : 67;
    const rows = home ? Math.ceil(this.chapters.length / 2) : this.chapter.levels.length;
    const bottom = cardsTop + rows * rowHeight - (home ? 4 : 0);
    const clip = { x: 0, y: this.listTop, w: this.width, h: this.height - this.listTop };
    const footerInset = this.safeBottom + 6; // The 12 px footer text is drawn from its vertical center.
    const height = Math.max(clip.h, bottom + 18 + footerInset);
    const scale = Math.min(this.dpr, 2, 4096 / height, 4096 / this.width);
    if (!this.listCanvas) this.listCanvas = wx.createCanvas();
    const layer = this.listCanvas;
    if (layer.width !== Math.ceil(this.width * scale)) layer.width = Math.ceil(this.width * scale);
    if (layer.height !== Math.ceil(height * scale)) layer.height = Math.ceil(height * scale);
    const screenContext = this.ctx, screenHits = this.hits;
    try {
      this.ctx = layer.getContext('2d');
      this.hits = [];
      this.ctx.setTransform(scale, 0, 0, scale, 0, 0);
      // Bake opaque paper under the cards so scrolling only copies a single surface.
      const paperScale = Math.min(this.dpr, 2);
      const stripHeight = Math.max(6, Math.floor(this.height / 6) * 6);
      for (let y = 0; y < height; y += stripHeight) {
        const h = Math.min(stripHeight, height - y);
        this.ctx.drawImage(this.paperCanvas, 0, 0, this.width * paperScale, h * paperScale, 0, y, this.width, h);
      }
      if (home) this.homePage(top, cardsTop, rowHeight);
      else this.scenePage(top, cardsTop, rowHeight);
      text(this.ctx, home ? '更多场景，敬请期待' : '更多关卡，敬请期待', this.width / 2, height - footerInset, 12, C.muted, 'normal', Infinity, 'center');
      this.scrollLimit = height - clip.h;
      this.setScroll(this.scroll);
      const hits = this.hits.map(hit => ({ ...hit, contentY: hit.y, clip }));
      this.listLayer = { scale, hits, coverState, clip, offset: null };
    } finally {
      this.ctx = screenContext;
      this.hits = screenHits;
    }
  }

  currentListLayer() {
    const coverState = this.screen === 'home' ? this.covers.size : this.covers.has(this.chapter.cover);
    const scrolling = this.uiTouch?.moved || this.scrollSpeed !== 0;
    if (!this.listLayer || (this.listLayer.coverState !== coverState && !scrolling)) this.buildListLayer(coverState);
    return this.listLayer;
  }

  drawList(layer, offset) {
    const { scale, hits, clip } = layer;
    this.ctx.drawImage(this.listCanvas, 0, offset * scale, clip.w * scale, clip.h * scale,
      0, clip.y, clip.w, clip.h);
    for (const hit of hits) {
      hit.y = clip.y + hit.contentY - offset;
      if (hit.y < this.height && hit.y + hit.h > clip.y) this.hits.push(hit);
    }
    layer.offset = offset;
  }

  listFrame(now, clock) {
    const layer = this.currentListLayer();
    const first = !this.listHeaderHits;
    if (first) {
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.hits = [];
      this.header(clock);
      this.listHeaderHits = this.hits.slice();
      this.lastCatFrame = now;
    } else if (this.screen === 'home' && now - this.lastCatFrame >= 100) {
      // Only the mascot animates in the fixed header.
      const y = Math.max(0, this.top - 5), w = this.menuRect.h + 17, h = this.headerHeight - y - 1;
      this.ctx.drawImage(this.paperCanvas, 0, y * this.dpr, w * this.dpr, h * this.dpr, 0, y, w, h);
      this.paintHomeCat(clock);
      this.lastCatFrame = now;
    }
    const offset = Math.min(this.scrollLimit, Math.round(this.listOffset(clock) * layer.scale) / layer.scale);
    if (!first && layer.offset === offset) return;
    this.hits.length = 0;
    this.hits.push(...this.listHeaderHits);
    this.drawList(layer, offset);
  }

  homePage(top, cardsTop, rowHeight) {
    const ctx = this.ctx, width = this.width, margin = 16;
    let y = top;
    text(ctx, '场景图鉴', margin, y + 13, 25, C.ink, 'bold');
    const total = this.levels.filter(level => this.journal.cleared(level)).length;
    text(ctx, '已通关 ' + total + ' / ' + this.levels.length, width - margin, y + 13, 12, C.muted, 'normal', Infinity, 'right');
    y += 42;
    const lastId = this.journal.read('last');
    const last = this.levels.find(level => level.id === lastId);
    const chapter = this.chapters.find(c => c.id === last?.chapter) ||
      this.chapters.find(c => c.levels.some(level => !this.journal.cleared(level))) || this.chapters[0];
    const current = this.journal.current(chapter);
    const feature = { x: margin, y, w: width - margin * 2, h: 211 };
    box(ctx, feature, C.card, C.line, 11);
    ctx.save(); rounded(ctx, feature.x, feature.y, feature.w, feature.h, 11); ctx.clip();
    cover(ctx, this.covers.get(chapter.cover) || this.defaultCover, { ...feature, h: 142 });
    ctx.restore();
    text(ctx, chapter.name + ' · 第 ' + pad(current.number) + ' 关', margin + 13, y + 160, 11, C.muted, 'normal', feature.w - 125);
    text(ctx, current.name, margin + 13, y + 184, 21, C.ink, 'bold', feature.w - 128);
    this.button({ x: width - margin - 112, y: y + 154, w: 99, h: 40 }, last || total ? '继续找不同' : '开始找不同', () => this.openLevel(current), true);
    const gap = 11, cardWidth = (width - margin * 2 - gap) / 2;
    this.chapters.forEach((item, index) => {
      const x = margin + (index % 2) * (cardWidth + gap);
      const cy = cardsTop + Math.floor(index / 2) * rowHeight;
      const card = { x, y: cy, w: cardWidth, h: 158 };
      box(ctx, card, C.card, C.line, 9);
      ctx.save(); rounded(ctx, x + 5, cy + 5, cardWidth - 10, 87, 5); ctx.clip();
      cover(ctx, this.covers.get(item.cover) || this.defaultCover, { x: x + 5, y: cy + 5, w: cardWidth - 10, h: 87 }); ctx.restore();
      text(ctx, item.name, x + 11, cy + 109, 17, C.ink, 'bold', cardWidth - 22);
      const completed = item.levels.filter(level => this.journal.cleared(level)).length;
      text(ctx, completed + ' / ' + item.levels.length + ' 关', x + 11, cy + 133, 11, C.muted);
      text(ctx, 'VOL. ' + item.id, x + cardWidth - 10, cy + 133, 10, C.muted, 'normal', Infinity, 'right');
      box(ctx, { x: x + 11, y: cy + 146, w: cardWidth - 22, h: 3 }, '#f0deca', null, 2);
      if (completed) box(ctx, { x: x + 11, y: cy + 146, w: (cardWidth - 22) * completed / item.levels.length, h: 3 }, '#c6632c', null, 2);
      this.register({ ...card, label: item.name }, () => this.scene(item));
    });
  }

  scenePage(top, cardsTop, rowHeight) {
    const ctx = this.ctx, width = this.width, margin = 16, chapter = this.chapter;
    let y = top;
    const current = this.journal.current(chapter);
    const hero = { x: margin, y, w: width - margin * 2, h: 226 };
    box(ctx, hero);
    ctx.save(); rounded(ctx, hero.x, hero.y, hero.w, hero.h, 10); ctx.clip();
    cover(ctx, this.covers.get(chapter.cover) || this.defaultCover, { ...hero, h: 150 }); ctx.restore();
    text(ctx, '场景 ' + chapter.id, margin + 13, y + 169, 11, C.muted);
    text(ctx, chapter.name, margin + 13, y + 196, 24, C.ink, 'bold', hero.w - 132);
    this.button({ x: width - margin - 123, y: y + 170, w: 110, h: 40 }, (this.journal.cleared(current) ? '重访' : '进入') + '第 ' + current.number + ' 关', () => this.openLevel(current), true);
    y = cardsTop;
    chapter.levels.forEach(level => {
      const rect = { x: margin, y, w: width - margin * 2, h: 58 };
      const locked = !this.journal.unlocked(level), won = this.journal.cleared(level);
      box(ctx, rect, locked ? '#f3ede3' : C.card, locked ? '#dfd4c6' : C.line, 8);
      box(ctx, { x: margin + 10, y: y + 12, w: 35, h: 34 }, '#fce7d0', null, 5);
      text(ctx, pad(level.number), margin + 27.5, y + 29, 17, locked ? C.muted : '#944319', 'bold', Infinity, 'center');
      text(ctx, level.name, margin + 56, y + 20, 16, locked ? C.muted : C.ink, 'bold', rect.w - 96);
      const run = !locked && this.journal.restore(level);
      const status = locked ? '通关第 ' + (level.number - 1) + ' 关后解锁' : '可游玩';
      let detail = status + ' · ' + level.count + ' 处不同 · ' + timeText(level.seconds);
      if (run?.started && run.status === 'playing') {
        detail = '继续游戏 · 已找到 ' + run.found.length + '/' + level.count + ' · 剩余 ' + timeText(Math.ceil(run.remaining / 1000));
      } else if (won) detail = '已通关';
      text(ctx, detail, margin + 56, y + 42, 11, C.muted, 'normal', rect.w - 83);
      icon(ctx, locked ? 'lock' : won ? 'check' : 'next', width - margin - 20, y + 29, 17, C.muted);
      this.register({ ...rect, label: level.name }, () => this.openLevel(level), !locked);
      y += rowHeight;
    });
  }

  drawMarks(pane, paneIndex, now) {
    const ctx = this.ctx, board = this.board;
    const indices = this.run.found.concat(this.run.hinted != null && !this.run.found.includes(this.run.hinted) ? [this.run.hinted] : []);
    for (const index of indices) {
      const node = this.level.spots[index], hinted = index === this.run.hinted;
      const x = pane.x + board.x + node.x * board.worldW, y = pane.y + board.y + node.y * board.worldH;
      const rx = Math.max(11, node.rx * board.worldW), ry = Math.max(11, node.ry * board.worldH);
      ctx.save();
      if (hinted) {
        for (let wave = 0; wave < 2; wave++) {
          const phase = ((now % 1600) / 1600 + wave / 2) % 1;
          ctx.globalAlpha = (1 - phase) * .7;
          ctx.beginPath();
          ctx.ellipse(x, y, rx * (1 + phase * .4) + 5, ry * (1 + phase * .4) + 5, 0, 0, Math.PI * 2);
          ctx.lineWidth = 3; ctx.strokeStyle = '#ff9d39'; ctx.stroke();
        }
        ctx.globalAlpha = .85 + Math.sin(now / 190) * .15;
        ctx.setLineDash([8, 5]);
      }
      ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
      const age = now - (this.foundAt.get(index) ?? -Infinity);
      const emphasis = Math.max(0, Math.min(1, (FOUND_MARK_SETTLE_MS - age) / FOUND_MARK_SHRINK_MS));
      const orangeWidth = hinted ? 5 : 2 + emphasis;
      ctx.lineWidth = orangeWidth + (hinted ? 3 : 2);
      ctx.strokeStyle = hinted ? '#fff4df' : '#fff'; ctx.stroke();
      ctx.lineWidth = orangeWidth;
      ctx.strokeStyle = hinted ? '#ff861d' : '#f47a1f'; ctx.stroke();
      ctx.restore();
    }
    if (this.miss && this.miss.pane === paneIndex && now < this.miss.until) {
      const x = pane.x + board.x + this.miss.point.x * board.worldW, y = pane.y + board.y + this.miss.point.y * board.worldH;
      ctx.beginPath(); ctx.arc(x, y, 14, 0, 7); ctx.fillStyle = '#ac493e'; ctx.fill();
      text(ctx, '×', x, y, 23, '#fff8ed', 'bold', Infinity, 'center');
    }
  }

  gamePage(now) {
    const ctx = this.ctx;
    box(ctx, this.boardRect, C.card, '#b39781', 10);
    if (this.ready) {
      this.panes.forEach((pane, index) => {
        ctx.save(); rounded(ctx, pane.x, pane.y, pane.w, pane.h, 5); ctx.clip();
        ctx.drawImage(this.pictures[index], pane.x + this.board.x, pane.y + this.board.y, this.board.worldW, this.board.worldH);
        this.drawMarks(pane, index, now);
        if (index === 0 && this.canPlay()) this.panGuide?.draw(ctx, pane);
        ctx.restore();
      });
    } else {
      const cx = this.width / 2, cy = this.boardRect.y + this.boardRect.h / 2;
      cat(ctx, cx - 32, cy - 73, 64, now, true);
      text(ctx, this.loadError || '正在展开画卷…', cx, cy + 6, 15, C.muted, 'normal', this.width - 40, 'center');
      if (this.loadError) this.button({ x: cx - 65, y: cy + 35, w: 130, h: 43 }, '重新加载', () => this.openLevel(this.level), true);
    }
    const footer = this.footerRect;
    box(ctx, footer, C.card, C.line, 8);
    text(ctx, '已发现', 16, footer.y + 23, 12, C.ink, 'bold');
    text(ctx, pad(this.run.found.length), 61, footer.y + 23, 20, '#a64619', 'bold');
    text(ctx, '/ ' + this.level.count, 89, footer.y + 23, 12, C.ink);
    const slotSize = this.width < 355 ? 4 : 5, gap = slotSize + 3;
    ctx.font = uiFont(12, 'bold');
    const hintPadding = 8, catSize = 26, labelGap = 3;
    const hintWidth = 2 * hintPadding + catSize + labelGap + ctx.measureText('橘猫提示').width;
    const hint = { x: this.width - 12 - hintWidth, y: footer.y + 6, w: hintWidth, h: 34 };
    const slotsX = this.width < 355 ? 116 : 122;
    const cols = Math.max(1, Math.min(10, Math.floor((hint.x - slotsX - 6) / gap) + 1));
    const rows = Math.ceil(this.level.count / cols);
    for (let i = 0; i < this.level.count; i++) {
      ctx.beginPath(); ctx.arc(slotsX + (i % cols) * gap, footer.y + 23 + (Math.floor(i / cols) - (rows - 1) / 2) * Math.min(10, 32 / rows), slotSize / 2, 0, 7);
      ctx.fillStyle = i < this.run.found.length ? '#c35b20' : '#fff9ef'; ctx.fill();
      ctx.strokeStyle = i < this.run.found.length ? '#c35b20' : '#c9ad92'; ctx.lineWidth = 1; ctx.stroke();
    }
    ctx.save();
    box(ctx, hint, '#fff0dc', C.line, 5);
    cat(ctx, hint.x + hintPadding, hint.y + 4, catSize);
    text(ctx, '橘猫提示', hint.x + hintPadding + catSize + labelGap, hint.y + 17, 12, '#994315', 'bold');
    ctx.restore();
    this.register({ ...hint, label: '橘猫提示' }, () => this.hint(), this.canPlay());
  }

  modalPage(now, modal = this.modal) {
    const ctx = this.ctx, width = Math.min(408, this.width - 34);
    this.hits = [];
    ctx.fillStyle = '#332015aa'; ctx.fillRect(0, 0, this.width, this.height);
    const padding = 20, contentWidth = width - padding * 2;
    const centeredCat = modal.cat === 'center';
    const victory = modal.cat === 'victory';
    const hint = modal.kind === 'hint-confirm';
    const centeredBody = victory || hint;
    const bodySize = hint && contentWidth < 280 ? 12 : 14;
    const headerH = victory ? 115 : centeredCat ? (modal.caption ? 126 : 107) : 67;
    const rowH = 46, gap = 8, lineH = 21;
    const paragraphs = modal.paragraphs.map(value => paragraphLines(ctx, value, contentWidth, bodySize));
    const rows = (modal.rows || []).map(row => ({
      row, lines: row.expanded ? row.detail.flatMap(value => paragraphLines(ctx, value, contentWidth - 24, 13)) : []
    }));
    const paragraphH = paragraphs.reduce((h, lines) => h + lines.length * lineH + gap, 0);
    const rowsH = rows.reduce((h, item) => h + rowH + gap + item.lines.length * lineH, 0);
    const height = headerH + paragraphH + rowsH + (modal.buttons.length ? 46 : 0) + (modal.links ? 45 : 0) + 16;
    const rect = { x: (this.width - width) / 2, y: Math.max(this.headerHeight + 3, (this.height - height) / 2), w: width, h: height };
    const left = rect.x + padding, right = left + contentWidth, center = this.width / 2;
    box(ctx, rect, '#fffbf5', '#b99676', 15);
    if (victory) {
      cheeringCat(ctx, center, rect.y + 48, this.cheeredAt == null ? 1500 : now - this.cheeredAt);
      text(ctx, modal.title, center, rect.y + 92, 22, C.deep, 'bold', contentWidth, 'center');
    } else if (centeredCat) {
      this.modalCatRect = { x: center - 31, y: rect.y + 10, size: 62 };
      cat(ctx, this.modalCatRect.x, this.modalCatRect.y, 62, now, true);
      text(ctx, modal.title, center, rect.y + 84, hint ? 13 : 19, C.ink, 'bold', contentWidth, 'center');
      if (modal.caption) text(ctx, modal.caption, center, rect.y + 106, 12, C.muted, 'normal', contentWidth, 'center');
    } else {
      if (modal.cat) cat(ctx, left - 4, rect.y + 12, 42, now, true);
      const offset = modal.cat ? 44 : 0;
      text(ctx, modal.title, left + offset, rect.y + 35, 22, modal.cat ? C.deep : C.ink, 'bold', contentWidth - offset);
      if (modal.caption) text(ctx, modal.caption, right, rect.y + 36, 13, C.muted, 'normal', 95, 'right');
    }
    let y = rect.y + headerH;
    for (const lines of paragraphs) {
      for (const line of lines) {
        drawParagraphLine(ctx, line, centeredBody ? center : left, y + 8, bodySize, contentWidth, centeredBody ? 'center' : 'left');
        y += lineH;
      }
      y += gap;
    }
    for (const {row, lines} of rows) {
      const rowRect = { x: left, y, w: contentWidth, h: rowH + lines.length * lineH };
      box(ctx, rowRect, '#fff6e9', C.line, 8);
      const middle = y + rowH / 2;
      icon(ctx, row.icon, left + 21, middle, 18, C.buttonBorder);
      text(ctx, row.label, left + 40, middle, 14, C.ink, 'bold');
      if (typeof row.toggle === 'boolean') {
        const toggle = { x: right - 49, y: middle - 11, w: 36, h: 22 };
        box(ctx, toggle, row.toggle ? '#e99748' : '#d8cbbc', null, 11);
        ctx.beginPath(); ctx.arc(toggle.x + (row.toggle ? 25 : 11), middle, 8, 0, Math.PI * 2);
        ctx.fillStyle = '#fffdf8'; ctx.fill();
      } else {
        if (row.note) text(ctx, row.note, right - 29, middle, 11, C.muted, 'normal', contentWidth - 143, 'right');
        const arrow = row.detail ? (row.expanded ? 'up' : 'down') : 'next';
        icon(ctx, arrow, right - 17, middle, 15, C.muted);
      }
      this.register({ ...rowRect, label: row.label }, row.action);
      y += rowH;
      for (const line of lines) {
        drawParagraphLine(ctx, line, left + 12, y + 6, 13, contentWidth - 24);
        y += lineH;
      }
      y += gap;
    }
    modal.buttons.forEach((button, index, buttons) => {
      const w = (contentWidth - 10 * (buttons.length - 1)) / buttons.length;
      this.button({ x: left + index * (w + 10), y: y + 2, w, h: 44 }, button.label, button.action, button.primary);
    });
    if (modal.links) {
      const w = contentWidth / modal.links.length;
      modal.links.forEach((link, index) => {
        const hit = { x: left + index * w, y: y + 51, w, h: 42 };
        if (link.outlined) {
          this.button(hit, link.label, link.action);
          return;
        }
        text(ctx, link.label, hit.x + w / 2, hit.y + 21, 13, C.muted, 'normal', w, 'center');
        this.register({ ...hit, label: link.label }, link.action);
      });
    }
  }

  drawCurrentPage(clock) {
    this.hits = [];
    this.background();
    this.header(clock, false);
    if (this.screen === 'game') this.gamePage(clock);
    else this.drawList(this.currentListLayer(), this.scroll);
  }

  visitGiftPage(clock) {
    const gift = this.modal;
    const elapsed = gift.reducedMotion ? GIFT_ENTRANCE_MS : Math.max(0, Math.min(clock - gift.openedAt, GIFT_ENTRANCE_MS));
    const pressed = !!(this.uiTouch && !this.uiTouch.moved && this.hits.some(hit => contains(hit, this.uiTouch.start)));
    const frame = elapsed === GIFT_ENTRANCE_MS ? 'still' : Math.floor(elapsed / 16);
    const signature = 'gift|' + frame + '|' + pressed + '|' + (gift.caption || '');
    if (signature === this.lastSignature) return;
    this.lastSignature = signature;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawCurrentPage(clock);
    if (gift.previous && !gift.preview) this.modalPage(clock, gift.previous);
    const area = {width:this.width, height:this.height, top:this.headerHeight, bottom:this.safeBottom};
    const hit = drawVisitGift(this.ctx, area, gift, elapsed, pressed);
    this.hits = [];
    this.register({ ...hit, label: gift.buttons[0].label }, gift.buttons[0].action);
  }

  toastPage(now) {
    const toast = this.toast;
    if (!toast || now >= toast.until || this.modal) return;
    const ctx = this.ctx;
    const size = 13;
    ctx.font = uiFont(size, 'bold');
    const width = Math.min(this.width - 28, ctx.measureText(toast.message).width + (toast.fromCat ? 52 : 28));
    const atDivider = toast.fromCat && this.screen === 'game';
    const dividerY = (this.panes[0].y + this.panes[0].h + this.panes[1].y) / 2;
    const rect = { x: (this.width - width) / 2, y: atDivider ? dividerY - 21 : this.height - this.safeBottom - (this.screen === 'game' ? 108 : 54), w: width, h: 42 };
    box(ctx, rect, toast.fromCat ? '#fff5e4' : '#583624f7', toast.fromCat ? '#da9e69' : '#9a7552', 8);
    if (toast.fromCat) cat(ctx, rect.x + 6, rect.y + 6, 32);
    text(ctx, toast.message, rect.x + (toast.fromCat ? 42 : 14), rect.y + 21, size, toast.fromCat ? '#b64c13' : '#fff8ed', 'bold', rect.w - (toast.fromCat ? 50 : 28));
  }

  loop(now = Date.now()) {
    requestAnimationFrame(this.loop);
    if (!this.active) return;
    if (this.pendingGift != null) this.offerVisitGift();
    if (this.modal?.kind === 'visit-gift' && !this.modal.preview && this.modal.slot !== visitGiftSlot(this.visitClock())) this.modal.dismiss();
    const elapsed = Math.max(0, now - (this.frameTime ?? now));
    this.frameInterval = Math.min(33, Math.max(8, elapsed || 16.7));
    this.frameTime = now;
    const clock = Date.now();
    if (this.modal?.kind === 'visit-gift') { this.visitGiftPage(clock); return; }
    if (this.screen === 'catalog') { this.catalogPage(); return; }
    if (this.screen !== 'game' && !this.modal) {
      this.advanceScroll(now);
      this.listFrame(now, clock);
      return;
    }
    for (const [index, time] of this.foundAt) if (clock - time >= FOUND_MARK_SETTLE_MS) this.foundAt.delete(index);
    if (this.canPlay()) {
      this.panGuide?.advance(this.board, elapsed);
      if (this.panGuide?.finished) this.panGuide = null;
      const before = Math.ceil(this.run.remaining / 1000);
      this.debit(clock);
      const seconds = Math.ceil(this.run.remaining / 1000);
      if (seconds !== before && seconds <= 10 && seconds > 0) this.sound.play('tick');
      if (this.run.remaining <= 0) this.finish('lost');
    }
    if (this.run && clock - this.lastSave >= 1000) this.save();
    const celebrating = this.modal?.cat === 'victory' && this.cheeredAt != null && clock - this.cheeredAt < 1500;
    const signature = [
      this.screen, this.width, this.height, this.scroll, this.covers.size, this.level?.id,
      this.ready, this.loadError, this.foundAt.size, this.panGuide?.animating, celebrating, this.sound.enabled, this.sound.musicEnabled, this.modal?.title, this.modal?.caption,
      this.run?.hp, this.progress?.fish, this.run?.hinted, this.run?.found.join(','),
      Math.ceil((this.run?.remaining || 0) / 1000),
      this.board.view.z, this.board.view.cx, this.board.view.cy,
      this.toast && clock < this.toast.until ? this.toast.until : 0,
      this.miss && clock < this.miss.until ? this.miss.until : 0
    ].join('|');
    const hintAnimated = this.screen === 'game' && this.ready && !this.modal && this.run.hinted != null;
    const lively = hintAnimated || this.foundAt.size || celebrating || (this.canPlay() && this.panGuide?.animating);
    const animated = lively || (!this.modal && !this.ready) || (this.modal?.cat && this.modal.cat !== 'victory');
    if (signature === this.lastSignature) {
      if (!animated || now - this.lastFrame < (lively ? 33 : 100)) return;
      if (this.modal?.cat === 'center' && this.modalCatRect) {
        const {x, y, size} = this.modalCatRect;
        this.ctx.fillStyle = '#fffbf5';
        this.ctx.fillRect(x - 2, y - 2, size + 4, size + 3);
        cat(this.ctx, x, y, size, clock, true);
        this.lastFrame = now;
        return;
      }
    }
    this.lastSignature = signature;
    this.lastFrame = now;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawCurrentPage(clock);
    if (this.modal) this.modalPage(clock);
    this.toastPage(clock);
  }
}

module.exports = { Game };
},
"./font": function (require, module) {
let family;

function uiFont(size, weight = 'normal', fallback = 'sans-serif') {
  if (family === undefined) {
    try { family = wx.loadFont?.('assets/fonts/tabby-soft-round.ttf') || ''; }
    catch (_) { family = ''; }
  }
  return weight + ' ' + size + 'px ' + (family || fallback);
}

module.exports = { uiFont };
},
"./catalog": function (require, module) {
// The remote catalog contains data only. Validate a whole edition before activating it.
const positiveInt = n => Number.isSafeInteger(n) && n > 0;
const unit = n => Number.isFinite(n) && n >= 0 && n <= 1;
const id = s => typeof s === 'string' && /^[a-zA-Z0-9_-]+$/.test(s);
const named = s => typeof s === 'string' && s.trim().length > 0;
const imagePath = p => typeof p === 'string' && /^(?:[\w-]+\/)+[\w-][\w.-]*\.(?:jpg|jpeg|png|webp)$/i.test(p);
function check(ok, field) {
  if (!ok) throw new Error('图鉴配置无效 · ' + field);
}

function validateCatalog(data) {
  check(data?.schemaVersion === 1 && positiveInt(data.version), '版本');
  check(Array.isArray(data.chapters) && data.chapters.length, '场景列表');
  const chapters = new Set(), levels = new Set();
  for (const chapter of data.chapters) {
    check(id(chapter?.id) && !chapters.has(chapter.id) && named(chapter.name), '场景');
    chapters.add(chapter.id);
    check(imagePath(chapter.cover) && chapter.cover.startsWith('assets/covers/'), '封面 ' + chapter.id);
    check(Array.isArray(chapter.levels) && chapter.levels.length, '关卡列表 ' + chapter.id);
    chapter.levels.forEach((level, i) => {
      check(id(level?.id) && level.id.length <= 128 && !levels.has(level.id) && named(level.name) && level.chapter === chapter.id && level.number === i + 1, '关卡 ' + chapter.id);
      levels.add(level.id);
      check(positiveInt(level.seconds) && positiveInt(level.width) && positiveInt(level.height), level.id);
      check(['span','minWidth','scanAspect'].every(k => level[k] == null || (Number.isFinite(level[k]) && level[k] > 0)) &&
        (level.startX == null || unit(level.startX)), '画卷布局 ' + level.id);
      check([level.a, level.b].every(p => imagePath(p) && p.startsWith('stages/')) && level.a !== level.b, '画卷 ' + level.id);
      check(level.delta == null || level.delta === false, 'A、B 图都须是完整画面 ' + level.id);
      check(Array.isArray(level.spots) && level.spots.length === level.count && positiveInt(level.count) && level.count <= 20, '差异数量 ' + level.id);
      const spots = new Set();
      for (const spot of level.spots) {
        check(id(spot?.id) && !spots.has(spot.id) && named(spot.label) && unit(spot.x) && unit(spot.y) &&
          unit(spot.rx) && spot.rx > 0 && unit(spot.ry) && spot.ry > 0, '差异 ' + level.id);
        check(spot.touch == null || (Array.isArray(spot.touch) && spot.touch.every(n => Number.isInteger(n) && n >= 0 && n <= 255)), '点击区域 ' + level.id);
        spots.add(spot.id);
      }
    });
  }
  return data;
}

function catalogDirectory(assets) {
  return assets.fs && wx.env?.USER_DATA_PATH ? wx.env.USER_DATA_PATH + '/tabby-catalog-v1' : null;
}

function readCachedCatalog(assets) {
  const dir = catalogDirectory(assets);
  if (!dir) return null;
  let versions;
  try {
    versions = assets.fs.readdirSync(dir).filter(n => /^v[1-9]\d*\.json$/.test(n))
      .map(n => Number(n.slice(1,-5))).sort((a,b) => b-a);
  } catch (_) { return null; }
  for (const version of versions) {
    try {
      const data = validateCatalog(JSON.parse(assets.fs.readFileSync(dir + '/v' + version + '.json', 'utf8')));
      if (data.version === version) return data;
    } catch (_) { /* Try the preceding successful edition. */ }
  }
  return null;
}

function cacheCatalog(assets, raw, version, previous) {
  const { fs } = assets, dir = catalogDirectory(assets);
  if (!dir) return;
  try {
    try { fs.accessSync(dir); } catch (_) { fs.mkdirSync(dir, true); }
    fs.writeFileSync(dir + '/pending', raw, 'utf8');
    const current = 'v' + version + '.json';
    fs.renameSync(dir + '/pending', dir + '/' + current);
    for (const name of fs.readdirSync(dir)) {
      if (/^v[1-9]\d*\.json$/.test(name) && name !== current && name !== 'v' + previous + '.json') fs.unlinkSync(dir + '/' + name);
    }
  } catch (error) { console.warn('[TABBY] Catalog cache write failed', error); }
}

async function fetchNewCatalog(assets, currentVersion) {
  let timer;
  try {
    const {raw, directory} = await Promise.race([
      assets.readCatalog(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('图鉴下载超时')), currentVersion ? 60000 : 15000);
      })
    ]);
    const data = JSON.parse(raw);
    if (positiveInt(data?.version) && data.version <= currentVersion) return null;
    validateCatalog(data);
    assets.cacheCatalog(data, currentVersion, directory);
    return data;
  } finally { clearTimeout(timer); }
}

module.exports = { readCachedCatalog, cacheCatalog, fetchNewCatalog, validateCatalog, imagePath };
},
"./journal": function (require, module) {
const PREFIX = 'tabby-wechat-v1:';
const MAX_HP = 5;
function newRun(level) {
  return {found:[], hp:MAX_HP, healthVersion:3, remaining:level.seconds*1000, hinted:null, started:false,
    status:'playing', view:{z:1,cx:level.startX??0,cy:.5}};
}
function savedRun(level, run) {
  return {...run, found:run.found.slice(), view:{...run.view},
    foundIds:run.found.map(i=>level.spots[i].id), hintedId:level.spots[run.hinted]?.id??null};
}
class Journal {
  constructor(chapters, storage) {
    this.chapters=chapters;
    this.storage=storage;
    this.cache=new Map();
    this.persistent=true;
    this.migrate();
  }
  read(key,fallback=null) {
    if(this.cache.has(key))return this.cache.get(key);
    try {
      const raw=this.storage?.getItem(PREFIX+key);
      if(raw!=null)return JSON.parse(raw);
    } catch {this.persistent=false}
    return fallback;
  }
  write(key,value) {
    this.cache.set(key,value);
    try {if(!this.storage)throw Error();this.storage.setItem(PREFIX+key,JSON.stringify(value))}
    catch {this.persistent=false}
  }
  migrate() {
    if(this.read('migrated'))return;
    let old;
    try {old=JSON.parse(this.storage?.getItem('xunyi-field-notes-v1')||'null')}catch{}
    if(old?.version===1) {
      for(const chapter of this.chapters){
        const level=chapter.levels[0],prev=old.levels?.[chapter.id];
        const complete=Array.isArray(old.cleared)&&old.cleared.includes(chapter.id);
        if(!prev&&!complete)continue;
        const convert=index=>level.spots.findIndex(n=>Number.isInteger(n.legacyIndex)&&n.legacyIndex===index);
        const found=Array.isArray(prev?.found)?prev.found.map(convert).filter(i=>i>=0):[];
        const hint=convert(prev?.hinted);
        const run={...newRun(level),...prev,healthVersion:1,found,hinted:hint>=0?hint:null};
        if(complete||prev?.status==='won'){
          run.found=level.spots.map((_,i)=>i);run.status='won';this.write('cleared:'+level.id,true);
        }
        if(run.found.length===level.count)this.write('cleared:'+level.id,true);
        this.save(level,run);this.write('last:'+chapter.id,level.id);
        if(chapter.id===old.current)this.write('last',level.id);
      }
      this.write('sound',old.sound!==false);
    }
    this.write('migrated',true);
  }
  recordLevelVisit(id) {
    const saved = this.read('guideVisits');
    let visits = saved;
    if (!Array.isArray(saved)) {
      visits = [];
      // Only actual local rounds count on upgrade. Downloaded completion flags and preloads do not.
      let keys;
      try { keys = this.storage.keys(); } catch (_) {}
      const prefix = PREFIX + 'run:';
      const ids = keys ? keys.filter(key => key.startsWith(prefix)).map(key => key.slice(prefix.length))
                       : this.chapters.flatMap(chapter => chapter.levels.map(level => level.id));
      for (const localId of ids) {
        const run = this.read('run:' + localId);
        if (run?.started || run?.status === 'lost') visits.push(localId);
        if (visits.length === 4) break;
      }
    }
    if (visits.length < 4 && !visits.includes(id)) visits = visits.concat(id);
    if (visits !== saved) this.write('guideVisits', visits);
    return visits.length <= 3;
  }
  cleared(level) {
    const key = 'cleared:' + level.id;
    if (this.cloud) return this.cloud.completed.has(level.id);
    if (!this.cache.has(key)) this.cache.set(key, this.read(key, false));
    return this.cache.get(key) === true;
  }
  unlocked(level){
    if(this.cleared(level))return true;
    const chapter=this.chapters.find(c=>c.id===level.chapter);
    return !!chapter&&chapter.levels.slice(0,level.number-1).every(l=>this.cleared(l));
  }
  current(chapter) {
    const last=this.read('last:'+chapter.id);
    const prior=chapter.levels.find(l=>l.id===last);
    if(prior&&this.unlocked(prior)&&!this.cleared(prior))return prior;
    return chapter.levels.find(l=>this.unlocked(l)&&!this.cleared(l))||chapter.levels[0];
  }
  restore(l) {
    const r=newRun(l);
    // A local replay takes precedence over an earlier account completion.
    const local = this.read('run:'+l.id);
    if (local?.status === 'won' && !this.cleared(l)) return r;
    const v = local ?? (this.cleared(l) ? {status:'won'} : {});
    if(v.status==='lost')return r;
    // Before the cloud catalog, saves used indices into the original spot order.
    const originalId=i=>Number.isInteger(i)&&i>=0?'s'+String(i+1).padStart(2,'0'):null;
    const position=new Map(l.spots.map((spot,i)=>[spot.id,i]));
    const ids=Array.isArray(v.foundIds)?v.foundIds:(Array.isArray(v.found)?v.found.map(originalId):[]);
    r.found=v.status==='won'?l.spots.map((_,i)=>i):[...new Set(ids.filter(s=>position.has(s)).map(s=>position.get(s)))];
    if(Number.isInteger(v.hp)){
      // Nine-fish saves paid for both misses and hints. Carry over only missed taps.
      const hints = Math.max(0, Math.min(3, Number.isInteger(v.hints) ? v.hints : 0));
      const misses = 9 - v.hp - hints * (hints + 1) / 2;
      const hp = v.healthVersion === 2 && v.hp > 0 ? Math.max(1, MAX_HP - misses) : v.hp;
      r.hp = Math.max(0, Math.min(MAX_HP, hp));
    }
    r.started=!!v.started;
    if(Number.isFinite(v.remaining)&&(r.started||r.found.length||r.hp<MAX_HP||v.status==='won')){
      r.remaining=Math.min(r.remaining,Math.max(0,v.remaining));
    }
    const hint=position.get(v.hintedId??originalId(v.hinted));
    if(hint!=null&&!r.found.includes(hint))r.hinted=hint;
    if(v.view&&['z','cx','cy'].every(k=>Number.isFinite(v.view[k]))){
      r.view={z:Math.max(1,Math.min(2,v.view.z)),cx:v.view.cx,cy:v.view.cy};
    }
    if(r.found.length===l.count)r.status='won';
    else if(r.hp===0||r.remaining===0)return newRun(l);
    return r;
  }
  remember(l){this.write('last',l.id);this.write('last:'+l.chapter,l.id)}
  save(l,r){
    // Finish an interrupted account operation before overwriting its local round.
    if (this.cloud && !this.cloud.loaded) {
      try { this.cloud.load(); } catch (_) { this.persistent=false; return; }
    }
    if(!this.cloud && r.status==='won' && !this.cleared(l))this.write('cleared:'+l.id,true);
    this.write('run:'+l.id,r.status==='lost' ? {status:'lost'} : savedRun(l,r));
  }
}

module.exports={Journal,newRun,savedRun,PREFIX,MAX_HP};
},
"./progress": function (require, module) {
const { PREFIX, savedRun } = require('./journal');
const STORE = 'tabby-account-v3';
const LEGACY_PENDING = 'tabby-cloud-v2:pending:';
const LEGACY_BATCH = 64;
const legacyEpoch = value => typeof value === 'string' && /^[a-z0-9-]{0,80}$/.test(value);

// Each Beijing calendar day has two ordered claim slots, independent of the device time zone.
function visitGiftSlot(now) {
  const hour = Math.floor(now / 3600000) + 8;
  const localHour = hour % 24;
  const morning = localHour >= 6 && localHour < 12;
  if (!morning && localHour < 18) return null;
  return Math.floor(hour / 24) * 2 + (morning ? 0 : 1);
}

const claimedSlot = value => value?.gift?.slot ?? value?.slot ?? -1;
function headOf(record) {
  return record && {at:record.at, id:record.id, ...(record.gift && {slot:record.gift.slot})};
}

function compare(a, b) {
  if (!a || !b) return Number(!!a) - Number(!!b);
  return a.at - b.at || (a.id > b.id ? 1 : a.id < b.id ? -1 : claimedSlot(a) - claimedSlot(b));
}

function discardRounds(journal) {
  const names = journal.storage.keys?.() ?? [
    PREFIX + 'last', ...Array.from(journal.cache.keys(), key => PREFIX + key),
    ...journal.chapters.flatMap(ch => [PREFIX + 'last:' + ch.id,
      ...ch.levels.flatMap(l => [PREFIX + 'run:' + l.id, PREFIX + 'cleared:' + l.id, LEGACY_PENDING + l.id])])
  ];
  for (const key of names) {
    if (key.startsWith(LEGACY_PENDING) || key === PREFIX + 'last' ||
        (key.startsWith(PREFIX) && /^(run|last|cleared):/.test(key.slice(PREFIX.length)))) journal.storage.removeItem(key);
  }
  for (const key of ['xunyi-field-notes-v1', PREFIX + 'guideVisits', 'tabby-cloud-v2:checkpoint', 'tabby-cloud-v2:hint']) {
    journal.storage.removeItem(key);
  }
  journal.cache.clear();
}

function importLegacy(journal) {
  const keys = journal.storage.keys?.() ?? journal.chapters.flatMap(ch =>
    ch.levels.flatMap(l => [PREFIX + 'cleared:' + l.id, LEGACY_PENDING + l.id]));
  const completed = new Set();
  const pending = new Set();
  for (const key of keys) {
    if (key.startsWith(PREFIX + 'cleared:') && journal.storage.getItem(key) === 'true') {
      completed.add(key.slice((PREFIX + 'cleared:').length));
    } else if (key.startsWith(LEGACY_PENDING) && journal.storage.getItem(key) === '1') {
      const id = key.slice(LEGACY_PENDING.length);
      if (/^[\w-]{1,128}$/.test(id)) pending.add(id);
    }
  }
  let checkpoint;
  try { checkpoint = JSON.parse(journal.storage.getItem('tabby-cloud-v2:checkpoint')); } catch (_) {}
  const confirmedFish = Number.isSafeInteger(checkpoint?.fish) ? checkpoint.fish : completed.size;
  const count = completed.size;
  for (const id of pending) completed.add(id);
  if (!completed.size) return {record:null};
  // Old local saves had no creation time. A dated remote snapshot takes precedence.
  const record = {at:1, id:'legacy-' + Math.random().toString(36).slice(2), type:'complete', clearedAt:0, completed:[...completed],
    fish:Math.max(0, Math.min(completed.size, confirmedFish + completed.size - count))};
  if (!pending.size) return {record};
  return {record, legacy:{epoch:legacyEpoch(checkpoint?.epoch) ? checkpoint.epoch : null,
    ids:[...pending], sent:0, at:Date.now()}};
}

class CloudProgress {
  constructor(journal, request, onRestore) {
    this.journal = journal;
    this.storage = journal.storage;
    this.request = request;
    this.onRestore = onRestore;
    this.record = null;
    this.completed = new Set();
    this.needsRead = true;
    this.retryDelay = 0;
    journal.cloud = this;
    try { this.load(); } catch (_) { /* Retry before reading or changing the account. */ }
  }

  load() {
    if (this.loaded) return;
    const raw = this.storage.getItem(STORE);
    const entry = raw ? JSON.parse(raw) : importLegacy(this.journal);
    if (!raw && entry.record) this.storage.setItem(STORE, JSON.stringify(entry));
    this.record = entry.record;
    this.legacy = entry.legacy;
    this.pendingGifts = entry.pendingGifts;
    this.completed = new Set(this.record?.completed);
    if (entry.effect) this.finishLocalWrite(entry);
    this.loaded = true;
  }

  get fish() { return this.record?.fish || 0; }

  finishLocalWrite({record, effect}) {
    if (effect === 'clear') discardRounds(this.journal);
    else {
      const key = 'run:' + effect.level;
      this.storage.setItem(PREFIX + key, JSON.stringify(effect.run));
      this.journal.cache.set(key, effect.run);
    }
    this.storage.setItem(STORE, JSON.stringify({record}));
  }

  store(record, effect, pendingGifts, legacy = this.legacy) {
    // Save the account and any unfinished device-only side effect atomically.
    // Relaunch can finish a clear or deliver the purchased hint after an interruption.
    const entry = {record, ...(effect && {effect}), ...(pendingGifts && {pendingGifts}), ...(legacy && {legacy})};
    this.storage.setItem(STORE, JSON.stringify(entry));
    this.record = record;
    this.pendingGifts = pendingGifts;
    this.legacy = legacy;
    this.completed = new Set(record.completed);
    if (effect) {
      this.loaded = false;
      try {
        this.finishLocalWrite(entry);
        this.loaded = true;
      } catch (error) {
        this.journal.persistent = false;
        // A committed purchase or win is already durable in the envelope.
        // A clear reports success only once the device-only rounds are gone.
        if (effect === 'clear') throw error;
      }
    }
  }

  change(type, completed, fish, effect, gift = this.record?.gift) {
    // Keep a local action ordered after any legacy batch already in flight,
    // including multiple accepted batches within the same millisecond.
    const legacyTime = this.legacy ? this.legacy.at + Math.ceil(this.legacy.sent / LEGACY_BATCH) + 1 : 0;
    const at = Math.max(Date.now(), (this.record?.at || 0) + 1, legacyTime);
    const id = (type === 'clear' ? 'z-' : 'a-') + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
    let pendingGifts;
    if (type === 'gift') {
      // Retain unacknowledged visits locally so a gift cannot overwrite newer gameplay on another device.
      const pending = this.pendingGifts || {base:headOf(this.record), visits:[]};
      pendingGifts = {base:pending.base, visits:[...pending.visits, {slot:gift.slot, at}]};
    }
    this.store({at, id, type, completed, fish, ...(gift && {gift}), clearedAt:type === 'clear' ? at : this.record?.clearedAt || 0},
      effect, pendingGifts, type === 'gift' ? this.legacy : null);
    this.dirty = true;
    this.sync();
  }

  canClaimGift(slot) {
    return slot != null && slot > (this.record?.gift?.slot ?? -1);
  }

  claimGift(slot, now) {
    this.load();
    if (slot !== visitGiftSlot(now) || !this.canClaimGift(slot)) return false;
    const gift = {slot, total:(this.record?.gift?.total || 0) + 1};
    this.change('gift', [...this.completed], this.fish + 1, null, gift);
    return true;
  }

  complete(id, finishedRun) {
    this.load();
    if (this.completed.has(id)) return false;
    this.change('complete', [...this.completed, id], this.fish + 1, finishedRun && {level:id, run:finishedRun});
    return true;
  }

  spendHint(level, run, index) {
    this.load();
    if (!this.fish) return false;
    const saved = savedRun(level, {...run, hinted:index});
    this.change('hint', this.record.completed, this.fish - 1, {level:level.id, run:saved});
    run.hinted = index;
    return true;
  }

  clear() {
    this.load();
    const gift = this.record?.gift;
    this.change('clear', [], 0, 'clear', gift && {slot:gift.slot, total:0});
    this.onRestore(true);
  }

  suspend() {
    this.suspended = true;
    clearTimeout(this.timer);
    this.timer = null;
  }

  async sendLegacyBatch() {
    const legacy = this.legacy;
    const batch = legacy.epoch === null ? [] : legacy.ids.slice(legacy.sent, legacy.sent + LEGACY_BATCH);
    const page = await this.request({epoch:legacy.epoch, cursor:0, completed:batch}, legacy.at);
    if (this.legacy !== legacy) return; // A local gameplay decision superseded the old queue.
    if (!legacyEpoch(page?.epoch) || !Array.isArray(page.completed) || page.completed.length > LEGACY_BATCH ||
        page.cursor !== page.completed.length || typeof page.more !== 'boolean') throw Error('Invalid legacy acknowledgement');
    const reset = legacy.epoch !== null && page.epoch !== legacy.epoch;
    const sent = legacy.sent + batch.length;
    const next = !reset && sent < legacy.ids.length ? {...legacy, epoch:page.epoch, sent} : null;
    this.store(this.record, null, this.pendingGifts, next);
    for (const id of reset ? legacy.ids.slice(legacy.sent) : batch) this.storage.removeItem(LEGACY_PENDING + id);
  }

  sync(refresh = false) {
    if (refresh) this.needsRead = true;
    if (!this.request || this.suspended || this.offline) return Promise.resolve();
    if (this.running) return this.running;
    clearTimeout(this.timer);
    this.timer = null;
    this.running = Promise.resolve().then(async () => {
      this.load();
      while (!this.suspended && !this.offline && (this.needsRead || this.dirty)) {
        if (this.legacy) { await this.sendLegacyBatch(); continue; }
        const local = this.record;
        const upload = !!local && this.dirty;
        this.needsRead = this.dirty = false;
        const head = headOf(local);
        const claims = this.pendingGifts;
        const result = await this.request(upload ? {record:local, ...(claims && {claims})} : {head});
        if (result?.record) {
          const remote = result.record;
          if (!Number.isSafeInteger(remote.at) || typeof remote.id !== 'string' || !Array.isArray(remote.completed) ||
              !Number.isSafeInteger(remote.fish) || remote.fish < 0) throw Error('Invalid snapshot');
          if (compare(remote, this.record) > 0 || (upload && claims && this.record === local)) {
            // A claim can arrive locally while an earlier read or upload is in flight.
            if (claimedSlot(this.record) > claimedSlot(remote)) { this.dirty = true; continue; }
            const reset = remote.clearedAt !== (this.record?.clearedAt || 0);
            this.store(remote, reset ? 'clear' : null);
            this.dirty = false;
            this.onRestore(reset);
          }
        } else if (result?.upload && local && !upload) this.dirty = true;
        else if (!result?.current) throw Error('Invalid snapshot response');
        else if (claims && this.record === local) this.store(local);
        this.retryDelay = 0;
      }
    }).catch(() => {
      // Probe with the original timestamp on retry, including after a lost write response.
      this.needsRead = true;
      this.retryDelay = Math.min(60000, (this.retryDelay || 2500) * 2);
    }).finally(() => {
      this.running = null;
      if ((this.dirty || this.needsRead) && !this.offline && !this.suspended) {
        this.timer = setTimeout(() => this.sync(), this.retryDelay);
        this.timer.unref?.();
      }
    });
    return this.running;
  }
}

function requestProgress(assets, payload, migrationAt) {
  const config = assets.config;
  let timer;
  const request = assets.initCloud().then(() => wx.cloud.callContainer({
    config: { env: config.progressEnv || config.env },
    path: migrationAt == null ? '/v3/progress' : '/v2/progress', method: 'POST',
    header: { 'X-WX-SERVICE': config.progressService, 'content-type': 'application/json',
      ...(migrationAt != null && {'X-Tabby-Migration-At':String(migrationAt)}) },
    data: payload
  })).then(response => {
    if (response.statusCode !== 200) throw new Error('Cloud progress unavailable');
    return response.data;
  });
  return Promise.race([request, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Cloud progress timeout')), 8000);
  })]).finally(() => clearTimeout(timer));
}

module.exports = { CloudProgress, requestProgress, visitGiftSlot };
},
"./board": function (require, module) {
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

class ComparisonBoard {
  constructor({ onTap, onView, onDrag }) {
    this.onTap = onTap;
    this.onDrag = onDrag;
    this.onView = onView;
    this.points = new Map();
    this.view = { z: 1, cx: .5, cy: .5 };
  }

  setScene(level, panes, view) {
    this.cancel();
    this.level = level;
    this.panes = panes;
    this.aspect = level.width / level.height;
    this.view = { ...view };
    this.layout();
  }

  layout(notify = true) {
    const pane = this.panes[0];
    this.view.z = clamp(this.view.z, 1, 2);
    this.baseWidth = Math.max(pane.w * (this.level.span || 1), pane.h * Math.max(this.aspect, this.level.scanAspect || 0), this.level.minWidth || 0);
    this.worldW = this.baseWidth * this.view.z;
    this.worldH = this.worldW / this.aspect;
    const bound = (value, size, world) => world <= size ? .5 : clamp(value, size / (2 * world), 1 - size / (2 * world));
    this.view.cx = bound(this.view.cx, pane.w, this.worldW);
    this.view.cy = bound(this.view.cy, pane.h, this.worldH);
    this.x = pane.w / 2 - this.worldW * this.view.cx;
    this.y = pane.h / 2 - this.worldH * this.view.cy;
    if (notify) this.onView({ ...this.view });
  }

  paneAt(point) {
    return this.panes.findIndex(p => point.x >= p.x && point.x <= p.x + p.w && point.y >= p.y && point.y <= p.y + p.h);
  }

  local(point) {
    const pane = this.panes[this.activePane];
    return { x: point.x - pane.x, y: point.y - pane.y };
  }

  world(point) {
    return { x: (point.x - this.x) / this.worldW, y: (point.y - this.y) / this.worldH };
  }

  pair() {
    const [a, b] = this.points.values();
    return { mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  }

  start(touches) {
    for (const touch of touches) {
      const pane = this.paneAt(touch);
      if (pane < 0) continue;
      if (this.points.size && pane !== this.activePane) {
        for (const point of this.points.values()) point.moved = true;
        continue;
      }
      this.activePane = pane;
      const point = this.local(touch);
      this.points.set(touch.id, { ...point, start: point, moved: false, at: Date.now() });
    }
    if (this.points.size >= 2) {
      for (const point of this.points.values()) point.moved = true;
      const pair = this.pair();
      this.gesture = { distance: pair.distance, z: this.view.z, anchor: this.world(pair.mid) };
    }
  }

  move(touches) {
    let translation;
    for (const touch of touches) {
      const point = this.points.get(touch.id);
      if (!point) continue;
      const local = this.local(touch);
      const dx = local.x - point.x, dy = local.y - point.y;
      Object.assign(point, local);
      if (this.points.size > 1) continue;
      if (!point.moved && Math.hypot(local.x - point.start.x, local.y - point.start.y) > 6) {
        point.moved = true;
        translation = { x: local.x - point.start.x, y: local.y - point.start.y };
      } else if (point.moved) translation = { x: dx, y: dy };
    }
    if (this.points.size >= 2 && this.gesture) {
      const before = { ...this.view };
      const pair = this.pair();
      this.zoom(this.gesture.z * pair.distance / this.gesture.distance, pair.mid, this.gesture.anchor);
      if (before.z !== this.view.z || before.cx !== this.view.cx || before.cy !== this.view.cy) this.onDrag?.();
    } else if (translation) {
      const pane = this.panes[0];
      const canPanX = translation.x && this.worldW > pane.w + 1;
      const canPanY = translation.y && this.worldH > pane.h + 1;
      if (!canPanX && !canPanY) {
        // A player may drag a fitted image before the guide starts its zoom.
        if (this.worldW <= pane.w + 1 && this.worldH <= pane.h + 1) this.onDrag?.();
        return;
      }
      this.onDrag?.();
      this.view.cx -= translation.x / this.worldW;
      this.view.cy -= translation.y / this.worldH;
      this.layout();
    }
  }

  end(touches, allowTap = true) {
    for (const touch of touches) {
      const point = this.points.get(touch.id);
      if (!point) continue;
      const local = this.local(touch);
      this.points.delete(touch.id);
      if (allowTap && !point.moved && Math.hypot(local.x - point.start.x, local.y - point.start.y) <= 6 && Date.now() - point.at < 650) {
        const world = this.world(local);
        if (world.x >= 0 && world.x <= 1 && world.y >= 0 && world.y <= 1) this.onTap(world, this.activePane);
      }
    }
    if (this.points.size < 2) this.gesture = null;
  }

  zoom(z, point, anchor) {
    const pane = this.panes[0];
    this.view.z = clamp(z, 1, 2);
    const w = this.baseWidth * this.view.z, h = w / this.aspect;
    this.view.cx = anchor.x + (pane.w / 2 - point.x) / w;
    this.view.cy = anchor.y + (pane.h / 2 - point.y) / h;
    this.layout();
  }

  focus(node) {
    this.view.z = Math.max(1.45, this.view.z);
    this.view.cx = node.x;
    this.view.cy = node.y;
    this.layout();
  }

  hit(q, nodes) {
    const candidates = [];
    nodes.forEach((node, i) => {
      const rx = Math.max(node.rx * this.worldW + 3, 15), ry = Math.max(node.ry * this.worldH + 3, 15);
      const d = (((q.x - node.x) * this.worldW) / rx) ** 2 + (((q.y - node.y) * this.worldH) / ry) ** 2;
      if (d <= 1) candidates.push({ i, d });
    });
    if (!candidates.length) return -1;
    if (candidates.length === 1) return candidates[0].i;
    for (const candidate of candidates) {
      const node = nodes[candidate.i];
      let nearest = Math.hypot((q.x - node.x) * this.worldW, (q.y - node.y) * this.worldH);
      for (const cell of node.touch || []) {
        const x = node.x + ((cell % 16 - 7.5) / 7.5) * node.rx;
        const y = node.y + ((Math.floor(cell / 16) - 7.5) / 7.5) * node.ry;
        nearest = Math.min(nearest, Math.hypot((q.x - x) * this.worldW, (q.y - y) * this.worldH));
      }
      candidate.distance = nearest + Math.sqrt(candidate.d) * 1.5;
    }
    return candidates.reduce((a, b) => a.distance <= b.distance ? a : b).i;
  }

  cancel() {
    this.points.clear();
    this.gesture = null;
  }
}

module.exports = { ComparisonBoard };
},
"./pan-guide": function (require, module) {
const { box, text, paw } = require('./draw');

// Times in milliseconds from the first playable frame.
const APPEAR = 420, LAND = 790, DRAG = 1060, LIFT = 2090, PAW_GONE = 2380;
const CAPTION_FADE = PAW_GONE + 2000, END = CAPTION_FADE + 240;

function ease(elapsed, from, to) {
  const t = Math.max(0, Math.min(1, (elapsed - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

class PanGuide {
  constructor(board) {
    const pane = board.panes[0];
    const scaleX = board.worldW / pane.w, scaleY = board.worldH / pane.h;
    this.horizontal = scaleX >= scaleY;
    this.zoom = board.view.z;
    this.targetZoom = Math.max(scaleX, scaleY) < 1.12 ? Math.min(2, this.zoom * 1.28) : this.zoom;
    const extent = this.horizontal ? pane.w : pane.h;
    const world = (this.horizontal ? board.worldW : board.worldH) * this.targetZoom / this.zoom;
    this.center = this.horizontal ? board.view.cx : board.view.cy;
    const before = world * this.center - extent / 2;
    const after = world - extent - before;
    // Prefer a left/up swipe. At the far edge of a saved view, demonstrate the way back.
    this.distance = after >= Math.min(42, before) ? Math.min(88, extent * .25, after) : -Math.min(88, extent * .25, before);
    this.elapsed = 0;
    this.travel = 0;
  }

  get finished() { return this.elapsed >= END; }
  get pawGone() { return this.elapsed >= PAW_GONE; }
  get animating() { return this.elapsed > APPEAR && (!this.pawGone || this.elapsed >= CAPTION_FADE); }

  dismissPaw() {
    if (this.elapsed <= APPEAR) this.elapsed = END;
    else if (!this.pawGone) this.elapsed = PAW_GONE;
  }

  advance(board, delta) {
    const previous = this.elapsed;
    if (this.finished || (board.points.size && previous < LIFT)) return;
    this.elapsed = Math.min(END, this.elapsed + delta);
    if (this.elapsed <= LAND || previous >= LIFT) return;
    board.view.z = this.zoom + (this.targetZoom - this.zoom) * ease(this.elapsed, LAND, DRAG);
    this.travel = this.distance * ease(this.elapsed, DRAG, LIFT);
    const worldW = board.baseWidth * board.view.z;
    if (this.horizontal) board.view.cx = this.center + this.travel / worldW;
    else board.view.cy = this.center + this.travel / (worldW / board.aspect);
    // The camera and hit testing share this position. Only player gestures save it.
    board.layout(false);
  }

  drawPaw(ctx, pane) {
    const hover = 1 - ease(this.elapsed, APPEAR, LAND);
    const lift = ease(this.elapsed, LIFT, PAW_GONE);
    // The toes touch first. The pad takes the weight, then relaxes slightly into the swipe.
    const pressure = (ease(this.elapsed, LAND - 60, LAND + 95) - .38 * ease(this.elapsed, LAND + 95, DRAG + 80)) * (1 - lift);
    const swipe = ease(this.elapsed, DRAG, LIFT);
    const lean = 4 * swipe * (1 - swipe);
    const direction = Math.sign(this.distance);
    const x = pane.x + pane.w / 2 + (this.horizontal ? this.distance / 2 - this.travel : 0);
    const y = pane.y + pane.h * .48 + (this.horizontal ? 0 : this.distance / 2 - this.travel);
    const height = 19 * hover + 17 * lift;
    ctx.save();
    ctx.globalAlpha *= 1 - lift;
    // A soft contact shadow closes the gap as the paw comes down.
    for (const radius of [15, 10]) {
      ctx.beginPath();
      ctx.ellipse(x + height * .16, y + 4, radius + height * .18, radius * .39 + height * .09, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(81, 46, 27,' + (.07 + .09 * pressure) + ')';
      ctx.fill();
    }
    const angle = (this.horizontal ? -.40 : -.09) + direction * (.23 * hover - .10 * pressure - .13 * lean + .19 * lift);
    ctx.translate(x + direction * (8 * hover - 4 * lift), y - height + 2 * pressure);
    ctx.rotate(angle);
    ctx.scale(1 + .09 * pressure, 1 - .13 * pressure);
    paw(ctx, 0, -5, 40 + 3 * (hover + lift), 0, pressure);
    ctx.restore();
  }

  draw(ctx, pane) {
    if (this.elapsed <= APPEAR || this.finished) return;
    ctx.save();
    ctx.globalAlpha *= ease(this.elapsed, APPEAR, LAND - 100);
    if (!this.pawGone) this.drawPaw(ctx, pane);
    ctx.globalAlpha *= 1 - ease(this.elapsed, CAPTION_FADE, END);
    const label = (this.targetZoom > this.zoom ? '放大后可' : '画面可以') + (this.horizontal ? '横向滑动' : '竖向滑动');
    const caption = {x: pane.x + (pane.w - 134) / 2, y: pane.y + pane.h - 39, w: 134, h: 28};
    box(ctx, caption, '#fff8edf2', '#b88958', 14);
    text(ctx, label, caption.x + caption.w / 2, caption.y + 14, 13, '#70401f', 'bold', Infinity, 'center');
    ctx.restore();
  }
}

module.exports = { PanGuide };
},
"./draw": function (require, module) {
const { uiFont } = require('./font');
const COLORS = {
  ink: '#492e21', muted: '#7a604c', orange: '#ec842e', deep: '#a5481c',
  paper: '#fff8ef', card: '#fffaf3', line: '#d7bea7', buttonBorder: '#b27846', soft: '#ffead0'
};

function rounded(ctx, x, y, width, height, radius = 10) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function box(ctx, rect, fill = COLORS.card, stroke = COLORS.line, radius = 10) {
  rounded(ctx, rect.x, rect.y, rect.w, rect.h, radius);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1; ctx.stroke(); }
}

function text(ctx, value, x, y, size = 14, color = COLORS.ink, weight = 'normal', maxWidth = Infinity, align = 'left') {
  ctx.font = uiFont(size, weight);
  let display = String(value);
  if (ctx.measureText(display).width > maxWidth) {
    while (display.length && ctx.measureText(display + '…').width > maxWidth) display = display.slice(0, -1);
    display += '…';
  }
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(display, x, y);
}

function wrapLines(ctx, value, width, size) {
  ctx.font = uiFont(size);
  const lines = [];
  let line = '';
  for (const character of String(value)) {
    if (character === '\n' || (line && ctx.measureText(line + character).width > width)) {
      lines.push(line);
      line = character === '\n' ? '' : character;
    } else line += character;
  }
  if (line) lines.push(line);
  return lines;
}

function cover(ctx, image, rect) {
  if (!image || !image.width || !image.height) return;
  const scale = Math.max(rect.w / image.width, rect.h / image.height);
  const sw = rect.w / scale, sh = rect.h / scale;
  ctx.drawImage(image, (image.width - sw) / 2, (image.height - sh) / 2, sw, sh, rect.x, rect.y, rect.w, rect.h);
}

// Paint the shared postcard once so even the first cached-home frame has artwork.
function makeDefaultCover(canvas) {
  canvas.width = 640; canvas.height = 270;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fae8cf'; ctx.fillRect(0, 0, 640, 270);
  ctx.fillStyle = '#f2b875'; ctx.beginPath(); ctx.arc(204, 83, 29, 0, 2 * Math.PI); ctx.fill();

  ctx.fillStyle = '#dfc7a6'; ctx.beginPath(); ctx.moveTo(0, 143);
  ctx.bezierCurveTo(95, 132, 107, 64, 182, 94); ctx.bezierCurveTo(256, 141, 277, 117, 334, 97);
  ctx.bezierCurveTo(408, 68, 435, 110, 467, 106); ctx.bezierCurveTo(530, 101, 555, 53, 640, 85);
  ctx.lineTo(640, 270); ctx.lineTo(0, 270); ctx.fill();
  ctx.fillStyle = '#b7bb9c'; ctx.beginPath(); ctx.moveTo(0, 109);
  ctx.bezierCurveTo(102, 99, 155, 172, 268, 153); ctx.bezierCurveTo(381, 128, 407, 150, 481, 138);
  ctx.quadraticCurveTo(581, 119, 640, 139); ctx.lineTo(640, 270); ctx.lineTo(0, 270); ctx.fill();
  ctx.fillStyle = '#909e80'; ctx.beginPath(); ctx.moveTo(0, 211);
  ctx.bezierCurveTo(130, 153, 228, 193, 315, 179); ctx.bezierCurveTo(438, 150, 539, 173, 640, 130);
  ctx.lineTo(640, 270); ctx.lineTo(0, 270); ctx.fill();
  ctx.fillStyle = '#eddbaf'; ctx.beginPath(); ctx.moveTo(361, 169);
  ctx.bezierCurveTo(265, 193, 400, 187, 359, 217); ctx.quadraticCurveTo(321, 235, 298, 270);
  ctx.lineTo(209, 270); ctx.bezierCurveTo(267, 219, 380, 204, 333, 195);
  ctx.quadraticCurveTo(293, 182, 361, 169); ctx.fill();

  cat(ctx, 375, 151, 62);
  ctx.fillStyle = '#78876e'; ctx.beginPath(); ctx.moveTo(351, 211);
  ctx.quadraticCurveTo(383, 189, 411, 197); ctx.bezierCurveTo(467, 195, 497, 169, 536, 177);
  ctx.quadraticCurveTo(584, 187, 640, 157); ctx.lineTo(640, 270); ctx.lineTo(333, 270); ctx.fill();
  ctx.strokeStyle = '#f6dfa8'; ctx.lineWidth = 2; ctx.lineCap = 'round';
  for (const [x,y] of [[93,214],[124,205],[179,219],[396,226],[452,209],[506,222],[574,196]]) {
    ctx.beginPath(); ctx.moveTo(x-3,y-5); ctx.lineTo(x,y); ctx.lineTo(x+2,y-7); ctx.stroke();
  }
  return canvas;
}

function icon(ctx, kind, x, y, size = 20, color = COLORS.ink) {
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(size / 24, size / 24);
  ctx.lineWidth = 1.7;
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  if (kind === 'back') { ctx.lineWidth = 3.8; ctx.moveTo(15.5, 5.5); ctx.lineTo(9, 12); ctx.lineTo(15.5, 18.5); }
  if (kind === 'next') { ctx.moveTo(9, 5); ctx.lineTo(16, 12); ctx.lineTo(9, 19); }
  if (kind === 'pause') {
    ctx.lineWidth = 4.4;
    ctx.moveTo(7.5, 5.5); ctx.lineTo(7.5, 18.5);
    ctx.moveTo(16.5, 5.5); ctx.lineTo(16.5, 18.5);
  }
  if (kind === 'close') { ctx.moveTo(6, 6); ctx.lineTo(18, 18); ctx.moveTo(18, 6); ctx.lineTo(6, 18); }
  if (kind === 'photos') {
    rounded(ctx, 6, 3, 15, 14, 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(3, 8); ctx.lineTo(3, 20); ctx.lineTo(17, 20);
    ctx.moveTo(7, 14); ctx.lineTo(11, 10); ctx.lineTo(14, 13); ctx.lineTo(17, 10); ctx.lineTo(21, 14);
    ctx.moveTo(17.2, 7); ctx.arc(16, 7, 1.2, 0, Math.PI * 2);
  }
  if (kind === 'clear') {
    ctx.moveTo(4, 6.5); ctx.lineTo(20, 6.5); ctx.moveTo(9, 4); ctx.lineTo(15, 4);
    ctx.moveTo(6.5, 9); ctx.lineTo(7.5, 20); ctx.lineTo(16.5, 20); ctx.lineTo(17.5, 9);
    ctx.moveTo(10, 10); ctx.lineTo(10.5, 16.5); ctx.moveTo(14, 10); ctx.lineTo(13.5, 16.5);
  }
  if (kind === 'up' || kind === 'down') {
    const sign = kind === 'down' ? 1 : -1;
    ctx.moveTo(6, 12 - 3 * sign); ctx.lineTo(12, 12 + 3 * sign); ctx.lineTo(18, 12 - 3 * sign);
  }
  if (kind === 'sound' || kind === 'mute') {
    ctx.moveTo(4, 9); ctx.lineTo(8, 9); ctx.lineTo(13, 5); ctx.lineTo(13, 19); ctx.lineTo(8, 15); ctx.lineTo(4, 15); ctx.closePath();
    if (kind === 'sound') { ctx.moveTo(17, 8); ctx.quadraticCurveTo(21, 12, 17, 16); ctx.moveTo(20, 5); ctx.quadraticCurveTo(26, 12, 20, 19); }
    else { ctx.moveTo(17, 9); ctx.lineTo(22, 15); ctx.moveTo(22, 9); ctx.lineTo(17, 15); }
  }
  if (kind === 'music') {
    ctx.moveTo(9, 17); ctx.lineTo(9, 6); ctx.lineTo(20, 3.5); ctx.lineTo(20, 15);
    ctx.stroke(); ctx.beginPath();
    ctx.ellipse(6.5, 17.5, 3, 2.2, -.4, 0, Math.PI * 2);
    ctx.moveTo(20.5, 15.5); ctx.ellipse(17.5, 15.5, 3, 2.2, -.4, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill(); ctx.beginPath();
  }
  if (kind === 'lock') {
    rounded(ctx, 5, 10, 14, 11, 2); ctx.stroke(); ctx.beginPath();
    ctx.moveTo(8, 10); ctx.lineTo(8, 7); ctx.bezierCurveTo(8, 1, 16, 1, 16, 7); ctx.lineTo(16, 10);
  }
  if (kind === 'check') { ctx.moveTo(5, 12); ctx.lineTo(10, 17); ctx.lineTo(20, 6); }
  if (kind === 'help') {
    ctx.arc(12, 12, 9, 0, Math.PI * 2); ctx.stroke();
    text(ctx, '?', 12, 13, 16, color, 'bold', Infinity, 'center');
  }
  if (kind === 'timer') {
    ctx.arc(12, 14, 7, 0, Math.PI * 2); ctx.moveTo(12, 10); ctx.lineTo(12, 14); ctx.lineTo(15, 16);
    ctx.moveTo(9, 3); ctx.lineTo(15, 3); ctx.moveTo(12, 3); ctx.lineTo(12, 6);
  }
  if (kind === 'save') {
    rounded(ctx, 4, 3, 16, 18, 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(8, 3); ctx.lineTo(8, 10); ctx.lineTo(16, 10); ctx.lineTo(16, 3);
    ctx.moveTo(8, 21); ctx.lineTo(8, 15); ctx.lineTo(16, 15); ctx.lineTo(16, 21);
  }
  ctx.stroke();
  ctx.restore();
}

const GOLDEN_FISH = { body: '#ffc16d', edge: '#95562e', belly: '#fff0c7', eye: '#573321', cheek: '#ed9173', fin: '#cf833e' };
const SPENT_FISH = { body: '#e3ded7', edge: '#b5ada4', belly: '#f4f0ea', eye: '#a29990', cheek: '#cfc8c0', fin: '#c4bbb0' };

function heart(ctx, x, y, size, full) {
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(size / 16, size / 16);
  ctx.beginPath();
  ctx.moveTo(8, 14);
  ctx.bezierCurveTo(6, 12.5, 1, 9, 1, 5.8);
  ctx.bezierCurveTo(1, 1.5, 5.6, .8, 8, 4.3);
  ctx.bezierCurveTo(10.4, .8, 15, 1.5, 15, 5.8);
  ctx.bezierCurveTo(15, 9, 10, 12.5, 8, 14);
  ctx.closePath();
  ctx.fillStyle = full ? '#e87565' : '#f3e8df'; ctx.fill();
  ctx.strokeStyle = full ? '#ac5147' : '#bda99c'; ctx.lineWidth = 1; ctx.stroke();
  ctx.restore();
}

function driedFish(ctx, x, y, size, full, outlineWidth = 1.7) {
  const colors = full ? GOLDEN_FISH : SPENT_FISH;
  ctx.save();
  ctx.translate(x - size / 2, y - size / 2);
  ctx.scale(size / 32, size / 32);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';

  // One continuous outline keeps the rounded tail readable at HUD size.
  ctx.beginPath(); ctx.moveTo(2, 16);
  ctx.bezierCurveTo(2.2, 11, 6.1, 8, 11.2, 8.2);
  ctx.quadraticCurveTo(13, 4.6, 15.8, 5.7);
  ctx.quadraticCurveTo(17.2, 6.3, 16.8, 8.8);
  ctx.quadraticCurveTo(20.4, 9.8, 23.3, 13.7);
  ctx.bezierCurveTo(25.7, 11.1, 29.4, 8.5, 30.4, 10.7);
  ctx.quadraticCurveTo(31.3, 13, 28.6, 16.4);
  ctx.quadraticCurveTo(31.1, 20.3, 29.2, 22.3);
  ctx.quadraticCurveTo(27.8, 23.8, 23.1, 19.3);
  ctx.bezierCurveTo(19.7, 23, 16.1, 25, 11.3, 24.6);
  ctx.bezierCurveTo(5.8, 24.2, 1.6, 21.1, 2, 16); ctx.closePath();
  ctx.fillStyle = colors.body; ctx.fill();
  ctx.strokeStyle = colors.edge; ctx.lineWidth = outlineWidth; ctx.stroke();

  ctx.beginPath(); ctx.moveTo(4, 18.9);
  ctx.bezierCurveTo(9, 21.2, 14.3, 21.4, 20.8, 19.6);
  ctx.bezierCurveTo(15.5, 25.3, 6.4, 24.6, 4, 18.9);
  ctx.fillStyle = colors.belly; ctx.fill();
  ctx.beginPath(); ctx.ellipse(6.7, 18.8, 2.3, 1.35, -.12, 0, Math.PI * 2);
  ctx.fillStyle = colors.cheek; ctx.fill();
  ctx.beginPath(); ctx.arc(7.7, 14.7, 2.05, 0, Math.PI * 2);
  ctx.fillStyle = colors.eye; ctx.fill();
  ctx.beginPath(); ctx.arc(7.15, 14, .63, 0, Math.PI * 2);
  ctx.fillStyle = colors.belly; ctx.fill();
  ctx.beginPath(); ctx.moveTo(14, 14.9);
  ctx.quadraticCurveTo(14, 18.7, 17.6, 16);
  ctx.strokeStyle = colors.fin; ctx.lineWidth = Math.min(1.55, outlineWidth); ctx.stroke();
  ctx.restore();
}

function cat(ctx, x, y, size, time = 0, animated = false) {
  ctx.save();
  ctx.translate(x + size / 2, y + size * .48);
  const angle = animated ? Math.sin(time / 1700) * .045 : -.025;
  ctx.rotate(angle);
  ctx.scale(size / 96, size / 96);
  ctx.translate(-48, -44);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.lineWidth = 2.5; ctx.strokeStyle = '#804525';
  ctx.beginPath(); ctx.moveTo(12, 34);
  ctx.quadraticCurveTo(9, 19, 15, 12); ctx.quadraticCurveTo(19, 7, 34, 19);
  ctx.quadraticCurveTo(46, 14, 58, 17); ctx.quadraticCurveTo(70, 4, 76, 8);
  ctx.quadraticCurveTo(82, 13, 81, 31); ctx.quadraticCurveTo(89, 40, 88, 52);
  ctx.quadraticCurveTo(87, 75, 56, 78); ctx.quadraticCurveTo(26, 82, 12, 69);
  ctx.quadraticCurveTo(-1, 55, 12, 34);
  ctx.fillStyle = '#ffb95f'; ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#f38d76';
  ctx.beginPath(); ctx.moveTo(16, 27); ctx.quadraticCurveTo(15, 18, 18, 16); ctx.lineTo(28, 22); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(64, 21); ctx.quadraticCurveTo(70, 13, 74, 12); ctx.lineTo(76, 25); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#d47b37'; ctx.lineWidth = 4;
  for (const [sx, sy, ex, ey] of [[35, 21, 38, 27], [46, 19, 46, 27], [57, 19, 53, 26], [10, 40, 17, 42], [8, 49, 17, 50]]) {
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(8, 56); ctx.quadraticCurveTo(13, 62, 24, 56);
  ctx.quadraticCurveTo(34, 49, 43, 53); ctx.quadraticCurveTo(53, 47, 63, 53);
  ctx.quadraticCurveTo(78, 60, 85, 52); ctx.quadraticCurveTo(83, 67, 67, 72);
  ctx.quadraticCurveTo(44, 80, 23, 73); ctx.quadraticCurveTo(11, 69, 8, 56);
  ctx.fillStyle = '#fff1d9'; ctx.fill();
  ctx.fillStyle = '#ec9073';
  for (const [cx, cy] of [[23, 53], [73, 50]]) { ctx.beginPath(); ctx.ellipse(cx, cy, 5.5, 3, 0, 0, 7); ctx.fill(); }
  const blink = animated && time % 5700 > 2100 && time % 5700 < 2240;
  ctx.fillStyle = '#4c3128';
  for (const [cx, cy, rx, ry] of [[31, 45, 5.7, 6.8], [62, 44, 6.5, 7.5]]) {
    ctx.beginPath(); ctx.ellipse(cx, cy, rx, blink ? 1 : ry, 0, 0, 7); ctx.fill();
    if (!blink) { ctx.beginPath(); ctx.arc(cx + 1.6, cy - 2.5, 2.2, 0, 7); ctx.fillStyle = '#fffaf1'; ctx.fill(); ctx.fillStyle = '#4c3128'; }
  }
  ctx.beginPath(); ctx.moveTo(40, 52); ctx.quadraticCurveTo(44, 50, 48, 51); ctx.quadraticCurveTo(47, 55, 44, 56); ctx.closePath();
  ctx.fillStyle = '#ab634f'; ctx.fill();
  ctx.strokeStyle = '#77442e'; ctx.lineWidth = 1.9;
  ctx.beginPath(); ctx.moveTo(44, 55); ctx.quadraticCurveTo(43, 61, 38, 59); ctx.moveTo(44, 55); ctx.quadraticCurveTo(46, 60, 50, 57); ctx.stroke();
  ctx.strokeStyle = '#76442b'; ctx.lineWidth = 8; ctx.beginPath(); ctx.moveTo(73, 56); ctx.lineTo(86, 70); ctx.stroke();
  ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(62, 44, 16, 0, 7); ctx.stroke();
  ctx.strokeStyle = '#ffda84'; ctx.lineWidth = 2.5; ctx.stroke();
  ctx.strokeStyle = '#fff5d8'; ctx.lineWidth = 1.9; ctx.beginPath(); ctx.moveTo(51, 40); ctx.quadraticCurveTo(53, 34, 59, 33); ctx.stroke();
  ctx.beginPath(); ctx.ellipse(76, 65, 7, 5, -.3, 0, 7); ctx.fillStyle = '#ffe2af'; ctx.fill(); ctx.strokeStyle = '#925b34'; ctx.stroke();
  ctx.restore();
}

// Draw the same striped paw in the gesture guide and in the detective's victory wave.
function paw(ctx, x, y, size, angle, pressure = 0) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.scale(size / 40, size / 40);
  ctx.lineWidth = 1.8; ctx.strokeStyle = '#8a542f'; ctx.fillStyle = '#ffcd86';
  ctx.beginPath(); ctx.moveTo(-13, 1);
  ctx.bezierCurveTo(-23, -4, -18, -15, -12, -11);
  ctx.bezierCurveTo(-15, -22, -5, -23, -3, -14);
  ctx.bezierCurveTo(-1, -24, 8, -22, 8, -13);
  ctx.bezierCurveTo(15, -20, 21, -13, 16, -4);
  ctx.bezierCurveTo(23, 12, 12, 21, -1, 18);
  ctx.bezierCurveTo(-12, 18, -18, 11, -13, 1);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#d78272';
  for (const [cx, cy, rx, ry, tilt] of [[-13,-6,2.6,4,-.5],[-8,-13,2.7,4,-.2],[2,-14,2.8,4,.12],[12,-9,2.7,4,.42],[1,6,8,6.5,-.1]]) {
    ctx.beginPath();
    ctx.ellipse(cx * (1 + .055 * pressure), cy, rx * (1 + .12 * pressure), ry * (1 - .07 * pressure), tilt, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function cheeringCat(ctx, x, y, elapsed) {
  const t = Math.min(1, Math.max(0, elapsed / 1500));
  const hop = Math.abs(Math.sin(t * 2 * Math.PI)) * (1 - t);
  const wave = Math.sin(t * 5 * Math.PI) * (1 - t);
  cat(ctx, x - 34, y - 32 - hop * 10, 68, elapsed, true);
  paw(ctx, x + 28, y + 14 - hop * 9, 18, .35 + wave * .55);
  ctx.save();
  ctx.globalAlpha = 1 - t;
  ctx.strokeStyle = '#d18b2c'; ctx.lineWidth = 2; ctx.lineCap = 'round';
  for (const [dx, dy] of [[-1,-.3],[-.7,-.85],[.75,-.9],[1,-.25]]) {
    const radius = 32 + t * 16;
    ctx.beginPath(); ctx.moveTo(x + dx * radius, y + dy * radius);
    ctx.lineTo(x + dx * (radius + 5), y + dy * (radius + 5)); ctx.stroke();
  }
  ctx.restore();
}

module.exports = { paw, cheeringCat, COLORS, rounded, box, text, wrapLines, cover, icon, cat, heart, driedFish, makeDefaultCover };
},
"./assets": function (require, module) {
const cloudConfig = require('./cloud-config');
const { imagePath, readCachedCatalog, cacheCatalog } = require('./catalog');

class GameAssets {
  constructor(config = cloudConfig) {
    this.config = config;
    this.directory = '';
    this.images = new Map();
    this.downloads = new Map();
    this.cloudReady = null;
    this.fs = wx.getFileSystemManager?.();
    this.cacheDir = this.fs && wx.env?.USER_DATA_PATH ? wx.env.USER_DATA_PATH + '/tabby-stage-images-v1' : null;
    this.cacheVersion = 0;
    this.clearing = null;
  }

  fileID(path, directory = this.directory) {
    if (!imagePath(path) && path !== this.config.catalogPath) throw new Error('画卷路径无效');
    return this.config.fileRoot + directory + path;
  }

  initCloud() {
    if (!this.cloudReady) {
      const promise = Promise.resolve().then(() => {
        if (!wx.cloud?.init || !wx.cloud?.downloadFile) throw new Error('当前无法加载画卷');
        return wx.cloud.init({ env: this.config.env, traceUser: false });
      }).catch(error => {
        if (this.cloudReady === promise) this.cloudReady = null;
        throw error;
      });
      this.cloudReady = promise;
    }
    return this.cloudReady;
  }

  async fetchFile(path, directory = this.directory) {
    await this.initCloud();
    const result = await wx.cloud.downloadFile({ fileID: this.fileID(path, directory) });
    if (!result.tempFilePath || (result.statusCode != null && result.statusCode !== 200)) throw new Error('画卷加载失败');
    return result.tempFilePath;
  }

  async readCatalog() {
    const path = this.config.catalogPath;
    const read = async directory => ({
      raw: this.fs.readFileSync(await this.fetchFile(path, directory), 'utf8'), directory
    });
    if (this.config.packageDirectory) {
      try { return await read(this.config.packageDirectory); }
      catch (error) {
        // Once the packaged edition is active, keep it through a transient outage.
        if (this.directory) throw error;
      }
    }
    return read('');
  }

  readCachedCatalog() {
    const catalog = readCachedCatalog(this);
    this.directory = catalog?.storageDirectory && catalog.storageDirectory === this.config.packageDirectory
      ? catalog.storageDirectory : '';
    return catalog;
  }

  cacheCatalog(data, previous, directory) {
    this.directory = directory;
    const cached = JSON.stringify({ ...data, storageDirectory: directory });
    cacheCatalog(this, cached, data.version, previous);
  }

  download(path) {
    if (!this.downloads.has(path)) {
      const version = this.cacheVersion;
      const cached = this.cachePath(path);
      const promise = Promise.resolve(this.clearing).then(async () => {
        if (version !== this.cacheVersion) throw new Error('图片缓存已清除');
        if (cached) {
          try { this.fs.accessSync(cached); return cached; } catch (_) { /* Download on a cache miss. */ }
        }
        const local = await this.fetchFile(path);
        if (version !== this.cacheVersion) throw new Error('图片缓存已清除');
        if (cached) {
          try {
            if (!this.cacheDirReady) {
              try { this.fs.accessSync(this.cacheDir); } catch (_) { this.fs.mkdirSync(this.cacheDir, true); }
              this.cacheDirReady = true;
            }
            this.fs.saveFileSync(local, cached);
            return cached;
          } catch (_) { /* A full device can still play using the temporary download. */ }
        }
        return local;
      }).catch(error => {
        if (this.downloads.get(path) === promise) this.downloads.delete(path);
        throw error;
      });
      this.downloads.set(path, promise);
    }
    return this.downloads.get(path);
  }

  cachePath(path) {
    if (!this.cacheDir) return null;
    // Keep the original v1 stage cache readable. Other names include the entire path.
    const original = /^stages\/(\d{2})\/\1-\d{2}-[ab]\.jpg$/.test(path);
    return this.cacheDir + '/' + (original ? path.split('/').pop() : path.replace(/\//g, '~'));
  }

  invalidateDownload(path) {
    this.downloads.delete(path);
    const cached = this.cachePath(path);
    if (cached) {
      try { this.fs.unlinkSync(cached); } catch (_) { /* There may only be a temporary copy. */ }
    }
  }

  clearStageCache() {
    if (this.clearing) return this.clearing;
    this.cacheVersion++;
    this.cacheDirReady = false;
    this.images.clear();
    this.downloads.clear();
    const removal = this.cacheDir ? new Promise((resolve, reject) => {
      this.fs.rmdir({ dirPath: this.cacheDir, recursive: true, success: resolve, fail: error => {
        if (/ENOENT|no such file|not exist/i.test(error.errMsg || '') || error.errno === 1300002) resolve();
        else reject(error);
      } });
    }) : Promise.resolve();
    this.clearing = removal.finally(() => { this.clearing = null; });
    return this.clearing;
  }

  decode(path) {
    return new Promise((resolve, reject) => {
      const image = wx.createImage();
      image.onload = () => image.width > 0 && image.height > 0 ? resolve(image) : reject(new Error('画卷数据无效'));
      image.onerror = () => reject(new Error('画卷未能读取'));
      image.src = path;
    });
  }

  image(path) {
    if (!this.images.has(path)) {
      const download = this.download(path);
      const promise = Promise.resolve().then(async () => {
        const local = await download;
        try { return await this.decode(local); }
        catch (error) {
          if (this.downloads.get(path) === download) this.invalidateDownload(path);
          throw error;
        }
      }).catch(error => {
        if (this.images.get(path) === promise) this.images.delete(path);
        throw error;
      });
      this.images.set(path, promise);
    }
    return this.images.get(path);
  }

  async level(level) {
    const paths = [level.a, level.b], jobs = paths.map(path => this.image(path));
    const pictures = await Promise.all(jobs);
    if (pictures.some(image => image.width !== level.width || image.height !== level.height)) {
      paths.forEach((path, index) => {
        if (this.images.get(path) === jobs[index]) {
          this.images.delete(path);
          this.invalidateDownload(path);
        }
      });
      throw new Error('画卷尺寸不一致');
    }
    return pictures;
  }

  preload(level) {
    if (!level) return Promise.resolve(false);
    return this.level(level).then(() => {
      console.info('[TABBY] Preloaded level', level.id);
      return true;
    }).catch(error => {
      console.warn('[TABBY] Level preload failed; it can be retried on entry', level.id, error);
      return false;
    });
  }

  releaseLevel(keep) {
    this.releaseImages('stages/', new Set(keep || []));
  }

  releaseImages(prefix, retained) {
    for (const path of this.images.keys()) {
      if (path.startsWith(prefix) && !retained.has(path)) this.images.delete(path);
    }
  }
}

class Sound {
  constructor(enabled) {
    this.enabled = enabled;
    this.musicEnabled = enabled;
    this.players = new Map();
  }

  player(name) {
    if (!this.players.has(name)) {
      const audio = wx.createInnerAudioContext();
      audio.loop = name === 'music';
      audio.volume = audio.loop ? .30 : .64;
      audio.onError(() => { if (name === 'music') this.musicPlaying = false; });
      audio.src = 'assets/audio/' + name + '.wav';
      this.players.set(name, audio);
    }
    return this.players.get(name);
  }

  play(name) {
    if (!this.enabled) return;
    try {
      const audio = this.player(name);
      audio.stop();
      audio.play();
    } catch (error) { console.warn('Sound unavailable', error); }
  }

  music(wanted) {
    const playing = !!(wanted && this.musicEnabled);
    if (playing === !!this.musicPlaying) return;
    try {
      const audio = this.player('music');
      this.musicPlaying = playing;
      if (playing) audio.play();
      else if (audio.pause) audio.pause();
      else audio.stop();
    } catch (error) { this.musicPlaying = false; console.warn('Music unavailable', error); }
  }

  stopEffects() {
    for (const [name, audio] of this.players) if (name !== 'music') audio.stop();
  }

  stop() {
    this.music(false);
    this.stopEffects();
  }
}

module.exports = { GameAssets, Sound };
},
"./cloud-config": function (require, module) {
module.exports = {};
},
"./input": function (require, module) {
// The simulator forwards mouse events on its Canvas. Phones use wx touches.
// Keep each gesture on one path so a compatibility event cannot consume its release.
function bindInput(game) {
  let source = null;
  const canvas = game.canvas;
  const browserCanvas = typeof canvas.addEventListener === 'function' &&
    typeof canvas.getBoundingClientRect === 'function';

  const reset = () => {
    source = null;
    game.board.cancel();
    game.uiTouch = null;
  };

  wx.onTouchStart(event => {
    if (browserCanvas && source !== 'touch') {
      // A desktop click can also generate a single wx touch. Native multitouch
      // remains available for the simulator's two-finger gesture mode.
      if ((event.touches?.length || 0) < 2) return;
      reset();
      source = 'touch';
      game.touchStart({ ...event, changedTouches: event.touches });
      return;
    }
    if (source && source !== 'touch') return;
    source = 'touch';
    game.touchStart(event);
  });
  wx.onTouchMove(event => {
    if (source === 'touch') game.touchMove(event);
  });
  const endTouch = (event, allowTap) => {
    if (source !== 'touch') return;
    game.touchEnd(event, allowTap);
    if (!event.touches?.length) reset();
  };
  wx.onTouchEnd(event => endTouch(event, true));
  wx.onTouchCancel(event => endTouch(event, false));
  wx.onHide(reset);

  const mouseEvent = point => ({
    changedTouches: [{ identifier: 'mouse', clientX: point.x, clientY: point.y }]
  });
  const down = (point, button) => {
    if (button !== 0 || source === 'touch') return;
    reset();
    source = 'mouse';
    game.touchStart(mouseEvent(point));
  };
  const up = (point, button) => {
    if (source !== 'mouse' || button !== 0) return;
    source = null;
    game.touchEnd(mouseEvent(point));
  };
  const move = (point, buttons) => {
    if (source !== 'mouse') return;
    // Some simulator versions send the released-button move before mouseup.
    // Finish the pending tap here instead of discarding it.
    if (buttons === 0) { up(point, 0); return; }
    game.touchMove(mouseEvent(point));
  };

  if (browserCanvas) {
    const point = event => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: (event.clientX - rect.left) * game.width / rect.width,
        y: (event.clientY - rect.top) * game.height / rect.height
      };
    };
    const dragTarget = canvas.ownerDocument || canvas;
    if (canvas.style) canvas.style.touchAction = 'none';

    canvas.addEventListener('mousedown', event => {
      if (event.button !== 0) return;
      event.preventDefault();
      down(point(event), event.button);
    }, { passive: false });
    const mouseMove = event => move(point(event), event.buttons);
    const mouseUp = event => up(point(event), event.button);
    canvas.addEventListener('mousemove', mouseMove);
    canvas.addEventListener('mouseup', mouseUp);
    if (dragTarget !== canvas) {
      dragTarget.addEventListener('mousemove', mouseMove, true);
      dragTarget.addEventListener('mouseup', mouseUp, true);
    }
    const browserWindow = canvas.ownerDocument?.defaultView;
    if (browserWindow) browserWindow.addEventListener('blur', reset);

    canvas.addEventListener('wheel', event => {
      const p = point(event);
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? game.height : 1;
      if (game.wheel({
        ...p, deltaX: event.deltaX * unit, deltaY: event.deltaY * unit,
        ctrlKey: event.ctrlKey || event.metaKey, shiftKey: event.shiftKey
      })) event.preventDefault();
    }, { passive: false });
    return;
  }

  if (wx.onMouseDown && wx.onMouseMove && wx.onMouseUp) {
    wx.onMouseDown(event => down(event, event.button));
    wx.onMouseMove(event => move(event, event.buttons));
    wx.onMouseUp(event => up(event, event.button));
  }
  if (wx.onWheel) wx.onWheel(event => game.wheel(event));
}
module.exports = { bindInput };
},
"./modal-text": function (require, module) {
const { uiFont } = require('./font');
const { COLORS, driedFish, text, wrapLines } = require('./draw');

function paragraphLines(ctx, value, width, size) {
  if (typeof value === 'string') return wrapLines(ctx, value, width, size);
  ctx.font = uiFont(size);
  const measure = str => ctx.measureText(str).width;
  const prefix = value.number ? value.number + '.' : '';
  const indent = prefix ? measure('0.') + 5 : 0;
  const lines = [[]];
  let line = lines[0], x = indent;
  if (prefix) line.push({x:0, text:prefix});

  function makeRoom(advance) {
    if (x > indent && x + advance > width) {
      line = [];
      lines.push(line);
      x = indent;
    }
  }

  function addText(str) {
    line.push({x, text:str});
    x += measure(str);
  }

  for (const part of value.parts) {
    if (typeof part === 'string') {
      // Keep Chinese punctuation with the preceding character on narrow screens.
      for (const unit of part.match(/.[，。]*/gu) || []) {
        makeRoom(measure(unit));
        const last = line[line.length - 1];
        if (last?.text && x > indent) {
          last.text += unit;
          x += measure(unit);
        } else addText(unit);
      }
      continue;
    }
    const iconSize = size + 6;
    const hasCount = part.count != null;
    const count = hasCount ? String(part.count) : '';
    const suffix = part.suffix || '';
    const advance = measure(part.label || '') + iconSize + 4 + measure(suffix) +
      (hasCount ? measure('×') + 2 + measure(count) : 0);
    makeRoom(advance);
    if (part.label) addText(part.label);
    x += 2;
    line.push({x, iconSize, full:!hasCount || part.count > 0});
    x += iconSize + 2;
    if (hasCount) {
      addText('×');
      x += 2;
      addText(count);
    }
    if (suffix) addText(suffix);
  }
  return lines;
}

function drawParagraphLine(ctx, line, x, y, size, width, align = 'left') {
  if (typeof line === 'string') {
    text(ctx, line, x, y, size, COLORS.muted, 'normal', width, align);
    return;
  }
  if (align === 'center' && line.length) {
    ctx.font = uiFont(size);
    const last = line[line.length - 1];
    x -= (last.x + (last.iconSize || ctx.measureText(last.text).width)) / 2;
  }
  for (const part of line) {
    if (part.iconSize) driedFish(ctx, x + part.x + part.iconSize / 2, y, part.iconSize, part.full);
    else text(ctx, part.text, x + part.x, y, size, COLORS.muted);
  }
}

module.exports = { paragraphLines, drawParagraphLine };
},
"./visit-gift": function (require, module) {
const { uiFont } = require('./font');
const { box, driedFish, paw, text } = require('./draw');

const ENTRANCE_MS = 820;
const BUTTON_WIDTH = 124;
const MORNING = {
  ink:'#fff8e9', soft:'#ffefd5',
  light:'#fff8dc', glint:'#ffda96'
};
const EVENING = {
  ink:'#fff1d9', soft:'#f6dccd',
  light:'#ffdfab', glint:'#ffe3ad'
};

function glint(ctx, x, y, r, color) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.quadraticCurveTo(x + 1, y - 1, x + r * .7, y);
  ctx.quadraticCurveTo(x + 1, y + 1, x, y + r);
  ctx.quadraticCurveTo(x - 1, y + 1, x - r * .7, y);
  ctx.quadraticCurveTo(x - 1, y - 1, x, y - r);
  ctx.fillStyle = color;
  ctx.fill();
}

function drawReward(ctx, t, evening, theme) {
  const spring = 1 - Math.exp(-5.8 * t) * Math.cos(9 * t);
  const pop = t === 1 ? 1 : spring;
  ctx.lineJoin = 'round';
  ctx.save(); ctx.translate(10, -6);
  if (evening) {
    ctx.beginPath(); ctx.moveTo(50, -110);
    ctx.bezierCurveTo(90, -107, 91, -55, 49, -51);
    ctx.bezierCurveTo(69, -65, 70, -93, 50, -110);
    ctx.fillStyle = theme.light; ctx.fill();
  } else {
    ctx.beginPath(); ctx.arc(57, -80, 29, 0, Math.PI * 2);
    ctx.fillStyle = theme.light; ctx.fill();
    ctx.strokeStyle = theme.light; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
    for (const angle of [-1.82, -1.06, -.32, .4]) {
      ctx.beginPath(); ctx.moveTo(57 + 35 * Math.cos(angle), -80 + 35 * Math.sin(angle));
      ctx.lineTo(57 + 41 * Math.cos(angle), -80 + 41 * Math.sin(angle)); ctx.stroke();
    }
  }
  ctx.restore();
  ctx.save();
  ctx.translate(-4, 26 - 69 * pop);
  ctx.rotate(.13 + (1 - pop) * .33);
  const size = 136 * (.16 + .84 * pop);
  driedFish(ctx, 0, 0, size, true, 1);
  ctx.restore();
  ctx.globalAlpha = Math.min(1, t * 3);
  for (const [x, y, size] of [[-86,-52,8],[-67,-78,4],[78,-20,7],[91,-35,3.5]]) {
    glint(ctx, x, y, size, theme.glint);
  }
  ctx.globalAlpha = 1;
}

function drawCollectButton(ctx, label, pressed) {
  ctx.save();
  if (pressed) { ctx.translate(0, 2); ctx.scale(.97, .96); }
  box(ctx, {x:-BUTTON_WIDTH / 2, y:-23, w:BUTTON_WIDTH, h:46}, pressed ? '#efb878' : '#ffcf92', '#b27846', 7);
  paw(ctx, -36, 0, 25, -.16, pressed ? 1 : 0);
  text(ctx, label, 16, 0, 16, '#5b3029', 'bold', 80, 'center');
  ctx.restore();
}

function drawVisitGift(ctx, {width, height, top, bottom}, gift, elapsed, pressed) {
  const evening = gift.slot % 2 === 1;
  const theme = evening ? EVENING : MORNING;
  const available = height - top - bottom;
  const scale = Math.min(1.15, (width - 24) / 285, available / 430);
  const cx = width / 2, cy = top + available * .49;
  ctx.save();
  ctx.fillStyle = evening ? 'rgba(28, 26, 43, .68)' : 'rgba(45, 32, 26, .65)';
  ctx.fillRect(0, 0, width, height);
  ctx.translate(cx, cy); ctx.scale(scale, scale);
  text(ctx, gift.title, 0, -132, 36, theme.ink, 'bold', 260, 'center');
  const message = gift.message;
  ctx.font = uiFont(16);
  const half = (ctx.measureText(message).width + 26) / 2;
  text(ctx, message, -half, -94, 16, theme.soft);
  driedFish(ctx, half - 11, -94, 22, true);
  ctx.save();
  ctx.translate(0, 42);
  drawReward(ctx, Math.max(0, Math.min(1, elapsed / ENTRANCE_MS)), evening, theme);
  ctx.restore();
  const buttonY = 123;
  ctx.translate(0, buttonY);
  drawCollectButton(ctx, gift.buttons[0].label, pressed);
  if (gift.caption) text(ctx, gift.caption, 0, 46, 13, theme.ink, 'normal', 260, 'center');
  ctx.restore();
  const hitHeight = Math.max(44, 56 * scale);
  return {x:cx - BUTTON_WIDTH * scale / 2, y:cy + buttonY * scale - hitHeight / 2, w:BUTTON_WIDTH * scale, h:hitHeight};
}

module.exports = { drawVisitGift, ENTRANCE_MS };
}
};
const modules = new Map();
function require(name) {
  if (!modules.has(name)) {
    const module = { exports: {} };
    modules.set(name, module);
    factories[name](require, module);
  }
  return modules.get(name).exports;
}
export const { Game } = require('./game');
export const { GameAssets } = require('./assets');
export const { validateCatalog } = require('./catalog');
