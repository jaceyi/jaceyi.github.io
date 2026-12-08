// Change the shell revision when a bundled page, script or image changes.
const SHELL = 'jace-home-shell-20261208-14';
const LIBRARY = 'jace-home-spot-v1';
const CLOUD = '/spot/cloud/';
const R2 = 'https://pub-1146e6c546da450f8ef2ce153c3e1fd3.r2.dev/cloud/';
const CATALOG = CLOUD + 'catalog.json';
const AVATARS = '/lulu/Assets/processed/manifest.json';
const pages = ['/', '/wechat/', '/lulu/', '/spot/', '/rune/', '/tide/', '/dream/'];
const core = [
  ...pages, '/favicon.ico', '/manifest.json',
  '/static/styles/base.css', '/static/styles/index.css', '/static/styles/wechat.css',
  '/static/scripts/leaf.js', '/static/scripts/pwa.js',
  ...['leaf.png', 'long.png', 'home-180.png', 'home-192.png', 'home-512.png',
    'rune-cover.webp', 'tide-cover.webp', 'rq-wx.jpg'].map(file => '/static/images/' + file),
  ...['wechat.ico', 'qq.png', 'github.svg', 'telegram.svg', 'email.png', 'chat.ico', 'react.ico', 'task.svg']
    .map(file => '/static/images/icons/' + file),
  ...['styles.css?v=2249fce37916', 'ui-controls.js', 'audio.js?v=18caa1f5c9ac', 'whale-scene.js?v=1c653ae68804', 'game.js?v=f0f1cd4995f0', 'leaderboard.js', 'result-screenshot.js',
    'vendor/html2canvas.min.js', 'Assets/processed/manifest.js',
    'pool-scene.js?v=e40aaf5fd84b', 'Assets/illustrations/title.webp'].map(file => '/lulu/' + file),
  ...['palm-left', 'palm-right', 'swim-ring', 'sailboat', 'cloud-large', 'cloud-small',
    'sea-surface', 'sun-reflection', 'pool-rim', 'pool-water', 'lulu-blink'].map(name => '/lulu/Assets/illustrations/' + name + '.webp'),
  ...['style.css', 'game.js', 'runtime.js', 'catalog.js', 'icons.js', 'journal.js', 'board.js', 'platform.js']
    .map(file => '/spot/' + file),
  ...['style.css', 'motion.css', 'game.js', 'app.js', 'icon.png'].map(file => '/dream/' + file),
  CATALOG, CLOUD + 'assets/fonts/tabby-soft-round.ttf', CLOUD + 'assets/mark.svg'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    const add = paths => cache.addAll([...new Set(paths)].map(path => new Request(path, { cache: 'reload' })));
    await add([AVATARS]);
    const avatarList = await (await cache.match(AVATARS)).json();
    await add([...core, ...avatarList.assets.map(asset => '/lulu/' + asset.src)]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => (k.startsWith('jace-home-shell-') && k !== SHELL) ||
      k.startsWith('lulu-images-')).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data === 'claim-home-pages') event.waitUntil(self.clients.claim());
});

async function loadCloud(url) {
  const relative = url.pathname.slice(CLOUD.length);
  const remote = R2 + relative + url.search;
  const local = url.pathname + url.search;
  const mime = relative.endsWith('.json') ? 'application/json' : 'image/';
  const cache = relative.endsWith('.json') || url.searchParams.has('refresh') ? 'no-store' : 'default';
  for (const source of [remote, local]) {
    try {
      const response = await fetch(source, { credentials: 'omit', cache,
        signal: AbortSignal.timeout(6500) });
      const type = response.headers.get('content-type') || '';
      if (!response.ok || !type.startsWith(mime)) continue;
      const headers = new Headers({ 'Content-Type': type });
      return new Response(response.body, { headers });
    } catch { /* Try the other copy. */ }
  }
  throw new Error('画卷未下载');
}

async function spotCatalog(url, shell, library) {
  const bundled = await shell.match(CATALOG);
  const saved = await library.match(CATALOG);
  const version = async response => response ? (await response.clone().json()).version : 0;
  const fallback = await version(saved) > await version(bundled) ? saved : bundled;
  if (!self.navigator.onLine && fallback) return fallback;
  try {
    const live = await loadCloud(url);
    const data = await live.clone().json();
    if (!data.chapters?.[0]?.levels?.length || data.version < await version(fallback)) return fallback;
    await library.put(CATALOG, live.clone()).catch(() => {});
    return live;
  } catch { return fallback; }
}

async function handle(request, url) {
  const shell = await caches.open(SHELL);
  if (url.pathname === CATALOG) return spotCatalog(url, shell, await caches.open(LIBRARY));
  if (/^\/spot\/cloud\/(stages\/|assets\/covers\/)/.test(url.pathname)) {
    try {
      return await loadCloud(url);
    } catch {
      // Honor packs saved by earlier versions without adding new images to offline storage.
      return await caches.match(url.pathname, { cacheName: LIBRARY }) || Response.error();
    }
  }
  if (request.mode === 'navigate') {
    if (pages.includes(url.pathname + '/')) return Response.redirect(url.origin + url.pathname + '/' + url.search);
    const path = url.pathname.replace(/\/index\.html$/, '/');
    if (pages.includes(path)) return await shell.match(path) || fetch(request);
  }
  const reload = url.searchParams.has('reload');
  url.searchParams.delete('reload');
  const cached = await shell.match(url.href);
  if (cached) {
    if (reload && url.pathname.startsWith('/lulu/Assets/')) {
      try {
        const fresh = await fetch(request, { cache: 'reload' });
        if (fresh.ok && fresh.headers.get('content-type')?.startsWith('image/')) {
          await shell.put(url.href, fresh.clone());
          return fresh;
        }
      } catch { /* Retry can still use the installed image offline. */ }
    }
    return cached;
  }
  return fetch(request);
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method === 'GET' && url.origin === location.origin) {
    event.respondWith(handle(event.request, url));
  }
});
