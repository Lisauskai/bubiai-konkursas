(function () {
  'use strict';

  const STORAGE_KEY = 'konkursas_bubiai_v1';
  const AUTH_STORAGE_KEY = 'konkursas_bubiai_auth_v1';
  const AUTH_HASH_HEX = 'b328f65e3b1fa4d574b05b83977ec05aa8fa1f96e3a4caae6bdebb87877c0a80';
  const RENDER_BATCH = 200;

  // Kriptografiškai saugus atsitiktinių skaičių generatorius (window.crypto.getRandomValues)
  const rng = {
    secureRandomIndex: function (max) {
      if (!Number.isInteger(max) || max <= 0) {
        throw new Error('Netinkamas maksimalus indeksas: ' + max);
      }
      if (max === 1) return 0;
      const buf = new Uint32Array(1);
      const limit = 0x100000000 - (0x100000000 % max);
      let val;
      do {
        window.crypto.getRandomValues(buf);
        val = buf[0];
      } while (val >= limit);
      return val % max;
    },
    secureRandomFloat: function () {
      const buf = new Uint32Array(1);
      window.crypto.getRandomValues(buf);
      return buf[0] / 0x100000000;
    },
    secureShuffle: function (arr) {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = rng.secureRandomIndex(i + 1);
        const tmp = arr[i];
        arr[i] = arr[j];
        arr[j] = tmp;
      }
      return arr;
    }
  };

  window.Konkursas = window.Konkursas || {};
  window.Konkursas.rng = rng;
  window.Konkursas.formatDisplayName = function (entry) {
    if (!entry || !entry.username) return '';
    if (entry.platform === 'facebook' || /\s/.test(entry.username)) {
      return entry.username;
    }
    return '@' + entry.username;
  };

  // 3 fazių įtampos kreivė (12-14 sek.): greitas startas -> tolygus sukimas -> ilgas lėtas tempimas paskutines 4-5 sek.
  const SUSPENSE_SAMPLES = 1024;
  const SUSPENSE_LUT = (function () {
    const lut = new Float64Array(SUSPENSE_SAMPLES + 1);
    let acc = 0;
    for (let i = 1; i <= SUSPENSE_SAMPLES; i++) {
      const u = i / SUSPENSE_SAMPLES;
      let v;
      if (u < 0.08) {
        v = 0.25 + 0.75 * (u / 0.08);
      } else if (u < 0.36) {
        v = 1.0;
      } else {
        const d = (u - 0.36) / 0.64;
        v = Math.pow(1 - d, 3.3);
      }
      acc += v;
      lut[i] = acc;
    }
    for (let i = 0; i <= SUSPENSE_SAMPLES; i++) {
      lut[i] = lut[i] / acc;
    }
    return lut;
  })();

  window.Konkursas.suspenseEase = function (t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    const pos = t * SUSPENSE_SAMPLES;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const a = SUSPENSE_LUT[idx];
    const b = SUSPENSE_LUT[Math.min(SUSPENSE_SAMPLES, idx + 1)];
    return a + (b - a) * frac;
  };

  const state = {
    sourceMode: 'text', // 'contest' | 'text' | 'file'
    rawText: '',
    loadedFileName: '',
    fileEntries: [],
    preparedContests: [],
    preparedUpdatedAt: '',
    activeContestId: '',
    contestEntries: [],
    filters: {
      removeDuplicates: true,
      excludeOwnAccount: false,
      ownUsername: '',
      requireMention: false
    },
    deletedIds: [],
    parsedEntries: [],
    participants: [],
    stats: {
      totalParsed: 0,
      removedOwn: 0,
      removedNoMention: 0,
      removedDuplicates: 0,
      removedManual: 0,
      finalCount: 0
    },
    searchQuery: '',
    renderLimit: RENDER_BATCH,
    stageMode: 'wheel',
    muted: false,
    removeWinnerAfterSpin: false,
    obsFullscreen: false,
    lastWinner: null
  };

  const dom = {};
  let appUnlocked = false;

  async function sha256Hex(value) {
    const bytes = new TextEncoder().encode(value);
    const digest = await window.crypto.subtle.digest('SHA-256', bytes);
    const view = new Uint8Array(digest);
    let hex = '';
    for (let i = 0; i < view.length; i++) {
      hex += view[i].toString(16).padStart(2, '0');
    }
    return hex;
  }

  function isAuthenticated() {
    try {
      return sessionStorage.getItem(AUTH_STORAGE_KEY) === AUTH_HASH_HEX;
    } catch (e) {
      return false;
    }
  }

  function setAuthenticatedSession() {
    try {
      sessionStorage.setItem(AUTH_STORAGE_KEY, AUTH_HASH_HEX);
    } catch (e) {
      // Ignoruojame, jei sessionStorage neprieinamas
    }
  }

  function cacheDom() {
    dom.viewAuth = document.getElementById('view-auth');
    dom.authCard = document.getElementById('auth-card');
    dom.authForm = document.getElementById('auth-form');
    dom.authPassword = document.getElementById('auth-password');
    dom.authError = document.getElementById('auth-error');
    dom.btnAuthSubmit = document.getElementById('btn-auth-submit');

    dom.viewSetup = document.getElementById('view-setup');
    dom.viewStage = document.getElementById('view-stage');

    dom.btnQuickStage = document.getElementById('btn-quick-stage');
    dom.contestsBox = document.getElementById('contests-box');
    dom.contestsUpdated = document.getElementById('contests-updated');
    dom.btnRefreshContests = document.getElementById('btn-refresh-contests');
    dom.contestsList = document.getElementById('contests-list');
    dom.contestsStatus = document.getElementById('contests-status');
    dom.manualInputDetails = document.getElementById('manual-input-details');

    dom.dropZone = document.getElementById('drop-zone');
    dom.fileInput = document.getElementById('file-input');
    dom.loadedFileBanner = document.getElementById('loaded-file-banner');
    dom.loadedFileName = document.getElementById('loaded-file-name');
    dom.loadedFileMeta = document.getElementById('loaded-file-meta');
    dom.btnClearFile = document.getElementById('btn-clear-file');
    dom.uploadError = document.getElementById('upload-error');

    dom.rawInput = document.getElementById('raw-input');
    dom.btnLoadSample = document.getElementById('btn-load-sample');
    dom.btnClearInput = document.getElementById('btn-clear-input');

    dom.filterDuplicates = document.getElementById('filter-duplicates');
    dom.filterOwn = document.getElementById('filter-own');
    dom.ownUsername = document.getElementById('own-username');
    dom.filterMention = document.getElementById('filter-mention');

    dom.statFinalCount = document.getElementById('stat-final-count');
    dom.statTotalParsed = document.getElementById('stat-total-parsed');
    dom.chipRemovedOwn = document.getElementById('chip-removed-own');
    dom.statRemovedOwn = document.getElementById('stat-removed-own');
    dom.chipRemovedMention = document.getElementById('chip-removed-mention');
    dom.statRemovedMention = document.getElementById('stat-removed-mention');
    dom.chipRemovedDups = document.getElementById('chip-removed-dups');
    dom.statRemovedDups = document.getElementById('stat-removed-dups');
    dom.chipRemovedManual = document.getElementById('chip-removed-manual');
    dom.statRemovedManual = document.getElementById('stat-removed-manual');

    dom.searchParticipants = document.getElementById('search-participants');
    dom.btnRestoreDeleted = document.getElementById('btn-restore-deleted');
    dom.restoreCount = document.getElementById('restore-count');
    dom.participantList = document.getElementById('participant-list');
    dom.btnLoadMore = document.getElementById('btn-load-more');
    dom.emptyPreview = document.getElementById('empty-preview');
    dom.btnGoStage = document.getElementById('btn-go-stage');

    // Stage
    dom.btnBackSetup = document.getElementById('btn-back-setup');
    dom.modeWheel = document.getElementById('mode-wheel');
    dom.modeRoulette = document.getElementById('mode-roulette');
    dom.largeListHint = document.getElementById('large-list-hint');
    dom.btnSoundToggle = document.getElementById('btn-sound-toggle');
    dom.soundIcon = document.getElementById('sound-icon');
    dom.soundLabel = document.getElementById('sound-label');
    dom.toggleRemoveWinner = document.getElementById('toggle-remove-winner');
    dom.btnObsFullscreen = document.getElementById('btn-obs-fullscreen');
    dom.btnExitFullscreen = document.getElementById('btn-exit-fullscreen');

    dom.recordingFrame = document.getElementById('recording-frame');
    dom.stageParticipantCount = document.getElementById('stage-participant-count');
    dom.spinLiveStatus = document.getElementById('spin-live-status');
    dom.wheelStage = document.getElementById('wheel-stage');
    dom.wheelCanvas = document.getElementById('wheel-canvas');
    dom.wheelPointer = document.getElementById('wheel-pointer');
    dom.rouletteStage = document.getElementById('roulette-stage');
    dom.rouletteViewport = document.getElementById('roulette-viewport');
    dom.rouletteTrack = document.getElementById('roulette-track');
    dom.btnSpin = document.getElementById('btn-spin');

    dom.confettiCanvas = document.getElementById('confetti-canvas');
    dom.winnerOverlay = document.getElementById('winner-overlay');
    dom.winnerUsername = document.getElementById('winner-username');
    dom.winnerComment = document.getElementById('winner-comment');
    dom.btnWinnerClose = document.getElementById('btn-winner-close');
  }

  function saveState() {
    const payload = {
      sourceMode: state.sourceMode,
      rawText: state.rawText,
      loadedFileName: state.loadedFileName,
      fileEntries: state.fileEntries,
      activeContestId: state.activeContestId,
      contestEntries: state.contestEntries,
      filters: state.filters,
      deletedIds: state.deletedIds,
      participants: state.participants,
      stageMode: state.stageMode,
      muted: state.muted,
      removeWinnerAfterSpin: state.removeWinnerAfterSpin
    };

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (e) {
      // Jei didelis failas viršija localStorage limitą, saugome bent filtrus ir dalyvius be neapdoroto teksto
      try {
        payload.rawText = '';
        payload.fileEntries = [];
        payload.contestEntries = [];
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      } catch (innerErr) {
        // Ignoruojame, jei localStorage visai neprieinamas
      }
    }
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const data = JSON.parse(raw);
      if (!data || typeof data !== 'object') return;

      if (data.sourceMode === 'contest' || data.sourceMode === 'file' || data.sourceMode === 'text') {
        state.sourceMode = data.sourceMode;
      }
      if (typeof data.rawText === 'string') state.rawText = data.rawText;
      if (typeof data.loadedFileName === 'string') state.loadedFileName = data.loadedFileName;
      if (Array.isArray(data.fileEntries)) state.fileEntries = data.fileEntries;
      if (typeof data.activeContestId === 'string') state.activeContestId = data.activeContestId;
      if (Array.isArray(data.contestEntries)) state.contestEntries = data.contestEntries;

      if (data.filters && typeof data.filters === 'object') {
        state.filters.removeDuplicates = data.filters.removeDuplicates !== false;
        state.filters.excludeOwnAccount = Boolean(data.filters.excludeOwnAccount);
        state.filters.ownUsername = typeof data.filters.ownUsername === 'string' ? data.filters.ownUsername : '';
        state.filters.requireMention = Boolean(data.filters.requireMention);
      }
      if (Array.isArray(data.deletedIds)) {
        state.deletedIds = data.deletedIds.filter(function (id) { return typeof id === 'string'; });
      }
      if (Array.isArray(data.participants)) {
        state.participants = data.participants;
      }
      if (data.stageMode === 'wheel' || data.stageMode === 'roulette') {
        state.stageMode = data.stageMode;
      }
      state.muted = Boolean(data.muted);
      state.removeWinnerAfterSpin = Boolean(data.removeWinnerAfterSpin);
    } catch (e) {
      // Pažeisti localStorage duomenys – pradedame švariai
    }
  }

  function showUploadError(message) {
    if (!message) {
      dom.uploadError.hidden = true;
      dom.uploadError.textContent = '';
      return;
    }
    dom.uploadError.textContent = message;
    dom.uploadError.hidden = false;
  }

  function updateFileBannerUI() {
    const isFile = state.sourceMode === 'file' && state.loadedFileName;
    dom.loadedFileBanner.hidden = !isFile;
    if (isFile) {
      const ext = state.loadedFileName.split('.').pop().toUpperCase();
      const badge = dom.loadedFileBanner.querySelector('.loaded-file-badge');
      if (badge) badge.textContent = ext === 'CSV' || ext === 'TXT' ? ext : 'JSON';
      dom.loadedFileName.textContent = state.loadedFileName;
      dom.loadedFileMeta.textContent = 'Įkelta komentarų: ' + state.fileEntries.length;
    }
  }

  function recomputeParticipants() {
    const parser = window.Konkursas.parser;
    if (state.sourceMode === 'contest') {
      state.parsedEntries = state.contestEntries.slice();
    } else if (state.sourceMode === 'file') {
      state.parsedEntries = state.fileEntries.slice();
    } else {
      state.parsedEntries = parser.parseComments(state.rawText);
    }

    const result = parser.applyFilters(state.parsedEntries, {
      removeDuplicates: state.filters.removeDuplicates,
      excludeOwnAccount: state.filters.excludeOwnAccount,
      ownUsername: state.filters.ownUsername,
      requireMention: state.filters.requireMention,
      deletedIds: new Set(state.deletedIds)
    });

    state.participants = result.filtered;
    state.stats = result.stats;
    saveState();
    renderSetup();
  }

  function appendCommentWithHighlightedMentions(container, text) {
    const parts = text.split(/(@[a-zA-Z0-9._]+)/g);
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      if (!part) continue;
      if (part.startsWith('@') && part.length > 1) {
        const span = document.createElement('span');
        span.className = 'mention-tag';
        span.textContent = part;
        container.appendChild(span);
      } else {
        container.appendChild(document.createTextNode(part));
      }
    }
  }

  function renderSetup() {
    updateFileBannerUI();

    const stats = state.stats;
    dom.statFinalCount.textContent = String(stats.finalCount);
    dom.statTotalParsed.textContent = String(stats.totalParsed);

    dom.chipRemovedOwn.hidden = stats.removedOwn === 0;
    dom.statRemovedOwn.textContent = String(stats.removedOwn);

    dom.chipRemovedMention.hidden = stats.removedNoMention === 0;
    dom.statRemovedMention.textContent = String(stats.removedNoMention);

    dom.chipRemovedDups.hidden = stats.removedDuplicates === 0;
    dom.statRemovedDups.textContent = String(stats.removedDuplicates);

    dom.chipRemovedManual.hidden = stats.removedManual === 0;
    dom.statRemovedManual.textContent = String(stats.removedManual);

    const hasDeleted = state.deletedIds.length > 0;
    dom.btnRestoreDeleted.hidden = !hasDeleted;
    dom.restoreCount.textContent = String(state.deletedIds.length);

    const canProceed = state.participants.length > 0;
    dom.btnGoStage.disabled = !canProceed;
    dom.btnQuickStage.hidden = !canProceed;

    const query = state.searchQuery.trim().toLowerCase();
    const visible = query
      ? state.participants.filter(function (p) {
          return (
            p.username.toLowerCase().indexOf(query) !== -1 ||
            (p.comment && p.comment.toLowerCase().indexOf(query) !== -1)
          );
        })
      : state.participants;

    dom.participantList.innerHTML = '';

    if (visible.length === 0) {
      dom.btnLoadMore.hidden = true;
      dom.emptyPreview.hidden = false;
      if (state.participants.length > 0 && query) {
        dom.emptyPreview.querySelector('.empty-title').textContent = 'Nieko nerasta';
        dom.emptyPreview.querySelector('.empty-sub').textContent = 'Pakeiskite paieškos frazę, kad pamatytumėte dalyvius.';
      } else {
        dom.emptyPreview.querySelector('.empty-title').textContent = 'Kol kas nėra atrinktų dalyvių';
        dom.emptyPreview.querySelector('.empty-sub').textContent = 'Įkelkite komentarai.json failą, įklijuokite komentarus arba paspauskite „Įkelti pavyzdį“.';
      }
      return;
    }

    dom.emptyPreview.hidden = true;

    const limit = Math.min(visible.length, state.renderLimit);
    const frag = document.createDocumentFragment();
    for (let i = 0; i < limit; i++) {
      const entry = visible[i];
      const li = document.createElement('li');
      li.className = 'participant-item';

      const main = document.createElement('div');
      main.className = 'participant-main';

      const num = document.createElement('span');
      num.className = 'participant-num';
      num.textContent = (i + 1) + '.';
      main.appendChild(num);

      const body = document.createElement('div');
      body.className = 'participant-body';

      const userEl = document.createElement('div');
      userEl.className = 'participant-user';
      userEl.textContent = window.Konkursas.formatDisplayName(entry);
      body.appendChild(userEl);

      if (entry.comment) {
        const commEl = document.createElement('div');
        commEl.className = 'participant-comment';
        appendCommentWithHighlightedMentions(commEl, entry.comment);
        body.appendChild(commEl);
      }

      main.appendChild(body);
      li.appendChild(main);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn-remove-entry';
      delBtn.title = 'Pašalinti dalyvį';
      delBtn.setAttribute('aria-label', 'Pašalinti @' + entry.username);
      delBtn.textContent = '✕';
      delBtn.dataset.entryId = entry.id;
      li.appendChild(delBtn);

      frag.appendChild(li);
    }

    dom.participantList.appendChild(frag);

    if (visible.length > limit) {
      dom.btnLoadMore.hidden = false;
      dom.btnLoadMore.textContent = 'Rodyti daugiau (rodoma ' + limit + ' iš ' + visible.length + ')';
    } else {
      dom.btnLoadMore.hidden = true;
    }
  }

  function renderPreparedContests() {
    if (!dom.contestsList) return;
    dom.contestsList.innerHTML = '';

    if (state.preparedUpdatedAt) {
      const formatted = state.preparedUpdatedAt.slice(0, 16).replace('T', ' ');
      dom.contestsUpdated.textContent = 'Atnaujinta: ' + formatted + ' UTC';
      dom.contestsUpdated.hidden = false;
    } else {
      dom.contestsUpdated.hidden = true;
    }

    if (!state.preparedContests || state.preparedContests.length === 0) {
      dom.contestsStatus.textContent = 'Paruoštų konkursų kol kas nėra. Paleiskite fetch_comments.py arba įkelkite failą žemiau.';
      dom.contestsStatus.hidden = false;
      return;
    }

    dom.contestsStatus.hidden = true;
    const frag = document.createDocumentFragment();

    for (let i = 0; i < state.preparedContests.length; i++) {
      const contest = state.preparedContests[i];
      const isActive = state.sourceMode === 'contest' && state.activeContestId === contest.id;
      const isFb = String(contest.platform || '').toLowerCase() === 'facebook';

      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'contest-card' + (isActive ? ' is-active' : '');
      card.dataset.contestId = contest.id;
      card.setAttribute('aria-pressed', String(isActive));

      const topRow = document.createElement('div');
      topRow.className = 'contest-card-top';

      const badge = document.createElement('span');
      badge.className = 'platform-badge ' + (isFb ? 'is-facebook' : 'is-instagram');
      badge.textContent = isFb ? 'Facebook' : 'Instagram';
      topRow.appendChild(badge);

      const count = document.createElement('span');
      count.className = 'contest-count-badge';
      const total = typeof contest.commentsCount === 'number'
        ? contest.commentsCount
        : (Array.isArray(contest.comments) ? contest.comments.length : 0);
      count.textContent = total + ' komentarų';
      topRow.appendChild(count);

      card.appendChild(topRow);

      const title = document.createElement('div');
      title.className = 'contest-title';
      title.textContent = contest.title || 'Konkursas';
      card.appendChild(title);

      const meta = document.createElement('div');
      meta.className = 'contest-meta';

      const dateSpan = document.createElement('span');
      dateSpan.textContent = contest.date ? ('Įrašas: ' + contest.date) : '';
      meta.appendChild(dateSpan);

      if (isActive) {
        const activeSpan = document.createElement('span');
        activeSpan.className = 'contest-active-pill';
        activeSpan.textContent = '✓ Pasirinktas';
        meta.appendChild(activeSpan);
      }

      card.appendChild(meta);
      frag.appendChild(card);
    }

    dom.contestsList.appendChild(frag);
  }

  function selectPreparedContest(contestId) {
    const contest = state.preparedContests.find(function (c) {
      return c.id === contestId;
    });
    if (!contest) return;

    const changedContest = state.activeContestId !== contest.id || state.sourceMode !== 'contest';
    state.sourceMode = 'contest';
    state.activeContestId = contest.id;
    state.contestEntries = window.Konkursas.parser.normalizeContestEntries(contest);
    state.loadedFileName = '';
    state.fileEntries = [];
    if (changedContest) {
      state.deletedIds = [];
      state.searchQuery = '';
      if (dom.searchParticipants) dom.searchParticipants.value = '';
    }
    state.renderLimit = RENDER_BATCH;
    showUploadError('');
    renderPreparedContests();
    recomputeParticipants();
  }

  async function loadPreparedContests() {
    if (!dom.contestsStatus) return;
    dom.contestsStatus.textContent = 'Kraunami paruošti konkursai...';
    dom.contestsStatus.hidden = false;
    if (dom.btnRefreshContests) dom.btnRefreshContests.disabled = true;

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller
      ? setTimeout(function () { controller.abort(); }, 15000)
      : null;

    try {
      const fetchOpts = { cache: 'no-store' };
      if (controller) fetchOpts.signal = controller.signal;
      const resp = await fetch('./data/konkursai.json?t=' + Date.now(), fetchOpts);
      if (resp.status === 404) {
        state.preparedContests = [];
        state.preparedUpdatedAt = '';
        renderPreparedContests();
        dom.contestsStatus.textContent = 'Dalyvių sąrašai saugomi tik jūsų kompiuteryje. Įkelkite ig_komentarai.json arba fb_komentarai.json failą žemiau.';
        dom.contestsStatus.hidden = false;
        if (dom.manualInputDetails) {
          dom.manualInputDetails.open = true;
        }
        return;
      }
      if (!resp.ok) {
        throw new Error('HTTP ' + resp.status);
      }
      const data = await resp.json();
      const contests = data && Array.isArray(data.contests) ? data.contests : [];
      state.preparedContests = contests;
      state.preparedUpdatedAt = data && typeof data.updatedAt === 'string' ? data.updatedAt : '';

      if (state.sourceMode === 'contest' && state.activeContestId) {
        const matched = contests.find(function (c) { return c.id === state.activeContestId; });
        if (matched) {
          state.contestEntries = window.Konkursas.parser.normalizeContestEntries(matched);
          recomputeParticipants();
        }
      }

      if (contests.length === 0 && dom.manualInputDetails) {
        dom.manualInputDetails.open = true;
      }

      renderPreparedContests();
    } catch (err) {
      state.preparedContests = [];
      state.preparedUpdatedAt = '';
      renderPreparedContests();
      dom.contestsStatus.textContent = 'Nepavyko užkrauti paruoštų konkursų sąrašo (' + (err && err.name === 'AbortError' ? 'baigėsi laukimo laikas' : 'patikrinkite ryšį') + '). Galite įkelti failą arba tekstą žemiau.';
      dom.contestsStatus.hidden = false;
      if (dom.manualInputDetails) {
        dom.manualInputDetails.open = true;
      }
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      if (dom.btnRefreshContests) dom.btnRefreshContests.disabled = false;
    }
  }

  function handleUploadedFile(file) {
    if (!file) return;
    showUploadError('');

    const reader = new FileReader();
    reader.onload = function () {
      try {
        const content = String(reader.result || '');
        const lowerName = file.name.toLowerCase();
        const parser = window.Konkursas.parser;
        let entries;

        if (lowerName.endsWith('.json')) {
          entries = parser.parseJsonContent(content);
        } else if (lowerName.endsWith('.csv')) {
          entries = parser.parseCsvContent(content);
        } else {
          // Bandome JSON, jei failas prasideda { arba [, kitaip – tekstinį parserį
          const trimmed = content.trim();
          if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
            try {
              entries = parser.parseJsonContent(content);
            } catch (jsonErr) {
              entries = parser.parseComments(content);
            }
          } else {
            entries = parser.parseComments(content);
          }
        }

        if (!entries || entries.length === 0) {
          showUploadError('Faile „' + file.name + '“ nerasta nė vieno galiojančio komentaro.');
          return;
        }

        state.sourceMode = 'file';
        state.activeContestId = '';
        state.contestEntries = [];
        state.loadedFileName = file.name;
        state.fileEntries = entries;
        state.deletedIds = [];
        state.renderLimit = RENDER_BATCH;
        renderPreparedContests();
        recomputeParticipants();
      } catch (err) {
        showUploadError('Nepavyko perskaityti failo „' + file.name + '“: ' + (err && err.message ? err.message : 'neteisingas formatas.'));
      }
    };
    reader.onerror = function () {
      showUploadError('Nepavyko nuskaityti failo „' + file.name + '“.');
    };
    reader.readAsText(file, 'UTF-8');
  }

  function updateSoundUI() {
    window.Konkursas.sound.setMuted(state.muted);
    dom.btnSoundToggle.setAttribute('aria-pressed', String(state.muted));
    dom.soundIcon.textContent = state.muted ? '🔇' : '🔊';
    dom.soundLabel.textContent = state.muted ? 'Be garso' : 'Garsas įjungtas';
  }

  function setIdleSpinStatus() {
    if (!dom.spinLiveStatus) return;
    dom.spinLiveStatus.classList.remove('is-suspense');
    dom.spinLiveStatus.textContent = 'Pasiruošta sukimui';
  }

  function updateSpinStatus(progress, activeEntry) {
    if (!dom.spinLiveStatus) return;
    if (progress < 0.22) {
      dom.spinLiveStatus.classList.remove('is-suspense');
      dom.spinLiveStatus.textContent = 'Maišomi dalyviai...';
      return;
    }
    if (progress < 0.62) {
      dom.spinLiveStatus.classList.remove('is-suspense');
      dom.spinLiveStatus.textContent = 'Sukasi! Kas laimės?';
      return;
    }
    dom.spinLiveStatus.classList.add('is-suspense');
    const name = activeEntry ? window.Konkursas.formatDisplayName(activeEntry) : '';
    dom.spinLiveStatus.textContent = '';
    dom.spinLiveStatus.appendChild(document.createTextNode('Jau beveik... '));
    if (name) {
      const span = document.createElement('span');
      span.className = 'live-name';
      span.textContent = name;
      dom.spinLiveStatus.appendChild(span);
    }
  }

  function updateStageModeUI() {
    const isWheel = state.stageMode === 'wheel';
    dom.modeWheel.classList.toggle('is-active', isWheel);
    dom.modeRoulette.classList.toggle('is-active', !isWheel);

    dom.wheelStage.hidden = !isWheel;
    dom.rouletteStage.hidden = isWheel;

    dom.largeListHint.hidden = !(isWheel && state.participants.length > 50);

    if (!isAnySpinning()) {
      setIdleSpinStatus();
    }

    if (isWheel) {
      window.Konkursas.wheel.setParticipants(state.participants);
    } else {
      window.Konkursas.roulette.setParticipants(state.participants);
    }
  }

  function renderStage() {
    dom.stageParticipantCount.textContent = String(state.participants.length);
    const spinningNow = isAnySpinning();
    dom.btnSpin.disabled = state.participants.length === 0 || spinningNow;
    dom.modeWheel.disabled = spinningNow;
    dom.modeRoulette.disabled = spinningNow;
    dom.toggleRemoveWinner.checked = state.removeWinnerAfterSpin;
    updateSoundUI();
    updateStageModeUI();
  }

  function isAnySpinning() {
    return window.Konkursas.wheel.isSpinning() || window.Konkursas.roulette.isSpinning();
  }

  function showView(viewName, updateHash) {
    const goStage = viewName === 'stage' && state.participants.length > 0;
    dom.viewSetup.hidden = goStage;
    dom.viewStage.hidden = !goStage;

    if (!goStage) {
      setObsFullscreen(false);
      closeWinnerOverlay();
    } else {
      renderStage();
    }

    if (updateHash) {
      const targetHash = goStage ? '#filmavimas' : '#paruosimas';
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash;
      }
    }
  }

  function setObsFullscreen(enabled) {
    state.obsFullscreen = Boolean(enabled);
    dom.viewStage.classList.toggle('is-obs-fullscreen', state.obsFullscreen);
    dom.btnExitFullscreen.hidden = !state.obsFullscreen;

    if (state.obsFullscreen && document.documentElement.requestFullscreen && !document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(function () {});
    } else if (!state.obsFullscreen && document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(function () {});
    }

    setTimeout(function () {
      if (state.stageMode === 'wheel') {
        window.Konkursas.wheel.setParticipants(state.participants);
      }
      window.Konkursas.confetti.resize();
    }, 60);
  }

  function openWinnerOverlay(winner) {
    state.lastWinner = winner;
    dom.winnerUsername.textContent = window.Konkursas.formatDisplayName(winner);
    if (winner.comment) {
      dom.winnerComment.textContent = '„' + winner.comment + '“';
      dom.winnerComment.hidden = false;
    } else {
      dom.winnerComment.textContent = '';
      dom.winnerComment.hidden = true;
    }
    dom.winnerOverlay.hidden = false;
    window.Konkursas.confetti.launch();
    window.Konkursas.sound.playWinFanfare();
  }

  function closeWinnerOverlay() {
    dom.winnerOverlay.hidden = true;
    window.Konkursas.confetti.stop();
    setIdleSpinStatus();

    if (state.lastWinner && state.removeWinnerAfterSpin) {
      const winnerId = state.lastWinner.id;
      if (winnerId && state.deletedIds.indexOf(winnerId) === -1) {
        state.deletedIds.push(winnerId);
        if (
          (state.sourceMode === 'contest' && state.contestEntries.length > 0) ||
          (state.sourceMode === 'file' && state.fileEntries.length > 0) ||
          state.rawText.trim()
        ) {
          recomputeParticipants();
        } else {
          state.participants = state.participants.filter(function (p) {
            return p.id !== winnerId;
          });
          saveState();
        }
        renderStage();
      }
    }
    state.lastWinner = null;
  }

  function startSpin() {
    if (isAnySpinning() || state.participants.length === 0) return;

    if (!dom.winnerOverlay.hidden) {
      closeWinnerOverlay();
    }
    if (state.participants.length === 0) return;

    window.Konkursas.sound.unlock();
    dom.btnSpin.disabled = true;
    dom.btnSpin.textContent = 'SUKAMA...';
    dom.modeWheel.disabled = true;
    dom.modeRoulette.disabled = true;
    updateSpinStatus(0, null);

    // PRIVALOMA: Laimėtojo parinkimas tik per window.crypto.getRandomValues()
    const winnerIdx = rng.secureRandomIndex(state.participants.length);
    const winner = state.participants[winnerIdx];

    const onFinish = function (chosenWinner) {
      dom.btnSpin.textContent = 'SUKTI';
      dom.btnSpin.disabled = state.participants.length === 0;
      dom.modeWheel.disabled = false;
      dom.modeRoulette.disabled = false;
      if (dom.spinLiveStatus) {
        dom.spinLiveStatus.classList.add('is-suspense');
        dom.spinLiveStatus.textContent = '🎉 Laimėtojas išrinktas!';
      }
      openWinnerOverlay(chosenWinner);
    };

    if (state.stageMode === 'wheel') {
      window.Konkursas.wheel.spin(state.participants, winner, {
        onProgress: updateSpinStatus,
        onComplete: onFinish
      });
    } else {
      window.Konkursas.roulette.spin(state.participants, winner, {
        onProgress: updateSpinStatus,
        onComplete: onFinish
      });
    }
  }

  function bindEvents() {
    dom.contestsList.addEventListener('click', function (e) {
      const card = e.target.closest('.contest-card');
      if (!card) return;
      const cid = card.dataset.contestId;
      if (cid) selectPreparedContest(cid);
    });

    dom.btnRefreshContests.addEventListener('click', function () {
      loadPreparedContests();
    });

    // Drag & drop + failo pasirinkimas
    dom.dropZone.addEventListener('click', function () {
      dom.fileInput.click();
    });

    dom.dropZone.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        dom.fileInput.click();
      }
    });

    dom.fileInput.addEventListener('change', function () {
      if (dom.fileInput.files && dom.fileInput.files[0]) {
        handleUploadedFile(dom.fileInput.files[0]);
      }
      dom.fileInput.value = '';
    });

    ['dragenter', 'dragover'].forEach(function (evName) {
      dom.dropZone.addEventListener(evName, function (e) {
        e.preventDefault();
        e.stopPropagation();
        dom.dropZone.classList.add('is-dragover');
      });
    });

    ['dragleave', 'drop'].forEach(function (evName) {
      dom.dropZone.addEventListener(evName, function (e) {
        e.preventDefault();
        e.stopPropagation();
        dom.dropZone.classList.remove('is-dragover');
      });
    });

    dom.dropZone.addEventListener('drop', function (e) {
      const files = e.dataTransfer && e.dataTransfer.files;
      if (files && files[0]) {
        handleUploadedFile(files[0]);
      }
    });

    dom.btnClearFile.addEventListener('click', function () {
      state.sourceMode = 'text';
      state.loadedFileName = '';
      state.fileEntries = [];
      state.deletedIds = [];
      state.renderLimit = RENDER_BATCH;
      showUploadError('');
      recomputeParticipants();
    });

    dom.rawInput.addEventListener('input', function () {
      state.sourceMode = 'text';
      state.activeContestId = '';
      state.contestEntries = [];
      state.loadedFileName = '';
      state.fileEntries = [];
      state.rawText = dom.rawInput.value;
      state.renderLimit = RENDER_BATCH;
      showUploadError('');
      renderPreparedContests();
      recomputeParticipants();
    });

    dom.btnLoadSample.addEventListener('click', function () {
      state.sourceMode = 'text';
      state.activeContestId = '';
      state.contestEntries = [];
      state.loadedFileName = '';
      state.fileEntries = [];
      state.rawText = window.Konkursas.parser.SAMPLE_DATA;
      state.deletedIds = [];
      state.renderLimit = RENDER_BATCH;
      showUploadError('');
      dom.rawInput.value = state.rawText;
      renderPreparedContests();
      recomputeParticipants();
    });

    dom.btnClearInput.addEventListener('click', function () {
      state.sourceMode = 'text';
      state.activeContestId = '';
      state.contestEntries = [];
      state.loadedFileName = '';
      state.fileEntries = [];
      state.rawText = '';
      state.deletedIds = [];
      state.searchQuery = '';
      state.renderLimit = RENDER_BATCH;
      showUploadError('');
      dom.rawInput.value = '';
      dom.searchParticipants.value = '';
      renderPreparedContests();
      recomputeParticipants();
    });

    dom.filterDuplicates.addEventListener('change', function () {
      state.filters.removeDuplicates = dom.filterDuplicates.checked;
      recomputeParticipants();
    });

    dom.filterOwn.addEventListener('change', function () {
      state.filters.excludeOwnAccount = dom.filterOwn.checked;
      recomputeParticipants();
    });

    dom.ownUsername.addEventListener('input', function () {
      state.filters.ownUsername = dom.ownUsername.value;
      if (dom.ownUsername.value.trim() && !dom.filterOwn.checked) {
        dom.filterOwn.checked = true;
        state.filters.excludeOwnAccount = true;
      }
      recomputeParticipants();
    });

    dom.filterMention.addEventListener('change', function () {
      state.filters.requireMention = dom.filterMention.checked;
      recomputeParticipants();
    });

    dom.searchParticipants.addEventListener('input', function () {
      state.searchQuery = dom.searchParticipants.value;
      state.renderLimit = RENDER_BATCH;
      renderSetup();
    });

    dom.btnLoadMore.addEventListener('click', function () {
      state.renderLimit += RENDER_BATCH;
      renderSetup();
    });

    dom.participantList.addEventListener('click', function (e) {
      const btn = e.target.closest('.btn-remove-entry');
      if (!btn) return;
      const entryId = btn.dataset.entryId;
      if (entryId && state.deletedIds.indexOf(entryId) === -1) {
        state.deletedIds.push(entryId);
        recomputeParticipants();
      }
    });

    dom.btnRestoreDeleted.addEventListener('click', function () {
      state.deletedIds = [];
      recomputeParticipants();
    });

    dom.btnGoStage.addEventListener('click', function () {
      if (state.participants.length === 0) return;
      saveState();
      showView('stage', true);
    });

    dom.btnQuickStage.addEventListener('click', function () {
      if (state.participants.length === 0) return;
      showView('stage', true);
    });

    dom.btnBackSetup.addEventListener('click', function () {
      window.Konkursas.wheel.stop();
      window.Konkursas.roulette.stop();
      dom.btnSpin.textContent = 'SUKTI';
      showView('setup', true);
    });

    dom.modeWheel.addEventListener('click', function () {
      if (isAnySpinning() || state.stageMode === 'wheel') return;
      state.stageMode = 'wheel';
      saveState();
      updateStageModeUI();
    });

    dom.modeRoulette.addEventListener('click', function () {
      if (isAnySpinning() || state.stageMode === 'roulette') return;
      state.stageMode = 'roulette';
      saveState();
      updateStageModeUI();
    });

    dom.btnSoundToggle.addEventListener('click', function () {
      state.muted = !state.muted;
      saveState();
      updateSoundUI();
    });

    dom.toggleRemoveWinner.addEventListener('change', function () {
      state.removeWinnerAfterSpin = dom.toggleRemoveWinner.checked;
      saveState();
    });

    dom.btnObsFullscreen.addEventListener('click', function () {
      setObsFullscreen(true);
    });

    dom.btnExitFullscreen.addEventListener('click', function () {
      setObsFullscreen(false);
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && state.obsFullscreen) {
        setObsFullscreen(false);
      }
    });

    document.addEventListener('fullscreenchange', function () {
      if (!document.fullscreenElement && state.obsFullscreen) {
        state.obsFullscreen = false;
        dom.viewStage.classList.remove('is-obs-fullscreen');
        dom.btnExitFullscreen.hidden = true;
      }
    });

    dom.btnSpin.addEventListener('click', startSpin);
    dom.btnWinnerClose.addEventListener('click', closeWinnerOverlay);

    window.addEventListener('hashchange', function () {
      if (!isAuthenticated()) return;
      if (window.location.hash === '#filmavimas' && state.participants.length > 0) {
        showView('stage', false);
      } else {
        showView('setup', false);
      }
    });
  }

  function unlockApp() {
    if (appUnlocked) return;
    appUnlocked = true;

    dom.viewAuth.hidden = true;
    loadState();

    window.Konkursas.confetti.init(dom.confettiCanvas);
    window.Konkursas.wheel.init(dom.wheelCanvas, dom.wheelPointer);
    window.Konkursas.roulette.init(dom.rouletteViewport, dom.rouletteTrack);

    // Atstatome įvesties būseną į DOM
    dom.rawInput.value = state.rawText;
    dom.filterDuplicates.checked = state.filters.removeDuplicates;
    dom.filterOwn.checked = state.filters.excludeOwnAccount;
    dom.ownUsername.value = state.filters.ownUsername;
    dom.filterMention.checked = state.filters.requireMention;

    if (state.sourceMode === 'contest' && state.contestEntries.length > 0) {
      recomputeParticipants();
    } else if (state.sourceMode === 'file' && state.fileEntries.length > 0) {
      recomputeParticipants();
    } else if (state.rawText.trim()) {
      state.sourceMode = 'text';
      recomputeParticipants();
    } else {
      state.stats.totalParsed = state.participants.length;
      state.stats.finalCount = state.participants.length;
      renderSetup();
    }

    bindEvents();
    loadPreparedContests();

    if (window.location.hash === '#filmavimas' && state.participants.length > 0) {
      showView('stage', false);
    } else {
      showView('setup', false);
    }
  }

  function bindAuth() {
    dom.authForm.addEventListener('submit', async function (e) {
      e.preventDefault();
      const candidate = dom.authPassword.value;
      if (!candidate) return;

      dom.btnAuthSubmit.disabled = true;
      dom.authError.hidden = true;

      try {
        const digestHex = await sha256Hex(candidate);
        if (digestHex === AUTH_HASH_HEX) {
          setAuthenticatedSession();
          dom.authPassword.value = '';
          unlockApp();
        } else {
          dom.authError.hidden = false;
          dom.authCard.classList.remove('is-shake');
          void dom.authCard.offsetWidth;
          dom.authCard.classList.add('is-shake');
          dom.authPassword.select();
          dom.authPassword.focus();
        }
      } catch (err) {
        dom.authError.textContent = 'Nepavyko patikrinti slaptažodžio šioje naršyklėje.';
        dom.authError.hidden = false;
      } finally {
        dom.btnAuthSubmit.disabled = false;
      }
    });
  }

  function init() {
    cacheDom();
    bindAuth();

    if (isAuthenticated()) {
      unlockApp();
    } else {
      dom.viewAuth.hidden = false;
      dom.viewSetup.hidden = true;
      dom.viewStage.hidden = true;
      dom.authPassword.focus();
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
