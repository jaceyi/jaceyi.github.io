(function () {
  "use strict";

  const manifest = window.FISH_ASSET_MANIFEST;
  const avatars = new Map(manifest.assets.map(asset => [asset.id, asset.src]));
  const goal = manifest.progressionOrder.at(-1);
  const profileKey = "lulu-profile-v1";
  const scoresKey = "lulu-scores-v1";
  const byId = id => document.getElementById(id);
  const dialog = byId("leaderboard-dialog");
  const list = byId("leaderboard-list");
  const status = byId("leaderboard-status");
  const form = byId("leaderboard-profile-form");
  const edit = byId("leaderboard-profile-edit");
  const nameInput = byId("leaderboard-name");
  const avatarInput = byId("leaderboard-avatar-choice");
  const preview = byId("leaderboard-avatar-preview");

  function read(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? fallback;
    } catch (_) {
      return fallback;
    }
  }

  function validProfile(value) {
    return value && typeof value.name === "string" && value.name.trim() && avatars.has(value.avatar);
  }

  const savedProfile = read(profileKey, null);
  let profile = validProfile(savedProfile) ? savedProfile : { name: "玩家", avatar: goal };

  function readScores() {
    const scores = read(scoresKey, []);
    return Array.isArray(scores)
      ? scores.filter(entry => validProfile(entry) && Number.isSafeInteger(entry.score) && entry.score >= 0)
      : [];
  }

  function record(score) {
    if (!Number.isSafeInteger(score) || score < 0) return "本局成绩无效。";
    const entry = { ...profile, score };
    const scores = [...readScores(), entry].sort((a, b) => b.score - a.score).slice(0, 20);
    const rank = scores.indexOf(entry) + 1;
    if (!rank) return "本局积分未进入本机前 20 名。";
    try {
      localStorage.setItem(scoresKey, JSON.stringify(scores));
      return `本局进入本机排行榜第 ${rank} 名。`;
    } catch (_) {
      return "浏览器未能保存本局成绩。";
    }
  }

  function renderScores() {
    const scores = readScores();
    list.replaceChildren();
    status.textContent = scores.length ? `已记录 ${scores.length} 局成绩` : "完成一局后，成绩会出现在这里。";
    scores.forEach((entry, index) => {
      const row = document.createElement("li");
      row.className = "leaderboard-row";
      const rank = document.createElement("span");
      rank.className = "leaderboard-rank";
      rank.textContent = String(index + 1).padStart(2, "0");
      const avatar = document.createElement("img");
      avatar.src = avatars.get(entry.avatar);
      avatar.alt = "";
      const name = document.createElement("span");
      name.className = "leaderboard-name";
      name.textContent = entry.name;
      const score = document.createElement("strong");
      score.className = "leaderboard-score";
      score.textContent = entry.score.toLocaleString("zh-CN");
      row.append(rank, avatar, name, score);
      list.appendChild(row);
    });
  }

  function renderProfile() {
    byId("leaderboard-profile-name").textContent = profile.name;
    byId("leaderboard-profile-avatar").src = avatars.get(profile.avatar);
    nameInput.value = profile.name;
    avatarInput.value = profile.avatar;
    preview.src = avatars.get(profile.avatar);
    edit.setAttribute("aria-expanded", String(!form.hidden));
  }

  for (const name of manifest.progressionOrder) avatarInput.add(new Option(name, name));
  byId("leaderboard-open").addEventListener("click", () => {
    form.hidden = true;
    renderProfile();
    renderScores();
    dialog.showModal();
  });
  byId("leaderboard-close").addEventListener("click", () => dialog.close());
  byId("leaderboard-refresh").addEventListener("click", renderScores);
  edit.addEventListener("click", () => {
    form.hidden = !form.hidden;
    renderProfile();
    if (!form.hidden) nameInput.focus();
  });
  byId("leaderboard-profile-cancel").addEventListener("click", () => {
    form.hidden = true;
    renderProfile();
  });
  avatarInput.addEventListener("change", () => { preview.src = avatars.get(avatarInput.value); });
  nameInput.addEventListener("input", () => nameInput.setCustomValidity(""));
  form.addEventListener("submit", event => {
    event.preventDefault();
    const name = nameInput.value.trim();
    if (!name) {
      nameInput.setCustomValidity("请输入昵称。");
      nameInput.reportValidity();
      return;
    }
    profile = { name, avatar: avatarInput.value };
    try {
      localStorage.setItem(profileKey, JSON.stringify(profile));
      status.textContent = "名片已保存。";
    } catch (_) {
      status.textContent = "名片仅在本次打开时有效。";
    }
    form.hidden = true;
    renderProfile();
  });

  window.LuluScores = Object.freeze({ record });
})();
