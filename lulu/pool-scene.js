// The distant coast, coping and shallow pool share one horizon. Paint only on resize.
(() => {
  const scene = document.querySelector(".pool-scenery");
  const canvas = scene.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const art = new Image();
  let nextFrame = 0;

  function paint() {
    nextFrame = 0;
    if (!art.naturalWidth || !ctx) return;
    const w = scene.clientWidth, h = scene.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const unit = Math.max(0.29, Math.min(h / 1680, w / 850, 0.66));
    const rim = Math.round(228 * unit);
    const horizon = Math.round(199 * unit);
    scene.style.setProperty("--horizon", horizon + "px");
    scene.style.setProperty("--rim", rim + "px");

    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, "#ecb2b5");
    sky.addColorStop(.58, "#ffc9ab");
    sky.addColorStop(1, "#ffe6aa");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, rim + 1);

    // A feathered patch keeps the original painted cloud and ragged brush edges.
    ctx.drawImage(featheredSample(225, 8, 255, 104, "edges"), w * .28 - 80 * unit, 4 * unit, 255 * unit, 104 * unit);
    ctx.drawImage(featheredSample(650, 73, 176, 54, "edges"), w * .73, horizon * .33, 146 * unit, 45 * unit);

    // Draw the mountain skyline as two irregular, receding ridges. The wavelength
    // is measured in screen pixels so a wider view reveals more coastline.
    for (const [base, amplitude, period, phase, color] of [
      [.97, .16, 57, 1.8, "#aabfc1"], [1, .105, 39, 4.6, "#80abad"]
    ]) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(0, horizon);
      for (let x = 0; x <= w + 2; x += 2) {
        const t = x / (period * unit * 2) + phase;
        const peak = .48 + .22 * Math.sin(t) + .16 * Math.sin(t * 2.43) + .085 * Math.cos(t * 6.4) + .035 * Math.sin(t * 15);
        const cove = Math.min(1, Math.abs(x / w - .42) * 3);
        ctx.lineTo(x, horizon * (base - amplitude * peak * cove));
      }
      ctx.lineTo(w + 2, horizon); ctx.closePath(); ctx.fill();
    }
    const sunX = w * .42;
    const sunRadius = 16 * unit;
    const glow = ctx.createRadialGradient(sunX, horizon, 0, sunX, horizon, 74 * unit);
    glow.addColorStop(0, "#fff1bc"); glow.addColorStop(1, "rgba(255,220,154,0)");
    ctx.fillStyle = glow; ctx.fillRect(sunX - 74 * unit, horizon - 74 * unit, 148 * unit, 74 * unit);
    ctx.fillStyle = "#fff4bd"; ctx.beginPath(); ctx.arc(sunX, horizon, sunRadius, Math.PI, Math.PI * 2); ctx.fill();

    function ribbon(image, y, height, scale) {
      const span = Math.max(1, Math.round(image.width * scale));
      for (let x = 0; x < w; x += span) ctx.drawImage(image, x, y, span, height);
    }
    ribbon(featheredSample(445, 202, 205, 26, "wrap"), horizon, rim - horizon + 1, unit * 1.4);
    // The painted reflection sits directly under the disk rather than repeating across the sea.
    ctx.drawImage(featheredSample(257, 199, 160, 30, "sides"), sunX - 80 * unit, horizon, 160 * unit, rim - horizon);

    const lipHeight = Math.round(51 * unit);
    const waterY = rim + lipHeight;
    // Nine-slice the underwater painting. Corner tiles and flowers scale uniformly;
    // only the quiet open water between them expands with the pool.
    const edge = Math.min(.61, w / 860, (h - waterY) / 650);
    const sx = [0, 340, 642, 941], sy = [468, 660, 1290, 1672];
    const dx = [0, Math.round(340 * edge), w - Math.round(299 * edge), w];
    const dy = [waterY, waterY + Math.round(192 * edge), h - Math.round(382 * edge), h];
    // An odd count joins both end tiles to their matching painted edges.
    function spans(source, destination) {
      const parts = [];
      for (let k = 0; k < 3; k++) {
        const length = destination[k + 1] - destination[k];
        const sample = source[k + 1] - source[k];
        const ratio = length / (sample * edge);
        const count = k === 1 ? Math.max(1, 1 + 2 * Math.round((ratio - 1) / 2)) : 1;
        for (let i = 0; i < count; i++) {
          const start = destination[k] + Math.round(length * i / count);
          const end = destination[k] + Math.round(length * (i + 1) / count);
          const flipped = i % 2 === 1;
          parts.push({ source: source[k], sample, origin: flipped ? end : start, scale: flipped ? -1 : 1, size: end - start });
        }
      }
      return parts;
    }
    const columns = spans(sx, dx);
    for (const row of spans(sy, dy)) {
      for (const col of columns) {
        ctx.save();
        ctx.translate(col.origin, row.origin);
        ctx.scale(col.scale, row.scale);
        ctx.drawImage(art, col.source, row.source, col.sample, row.sample, 0, 0, col.size, row.size);
        ctx.restore();
      }
    }
    // Keep the stone lip, tiled wall and the rippling light below it in registration.
    ribbon(featheredSample(131, 228, 662, 253, "wall"), rim, Math.round(253 * unit), unit);
  }

  const samples = new Map();
  function featheredSample(x, y, w, h, mode) {
    const key = [x, y, w, h, mode].join(",");
    if (samples.has(key)) return samples.get(key);
    const layer = document.createElement("canvas");
    const wrap = mode === "wall" || mode === "wrap";
    const overlap = wrap ? 24 : 0;
    layer.width = w - overlap;
    layer.height = h;
    const c = layer.getContext("2d");
    if (wrap) {
      // Cross-fade the two ends of a brushstroke so neighboring spans need no mirror seam.
      c.drawImage(art, x + w - overlap, y, overlap, h, 0, 0, overlap, h);
      const fade = c.createLinearGradient(0, 0, overlap, 0);
      fade.addColorStop(0, "black"); fade.addColorStop(1, "transparent");
      c.globalCompositeOperation = "destination-in";
      c.fillStyle = fade; c.fillRect(0, 0, overlap, h);
      c.globalCompositeOperation = "destination-over";
    }
    c.drawImage(art, x, y, layer.width, h, 0, 0, layer.width, h);
    c.globalCompositeOperation = "destination-in";
    if (!wrap) {
      const fade = c.createLinearGradient(0, 0, w, 0);
      fade.addColorStop(0, "transparent"); fade.addColorStop(.15, "black");
      fade.addColorStop(.85, "black"); fade.addColorStop(1, "transparent");
      c.fillStyle = fade; c.fillRect(0, 0, w, h);
    }
    if (mode === "edges" || mode === "wall") {
      const fade = c.createLinearGradient(0, 0, 0, h);
      if (mode === "edges") { fade.addColorStop(0, "transparent"); fade.addColorStop(.18, "black"); }
      fade.addColorStop(mode === "wall" ? .5 : .8, "black"); fade.addColorStop(1, "transparent");
      c.fillStyle = fade; c.fillRect(0, 0, layer.width, h);
    }
    samples.set(key, layer);
    return layer;
  }

  function schedule() { if (!nextFrame) nextFrame = requestAnimationFrame(paint); }
  art.addEventListener("load", schedule);
  art.src = "Assets/illustrations/poolside.webp";
  new ResizeObserver(schedule).observe(scene);
})();
