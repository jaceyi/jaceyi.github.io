(() => {
  'use strict';
  const worker = navigator.serviceWorker;
  if (!worker || !window.isSecureContext) return;
  const install = document.querySelector('#install-site');
  const help = document.querySelector('#install-help');
  const standalone = matchMedia('(display-mode: standalone)');
  if (install && !standalone.matches && !navigator.standalone) {
    let prompt;
    install.hidden = false;
    window.addEventListener('beforeinstallprompt', event => {
      event.preventDefault();
      prompt = event;
    });
    window.addEventListener('appinstalled', () => { install.hidden = true; help.hidden = true; });
    install.addEventListener('click', async () => {
      if (prompt) {
        const pending = prompt;
        prompt = null;
        await pending.prompt();
        await pending.userChoice;
      } else {
        help.hidden = false;
        help.textContent = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
          (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
          ? '点浏览器的分享按钮，选择「添加到主屏幕」。'
          : '在浏览器菜单中选择「安装应用」或「添加到主屏幕」。';
      }
    });
  }

  async function register() {
    const registration = await worker.register('/sw.js', { scope: '/', updateViaCache: 'none' });
    if (!registration.active || registration.active.state !== 'activated') {
      const next = registration.installing || registration.waiting || registration.active;
      if (!next) throw new Error('离线服务未启动');
      await new Promise((resolve, reject) => {
        const changed = () => {
          if (next.state === 'activated') resolve();
          if (next.state === 'redundant') reject(new Error('离线资源下载失败'));
        };
        next.addEventListener('statechange', changed);
        changed();
      });
    }
    // Older versions of the merge game installed a worker that only covered /lulu/.
    const old = (await worker.getRegistrations()).find(item =>
      item.scope === location.origin + '/lulu/' && item.active?.scriptURL === location.origin + '/lulu/service-worker.js');
    if (old) {
      await old.unregister();
      registration.active.postMessage('claim-home-pages');
    }
  }
  register().catch(() => {
    if (install && !install.hidden) {
      help.textContent = '离线资源尚未准备好，请联网刷新后再试。';
      help.hidden = false;
    }
  });
})();
