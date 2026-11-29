(function () {
  'use strict';

  const COLORS = [
    '#ff2e93',
    '#ff7a18',
    '#ffd166',
    '#00e5a0',
    '#38bdf8',
    '#a855f7',
    '#ffffff'
  ];

  let canvas = null;
  let ctx = null;
  let particles = [];
  let rafId = null;
  let lastTime = 0;

  function init(canvasEl) {
    canvas = canvasEl;
    if (!canvas) return;
    ctx = canvas.getContext('2d');
    resize();
  }

  function resize() {
    if (!canvas || !canvas.parentElement) return;
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  function randRange(min, max) {
    const rng = window.Konkursas && window.Konkursas.rng;
    const r = rng ? rng.secureRandomFloat() : Math.random();
    return min + r * (max - min);
  }

  function randInt(max) {
    const rng = window.Konkursas && window.Konkursas.rng;
    return rng ? rng.secureRandomIndex(max) : Math.floor(Math.random() * max);
  }

  function spawnBurst(originX, originY, count, spreadRad, speedMin, speedMax) {
    for (let i = 0; i < count; i++) {
      const angle = -Math.PI / 2 + randRange(-spreadRad, spreadRad);
      const speed = randRange(speedMin, speedMax);
      particles.push({
        x: originX,
        y: originY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        w: randRange(6, 11),
        h: randRange(4, 8),
        color: COLORS[randInt(COLORS.length)],
        rot: randRange(0, Math.PI * 2),
        vRot: randRange(-9, 9),
        tilt: randRange(0, Math.PI * 2),
        vTilt: randRange(4, 9),
        life: 0,
        maxLife: randRange(2.4, 3.8),
        shape: randInt(3) // 0: rect, 1: circle, 2: ribbon
      });
    }
  }

  function launch() {
    if (!canvas || !canvas.parentElement) return;
    resize();
    const w = canvas.parentElement.clientWidth || 360;
    const h = canvas.parentElement.clientHeight || 640;

    particles = [];
    // Centrinė salvė ir dvi šoninės patrankos
    spawnBurst(w * 0.5, h * 0.45, 70, 1.35, 220, 620);
    spawnBurst(w * 0.1, h * 0.72, 40, 0.75, 380, 740);
    spawnBurst(w * 0.9, h * 0.72, 40, 0.75, 380, 740);

    if (rafId) cancelAnimationFrame(rafId);
    lastTime = performance.now();
    rafId = requestAnimationFrame(tick);
  }

  function stop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    particles = [];
    if (ctx && canvas) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  function tick(now) {
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
    lastTime = now;

    if (!canvas || !canvas.parentElement || !ctx) return;
    const w = canvas.parentElement.clientWidth;
    const h = canvas.parentElement.clientHeight;
    ctx.clearRect(0, 0, w, h);

    const gravity = 560;
    const drag = 0.988;
    const alive = [];

    for (let i = 0; i < particles.length; i++) {
      const p = particles[i];
      p.life += dt;
      if (p.life >= p.maxLife || p.y > h + 40) continue;

      p.vx *= drag;
      p.vy = p.vy * drag + gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vRot * dt;
      p.tilt += p.vTilt * dt;

      const fade = p.life > p.maxLife * 0.72
        ? Math.max(0, 1 - (p.life - p.maxLife * 0.72) / (p.maxLife * 0.28))
        : 1;

      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.scale(1, Math.cos(p.tilt));
      ctx.fillStyle = p.color;

      if (p.shape === 1) {
        ctx.beginPath();
        ctx.arc(0, 0, p.w * 0.42, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.shape === 2) {
        ctx.fillRect(-p.w * 0.7, -p.h * 0.28, p.w * 1.4, p.h * 0.56);
      } else {
        ctx.fillRect(-p.w * 0.5, -p.h * 0.5, p.w, p.h);
      }
      ctx.restore();

      alive.push(p);
    }

    particles = alive;
    if (particles.length > 0) {
      rafId = requestAnimationFrame(tick);
    } else {
      rafId = null;
      ctx.clearRect(0, 0, w, h);
    }
  }

  window.Konkursas = window.Konkursas || {};
  window.Konkursas.confetti = {
    init: init,
    resize: resize,
    launch: launch,
    stop: stop
  };
})();
