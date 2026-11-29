(function () {
  'use strict';

  const CARD_HEIGHT = 86;
  const CARD_GAP = 10;
  const STRIDE = CARD_HEIGHT + CARD_GAP;

  let viewportEl = null;
  let trackEl = null;
  let spinning = false;
  let rafId = null;
  let currentY = 0;

  function init(viewportElement, trackElement) {
    viewportEl = viewportElement;
    trackEl = trackElement;
  }

  function createCardElement(entry, isCenter) {
    const card = document.createElement('div');
    card.className = 'roulette-card' + (isCenter ? ' is-center' : '');

    const name = document.createElement('div');
    name.className = 'roulette-username';
    name.textContent = (window.Konkursas && window.Konkursas.formatDisplayName)
      ? window.Konkursas.formatDisplayName(entry)
      : ('@' + entry.username);
    card.appendChild(name);

    if (entry.comment) {
      const comment = document.createElement('div');
      comment.className = 'roulette-comment';
      comment.textContent = entry.comment;
      card.appendChild(comment);
    }

    return card;
  }

  function getCenteredOffset(index) {
    const vh = viewportEl ? viewportEl.clientHeight : 380;
    return vh / 2 - (index * STRIDE + CARD_HEIGHT / 2);
  }

  function setParticipants(participants) {
    if (spinning || !trackEl) return;
    trackEl.innerHTML = '';

    if (!participants || participants.length === 0) return;

    const previewItems = [];
    const targetCount = Math.max(15, Math.min(24, participants.length * 3));
    for (let i = 0; i < targetCount; i++) {
      previewItems.push(participants[i % participants.length]);
    }

    const midIndex = Math.floor(previewItems.length / 2);
    for (let i = 0; i < previewItems.length; i++) {
      trackEl.appendChild(createCardElement(previewItems[i], i === midIndex));
    }

    currentY = getCenteredOffset(midIndex);
    trackEl.style.transform = 'translate3d(0, ' + currentY.toFixed(2) + 'px, 0)';
  }

  function updateCenterHighlight(activeIdx) {
    if (!trackEl) return;
    const children = trackEl.children;
    for (let i = 0; i < children.length; i++) {
      if (i === activeIdx) {
        children[i].classList.add('is-center');
      } else if (children[i].classList.contains('is-center')) {
        children[i].classList.remove('is-center');
      }
    }
  }

  function spin(participants, winner, callbacks) {
    if (spinning || !trackEl || !viewportEl || !participants || participants.length === 0) return;

    const rng = window.Konkursas.rng;
    const sound = window.Konkursas.sound;
    const easeFn = window.Konkursas.suspenseEase || function (t) { return 1 - Math.pow(1 - t, 4.5); };
    spinning = true;

    const totalItems = 192;
    const startIndex = 5;
    const targetIndex = 176;
    const strip = new Array(totalItems);

    for (let i = 0; i < totalItems; i++) {
      if (i === targetIndex) {
        strip[i] = winner;
        continue;
      }
      let candidate = participants[rng.secureRandomIndex(participants.length)];
      if (participants.length > 1 && i > 0 && candidate === strip[i - 1]) {
        candidate = participants[rng.secureRandomIndex(participants.length)];
      }
      strip[i] = candidate;
    }

    const fragment = document.createDocumentFragment();
    for (let i = 0; i < strip.length; i++) {
      fragment.appendChild(createCardElement(strip[i], i === startIndex));
    }
    trackEl.innerHTML = '';
    trackEl.appendChild(fragment);

    const startY = getCenteredOffset(startIndex);
    const targetY = getCenteredOffset(targetIndex);
    const deltaY = targetY - startY;
    const duration = 12000 + rng.secureRandomFloat() * 2000; // 12.0 - 14.0 sek.
    const startTime = performance.now();

    currentY = startY;
    trackEl.style.transform = 'translate3d(0, ' + currentY.toFixed(2) + 'px, 0)';

    let lastActiveIndex = startIndex;
    const vh = viewportEl.clientHeight || 380;

    function frame(now) {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      const eased = easeFn(t);

      currentY = startY + deltaY * eased;
      trackEl.style.transform = 'translate3d(0, ' + currentY.toFixed(2) + 'px, 0)';

      const approxIndex = Math.round((vh / 2 - currentY - CARD_HEIGHT / 2) / STRIDE);
      const clampedIndex = Math.max(0, Math.min(totalItems - 1, approxIndex));
      if (clampedIndex !== lastActiveIndex) {
        lastActiveIndex = clampedIndex;
        updateCenterHighlight(clampedIndex);
        if (sound) sound.playTick(t);
      }

      if (callbacks && typeof callbacks.onProgress === 'function') {
        callbacks.onProgress(t, strip[clampedIndex]);
      }

      if (t < 1) {
        rafId = requestAnimationFrame(frame);
      } else {
        currentY = targetY;
        trackEl.style.transform = 'translate3d(0, ' + currentY.toFixed(2) + 'px, 0)';
        updateCenterHighlight(targetIndex);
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
    spinning = false;
  }

  function isSpinning() {
    return spinning;
  }

  window.Konkursas = window.Konkursas || {};
  window.Konkursas.roulette = {
    init: init,
    setParticipants: setParticipants,
    spin: spin,
    stop: stop,
    isSpinning: isSpinning
  };
})();
