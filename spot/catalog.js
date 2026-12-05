import { GameAssets, validateCatalog } from './runtime.js';

const cloudRoot = 'https://pub-1146e6c546da450f8ef2ce153c3e1fd3.r2.dev/cloud/';

// Use the site's asset routes while preserving the original catalog and progress keys.
export const resourceRoot = new URL('./cloud/', import.meta.url).href;
export class BrowserAssets extends GameAssets {
  constructor() {
    super({ fileRoot: resourceRoot, catalogPath: 'catalog.json' });
    this.catalogKey = 'spot:catalog:' + cloudRoot;
    try { this.imageRevision = localStorage.getItem('spot:image-revision'); } catch {}
  }

  readCachedCatalog() {
    try { return validateCatalog(JSON.parse(localStorage.getItem(this.catalogKey))); }
    catch { return null; }
  }

  cacheCatalog(data) {
    try { localStorage.setItem(this.catalogKey, JSON.stringify(data)); } catch {}
  }

  async readCatalog() {
    this.checkedVersion = null;
    this.checkNote = '';
    const url = new URL(this.fileID(this.config.catalogPath));
    url.searchParams.set('check', Date.now());
    const options = { cache: 'no-store', credentials: 'omit' };
    let response;
    if (!navigator.serviceWorker?.controller) {
      try {
        response = await fetch(new URL('catalog.json' + url.search, cloudRoot),
          { ...options, signal: AbortSignal.timeout(4500) });
      } catch { /* The site's bundled copy is available without the CDN. */ }
    }
    this.liveCatalog = Boolean(response?.ok);
    if (!response?.ok) response = await fetch(url, options);
    if (!response.ok) throw new Error('图鉴读取失败 HTTP ' + response.status);
    const raw = await response.text();
    const data = JSON.parse(raw);
    const cached = this.readCachedCatalog();
    if (cached && data.version === cached.version && JSON.stringify(data) !== JSON.stringify(cached)) {
      this.checkNote = '图鉴内容已变更，请递增 version 再上传。';
    } else {
      this.checkedVersion = data.version;
    }
    return { raw };
  }

  async fetchFile(path) {
    const url = new URL(this.fileID(path));
    if (!navigator.serviceWorker?.controller && this.liveCatalog) {
      return new URL(path + (this.imageRevision ? '?refresh=' + this.imageRevision : ''), cloudRoot).href;
    }
    if (this.imageRevision) url.searchParams.set('refresh', this.imageRevision);
    return url.href;
  }

  async clearStageCache() {
    await super.clearStageCache();
    if ('caches' in window && await caches.has('jace-home-spot-v1')) {
      const library = await caches.open('jace-home-spot-v1');
      const images = (await library.keys()).filter(key => new URL(key.url).pathname.startsWith('/spot/cloud/stages/'));
      await Promise.all(images.map(key => library.delete(key)));
    }
    this.imageRevision = String(Date.now());
    try { localStorage.setItem('spot:image-revision', this.imageRevision); } catch {}
  }
}
