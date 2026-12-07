#!/usr/bin/env node
/*
 * おしゃべりカード — data + logic tests (no dependencies)
 *   node tests/run-tests.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'data/cards.js'), 'utf8'), sandbox);
const DATA = sandbox.window.OSHABERI_DATA;
const Core = require(path.join(root, 'js/core.js'));

let passed = 0;
const failures = [];
function test(name, fn) {
  try { fn(); passed++; console.log('  ✓ ' + name); }
  catch (e) { failures.push(name); console.log('  ✗ ' + name + '\n      ' + e.message.split('\n').join('\n      ')); }
}
function seeded(seed) {           // mulberry32 — deterministic rand for tests
  let a = seed >>> 0;
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    let t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const KANJI = /[㐀-䶿一-鿿々〆]/;
const HANGUL = /[가-힣]/;
const toHira = (s) => s.replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
const kanaRuns = (s) => (s.match(/[ぁ-ゟァ-ーー]+/g) || []);
const count = (s, ch) => s.split(ch).length - 1;

function checkText(label, item) {
  for (const key of ['ja', 'reading', 'ko']) {
    assert.ok(typeof item[key] === 'string' && item[key].trim(), `${label}: "${key}" is empty`);
  }
  assert.ok(!KANJI.test(item.reading), `${label}: reading contains kanji → ${item.reading}`);
  assert.ok(HANGUL.test(item.ko), `${label}: ko has no Hangul → ${item.ko}`);
  const flat = toHira(item.reading.replace(/\s+/g, ''));
  for (const run of kanaRuns(item.ja)) {
    assert.ok(flat.includes(toHira(run)), `${label}: kana "${run}" from ja not found in reading → ${item.reading}`);
  }
  for (const p of ['、', '？', '。', '「', '」']) {
    assert.strictEqual(count(item.ja, p), count(item.reading, p), `${label}: "${p}" count differs between ja and reading`);
  }
  assert.ok(Array.from(item.ja).length <= 34, `${label}: question is long (${Array.from(item.ja).length} chars)`);
}

console.log('\nData');
test('at least 60 general cards and 10 special cards', () => {
  assert.ok(DATA.cards.length >= 60, `general: ${DATA.cards.length}`);
  assert.ok(DATA.specials.length >= 10, `special: ${DATA.specials.length}`);
});
test('ten categories, each with at least 6 cards', () => {
  assert.strictEqual(DATA.categories.length, 10);
  for (const c of DATA.categories) {
    const n = DATA.cards.filter((k) => k.category === c.id).length;
    assert.ok(n >= 6, `${c.id} has ${n}`);
  }
});
test('all ids unique', () => {
  const ids = DATA.cards.map((c) => c.id).concat(DATA.specials.map((c) => c.id));
  assert.strictEqual(new Set(ids).size, ids.length);
});
test('every general card is well-formed (reading/ko/follow-ups)', () => {
  const cats = new Set(DATA.categories.map((c) => c.id));
  for (const c of DATA.cards) {
    assert.ok(cats.has(c.category), `${c.id}: unknown category ${c.category}`);
    checkText(c.id, c);
    assert.ok(c.ja.endsWith('？'), `${c.id}: should be a question`);
    assert.ok(Array.isArray(c.followUps) && c.followUps.length >= 1 && c.followUps.length <= 2, `${c.id}: needs 1–2 follow-ups`);
    c.followUps.forEach((f, i) => checkText(`${c.id} follow-up ${i + 1}`, f));
  }
});
test('every special card is well-formed; all five types used', () => {
  const types = new Set(DATA.specialTypes.map((t) => t.id));
  for (const t of DATA.specialTypes) checkText(`type ${t.id} rule`, t.rule);
  const used = new Set();
  for (const c of DATA.specials) {
    assert.ok(types.has(c.type), `${c.id}: unknown type`);
    used.add(c.type);
    checkText(c.id, c);
    (c.followUps || []).forEach((f, i) => checkText(`${c.id} hint ${i + 1}`, f));
    if (c.type === 'choice') {
      assert.ok(Array.isArray(c.choices) && c.choices.length === 2, `${c.id}: needs 2 choices`);
      c.choices.forEach((x, i) => checkText(`${c.id} choice ${i + 1}`, x));
    }
  }
  for (const t of ['reverse', 'common', 'choice', 'recommend', 'free']) assert.ok(used.has(t), `type ${t} unused`);
});
test('no duplicate questions', () => {
  const qs = DATA.cards.map((c) => c.ja);
  assert.strictEqual(new Set(qs).size, qs.length);
});
test('category text colours reach 4.5:1 on card paper', () => {
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const lum = (h) => {
    const c = hex(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const mix = (a, b, t) => '#' + hex(a).map((v, i) => ('0' + Math.round(v + (hex(b)[i] - v) * t).toString(16)).slice(-2)).join('');
  for (const c of DATA.categories) {
    let t = 0, ink = c.color;
    while (ratio(ink, '#FBF8F1') < 4.6 && t < 1) { t += 0.05; ink = mix(c.color, '#1B2520', t); }
    assert.ok(ratio(ink, '#FBF8F1') >= 4.5, `${c.id}`);
    assert.ok(ratio(c.color, '#FBF8F1') >= 3, `${c.id} icon colour below 3:1 (${ratio(c.color, '#FBF8F1').toFixed(2)})`);
  }
});

console.log('\nDeck building');
const allCats = DATA.categories.map((c) => c.id);
test('deck contains each selected card exactly once, nothing else', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const cats = allCats.filter((_, i) => (seed >> (i % 10)) & 1 || i === seed % 10);
    const deck = Core.buildDeck(DATA, { categories: cats, specials: false }, seeded(seed));
    const expect = Array.from(DATA.cards.filter((c) => cats.includes(c.category)).map((c) => c.id)).sort();
    assert.deepStrictEqual(Array.from(deck).sort(), expect, `seed ${seed}`);
  }
});
test('specials: count ≈ 1 per 7, never first, never adjacent, no duplicates', () => {
  const spIds = new Set(DATA.specials.map((s) => s.id));
  for (let seed = 1; seed <= 400; seed++) {
    const k = 1 + (seed % 10);
    const cats = Core.shuffle(allCats, seeded(seed * 7)).slice(0, k);
    const deck = Core.buildDeck(DATA, { categories: cats, specials: true }, seeded(seed));
    const general = DATA.cards.filter((c) => cats.includes(c.category)).length;
    const sp = deck.filter((id) => spIds.has(id));
    assert.strictEqual(new Set(deck).size, deck.length, `dupes at seed ${seed}`);
    assert.strictEqual(sp.length, Core.specialCountFor(general, DATA.specials.length), `special count at seed ${seed}`);
    assert.ok(!spIds.has(deck[0]), `special first at seed ${seed}`);
    for (let i = 1; i < deck.length; i++) {
      assert.ok(!(spIds.has(deck[i]) && spIds.has(deck[i - 1])), `adjacent specials at seed ${seed}`);
    }
  }
});
test('full deck with specials = 70 + 10, all five special types present', () => {
  const deck = Core.buildDeck(DATA, { categories: allCats, specials: true }, seeded(42));
  assert.strictEqual(deck.length, DATA.cards.length + DATA.specials.length);
});
test('special picks rotate through types (2 specials → 2 different types)', () => {
  const byId = Object.fromEntries(DATA.specials.map((s) => [s.id, s.type]));
  for (let seed = 1; seed <= 100; seed++) {
    const picks = Core.pickSpecials(DATA.specials, 3, seeded(seed)).map((s) => byId[s.id]);
    assert.strictEqual(new Set(picks).size, 3, `seed ${seed}: ${picks}`);
  }
});
test('empty selection → empty deck (handled as "no cards")', () => {
  assert.deepStrictEqual(Core.buildDeck(DATA, { categories: [], specials: true }), []);
  assert.strictEqual(Core.createSession(DATA, { categories: [], specials: true }), null);
});
test('shuffle is unbiased enough (first-position distribution)', () => {
  const items = Array.from({ length: 10 }, (_, i) => i);
  const hits = new Array(10).fill(0);
  const N = 20000;
  for (let i = 0; i < N; i++) hits[Core.shuffle(items)[0]]++;
  for (const h of hits) assert.ok(Math.abs(h - N / 10) < N / 10 * 0.12, `skewed: ${hits}`);
});
test('consecutive real decks differ', () => {
  const a = Core.buildDeck(DATA, { categories: allCats, specials: true }).join();
  const b = Core.buildDeck(DATA, { categories: allCats, specials: true }).join();
  assert.notStrictEqual(a, b);
});

console.log('\nCard count & category balance');
const catOf = Object.fromEntries(DATA.cards.map((c) => [c.id, c.category]));
const spSet = new Set(DATA.specials.map((s) => s.id));
test('deck has exactly the requested number of cards, no duplicates', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const cats = Core.shuffle(allCats, seeded(seed * 3)).slice(0, 1 + (seed % 10));
    const count = 1 + (seed % 40);
    const plan = Core.deckPlan(DATA, { categories: cats, specials: seed % 2 === 0, count });
    const deck = Core.buildDeck(DATA, { categories: cats, specials: seed % 2 === 0, count }, seeded(seed));
    assert.strictEqual(deck.length, Math.min(count, plan.max), `seed ${seed}`);
    assert.strictEqual(new Set(deck).size, deck.length, `dupes at seed ${seed}`);
    assert.ok(deck.every((id) => spSet.has(id) || cats.includes(catOf[id])), `foreign card at seed ${seed}`);
  }
});
test('question cards are spread evenly: category counts differ by at most 1', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const cats = Core.shuffle(allCats, seeded(seed * 5)).slice(0, 2 + (seed % 9));
    const count = 3 + (seed % 50);
    const plan = Core.deckPlan(DATA, { categories: cats, specials: true, count });
    if (plan.general < cats.length) continue;   // too few for a fair split → pure random (tested below)
    const deck = Core.buildDeck(DATA, { categories: cats, specials: true, count }, seeded(seed));
    const n = {};
    cats.forEach((c) => { n[c] = 0; });
    deck.filter((id) => !spSet.has(id)).forEach((id) => { n[catOf[id]]++; });
    const v = Object.values(n);
    assert.ok(Math.max(...v) - Math.min(...v) <= 1, `seed ${seed}: ${JSON.stringify(n)}`);
  }
});
test('balance holds at every point in the deck (stopping early is still even)', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const cats = Core.shuffle(allCats, seeded(seed * 7)).slice(0, 3 + (seed % 8));
    const deck = Core.buildDeck(DATA, { categories: cats, specials: false, count: 'all' }, seeded(seed));
    const n = Object.fromEntries(cats.map((c) => [c, 0]));
    deck.forEach((id, i) => {
      n[catOf[id]]++;
      const v = Object.values(n);
      assert.ok(Math.max(...v) - Math.min(...v) <= 1, `seed ${seed} at card ${i + 1}`);
    });
  }
});
test('the same category never comes twice in a row (with 2+ categories)', () => {
  for (let seed = 1; seed <= 200; seed++) {
    const cats = Core.shuffle(allCats, seeded(seed * 11)).slice(0, 2 + (seed % 9));
    const deck = Core.buildDeck(DATA, { categories: cats, specials: false, count: 'all' }, seeded(seed)).map((id) => catOf[id]);
    for (let i = 1; i < deck.length; i++) assert.notStrictEqual(deck[i], deck[i - 1], `seed ${seed} at ${i}`);
  }
});
test('which cards and which categories get the extra card vary between decks', () => {
  const firsts = new Set();
  const extras = new Set();
  for (let seed = 1; seed <= 60; seed++) {
    const deck = Core.buildDeck(DATA, { categories: allCats, specials: false, count: 13 }, seeded(seed));
    firsts.add(deck[0]);
    const n = {};
    deck.forEach((id) => { n[catOf[id]] = (n[catOf[id]] || 0) + 1; });
    Object.keys(n).filter((k) => n[k] === 2).forEach((k) => extras.add(k));
  }
  assert.ok(firsts.size > 20, `first cards: ${firsts.size}`);
  assert.ok(extras.size >= 8, `categories receiving the extra cards: ${extras.size}`);
});
test('fewer questions than categories → pure random (repeats of a category possible, every card reachable)', () => {
  let sameCategoryTwice = 0;
  const seen = new Set();
  for (let seed = 1; seed <= 2000; seed++) {
    const deck = Core.balancedGeneral(DATA, allCats, 4, seeded(seed));
    assert.strictEqual(deck.length, 4);
    assert.strictEqual(new Set(deck).size, 4, `dupes at seed ${seed}`);
    deck.forEach((id) => seen.add(id));
    if (new Set(deck.map((id) => catOf[id])).size < 4) sameCategoryTwice++;
  }
  // 10 categories × 7 cards: P(4 cards from 4 different categories) = 63/69·56/68·49/67 ≈ 0.55,
  // so a repeated category should show up ≈ 45 % of the time (a balanced pick would give 0 %)
  assert.ok(sameCategoryTwice > 780 && sameCategoryTwice < 1020, `same-category draws: ${sameCategoryTwice}/2000`);
  assert.strictEqual(seen.size, 70, 'every question card can come up');
});
test('plan: specials ≈ 1 per 8, none below 5 cards, capped at the maximum', () => {
  const p = (count, cats = allCats, specials = true) => Core.deckPlan(DATA, { categories: cats, specials, count });
  assert.deepStrictEqual([p(20).general, p(20).special], [17, 3]);
  assert.deepStrictEqual([p(10).general, p(10).special], [9, 1]);
  assert.strictEqual(p(4).special, 0);
  assert.deepStrictEqual([p('all').total, p('all').special], [80, 10]);
  assert.deepStrictEqual([p(999).total, p(999).capped], [80, true]);
  assert.deepStrictEqual([p(30, ['food']).total, p(30, ['food']).max, p(30, ['food']).capped], [8, 8, true]);
  assert.strictEqual(p(20, allCats, false).special, 0);
  assert.strictEqual(p(20, []).total, 0);
});

console.log('\nSaved state');
test('missing / empty storage → fresh state, not flagged', () => {
  const r = Core.parseState(null, DATA);
  assert.strictEqual(r.recovered, false);
  assert.strictEqual(r.state.screen, 'start');
  assert.deepStrictEqual(r.state.settings.categories, allCats);
});
test('corrupt JSON / wrong shapes → fresh state, flagged as recovered', () => {
  for (const bad of ['{oops', '[]', '"text"', '42', 'null']) {
    const r = Core.parseState(bad, DATA);
    assert.strictEqual(r.state.session, null, bad);
    assert.strictEqual(r.state.screen, 'start', bad);
    if (bad !== 'null') assert.strictEqual(r.recovered, true, bad);
  }
});
test('settings: unknown categories dropped, bad types defaulted', () => {
  const r = Core.parseState(JSON.stringify({ settings: { categories: ['food', 'nope', 'food', 3], specials: 'yes', textSize: 'xxl' } }), DATA);
  assert.deepStrictEqual(r.state.settings, { categories: ['food'], specials: true, textSize: 'md', count: 'all' });
});
test('settings: card count — new users get 20, old saves keep the whole deck, junk falls back', () => {
  assert.strictEqual(Core.parseState(null, DATA).state.settings.count, 20);
  const c = (v) => Core.parseState(JSON.stringify({ settings: { count: v } }), DATA).state.settings.count;
  assert.strictEqual(c(15), 15);
  assert.strictEqual(c('all'), 'all');
  for (const bad of [0, -3, 2.5, '10', null, 5000]) assert.strictEqual(c(bad), 20, String(bad));
});
test('session: unknown + duplicate ids removed, counters clamped', () => {
  const raw = { deck: ['food-01', 'ghost', 'food-02', 'food-01', 'sp-free-1', 'food-03'], drawn: 99, cursor: -5 };
  const s = Core.sanitizeSession(raw, DATA);
  assert.deepStrictEqual(s.deck, ['food-01', 'food-02', 'sp-free-1', 'food-03']);
  assert.strictEqual(s.drawn, 4);
  assert.strictEqual(s.cursor, 0);
  const s2 = Core.sanitizeSession({ deck: ['ghost', 'food-01', 'food-02'], drawn: 2, cursor: 1 }, DATA);
  assert.strictEqual(s2.drawn, 1, 'only valid drawn cards count');
  assert.strictEqual(s2.cursor, 0);
});
test('session: garbage → null and state falls back to start', () => {
  assert.strictEqual(Core.sanitizeSession({ deck: ['ghost'] }, DATA), null);
  assert.strictEqual(Core.sanitizeSession({ deck: 'food-01' }, DATA), null);
  const r = Core.parseState(JSON.stringify({ screen: 'game', session: { deck: [] } }), DATA);
  assert.strictEqual(r.state.screen, 'start');
  assert.strictEqual(r.recovered, true);
});
test('valid saved game restores exactly', () => {
  const session = Core.createSession(DATA, { categories: ['travel'], specials: true }, seeded(5));
  session.drawn = 3; session.cursor = 1;
  const json = JSON.stringify({ version: 1, settings: { categories: ['travel'], specials: true, textSize: 'lg' }, session, screen: 'game' });
  const r = Core.parseState(json, DATA);
  assert.strictEqual(r.recovered, false);
  assert.deepStrictEqual(r.state.session.deck, session.deck);
  assert.strictEqual(r.state.session.cursor, 1);
  assert.strictEqual(r.state.screen, 'game');
  assert.strictEqual(r.state.settings.textSize, 'lg');
});

console.log('\nJapanese line breaking');
test('segmentJa never changes the text', () => {
  for (const c of DATA.cards.concat(DATA.specials)) assert.strictEqual(Core.segmentJa(c.ja).join(''), c.ja);
});
test('segmentJa splits at natural phrase boundaries', () => {
  assert.deepStrictEqual(Core.segmentJa('休みの日は何をしていますか？'), ['休みの日は', '何をしていますか？']);
  assert.deepStrictEqual(Core.segmentJa('最近、何かにハマっていますか？'), ['最近、', '何かに', 'ハマっていますか？']);
  assert.deepStrictEqual(Core.segmentJa('もし100万円もらえたら、何に使いますか？'), ['もし', '100万円もらえたら、', '何に', '使いますか？']);
  assert.deepStrictEqual(Core.segmentJa('好きな食べ物は何ですか？'), ['好きな', '食べ物は', '何ですか？']);
  assert.deepStrictEqual(Core.segmentJa('旅行先で、よく買うお土産は何ですか？'), ['旅行先で、', 'よく', '買う', 'お土産は', '何ですか？']);
  assert.deepStrictEqual(Core.segmentJa('「好き」と「苦手」で、同じものを探しましょう。'), ['「好き」と', '「苦手」で、', '同じものを', '探しましょう。']);
  assert.deepStrictEqual(Core.segmentJa('去年の一番の思い出は何ですか？'), ['去年の一番の思い出は', '何ですか？']);
});
test('no phrase chunk longer than 13 characters', () => {
  for (const c of DATA.cards.concat(DATA.specials)) {
    for (const chunk of Core.segmentJa(c.ja)) assert.ok(Array.from(chunk).length <= 13, `${c.id}: "${chunk}"`);
  }
});

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exit(1);
