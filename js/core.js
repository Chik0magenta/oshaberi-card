/*
 * おしゃべりカード — game core (DOM-free)
 * Shuffling, deck building, state validation, Japanese phrase segmentation.
 * Works in the browser (window.OshaberiCore) and in Node (module.exports) for tests.
 */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.OshaberiCore = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var STATE_VERSION = 1;
  var TEXT_SIZES = ['md', 'lg'];

  /* ── Randomness ─────────────────────────────────────────── */
  function cryptoRandom() {
    var c = typeof globalThis !== 'undefined' ? globalThis.crypto : null;
    if (c && typeof c.getRandomValues === 'function') {
      var buf = new Uint32Array(1);
      c.getRandomValues(buf);
      return buf[0] / 4294967296;
    }
    return Math.random();
  }

  /** Fisher–Yates. Returns a new array. */
  function shuffle(list, rand) {
    rand = rand || cryptoRandom;
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /* ── Deck building ──────────────────────────────────────── */
  /** About one special card per seven general cards, at least one. */
  function specialCountFor(generalCount, available) {
    if (generalCount <= 0 || available <= 0) return 0;
    return Math.min(available, Math.max(1, Math.round(generalCount / 7)));
  }

  /** Pick `count` specials, cycling through types so the mix stays varied. */
  function pickSpecials(specials, count, rand) {
    var byType = {};
    var order = [];
    shuffle(specials, rand).forEach(function (s) {
      if (!byType[s.type]) { byType[s.type] = []; order.push(s.type); }
      byType[s.type].push(s);
    });
    var picked = [];
    var progress = true;
    while (picked.length < count && progress) {
      progress = false;
      for (var i = 0; i < order.length && picked.length < count; i++) {
        var q = byType[order[i]];
        if (q.length) { picked.push(q.shift()); progress = true; }
      }
    }
    return shuffle(picked, rand);
  }

  /**
   * Build a shuffled deck (array of card ids) for the given settings.
   * Specials are spread through the deck: never first, never back-to-back.
   */
  function buildDeck(data, settings, rand) {
    rand = rand || cryptoRandom;
    var cats = {};
    (settings.categories || []).forEach(function (id) { cats[id] = true; });
    var general = shuffle(
      data.cards.filter(function (c) { return cats[c.category]; }).map(function (c) { return c.id; }),
      rand
    );
    if (!general.length) return [];
    if (!settings.specials || !data.specials || !data.specials.length) return general;

    var specials = pickSpecials(data.specials, specialCountFor(general.length, data.specials.length), rand)
      .map(function (s) { return s.id; });
    var n = general.length;
    var k = specials.length;
    var seg = n / (k + 1);
    var positions = [];
    var prev = 0;
    for (var i = 0; i < k; i++) {
      var p = Math.round(seg * (i + 1) + (rand() - 0.5) * seg * 0.7);
      p = Math.min(n, Math.max(prev + 1, p));
      positions.push(p);
      prev = p;
    }
    var deck = [];
    var si = 0;
    for (var g = 0; g <= n; g++) {
      while (si < k && positions[si] === g) deck.push(specials[si++]);
      if (g < n) deck.push(general[g]);
    }
    while (si < k) deck.push(specials[si++]);
    return deck;
  }

  /* ── State ──────────────────────────────────────────────── */
  function allCategoryIds(data) {
    return data.categories.map(function (c) { return c.id; });
  }

  function defaultSettings(data) {
    return { categories: allCategoryIds(data), specials: true, textSize: 'md' };
  }

  function sanitizeSettings(raw, data) {
    var def = defaultSettings(data);
    if (!raw || typeof raw !== 'object') return def;
    var known = {};
    allCategoryIds(data).forEach(function (id) { known[id] = true; });
    var seen = {};
    var cats = Array.isArray(raw.categories)
      ? raw.categories.filter(function (id) {
          if (typeof id !== 'string' || !known[id] || seen[id]) return false;
          seen[id] = true;
          return true;
        })
      : [];
    return {
      categories: cats.length ? cats : def.categories,
      specials: typeof raw.specials === 'boolean' ? raw.specials : def.specials,
      textSize: TEXT_SIZES.indexOf(raw.textSize) >= 0 ? raw.textSize : def.textSize
    };
  }

  function isInt(n) { return typeof n === 'number' && isFinite(n) && Math.floor(n) === n; }

  /**
   * Validate a saved session against the current card data.
   * Unknown / duplicate ids are dropped, counters are clamped. Returns null if unusable.
   */
  function sanitizeSession(raw, data) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.deck)) return null;
    var known = {};
    data.cards.forEach(function (c) { known[c.id] = true; });
    (data.specials || []).forEach(function (c) { known[c.id] = true; });

    var drawnRaw = isInt(raw.drawn) ? Math.max(0, Math.min(raw.drawn, raw.deck.length)) : 0;
    var seen = {};
    var deck = [];
    var drawn = 0;
    raw.deck.forEach(function (id, idx) {
      if (typeof id !== 'string' || !known[id] || seen[id]) return;
      seen[id] = true;
      deck.push(id);
      if (idx < drawnRaw) drawn++;
    });
    if (!deck.length) return null;

    var cursor = isInt(raw.cursor) ? raw.cursor : drawn - 1;
    cursor = drawn === 0 ? -1 : Math.max(0, Math.min(cursor, drawn - 1));
    return {
      deck: deck,
      drawn: drawn,
      cursor: cursor,
      finished: raw.finished === true,
      startedAt: isInt(raw.startedAt) ? raw.startedAt : Date.now()
    };
  }

  function createSession(data, settings, rand) {
    var deck = buildDeck(data, settings, rand);
    if (!deck.length) return null;
    return { deck: deck, drawn: 0, cursor: -1, finished: false, startedAt: Date.now() };
  }

  var SCREENS = ['start', 'game', 'end'];

  /**
   * Parse the persisted JSON string. Never throws.
   * Returns { state, recovered } — recovered=true when saved data existed but was damaged.
   */
  function parseState(json, data) {
    var fresh = { version: STATE_VERSION, settings: defaultSettings(data), session: null, screen: 'start' };
    if (json == null || json === '') return { state: fresh, recovered: false };
    var raw;
    try { raw = JSON.parse(json); } catch (e) { return { state: fresh, recovered: true }; }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { state: fresh, recovered: true };

    var recovered = false;
    var settings = sanitizeSettings(raw.settings, data);
    var session = null;
    if (raw.session != null) {
      session = sanitizeSession(raw.session, data);
      if (!session) recovered = true;
    }
    var screen = SCREENS.indexOf(raw.screen) >= 0 ? raw.screen : 'start';
    if (!session && screen !== 'start') screen = 'start';
    if (session && screen === 'game' && session.drawn === 0) screen = 'start';
    return {
      state: { version: STATE_VERSION, settings: settings, session: session, screen: screen },
      recovered: recovered
    };
  }

  /* ── Japanese line breaking ─────────────────────────────── */
  var HIRA = /[ぁ-ゟ]/;
  var KANJI = /[㐀-䶿一-鿿々]/;
  var OPEN = /[「『（(【〈]/;
  var CLOSE_PUNCT = /[、。，．！？!?」』）)】〉・]/;
  var SENTENCE_PUNCT = /[、。，．！？!?・]/;
  var PARTICLE = /[はがをにでともへやかな]/;   // な: 有名な｜食べ物
  var PREFIX = /[おご]/;
  // formal noun + particle, followed by a kana verb: 「ことは｜ありますか」
  var NOUN_PARTICLE = /(こと|もの|ところ|とき)[はがをもに]$/;

  /**
   * Split Japanese text into phrase-like chunks so lines wrap at natural points
   * (a light, dictionary-free take on BudouX). Used with `word-break: keep-all` + <wbr>.
   */
  function segmentJa(text) {
    var chunks = [];
    var cur = '';
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      var n = text[i + 1];
      cur += c;
      if (n === undefined) break;
      var p = text[i - 1] || '';
      var nn = text[i + 2] || '';
      var brk = false;
      if (CLOSE_PUNCT.test(c)) {
        // after 、。？ always; after a closing bracket only if no particle follows (「好き」と)
        brk = !CLOSE_PUNCT.test(n) && (SENTENCE_PUNCT.test(c) || !HIRA.test(n));
      } else if (HIRA.test(c) && !HIRA.test(n) && !CLOSE_PUNCT.test(n) && n !== 'ー' && n !== ' ') {
        brk = c !== 'の' &&                                   // 休みの日
          !(PREFIX.test(c) && (cur.length === 1 || !HIRA.test(p))) && // お正月, ご飯
          !(KANJI.test(p) && KANJI.test(n) && !PARTICLE.test(c)); // 食べ物, 思い出
      } else if (HIRA.test(n) && NOUN_PARTICLE.test(cur) && cur.length > 3) {
        brk = true;
      } else if (HIRA.test(c) && PREFIX.test(n) && KANJI.test(nn) && cur.length > 1) {
        brk = true;                                           // 買う｜お土産
      } else if (OPEN.test(n) && !OPEN.test(c)) {
        brk = true;
      }
      if (brk) { chunks.push(cur); cur = ''; }
    }
    if (cur) chunks.push(cur);
    return chunks;
  }

  return {
    STATE_VERSION: STATE_VERSION,
    random: cryptoRandom,
    shuffle: shuffle,
    specialCountFor: specialCountFor,
    pickSpecials: pickSpecials,
    buildDeck: buildDeck,
    defaultSettings: defaultSettings,
    sanitizeSettings: sanitizeSettings,
    sanitizeSession: sanitizeSession,
    createSession: createSession,
    parseState: parseState,
    segmentJa: segmentJa
  };
});
