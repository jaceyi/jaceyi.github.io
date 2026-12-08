(() => {
  "use strict";
  const key = "lulu-audio-v1";
  let settings = { music: true, effects: true };
  try { Object.assign(settings, JSON.parse(localStorage.getItem(key))); } catch {}
  let ctx, musicBus, effectsBus, noise, beat = 0, nextBeat = 0, timer = 0;
  const beatSeconds = 0.34;
  // Eight bars of plucked marimba, with a soft bass pulse under the melody.
  const chords = [[50,57,62,66], [55,59,62,69], [47,54,59,62], [45,52,57,64],
                  [50,57,62,66], [43,50,55,59], [45,52,61,64], [50,57,62,69]];
  const melody = [2,-1,3,1,-1,2,1,-1, 2,3,-1,1,2,-1,0,-1];
  function note(bus, pitch, at, duration, volume, type = "sine", endPitch = pitch) {
    const osc = ctx.createOscillator(), env = ctx.createGain();
    osc.type = type;
    const hz = n => 440 * 2 ** ((n - 69) / 12);
    osc.frequency.setValueAtTime(hz(pitch), at);
    osc.frequency.exponentialRampToValueAtTime(hz(endPitch), at + duration);
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(volume, at + 0.014);
    env.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    osc.connect(env).connect(bus);
    osc.start(at); osc.stop(at + duration);
  }
  function syncMusic() {
    if (!ctx) return;
    const playing = settings.music && !document.hidden && !document.querySelector("dialog[open]");
    musicBus.gain.setTargetAtTime(playing ? 0.44 : 0, ctx.currentTime, 0.04);
    if (!playing || ctx.state !== "running") {
      clearInterval(timer); timer = 0; return;
    }
    if (timer) return;
    nextBeat = ctx.currentTime + 0.04;
    function schedule() {
      nextBeat = Math.max(nextBeat, ctx.currentTime);
      while (nextBeat < ctx.currentTime + 0.16) {
        const chord = chords[Math.floor(beat / 8) % chords.length];
        const n = melody[beat % melody.length];
        if (n >= 0) note(musicBus, chord[n] + 12, nextBeat, 0.58, 0.12, "triangle");
        if (beat % 4 === 0) note(musicBus, chord[beat % 8 ? 1 : 0] - 12, nextBeat, 0.85, 0.19);
        if (beat % 4 === 2) note(musicBus, chord[1], nextBeat, 0.44, 0.095);
        beat++; nextBeat += beatSeconds;
      }
    }
    schedule(); timer = setInterval(schedule, 90);
  }
  function unlock() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    if (!ctx) {
      try { ctx = new Audio(); } catch { return; }
      musicBus = ctx.createGain(); effectsBus = ctx.createGain();
      musicBus.connect(ctx.destination); effectsBus.connect(ctx.destination);
      effectsBus.gain.value = settings.effects ? 0.62 : 0;
      noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const samples = noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      ctx.onstatechange = syncMusic;
    }
    if (ctx.state !== "running") ctx.resume().then(syncMusic).catch(() => {});
    else syncMusic();
  }
  function surf(at, duration) {
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), envelope = ctx.createGain();
    source.buffer = noise; source.loop = true;
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(650, at);
    filter.frequency.exponentialRampToValueAtTime(3600, at + duration * 0.32);
    filter.frequency.exponentialRampToValueAtTime(440, at + duration);
    envelope.gain.setValueAtTime(0.001, at);
    envelope.gain.linearRampToValueAtTime(0.25, at + duration * 0.32);
    envelope.gain.exponentialRampToValueAtTime(0.001, at + duration);
    source.connect(filter).connect(envelope).connect(effectsBus);
    source.start(at); source.stop(at + duration);
  }
  function play(cue, level = 0) {
    if (!ctx || !settings.effects || document.hidden || ctx.state !== "running") return;
    const t = ctx.currentTime;
    const chime = (pitch, delay = 0, duration = 0.28, volume = 0.19, end = pitch) =>
      note(effectsBus, pitch, t + delay, duration, volume, "sine", end);
    switch (cue) {
      case "drop": chime(78, 0, 0.13, 0.14, 58); break;
      case "merge": chime(64 + level, 0); chime(71 + level, 0.065); break;
      case "bonus": [79, 83, 86].forEach((p,i) => chime(p, i * 0.075)); break;
      case "hammer": chime(51, 0, 0.29, 0.35, 29); surf(t, 0.17); break;
      case "splash": surf(t, 0.65); break;
      case "wave": surf(t, 1.1); break;
      case "leap": chime(59, 0, 0.6, 0.22, 78); break;
      case "bubbles": [72, 79, 84].forEach((p,i) => chime(p, i * .11, .11, .12, p + 7)); break;
      case "wink": chime(86, 0, 0.18); chime(90, 0.08, 0.22); break;
      case "reveal": [74,78,81,86].forEach((p,i) => chime(p, i * 0.09, 0.55)); break;
      case "end": [69,66,62].forEach((p,i) => chime(p, i * 0.14, 0.48)); break;
    }
  }
  for (const option of ["music", "effects"]) {
    const button = document.getElementById("audio-" + option);
    function render() {
      button.setAttribute("aria-pressed", String(settings[option]));
      button.querySelector("span").textContent = settings[option] ? "开" : "关";
    }
    render();
    button.addEventListener("click", () => {
      settings[option] = !settings[option]; render();
      try { localStorage.setItem(key, JSON.stringify(settings)); } catch {}
      if (ctx) effectsBus.gain.setTargetAtTime(settings.effects ? 0.62 : 0, ctx.currentTime, 0.015);
      syncMusic();
      if (option === "effects") play("merge", 2);
    });
  }
  for (const event of ["pointerdown", "pointerup", "keydown", "click"]) {
    document.addEventListener(event, unlock, {capture:true, passive:true});
  }
  new MutationObserver(syncMusic).observe(document.querySelector(".app-shell"), {subtree:true, attributes:true, attributeFilter:["open"]});
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { syncMusic(); ctx?.suspend().catch(() => {}); }
    else if (ctx) unlock();
  });
  window.LuluAudio = { play };
})();
