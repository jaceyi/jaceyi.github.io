import { browserStorage } from './journal.js';
import { resourceRoot } from './catalog.js';

export function browserPlatform(preview) {
  const canvas = document.getElementById('game');
  const stage = document.getElementById('stage');
  const notice = document.getElementById('notice');
  let firstCanvas = true, noticeTimer;
  const show = [], hide = [];
  let active = true;
  const visibility = shown => {
    if (active === shown) return;
    active = shown;
    for (const action of shown ? show : hide) action();
  };
  document.addEventListener('visibilitychange', () => visibility(!document.hidden));
  window.addEventListener('pagehide', () => visibility(false));
  window.addEventListener('pageshow', () => visibility(!document.hidden));
  return {
    ...browserStorage(preview),
    createCanvas() {
      if (!firstCanvas) return document.createElement('canvas');
      firstCanvas = false;
      return canvas;
    },
    createImage() {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      return image;
    },
    loadFont: () => 'TabbyRound, sans-serif',
    getWindowInfo: () => ({ windowWidth: stage.clientWidth, windowHeight: stage.clientHeight,
      pixelRatio: window.devicePixelRatio }),
    onWindowResize: fn => new ResizeObserver(fn).observe(stage),
    onShow: fn => show.push(fn),
    onHide: fn => hide.push(fn),
    onNetworkStatusChange(fn) {
      for (const type of ['online', 'offline']) window.addEventListener(type, () => fn({ isConnected: navigator.onLine }));
    },
    showToast({ title, duration = 2200 }) {
      clearTimeout(noticeTimer);
      notice.textContent = title;
      noticeTimer = setTimeout(() => { notice.textContent = ''; }, duration);
    },
    createInnerAudioContext() {
      const audio = new Audio();
      let onError;
      return {
        set src(path) { audio.src = new URL(path, resourceRoot).href; },
        set loop(value) { audio.loop = value; },
        get loop() { return audio.loop; },
        set volume(value) { audio.volume = value; },
        onError(fn) { onError = fn; audio.addEventListener('error', fn); },
        play: () => audio.play().catch(() => onError?.()),
        pause: () => audio.pause(),
        stop() { audio.pause(); audio.currentTime = 0; }
      };
    }
  };
}
