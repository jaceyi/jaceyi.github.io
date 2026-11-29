// Continue the original browser atlas in normal play. Author previews have their own session.
const gamePrefix = 'tabby-wechat-v1:';
const atlasPrefix = 'xunyi-atlas-v2:';
export function browserStorage(preview) {
  let disk;
  try { disk = preview ? window.sessionStorage : window.localStorage; } catch {}
  const memory = new Map();
  const prefix = preview ? 'spot-preview:' : '';
  const keyFor = key => prefix + (key.startsWith(gamePrefix) ? atlasPrefix + key.slice(gamePrefix.length) : key);
  return {
    getStorageSync(key) {
      const name = keyFor(key);
      let raw = memory.get(name);
      if (raw == null) {
        try { raw = disk?.getItem(name); } catch {}
      }
      if (raw && key.startsWith(gamePrefix + 'run:')) {
        const run = JSON.parse(raw);
        if (run && run.maxHp === 9 && !run.healthVersion) return JSON.stringify({ ...run, healthVersion: 2 });
      }
      return raw ?? '';
    },
    setStorageSync(key, value) {
      const name = keyFor(key);
      memory.set(name, value);
      try { disk?.setItem(name, value); } catch {}
    },
    removeStorageSync(key) {
      const name = keyFor(key);
      memory.delete(name);
      try { disk?.removeItem(name); } catch {}
    },
    getStorageInfoSync() {
      const names = new Set(memory.keys());
      try { for (let i = 0; i < disk.length; i++) names.add(disk.key(i)); } catch {}
      return { keys: [...names].filter(k => k && k.startsWith(prefix)).map(k => k.slice(prefix.length))
        .map(k => k.startsWith(atlasPrefix) ? gamePrefix + k.slice(atlasPrefix.length) : k) };
    }
  };
}
