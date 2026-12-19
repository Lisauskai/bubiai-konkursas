(function () {
  'use strict';

  let ctx = null;
  let muted = false;
  let noiseBuffer = null;
  let lastTickAt = 0;

  function ensureContext() {
    if (muted) return null;
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      ctx = new AudioCtx();
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(function () {});
    }
    if (!noiseBuffer && ctx) {
      const length = Math.floor(ctx.sampleRate * 0.035);
      noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.25));
      }
    }
    return ctx;
  }

  function unlock() {
    lastTickAt = 0;
    const c = ensureContext();
    if (c && c.state === 'suspended') {
      c.resume().catch(function () {});
    }
  }

  function setMuted(nextMuted) {
    muted = Boolean(nextMuted);
  }

  function isMuted() {
    return muted;
  }

  function playTick(progress) {
    if (muted) return;
    const nowMs = performance.now();
    if (nowMs - lastTickAt < 34) return;
    lastTickAt = nowMs;

    const c = ensureContext();
    if (!c) return;

    const now = c.currentTime;
    const p = Math.max(0, Math.min(1, progress || 0));
    const isSuspense = p > 0.62;

    // Mechaninis smeigtuko spragtelėjimas – pabaigoje kiek gilesnis ir ryškesnis intrigos efektui
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'triangle';
    const startFreq = isSuspense ? (940 - p * 220) : (1220 - p * 260);
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(isSuspense ? 240 : 340, now + 0.032);

    const vol = isSuspense ? (0.14 + (p - 0.62) * 0.14) : 0.11;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.036);

    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + 0.04);

    if (noiseBuffer) {
      const noise = c.createBufferSource();
      noise.buffer = noiseBuffer;
      const filter = c.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = isSuspense ? 1850 : 2350;
      filter.Q.value = 1.6;
      const nGain = c.createGain();
      nGain.gain.setValueAtTime(isSuspense ? 0.075 : 0.055, now);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.024);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(c.destination);
      noise.start(now);
      noise.stop(now + 0.03);
    }
  }

  function playWinFanfare() {
    if (muted) return;
    const c = ensureContext();
    if (!c) return;

    const now = c.currentTime;
    const notes = [
      { freq: 523.25, start: 0.0, dur: 0.18, vol: 0.14 },
      { freq: 659.25, start: 0.09, dur: 0.18, vol: 0.14 },
      { freq: 783.99, start: 0.18, dur: 0.2, vol: 0.15 },
      { freq: 1046.5, start: 0.28, dur: 0.85, vol: 0.19 },
      { freq: 523.25, start: 0.34, dur: 0.9, vol: 0.08 },
      { freq: 659.25, start: 0.34, dur: 0.9, vol: 0.08 },
      { freq: 783.99, start: 0.34, dur: 0.9, vol: 0.08 },
      { freq: 1567.98, start: 0.5, dur: 0.95, vol: 0.06 }
    ];

    for (let i = 0; i < notes.length; i++) {
      const n = notes[i];
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = i >= 4 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(n.freq, now + n.start);

      gain.gain.setValueAtTime(0.0001, now + n.start);
      gain.gain.linearRampToValueAtTime(n.vol, now + n.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + n.start + n.dur);

      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(now + n.start);
      osc.stop(now + n.start + n.dur + 0.05);
    }
  }

  window.Konkursas = window.Konkursas || {};
  window.Konkursas.sound = {
    unlock: unlock,
    setMuted: setMuted,
    isMuted: isMuted,
    playTick: playTick,
    playWinFanfare: playWinFanfare
  };
})();
