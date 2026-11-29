import { GameAssets, validateCatalog } from './runtime.js';

export const resourceRoot = 'https://pub-1146e6c546da450f8ef2ce153c3e1fd3.r2.dev/cloud/';

export class BrowserAssets extends GameAssets {
  constructor() {
    super({ fileRoot: resourceRoot, catalogPath: 'catalog.json' });
    this.catalogKey = 'spot:catalog:' + resourceRoot;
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
    const response = await fetch(url, { cache: 'no-store', credentials: 'omit' });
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
    if (this.imageRevision) url.searchParams.set('refresh', this.imageRevision);
    return url.href;
  }

  async clearStageCache() {
    await super.clearStageCache();
    this.imageRevision = String(Date.now());
    try { localStorage.setItem('spot:image-revision', this.imageRevision); } catch {}
  }
}
