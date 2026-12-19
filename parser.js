(function () {
  'use strict';

  const USERNAME_RE = /^(?:[a-zA-Z0-9_]|[a-zA-Z0-9_][a-zA-Z0-9._]{0,28}[a-zA-Z0-9_])$/;
  const PROFILE_PIC_RE = /^@?([a-zA-Z0-9._]+)(?:'s\s+profile\s+picture|’s\s+profile\s+picture|\s+profilio\s+nuotrauka)$/i;
  const TIMESTAMP_RE = /^\d+\s*(?:s|sec|secs|sek\.?|m|min\.?|h|hr|hrs|val\.?|d\.?|day|days|dien\.?|w|wk|wks|sav\.?|mo|mėn\.?|y|yr|yrs|m\.)$/i;
  const AGO_RE = /^(?:just\s+now|ką\s+tik|dabar|prieš\s+\d+\s*(?:sek\.?|min\.?|val\.?|d\.?|sav\.?|mėn\.?|m\.|sekund\w*|minut\w*|valand\w*|dien\w*|savait\w*)|\d+\s+(?:seconds?|minutes?|hours?|days?|weeks?|months?|years?)\s+ago)$/i;
  const LIKES_COUNT_RE = /^\d[\d\s,.]*\s*(?:like|likes|patinka|patiktukas|patiktukai|patiktukų|patiktuku|pamėgo|mėgsta)$/i;
  const VIEW_REPLIES_RE = /^(?:view|see|show|peržiūrėti|žiūrėti|rodyti)\s+(?:all\s+|visus\s+)?(?:\d+\s+)?(?:more\s+|kitus\s+)?(?:repl(?:y|ies)|atsakym(?:ą|us|ų))(?:\s*\(\d+\))?$/i;
  const NOISE_EXACT_RE = /^(?:like|likes|patinka|pamėgti|reply|atsakyti|see\s+translation|žiūrėti\s+vertimą|show\s+translation|rodyti\s+vertimą|see\s+original|žiūrėti\s+originalą|hide\s+replies|slėpti\s+atsakymus|hide\s+all\s+replies|slėpti\s+visus\s+atsakymus|more|daugiau|less|mažiau|report|pranešti|share|dalintis|send|siųsti|follow|sekti|following|sekama|edited|redaguota|pinned|prisegta|author|autorius|creator|kūrėjas|verified|patvirtinta|liked\s+by\s+author|autoriui\s+patiko|liked\s+by\s+creator|kūrėjui\s+patiko|add\s+a\s+comment\.{0,3}|pridėti\s+komentarą\.{0,3}|post|paskelbti|load\s+more\s+comments|įkelti\s+daugiau\s+komentarų|translate|išversti|comments|komentarai)$/i;
  const FOOTER_ONLY_RE = /^(?:reply|atsakyti|see\s+translation|žiūrėti\s+vertimą|show\s+translation|rodyti\s+vertimą|see\s+original|žiūrėti\s+originalą|hide\s+replies|slėpti\s+atsakymus|hide\s+all\s+replies|slėpti\s+visus\s+atsakymus|liked\s+by\s+author|autoriui\s+patiko|liked\s+by\s+creator|kūrėjui\s+patiko)$/i;
  const PUNCT_SEP_RE = /^[•·|…\-–—]+$/;
  const INLINE_BADGE_SUFFIX_RE = /(?:\s*[•·|]\s*|\s+)(?:verified|patvirtinta|author|autorius|creator|kūrėjas|pinned|prisegta|edited|redaguota|\d+\s*(?:s|sec|secs|sek\.?|m|min\.?|h|hr|hrs|val\.?|d\.?|day|days|dien\.?|w|wk|wks|sav\.?|mo|mėn\.?|y|yr|yrs|m\.))$/i;

  const RESERVED_NOISE_WORDS = new Set([
    'like', 'likes', 'patinka', 'reply', 'atsakyti', 'more', 'daugiau',
    'less', 'mažiau', 'report', 'pranešti', 'share', 'dalintis', 'send',
    'siųsti', 'follow', 'sekti', 'following', 'sekama', 'edited', 'redaguota',
    'pinned', 'prisegta', 'author', 'autorius', 'creator', 'kūrėjas',
    'verified', 'patvirtinta', 'post', 'paskelbti', 'translate', 'išversti',
    'comments', 'komentarai', 'dabar', 'just'
  ]);

  function normalizeText(rawText) {
    if (!rawText || typeof rawText !== 'string') return '';
    return rawText
      .replace(/\r\n?/g, '\n')
      .replace(/[\u200B-\u200D\uFEFF]/g, '');
  }

  function cleanUsernameCandidate(raw) {
    let val = raw.trim();
    if (val.startsWith('@')) val = val.slice(1);
    return val;
  }

  function isValidUsername(candidate, allowLeadingAt) {
    if (!candidate) return false;
    const trimmed = candidate.trim();
    if (!allowLeadingAt && trimmed.startsWith('@')) return false;
    const name = cleanUsernameCandidate(trimmed);
    if (!USERNAME_RE.test(name)) return false;
    if (/^\d+$/.test(name)) return false;
    if (RESERVED_NOISE_WORDS.has(name.toLowerCase())) return false;
    return true;
  }

  function stripTrailingBadgesAndTime(line) {
    let cur = line.trim();
    let changed = true;
    while (changed) {
      changed = false;
      const next = cur.replace(INLINE_BADGE_SUFFIX_RE, '').trim();
      if (next !== cur) {
        cur = next;
        changed = true;
      }
    }
    return cur;
  }

  function classifyNoiseLine(line) {
    if (!line) return 'empty';
    if (PUNCT_SEP_RE.test(line)) return 'separator';
    if (LIKES_COUNT_RE.test(line)) return 'footer';
    if (VIEW_REPLIES_RE.test(line)) return 'footer';
    if (FOOTER_ONLY_RE.test(line)) return 'footer';
    if (NOISE_EXACT_RE.test(line)) return 'noise';
    if (TIMESTAMP_RE.test(line) || AGO_RE.test(line)) return 'timestamp';
    return null;
  }

  function hasAnyChromeNoise(lines) {
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (!l) continue;
      if (PROFILE_PIC_RE.test(l)) return true;
      const kind = classifyNoiseLine(l);
      if (kind && kind !== 'empty') return true;
    }
    return false;
  }

  function isPlainUsernameList(lines) {
    const nonEmpty = lines.filter(Boolean);
    if (nonEmpty.length === 0) return false;
    if (hasAnyChromeNoise(nonEmpty)) return false;

    let validCount = 0;
    for (let i = 0; i < nonEmpty.length; i++) {
      if (isValidUsername(nonEmpty[i], true)) {
        validCount++;
      }
    }
    return validCount / nonEmpty.length >= 0.85;
  }

  function attachStableIds(entries) {
    const seenCounts = new Map();
    return entries.map(function (entry) {
      const uname = entry.username.trim();
      const comment = (entry.comment || '').trim();
      const baseKey = uname.toLowerCase() + '|' + comment;
      const occ = seenCounts.get(baseKey) || 0;
      seenCounts.set(baseKey, occ + 1);
      return {
        id: baseKey + '#' + occ,
        username: uname,
        comment: comment
      };
    });
  }

  function parseComments(rawText) {
    const normalized = normalizeText(rawText);
    if (!normalized.trim()) return [];

    const lines = normalized.split('\n').map(function (l) {
      return l.trim();
    });

    // Greitas kelias: paprastas vartotojų vardų sąrašas po vieną eilutėje
    if (isPlainUsernameList(lines)) {
      const listEntries = [];
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line) continue;
        if (isValidUsername(line, true)) {
          listEntries.push({
            username: cleanUsernameCandidate(line),
            comment: ''
          });
        }
      }
      return attachStableIds(listEntries);
    }

    const entries = [];
    let current = null;
    let currentEnded = false;
    let pendingProfileUser = null;

    function flushCurrent() {
      if (current && current.username) {
        entries.push({
          username: current.username,
          comment: current.comment.trim()
        });
      }
      current = null;
      currentEnded = false;
    }

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      if (!line) {
        if (current && current.comment) {
          currentEnded = true;
        }
        continue;
      }

      // 1. Profilio nuotraukos eilutė visada žymi naujo komentaro pradžią
      const picMatch = line.match(PROFILE_PIC_RE);
      if (picMatch) {
        flushCurrent();
        const candidate = cleanUsernameCandidate(picMatch[1]);
        pendingProfileUser = isValidUsername(candidate, false) ? candidate : null;
        continue;
      }

      // 2. UI triukšmas / laikai / veiksmai
      const noiseKind = classifyNoiseLine(line);
      if (noiseKind) {
        if (noiseKind === 'footer') {
          if (current) currentEnded = true;
        } else if (noiseKind === 'timestamp') {
          // Laikas gali būti tarp vartotojo vardo ir komentaro arba po komentaro
          if (current && current.comment) {
            currentEnded = true;
          }
        }
        continue;
      }

      // 3. Ar eilutė prasideda "username: comment" arba "username\tcomment"?
      const inlineMatch = line.match(/^@?([a-zA-Z0-9._]{1,30})(?::\s+|\t+)(.+)$/);
      if (inlineMatch && isValidUsername(inlineMatch[1], false) && (!current || currentEnded || current.comment)) {
        flushCurrent();
        pendingProfileUser = null;
        current = {
          username: inlineMatch[1],
          comment: inlineMatch[2].trim()
        };
        currentEnded = false;
        continue;
      }

      // 4. Patikriname, ar eilutė (nuėmus laiką/ženkliukus) yra Instagram vartotojo vardas
      const cleanedUserLine = stripTrailingBadgesAndTime(line);
      const startsWithAt = line.startsWith('@');
      const looksLikeUsername = isValidUsername(cleanedUserLine, false);

      // Jei tai @draugas komentaras be teksto (pvz., "@ieva_m") iškart po vartotojo vardo
      if (startsWithAt && current && !currentEnded && current.comment === '') {
        current.comment = line;
        pendingProfileUser = null;
        continue;
      }

      // Jei turime laukiantį profilio vartotoją ir ši eilutė yra būtent tas vardas
      if (pendingProfileUser && looksLikeUsername && cleanedUserLine.toLowerCase() === pendingProfileUser.toLowerCase()) {
        flushCurrent();
        current = { username: cleanedUserLine, comment: '' };
        currentEnded = false;
        pendingProfileUser = null;
        continue;
      }

      // Naujas komentaras, jei dar neturime aktyvaus arba ankstesnis jau baigtas
      if (!current || currentEnded) {
        if (looksLikeUsername) {
          flushCurrent();
          current = { username: cleanedUserLine, comment: '' };
          currentEnded = false;
          pendingProfileUser = null;
          continue;
        }
        // Jei prieš tai buvo "profilio nuotrauka", o vardo eilutė praleista, vis tiek priskiriame tekstą
        if (pendingProfileUser) {
          flushCurrent();
          current = { username: pendingProfileUser, comment: line };
          currentEnded = false;
          pendingProfileUser = null;
          continue;
        }
      }

      // Jei vartotojo vardas ką tik pasirodė, o sekanti eilutė atrodo kaip kitas vartotojo vardas be komentaro
      if (current && !currentEnded && current.comment === '' && looksLikeUsername && !startsWithAt) {
        // Tikėtina, kad ankstesnis buvo tik vardas arba profilio kartojimas
        if (current.username.toLowerCase() === cleanedUserLine.toLowerCase()) {
          continue;
        }
      }

      // 5. Priešingu atveju – tai komentaro tekstas
      if (current) {
        if (current.comment) {
          current.comment += ' ' + line;
        } else {
          current.comment = line;
        }
        pendingProfileUser = null;
      }
    }

    flushCurrent();
    return attachStableIds(entries);
  }

  function isValidFacebookName(name) {
    if (!name) return false;
    const clean = name.replace(/\s+/g, ' ').trim();
    return clean.length >= 1 && clean.length <= 120;
  }

  function normalizeJsonUser(rawUser, platform) {
    const collapsed = String(rawUser || '').replace(/\s+/g, ' ').trim();
    if (!collapsed) return '';
    if (platform === 'facebook' || /\s/.test(collapsed) || /[^\x00-\x7F]/.test(collapsed)) {
      return isValidFacebookName(collapsed) ? collapsed : '';
    }
    const cleaned = cleanUsernameCandidate(collapsed);
    return isValidUsername(cleaned, false) ? cleaned : '';
  }

  function parseJsonContent(rawJson) {
    if (!rawJson || typeof rawJson !== 'string') {
      throw new Error('Tuščias JSON failas.');
    }
    const parsed = JSON.parse(rawJson);
    let items = null;
    let defaultPlatform = 'instagram';
    if (Array.isArray(parsed)) {
      items = parsed;
    } else if (parsed && typeof parsed === 'object') {
      if (typeof parsed.platform === 'string') {
        defaultPlatform = parsed.platform.trim().toLowerCase() || 'instagram';
      }
      if (Array.isArray(parsed.comments)) {
        items = parsed.comments;
      } else if (Array.isArray(parsed.data)) {
        items = parsed.data;
      } else if (Array.isArray(parsed.contests)) {
        const collected = [];
        let firstPlatform = '';
        for (let ci = 0; ci < parsed.contests.length; ci++) {
          const contest = parsed.contests[ci];
          if (!contest || typeof contest !== 'object' || !Array.isArray(contest.comments)) continue;
          const contestPlatform = String(contest.platform || defaultPlatform || 'instagram').trim().toLowerCase() || 'instagram';
          if (!firstPlatform) firstPlatform = contestPlatform;
          for (let j = 0; j < contest.comments.length; j++) {
            const c = contest.comments[j];
            if (!c || typeof c !== 'object') continue;
            collected.push(Object.assign({ platform: contestPlatform }, c));
          }
        }
        if (firstPlatform && typeof parsed.platform !== 'string') {
          defaultPlatform = firstPlatform;
        }
        items = collected;
      }
    }
    if (!items) {
      throw new Error('JSON faile nerastas komentarų masyvas („comments“, „data“ arba „contests“).');
    }

    const entries = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (!item || typeof item !== 'object') continue;
      const platform = String(item.platform || defaultPlatform || 'instagram').trim().toLowerCase();
      const rawUser = String(
        item.username || (item.from && (item.from.username || item.from.name)) || ''
      ).trim();
      const username = normalizeJsonUser(rawUser, platform);
      if (!username) continue;
      const comment = String(
        item.text !== undefined
          ? item.text
          : (item.message !== undefined ? item.message : (item.comment || ''))
      ).trim();
      entries.push({
        id: item.id ? String(item.id) : '',
        username: username,
        comment: comment,
        timestamp: item.timestamp
          ? String(item.timestamp)
          : (item.created_time ? String(item.created_time) : ''),
        platform: platform
      });
    }

    const withStable = attachStableIds(entries);
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].id) {
        const prefix = entries[i].platform === 'facebook' ? 'fb:' : 'ig:';
        withStable[i].id = prefix + entries[i].id;
      }
      if (entries[i].timestamp) {
        withStable[i].timestamp = entries[i].timestamp;
      }
      withStable[i].platform = entries[i].platform;
    }
    return withStable;
  }

  function parseCsvRows(text) {
    const clean = text.replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
      const ch = clean[i];
      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 < clean.length && clean[i + 1] === '"') {
            field += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          field += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ',') {
          row.push(field);
          field = '';
        } else if (ch === '\r' || ch === '\n') {
          if (ch === '\r' && i + 1 < clean.length && clean[i + 1] === '\n') {
            i++;
          }
          row.push(field);
          if (row.some(function (c) { return c !== ''; })) {
            rows.push(row);
          }
          row = [];
          field = '';
        } else {
          field += ch;
        }
      }
    }
    row.push(field);
    if (row.some(function (c) { return c !== ''; })) {
      rows.push(row);
    }
    return rows;
  }

  function parseCsvContent(rawCsv) {
    if (!rawCsv || typeof rawCsv !== 'string') {
      throw new Error('Tuščias CSV failas.');
    }
    const rows = parseCsvRows(rawCsv);
    if (rows.length === 0) return [];

    const header = rows[0].map(function (h) { return h.trim().toLowerCase(); });
    let userIdx = header.indexOf('username');
    let textIdx = header.indexOf('text');
    if (textIdx === -1) textIdx = header.indexOf('comment');
    if (textIdx === -1) textIdx = header.indexOf('message');
    const idIdx = header.indexOf('id');
    const tsIdx = header.indexOf('timestamp');
    const platformIdx = header.indexOf('platform');

    let startRow = 1;
    if (userIdx === -1) {
      // CSV be antraštės: laikome, kad 1 stulpelis – username, 2 – tekstas
      userIdx = 0;
      textIdx = rows[0].length > 1 ? 1 : -1;
      startRow = 0;
    }

    const entries = [];
    for (let i = startRow; i < rows.length; i++) {
      const cols = rows[i];
      const platform = platformIdx !== -1 && cols[platformIdx]
        ? String(cols[platformIdx]).trim().toLowerCase()
        : 'instagram';
      const username = normalizeJsonUser(cols[userIdx] || '', platform);
      if (!username) continue;
      const comment = textIdx !== -1 && cols[textIdx] !== undefined ? String(cols[textIdx]).trim() : '';
      entries.push({
        id: idIdx !== -1 && cols[idIdx] ? String(cols[idIdx]).trim() : '',
        username: username,
        comment: comment,
        timestamp: tsIdx !== -1 && cols[tsIdx] ? String(cols[tsIdx]).trim() : '',
        platform: platform
      });
    }

    const withStable = attachStableIds(entries);
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].id) {
        const prefix = entries[i].platform === 'facebook' ? 'fb:' : 'ig:';
        withStable[i].id = prefix + entries[i].id;
      }
      if (entries[i].timestamp) {
        withStable[i].timestamp = entries[i].timestamp;
      }
      withStable[i].platform = entries[i].platform;
    }
    return withStable;
  }

  function applyFilters(entries, options) {
    const opts = options || {};
    const deletedSet = opts.deletedIds instanceof Set ? opts.deletedIds : new Set(opts.deletedIds || []);
    const ownRaw = (opts.ownUsername || '').trim();
    const ownSet = new Set(
      ownRaw
        .split(/[,;\n]+/)
        .map(function (u) { return u.trim().replace(/^@+/, '').toLowerCase(); })
        .filter(Boolean)
    );

    const stats = {
      totalParsed: entries.length,
      removedOwn: 0,
      removedNoMention: 0,
      removedDuplicates: 0,
      removedManual: 0,
      finalCount: 0
    };

    let list = entries.slice();

    // 1. Pašalinti nurodytų paskyrų komentarus
    if (opts.excludeOwnAccount && ownSet.size > 0) {
      const next = [];
      for (let i = 0; i < list.length; i++) {
        if (ownSet.has(list[i].username.toLowerCase())) {
          stats.removedOwn++;
        } else {
          next.push(list[i]);
        }
      }
      list = next;
    }

    // 2. Palikti tik komentarus su pažymėtu draugu (@)
    if (opts.requireMention) {
      const next = [];
      for (let i = 0; i < list.length; i++) {
        if (list[i].comment && list[i].comment.indexOf('@') !== -1) {
          next.push(list[i]);
        } else {
          stats.removedNoMention++;
        }
      }
      list = next;
    }

    // 3. Pašalinti dublikatus (1 vartotojas = 1 šansas)
    if (opts.removeDuplicates) {
      const seen = new Set();
      const next = [];
      for (let i = 0; i < list.length; i++) {
        const key = list[i].username.toLowerCase();
        if (seen.has(key)) {
          stats.removedDuplicates++;
        } else {
          seen.add(key);
          next.push(list[i]);
        }
      }
      list = next;
    }

    // 4. Rankiniu būdu ištrinti įrašai
    if (deletedSet.size > 0) {
      const next = [];
      for (let i = 0; i < list.length; i++) {
        if (deletedSet.has(list[i].id)) {
          stats.removedManual++;
        } else {
          next.push(list[i]);
        }
      }
      list = next;
    }

    stats.finalCount = list.length;
    return { filtered: list, stats: stats };
  }

  const SAMPLE_DATA = [
    "ruta_kazlauskaite's profile picture",
    "ruta_kazlauskaite",
    "Labai norėčiau šio prizo! @ieva.m @lukas_p",
    "2 d.",
    "4 patinka",
    "Atsakyti",
    "Žiūrėti vertimą",
    "",
    "mantas.vaicekauskas profilio nuotrauka",
    "mantas.vaicekauskas",
    "1 d.",
    "Bandau laimę! @dovile_k",
    "2 likes",
    "Reply",
    "See translation",
    "Peržiūrėti atsakymus (2)",
    "",
    "bubiai.eu",
    "Sėkmės visiems dalyviams!",
    "1 d.",
    "Patinka",
    "Atsakyti",
    "",
    "gabriele_design",
    "Puikus konkursas, labai dalyvauju!",
    "22 val.",
    "Atsakyti",
    "",
    "tomas.b",
    "@karolina_v @andrius99",
    "18 val.",
    "1 patinka",
    "Atsakyti",
    "",
    "ruta_kazlauskaite",
    "Dar kartą bandau laimę @migle_s",
    "16 val.",
    "Atsakyti",
    "",
    "dominykas_fit Verified",
    "Koks nuostabus konkursas @paulius.fit",
    "14 val.",
    "5 patinka",
    "Atsakyti",
    "See translation",
    "",
    "justina.p's profile picture",
    "justina.p",
    "Būtų tobula dovana gimtadieniui @austejja",
    "12 val.",
    "Atsakyti",
    "",
    "edgaras_photo",
    "Super! @laura_photo",
    "9 val.",
    "3 likes",
    "Reply",
    "",
    "viktorija.lt",
    "Tikiuosi šįkart pasiseks @simona_b",
    "6 val.",
    "Atsakyti",
    "Žiūrėti vertimą",
    "",
    "rokas_music",
    "Dalyvauju!",
    "4 val.",
    "Atsakyti",
    "",
    "agne.style profilio nuotrauka",
    "agne.style",
    "Ačiū už tokias gražias dovanas @monika_st",
    "3 val.",
    "2 patinka",
    "Atsakyti",
    "",
    "kestutis_dev",
    "@aurimas_js @tadas_ui važiuojam!",
    "2 val.",
    "Atsakyti",
    "",
    "emilija_art",
    "Labai gražu, sėkmės visiems @greta_art",
    "1 val.",
    "1 patinka",
    "Atsakyti",
    "",
    "dovydas.k",
    "@martynas.k",
    "35 min.",
    "Atsakyti",
    "",
    "ugne_travel",
    "Šito man tikrai reikia kelionei @linas_travel",
    "18 min.",
    "Atsakyti",
    "",
    "patricija_m",
    "Labai noriu laimėti! @kornelija_r",
    "5 min.",
    "Atsakyti"
  ].join('\n');

  function normalizeContestEntries(contest) {
    if (!contest || !Array.isArray(contest.comments)) return [];
    const platform = String(contest.platform || 'instagram').trim().toLowerCase();
    const contestKey = String(contest.id || platform);
    const out = [];
    for (let i = 0; i < contest.comments.length; i++) {
      const item = contest.comments[i];
      if (!item || typeof item !== 'object') continue;
      const username = normalizeJsonUser(item.username || '', platform);
      if (!username) continue;
      out.push({
        id: contestKey + '#' + i,
        username: username,
        comment: String(item.text !== undefined ? item.text : (item.comment || '')).trim(),
        timestamp: item.timestamp ? String(item.timestamp) : '',
        platform: platform
      });
    }
    return out;
  }

  window.Konkursas = window.Konkursas || {};
  window.Konkursas.parser = {
    parseComments: parseComments,
    parseJsonContent: parseJsonContent,
    parseCsvContent: parseCsvContent,
    normalizeContestEntries: normalizeContestEntries,
    applyFilters: applyFilters,
    SAMPLE_DATA: SAMPLE_DATA
  };
})();
