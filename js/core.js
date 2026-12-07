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
  var DEFAULT_COUNT = 20;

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
   * How a deck of the requested size splits into question and special cards.
   * settings.count: a number of cards, or 'all' (default) for every selected card.
   *   max       — largest possible deck for these categories (all questions + their specials)
   *   general   — question cards in the deck, special — special cards, total = general + special
   *   capped    — the requested count was larger than max
   */
  function deckPlan(data, settings) {
    var cats = {};
    (settings.categories || []).forEach(function (id) { cats[id] = true; });
    var available = data.cards.filter(function (c) { return cats[c.category]; }).length;
    var spAvailable = settings.specials && data.specials ? data.specials.length : 0;
    var maxSp = specialCountFor(available, spAvailable);
    var max = available + maxSp;
    if (!available) return { general: 0, special: 0, total: 0, max: 0, available: 0, capped: false };

    var all = settings.count == null || settings.count === 'all';
    var want = all ? max : settings.count;
    var total = Math.max(1, Math.min(want, max));
    var special = 0;
    if (maxSp) {
      // about one special per eight cards; none in very short decks
      special = total === max ? maxSp : Math.min(maxSp, Math.round(total / 8));
      special = total < 5 ? 0 : Math.max(1, special);
    }
    var general = total - special;
    if (general > available) { general = available; special = total - general; }
    return { general: general, special: special, total: total, max: max, available: available, capped: !all && want > max };
  }

  /**
   * (If `count` is smaller than the number of categories, picks are purely random.)
   * Pick `count` question cards spread as evenly as possible over the selected
   * categories, and order them in shuffled "rounds" (each round visits every
   * category once in random order), so the mix stays even however far the
   * group gets, and the same category is never drawn twice in a row while
   * another one is still available.
   */
  function balancedGeneral(data, categories, count, rand) {
    var pools = {};
    categories.forEach(function (id) { pools[id] = []; });
    data.cards.forEach(function (c) { if (pools[c.category]) pools[c.category].push(c.id); });
    var cats = categories.filter(function (id) { return pools[id].length; });

    // Too few cards to give every category even one: no fair ratio exists,
    // so draw purely at random from all selected cards instead.
    if (count < cats.length) {
      var all = [];
      cats.forEach(function (id) { all = all.concat(pools[id]); });
      return shuffle(all, rand).slice(0, count);
    }

    cats.forEach(function (id) { pools[id] = shuffle(pools[id], rand); });

    // quotas: hand out one card per category per pass (random order) until count is reached
    var quota = {};
    cats.forEach(function (id) { quota[id] = 0; });
    var left = count;
    var progress = true;
    while (left > 0 && progress) {
      progress = false;
      var pass = shuffle(cats, rand);
      for (var i = 0; i < pass.length && left > 0; i++) {
        if (quota[pass[i]] < pools[pass[i]].length) { quota[pass[i]]++; left--; progress = true; }
      }
    }

    // order: rounds over the categories that still have picks left
    var picks = {};
    cats.forEach(function (id) { picks[id] = pools[id].slice(0, quota[id]); });
    var seq = [];
    var last = null;
    for (;;) {
      var round = shuffle(cats.filter(function (id) { return picks[id].length; }), rand);
      if (!round.length) break;
      if (round.length > 1 && round[0] === last) {
        var t = round[0]; round[0] = round[1]; round[1] = t;
      }
      round.forEach(function (id) { seq.push(picks[id].shift()); });
      last = round[round.length - 1];
    }
    return seq;
  }

  /**
   * Build a deck (array of card ids) for the given settings.
   * Questions are balanced across categories (see balancedGeneral);
   * specials are spread through the deck: never first, never back-to-back.
   */
  function buildDeck(data, settings, rand) {
    rand = rand || cryptoRandom;
    var plan = deckPlan(data, settings);
    if (!plan.total) return [];
    var general = balancedGeneral(data, settings.categories || [], plan.general, rand);
    if (!plan.special) return general;

    var specials = pickSpecials(data.specials, plan.special, rand)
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
    return { categories: allCategoryIds(data), specials: true, textSize: 'md', count: DEFAULT_COUNT };
  }

  /** 'all' or a whole number of cards (1–999). */
  function sanitizeCount(v, fallback) {
    if (v === 'all') return 'all';
    return isInt(v) && v >= 1 && v <= 999 ? v : fallback;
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
      textSize: TEXT_SIZES.indexOf(raw.textSize) >= 0 ? raw.textSize : def.textSize,
      // saves from before the count setting existed used the whole deck
      count: raw.count === undefined ? 'all' : sanitizeCount(raw.count, def.count)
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
    deckPlan: deckPlan,
    balancedGeneral: balancedGeneral,
    buildDeck: buildDeck,
    DEFAULT_COUNT: DEFAULT_COUNT,
    defaultSettings: defaultSettings,
    sanitizeSettings: sanitizeSettings,
    sanitizeSession: sanitizeSession,
    createSession: createSession,
    parseState: parseState,
    segmentJa: segmentJa
  };
});
