(function () {
  'use strict';

  const TWO_PI = Math.PI * 2;
  const MAX_SLICES = 48;

  const SLICE_PALETTE = [
    '#ff2e93',
    '#7b2ff7',
    '#ff7a18',
    '#0ea5e9',
    '#ec4899',
    '#10b981',
    '#8b5cf6',
    '#f59e0b'
  ];

  let canvas = null;
  let ctx = null;
  let pointerEl = null;
  let slices = [];
  let rotation = 0;
  let spinning = false;
  let rafId = null;
  let pointerTimeout = null;
  let cssSize = 320;
  let resizeObserver = null;

  function init(canvasEl, pointerElement) {
    canvas = canvasEl;
    pointerEl = pointerElement;
    if (!canvas) return;
    ctx = canvas.getContext('2d');
    updateCanvasSize();

    const wrapper = canvas.closest('.wheel-wrapper') || canvas.parentElement;
    if (typeof ResizeObserver !== 'undefined' && wrapper) {
      resizeObserver = new ResizeObserver(function () {
        updateCanvasSize();
        draw();
      });
      resizeObserver.observe(wrapper);
    }
    window.addEventListener('resize', function () {
      updateCanvasSize();
      draw();
    });
  }

  function updateCanvasSize() {
    if (!canvas) return;
    const wrapper = canvas.closest('.wheel-wrapper') || canvas.parentElement;
    if (!wrapper) return;
    const rect = wrapper.getBoundingClientRect();
    const size = Math.max(200, Math.floor(Math.min(rect.width - 4, rect.height - 24)));
    cssSize = size;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.floor(size * dpr);
    canvas.height = Math.floor(size * dpr);
    canvas.style.width = size + 'px';
    canvas.style.height = size + 'px';
    if (ctx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  function buildDisplaySlices(participants, forcedWinner) {
    if (!participants || participants.length === 0) return [];
    if (participants.length <= MAX_SLICES) {
      return participants.slice();
    }

    const rng = window.Konkursas.rng;
    const winner = forcedWinner || participants[rng.secureRandomIndex(participants.length)];
    const pool = [];
    for (let i = 0; i < participants.length; i++) {
      if (participants[i] !== winner) {
        pool.push(participants[i]);
      }
    }
    rng.secureShuffle(pool);
    const chosen = [winner].concat(pool.slice(0, MAX_SLICES - 1));
    rng.secureShuffle(chosen);
    return chosen;
  }

  function setParticipants(participants) {
    if (spinning) return;
    slices = buildDisplaySlices(participants, null);
    updateCanvasSize();
    draw();
  }

  function truncateLabel(text, maxWidth) {
    if (!ctx) return text;
    if (ctx.measureText(text).width <= maxWidth) return text;
    let lo = 1;
    let hi = text.length;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (ctx.measureText(text.slice(0, mid) + '…').width <= maxWidth) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    return text.slice(0, Math.max(1, lo)) + '…';
  }

  function getColorForSlice(index, total) {
    let color = SLICE_PALETTE[index % SLICE_PALETTE.length];
    if (index === total - 1 && total > 1 && color === SLICE_PALETTE[0]) {
      color = SLICE_PALETTE[2];
    }
    return color;
  }

  function draw() {
    if (!ctx || !canvas) return;
    const size = cssSize;
    const cx = size / 2;
    const cy = size / 2;
    const outerRadius = Math.max(48, size / 2 - 4);
    const bezelWidth = Math.max(9, Math.round(outerRadius * 0.068));
    const wheelRadius = outerRadius - bezelWidth;

    ctx.clearRect(0, 0, size, size);

    // Auksinis švytintis išorinis rėmelis
    const bezelGrad = ctx.createLinearGradient(0, cy - outerRadius, size, cy + outerRadius);
    bezelGrad.addColorStop(0, '#fff3b0');
    bezelGrad.addColorStop(0.32, '#ffd166');
    bezelGrad.addColorStop(0.68, '#d97706');
    bezelGrad.addColorStop(1, '#ffd166');

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, outerRadius, 0, TWO_PI);
    ctx.fillStyle = bezelGrad;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(255, 248, 214, 0.72)';
    ctx.stroke();
    ctx.restore();

    // Tamsus vidinis apvadas po rėmeliu
    ctx.beginPath();
    ctx.arc(cx, cy, wheelRadius + 1.5, 0, TWO_PI);
    ctx.fillStyle = '#140d26';
    ctx.fill();

    const count = slices.length;
    if (count === 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, wheelRadius, 0, TWO_PI);
      ctx.fillStyle = '#251c45';
      ctx.fill();
      return;
    }

    const sliceAngle = TWO_PI / count;
    const fontSize = count <= 10 ? 15 : count <= 22 ? 12.5 : count <= 36 ? 10.5 : 9;
    const maxTextWidth = wheelRadius * 0.6;

    for (let i = 0; i < count; i++) {
      const a0 = rotation + i * sliceAngle;
      const a1 = a0 + sliceAngle;
      const mid = a0 + sliceAngle / 2;

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, wheelRadius, a0, a1);
      ctx.closePath();
      ctx.fillStyle = getColorForSlice(i, count);
      ctx.fill();

      ctx.lineWidth = count > 30 ? 1 : 1.75;
      ctx.strokeStyle = 'rgba(13, 11, 26, 0.62)';
      ctx.stroke();

      // Dalyvio vardas ant skilties
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(mid);
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.font = '700 ' + fontSize + 'px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
      ctx.shadowBlur = 4;
      const rawLabel = (window.Konkursas && window.Konkursas.formatDisplayName)
        ? window.Konkursas.formatDisplayName(slices[i])
        : ('@' + slices[i].username);
      const label = truncateLabel(rawLabel, maxTextWidth);
      ctx.fillText(label, wheelRadius - 14, 0);
      ctx.restore();
    }

    // Smeigtukai (pins) ties kiekvienos skilties riba ant auksinio rėmelio
    const pinRadius = count > 34 ? 2.1 : 2.7;
    const pinRingR = outerRadius - bezelWidth * 0.5;
    for (let i = 0; i < count; i++) {
      const angle = rotation + i * sliceAngle;
      const px = cx + Math.cos(angle) * pinRingR;
      const py = cy + Math.sin(angle) * pinRingR;

      ctx.beginPath();
      ctx.arc(px, py + 0.6, pinRadius + 0.6, 0, TWO_PI);
      ctx.fillStyle = 'rgba(20, 13, 38, 0.72)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(px, py, pinRadius, 0, TWO_PI);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
    }

    // Centrinis metalinis diskas
    const hubRadius = Math.max(20, wheelRadius * 0.14);
    const hubGrad = ctx.createRadialGradient(cx - 4, cy - 4, 2, cx, cy, hubRadius);
    hubGrad.addColorStop(0, '#ffffff');
    hubGrad.addColorStop(0.35, '#ffd166');
    hubGrad.addColorStop(1, '#ff7a18');

    ctx.beginPath();
    ctx.arc(cx, cy, hubRadius, 0, TWO_PI);
    ctx.fillStyle = hubGrad;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#150f2a';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, hubRadius * 0.38, 0, TWO_PI);
    ctx.fillStyle = '#150f2a';
    ctx.fill();
  }

  function flickPointer(progress) {
    if (!pointerEl) return;
    const angle = progress > 0.62 ? -24 : -17;
    const reboundMs = progress > 0.72 ? 95 : 55;
    pointerEl.style.setProperty('--ptr-angle', angle + 'deg');
    if (pointerTimeout) clearTimeout(pointerTimeout);
    pointerTimeout = setTimeout(function () {
      if (pointerEl) pointerEl.style.setProperty('--ptr-angle', '0deg');
    }, reboundMs);
  }

  function getCurrentSliceUnderPointer(rot, count) {
    const sliceAngle = TWO_PI / count;
    const rel = (((-Math.PI / 2 - rot) % TWO_PI) + TWO_PI) % TWO_PI;
    return Math.floor(rel / sliceAngle) % count;
  }

  function spin(participants, winner, callbacks) {
    if (spinning || !participants || participants.length === 0) return;

    const rng = window.Konkursas.rng;
    const sound = window.Konkursas.sound;
    const easeFn = window.Konkursas.suspenseEase || function (t) { return 1 - Math.pow(1 - t, 4); };
    spinning = true;

    slices = buildDisplaySlices(participants, winner);
    let winnerIndex = slices.indexOf(winner);
    if (winnerIndex === -1) {
      winnerIndex = 0;
    }

    updateCanvasSize();

    const count = slices.length;
    const sliceAngle = TWO_PI / count;
    // Natūralus poslinkis skilties viduje (±28%)
    const innerOffset = (rng.secureRandomFloat() - 0.5) * sliceAngle * 0.56;
    const desiredMod = (((-Math.PI / 2) - (winnerIndex + 0.5) * sliceAngle + innerOffset) % TWO_PI + TWO_PI) % TWO_PI;
    const currentMod = ((rotation % TWO_PI) + TWO_PI) % TWO_PI;
    const deltaMod = (desiredMod - currentMod + TWO_PI) % TWO_PI;
    const fullRotations = 16 + rng.secureRandomIndex(5); // 16-20 pilnų apsisukimų per 12-14 sek.

    const startRotation = rotation;
    const totalDelta = fullRotations * TWO_PI + deltaMod;
    const duration = 12000 + rng.secureRandomFloat() * 2000; // 12.0 - 14.0 sek.
    const startTime = performance.now();

    let lastSlice = getCurrentSliceUnderPointer(rotation, count);

    function frame(now) {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      const eased = easeFn(t);

      rotation = startRotation + totalDelta * eased;
      draw();

      const activeSlice = getCurrentSliceUnderPointer(rotation, count);
      if (activeSlice !== lastSlice) {
        lastSlice = activeSlice;
        flickPointer(t);
        if (sound) sound.playTick(t);
      }

      if (callbacks && typeof callbacks.onProgress === 'function') {
        callbacks.onProgress(t, slices[activeSlice]);
      }

      if (t < 1) {
        rafId = requestAnimationFrame(frame);
      } else {
        rotation = startRotation + totalDelta;
        draw();
        if (pointerEl) pointerEl.style.setProperty('--ptr-angle', '0deg');
        spinning = false;
        rafId = null;
        if (callbacks && typeof callbacks.onComplete === 'function') {
          callbacks.onComplete(winner);
        }
      }
    }

    rafId = requestAnimationFrame(frame);
  }

  function stop() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (pointerEl) pointerEl.style.setProperty('--ptr-angle', '0deg');
    spinning = false;
  }

  function isSpinning() {
    return spinning;
  }

  window.Konkursas = window.Konkursas || {};
  window.Konkursas.wheel = {
    init: init,
    setParticipants: setParticipants,
    spin: spin,
    stop: stop,
    isSpinning: isSpinning,
    redraw: draw
  };
})();
