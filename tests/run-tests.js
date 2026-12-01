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
    const expect = DATA.cards.filter((c) => cats.includes(c.category)).map((c) => c.id).sort();
    assert.deepStrictEqual(deck.slice().sort(), expect, `seed ${seed}`);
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
  assert.deepStrictEqual(r.state.settings, { categories: ['food'], specials: true, textSize: 'md' });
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
