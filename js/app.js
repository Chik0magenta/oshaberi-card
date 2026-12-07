/*
 * おしゃべりカード — app controller (vanilla JS, no dependencies)
 */
(function () {
  'use strict';

  var DATA = window.OSHABERI_DATA;
  var Core = window.OshaberiCore;
  var STORAGE_KEY = 'oshaberi-card:v1';
  var PAPER = '#FBF8F1';
  var INK = '#1B2520';

  var $ = function (sel, root) { return (root || document).querySelector(sel); };
  var $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  if (!DATA || !Core || !Array.isArray(DATA.cards)) {
    document.body.insertAdjacentHTML('afterbegin',
      '<p class="noscript">カードデータを読み込めませんでした。ページを再読み込みしてください。<br>' +
      '<span lang="ko">카드 데이터를 불러오지 못했어요. 페이지를 새로고침해 주세요.</span></p>');
    return;
  }

  var motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  function reducedMotion() { return motionQuery.matches; }

  /* ═══════════════ Colour helpers ═══════════════ */
  function hexToRgb(hex) {
    var h = hex.replace('#', '');
    if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join('');
    var n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function rgbToHex(rgb) {
    return '#' + rgb.map(function (v) { return ('0' + Math.round(v).toString(16)).slice(-2); }).join('');
  }
  function mix(a, b, t) {
    var x = hexToRgb(a), y = hexToRgb(b);
    return rgbToHex([0, 1, 2].map(function (i) { return x[i] + (y[i] - x[i]) * t; }));
  }
  function luminance(hex) {
    var c = hexToRgb(hex).map(function (v) {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function contrast(a, b) {
    var l1 = luminance(a), l2 = luminance(b);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }
  /** Darken toward ink until text reaches 4.6:1 on the card paper. */
  function inkFor(color) {
    var t = 0, c = color;
    while (contrast(c, PAPER) < 4.6 && t < 1) { t += 0.05; c = mix(color, INK, t); }
    return c;
  }
  function themeStyle(color) {
    return '--c:' + color +
      ';--c-ink:' + inkFor(color) +
      ';--c-tint:' + mix(color, PAPER, 0.8) +
      ';--c-wash:' + mix(color, PAPER, 0.9) +
      ';--c-line:' + mix(color, PAPER, 0.55);
  }

  /* ═══════════════ Data index ═══════════════ */
  var catById = {};
  DATA.categories.forEach(function (c) { catById[c.id] = c; });
  var typeById = {};
  (DATA.specialTypes || []).forEach(function (t) { typeById[t.id] = t; });

  var cardById = {};
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  DATA.cards.forEach(function (c, i) {
    if (!catById[c.category]) return;
    cardById[c.id] = Object.assign({ kind: 'normal', no: pad2(i + 1) }, c);
  });
  (DATA.specials || []).forEach(function (c, i) {
    if (!typeById[c.type]) return;
    cardById[c.id] = Object.assign({ kind: 'special', no: pad2(i + 1) }, c);
  });
  var countByCat = {};
  DATA.cards.forEach(function (c) { countByCat[c.category] = (countByCat[c.category] || 0) + 1; });

  /* ═══════════════ Persistence ═══════════════ */
  var storage = {
    get: function () { try { return window.localStorage.getItem(STORAGE_KEY); } catch (e) { return null; } },
    set: function (v) { try { window.localStorage.setItem(STORAGE_KEY, v); return true; } catch (e) { return false; } }
  };
  var parsed = Core.parseState(storage.get(), DATA);
  var state = parsed.state;
  function save() { storage.set(JSON.stringify(state)); }

  /* ═══════════════ UI state + refs ═══════════════ */
  var ui = {
    hints: { reading: false, ko: false, more: false },
    anims: [],
    currentEl: null,
    drag: null,
    confirmTimer: 0,
    toastTimer: 0
  };

  var el = {
    screens: {
      start: $('#screen-start'),
      game: $('#screen-game'),
      end: $('#screen-end')
    },
    catGrid: $('#cat-grid'),
    catToggleAll: $('#cat-toggle-all'),
    specialSwitch: $('#special-switch'),
    deckSummary: $('#deck-summary'),
    countInput: $('#count-input'),
    countPresets: $('#count-presets'),
    countNote: $('#count-note'),
    stepDown: $('.step-btn[data-step="-1"]'),
    stepUp: $('.step-btn[data-step="1"]'),
    startButtons: $('.start-buttons'),
    btnStart: $('#btn-start'),
    btnNew: $('#btn-new'),
    heroDeck: $('#hero-deck'),
    heroFan: $('#hero-fan'),
    heroStack: $('#hero-stack'),
    stage: $('#stage'),
    table: $('#table'),
    slot: $('#card-slot'),
    deck: $('#deck'),
    progressNow: $('#progress-now'),
    progressTotal: $('#progress-total'),
    progressBar: $('#progress-bar'),
    progressSr: $('#progress-sr'),
    btnPrev: $('#btn-prev'),
    btnDraw: $('#btn-draw'),
    drawLabel: $('#draw-label'),
    drawSub: $('#draw-sub'),
    btnLatest: $('#btn-latest'),
    historyLabel: $('#history-label'),
    morePanel: $('#more-panel'),
    moreBody: $('#more-body'),
    moreTitle: $('#more-title'),
    moreTitleKo: $('#more-title-ko'),
    announcer: $('#announcer'),
    endCount: $('#end-count'),
    endMessage: $('#end-message'),
    endCats: $('#end-cats'),
    endPile: $('#end-pile'),
    endSealText: $('#end-seal-text'),
    toast: $('#toast'),
    dlgRules: $('#dlg-rules'),
    dlgMenu: $('#dlg-menu')
  };

  /* ═══════════════ Text helpers ═══════════════ */
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  /** Japanese with phrase-level break opportunities. */
  function ja(text) { return Core.segmentJa(String(text)).map(esc).join('<wbr>'); }
  function lenClass(text) {
    var n = Array.from(String(text)).length;
    return n <= 13 ? 's' : n <= 19 ? 'm' : n <= 26 ? 'l' : 'xl';
  }
  function icon(id) { return '<svg aria-hidden="true" focusable="false"><use href="#' + id + '"/></svg>'; }

  /* ═══════════════ Card rendering ═══════════════ */
  var CORNERS = '<i class="corner tl"></i><i class="corner tr"></i><i class="corner bl"></i><i class="corner br"></i>';

  function backFaceHTML(extraClass) {
    return '<div class="card-face face-back ' + (extraClass || '') + '" aria-hidden="true">' +
      '<div class="back-frame">' + CORNERS +
        '<div class="back-medallion">' + icon('logo') + '</div>' +
      '</div>' +
      '<p class="back-title">おしゃべりカード</p>' +
    '</div>';
  }

  function revealHTML(kind, tag, bodyHTML, bodyClass, lang) {
    return '<div class="reveal reveal-' + kind + '" aria-hidden="true"><div class="reveal-in">' +
      '<p class="reveal-tag"' + (lang ? ' lang="' + lang + '"' : '') + '>' + tag + '</p>' +
      '<p class="' + bodyClass + '"' + (lang ? ' lang="' + lang + '"' : '') + '>' + bodyHTML + '</p>' +
    '</div></div>';
  }

  function normalFrontHTML(card) {
    var cat = catById[card.category];
    return '<div class="frame">' + CORNERS +
      '<header class="card-head">' +
        '<div class="card-cat">' +
          '<span class="cat-seal">' + icon(cat.icon) + '</span>' +
          '<span class="cat-names"><span class="cat-name">' + esc(cat.ja) + '</span><span class="cat-ko" lang="ko">' + esc(cat.ko) + '</span></span>' +
        '</div>' +
        '<span class="card-no" aria-label="カード番号 ' + card.no + '">No.<b>' + card.no + '</b></span>' +
      '</header>' +
      '<div class="card-illust" aria-hidden="true"><span class="disc"></span>' + icon(cat.icon) + '</div>' +
      '<div class="card-body">' +
        '<p class="q-ja">' + ja(card.ja) + '</p>' +
        revealHTML('reading', 'よみ', esc(card.reading), 'q-reading') +
        revealHTML('ko', '한국어', esc(card.ko), 'q-ko', 'ko') +
      '</div>' +
      '<footer class="card-foot" aria-hidden="true"><span class="foot-brand">おしゃべりカード</span><span class="foot-dots"><i></i><i></i><i></i></span></footer>' +
    '</div>';
  }

  function specialFrontHTML(card) {
    var type = typeById[card.type];
    var illust;
    if (card.type === 'choice' && Array.isArray(card.choices) && card.choices.length === 2) {
      var choice = function (c) {
        return '<span class="choice"><span class="choice-word">' + esc(c.ja) + '</span>' +
          '<span class="choice-sub choice-reading">' + esc(c.reading) + '</span>' +
          '<span class="choice-sub choice-ko" lang="ko">' + esc(c.ko) + '</span></span>';
      };
      illust = '<div class="card-illust card-illust-choice"><div class="choices">' +
        choice(card.choices[0]) + '<span class="choice-or" aria-hidden="true"><span>or</span></span>' + choice(card.choices[1]) +
      '</div></div>';
    } else {
      illust = '<div class="card-illust" aria-hidden="true"><span class="sp-ring"><i></i><i></i><i></i><i></i></span>' + icon(type.icon) + '</div>';
    }
    return '<div class="frame">' + CORNERS +
      '<header class="card-head">' +
        '<div class="card-cat">' +
          '<span class="cat-seal">' + icon(type.icon) + '</span>' +
          '<span class="cat-names"><span class="cat-name">' + esc(type.ja) + '</span><span class="cat-ko" lang="ko">' + esc(type.ko) + '</span></span>' +
        '</div>' +
        '<span class="sp-badge">とくべつ</span>' +
      '</header>' +
      illust +
      '<div class="card-body">' +
        '<p class="q-ja">' + ja(card.ja) + '</p>' +
        revealHTML('reading', 'よみ', esc(card.reading), 'q-reading') +
        revealHTML('ko', '한국어', esc(card.ko), 'q-ko', 'ko') +
      '</div>' +
      '<footer class="card-foot">' +
        '<span class="sp-rule">' + ja(type.rule.ja) + '</span>' +
        '<span class="card-no" aria-label="特別カード ' + card.no + '">SP.<b>' + card.no + '</b></span>' +
      '</footer>' +
    '</div>';
  }

  /**
   * @param {object} card
   * @param {{mini?: boolean}} [opts]
   */
  function renderCard(card, opts) {
    opts = opts || {};
    var node = document.createElement('article');
    var isSp = card.kind === 'special';
    node.className = 'card' + (isSp ? ' is-special' : '') + (opts.mini ? ' is-mini' : '') +
      (isSp && card.type === 'choice' ? ' is-choice' : '');
    node.setAttribute('data-len', lenClass(card.ja));
    node.setAttribute('data-id', card.id);
    if (!isSp) {
      node.setAttribute('data-cat', card.category);
      node.setAttribute('style', themeStyle(catById[card.category].color));
    } else {
      node.setAttribute('data-type', card.type);
    }
    if (opts.mini) node.setAttribute('aria-hidden', 'true');
    else node.setAttribute('aria-roledescription', 'カード');
    node.innerHTML =
      '<div class="card-face face-front">' + (isSp ? specialFrontHTML(card) : normalFrontHTML(card)) + '</div>' +
      (opts.mini ? '' : backFaceHTML('card-back'));
    return node;
  }

  function renderBackCard(extraClass) {
    var node = document.createElement('div');
    node.className = 'card ' + (extraClass || '');
    node.setAttribute('aria-hidden', 'true');
    node.innerHTML = backFaceHTML('');
    return node;
  }

  /* ═══════════════ Screens ═══════════════ */
  function showScreen(name) {
    Object.keys(el.screens).forEach(function (key) {
      var s = el.screens[key];
      var active = key === name;
      s.classList.toggle('is-active', active);
      if (active) s.removeAttribute('inert'); else s.setAttribute('inert', '');
      s.setAttribute('aria-hidden', active ? 'false' : 'true');
    });
    document.body.classList.toggle('is-locked', name === 'game');
    if (name !== 'game') window.scrollTo(0, 0);
  }

  /* ═══════════════ Start screen ═══════════════ */
  function selectedSet() {
    var set = {};
    state.settings.categories.forEach(function (id) { set[id] = true; });
    return set;
  }

  function renderCategoryGrid() {
    var sel = selectedSet();
    el.catGrid.innerHTML = DATA.categories.map(function (c) {
      var count = countByCat[c.id] || 0;
      return '<button type="button" class="cat-chip" data-cat="' + c.id + '" aria-pressed="' + (sel[c.id] ? 'true' : 'false') + '" style="' + themeStyle(c.color) + '"' +
        ' aria-label="' + esc(c.ja) + '（' + count + '枚）">' +
        '<span class="cat-chip-seal">' + icon(c.icon) + '</span>' +
        '<span class="cat-chip-text"><span class="cat-chip-name">' + esc(c.ja) + '</span><span class="cat-chip-ko" lang="ko">' + esc(c.ko) + ' · ' + count + '</span></span>' +
        '<span class="cat-chip-check">' + icon('ui-check') + '</span>' +
      '</button>';
    }).join('');
  }

  function syncCategoryChips() {
    var sel = selectedSet();
    $$('.cat-chip', el.catGrid).forEach(function (b) {
      b.setAttribute('aria-pressed', sel[b.getAttribute('data-cat')] ? 'true' : 'false');
    });
    var all = state.settings.categories.length === DATA.categories.length;
    el.catToggleAll.textContent = all ? 'すべて外す' : 'すべて選ぶ';
    el.specialSwitch.checked = !!state.settings.specials;
    syncCount();
    updateSummary();
  }

  function deckCounts() {
    return Core.deckPlan(DATA, state.settings);
  }

  /** Count stepper + presets. Shows the count the deck will really have. */
  function syncCount() {
    var plan = deckCounts();
    var c = state.settings.count;
    var shown = plan.max ? plan.total : (c === 'all' ? 0 : c);
    el.countInput.value = String(shown);
    el.stepDown.disabled = !plan.max || shown <= 1;
    el.stepUp.disabled = !plan.max || shown >= plan.max;
    $$('button', el.countPresets).forEach(function (b) {
      var v = b.getAttribute('data-count');
      b.setAttribute('aria-pressed', String(v === 'all' ? c === 'all' : c === Number(v)));
    });
    el.countNote.hidden = !plan.capped;
    if (plan.capped) {
      el.countNote.innerHTML = ja('このカテゴリーでは最大 ' + plan.max + ' 枚です。') +
        '<span class="ko" lang="ko">선택한 카테고리로는 최대 ' + plan.max + '장까지 뽑을 수 있어요.</span>';
    }
  }

  function setCount(value) {
    state.settings.count = value;
    save();
    syncCount();
    updateSummary();
  }

  function stepCount(dir) {
    var plan = deckCounts();
    if (!plan.max) return;
    var next = Math.max(1, Math.min(plan.max, plan.total + dir));
    if (next !== plan.total || state.settings.count === 'all') setCount(next);
  }

  function hasResume() {
    var s = state.session;
    return !!(s && !s.finished && s.drawn > 0);
  }

  function updateSummary() {
    var n = deckCounts();
    if (!state.settings.categories.length || n.general === 0) {
      el.deckSummary.innerHTML = '<span class="warn">' +
        (state.settings.categories.length ? 'このカテゴリーにはカードがありません。' : 'カテゴリーを1つ以上選んでください。') +
        '</span><span class="ko" lang="ko">' +
        (state.settings.categories.length ? '이 카테고리에는 카드가 없어요.' : '카테고리를 하나 이상 선택해 주세요.') + '</span>';
    } else {
      el.deckSummary.innerHTML = icon('ui-deck').replace('<svg', '<svg class="ui-icon"') +
        '<span>この山札</span><b>' + n.total + '</b><span>枚</span>' +
        '<span class="ko">（質問 ' + n.general + (n.special ? '・特別 ' + n.special : '') + '）</span>';
    }
    var canStart = n.total > 0;
    el.btnStart.disabled = !canStart && !hasResume();
    el.btnNew.disabled = !canStart;
  }

  function renderResume() {
    var resume = hasResume();
    el.startButtons.classList.toggle('has-resume', resume);
    el.btnNew.hidden = !resume;
    if (resume) {
      var s = state.session;
      el.btnStart.querySelector('.btn-label').textContent = 'つづきから';
      el.btnStart.querySelector('.btn-sub').textContent = (s.cursor + 1) + ' / ' + s.deck.length + ' 枚目から ・ 이어서 하기';
    } else {
      el.btnStart.querySelector('.btn-label').textContent = 'カードを引いてはじめる';
      el.btnStart.querySelector('.btn-sub').textContent = '시작하기';
    }
    updateSummary();
  }

  function renderHero() {
    var pool = DATA.categories.filter(function (c) { return countByCat[c.id]; });
    var picks = Core.shuffle(pool).slice(0, 2).map(function (c) {
      var first = DATA.cards.filter(function (k) { return k.category === c.id; });
      return cardById[Core.shuffle(first)[0].id];
    });
    el.heroFan.innerHTML = '';
    picks.forEach(function (card) { el.heroFan.appendChild(renderCard(card, { mini: true })); });

    el.heroStack.innerHTML = '';
    var rots = ['1.2deg', '-0.8deg', '0.6deg', '-0.4deg'];
    for (var i = 4; i >= 1; i--) {
      var layer = document.createElement('span');
      layer.className = 'layer';
      layer.style.setProperty('--i', i);
      layer.style.setProperty('--rot', rots[i - 1]);
      el.heroStack.appendChild(layer);
    }
    el.heroStack.appendChild(renderBackCard('hero-top'));
  }

  function renderStart() {
    syncCategoryChips();
    renderResume();
  }

  function goHome() {
    resetHints();
    state.screen = 'start';
    save();
    renderStart();
    showScreen('start');
    focusHeading('#start-title');
  }

  function focusHeading(sel) {
    var h = $(sel);
    if (!h) return;
    h.setAttribute('tabindex', '-1');
    try { h.focus({ preventScroll: true }); } catch (e) { h.focus(); }
  }

  /* ═══════════════ Game flow ═══════════════ */
  function startNewSession() {
    var session = Core.createSession(DATA, state.settings);
    if (!session) {
      toast('選んだカテゴリーにカードがありません。', '선택한 카테고리에 카드가 없어요.');
      return;
    }
    state.session = session;
    state.screen = 'game';
    save();
    enterGame(true);
  }

  function resumeSession() {
    if (!hasResume()) { startNewSession(); return; }
    state.screen = 'game';
    save();
    enterGame(false);
  }

  function enterGame(isNew) {
    resetHints();
    clearSlot();
    showScreen('game');
    if (isNew) {
      renderDeck(state.session.deck.length);
      updateChrome();
      el.btnDraw.focus({ preventScroll: true });
      // first card: flip it off the deck (unless the player already tapped)
      var session = state.session;
      window.setTimeout(function () {
        if (state.session === session && session.drawn === 0 && state.screen === 'game') drawNext();
      }, reducedMotion() ? 0 : 220);
    } else {
      var card = currentCard();
      updateChrome();
      transitionTo(card, 'appear');
      el.btnDraw.focus({ preventScroll: true });
    }
  }

  function currentCard() {
    var s = state.session;
    return cardById[s.deck[s.cursor]];
  }

  function primaryAction(fromTransform) {
    var s = state.session;
    if (!s) return;
    if (s.cursor < s.drawn - 1) { s.cursor++; save(); transitionTo(currentCard(), 'next', fromTransform); return; }
    if (s.drawn >= s.deck.length) { finishSession(); return; }
    drawNext(fromTransform);
  }

  function drawNext(fromTransform) {
    var s = state.session;
    if (!s || s.drawn >= s.deck.length) return;
    s.drawn += 1;
    s.cursor = s.drawn - 1;
    save();
    transitionTo(currentCard(), 'draw', fromTransform);
  }

  function goPrev(fromTransform) {
    var s = state.session;
    if (!s || s.cursor <= 0) return false;
    s.cursor -= 1;
    save();
    transitionTo(currentCard(), 'prev', fromTransform);
    return true;
  }

  function goLatest() {
    var s = state.session;
    if (!s || s.cursor >= s.drawn - 1) return;
    s.cursor = s.drawn - 1;
    save();
    transitionTo(currentCard(), 'next');
    el.btnDraw.focus({ preventScroll: true });
  }

  function finishSession() {
    var s = state.session;
    if (!s) { goHome(); return; }
    finishAnimations();
    resetHints();
    s.finished = true;
    state.screen = 'end';
    save();
    renderEnd();
    showScreen('end');
    focusHeading('#end-title');
  }

  /* ═══════════════ Card transitions ═══════════════ */
  function track(anim) {
    ui.anims.push(anim);
    var done = function () { ui.anims = ui.anims.filter(function (a) { return a !== anim; }); };
    anim.finished.then(done, done);
    return anim;
  }
  function finishAnimations() {
    ui.anims.slice().forEach(function (a) { try { a.finish(); } catch (e) { /* ignore */ } });
    ui.anims = [];
  }
  function clearSlot() {
    finishAnimations();
    $$('.card', el.slot).forEach(function (c) { c.remove(); });
    ui.currentEl = null;
  }
  function removeLater(node, anim) {
    var rm = function () { if (node.parentNode) node.remove(); };
    if (anim) anim.finished.then(rm, rm); else rm();
  }

  var EASE_OUT = 'cubic-bezier(.2,.75,.25,1)';
  var EASE_IN = 'cubic-bezier(.5,0,.75,.3)';
  var canAnimate = typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';

  /**
   * Swap the visible card.
   * mode: 'draw' (flip off the deck) | 'next' | 'prev' (history) | 'appear' (resume)
   */
  function transitionTo(card, mode, fromTransform) {
    if (!card) return;
    finishAnimations();
    resetHints();

    var old = ui.currentEl;
    var node = renderCard(card);
    ui.currentEl = node;
    renderMore(card);
    updateChrome();
    announce(card);

    var start = fromTransform || 'translate(0px, 0px) rotate(0deg)';
    el.slot.appendChild(node);
    if (old) { old.classList.add('is-leaving'); old.style.transform = ''; }

    if (!canAnimate || reducedMotion()) {
      if (old) {
        var fo = canAnimate ? track(old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, fill: 'forwards' })) : null;
        removeLater(old, fo);
      }
      if (canAnimate) track(node.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, fill: 'backwards' }));
      if (card.kind === 'special' && mode === 'draw') node.classList.add('is-celebrate');
      return;
    }

    var delay = 0;
    if (mode === 'draw') {
      if (old) {
        removeLater(old, track(old.animate([
          { transform: start, opacity: 1 },
          { transform: 'translate(-122%, 3%) rotate(-15deg)', opacity: 0 }
        ], { duration: 300, easing: EASE_IN, fill: 'forwards' })));
        delay = 90;
      }
      var special = card.kind === 'special';
      var flip = track(node.animate([
        { transform: 'translateY(3.4px) rotateY(180deg) scale(1)', easing: 'cubic-bezier(.3,.6,.4,1)' },
        { transform: 'translateY(-18px) rotateY(180deg) scale(1.035)', offset: special ? 0.34 : 0.28, easing: 'cubic-bezier(.45,.05,.3,1)' },
        { transform: 'translateY(0px) rotateY(0deg) scale(1)' }
      ], { duration: special ? 760 : 560, delay: delay, fill: 'backwards' }));
      if (special) {
        var celebrate = function () { if (node.isConnected) node.classList.add('is-celebrate'); };
        flip.finished.then(celebrate, celebrate);
      }
    } else if (mode === 'prev' || mode === 'next') {
      var dir = mode === 'prev' ? 1 : -1;
      if (old) {
        removeLater(old, track(old.animate([
          { transform: start, opacity: 1 },
          { transform: 'translateX(' + (dir * 70) + '%) rotate(' + (dir * 7) + 'deg)', opacity: 0 }
        ], { duration: 250, easing: EASE_IN, fill: 'forwards' })));
      }
      track(node.animate([
        { transform: 'translateX(' + (-dir * 26) + '%) rotate(' + (-dir * 4) + 'deg)', opacity: 0 },
        { transform: 'translateX(0) rotate(0deg)', opacity: 1 }
      ], { duration: 320, delay: 50, easing: EASE_OUT, fill: 'backwards' }));
    } else {
      if (old) removeLater(old, null);
      track(node.animate([
        { transform: 'translateY(10px) scale(.98)', opacity: 0 },
        { transform: 'none', opacity: 1 }
      ], { duration: 360, easing: EASE_OUT, fill: 'backwards' }));
    }
  }

  function renderDeck(remaining) {
    var n = Math.max(0, Math.min(5, remaining));
    if (el.deck.childElementCount === n) return;
    var rots = ['0.5deg', '-0.7deg', '0.9deg', '-0.4deg', '0.6deg'];
    var html = '';
    for (var i = n; i >= 1; i--) {
      html += '<span class="deck-layer" style="--i:' + i + ';--rot:' + rots[i - 1] + '"></span>';
    }
    el.deck.innerHTML = html;
  }

  function updateChrome() {
    var s = state.session;
    if (!s) return;
    var total = s.deck.length;
    var now = Math.max(0, s.cursor + 1);
    el.progressNow.textContent = now;
    el.progressTotal.textContent = total;
    el.progressSr.textContent = '全' + total + '枚中 ' + now + '枚目';
    el.progressBar.style.width = (total ? (s.drawn / total) * 100 : 0) + '%';

    el.btnPrev.disabled = s.cursor <= 0;
    var inHistory = s.cursor < s.drawn - 1;
    var last = s.drawn >= total;
    el.btnDraw.classList.toggle('is-history', inHistory);
    el.btnDraw.classList.toggle('is-final', !inHistory && last);
    if (inHistory) { el.drawLabel.textContent = '次へ'; el.drawSub.textContent = '다음'; }
    else if (last) { el.drawLabel.textContent = 'おわる'; el.drawSub.textContent = '끝내기'; }
    else { el.drawLabel.textContent = '次のカードを引く'; el.drawSub.textContent = '다음 카드'; }

    el.btnLatest.hidden = !inHistory;
    if (inHistory) el.historyLabel.textContent = (s.drawn - 1 - s.cursor) + '枚前のカード';

    renderDeck(total - s.drawn);
  }

  function announce(card) {
    var s = state.session;
    var label = card.kind === 'special' ? '特別カード・' + typeById[card.type].ja : catById[card.category].ja;
    el.announcer.textContent = (s.cursor + 1) + '枚目、' + label + '。' + card.ja;
  }

  /* ═══════════════ Hints & follow-up panel ═══════════════ */
  function moreItemHTML(num, item) {
    return '<div class="more-item">' +
      '<span class="more-num" aria-hidden="true">' + num + '</span>' +
      '<div>' +
        '<p class="more-ja">' + ja(item.ja) + '</p>' +
        '<div class="reveal reveal-reading" aria-hidden="true"><div class="reveal-in"><p><span class="more-label">よみ</span>' + esc(item.reading) + '</p></div></div>' +
        '<div class="reveal reveal-ko" aria-hidden="true"><div class="reveal-in"><p lang="ko"><span class="more-label">한국어</span>' + esc(item.ko) + '</p></div></div>' +
      '</div>' +
    '</div>';
  }

  function renderMore(card) {
    var items = Array.isArray(card.followUps) ? card.followUps : [];
    var html = '';
    var panel = el.morePanel;
    if (card.kind === 'special') {
      var type = typeById[card.type];
      panel.classList.add('is-special-panel');
      panel.removeAttribute('style');
      el.moreTitle.textContent = 'ヒント';
      el.moreTitleKo.textContent = '힌트';
      html += '<div class="more-rule">' + moreItemHTML('ルール', type.rule).replace('class="more-item"', 'class="more-item more-item-rule"') + '</div>';
      items.forEach(function (it, i) { html += moreItemHTML('例' + (i + 1), it); });
    } else {
      panel.classList.remove('is-special-panel');
      panel.setAttribute('style', themeStyle(catById[card.category].color));
      el.moreTitle.textContent = 'もっと聞いてみよう';
      el.moreTitleKo.textContent = '이어서 물어보기';
      items.forEach(function (it, i) { html += moreItemHTML(pad2(i + 1), it); });
      if (!items.length) html = '<p class="more-empty">自由に話を広げてみましょう。</p>';
    }
    el.moreBody.innerHTML = html;
  }

  function hintButton(name) { return $('.hint-btn[data-hint="' + name + '"]'); }

  function applyHints() {
    var h = ui.hints;
    hintButton('reading').setAttribute('aria-pressed', h.reading ? 'true' : 'false');
    hintButton('ko').setAttribute('aria-pressed', h.ko ? 'true' : 'false');
    hintButton('more').setAttribute('aria-expanded', h.more ? 'true' : 'false');
    var targets = [el.morePanel];
    if (ui.currentEl) targets.push(ui.currentEl);
    targets.forEach(function (t) {
      t.classList.toggle('show-reading', h.reading);
      t.classList.toggle('show-ko', h.ko);
      $$('.reveal-reading', t).forEach(function (r) { r.setAttribute('aria-hidden', h.reading ? 'false' : 'true'); });
      $$('.reveal-ko', t).forEach(function (r) { r.setAttribute('aria-hidden', h.ko ? 'false' : 'true'); });
    });
    if (ui.currentEl) ui.currentEl.classList.toggle('has-hint', h.reading || h.ko);
    el.morePanel.hidden = !h.more;
    layoutMore();
  }

  function toggleHint(name) {
    if (!state.session || !ui.currentEl) return;
    ui.hints[name] = !ui.hints[name];
    applyHints();
  }

  function resetHints() {
    ui.hints = { reading: false, ko: false, more: false };
    applyHints();
  }

  function layoutMore() {
    var table = el.table;
    var panel = el.morePanel;
    if (!ui.hints.more || panel.hidden) {
      table.style.transform = '';
      panel.classList.remove('is-side');
      return;
    }
    var sw = el.stage.clientWidth;
    var sh = el.stage.clientHeight;
    var cw = el.slot.offsetWidth;
    var th = table.offsetHeight;
    var gap = 24;
    var sideW = Math.min(400, sw - cw - gap * 3);
    if (sw >= 880 && sideW >= 300) {
      var total = cw + gap + sideW;
      var left = (sw - total) / 2;
      table.style.transform = 'translateX(' + Math.round(left + cw / 2 - sw / 2) + 'px)';
      panel.classList.add('is-side');
      panel.style.setProperty('--side-left', Math.round(left + cw + gap) + 'px');
      panel.style.setProperty('--side-w', Math.round(sideW) + 'px');
      panel.style.setProperty('--side-h', Math.round(Math.min(th, sh - 24)) + 'px');
    } else {
      panel.classList.remove('is-side');
      var ph = panel.offsetHeight;
      var top = 8;
      var avail = sh - ph - 8 - 12 - top;
      var scale = Math.max(0.36, Math.min(1, avail / th));
      var tableTop = (sh - th) / 2;
      table.style.transform = 'translateY(' + Math.round(top - tableTop) + 'px) scale(' + scale.toFixed(3) + ')';
    }
  }

  /* ═══════════════ End screen ═══════════════ */
  function renderEnd() {
    var s = state.session;
    if (!s) return;
    var used = s.deck.slice(0, s.drawn).map(function (id) { return cardById[id]; }).filter(Boolean);
    var all = s.drawn >= s.deck.length;
    el.endCount.textContent = used.length;
    el.endSealText.textContent = all ? '完' : '話';

    var msg;
    if (all) msg = ['山札をすべて使いました。たくさん話せましたね。', '카드를 모두 사용했어요. 이야기를 많이 나눴네요.'];
    else if (used.length >= 10) msg = ['たくさん話せましたね。', '많은 이야기를 나눴네요.'];
    else if (used.length >= 1) msg = ['いい会話のきっかけになりましたか？', '좋은 대화의 계기가 되었나요?'];
    else msg = ['またいつでも、カードを引きに来てください。', '언제든 다시 카드를 뽑으러 오세요.'];
    el.endMessage.innerHTML = ja(msg[0]) + '<span class="ko" lang="ko">' + esc(msg[1]) + '</span>';

    var counts = {};
    var order = [];
    used.forEach(function (c) {
      var key = c.kind === 'special' ? '__special' : c.category;
      if (!counts[key]) { counts[key] = 0; order.push(key); }
      counts[key]++;
    });
    var catOrder = DATA.categories.map(function (c) { return c.id; }).concat(['__special']);
    order.sort(function (a, b) { return catOrder.indexOf(a) - catOrder.indexOf(b); });
    el.endCats.innerHTML = order.map(function (key) {
      var name = key === '__special' ? '特別' : catById[key].ja;
      var color = key === '__special' ? '#B38A45' : catById[key].color;
      return '<li style="--c:' + color + '"><i aria-hidden="true"></i>' + esc(name) + ' <b>' + counts[key] + '</b></li>';
    }).join('');
    el.endCats.hidden = !order.length;

    el.endPile.innerHTML = '';
    // last three cards face-up on the pile; card backs fill any gap
    var shown = used.slice(-3);
    for (var i = 0; i < 3 - shown.length; i++) el.endPile.appendChild(renderBackCard());
    shown.forEach(function (c) { el.endPile.appendChild(renderCard(c, { mini: true })); });
    el.endPile.classList.remove('is-dealing');
    void el.endPile.offsetWidth;
    el.endPile.classList.add('is-dealing');
  }

  /* ═══════════════ Dialogs & toast ═══════════════ */
  function openDialog(dlg) {
    if (typeof dlg.showModal === 'function') {
      if (!dlg.open) dlg.showModal();
    } else {
      dlg.setAttribute('open', '');
    }
  }
  function closeDialog(dlg) {
    if (typeof dlg.close === 'function') { if (dlg.open) dlg.close(); }
    else dlg.removeAttribute('open');
  }

  function toast(jaText, koText) {
    var t = el.toast;
    t.innerHTML = ja(jaText) + (koText ? '<span class="ko" lang="ko">' + esc(koText) + '</span>' : '');
    t.hidden = false;
    t.style.animation = 'none';
    void t.offsetWidth;
    t.style.animation = '';
    window.clearTimeout(ui.toastTimer);
    ui.toastTimer = window.setTimeout(function () { t.hidden = true; }, 3600);
  }

  function setTextSize(size) {
    state.settings.textSize = size === 'lg' ? 'lg' : 'md';
    document.documentElement.setAttribute('data-text', state.settings.textSize);
    $$('[data-textsize]', el.dlgMenu).forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-textsize') === state.settings.textSize ? 'true' : 'false');
    });
    save();
    window.requestAnimationFrame(layoutMore);
  }

  function resetRestartConfirm() {
    var item = $('[data-action="restart"]', el.dlgMenu);
    window.clearTimeout(ui.confirmTimer);
    item.classList.remove('is-confirm');
    $('.menu-item-label', item).textContent = 'シャッフルして最初から';
  }

  /* ═══════════════ Swipe ═══════════════ */
  function onPointerDown(e) {
    if (!state.session || !ui.currentEl || ui.hints.more) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!e.target.closest || !e.target.closest('.card-slot')) return;
    ui.drag = { id: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, active: false, node: ui.currentEl };
  }
  function dragTransform(dx) { return 'translate(' + dx + 'px, 0px) rotate(' + (dx * 0.045).toFixed(2) + 'deg)'; }
  function onPointerMove(e) {
    var d = ui.drag;
    if (!d || e.pointerId !== d.id) return;
    var dx = e.clientX - d.x;
    var dy = e.clientY - d.y;
    if (!d.active) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.2) {
        if (Math.abs(dy) > 14) ui.drag = null;
        return;
      }
      if (ui.anims.length) finishAnimations();
      d.active = true;
      d.node.classList.add('is-dragging');
      try { el.stage.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    }
    var s = state.session;
    var resist = (dx > 0 && s.cursor <= 0) ? 0.3 : 1;
    d.dx = dx * resist;
    d.node.style.transform = dragTransform(d.dx);
    e.preventDefault();
  }
  function onPointerUp(e) {
    var d = ui.drag;
    if (!d || e.pointerId !== d.id) return;
    ui.drag = null;
    if (!d.active) return;
    d.node.classList.remove('is-dragging');
    var from = dragTransform(d.dx);
    var threshold = Math.min(90, el.slot.offsetWidth * 0.24);
    if (d.dx < -threshold) { primaryAction(from); return; }
    if (d.dx > threshold && goPrev(from)) return;
    // snap back
    d.node.style.transform = '';
    if (canAnimate && !reducedMotion()) {
      track(d.node.animate([{ transform: from }, { transform: 'translate(0px, 0px) rotate(0deg)' }],
        { duration: 320, easing: 'cubic-bezier(.3,1.35,.5,1)' }));
    }
  }

  /* ═══════════════ Events ═══════════════ */
  function bindEvents() {
    // start screen
    el.catGrid.addEventListener('click', function (e) {
      var chip = e.target.closest('.cat-chip');
      if (!chip) return;
      var id = chip.getAttribute('data-cat');
      var sel = selectedSet();
      if (sel[id]) delete sel[id]; else sel[id] = true;
      state.settings.categories = DATA.categories.map(function (c) { return c.id; }).filter(function (cid) { return sel[cid]; });
      save();
      syncCategoryChips();
    });
    el.catToggleAll.addEventListener('click', function () {
      var all = state.settings.categories.length === DATA.categories.length;
      state.settings.categories = all ? [] : DATA.categories.map(function (c) { return c.id; });
      save();
      syncCategoryChips();
    });
    el.specialSwitch.addEventListener('change', function () {
      state.settings.specials = el.specialSwitch.checked;
      save();
      syncCount();
      updateSummary();
    });

    // card count: typed directly (digits only; full-width ０-９ from a Japanese IME are accepted)
    var digitsOnly = function (s) {
      return String(s)
        .replace(/[０-９]/g, function (d) { return String.fromCharCode(d.charCodeAt(0) - 0xFEE0); })
        .replace(/\D+/g, '')
        .slice(0, 3);
    };
    var composing = false;
    var applyTyped = function () {
      var input = el.countInput;
      var clean = digitsOnly(input.value);
      if (clean !== input.value) {
        var pos = Math.max(0, (input.selectionStart || clean.length) - (input.value.length - clean.length));
        input.value = clean;
        try { input.setSelectionRange(pos, pos); } catch (e) { /* not focused */ }
      }
      var n = parseInt(clean, 10);
      if (n >= 1) {
        // live preview: summary and buttons follow while typing; the field itself is clamped on commit
        state.settings.count = n;
        save();
        updateSummary();
        var plan = deckCounts();
        el.stepDown.disabled = !plan.max || plan.total <= 1;
        el.stepUp.disabled = !plan.max || plan.total >= plan.max;
        $$('button', el.countPresets).forEach(function (b) {
          b.setAttribute('aria-pressed', String(b.getAttribute('data-count') === String(n)));
        });
      }
    };
    var countBefore = null;           // setting when the field got focus (Esc / empty input restore it)
    var restoreBefore = function () {
      if (countBefore !== null) setCount(countBefore); else syncCount();
    };
    /** Range is 1 … the most cards the current selection allows; out-of-range input snaps into it. */
    var commitTyped = function () {
      var n = parseInt(digitsOnly(el.countInput.value), 10);
      countBefore = null;
      if (!(n >= 1)) { restoreBefore(); return; }   // empty or 0
      var max = deckCounts().max;
      if (max && n > max) {
        setCount(max);
        el.countNote.hidden = false;
        el.countNote.innerHTML = ja('このカテゴリーでは最大 ' + max + ' 枚です。') +
          '<span class="ko" lang="ko">선택한 카테고리로는 최대 ' + max + '장까지 뽑을 수 있어요.</span>';
      } else {
        setCount(n);
      }
    };
    el.countInput.addEventListener('compositionstart', function () { composing = true; });
    el.countInput.addEventListener('compositionend', function () { composing = false; applyTyped(); });
    el.countInput.addEventListener('input', function () { if (!composing) applyTyped(); });
    el.countInput.addEventListener('change', commitTyped);
    el.countInput.addEventListener('blur', commitTyped);
    el.countInput.addEventListener('focus', function () {
      countBefore = state.settings.count;
      el.countInput.select();
    });
    el.countInput.addEventListener('keydown', function (e) {
      if (e.isComposing) return;
      if (e.key === 'Enter') { e.preventDefault(); commitTyped(); el.countInput.blur(); }
      else if (e.key === 'Escape') { e.preventDefault(); var b = countBefore; countBefore = null; if (b !== null) setCount(b); el.countInput.blur(); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); stepCount(e.key === 'ArrowUp' ? 1 : -1); el.countInput.select(); }
    });

    // card count: presets, −/＋ (press and hold repeats)
    el.countPresets.addEventListener('click', function (e) {
      var b = e.target.closest('[data-count]');
      if (!b) return;
      var v = b.getAttribute('data-count');
      setCount(v === 'all' ? 'all' : Number(v));
    });
    [el.stepDown, el.stepUp].forEach(function (btn) {
      var dir = Number(btn.getAttribute('data-step'));
      var hold = 0;
      var byPointer = false;
      var stop = function () { window.clearTimeout(hold); window.clearInterval(hold); hold = 0; };
      btn.addEventListener('pointerdown', function (e) {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        byPointer = true;
        stepCount(dir);
        stop();
        hold = window.setTimeout(function () {
          hold = window.setInterval(function () {
            if (btn.disabled) { stop(); return; }
            stepCount(dir);
          }, 70);
        }, 420);
      });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (t) { btn.addEventListener(t, stop); });
      btn.addEventListener('click', function () {
        if (byPointer) { byPointer = false; return; }   // already stepped on pointerdown
        stepCount(dir);                                  // keyboard (Enter / Space)
      });
    });
    el.btnStart.addEventListener('click', function () {
      if (hasResume()) resumeSession(); else startNewSession();
    });
    el.btnNew.addEventListener('click', startNewSession);
    el.heroDeck.addEventListener('click', function () {
      if (el.btnStart.disabled) {
        $('#setup').scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
        return;
      }
      if (hasResume()) resumeSession(); else startNewSession();
    });

    // game
    $('#btn-home').addEventListener('click', goHome);
    $('#btn-menu').addEventListener('click', function () { resetRestartConfirm(); openDialog(el.dlgMenu); });
    el.btnDraw.addEventListener('click', function () { primaryAction(); });
    el.btnPrev.addEventListener('click', function () { goPrev(); });
    el.btnLatest.addEventListener('click', goLatest);
    $$('.hint-btn').forEach(function (b) {
      b.addEventListener('click', function () { toggleHint(b.getAttribute('data-hint')); });
    });
    $('#btn-more-close').addEventListener('click', function () {
      ui.hints.more = false;
      applyHints();
      hintButton('more').focus({ preventScroll: true });
    });

    el.stage.addEventListener('pointerdown', onPointerDown);
    el.stage.addEventListener('pointermove', onPointerMove, { passive: false });
    el.stage.addEventListener('pointerup', onPointerUp);
    el.stage.addEventListener('pointercancel', onPointerUp);

    // end
    $('#btn-again').addEventListener('click', startNewSession);
    $('#btn-change').addEventListener('click', function () {
      state.session = null;
      goHome();
      window.requestAnimationFrame(function () {
        $('#setup').scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start' });
      });
    });

    // dialogs
    $$('[data-open="rules"]').forEach(function (b) { b.addEventListener('click', function () { openDialog(el.dlgRules); }); });
    [el.dlgRules, el.dlgMenu].forEach(function (dlg) {
      dlg.addEventListener('click', function (e) {
        if (e.target === dlg || e.target.closest('[data-close]')) closeDialog(dlg);
      });
    });
    el.dlgMenu.addEventListener('close', resetRestartConfirm);
    el.dlgMenu.addEventListener('click', function (e) {
      var sizeBtn = e.target.closest('.segmented [data-textsize]');
      if (sizeBtn) { setTextSize(sizeBtn.getAttribute('data-textsize')); return; }
      var item = e.target.closest('[data-action]');
      if (!item) return;
      var action = item.getAttribute('data-action');
      if (action === 'restart') {
        if (!item.classList.contains('is-confirm')) {
          item.classList.add('is-confirm');
          $('.menu-item-label', item).textContent = 'もう一度押すと、やり直します';
          window.clearTimeout(ui.confirmTimer);
          ui.confirmTimer = window.setTimeout(resetRestartConfirm, 4000);
          return;
        }
        closeDialog(el.dlgMenu);
        startNewSession();
        toast('シャッフルしました。最初からはじめます。', '카드를 섞었어요. 처음부터 시작해요.');
        return;
      }
      closeDialog(el.dlgMenu);
      if (action === 'rules') openDialog(el.dlgRules);
      else if (action === 'finish') finishSession();
      else if (action === 'home') goHome();
    });

    // keyboard
    document.addEventListener('keydown', function (e) {
      if (!el.screens.game.classList.contains('is-active')) return;
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      if (el.dlgMenu.open || el.dlgRules.open) return;
      var tag = (e.target && e.target.tagName) || '';
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return;
      var k = e.key;
      if (k === 'ArrowRight' || k === 'n' || k === 'N') { e.preventDefault(); primaryAction(); }
      else if (k === 'ArrowLeft' || k === 'p' || k === 'P') { e.preventDefault(); goPrev(); }
      else if (k === '1') toggleHint('reading');
      else if (k === '2') toggleHint('ko');
      else if (k === '3') toggleHint('more');
      else if (k === 'Escape' && ui.hints.more) { ui.hints.more = false; applyHints(); }
    });

    // layout
    var relayout = function () { if (ui.hints.more) layoutMore(); };
    if (typeof ResizeObserver === 'function') {
      var ro = new ResizeObserver(relayout);
      ro.observe(el.stage);
      ro.observe(el.morePanel);
    } else {
      window.addEventListener('resize', relayout);
    }
  }

  /* ═══════════════ Boot ═══════════════ */
  /** Give static Japanese copy the same phrase-level line breaks as the cards. */
  function segmentStatic() {
    $$('[data-seg]').forEach(function (node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (t) {
        if (t.nodeType !== 3 || !t.nodeValue.trim()) return;
        var frag = document.createDocumentFragment();
        Core.segmentJa(t.nodeValue).forEach(function (chunk, i) {
          if (i) frag.appendChild(document.createElement('wbr'));
          frag.appendChild(document.createTextNode(chunk));
        });
        node.replaceChild(frag, t);
      });
    });
  }

  function boot() {
    segmentStatic();
    document.documentElement.setAttribute('data-text', state.settings.textSize);
    $$('[data-textsize]', el.dlgMenu).forEach(function (b) {
      b.setAttribute('aria-pressed', b.getAttribute('data-textsize') === state.settings.textSize ? 'true' : 'false');
    });
    renderCategoryGrid();
    renderHero();
    renderStart();
    bindEvents();

    var s = state.session;
    if (state.screen === 'game' && s && !s.finished && s.drawn > 0) {
      showScreen('game');
      updateChrome();
      transitionTo(currentCard(), 'appear');
    } else if (state.screen === 'end' && s) {
      renderEnd();
      showScreen('end');
    } else {
      state.screen = 'start';
      showScreen('start');
    }
    save();

    if (parsed.recovered) {
      toast('保存データを読み込めなかったため、新しく始めます。', '저장된 데이터를 불러오지 못해 새로 시작해요.');
    }

    // PWA bits only make sense over http(s); file:// would just log CORS errors
    if (/^https?:$/.test(location.protocol)) {
      var manifest = document.createElement('link');
      manifest.rel = 'manifest';
      manifest.href = 'manifest.webmanifest';
      document.head.appendChild(manifest);
    }
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      window.addEventListener('load', function () {
        navigator.serviceWorker.register('sw.js').catch(function () { /* offline cache is optional */ });
      });
    }
  }

  // test hook (read-only snapshot) — handy for automated checks
  window.__oshaberi = {
    state: function () { return JSON.parse(JSON.stringify(state)); },
    cards: cardById
  };

  boot();
})();
