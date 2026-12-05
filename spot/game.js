import { Game } from './runtime.js';
import { BrowserAssets } from './catalog.js';
import { bindControls } from './board.js';
import { browserPlatform } from './platform.js';

const preview = new URLSearchParams(location.search).get('preview') === '1';
const tools = document.getElementById('preview-tools');
const levels = document.getElementById('levels');
const edition = document.getElementById('edition');
const actions = document.getElementById('actions');
tools.hidden = !preview;
globalThis.wx = browserPlatform(preview);
globalThis.GameGlobal = {};

class WebGame extends Game {
  loop(now) {
    super.loop(now);
    const homeLink = this.screen === 'home' && !this.modal && !preview;
    if (this.homeLink !== homeLink) {
      this.homeLink = homeLink;
      document.body.classList.toggle('at-game-home', homeLink);
    }
    const offset = this.listLayer?.offset;
    if (!this.active || (this.hits === this.lastActions && offset === this.lastOffset)) return;
    this.lastActions = this.hits;
    this.lastOffset = offset;
    // Expose the canvas controls to Tab/Enter without intercepting board gestures.
    while (actions.children.length > this.hits.length) actions.lastElementChild.remove();
    this.hits.forEach((hit, i) => {
      const button = actions.children[i] || actions.appendChild(document.createElement('button'));
      const top = Math.max(hit.clip?.y ?? 0, hit.y);
      button.setAttribute('aria-label', hit.label);
      Object.assign(button.style, { left: hit.x + 'px', top: top + 'px', width: hit.w + 'px',
        height: Math.max(0, hit.y + hit.h - top) + 'px' });
      button.onclick = () => { this.sound.play('button'); hit.action(); };
    });
  }

  applyCatalog(catalog) {
    const first = !this.catalogVersion;
    super.applyCatalog(catalog);
    if (preview) {
      // Skip only the entry gate, leaving first-clear rewards, hit tests and timers intact.
      this.journal.unlocked = () => true;
      const placeholder = new Option('选择要验证的关卡', '');
      placeholder.disabled = true;
      levels.replaceChildren(placeholder);
      for (const chapter of catalog.chapters) {
        const group = document.createElement('optgroup');
        group.label = chapter.name;
        for (const level of chapter.levels) group.append(new Option(level.number + ' · ' + level.name, level.id));
        levels.append(group);
      }
      levels.disabled = false;
      levels.value = this.level?.id || '';
      edition.textContent = 'v' + catalog.version;
    }
    if (first) this.readRoute(true);
  }

  startCatalog() {
    const request = super.startCatalog();
    request.then(() => {
      if (this.pendingRoute) this.readRoute();
      if (!preview) return;
      const version = this.catalogVersion ? 'v' + this.catalogVersion : '';
      edition.textContent = this.assets.checkedVersion === this.catalogVersion && this.catalogVersion
        ? version : version + (version ? ' · ' : '') + '图鉴未更新';
      edition.title = this.assets.checkNote || '';
    });
    return request;
  }

  setRoute(route, title) {
    this.pendingRoute = false;
    document.title = title ? title + ' · 橘猫陪你找不同' : '橘猫陪你找不同 · 场景图鉴';
    if (location.hash.slice(1) !== route) {
      const url = location.pathname + location.search + (route ? '#' + route : '');
      history[this.readingRoute ? 'replaceState' : 'pushState'](null, '', url);
    }
    if (preview) levels.value = this.level?.id || '';
  }

  home() { super.home(); this.setRoute(''); }
  scene(chapter) {
    super.scene(chapter);
    if (this.screen === 'scene') this.setRoute('scene/' + this.chapter.id, this.chapter.name);
  }

  openLevel(level, restart) {
    const result = super.openLevel(level, restart);
    if (this.screen === 'game' && this.level === level) this.setRoute('play/' + level.id, level.name);
    return result;
  }

  showHintDialog() {
    if (!preview) return super.showHintDialog();
    const { run, level } = this;
    const previous = run.hinted ?? -1;
    for (let step = 1; step <= level.spots.length; step++) {
      const index = (previous + step) % level.spots.length;
      if (run.found.includes(index)) continue;
      const spot = level.spots[index];
      run.hinted = index;
      this.panGuide = null;
      this.board.focus(spot);
      this.save();
      this.sound.play('hint');
      this.notify('喵，看看「' + spot.label + '」！', true);
      return;
    }
  }

  readRoute(waitForEdition = false) {
    if (!this.chapters) return;
    const [section, id] = location.hash.slice(1).split('/');
    this.readingRoute = true;
    try {
      const level = section === 'play' && this.levels.find(item => item.id === id);
      const chapter = this.chapters.find(item => item.id === (level?.chapter || id));
      if (waitForEdition && ((section === 'play' && !level) || (section === 'scene' && !chapter))) {
        this.pendingRoute = true;
        return;
      }
      if (level && this.journal.unlocked(level)) this.openLevel(level);
      else if (chapter && (section === 'scene' || level)) this.scene(chapter);
      else this.home();
    } finally { this.readingRoute = false; }
  }
}

// Load the same typeface before the game caches its first painted page.
await document.fonts.load('16px TabbyRound').catch(() => {});
const game = new WebGame(Date.now, { assets: new BrowserAssets(), bindControls });
levels.addEventListener('change', () => {
  const level = game.levels.find(item => item.id === levels.value);
  if (level) game.openLevel(level, true);
});
window.addEventListener('hashchange', () => game.readRoute());
window.addEventListener('keydown', event => {
  if (event.target === levels || game.modal || !['home', 'scene'].includes(game.screen)) return;
  const delta = { PageDown: game.height * .8, PageUp: -game.height * .8, ArrowDown: 50, ArrowUp: -50 }[event.key];
  if (delta) { event.preventDefault(); game.setScroll(game.scroll + delta); }
});
