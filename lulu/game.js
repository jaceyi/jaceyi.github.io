(() => {
function startGame(releaseSession) {
  "use strict";

  const manifest = window.FISH_ASSET_MANIFEST;
  const canvas = document.getElementById("game");
  const context = canvas.getContext("2d");
  const W = 420;
  const H = 620;
  const LEFT = 24;
  const RIGHT = 396;
  const FLOOR = 594;
  const DANGER_LINE = 118;
  const OVERFLOW_LIMIT = DANGER_LINE - (FLOOR - DANGER_LINE) * 0.03;
  const GAME_OVER_LINE_GRACE_SECONDS = 3;
  // Align the underside of every starter a short distance above the waterline.
  const SPAWN_BOTTOM = DANGER_LINE - 32;
  const DROP_INTERVAL = 0.35;
  const inventoryKey = "lulu-items-v1";
  const itemNames = { hammer: "重锤", revive: "复活券" };
  const pityLimit = { hammer: 1000, revive: 2000 };
  const pity = { hammer: 0, revive: 0 };
  const inventory = { hammer: 0n, revive: 0n };

  const snapshotKey = "lulu-game-snapshot-v1";
  const storageDialog = document.getElementById("storage-dialog");
  const retrySave = document.getElementById("storage-retry");
  let failedSnapshot = null;
  let sessionActive = true;

  function readLegacy(key) {
    const raw = localStorage.getItem(key);
    try { return JSON.parse(raw); } catch (_) { return null; }
  }

  function readProgress() {
    const raw = localStorage.getItem(snapshotKey);
    const snapshot = raw === null ? null : JSON.parse(raw);
    const stored = snapshot ?? readLegacy(inventoryKey);
    for (const key of Object.keys(itemNames)) {
      const progress = stored?.pity?.[key];
      pity[key] = Number.isSafeInteger(progress) ? Math.max(0, Math.min(pityLimit[key], progress)) : 0;
      const value = stored?.[key];
      inventory[key] = typeof value === "string" && /^\d+$/.test(value) ? BigInt(value) : 0n;
    }
    const run = snapshot ? snapshot.run : readLegacy(RUN_STORAGE_KEY);
    return isSavedRunValid(run) ? run : null;
  }

  function changeItem(key, delta) {
    if (inventory[key] + delta < 0n) return false;
    inventory[key] += delta;
    return true;
  }

  function writeSnapshot(run) {
    if (!sessionActive) return false;
    const encoded = JSON.stringify({ hammer: String(inventory.hammer), revive: String(inventory.revive), pity, run });
    try {
      localStorage.setItem(snapshotKey, encoded);
      failedSnapshot = null;
      if (storageDialog.open) storageDialog.close();
      return true;
    } catch (_) {
      failedSnapshot = encoded;
      queueMicrotask(() => {
        if (failedSnapshot && !storageDialog.open) storageDialog.showModal();
      });
      return false;
    }
  }
  storageDialog.addEventListener("cancel", event => event.preventDefault());
  retrySave.addEventListener("click", () => {
    if (!failedSnapshot) return;
    try {
      localStorage.setItem(snapshotKey, failedSnapshot);
      failedSnapshot = null;
      storageDialog.close();
      lastFrame = 0;
    } catch (_) {
      document.getElementById("storage-message").textContent = "仍无法保存。请释放本机存储空间或允许网站存储，再重试。";
    }
  });

  function awardMergeItem(level) {
    for (const key of Object.keys(pity)) {
      pity[key] = Math.min(pityLimit[key], pity[key] + level);
    }
    let item = null;
    if (pity.revive === pityLimit.revive) item = "revive";
    else if (pity.hammer === pityLimit.hammer) item = "hammer";
    else {
      const roll = Math.random();
      const reviveChance = level * .001;
      const hammerChance = level * .002;
      if (roll < reviveChance) item = "revive";
      else if (roll < reviveChance + hammerChance) item = "hammer";
    }
    return item;
  }

  function grantItem(item, x, y) {
    inventory[item] += 1n;
    pity[item] = 0;
    itemDrops.push({ x, y, item });
  }
  const RUN_STORAGE_KEY = "lulu-active-run-v1";
  const RUN_SAVE_VERSION = 3;
  const COMBO_WINDOW_MS = 350;
  const COMBO_BONUS_RATE = 0.04;
  const IMAGE_LOAD_TIMEOUT_MS = 6000;
  const IMAGE_LOAD_ATTEMPTS = 3;
  const GRAVITY = 1450;
  const BASE_SIZE = 45;
  const CHARACTER_SIZE_SCALE = 1;
  const SIZE_GROWTH_THROUGH_GLM = 1.202;
  const SIZE_GROWTH_THROUGH_CLAUDE = 1.168;
  const SIZE_GROWTH_AFTER_CLAUDE = 1.145;
  const PHYSICS_SUBSTEPS = 3;
  const POSITION_ITERATIONS = 4;
  const MAX_ANGULAR_SPEED = 0.72;
  const STARTER_WEIGHTS = [40, 25, 16, 10, 6, 3];
  const SLEEP_LINEAR_SPEED = 18;
  const SLEEP_ANGULAR_SPEED = 0.08;
  const SLEEP_DELAY = 0.45;
  const MIN_BOUNCE_SPEED = 55; // Ignore soft impacts so settled stacks stay still.
  const BOUNCE_RESTITUTION = 0.38;
  const WALL_RESTITUTION = 0.45;
  const SQUASH_DECAY = 9;
  const SQUASH_MAX = 0.3;
  const FRICTION_COEFFICIENT = 0.26;
  const COLLISION_POLYGON_SCALE = 0.99;
  const COLLISION_SLOP = 3; // Let crowded stacks overlap slightly instead of pushing apart.
  const SLEEP_WAKE_SPEED = MIN_BOUNCE_SPEED;
  const SLEEP_WAKE_PENETRATION = COLLISION_SLOP + 8;
  const MERGE_PROXIMITY_MIN = 4;
  const MERGE_PROXIMITY_MAX = 8;
  const geometryCache = new WeakMap();
  const stageOrder = manifest.progressionOrder;
  const bigFishLevel = stageOrder.indexOf("DeepSeek");
  const finalLevel = stageOrder.length - 1;
  const glmLevel = stageOrder.indexOf("GLM");
  const claudeLevel = stageOrder.indexOf("Claude");
  const sizeMultiplierByLevel = [1];
  for (let level = 1; level < stageOrder.length; level += 1) {
    const growth = level <= glmLevel
      ? SIZE_GROWTH_THROUGH_GLM
      : level <= claudeLevel
        ? SIZE_GROWTH_THROUGH_CLAUDE
        : SIZE_GROWTH_AFTER_CLAUDE;
    sizeMultiplierByLevel.push(sizeMultiplierByLevel[level - 1] * growth);
  }
  const rawAssets = new Map(manifest.assets.map((asset) => [asset.id, asset]));
  const stages = stageOrder.map((id, index) => {
    const asset = rawAssets.get(id);
    const image = new Image();
    image.addEventListener("load", () => draw());
    const polygon = Float32Array.from(asset.collision.polygon.flat());
    return { ...asset, image, polygon, index, loadFailed: false };
  });
  const scoreNode = document.getElementById("score");
  const nextImage = document.getElementById("next-image");
  const nextName = document.getElementById("next-name");
  const dialog = document.getElementById("game-over-dialog");
  const toast = document.getElementById("game-toast");
  const announcer = document.getElementById("announcer");
  const assetLoader = document.getElementById("asset-loader");
  const assetLoadingTitle = document.getElementById("asset-loading-title");
  const assetLoadingMessage = document.getElementById("asset-loading-message");
  const assetLoadingCount = document.getElementById("asset-loading-count");
  const assetProgress = document.getElementById("asset-progress");
  const assetRetryButton = document.getElementById("asset-retry");
  const loaderCharacter = document.querySelector(".asset-loader-character");
  const resultCopy = document.getElementById("result-copy");
  const resultTitle = document.getElementById("result-title");
  const resultScore = document.getElementById("result-score");
  const resultLeaderboardStatus = document.getElementById("result-leaderboard-status");
  const resultAvatar = document.getElementById("result-avatar");
  const recoveryDialog = document.getElementById("run-recovery-dialog");
  const recoverySummary = document.getElementById("run-recovery-summary");
  const recoveryContinue = document.getElementById("run-recovery-continue");
  const recoveryRestart = document.getElementById("run-recovery-restart");
  const touchInstructions = document.getElementById("touch-instructions");
  const achievementDialog = document.getElementById("achievement-dialog");
  const achievementTier = document.getElementById("achievement-tier");
  const achievementTitle = document.getElementById("achievement-title");
  const achievementCopy = document.getElementById("achievement-copy");
  const achievementAvatar = document.getElementById("achievement-avatar");
  const achievementContinue = document.getElementById("achievement-continue");
  const hammerButton = document.getElementById("hammer-button");
  const hammerButtonNote = document.getElementById("hammer-button-note");

  const menuDialog = document.getElementById("menu-dialog");
  const restartDialog = document.getElementById("restart-dialog");
  const scoreDialog = document.getElementById("leaderboard-dialog");
  const reviveButton = document.getElementById("revive-button");
  const itemScene = document.getElementById("item-scene");
  const resultRevive = document.getElementById("result-revive");
  const resultDecline = document.getElementById("result-decline");
  const resultRestart = document.getElementById("dialog-restart");
  const reviveDescription = "自动清除越线角色，留住本局积分。";
  let speechTimer = 0;
  reviveButton.addEventListener("click", () => {
    clearTimeout(speechTimer);
    touchInstructions.textContent = "越线出局后，你可以用一张复活券清场，带着本局积分继续玩哦！";
    touchInstructions.parentElement.classList.add("speaking");
    speechTimer = setTimeout(updateTouchInstructions, 4200);
  });
  // Reserve enough room above the waterline for the tallest droppable character.
  let viewScale = 1;
  let viewLeft = 0;
  let viewTop = 0;
  const spawnAreaTop = SPAWN_BOTTOM - Math.max(...STARTER_WEIGHTS.map((_, level) => metricsFor(level).h)) - 6;

  const devourDialog = document.getElementById("devour-dialog");
  const devourAction = document.getElementById("devour-action");
  const devourRestart = document.getElementById("devour-restart");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  let finale = null;
  let devourFlight = null;
  let pieces = [];
  let particles = [];
  let itemDrops = [];
  let bonusRipples = [];
  let emergingPieceId = null;
  let emergingPieceOpacity = 0;
  const whaleDialog = document.getElementById("whale-scene");
  let score = 0;
  let scoreEarned = 0;
  let scoreSpent = 0;
  let runIntegrityCompromised = false;
  let scoreSubmissionStarted = false;
  let celebratedStagesThisGame = new Set();
  let comboCount = 0;
  let comboBasePoints = 0;
  let comboAwardedBonus = 0;
  let comboLastMergeAt = -Infinity;
  let pendingComboToast = null;
  let pendingResultComboToast = null;
  let hammerTargeting = false;
  let hammerAimY = H * 0.55;
  let currentLevel = randomStarter();
  let nextLevel = randomStarter();
  let highestLevel = Math.max(currentLevel, nextLevel);
  let aimX = W / 2;
  let gameOver = false;
  let roundStarted = false;
  let pendingSavedRun = readProgress();
  let pageIsHidden = document.visibilityState === "hidden";
  let pendingDropId = null;
  let activeTouchGesture = null;
  const boardSpace = canvas.parentElement;
  let lastFrame = 0;
  let simulationTime = 0;
  let lastDropAt = -Infinity;
  let nextPieceId = 1;
  let toastTimer = 0;
  let assetsReady = false;
  let assetLoadRun = 0;
  let loaderImageAttempted = false;
  const loadedStageIds = new Set();

  function isNumberInRange(value, minimum, maximum) {
    return Number.isFinite(value) && value >= minimum && value <= maximum;
  }

  function isSavedRunValid(saved) {
    if (!saved || ![1, 2, RUN_SAVE_VERSION].includes(saved.version) || saved.roundStarted !== true) return false;
    if (!Number.isFinite(saved.savedAt) || saved.savedAt <= 0) return false;
    if (!Number.isSafeInteger(saved.score) || saved.score < 0
      || !Number.isSafeInteger(saved.scoreEarned) || saved.scoreEarned < 0
      || !Number.isSafeInteger(saved.scoreSpent) || saved.scoreSpent < 0
      || saved.score !== saved.scoreEarned - saved.scoreSpent) return false;
    // A v1 save keeps the points actually spent at the former price.
    if (saved.version === 1 && (!Number.isSafeInteger(saved.hammersUsed)
      || saved.hammersUsed < 0 || saved.scoreSpent !== saved.hammersUsed * 2000)) return false;
    if (!Number.isSafeInteger(saved.currentLevel) || saved.currentLevel < 0 || saved.currentLevel >= stages.length
      || !Number.isSafeInteger(saved.nextLevel) || saved.nextLevel < 0 || saved.nextLevel >= stages.length
      || !Number.isSafeInteger(saved.highestLevel) || saved.highestLevel < 0 || saved.highestLevel >= stages.length) return false;
    if (!Number.isFinite(saved.simulationTime) || saved.simulationTime < 0
      || !isNumberInRange(saved.dropCooldownRemaining, 0, DROP_INTERVAL)
      || !isNumberInRange(saved.aimX, LEFT - 100, RIGHT + 100)
      || !isNumberInRange(saved.hammerAimY, 0, H)) return false;
    if (!Number.isSafeInteger(saved.nextPieceId) || saved.nextPieceId < 1
      || !Number.isSafeInteger(saved.comboCount) || saved.comboCount < 0 || saved.comboCount > 100000
      || !Number.isSafeInteger(saved.comboBasePoints) || saved.comboBasePoints < 0
      || !Number.isSafeInteger(saved.comboAwardedBonus) || saved.comboAwardedBonus < 0
      || saved.comboAwardedBonus > Math.floor(saved.comboBasePoints * Math.max(0, saved.comboCount - 1) * (saved.version < 3 ? 0.1 : COMBO_BONUS_RATE))
      || (saved.comboAgeMs !== null && !isNumberInRange(saved.comboAgeMs, 0, Number.MAX_SAFE_INTEGER))) return false;
    if (typeof saved.runIntegrityCompromised !== "boolean" || !Array.isArray(saved.celebratedStageIds)
      || saved.celebratedStageIds.length > stages.length
      || saved.celebratedStageIds.some((id, index, ids) => !stages.some((stage) => stage.id === id) || ids.indexOf(id) !== index)) return false;
    if (!Array.isArray(saved.pieces) || saved.pieces.length > 500) return false;

    if (saved.finale != null && (!Number.isSafeInteger(saved.finale.count) || saved.finale.count < 0
      || !Number.isSafeInteger(saved.finale.bonus) || saved.finale.bonus < 0
      || saved.finale.bonus > saved.scoreEarned || saved.highestLevel !== finalLevel
      || saved.pieces.length > 1 || (saved.pieces.length && saved.pieces[0]?.radiant !== true) || saved.awaitingRevive)) return false;
    const pieceIds = new Set();
    let highestPieceLevel = Math.max(saved.currentLevel, saved.nextLevel);
    for (const piece of saved.pieces) {
      if (!piece || !Number.isSafeInteger(piece.id) || piece.id < 1 || pieceIds.has(piece.id)
        || !Number.isSafeInteger(piece.level) || piece.level < 0 || piece.level >= stages.length
        || (piece.radiant === true && piece.level !== finalLevel)
        || !isNumberInRange(piece.x, LEFT - 300, RIGHT + 300)
        || !isNumberInRange(piece.y, -300, FLOOR + 700)
        || !isNumberInRange(piece.vx, -10000, 10000)
        || !isNumberInRange(piece.vy, -10000, 10000)
        || !isNumberInRange(piece.angle, -Math.PI * 100, Math.PI * 100)
        || !isNumberInRange(piece.angularVelocity, -10, 10)
        || !isNumberInRange(piece.squash, -1, 1)
        || !isNumberInRange(piece.squashAngle, -Math.PI * 100, Math.PI * 100)
        || !isNumberInRange(piece.sleepTimer, 0, 60)
        || !isNumberInRange(piece.dangerTime, 0, 60)
        || !isNumberInRange(piece.mergeLock, 0, 10)
        || !isNumberInRange(piece.bornAt, 0, saved.simulationTime)
        || typeof piece.sleeping !== "boolean"
        || typeof piece.enteredBoard !== "boolean") return false;
      pieceIds.add(piece.id);
      highestPieceLevel = Math.max(highestPieceLevel, piece.level);
    }
    if (saved.nextPieceId <= Math.max(0, ...pieceIds)
      || saved.highestLevel < highestPieceLevel
      || (saved.pendingDropId !== null && (!Number.isSafeInteger(saved.pendingDropId) || !pieceIds.has(saved.pendingDropId)))) return false;
    return true;
  }

  function clearSavedRun() {
    return writeSnapshot(null);
  }

  function saveRunState() {
    if ((gameOver && scoreSubmissionStarted) || !roundStarted) return clearSavedRun();

    const savedAt = Date.now();
    const comboAgeMs = Number.isFinite(comboLastMergeAt)
      ? Math.max(0, simulationTime * 1000 - comboLastMergeAt)
      : null;
    const saved = {
      finale,
      awaitingRevive: gameOver || pendingSavedRun?.awaitingRevive === true,
      version: RUN_SAVE_VERSION,
      savedAt,
      roundStarted,
      pieces: pieces.map((piece) => ({
        id: piece.id,
        level: piece.level,
        radiant: piece.radiant || undefined,
        x: piece.x,
        y: piece.y,
        vx: piece.vx,
        vy: piece.vy,
        angle: piece.angle,
        angularVelocity: piece.angularVelocity,
        squash: piece.squash,
        squashAngle: piece.squashAngle,
        sleepTimer: piece.sleepTimer,
        sleeping: piece.sleeping,
        dangerTime: piece.dangerTime,
        enteredBoard: piece.enteredBoard,
        mergeLock: piece.mergeLock,
        bornAt: piece.bornAt,
      })),
      score,
      scoreEarned,
      scoreSpent,
      runIntegrityCompromised,
      currentLevel,
      nextLevel,
      highestLevel,
      aimX,
      hammerAimY,
      pendingDropId,
      simulationTime,
      dropCooldownRemaining: lastDropAt === -Infinity
        ? 0
        : clamp(DROP_INTERVAL - (simulationTime - lastDropAt), 0, DROP_INTERVAL),
      nextPieceId,
      comboCount,
      comboBasePoints,
      comboAwardedBonus,
      comboAgeMs,
      celebratedStageIds: [...celebratedStagesThisGame],
    };
    return writeSnapshot(saved);
  }

  function restoreSavedRun(saved) {
    pieces = [];
    finale = saved.finale ?? null;
    simulationTime = saved.simulationTime;
    for (const savedPiece of saved.pieces) {
      const piece = addPiece(
        savedPiece.level,
        savedPiece.x,
        savedPiece.y,
        savedPiece.vx,
        savedPiece.vy,
        savedPiece.mergeLock,
        savedPiece.enteredBoard,
        savedPiece.angle,
        savedPiece.angularVelocity,
      );
      if (savedPiece.radiant) sizeRadiant(piece, finale?.bonus);
      piece.id = savedPiece.id;
      piece.squash = savedPiece.squash;
      piece.squashAngle = savedPiece.squashAngle;
      piece.sleepTimer = savedPiece.sleepTimer;
      piece.sleeping = savedPiece.sleeping;
      piece.dangerTime = saved.version < 3 ? 0 : savedPiece.dangerTime;
      piece.bornAt = savedPiece.bornAt;
    }

    score = saved.score;
    scoreEarned = saved.scoreEarned;
    scoreSpent = saved.scoreSpent;
    runIntegrityCompromised = saved.runIntegrityCompromised;
    scoreSubmissionStarted = false;
    currentLevel = saved.currentLevel;
    nextLevel = saved.nextLevel;
    highestLevel = saved.highestLevel;
    aimX = saved.aimX;
    hammerAimY = saved.hammerAimY;
    pendingDropId = saved.pendingDropId;
    nextPieceId = saved.nextPieceId;
    if (finale && !pieces.length) {
      const legacy = addPiece(finalLevel, W / 2, FLOOR, 0, 0, 0, true);
      sizeRadiant(legacy, finale.bonus);
      clampPieceToBin(legacy);
    }
    // Preserve earned points from earlier rules and start a fresh combo.
    comboCount = saved.version < 3 ? 0 : saved.comboCount;
    comboBasePoints = comboCount ? saved.comboBasePoints : 0;
    comboAwardedBonus = comboCount ? saved.comboAwardedBonus : 0;
    const elapsedSinceSave = Math.max(0, Date.now() - saved.savedAt);
    const comboAge = saved.comboAgeMs === null ? Infinity : saved.comboAgeMs + elapsedSinceSave;
    comboLastMergeAt = comboAge <= COMBO_WINDOW_MS && comboCount > 0
      ? simulationTime * 1000 - comboAge
      : -Infinity;
    celebratedStagesThisGame = new Set(saved.celebratedStageIds);
    lastDropAt = simulationTime - (DROP_INTERVAL - saved.dropCooldownRemaining);
    roundStarted = true;
    gameOver = false;
    hammerTargeting = false;
    activeTouchGesture = null;
    particles = [];
    itemDrops = [];
    bonusRipples = [];
    pendingComboToast = null;
    pendingResultComboToast = null;
    toast.hidden = true;
    updateInterface();
    updateTouchInstructions();
  }

  function maybeShowRecoveryDialog() {
    if (!pendingSavedRun || !assetsReady || recoveryDialog.open) return;
    if (finale) {
      pendingSavedRun = null;
      return;
    }
    if (pendingSavedRun.awaitingRevive === true) {
      pendingSavedRun = null;
      finishGame();
      return;
    }
    const topStage = stages[highestLevel].id;
    const pieceLabel = pieces.length === 1 ? "1 只角色" : `${pieces.length} 只角色`;
    recoverySummary.textContent = `本局积分 ${score.toLocaleString("zh-CN")} · 最高阶段 ${topStage} · 棋盘上 ${pieceLabel}`;
    recoveryDialog.showModal();
    recoveryContinue.focus({ preventScroll: true });
    announcer.textContent = "发现上一局的本地存档，可以继续上一局或重新开始。";
  }

  function tierForLevel(level) {
    if (level < 4) return "bronze";
    if (level < 8) return "silver";
    if (level < bigFishLevel) return "gold";
    return "supreme";
  }

  function tierLabel(tier) {
    return ({ bronze: "青铜", silver: "白银", gold: "黄金", supreme: "至尊" })[tier] || "";
  }

  function showAchievement(level) {
    const tier = tierForLevel(level);
    if (tier !== "gold" && tier !== "supreme") return false;
    const stage = stages[level];
    if (celebratedStagesThisGame.has(stage.id)) return false;

    celebratedStagesThisGame.add(stage.id);

    achievementTier.textContent = `${tierLabel(tier)}角色 · 本局首次合成`;
    achievementTitle.textContent = `合成了${stage.id}`;
    achievementAvatar.src = stage.src;
    achievementAvatar.alt = `${stage.id}头像`;
    achievementCopy.textContent = "再合成一位相同的伙伴，就能升到下一阶。";
    announcer.textContent = achievementTitle.textContent;
    if (!achievementDialog.open && typeof achievementDialog.showModal === "function") {
      achievementDialog.showModal();
      achievementContinue.focus({ preventScroll: true });
    }
    return true;
  }

  function runIntegrityIsValid() {
    return !runIntegrityCompromised && Number.isSafeInteger(scoreEarned)
      && Number.isSafeInteger(scoreSpent) && scoreSpent >= 0
      && score === scoreEarned - scoreSpent && score >= 0;
  }

  function updateItemInterface() {
    document.getElementById("revive-button-note").textContent = `×${inventory.revive}`;
    reviveButton.setAttribute("aria-label", `复活券，持有 ${inventory.revive} 张，越线失败时可选择使用`);
    const uses = inventory.hammer;
    hammerButton.dataset.ready = String(uses > 0);
    reviveButton.disabled = Boolean(finale);
    hammerButton.disabled = !assetsReady || gameOver || Boolean(finale);
    hammerButton.setAttribute("aria-pressed", String(hammerTargeting));
    hammerButton.setAttribute("aria-label", hammerTargeting ? "取消重锤"
      : uses ? `使用重锤，可用 ${uses} 次` : "重锤，可通过合成获得");
    hammerButtonNote.textContent = hammerTargeting ? "取消" : `×${uses}`;
  }

  function randomStarter() {
    let roll = Math.random() * 100;
    for (let level = 0; level < STARTER_WEIGHTS.length; level += 1) {
      roll -= STARTER_WEIGHTS[level];
      if (roll < 0) return level;
    }
    return STARTER_WEIGHTS.length - 1;
  }

  function updateAssetProgress(run) {
    if (run !== assetLoadRun) return;
    const total = stages.length;
    const completed = loadedStageIds.size;
    const percent = Math.round((completed / total) * 100);
    assetProgress.style.width = `${percent}%`;
    assetProgress.parentElement.setAttribute("aria-valuenow", String(percent));
    assetLoadingCount.textContent = `加载进度：${percent}%（${completed}/${total}）`;
    assetLoadingTitle.textContent = completed === total ? "准备完成" : "正在准备角色";
  }

  function cacheBustedUrl(source, label) {
    const url = new URL(source, document.baseURI);
    url.searchParams.set("reload", `${Date.now()}-${label}`);
    return url.href;
  }

  function waitForImage(image) {
    if (image.complete) {
      return image.naturalWidth > 0
        ? Promise.resolve()
        : Promise.reject(new Error("图片无法读取"));
    }
    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = window.setTimeout(() => finish(false), IMAGE_LOAD_TIMEOUT_MS);
      const finish = (success) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        image.removeEventListener("load", onLoad);
        image.removeEventListener("error", onError);
        if (success) resolve();
        else reject(new Error("图片加载失败"));
      };
      const onLoad = () => finish(true);
      const onError = () => finish(false);
      image.addEventListener("load", onLoad, { once: true });
      image.addEventListener("error", onError, { once: true });
      if (image.complete) queueMicrotask(() => finish(image.naturalWidth > 0));
    });
  }

  async function loadImageWithRetry(image, source, label, refreshFirst = false) {
    let lastError;
    for (let attempt = 0; attempt < IMAGE_LOAD_ATTEMPTS; attempt += 1) {
      image.src = refreshFirst || attempt > 0
        ? cacheBustedUrl(source, `${label}-${attempt}`)
        : source;
      try {
        await waitForImage(image);
        return;
      } catch (error) {
        lastError = error;
        if (attempt + 1 < IMAGE_LOAD_ATTEMPTS) {
          await new Promise((resolve) => window.setTimeout(resolve, attempt === 0 ? 350 : 900));
        }
      }
    }
    throw lastError || new Error("图片加载失败");
  }

  async function loadStageAssets(retryFailedOnly = false) {
    const run = ++assetLoadRun;
    const targets = retryFailedOnly ? stages.filter((stage) => stage.loadFailed) : stages;
    const failures = [];
    assetsReady = false;
    assetLoader.hidden = false;
    assetRetryButton.hidden = true;
    assetLoadingTitle.textContent = "正在准备角色";
    assetLoadingMessage.textContent = "正在加载角色。";

    const tasks = targets.map(async (stage) => {
      try {
        await loadImageWithRetry(stage.image, stage.src, stage.index, retryFailedOnly);
        stage.loadFailed = false;
        loadedStageIds.add(stage.id);
      } catch (_) {
        stage.loadFailed = true;
        loadedStageIds.delete(stage.id);
        failures.push(`${stage.id} 图片`);
      }
      updateAssetProgress(run);
    });

    if (!loaderImageAttempted) {
      loaderImageAttempted = true;
      loadImageWithRetry(loaderCharacter, loaderCharacter.getAttribute("src"), "loader")
        .catch(() => { loaderCharacter.hidden = true; });
    }

    updateAssetProgress(run);
    await Promise.all(tasks);
    if (run !== assetLoadRun) return;

    if (failures.length) {
      assetLoadingTitle.textContent = "角色图片未加载完整";
      assetLoadingMessage.textContent = `${[...new Set(failures)].join("、")}未能完成，请检查网络后重试。`;
      assetRetryButton.textContent = "重试加载角色图片";
      assetRetryButton.hidden = false;
      assetRetryButton.focus({ preventScroll: true });
      return;
    }

    assetLoadingTitle.textContent = "准备完成";
    assetLoadingMessage.textContent = "角色已到齐。";
    await new Promise((resolve) => window.setTimeout(resolve, 360));
    if (run !== assetLoadRun) return;
    assetLoader.hidden = true;
    assetsReady = true;
    updateItemInterface();
    lastFrame = 0;
    draw();
    maybeShowRecoveryDialog();
  }

  function metricsFor(level) {
    const stage = stages[level];
    const bounds = stage.collision.bounds;
    const characterScale = stage.id === "豆包" ? 0.85 : 1;
    const diameter = BASE_SIZE * 0.75 * CHARACTER_SIZE_SCALE * sizeMultiplierByLevel[level] * characterScale;
    const widestFraction = Math.max(bounds.width, bounds.height);
    const imageSize = diameter / widestFraction;
    return {
      diameter,
      w: imageSize * bounds.width,
      h: imageSize * bounds.height,
      imageSize,
      imageX: stage.collision.cx * imageSize,
      imageY: stage.collision.cy * imageSize,
    };
  }

  function updateInterface() {
    scoreNode.textContent = score.toLocaleString("zh-CN");
    const ready = radiantLulu();
    devourAction.hidden = !ready || Boolean(finale);
    devourRestart.hidden = !finale;
    nextImage.closest(".next-piece").hidden = Boolean(finale);
    reviveButton.closest(".item-dock").hidden = Boolean(finale);
    const upcoming = stages[nextLevel];
    nextImage.src = upcoming.src;
    nextName.textContent = upcoming.id;
    updateItemInterface();
  }

  function addPiece(level, x, y, vx = 0, vy = 0, mergeLock = 0, alreadyEnteredBoard = false, angle = 0, angularVelocity = 0) {
    const metrics = metricsFor(level);
    const piece = {
      id: nextPieceId++,
      level,
      x,
      y,
      vx,
      vy,
      angle,
      angularVelocity,
      w: metrics.w,
      h: metrics.h,
      imageSize: metrics.imageSize,
      imageX: metrics.imageX,
      imageY: metrics.imageY,
      squash: 0,
      squashAngle: 0,
      sleepTimer: 0,
      sleeping: false,
      dangerTime: 0,
      enteredBoard: alreadyEnteredBoard,
      mergeLock,
      bornAt: simulationTime,
    };
    pieces.push(piece);
    return piece;
  }

  function updateTouchInstructions() {
    clearTimeout(speechTimer);
    touchInstructions.parentElement.classList.remove("speaking");
    touchInstructions.textContent = finale ? `炫彩乖露露 · 吞噬 ${finale.count} 个角色，+${finale.bonus} 分` : gameOver ? "本局结束" : hammerTargeting
      ? "点角色砸掉，再点锤子取消" : "拖动选位，松手落下";
  }

  function requestDrop() {
    // Accept the release immediately or discard it; a past tap must never drop a later piece.
    if (finale || pendingDropId !== null || simulationTime - lastDropAt < DROP_INTERVAL) return;
    const metrics = metricsFor(currentLevel);
    const x = clamp(aimX, LEFT + metrics.w / 2, RIGHT - metrics.w / 2);
    const dropped = addPiece(currentLevel, x, SPAWN_BOTTOM - metrics.h / 2);
    roundStarted = true;
    window.LuluAudio.play("drop");
    lastDropAt = simulationTime;
    pendingDropId = dropped.id;
    highestLevel = Math.max(highestLevel, currentLevel);
    currentLevel = nextLevel;
    nextLevel = randomStarter();
    highestLevel = Math.max(highestLevel, currentLevel, nextLevel);
    updateInterface();
    announcer.textContent = `放下了 ${stages[dropped.level].id}。`;
  }

  function pointInPolygon(x, y, vertices) {
    let inside = false;
    const count = vertices.length / 2;
    for (let index = 0, previous = count - 1; index < count; previous = index, index += 1) {
      const currentX = vertices[index * 2];
      const currentY = vertices[index * 2 + 1];
      const previousX = vertices[previous * 2];
      const previousY = vertices[previous * 2 + 1];
      const crosses = (currentY > y) !== (previousY > y)
        && x < ((previousX - currentX) * (y - currentY)) / (previousY - currentY) + currentX;
      if (crosses) inside = !inside;
    }
    return inside;
  }

  function findHammerTarget(x, y) {
    return pieces
      .filter((piece) => {
        const geometry = pieceGeometry(piece);
        const bounds = geometry.bounds;
        return x >= bounds.left && x <= bounds.right
          && y >= bounds.top && y <= bounds.bottom
          && pointInPolygon(x, y, geometry.vertices);
      })
      .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0] || null;
  }

  function beginHammerTargeting() {
    if (!assetsReady || gameOver || finale) return;
    if (hammerTargeting) {
      hammerTargeting = false;
      updateTouchInstructions();
      updateInterface();
      showToast("已取消重锤瞄准，重锤已保留。");
      return;
    }
    if (!runIntegrityIsValid()) {
      runIntegrityCompromised = true;
      showToast("本局数据校验失败，道具已停用。");
      updateInterface();
      return;
    }
    if (inventory.hammer === 0n) {
      showToast("合成角色有机会获得重锤");
      return;
    }
    hammerTargeting = true;
    hammerAimY = clamp(hammerAimY, 24, FLOOR - 12);
    updateTouchInstructions();
    updateInterface();
    announcer.textContent = "轻点角色，命中消耗一把重锤。";
    canvas.focus({ preventScroll: true });
    draw();
  }

  function cancelHammerTargeting(message) {
    if (!hammerTargeting) return;
    hammerTargeting = false;
    updateTouchInstructions();
    updateInterface();
    if (message) showToast(message);
    draw();
  }

  function useHammerAt(x, y) {
    if (!hammerTargeting || gameOver) return;
    if (!runIntegrityIsValid()) {
      runIntegrityCompromised = true;
      cancelHammerTargeting("本局数据校验失败，道具已停用。");
      return;
    }
    if (inventory.hammer === 0n) {
      cancelHammerTargeting("重锤已用完。");
      return;
    }
    const target = findHammerTarget(x, y);
    if (!target) {
      showToast("没有砸中，点角色试试");
      return;
    }

    if (!changeItem("hammer", -1n)) {
      cancelHammerTargeting("重锤已用完。");
      return;
    }
    wakeSupportedPieces(target);
    pieces = pieces.filter((piece) => piece.id !== target.id);
    if (target.id === pendingDropId) pendingDropId = null;
    window.LuluAudio.play("hammer");
    saveRunState();
    hammerTargeting = false;
    updateTouchInstructions();
    updateInterface();
    showToast(`砸掉了 ${stages[target.level].id}`);
    if (!runIntegrityIsValid()) runIntegrityCompromised = true;
    draw();
  }

  function pointerX(event) {
    return clamp((event.clientX - canvas.getBoundingClientRect().left - viewLeft) / viewScale, LEFT + 2, RIGHT - 2);
  }

  function pointerY(event) {
    return clamp((event.clientY - canvas.getBoundingClientRect().top - viewTop) / viewScale, 0, FLOOR);
  }

  function resizeCanvas() {
    const { width, height } = canvas.getBoundingClientRect();
    if (!width || !height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const board = boardSpace.getBoundingClientRect();
    const bounds = canvas.getBoundingClientRect();
    // Keep the 372 × 476 pool at a uniform scale. The layout reserves space for the HUD.
    const bottom = FLOOR + 8;
    viewScale = Math.min(board.width / (RIGHT - LEFT + 16), board.height / (bottom - spawnAreaTop));
    if (viewScale <= 0) return;
    viewLeft = board.left - bounds.left + (board.width - W * viewScale) / 2;
    viewTop = board.bottom - bounds.top - bottom * viewScale;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    context.setTransform(dpr * viewScale, 0, 0, dpr * viewScale, dpr * viewLeft, dpr * viewTop);
    draw();
  }

  window.addEventListener("pointermove", (event) => {
    const tracking = activeTouchGesture?.pointerId === event.pointerId;
    if (!tracking && !(event.pointerType === "mouse" && event.target === canvas && !activeTouchGesture)) return;
    aimX = pointerX(event);
    if (hammerTargeting) hammerAimY = pointerY(event);
  });
  canvas.addEventListener("pointerdown", (event) => {
    if (!event.isPrimary || event.button !== 0 || !assetsReady || isPlayPaused()) return;
    event.preventDefault();
    canvas.focus({ preventScroll: true });
    aimX = pointerX(event);
    if (hammerTargeting) hammerAimY = pointerY(event);
    activeTouchGesture = { pointerId: event.pointerId, usingHammer: hammerTargeting };
    canvas.setPointerCapture(event.pointerId);
  });
  window.addEventListener("pointerup", (event) => {
    const gesture = activeTouchGesture;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    activeTouchGesture = null;
    if (isPlayPaused()) return;
    aimX = pointerX(event);
    if (gesture.usingHammer) {
      hammerAimY = pointerY(event);
      useHammerAt(aimX, hammerAimY);
    } else {
      requestDrop();
    }
  }, true);
  window.addEventListener("pointercancel", (event) => {
    if (activeTouchGesture?.pointerId === event.pointerId) activeTouchGesture = null;
  }, true);
  window.addEventListener("blur", () => { activeTouchGesture = null; });
  document.getElementById("restart-button").addEventListener("click", () => {
    restartDialog.close();
    menuDialog.close();
    restartWithScore();
    canvas.focus({ preventScroll: true });
  });
  dialog.addEventListener("cancel", event => event.preventDefault());
  resultRevive.addEventListener("click", () => {
    if (!gameOver || scoreSubmissionStarted || !changeItem("revive", -1n)) return;
    gameOver = false;
    dialog.close();
    reviveAfterOverflow();
  });
  resultDecline.addEventListener("click", () => {
    if (!gameOver || scoreSubmissionStarted) return;
    finalizeResult();
    resultRestart.focus();
  });
  resultRestart.addEventListener("click", () => {
    if (gameOver) submitFinalScore();
    restart();
    canvas.focus({ preventScroll: true });
  });
  recoveryContinue.addEventListener("click", () => {
    pendingSavedRun = null;
    recoveryDialog.close();
    announcer.textContent = "已继续上一局。";
  });
  function restartWithScore() {
    const message = roundStarted && !gameOver && runIntegrityIsValid() ? window.LuluScores.record(score) : "";
    restart();
    if (message) showToast(message);
  }

  recoveryRestart.addEventListener("click", () => {
    restartWithScore();
    canvas.focus({ preventScroll: true });
  });
  recoveryDialog.addEventListener("close", () => {
    if (pendingSavedRun) {
      pendingSavedRun = null;
      announcer.textContent = "已继续上一局。";
    }
    lastFrame = 0;
    canvas.focus({ preventScroll: true });
  });
  achievementContinue.addEventListener("click", () => {
    if (achievementDialog.open) achievementDialog.close();
  });
  achievementDialog.addEventListener("close", () => {
    if (pendingComboToast) {
      const combo = pendingComboToast;
      pendingComboToast = null;
      if (gameOver) pendingResultComboToast = combo;
      else showComboToast(combo.count, combo.totalBonus, combo.stageName);
    }
    if (gameOver && !dialog.open && typeof dialog.showModal === "function") dialog.showModal();
    else if (!gameOver) canvas.focus({ preventScroll: true });
  });
  dialog.addEventListener("close", () => {
    if (!pendingResultComboToast) return;
    const combo = pendingResultComboToast;
    pendingResultComboToast = null;
    showComboToast(combo.count, combo.totalBonus, combo.stageName);
  });
  function playMergeCelebration(piece) {
    emergingPieceId = piece.id;
    emergingPieceOpacity = 0;
    window.LuluCelebration.play(stages[piece.level].image, () => {
      const rect = canvas.getBoundingClientRect();
      const angle = piece.angle || 0;
      const dx = piece.imageSize / 2 - piece.imageX;
      const dy = piece.imageSize / 2 - piece.imageY;
      return {
        x: rect.left + viewLeft + (piece.x + dx * Math.cos(angle) - dy * Math.sin(angle)) * viewScale,
        y: rect.top + viewTop + (piece.y + dx * Math.sin(angle) + dy * Math.cos(angle)) * viewScale,
        size: piece.imageSize * viewScale,
        angle
      };
    }, opacity => { emergingPieceOpacity = opacity; }, piece.level === finalLevel);
  }

  hammerButton.addEventListener("click", beginHammerTargeting);
  if (window.ResizeObserver) {
    const observer = new ResizeObserver(resizeCanvas);
    observer.observe(canvas);
    observer.observe(boardSpace);
  }
  window.addEventListener("resize", resizeCanvas);
  window.addEventListener("beforeunload", event => {
    if (failedSnapshot && !saveRunState()) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
  window.addEventListener("pagehide", () => {
    saveRunState();
    sessionActive = false;
    releaseSession();
  }, { once: true });
  document.addEventListener("visibilitychange", () => {
    pageIsHidden = document.visibilityState === "hidden";
    activeTouchGesture = null;
    if (pageIsHidden) saveRunState();
    else lastFrame = 0;
  });
  window.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (!assetsReady || isPlayPaused()) return;
    const target = event.target;
    if (target.closest?.("dialog, button, a, select")) return;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target.isContentEditable) return;
    if (hammerTargeting) {
      if (event.key === "Escape") {
        event.preventDefault();
        cancelHammerTargeting("已取消重锤瞄准，重锤已保留。");
      } else if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
        event.preventDefault();
        aimX = clamp(aimX + (event.key === "ArrowLeft" ? -18 : 18), LEFT, RIGHT);
      } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        event.preventDefault();
        hammerAimY = clamp(hammerAimY + (event.key === "ArrowUp" ? -18 : 18), 20, FLOOR - 8);
      } else if (event.code === "Space" || event.key === "Enter") {
        event.preventDefault();
        useHammerAt(aimX, hammerAimY);
      }
      return;
    }
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
      event.preventDefault();
      aimX = clamp(aimX + (event.key === "ArrowLeft" ? -22 : 22), LEFT + 14, RIGHT - 14);
    } else if (event.code === "Space" || event.key === "Enter") {
      event.preventDefault();
      if (!event.repeat) requestDrop();
    }
  });

  function restart() {
    finale = devourFlight = null;
    pendingSavedRun = null;
    clearSavedRun();
    if (recoveryDialog.open) recoveryDialog.close();
    if (achievementDialog.open) achievementDialog.close();
    celebratedStagesThisGame.clear();
    comboCount = 0;
    comboBasePoints = 0;
    comboAwardedBonus = 0;
    comboLastMergeAt = -Infinity;
    pendingComboToast = null;
    pieces = [];
    particles = [];
    itemDrops = [];
    bonusRipples = [];
    score = 0;
    scoreEarned = 0;
    scoreSpent = 0;
    runIntegrityCompromised = false;
    scoreSubmissionStarted = false;
    hammerTargeting = false;
    hammerAimY = H * 0.55;
    currentLevel = randomStarter();
    nextLevel = randomStarter();
    highestLevel = Math.max(currentLevel, nextLevel);
    aimX = W / 2;
    gameOver = false;
    roundStarted = false;
    activeTouchGesture = null;
    pendingDropId = null;
    simulationTime = 0;
    lastDropAt = -Infinity;
    updateInterface();
    toast.hidden = true;
    if (dialog.open) dialog.close();
    resultAvatar.hidden = true;
    resultLeaderboardStatus.hidden = true;
    updateTouchInstructions();
    updateItemInterface();
    announcer.textContent = "新的一局开始";
    draw();
  }

  function integratePiece(piece, dt) {
    piece.mergeLock = Math.max(0, piece.mergeLock - dt);
    piece.squash *= Math.exp(-dt * SQUASH_DECAY);
    if (piece.sleeping) return;
    piece.angularVelocity *= Math.pow(0.92, dt * 60);
    if (Math.abs(piece.angularVelocity) < 0.01) piece.angularVelocity = 0;
    const nextAngle = piece.angle + piece.angularVelocity * dt;
    if (fitsAngleInBin(piece.w, piece.h, nextAngle)) {
      piece.angle = nextAngle;
    } else {
      piece.angle = fitAngleToBin(piece.w, piece.h, piece.angle);
      piece.angularVelocity *= -0.28;
    }
    piece.vy = Math.min(piece.vy + GRAVITY * dt, 1250);
    piece.x += piece.vx * dt;
    piece.y += piece.vy * dt;
      piece.vx *= Math.pow(0.991, dt * 60);
    piece.vy *= Math.pow(0.999, dt * 60);

    let bounds = pieceSilhouetteAabb(piece);
    if (bounds.left < LEFT) {
      piece.x += LEFT - bounds.left;
      const impactSpeed = Math.abs(piece.vx);
      piece.vx = impactSpeed > MIN_BOUNCE_SPEED ? impactSpeed * WALL_RESTITUTION : 0;
      if (impactSpeed > MIN_BOUNCE_SPEED) {
        piece.angularVelocity = clamp(piece.angularVelocity + clamp(piece.vy * 0.00015, -0.04, 0.04), -MAX_ANGULAR_SPEED, MAX_ANGULAR_SPEED);
        squashPiece(piece, 1, 0, impactSpeed);
      }
    } else if (bounds.right > RIGHT) {
      piece.x -= bounds.right - RIGHT;
      const impactSpeed = Math.abs(piece.vx);
      piece.vx = impactSpeed > MIN_BOUNCE_SPEED ? -impactSpeed * WALL_RESTITUTION : 0;
      if (impactSpeed > MIN_BOUNCE_SPEED) {
        piece.angularVelocity = clamp(piece.angularVelocity - clamp(piece.vy * 0.00015, -0.04, 0.04), -MAX_ANGULAR_SPEED, MAX_ANGULAR_SPEED);
        squashPiece(piece, -1, 0, impactSpeed);
      }
    }
    bounds = pieceSilhouetteAabb(piece);
    // Once the previous piece clears the spawn area, the next release can use it.
    if (piece.id === pendingDropId && bounds.top > SPAWN_BOTTOM + 2) pendingDropId = null;
    if (bounds.bottom > FLOOR) {
      piece.y -= bounds.bottom - FLOOR;
      if (piece.id === pendingDropId && piece.vy > 0) pendingDropId = null;
      const impactSpeed = piece.vy;
      let normalImpulsePerMass = Math.max(0, impactSpeed);
      if (impactSpeed > MIN_BOUNCE_SPEED) {
        piece.vy = -piece.vy * WALL_RESTITUTION;
        normalImpulsePerMass += Math.abs(piece.vy);
        squashPiece(piece, 0, -1, impactSpeed);
        const floorContact = averageSupportPoint(pieceGeometry(piece).vertices, 0, 1, true);
        const spinInertia = (piece.w * piece.w + piece.h * piece.h) / 12;
        const floorOffsetX = floorContact.x - piece.x;
        const floorKick = clamp(-impactSpeed * floorOffsetX / spinInertia * piece.w * 0.035, -32, 32);
        const floorSpin = clamp(
          -impactSpeed * floorOffsetX / spinInertia * 0.04,
          -0.18,
          0.18,
        );
        piece.vx += floorKick;
        piece.angularVelocity = clamp(
          piece.angularVelocity + floorSpin + clamp(piece.vx * 0.00025, -0.08, 0.08),
          -MAX_ANGULAR_SPEED,
          MAX_ANGULAR_SPEED,
        );
      } else if (impactSpeed >= 0) {
        piece.vy = 0;
        normalImpulsePerMass = Math.max(normalImpulsePerMass, GRAVITY * dt);
      }
      // Coulomb friction: horizontal speed changes by μ times the floor's normal impulse.
      const maximumFrictionDelta = FRICTION_COEFFICIENT * normalImpulsePerMass;
      piece.vx = Math.abs(piece.vx) <= maximumFrictionDelta
        ? 0
        : piece.vx - Math.sign(piece.vx) * maximumFrictionDelta;
    }
  }

  function update(dt) {
    simulationTime += dt;
    const substep = dt / PHYSICS_SUBSTEPS;
    let merged = false;

    for (let substepIndex = 0; substepIndex < PHYSICS_SUBSTEPS; substepIndex += 1) {
      for (const piece of pieces) integratePiece(piece, substep);

      // Re-project contacts several times per substep. Each pass removes the
      // remaining overlap, which is the position-based part of the solver.
      for (let iteration = 0; iteration < POSITION_ITERATIONS; iteration += 1) {
        for (const [a, b] of collisionCandidates()) {
          const contact = polygonPenetration(pieceGeometry(a).vertices, pieceGeometry(b).vertices, a.id, b.id);
          if (!contact) continue;

          if (!a.radiant && !b.radiant && a.level === b.level && a.mergeLock <= 0 && b.mergeLock <= 0 && simulationTime - a.bornAt > 0.05 && simulationTime - b.bornAt > 0.05) {
            if (a.id === pendingDropId || b.id === pendingDropId) pendingDropId = null;
            mergeCharacters(a, b);
            merged = true;
            break;
          }
          if (a.sleeping && b.sleeping) continue;
          const closingSpeed = -((b.vx - a.vx) * contact.nx + (b.vy - a.vy) * contact.ny);
          if (shouldWakeFromContact(a, closingSpeed, contact)) wakePiece(a);
          if (shouldWakeFromContact(b, closingSpeed, contact)) wakePiece(b);
          if (isPendingDropLanding(a, b)) pendingDropId = null;
          resolveBounce(a, b, contact, iteration === 0);
        }

        for (const piece of pieces) clampPieceToBin(piece);
        if (merged || gameOver) break;
      }
      if (merged || gameOver) break;
    }

    if (isPlayPaused()) return;
    const newlySleepingPieces = [];
    for (const piece of pieces) {
      if (updateSleepState(piece, dt)) newlySleepingPieces.push(piece);
    }

    // Only do near-miss checks when a piece settles, never on every frame.
    for (const piece of newlySleepingPieces) {
      const partner = findNearbyMergePartner(piece);
      if (!partner) continue;
      if (piece.id === pendingDropId || partner.id === pendingDropId) pendingDropId = null;
      mergeCharacters(piece, partner);
      merged = true;
      break;
    }

    if (isPlayPaused()) return;
    for (const piece of pieces) {
      const bounds = pieceSilhouetteAabb(piece);
      if (bounds.bottom > DANGER_LINE + 1) piece.enteredBoard = true;
      if (!piece.enteredBoard || bounds.top >= OVERFLOW_LIMIT) {
        piece.dangerTime = 0;
        continue;
      }

      // Count continuous time above the line regardless of velocity. Brief
      // drops and merge pops clear the timer once they return below the line.
      piece.dangerTime += dt;
      if (piece.dangerTime >= GAME_OVER_LINE_GRACE_SECONDS) {
        if (radiantLulu()) devourBoard();
        else finishGame();
        return;
      }
    }

    bonusRipples = bonusRipples.filter(ripple => simulationTime - ripple.start < 1.15);
    particles = particles.filter((particle) => {
      particle.life -= dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += 120 * dt;
      return particle.life > 0;
    });

  }

  function collisionCandidates() {
    const ordered = pieces
      .map((piece) => ({ piece, bounds: pieceGeometry(piece).bounds }))
      .sort((a, b) => a.bounds.left - b.bounds.left);
    const candidates = [];
    for (let index = 0; index < ordered.length; index += 1) {
      const current = ordered[index];
      for (let nextIndex = index + 1; nextIndex < ordered.length; nextIndex += 1) {
        const next = ordered[nextIndex];
        if (next.bounds.left >= current.bounds.right) break;
        if (next.bounds.top >= current.bounds.bottom || next.bounds.bottom <= current.bounds.top) continue;
        candidates.push([current.piece, next.piece]);
      }
    }
    return candidates;
  }

  function isPendingDropLanding(a, b) {
    const dropped = a.id === pendingDropId ? a : b.id === pendingDropId ? b : null;
    if (!dropped) return false;
    const support = dropped === a ? b : a;
    return dropped.y < support.y && dropped.vy >= support.vy - 12;
  }

  function wakePiece(piece) {
    if (!piece.sleeping) return;
    piece.sleeping = false;
    piece.sleepTimer = 0;
    wakeSupportedPieces(piece);
  }

  function wakeSupportedPieces(support) {
    const supports = [support];
    const visited = new Set([support.id]);

    while (supports.length > 0) {
      const current = supports.pop();
      const currentGeometry = pieceGeometry(current);
      for (const candidate of pieces) {
        if (candidate.sleeping === false || visited.has(candidate.id)) continue;
        const candidateGeometry = pieceGeometry(candidate);
        if (!aabbsWithinDistance(candidateGeometry.bounds, currentGeometry.bounds, COLLISION_SLOP + 2)) continue;
        const contact = polygonPenetration(
          candidateGeometry.vertices,
          currentGeometry.vertices,
          candidate.id,
          current.id,
        );
        if (!contact || contact.ny <= 0.15) continue;

        candidate.sleeping = false;
        candidate.sleepTimer = 0;
        visited.add(candidate.id);
        supports.push(candidate);
      }
    }
  }

  function shouldWakeFromContact(piece, closingSpeed, contact) {
    return piece.sleeping && (
      closingSpeed > SLEEP_WAKE_SPEED ||
      contact.depth > SLEEP_WAKE_PENETRATION
    );
  }

  function updateSleepState(piece, dt) {
    if (piece.sleeping) return false;
    const slowEnough = Math.hypot(piece.vx, piece.vy) <= SLEEP_LINEAR_SPEED &&
      Math.abs(piece.angularVelocity) <= SLEEP_ANGULAR_SPEED;
    piece.sleepTimer = slowEnough ? piece.sleepTimer + dt : 0;
    if (piece.sleepTimer < SLEEP_DELAY) return false;
    if (!hasStableSupport(piece)) {
      piece.sleepTimer = 0;
      return false;
    }
    piece.vx = 0;
    piece.vy = 0;
    piece.angularVelocity = 0;
    piece.sleeping = true;
    return true;
  }

  function hasStableSupport(piece) {
    const bounds = pieceGeometry(piece).bounds;
    if (bounds.bottom >= FLOOR - 0.5) return true;

    let supportNormalX = 0;
    let supportNormalY = 0;
    const vertices = pieceGeometry(piece).vertices;
    for (const support of pieces) {
      if (support.id === piece.id || !support.sleeping) continue;
      const supportGeometry = pieceGeometry(support);
      if (!aabbsWithinDistance(bounds, supportGeometry.bounds, COLLISION_SLOP + 2)) continue;
      const contact = polygonPenetration(vertices, supportGeometry.vertices, piece.id, support.id);
      if (!contact || contact.ny <= 0) continue;
      supportNormalX += contact.nx;
      supportNormalY += contact.ny;
    }

    return supportNormalY > 0.25 &&
      Math.abs(supportNormalX) <= FRICTION_COEFFICIENT * supportNormalY;
  }

  function findNearbyMergePartner(piece) {
    if (piece.level === finalLevel || piece.mergeLock > 0 || simulationTime - piece.bornAt <= 0.05) return null;
    const proximity = clamp(Math.min(piece.w, piece.h) * 0.08, MERGE_PROXIMITY_MIN, MERGE_PROXIMITY_MAX);
    const bounds = pieceGeometry(piece).bounds;

    for (const candidate of pieces) {
      if (candidate.id === piece.id || !candidate.sleeping || candidate.level !== piece.level) continue;
      if (candidate.mergeLock > 0 || simulationTime - candidate.bornAt <= 0.05) continue;
      if (!aabbsWithinDistance(bounds, pieceGeometry(candidate).bounds, proximity)) continue;
      if (polygonsWithinDistance(pieceGeometry(piece).vertices, pieceGeometry(candidate).vertices, proximity)) {
        return candidate;
      }
    }
    return null;
  }

  function aabbsWithinDistance(a, b, distance) {
    const gapX = Math.max(0, a.left - b.right, b.left - a.right);
    const gapY = Math.max(0, a.top - b.bottom, b.top - a.bottom);
    return gapX * gapX + gapY * gapY <= distance * distance;
  }

  function polygonsWithinDistance(verticesA, verticesB, distance) {
    const maximumDistanceSquared = distance * distance;
    return verticesWithinDistanceOfPolygon(verticesA, verticesB, maximumDistanceSquared) ||
      verticesWithinDistanceOfPolygon(verticesB, verticesA, maximumDistanceSquared);
  }

  function verticesWithinDistanceOfPolygon(vertices, polygon, maximumDistanceSquared) {
    const count = polygon.length / 2;
    for (let index = 0; index < vertices.length; index += 2) {
      const x = vertices[index];
      const y = vertices[index + 1];
      for (let edge = 0; edge < count; edge += 1) {
        const next = (edge + 1) % count;
        const ax = polygon[edge * 2];
        const ay = polygon[edge * 2 + 1];
        const edgeX = polygon[next * 2] - ax;
        const edgeY = polygon[next * 2 + 1] - ay;
        const lengthSquared = edgeX * edgeX + edgeY * edgeY;
        const projection = lengthSquared > 1e-8
          ? clamp(((x - ax) * edgeX + (y - ay) * edgeY) / lengthSquared, 0, 1)
          : 0;
        const dx = x - (ax + edgeX * projection);
        const dy = y - (ay + edgeY * projection);
        if (dx * dx + dy * dy <= maximumDistanceSquared) return true;
      }
    }
    return false;
  }

  function pieceGeometry(piece) {
    const angle = piece.angle || 0;
    // Keep impact squash visual only; it must not change collision boundaries.
    const scale = 1;
    const cached = geometryCache.get(piece);
    if (cached && cached.x === piece.x && cached.y === piece.y && cached.angle === angle && cached.scale === scale) {
      return cached.geometry;
    }

    const polygon = stages[piece.level].polygon;
    const cosine = Math.cos(angle);
    const sine = Math.sin(angle);
    const vertices = new Float32Array(polygon.length);
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    for (let index = 0; index < polygon.length; index += 2) {
      const localX = (polygon[index] - 0.5) * piece.w * scale * COLLISION_POLYGON_SCALE;
      const localY = (polygon[index + 1] - 0.5) * piece.h * scale * COLLISION_POLYGON_SCALE;
      const worldX = piece.x + cosine * localX - sine * localY;
      const worldY = piece.y + sine * localX + cosine * localY;
      vertices[index] = worldX;
      vertices[index + 1] = worldY;
      left = Math.min(left, worldX);
      right = Math.max(right, worldX);
      top = Math.min(top, worldY);
      bottom = Math.max(bottom, worldY);
    }
    const geometry = { vertices, bounds: { left, right, top, bottom } };
    geometryCache.set(piece, { x: piece.x, y: piece.y, angle, scale, geometry });
    return geometry;
  }

  function polygonPenetration(verticesA, verticesB, idA, idB) {
    const countA = verticesA.length / 2;
    const countB = verticesB.length / 2;
    let centerAx = 0;
    let centerAy = 0;
    let centerBx = 0;
    let centerBy = 0;
    for (let index = 0; index < countA; index += 1) {
      centerAx += verticesA[index * 2];
      centerAy += verticesA[index * 2 + 1];
    }
    for (let index = 0; index < countB; index += 1) {
      centerBx += verticesB[index * 2];
      centerBy += verticesB[index * 2 + 1];
    }
    centerAx /= countA;
    centerAy /= countA;
    centerBx /= countB;
    centerBy /= countB;
    let minimumOverlap = Infinity;
    let normalX = 0;
    let normalY = 0;

    for (const vertices of [verticesA, verticesB]) {
      const count = vertices.length / 2;
      for (let index = 0; index < count; index += 1) {
        const next = (index + 1) % count;
        const edgeX = vertices[next * 2] - vertices[index * 2];
        const edgeY = vertices[next * 2 + 1] - vertices[index * 2 + 1];
        const edgeLength = Math.hypot(edgeX, edgeY);
        if (edgeLength < 1e-5) continue;
        let axisX = -edgeY / edgeLength;
        let axisY = edgeX / edgeLength;
        let minA = Infinity;
        let maxA = -Infinity;
        let minB = Infinity;
        let maxB = -Infinity;
        for (let vertex = 0; vertex < countA; vertex += 1) {
          const projection = verticesA[vertex * 2] * axisX + verticesA[vertex * 2 + 1] * axisY;
          minA = Math.min(minA, projection);
          maxA = Math.max(maxA, projection);
        }
        for (let vertex = 0; vertex < countB; vertex += 1) {
          const projection = verticesB[vertex * 2] * axisX + verticesB[vertex * 2 + 1] * axisY;
          minB = Math.min(minB, projection);
          maxB = Math.max(maxB, projection);
        }
        const overlap = Math.min(maxA, maxB) - Math.max(minA, minB);
        if (overlap < -0.001) return null;
        if (overlap < minimumOverlap) {
          const direction = (centerBx - centerAx) * axisX + (centerBy - centerAy) * axisY;
          if (direction < -1e-5 || (Math.abs(direction) <= 1e-5 && idA > idB)) {
            axisX = -axisX;
            axisY = -axisY;
          }
          minimumOverlap = Math.max(0, overlap);
          normalX = axisX;
          normalY = axisY;
        }
      }
    }
    return Number.isFinite(minimumOverlap)
      ? { nx: normalX, ny: normalY, depth: minimumOverlap }
      : null;
  }

  function resolveBounce(a, b, contact, applyImpulse = true) {
    const nx = contact.nx;
    const ny = contact.ny;
    const depth = contact.depth - COLLISION_SLOP;
    if (!Number.isFinite(depth)) return;

    // Sleeping pieces and pieces already supported by the floor do not move
    // vertically when another piece presses into them.
    const invMassA = a.sleeping ? 0 : 1 / (a.w * a.h);
    const invMassB = b.sleeping ? 0 : 1 / (b.w * b.h);
    const verticalResponseA = isFloorSupported(a) ? 0 : 1;
    const verticalResponseB = isFloorSupported(b) ? 0 : 1;
    const inverseTotal = invMassA * (nx * nx + verticalResponseA * ny * ny) +
      invMassB * (nx * nx + verticalResponseB * ny * ny);
    if (inverseTotal <= 1e-8) return;

    if (depth > 0) {
      const correction = depth * 0.82 / inverseTotal;
      a.x -= nx * correction * invMassA;
      a.y -= ny * correction * invMassA * verticalResponseA;
      b.x += nx * correction * invMassB;
      b.y += ny * correction * invMassB * verticalResponseB;
    }

    const relativeVelocity = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    if (applyImpulse && relativeVelocity < 0) {
      const closingSpeed = -relativeVelocity;
      const restitution = closingSpeed <= MIN_BOUNCE_SPEED ? 0 : BOUNCE_RESTITUTION;
      const impulse = -(1 + restitution) * relativeVelocity / inverseTotal;
      const tangentVelocityX = (b.vx - a.vx) - relativeVelocity * nx;
      const tangentVelocityY = (b.vy - a.vy) - relativeVelocity * ny;
      const tangentSpeed = Math.hypot(tangentVelocityX, tangentVelocityY);
      const tangentX = tangentSpeed > 0.001 ? tangentVelocityX / tangentSpeed : 0;
      const tangentY = tangentSpeed > 0.001 ? tangentVelocityY / tangentSpeed : 0;
      const frictionInverseTotal = invMassA * (tangentX * tangentX + verticalResponseA * tangentY * tangentY) +
        invMassB * (tangentX * tangentX + verticalResponseB * tangentY * tangentY);
      const frictionImpulse = frictionInverseTotal > 1e-8
        ? clamp(-tangentSpeed / frictionInverseTotal, -impulse * FRICTION_COEFFICIENT, impulse * FRICTION_COEFFICIENT)
        : 0;
      a.vx -= impulse * invMassA * nx;
      a.vy -= impulse * invMassA * ny * verticalResponseA;
      b.vx += impulse * invMassB * nx;
      b.vy += impulse * invMassB * ny * verticalResponseB;
      a.vx -= frictionImpulse * invMassA * tangentX;
      a.vy -= frictionImpulse * invMassA * tangentY * verticalResponseA;
      b.vx += frictionImpulse * invMassB * tangentX;
      b.vy += frictionImpulse * invMassB * tangentY * verticalResponseB;
      if (closingSpeed > MIN_BOUNCE_SPEED) {
        squashPiece(a, -nx, -ny, closingSpeed);
        squashPiece(b, nx, ny, closingSpeed);
      }
      if (closingSpeed > 70) {
        const impactPoint = collisionContactPoint(a, b, nx, ny);
        const inertiaA = (a.w * a.h) * (a.w * a.w + a.h * a.h) / 12;
        const inertiaB = (b.w * b.h) * (b.w * b.w + b.h * b.h) / 12;
        const offsetAX = impactPoint.x - a.x;
        const offsetAY = impactPoint.y - a.y;
        const offsetBX = impactPoint.x - b.x;
        const offsetBY = impactPoint.y - b.y;
        const armA = offsetAX * ny - offsetAY * nx;
        const armB = offsetBX * ny - offsetBY * nx;
        const armATangent = offsetAX * tangentY - offsetAY * tangentX;
        const armBTangent = offsetBX * tangentY - offsetBY * tangentX;
        const impactTangentX = -ny;
        const impactTangentY = nx;
        const impactRadius = Math.max(10, Math.min(a.w, a.h, b.w, b.h) * 0.5);
        const impactOffset = clamp((armA + armB) * 0.5 / impactRadius, -0.5, 0.5);
        const tangentKick = impulse * impactOffset * 0.045;
        a.vx -= tangentKick * impactTangentX * invMassA;
        a.vy -= tangentKick * impactTangentY * invMassA * verticalResponseA;
        b.vx += tangentKick * impactTangentX * invMassB;
        b.vy += tangentKick * impactTangentY * invMassB * verticalResponseB;
        const armAImpactTangent = offsetAX * impactTangentY - offsetAY * impactTangentX;
        const armBImpactTangent = offsetBX * impactTangentY - offsetBY * impactTangentX;
        const spinA = clamp((-impulse * armA - frictionImpulse * armATangent - tangentKick * armAImpactTangent) / inertiaA * 0.26, -0.24, 0.24);
        const spinB = clamp((impulse * armB + frictionImpulse * armBTangent + tangentKick * armBImpactTangent) / inertiaB * 0.26, -0.24, 0.24);
        if (!a.sleeping) a.angularVelocity = clamp(a.angularVelocity + spinA, -MAX_ANGULAR_SPEED, MAX_ANGULAR_SPEED);
        if (!b.sleeping) b.angularVelocity = clamp(b.angularVelocity + spinB, -MAX_ANGULAR_SPEED, MAX_ANGULAR_SPEED);
      }
    }
    clampPieceToBin(a);
    clampPieceToBin(b);
  }

  function averageSupportPoint(vertices, nx, ny, findMaximum) {
    let target = findMaximum ? -Infinity : Infinity;
    for (let index = 0; index < vertices.length; index += 2) {
      const projection = vertices[index] * nx + vertices[index + 1] * ny;
      target = findMaximum ? Math.max(target, projection) : Math.min(target, projection);
    }

    let x = 0;
    let y = 0;
    let count = 0;
    for (let index = 0; index < vertices.length; index += 2) {
      const projection = vertices[index] * nx + vertices[index + 1] * ny;
      if (Math.abs(projection - target) > 1.5) continue;
      x += vertices[index];
      y += vertices[index + 1];
      count += 1;
    }
    return { x: x / count, y: y / count };
  }

  function collisionContactPoint(a, b, nx, ny) {
    const supportA = averageSupportPoint(pieceGeometry(a).vertices, nx, ny, true);
    const supportB = averageSupportPoint(pieceGeometry(b).vertices, nx, ny, false);
    return { x: (supportA.x + supportB.x) / 2, y: (supportA.y + supportB.y) / 2 };
  }

  function isFloorSupported(piece) {
    return piece.vy >= -0.1 && pieceSilhouetteAabb(piece).bottom >= FLOOR - 0.5;
  }

  function squashPiece(piece, nx, ny, speed) {
    const amount = Math.min(SQUASH_MAX, speed / 1500);
    if (amount <= piece.squash) return;
    piece.squash = amount;
    piece.squashAngle = Math.atan2(ny, nx);
  }

  function clampPieceToBin(piece) {
    let bounds = pieceSilhouetteAabb(piece);
    if (bounds.left < LEFT) piece.x += LEFT - bounds.left;
    bounds = pieceSilhouetteAabb(piece);
    if (bounds.right > RIGHT) piece.x -= bounds.right - RIGHT;
    bounds = pieceSilhouetteAabb(piece);
    if (bounds.bottom > FLOOR) piece.y -= bounds.bottom - FLOOR;
  }

  function confineSurvivor(piece) {
    // Keep the luminous outline inside the rails as well as the collision shape.
    const halfWidth = rotatedExtents(piece.w, piece.h, piece.angle).x + piece.imageSize * .018;
    if (halfWidth > (RIGHT - LEFT) / 2) {
      piece.angle = 0;
      piece.angularVelocity = 0;
    }
    const inset = rotatedExtents(piece.w, piece.h, piece.angle).x + piece.imageSize * .018;
    piece.x = clamp(piece.x, LEFT + inset, RIGHT - inset);
    clampPieceToBin(piece);
  }

  function rotatedExtents(width, height, angle, scale = 1) {
    const cosine = Math.abs(Math.cos(angle));
    const sine = Math.abs(Math.sin(angle));
    return {
      x: (cosine * width + sine * height) * scale / 2,
      y: (sine * width + cosine * height) * scale / 2,
    };
  }

  function fitsAngleInBin(width, height, angle, scale = 1) {
    return rotatedExtents(width, height, angle, scale).x * 2 <= RIGHT - LEFT;
  }

  function fitAngleToBin(width, height, angle, scale = 1) {
    if (fitsAngleInBin(width, height, angle, scale)) return angle;
    for (let step = 1; step <= 180; step += 1) {
      const offset = step * Math.PI / 180;
      if (fitsAngleInBin(width, height, angle + offset, scale)) return angle + offset;
      if (fitsAngleInBin(width, height, angle - offset, scale)) return angle - offset;
    }
    return 0;
  }

  function pieceAabb(piece) {
    return pieceGeometry(piece).bounds;
  }

  function pieceSilhouetteAabb(piece) {
    return pieceGeometry(piece).bounds;
  }

  function mergeCharacters(a, b) {
    // A merge removes both supports; wake any sleepers stacked above them
    // before their geometry disappears, including higher pieces in the stack.
    wakeSupportedPieces(a);
    wakeSupportedPieces(b);

    const weightA = a.w * a.h;
    const weightB = b.w * b.h;
    const x = (a.x * weightA + b.x * weightB) / (weightA + weightB);
    const y = (a.y * weightA + b.y * weightB) / (weightA + weightB);
    const vx = (a.vx + b.vx) * 0.25;
    const vy = (a.vy + b.vy) * 0.2 - 90;
    const mergedAngle = a.angle + Math.atan2(Math.sin(b.angle - a.angle), Math.cos(b.angle - a.angle)) * (weightB / (weightA + weightB));
    const angularVelocity = ((a.angularVelocity * weightA + b.angularVelocity * weightB) / (weightA + weightB)) * 0.35;
    const alreadyEnteredBoard = a.enteredBoard || b.enteredBoard;
    pieces = pieces.filter((piece) => piece.id !== a.id && piece.id !== b.id);
    if (a.level === finalLevel) {
      const piece = addPiece(finalLevel, x, y, vx, vy, .25, alreadyEnteredBoard);
      sizeRadiant(piece);
      clampPieceToBin(piece);
      emitMerge(piece.x, piece.y, finalLevel, "炫彩乖露露");
      window.LuluAudio.play("merge", finalLevel);
      announcer.textContent = "合成炫彩乖露露！";
      updateInterface();
      saveRunState();
      return;
    }
    const newLevel = a.level + 1;
    const pointsEarned = (newLevel + 1) * 8;
    const bonus = Math.random() < newLevel * 0.03 ? newLevel * 13 : 0;
    const combo = trackMergeCombo(pointsEarned);
    scoreEarned += pointsEarned + combo.bonusAdded + bonus;
    score = scoreEarned - scoreSpent;
    window.LuluAudio.play("merge", newLevel);
    emitMerge(x, y, newLevel);

    const metrics = metricsFor(newLevel);
    const angle = fitAngleToBin(metrics.w, metrics.h, mergedAngle);
    const extents = rotatedExtents(metrics.w, metrics.h, angle);
    const newX = clamp(x, LEFT + extents.x, RIGHT - extents.x);
    const piece = addPiece(newLevel, newX, y, vx, vy, 0.18, alreadyEnteredBoard, angle, angularVelocity);
    // One item roll per merge, independent of the tidal score roll.
    const item = awardMergeItem(newLevel);
    if (item) {
      grantItem(item, newX, y);
    }
    if (bonus) {
      bonusRipples.push({piece, start: simulationTime, bonus});
      window.LuluAudio.play("bonus");
    }
    highestLevel = Math.max(highestLevel, newLevel);
    updateInterface();
    announcer.textContent = `合成${stages[newLevel].id}${bonus ? `，潮汐奖励加 ${bonus} 分` : ""}`;
    const achievementShown = newLevel < bigFishLevel && showAchievement(newLevel);
    if (newLevel === bigFishLevel || newLevel === finalLevel) {
      playMergeCelebration(piece);
    }
    if (item) {
      announcer.textContent += `，获得${itemNames[item]}一份`;
    }
    saveRunState();
    if (combo.count >= 3) {
      const comboToastState = { count: combo.count, totalBonus: combo.totalBonus, stageName: stages[newLevel].id };
      if (achievementShown && achievementDialog.open) pendingComboToast = comboToastState;
      else showComboToast(comboToastState.count, comboToastState.totalBonus, comboToastState.stageName);
    }
  }

  function trackMergeCombo(pointsEarned) {
    const now = simulationTime * 1000;
    if (now - comboLastMergeAt > COMBO_WINDOW_MS) {
      comboCount = 0;
      comboBasePoints = 0;
      comboAwardedBonus = 0;
    }

    comboCount += 1;
    comboBasePoints += pointsEarned;
    comboLastMergeAt = now;

    if (comboCount < 3) return { count: comboCount, bonusAdded: 0, totalBonus: 0 };

    const totalBonus = Math.floor(comboBasePoints * (comboCount - 1) * COMBO_BONUS_RATE);
    const bonusAdded = totalBonus - comboAwardedBonus;
    comboAwardedBonus = totalBonus;
    return { count: comboCount, bonusAdded, totalBonus };
  }

  function emitMerge(x, y, newLevel, label = stages[newLevel].id) {
    const colors = ["#75aeea", "#68c2e5", "#75cbbb", "#a4c8f5", "#4d8fd5"];
    for (let index = 0; index < 15; index += 1) {
      const angle = (Math.PI * 2 * index) / 15 + Math.random() * 0.16;
      const speed = 70 + Math.random() * 145;
      particles.push({
        x, y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 38,
        life: 0.5 + Math.random() * 0.32,
        maxLife: 0.82,
        color: colors[newLevel % colors.length],
        size: 2 + Math.random() * 3.2,
      });
    }
    showToast(label);
  }

  function showToast(message) {
    toast.textContent = message;
    toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { toast.hidden = true; }, 1100);
  }

  function showComboToast(count, totalBonus, stageName) {
    const bonusRate = Math.round((count - 1) * COMBO_BONUS_RATE * 100);
    toast.textContent = `${count} 连击 · ${stageName}\n奖励 +${totalBonus} 分（+${bonusRate}%）`;
    toast.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { toast.hidden = true; }, 1600);
  }

  function radiantLulu() {
    return pieces.find(piece => piece.radiant);
  }

  function sizeRadiant(piece, bonus) {
    const metrics = metricsFor(finalLevel);
    const base = metrics.w * 1.12;
    const cap = (RIGHT - LEFT) * .92;
    const growth = bonus !== undefined ? .025 + .975 * bonus / (bonus + 18000) : 0;
    const scale = (base + (cap - base) * growth) / metrics.w;
    for (const key of Object.keys(metrics)) piece[key] = metrics[key] * scale;
    piece.radiant = true;
    geometryCache.delete(piece);
  }

  devourAction.addEventListener("click", () => {
    if (!assetsReady || failedSnapshot || !sessionActive) return;
    if (isPlayPaused() || !radiantLulu()) return;
    const { count, bonus } = devourReward();
    document.getElementById("devour-estimate").textContent =
      `当前可吞噬 ${count} 个角色，加 ${bonus.toLocaleString("zh-CN")} 分。`;
    activeTouchGesture = null;
    devourDialog.showModal();
  });
  document.getElementById("devour-confirm").addEventListener("click", () => {
    if (!devourDialog.open) return;
    devourDialog.close();
    if (assetsReady && !isPlayPaused() && radiantLulu()) devourBoard();
  });
  devourRestart.addEventListener("click", () => {
    if (finale && !devourFlight && assetsReady && sessionActive && !failedSnapshot) restartWithScore();
  });

  function devourReward() {
    const source = radiantLulu();
    const prey = pieces.filter(piece => piece !== source);
    const bonus = prey.reduce((sum, piece) => sum + 32 * (piece.level + (piece.radiant ? 2 : 1)) ** 2, 0);
    return { count: prey.length, bonus };
  }

  function devourBoard() {
    finale = devourReward();
    const { bonus } = finale;
    const source = radiantLulu();
    devourFlight = reducedMotion.matches ? null : {
      pieces: pieces.filter(p => p !== source), x: source.x, y: source.y,
      initialSize: source.imageSize, initialAngle: source.angle, start: performance.now()
    };
    pieces = [source];
    sizeRadiant(source, bonus);
    source.vx = source.vy = source.angularVelocity = source.angle = 0;
    wakePiece(source);
    confineSurvivor(source);
    activeTouchGesture = pendingDropId = null;
    hammerTargeting = false;
    particles = [];
    bonusRipples = [];
    scoreEarned += bonus;
    score = scoreEarned - scoreSpent;
    updateInterface();
    updateTouchInstructions();
    announcer.textContent = `炫彩乖露露吞噬全屏！获得 ${bonus} 分。`;
    window.LuluAudio.play("bonus");
    saveRunState();
  }

  const foil = document.createElement("canvas");
  foil.width = foil.height = 544;
  const ink = foil.getContext("2d");
  const tau = Math.PI * 2;
  const spectrum = ["#ffe6a6", "#ff9fce", "#b28aff", "#81c4ff", "#9bf4df", "#ffe6a6"];

  function spectrumRing(ctx, angle, x, y) {
    const gradient = ctx.createConicGradient(angle, x, y);
    spectrum.forEach((color, i) => gradient.addColorStop(i / (spectrum.length - 1), color));
    return gradient;
  }

  // Paint the curved ridges once; animation only scales and rotates the texture.
  function paintWhirlpool(surface, small) {
    const ctx = surface.getContext("2d");
    const size = surface.width;
    const pixels = ctx.createImageData(size, size);
    const colors = [[91, 214, 248], [150, 132, 254], [247, 142, 218],
      [255, 195, 133], [110, 236, 212]];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dx = (2 * x + 1) / size - 1, dy = (2 * y + 1) / size - 1;
        const r = Math.hypot(dx, dy);
        if (r >= 1) continue;
        const angle = Math.atan2(dy, dx);
        const twist = (small ? 2.3 : 4.4) * Math.log1p(3.5 * r);
        const flow = angle + twist + .07 * Math.sin(3 * angle + 5 * r) * r;
        const lane = (flow / tau + 2) * colors.length;
        const wave = lane % 1;
        const crest = .5 - .5 * Math.cos(tau * wave);
        const filament = (.5 + .5 * Math.cos(tau * (wave * 4 + .18 * Math.sin(angle + twist)))) ** 8;
        const depth = Math.min(1, r / .27);
        const light = (.22 + .65 * crest ** 2 + .15 * filament * crest) * depth;
        const edge = .62 + .37 * crest;
        const alpha = clamp((edge - r) / (small ? .065 : .19), 0, 1);
        const rgb = colors[Math.floor(lane) % colors.length];
        const index = (y * size + x) * 4;
        for (let c = 0; c < 3; c++) {
          pixels.data[index + c] = 10 + light * rgb[c] + 30 * crest ** 8 * depth;
        }
        pixels.data[index + 3] = 255 * alpha;
      }
    }
    ctx.putImageData(pixels, 0, 0);
  }

  paintWhirlpool(document.querySelector(".whirlpool-icon"), true);
  let whirlpoolTexture;
  function drawVortex(cx, cy, t) {
    if (!whirlpoolTexture) {
      whirlpoolTexture = document.createElement("canvas");
      whirlpoolTexture.width = whirlpoolTexture.height = 480;
      paintWhirlpool(whirlpoolTexture, false);
    }
    const strength = smoothStep(t / .23) * (1 - smoothStep((t - .66) / .34));
    const radius = (RIGHT - LEFT) * .58 * Math.sin(strength * Math.PI / 2);
    context.save();
    context.translate(cx, cy);
    const shade = context.createRadialGradient(0, 0, 0, 0, 0, H * .65);
    shade.addColorStop(0, "#11273ef0"); shade.addColorStop(.55, "#18455f88"); shade.addColorStop(1, "#164b5900");
    context.globalAlpha = strength;
    context.fillStyle = shade;
    context.fillRect(-W, -H, 2 * W, 2 * H);
    context.scale(1, .88);
    context.rotate(1.6 * t + 3.2 * smoothStep(t));
    context.drawImage(whirlpoolTexture, -radius, -radius, 2 * radius, 2 * radius);
    // Short foam streaks drift along the same curves into the throat.
    context.lineCap = "round";
    for (let i = 0; i < 42; i++) {
      const r = (2 + i * .618034 - t * 1.25) % 1;
      const a = i % 5 * tau / 5 + .58 - 4.4 * Math.log1p(3.5 * r);
      context.globalAlpha = strength * Math.sin(Math.PI * r) * .8;
      context.strokeStyle = "#edffff";
      context.lineWidth = .6 + r;
      context.beginPath();
      context.moveTo(radius * r * Math.cos(a), radius * r * Math.sin(a));
      const tail = r + .021;
      const b = a - 4.4 * Math.log((1 + 3.5 * tail) / (1 + 3.5 * r));
      context.lineTo(radius * tail * Math.cos(b), radius * tail * Math.sin(b));
      context.stroke();
    }
    context.restore();
  }

  function smoothStep(value) {
    const t = clamp(value, 0, 1);
    return t * t * (3 - 2 * t);
  }

  function drawFinale() {
    const source = pieces[0];
    const flight = devourFlight;
    if (!flight) {
      devourRestart.disabled = false;
      drawRadiant(source, source.x, source.y, source.imageSize, source.angle);
      return;
    }
    devourRestart.disabled = true;
    const t = clamp((performance.now() - flight.start) / 2850, 0, 1);
    const { x: cx, y: cy } = flight;
    drawVortex(cx, cy, t);
    let absorbed = 0;
    for (const p of flight.pieces) {
      const dx = p.x - cx, dy = p.y - cy;
      const distance = Math.hypot(dx, dy);
      const reach = Math.min(1, distance / (RIGHT - LEFT));
      const delay = .035 + .16 * reach;
      const u = clamp((t - delay) / (.48 + .12 * reach), 0, 1);
      absorbed += smoothStep((u - .45) / .55);
      if (u === 1) continue;
      // Follow the inward spiral. A short curved wake shares its exact trajectory.
      const heading = Math.atan2(dy, dx);
      const sweep = v => (2.35 + 1.65 * reach) * v * v;
      const position = v => {
        const radius = distance * (1 - smoothStep(v));
        const a = heading + sweep(v);
        return [cx + radius * Math.cos(a), cy + radius * Math.sin(a)];
      };
      const [x, y] = position(u);
      const glint = Math.sin(Math.PI * u);
      context.save();
      context.beginPath();
      for (let n = 0; n <= 6; n++) {
        const [px, py] = position(Math.max(0, u - .105 * (1 - n / 6)));
        if (n) context.lineTo(px, py); else context.moveTo(px, py);
      }
      context.strokeStyle = spectrum[p.level % 5];
      context.lineWidth = 1 + 2.5 * glint;
      context.lineCap = "round";
      context.globalAlpha = .65 * glint;
      context.stroke();
      context.globalAlpha = 1;
      context.translate(x, y);
      const size = 1 - smoothStep(u * .93);
      context.scale(size, size);
      drawAvatar(0, 0, p.level, p, 1 - smoothStep((u - .75) / .25), 0, p.angle + sweep(u) * .65);
      context.restore();
    }
    const growth = flight.pieces.length ? absorbed / flight.pieces.length : smoothStep(t / .75);
    const release = smoothStep(t / .79);
    drawRadiant(source, cx + (source.x - cx) * release, cy + (source.y - cy) * release,
      flight.initialSize + (source.imageSize - flight.initialSize) * growth,
      flight.initialAngle * (1 - release) + source.angle * release);
    if (t === 1) {
      devourFlight = null;
      devourRestart.disabled = false;
    }
  }

  function drawRadiant(piece, x, y, size, angle) {
    const stage = stages[finalLevel];
    if (!stage.image.naturalWidth) return;
    const now = performance.now();
    const phase = reducedMotion.matches ? .6 : now / 1700;
    // Tint the silhouette outline separately so the face keeps its original colors.
    ink.clearRect(0, 0, 544, 544);
    const outline = rewardOutline(stage.image, "#fff");
    const pad = 512 * outlinePadding / outlineSize;
    ink.drawImage(outline, 16 - pad, 16 - pad, 512 + 2 * pad, 512 + 2 * pad);
    ink.globalCompositeOperation = "source-in";
    ink.fillStyle = spectrumRing(ink, phase, 272, 272);
    ink.fillRect(0, 0, 544, 544);
    ink.globalCompositeOperation = "source-over";
    ink.drawImage(stage.image, 16, 16, 512, 512);
    ink.globalCompositeOperation = "source-atop";
    const glowX = 272 + 220 * Math.cos(phase), glowY = 272 + 170 * Math.sin(phase);
    const glint = ink.createRadialGradient(glowX, glowY, 4, glowX, glowY, 180);
    glint.addColorStop(0, "#fffbd94d"); glint.addColorStop(.48, "#ffe1ed20"); glint.addColorStop(1, "#fff0");
    ink.fillStyle = glint; ink.fillRect(0, 0, 544, 544);
    ink.globalCompositeOperation = "source-over";
    context.save();
    context.translate(x, y);
    context.rotate(angle);
    context.shadowBlur = 6;
    context.shadowColor = "#bd97ed";
    const margin = size * 16 / 512;
    context.drawImage(foil, -piece.imageX * size / piece.imageSize - margin,
      -piece.imageY * size / piece.imageSize - margin, size + 2 * margin, size + 2 * margin);
    context.restore();
  }

  function reviveAfterOverflow() {
    activeTouchGesture = null;
    const overflow = new Set(pieces.filter(piece => pieceSilhouetteAabb(piece).top < OVERFLOW_LIMIT));
    for (const piece of overflow) {
      wakeSupportedPieces(piece);
      if (piece.id === pendingDropId) pendingDropId = null;
    }
    pieces = pieces.filter(piece => !overflow.has(piece));
    hammerTargeting = false;
    lastFrame = 0;
    updateInterface();
    updateTouchInstructions();
    saveRunState();
    showToast(`复活券已使用，清除 ${overflow.size} 个越线角色`);
    canvas.focus({ preventScroll: true });
  }

  function finishGame() {
    if (gameOver) return;
    gameOver = true;
    window.LuluAudio.play("end");
    hammerTargeting = false;
    activeTouchGesture = null;
    updateTouchInstructions();
    updateItemInterface();
    resultScore.textContent = score.toLocaleString("zh-CN");
    resultAvatar.src = stages[highestLevel].src;
    resultAvatar.hidden = false;
    resultTitle.textContent = "本局结束";
    resultCopy.textContent = `最高阶段：${stages[highestLevel].id}`;
    const canRevive = inventory.revive > 0n;
    resultRevive.hidden = !canRevive;
    resultDecline.hidden = !canRevive;
    resultRestart.hidden = canRevive;
    resultLeaderboardStatus.hidden = canRevive;
    if (canRevive) {
      resultRevive.textContent = `使用复活券（剩余 ${inventory.revive} 张）`;
      resultCopy.textContent += "。使用一张券可清除所有越线角色，保留积分继续玩。";
      saveRunState();
    } else finalizeResult();
    announcer.textContent = "本局结束。";
    if (!achievementDialog.open && typeof dialog.showModal === "function" && !dialog.open) dialog.showModal();
  }

  function finalizeResult() {
    resultRevive.hidden = resultDecline.hidden = true;
    resultRestart.hidden = resultLeaderboardStatus.hidden = false;
    resultCopy.textContent = `最高阶段：${stages[highestLevel].id}`;
    submitFinalScore();
    clearSavedRun();
  }

  function submitFinalScore() {
    if (scoreSubmissionStarted) return;
    scoreSubmissionStarted = true;
    if (!runIntegrityIsValid()) {
      runIntegrityCompromised = true;
      resultLeaderboardStatus.textContent = "本局数据校验未通过，成绩不会提交本机排行榜。";
      return;
    }
    resultLeaderboardStatus.textContent = window.LuluScores.record(score);
  }

  function drawBackground() {
    // The scenery canvas is static. Draw the collision rails on the gameplay layer.
    context.save();
    context.resetTransform();
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.restore();
    context.save();
    context.lineJoin = "round";
    context.strokeStyle = "rgba(39, 107, 105, .45)";
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(LEFT, DANGER_LINE);
    context.lineTo(LEFT, FLOOR);
    context.lineTo(RIGHT, FLOOR);
    context.lineTo(RIGHT, DANGER_LINE);
    context.stroke();
    context.strokeStyle = "rgba(255, 255, 237, .82)";
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(LEFT - 2, DANGER_LINE);
    context.lineTo(LEFT - 2, FLOOR + 3);
    context.lineTo(RIGHT + 2, FLOOR + 3);
    context.lineTo(RIGHT + 2, DANGER_LINE);
    context.stroke();
    context.strokeStyle = "#558a80";
    context.lineWidth = 1.5;
    context.setLineDash([4, 5]);
    context.beginPath();
    context.moveTo(LEFT, DANGER_LINE);
    context.lineTo(RIGHT, DANGER_LINE);
    context.stroke();
    context.fillStyle = "#355e56";
    context.font = "600 11px system-ui, sans-serif";
    context.textAlign = "right";
    context.fillText("水位线", RIGHT - 2, DANGER_LINE - 7);
    context.restore();
  }

  function drawAvatar(x, y, level, metrics, alpha = 1, squash = 0, angle = 0, squashAngle = 0) {
    const stage = stages[level];
    if (!stage.image.complete || !stage.image.naturalWidth) return;
    context.save();
    context.translate(x, y);
    context.rotate(angle);
    context.globalAlpha = alpha;
    const impactSquash = clamp(squash, 0, SQUASH_MAX);
    if (impactSquash > 0.004) {
      const relativeSquashAngle = squashAngle - angle;
      context.rotate(relativeSquashAngle);
      context.scale(1 - impactSquash, 1 + impactSquash * 0.85);
      context.rotate(-relativeSquashAngle);
    }
    context.shadowColor = "rgb(35 83 133 / 22%)";
    context.shadowBlur = Math.min(8, metrics.diameter * 0.11);
    context.shadowOffsetY = 2;
    context.drawImage(
      stage.image,
      -metrics.imageX,
      -metrics.imageY,
      metrics.imageSize,
      metrics.imageSize,
    );
    context.restore();
  }

  // Build each colored outline once, directly from the sprite's alpha channel.
  const outlineCache = new WeakMap();
  const outlineSize = 192;
  const outlinePadding = 4;
  function rewardOutline(image, color) {
    let colors = outlineCache.get(image);
    if (!colors) {
      colors = new Map();
      outlineCache.set(image, colors);
    }
    if (colors.has(color)) return colors.get(color);
    const outline = document.createElement("canvas");
    outline.width = outline.height = outlineSize + 2 * outlinePadding;
    const ink = outline.getContext("2d");
    for (let i = 0; i < 12; i++) {
      const angle = Math.PI * i / 6;
      ink.drawImage(image, outlinePadding + 3 * Math.cos(angle), outlinePadding + 3 * Math.sin(angle), outlineSize, outlineSize);
    }
    ink.globalCompositeOperation = "destination-out";
    ink.drawImage(image, outlinePadding, outlinePadding, outlineSize, outlineSize);
    ink.globalCompositeOperation = "source-in";
    ink.fillStyle = color;
    ink.fillRect(0, 0, outline.width, outline.height);
    colors.set(color, outline);
    return outline;
  }

  function drawDropPreview() {
    const previewMetrics = metricsFor(currentLevel);
    const aimXClamped = clamp(aimX, LEFT + previewMetrics.w / 2, RIGHT - previewMetrics.w / 2);
    const previewY = SPAWN_BOTTOM - previewMetrics.h / 2;
    const previewBounds = pieceAabb({ level: currentLevel, x: aimXClamped, y: previewY, w: previewMetrics.w, h: previewMetrics.h, angle: 0 });
    context.save();
    context.setLineDash([3, 6]);
    context.strokeStyle = "rgb(45 115 191 / 46%)";
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(aimXClamped, previewBounds.bottom + 3);
    context.lineTo(aimXClamped, Math.min(DANGER_LINE - 4, previewBounds.bottom + 43));
    context.stroke();
    context.restore();
    drawAvatar(aimXClamped, previewY, currentLevel, previewMetrics, pendingDropId === null ? 1 : 0.45, 0, 0);
  }

  function draw() {
    if (!context) return;
    drawBackground();

    if (finale) {
      drawFinale();
      return;
    }
    if (!whaleDialog.open) drawDropPreview();
    pieces.slice().sort((a, b) => a.y - b.y).forEach((piece) => {
      const opacity = whaleDialog.open && piece.id === emergingPieceId ? emergingPieceOpacity : 1;
      if (opacity === 0) return;
      if (piece.radiant) {
        drawRadiant(piece, piece.x, piece.y, piece.imageSize, piece.angle);
        return;
      }
      drawAvatar(piece.x, piece.y, piece.level, piece, opacity, piece.squash, piece.angle, piece.squashAngle);
    });
    if (whaleDialog.open) return;
    for (const particle of particles) {
      context.save();
      context.globalAlpha = Math.min(1, particle.life / particle.maxLife);
      context.fillStyle = particle.color;
      context.beginPath();
      context.arc(particle.x, particle.y, particle.size, 0, Math.PI * 2);
      context.fill();
      context.restore();
    }
    for (const ripple of bonusRipples) {
      const age = simulationTime - ripple.start;
      const x = ripple.piece.x, y = ripple.piece.y;
      const radius = Math.max(ripple.piece.w, ripple.piece.h) * 0.52;
      context.save();
      context.globalAlpha = Math.min(1,(1.15-age)*3);
      for (const lag of [0, 0.18]) {
        const t = age - lag;
        if (t < 0) continue;
        const piece = ripple.piece;
        const outline = rewardOutline(stages[piece.level].image, lag ? "#fff4bd" : "#83eee6");
        const scale = 1.03 + t * .78;
        const unit = piece.imageSize / outlineSize;
        context.save();
        context.translate(x, y);
        context.rotate(piece.angle);
        context.scale(scale, scale);
        context.drawImage(outline, -piece.imageX - outlinePadding * unit, -piece.imageY - outlinePadding * unit,
          outline.width * unit, outline.height * unit);
        context.restore();
      }
      context.font = "bold 16px system-ui, sans-serif";
      context.textAlign = "center"; context.lineWidth = 3.5;
      const label = `潮汐奖励 +${ripple.bonus}`;
      const tx = clamp(x, LEFT+50, RIGHT-50), ty = y-radius-6-age*21;
      context.strokeStyle = "#225b78"; context.strokeText(label,tx,ty);
      context.fillStyle = "#fff6be"; context.fillText(label,tx,ty);
      context.restore();
    }
    if (hammerTargeting) {
      const canHit = Boolean(findHammerTarget(aimX, hammerAimY));
      context.save();
      context.strokeStyle = canHit ? "#c34b4b" : "#2d73bf";
      context.lineWidth = 2;
      context.beginPath();
      context.arc(aimX, hammerAimY, 13, 0, Math.PI * 2);
      context.moveTo(aimX - 19, hammerAimY);
      context.lineTo(aimX - 7, hammerAimY);
      context.moveTo(aimX + 7, hammerAimY);
      context.lineTo(aimX + 19, hammerAimY);
      context.moveTo(aimX, hammerAimY - 19);
      context.lineTo(aimX, hammerAimY - 7);
      context.moveTo(aimX, hammerAimY + 7);
      context.lineTo(aimX, hammerAimY + 19);
      context.stroke();
      context.fillStyle = canHit ? "#a83e3e" : "#2d73bf";
      context.font = "600 11px 'Microsoft YaHei', sans-serif";
      context.textAlign = "left";
      context.fillText(canHit ? "砸击" : "瞄准", aimX + 17, hammerAimY - 12);
      context.restore();
    }
  }

  function clamp(value, minimum, maximum) {
    return Math.max(minimum, Math.min(maximum, value));
  }

  function playItemScene(drop) {
    const target = drop.item === "hammer" ? hammerButton : reviveButton;
    const token = itemScene.querySelector(".item-flight");
    const caption = itemScene.querySelector(".item-caption");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    token.replaceChildren(target.querySelector("svg").cloneNode(true));
    itemScene.dataset.item = drop.item;
    document.getElementById("item-headline").textContent = `获得珍稀道具 · ${itemNames[drop.item]}`;
    document.getElementById("item-description").textContent = drop.item === "hammer"
      ? "点亮重锤，选中一个角色即可砸除。" : reviveDescription;
    itemScene.showModal();
    window.LuluAudio.play("reveal");
    const enterMs = reduced ? 160 : 620;
    const holdMs = 2400;
    const exitMs = reduced ? 220 : 650;
    const duration = enterMs + holdMs + exitMs;
    let elapsed = 0;
    let previous = performance.now();
    function paint(now) {
      if (!itemScene.open) return;
      if (!document.hidden) elapsed += Math.min(64, now - previous);
      previous = now;
      const t = Math.min(elapsed / duration, 1);
      const width = itemScene.clientWidth, height = itemScene.clientHeight;
      const cx = width / 2, cy = height * .46;
      const board = canvas.getBoundingClientRect(), slot = target.getBoundingClientRect();
      const ease = u => u * u * (3 - 2 * u);
      const enter = ease(clamp(elapsed / enterMs, 0, 1));
      const exit = ease(clamp((elapsed - enterMs - holdMs) / exitMs, 0, 1));
      const fromX = board.left + viewLeft + drop.x * viewScale;
      const fromY = board.top + viewTop + drop.y * viewScale;
      const arc = reduced ? 0 : Math.sin(Math.PI * enter) * Math.min(52, height * .08);
      const x = reduced ? cx : cx + (fromX - cx) * (1 - enter) + (slot.left + slot.width / 2 - cx) * exit;
      const y = reduced ? cy : cy + (fromY - cy) * (1 - enter) + (slot.top + slot.height / 2 - cy) * exit - arc;
      const size = reduced ? 1 : .22 + .78 * enter - .7 * exit;
      token.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%) scale(${size})`;
      itemScene.style.setProperty("--shine", enter * (1 - exit));
      caption.style.opacity = ease(clamp((enter - .45) / .55, 0, 1)) * (1 - exit);
      if (t < 1) return requestAnimationFrame(paint);
      itemScene.close();
      if (!reduced) target.animate([{scale:"1.14"}, {scale:"1"}], {duration:240});
    }
    paint(previous);
  }

  function isPlayPaused() {
    return !sessionActive || failedSnapshot !== null || itemScene.open || whaleDialog.open || pageIsHidden || finale || gameOver || pendingSavedRun || recoveryDialog.open || achievementDialog.open
      || devourDialog.open || menuDialog.open || scoreDialog.open || restartDialog.open;
  }

  function frame(timestamp) {
    if (!assetsReady) {
      lastFrame = timestamp;
      requestAnimationFrame(frame);
      return;
    }
    const dt = lastFrame ? Math.min((timestamp - lastFrame) / 1000, 0.032) : 0;
    lastFrame = timestamp;
    if (finale && (!devourFlight || timestamp - devourFlight.start >= 2290) && !pageIsHidden && sessionActive && !failedSnapshot &&
        !menuDialog.open && !restartDialog.open && !scoreDialog.open && !pendingSavedRun) {
      const survivor = pieces[0];
      integratePiece(survivor, dt);
      confineSurvivor(survivor);
      updateSleepState(survivor, dt);
    }
    if (isPlayPaused()) activeTouchGesture = null;
    else if (itemDrops.length) playItemScene(itemDrops.shift());
    else if (dt > 0) update(dt);
    draw();
    requestAnimationFrame(frame);
  }

  if (pendingSavedRun) restoreSavedRun(pendingSavedRun);
  updateInterface();
  updateTouchInstructions();
  resizeCanvas();
  if (pendingSavedRun) maybeShowRecoveryDialog();
  assetRetryButton.addEventListener("click", () => loadStageAssets(true));
  loadStageAssets();
  requestAnimationFrame(frame);
}

// Only the active game owns the shared board and inventory. Waiting pages read
// their initial state after acquiring the lock, including on return from BFCache.
window.addEventListener("pageshow", event => {
  if (event.persisted) location.reload();
});

function showStartupMessage(title, message) {
  document.getElementById("asset-loading-title").textContent = title;
  document.getElementById("asset-loading-message").textContent = message;
  document.getElementById("asset-loading-count").hidden = true;
}

if (navigator.locks) {
  showStartupMessage("正在打开存档", "如果已在另一个页面游玩，请关闭那个游戏页面，这里将自动接续。");
  navigator.locks.request("lulu-active-game", () => new Promise(resolve => {
    document.getElementById("asset-loading-count").hidden = false;
    startGame(resolve);
  })).catch(() => showStartupMessage("无法读取游戏存档", "请检查浏览器的网站存储权限，然后刷新页面。"));
} else {
  showStartupMessage("无法安全打开存档", "请在支持 Web Locks 的浏览器中通过 HTTPS 打开游戏。");
}
})();
