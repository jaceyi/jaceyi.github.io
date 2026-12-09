(() => {
  "use strict";
  const dialog = document.getElementById("whale-scene");
  const canvas = dialog.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  const caption = dialog.querySelector("h2");
  const tau = Math.PI * 2;
  const lerp = (a, b, t) => a + (b - a) * t;
  function ease(start, end, t) {
    const u = Math.min(1, Math.max(0, (t - start) / (end - start)));
    return u * u * (3 - 2 * u);
  }

  // Eye contours are in the original 512 × 512 DeepSeek portrait's coordinates.
  const whaleEyes = [
    {
      mask: new Path2D("M180 318 Q188 316 191 312 L198 301 L198 299 L202 299 L212 291 L210 288 Q222 291 226 286 L226 282 L230 285 Q248 281 259 295 Q265 302 265 315 Q266 335 255 344 Q244 351 227 347 Q210 348 199 335 Q195 326 189 321 Z"),
      lashes: new Path2D("M191 322 Q207 319 222 322 Q241 327 258 315 Q247 328 229 327 Q210 322 198 325 Z"),
      fringe: new Path2D("M179 278 H222 Q217 287 201 300 L202 290 Q195 305 187 315 L189 324 L179 319 Z"),
      cheekX: 225, cheekY: 358, fold: 323
    },
    {
      mask: new Path2D("M320 304 Q320 288 333 278 Q340 274 346 274 L350 271 L350 274 Q356 275 360 269 L360 274 L370 280 L373 278 L371 283 Q376 290 378 296 L386 297 L379 302 Q375 306 372 316 Q369 333 351 336 Q333 341 324 334 Q318 326 320 304 Z"),
      lashes: new Path2D("M322 312 Q340 319 355 309 Q368 302 377 300 L371 306 Q361 307 353 314 Q335 322 322 312 Z"),
      fringe: new Path2D("M356 260 H389 V320 H374 Q381 301 377 294 Q372 281 366 275 L368 281 Q361 277 356 260 Z"),
      cheekX: 360, cheekY: 346, fold: 312
    }
  ];

  const luluBlinkFrames = new Image();
  luluBlinkFrames.src = "Assets/illustrations/lulu-blink.webp";

  // The 5 × 5 atlas follows the original lashes from open to closed.
  const luluBlinkStart = 1.53;
  const luluEyesShut = .10;
  function drawLuluBlink(avatar, size, elapsed) {
    ctx.drawImage(avatar, -size / 2, -size / 2, size, size);
    if (elapsed < 0 || elapsed >= .30 || !luluBlinkFrames.naturalWidth) return;
    const closed = ease(0, luluEyesShut, elapsed) * (1 - ease(.18, .30, elapsed));
    const frame = Math.round(closed * 24);
    const frameWidth = luluBlinkFrames.naturalWidth / 5;
    const frameHeight = luluBlinkFrames.naturalHeight / 5;
    const sourceX = (frame % 5) * frameWidth;
    const sourceY = Math.floor(frame / 5) * frameHeight;
    const scale = size / 512;
    ctx.drawImage(luluBlinkFrames, sourceX, sourceY, frameWidth, frameHeight,
      (150 - 256) * scale, (233 - 256) * scale, frameWidth * scale, frameHeight * scale);
  }

  function drawBlink(avatar, size, closed) {
    ctx.drawImage(avatar, -size / 2, -size / 2, size, size);
    if (closed <= 0) return;
    ctx.save();
    ctx.translate(-size / 2, -size / 2);
    ctx.scale(size / 512, size / 512);
    for (const eye of whaleEyes) {
      ctx.save();
      ctx.clip(eye.mask);
      const skin = ctx.createRadialGradient(eye.cheekX, eye.cheekY, 0, eye.cheekX, eye.cheekY, 28);
      skin.addColorStop(0, "#f9b7a9");
      skin.addColorStop(1, "#feece0");
      ctx.fillStyle = skin;
      ctx.fill(eye.mask);
      if (eye.fringe) {
        ctx.fillStyle = "#394d85";
        ctx.fill(eye.fringe);
      }
      if (closed < 1) {
        ctx.save();
        ctx.translate(0, eye.fold);
        ctx.scale(1, 1 - closed);
        ctx.translate(0, -eye.fold);
        ctx.clip(eye.mask);
        ctx.drawImage(avatar, 0, 0, 512, 512);
        ctx.restore();
      }
      ctx.globalAlpha *= ease(.56, .98, closed);
      ctx.fillStyle = "#392135";
      ctx.fill(eye.lashes);
      ctx.restore();
    }
    ctx.restore();
  }

  // Droplets strike the glass in quick succession, then creep downward.
  function drawLensDrops(w, h, t) {
    if (t <= 0 || t > 1.22) return;
    const scale = Math.min(w, h) / 460;
    for (let i = 0; i < 28; i++) {
      const age = t - (i % 9) * .031;
      if (age <= 0) continue;
      const size = (4 + (i * 11) % 14) * Math.min(1.55, scale) * ease(0, .10, age);
      const x = ((i * .618 + .08) % 1) * w;
      const y = ((i * .414 + .17) % 1) * h + age * age * size * 1.4;
      ctx.save();
      ctx.globalAlpha = 1 - ease(.20, .97, age);
      ctx.translate(x, y);
      ctx.rotate(Math.sin(i * 11) * .45);
      ctx.scale(size, size);
      const glass = ctx.createLinearGradient(0, -1, 0, 1);
      glass.addColorStop(0, "rgba(231,255,255,.60)");
      glass.addColorStop(.42, "rgba(123,217,235,.12)");
      glass.addColorStop(1, "rgba(35,124,157,.55)");
      ctx.fillStyle = glass;
      ctx.beginPath();
      ctx.moveTo(0, -1.18);
      ctx.bezierCurveTo(.46, -.8, .9, -.18, .76, .48);
      ctx.bezierCurveTo(.50, 1.27, -.76, 1.12, -.8, .32);
      ctx.bezierCurveTo(-.84, -.27, -.31, -.78, 0, -1.18);
      ctx.fill();
      ctx.fillStyle = "#e9ffff";
      ctx.beginPath(); ctx.ellipse(-.32, -.37, .14, .27, .48, 0, tau); ctx.fill();
      ctx.restore();
    }
  }

  function drawSpray(x, y, short, age) {
    if (age < 0 || age > 1) return;
    ctx.save();
    ctx.globalAlpha = .86 * (1 - ease(.38, 1, age));
    for (let i = 0; i < 34; i++) {
      const angle = Math.PI * (.07 + .86 * ((i * 21) % 37) / 37);
      const speed = short * (.32 + .4 * ((i * 17) % 41) / 41);
      const dx = Math.cos(angle) * speed * age;
      const dy = -Math.sin(angle) * speed * age + short * .48 * age * age;
      ctx.fillStyle = i % 3 ? "#edffff" : "#62d9ed";
      ctx.beginPath();
      ctx.ellipse(x + dx, y + dy, 1.5 + i % 3, 3 + i % 5, Math.atan2(dy, dx) + Math.PI / 2, 0, tau);
      ctx.fill();
    }
    ctx.restore();
  }

  // The same crest defines both the visible foam and the edge the character breaks through.
  function waterline(w, short, height, amplitude, phase) {
    const path = new Path2D();
    const y = x => height + amplitude * (.7 * Math.sin(x / short * 6 - phase) + .3 * Math.sin(x / short * 13 + phase * .67));
    path.moveTo(-8, y(-8));
    for (let x = 0; x < w + 8; x += 6) path.lineTo(x, y(x));
    path.lineTo(w + 8, y(w + 8));
    return path;
  }

  function drawWater(w, h, short, y, amplitude, phase, opacity) {
    const crest = waterline(w, short, y, amplitude, phase);
    const sea = new Path2D(crest);
    sea.lineTo(w + 8, h); sea.lineTo(-8, h); sea.closePath();
    ctx.save();
    ctx.globalAlpha = opacity;
    const depth = ctx.createLinearGradient(0, y - amplitude, 0, Math.max(y + 1, h));
    depth.addColorStop(0, "rgba(140,250,238,.46)");
    depth.addColorStop(.13, "rgba(56,203,218,.39)");
    depth.addColorStop(1, "rgba(13,112,168,.52)");
    ctx.fillStyle = depth; ctx.fill(sea);
    ctx.lineWidth = Math.max(1.5, short * .004);
    ctx.strokeStyle = "rgba(234,255,254,.90)"; ctx.stroke(crest);
    ctx.clip(sea);
    ctx.strokeStyle = "rgba(217,255,247,.48)";
    ctx.lineWidth = Math.max(1, short * .0026);
    for (let i = 0; i < 38; i++) {
      const d = ((i * 23) % 41) / 41;
      const x = ((i * .618 + phase * .008) % 1) * w;
      const cy = y + (h - y) * d * d + 4 * Math.sin(i + phase);
      const span = short * (.016 + d * .06);
      ctx.beginPath(); ctx.moveTo(x - span, cy);
      ctx.quadraticCurveTo(x, cy + span * .15, x + span, cy - 1); ctx.stroke();
    }
    ctx.restore();
    return crest;
  }

  const wavePeakTime = .86;
  // Extend only the exit timeline so particles and eyelids keep their original pace.
  const extraHold = 1.65;
  function paintWhale({w, h, short, t, fade, land, reduced, avatar, revealPiece}) {
    // One translucent surge washes upward, then settles into the surface of the sea.
    const rise = ease(0, wavePeakTime, t), settle = ease(wavePeakTime + .08, 1.60, t);
    const y = h * (1.13 - 1.06 * rise + .54 * settle);
    const amplitude = short * lerp(.063, .014, settle);
    const phase = reduced ? 2 : t * 3.5;
    let crest;
    if (rise > 0 && fade > 0) {
      crest = drawWater(w, h, short, y, amplitude, phase, fade);
    }

    const leap = ease(1.29, 1.99, t);
    if (leap > 0) {
      const home = reduced ? 0 : ease(3.05, 3.80, t - extraHold);
      const size = lerp(Math.min(short * .65, h * .45, 385), land.size, home);
      const heroX = w * .5;
      const x = lerp(heroX, land.x, home);
      const yCenter = lerp(lerp(h * .64 + size * .5, h * .39, leap), land.y, home);
      ctx.save();
      if (crest && t < 2.70) {
        const air = new Path2D(crest);
        air.lineTo(w + 8, 0); air.lineTo(-8, 0); air.closePath(); ctx.clip(air);
      }
      ctx.translate(x, yCenter);
      ctx.rotate(land.angle * home);
      const handoff = reduced ? 1 - fade : ease(3.34, 3.80, t - extraHold);
      ctx.globalAlpha = 1 - handoff;
      revealPiece(handoff);
      const closed = ease(2.04, 2.14, t) * (1 - ease(2.22, 2.37, t));
      drawBlink(avatar, size, closed);
      ctx.restore();
      if (!reduced) drawSpray(heroX, h * .61, short, (t - 1.43) * 1.32);
    }

    // Glass droplets sit in front of the retreating water until they drain away.
    if (!reduced) drawLensDrops(w, h, t - wavePeakTime);
    caption.style.opacity = String(ease(1.68, 1.99, t) * (1 - ease(2.85, 3.34, t - extraHold)) * fade);
  }

  const heart = new Path2D("M0 .88 C-.28 .57 -1 .16 -1 -.36 C-1 -.99 -.28 -1.14 0 -.56 C.30 -1.13 1 -.99 1 -.36 C1 .14 .29 .61 0 .88Z");
  const petalColors = ["#ff73a4", "#ffacc8", "#ff5791", "#ffc2d6"];

  function paintLulu({w, h, short, t, fade, land, reduced, avatar, revealPiece}) {
    const enter = reduced ? 1 : ease(.06, .93, t);
    const home = reduced ? 0 : ease(2.98, 3.80, t - extraHold);
    const handoff = reduced ? 1 - fade : ease(3.36, 3.80, t - extraHold);
    const hero = Math.min(short * .64, h * .44, 370);
    const x = lerp(land.x, w * .5, enter * (1 - home));
    const cy = h * .40;
    const bounce = reduced ? 0 : Math.sin((t - .55) * 8) * Math.exp(-4 * Math.max(0, t - .55)) * short * .035 * enter;
    const y = lerp(land.y, cy - bounce, enter * (1 - home));
    const size = lerp(land.size, hero, enter * (1 - home));
    const glow = ctx.createRadialGradient(w * .5, cy, 0, w * .5, cy, hero * .91);
    glow.addColorStop(0, "rgba(255,218,231,.83)");
    glow.addColorStop(.61, "rgba(255,183,211,.41)");
    glow.addColorStop(1, "rgba(255,202,222,0)");
    ctx.save();
    ctx.globalAlpha = enter * fade;
    ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);
    ctx.restore();

    // Hearts travel on separate swaying lanes; some have already risen into view when Lulu appears.
    const drift = reduced ? 1.55 : t;
    for (let i = 0; i < 30; i++) {
      const age = (drift * (.33 + (i % 4) * .036) + i * .618) % 1;
      const lane = ((i * 17 + 3) % 31) / 31;
      const hx = (.04 + lane * .92) * w + Math.sin(age * 7 + i) * short * .036;
      const hy = h * (1.08 - age * 1.18);
      const radius = Math.min(short * .033, 19) * (.45 + (i % 5) * .19);
      ctx.save();
      ctx.globalAlpha = ease(0, .13, age) * (1 - ease(.8, 1, age)) * enter * fade * .94;
      ctx.translate(hx, hy); ctx.rotate(.22 * Math.sin(i + age * 5)); ctx.scale(radius, radius);
      ctx.fillStyle = petalColors[i % 4]; ctx.fill(heart);
      ctx.lineWidth = .085; ctx.strokeStyle = "#fff3fa"; ctx.stroke(heart);
      ctx.fillStyle = "rgba(255,255,255,.75)";
      ctx.beginPath(); ctx.ellipse(-.52, -.47, .22, .10, -.65, 0, tau); ctx.fill();
      ctx.restore();
    }

    ctx.save(); ctx.translate(x, y); ctx.rotate(land.angle * (1 - enter * (1 - home)));
    ctx.globalAlpha = 1 - handoff;
    drawLuluBlink(avatar, size, t - luluBlinkStart);
    ctx.restore();
    revealPiece(handoff);

    // Two trails of iridescent bubbles rise from the cheeks and pop on either side.
    for (let i = 0; i < 18; i++) {
      const age = (drift - .28 - (i % 9) * .22 - (i % 2) * .09) / 1.24;
      if (age < 0 || age >= 1) continue;
      const side = i % 2 ? 1 : -1;
      const bx = x + side * size * (.31 + .35 * age + .055 * Math.sin(age * 6 + i));
      const by = y + size * (.22 - age * (.75 + (i % 3) * .09));
      const r = Math.max(2, size * (.022 + (i % 4) * .012) * (.6 + .5 * age));
      ctx.save(); ctx.translate(bx, by);
      ctx.globalAlpha = ease(0, .12, age) * fade * (1 - ease(.86, 1, age));
      ctx.lineWidth = Math.max(1, r * .13);
      if (age < .83) {
        const film = ctx.createLinearGradient(-r, -r, r, r);
        film.addColorStop(0, "#fff8ffdf"); film.addColorStop(.42, "#ffd1ec44"); film.addColorStop(1, "#a2edffd9");
        ctx.fillStyle = film; ctx.strokeStyle = "#ffe6f6";
        ctx.beginPath(); ctx.arc(0, 0, r, 0, tau); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = "#fff"; ctx.beginPath(); ctx.arc(0, 0, r * .67, 3.65, 4.65); ctx.stroke();
      } else {
        ctx.strokeStyle = "#fff0fa"; ctx.beginPath();
        for (let j = 0; j < 5; j++) {
          const a = j * tau / 5, d = r * (1 + (age - .83) * 4);
          ctx.moveTo(Math.cos(a) * d, Math.sin(a) * d);
          ctx.lineTo(Math.cos(a) * (d + r * .42), Math.sin(a) * (d + r * .42));
        }
        ctx.stroke();
      }
      ctx.restore();
    }
    caption.style.opacity = String(enter * (1 - home) * fade);
  }

  let raf = 0;
  function play(avatar, getLanding, revealPiece, isLulu) {
    if (dialog.open) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = (reduced ? 1.35 : 3.85) + extraHold;
    dialog.dataset.character = isLulu ? "lulu" : "whale";
    caption.textContent = isLulu ? "恭喜合成乖露露！" : "恭喜合成大肥鱼！";
    const paintScene = isLulu ? paintLulu : paintWhale;
    const cues = reduced ? [[0, "reveal"]] :
      isLulu ? [[.12, "bubbles"], [.82, "reveal"], [luluBlinkStart + luluEyesShut, "wink"], [2.04, "bubbles"]] :
      [[0, "wave"], [wavePeakTime, "splash"], [1.29, "leap"], [2.04, "wink"], [2.81, "reveal"]];
    caption.style.opacity = "0";
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    dialog.showModal();
    dialog.querySelector("button").focus({preventScroll: true});
    let time = 0, last = 0, cue = 0;
    function paint(now) {
      if (!dialog.open) return;
      if (!document.hidden && last) time += Math.min((now - last) / 1000, .065);
      last = now;
      if (time >= duration) { dialog.close(); return; }
      while (cue < cues.length && time >= cues[cue][0]) window.LuluAudio.play(cues[cue++][1]);
      const w = canvas.clientWidth, h = canvas.clientHeight;
      const short = Math.min(w, h), dpr = Math.min(devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
      const t = reduced ? (isLulu ? 1.38 + time : 1.99 + Math.min(time, 1) * .83) : time;
      const fade = reduced ? 1 - ease(1.06, 1.35, time - extraHold) : 1 - ease(2.94, 3.70, t - extraHold);
      const land = getLanding();
      paintScene({w, h, short, t, fade, land, reduced, avatar, revealPiece});
      raf = requestAnimationFrame(paint);
    }
    raf = requestAnimationFrame(paint);
  }
  dialog.querySelector("button").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => {
    if (dialog.open) return;
    cancelAnimationFrame(raf);
    document.getElementById("game").focus({preventScroll: true});
  });
  window.LuluCelebration = {play};
})();
