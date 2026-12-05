(() => {
  "use strict";

  const menu = document.getElementById("menu-dialog");
  const restart = document.getElementById("restart-dialog");
  const fullscreen = document.getElementById("fullscreen-toggle");
  document.getElementById("menu-open").addEventListener("click", () => menu.showModal());
  document.getElementById("restart-open").addEventListener("click", () => restart.showModal());
  document.querySelectorAll("[data-close]").forEach(button => {
    button.addEventListener("click", () => button.closest("dialog").close());
  });

  if (document.fullscreenEnabled) {
    fullscreen.hidden = false;
    document.addEventListener("fullscreenchange", () => {
      fullscreen.textContent = document.fullscreenElement ? "退出全屏" : "进入全屏";
    });
    fullscreen.addEventListener("click", async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
        menu.close();
      } catch (_) {
        fullscreen.hidden = true;
      }
    });
  }

})();
