/* Sage — https://sagetarot.app
 * Copyright © 2026 Future Proof Works. All rights reserved.
 * Not licensed for reuse or redistribution. See LICENSE.
 */

/* Sage — application shell, views and interaction. */
(function (S) {
  'use strict';

  var app = document.getElementById('app');

  var state = {
    view: 'draw',
    draft: null,          // { spreadId, question, draws:{posId:{cardId,reversed}} }
    picker: null,         // { positionId, reversed, query, suit }
    openReadingId: null,
    openCardId: null,
    libFilter: { q: '', suit: 'all' },
    quiz: null,
    guest: false,        // reading for someone else — kept out of your own data
    guestName: '',
    aiTab: 0,
    aiBusy: false
  };

  /* ================= helpers ================= */

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function toast(msg) {
    var t = document.createElement('div');
    t.className = 'toast'; t.textContent = msg;
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 2600);
  }
  /* ---- analytics ----
     Sage is a single page, so Google Analytics would otherwise record one
     pageview per visit and nothing else. These send a virtual pageview when the
     view changes, plus a handful of events for what actually gets used.
     Nothing personal is sent: no questions, no notes, no card names, no dates. */

  var lastTracked = null;

  /* consent.js owns the tracker, so storage.js and offline.js can reach it too.
     The rule for every call below is written there: counts, enums and booleans,
     never the reader's own words. */
  function track(name, params) {
    if (S.track) S.track(name, params);
  }
  function bucket(n, edges) {
    return S.bucket ? S.bucket(n, edges) : String(n);
  }

  function trackView(view) {
    if (view === lastTracked) return;
    lastTracked = view;
    if (typeof window.gtag !== 'function') return;
    try {
      window.gtag('event', 'page_view', {
        page_title: 'Sage — ' + view,
        page_path: '/' + view,
        page_location: location.origin + location.pathname + '#' + view
      });
    } catch (e) {}
  }

  function fmtDate(iso) {
    var d = new Date(iso);
    return d.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
  }

  var SUIT_GLYPH = { wands: '♣', cups: '♥', swords: '♠', pentacles: '♦' };
  var SUIT_LABEL = { wands: 'Wands', cups: 'Cups', swords: 'Swords', pentacles: 'Pentacles' };
  var RANK = { 1:'Ace', 11:'Page', 12:'Knight', 13:'Queen', 14:'King' };
  var ROMAN = ['0','I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII','XIII','XIV','XV','XVI','XVII','XVIII','XIX','XX','XXI'];

  /* ---- card imagery: local override → Wikimedia Commons → drawn fallback ---- */

  function commonsUrl(file, width) {
    return 'https://commons.wikimedia.org/wiki/Special:FilePath/' +
      encodeURIComponent(file) + '?width=' + (width || 500);
  }
  function localUrl(file) { return 'images/' + file; }

  /* Selected deck first. If that deck is missing a card, fall back to
     Rider–Waite rather than showing a hole, then to Wikimedia as a last
     resort — so a partial deck degrades card by card instead of breaking. */
  S.imgChain = function (card, width) {
    var d = S.deck();
    var chain = [d.dir + d.file(card)];
    if (d.id !== 'rws') chain.push('images/' + card.img);
    chain.push(commonsUrl(card.img, width));
    return chain;
  };

  S.cardImgHTML = function (card, width, alt) {
    var chain = S.imgChain(card, width);
    return '<img src="' + esc(chain[0]) + '" alt="' + esc(alt || card.name) + '" loading="lazy" ' +
      'data-chain="' + esc(JSON.stringify(chain)) + '" data-step="0" data-card="' + esc(card.id) + '" ' +
      'onerror="SAGE.imgFail(this)">';
  };

  S.imgFail = function (img) {
    var chain, step = parseInt(img.getAttribute('data-step') || '0', 10);
    try { chain = JSON.parse(img.getAttribute('data-chain')); } catch (e) { chain = []; }
    if (step + 1 < chain.length) {
      img.setAttribute('data-step', String(step + 1));
      img.src = chain[step + 1];
      return;
    }
    var card = S.cardById(img.getAttribute('data-card'));
    if (!img.parentNode) return;
    img.outerHTML = fallbackFace(card);   // replace only the image; captions survive
  };

  function fallbackFace(card) {
    if (!card) return '<div class="card-fallback"><div class="glyph">✦</div></div>';
    var glyph = card.arcana === 'major' ? '✦' : SUIT_GLYPH[card.suit];
    var rn = card.arcana === 'major' ? ROMAN[card.num] : (RANK[card.num] || card.num);
    return '<div class="card-fallback">' +
      '<div class="rn">' + esc(rn) + '</div>' +
      '<div class="glyph">' + glyph + '</div>' +
      '<div class="nm">' + esc(card.name) + '</div>' +
      '</div>';
  }

  function orientLabel(rev) { return rev ? 'Reversed' : 'Upright'; }

  /* ================= navigation ================= */

  /* ---- routing ----
     Hash URLs rather than paths, so GitHub Pages needs no configuration: every
     view is bookmarkable, and the browser's own back and forward buttons work
     instead of being a way to leave the site by accident. */

  function cardSlug(card) {
    return card.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }
  function cardBySlug(s) {
    for (var i = 0; i < S.CARDS.length; i++) if (cardSlug(S.CARDS[i]) === s) return S.CARDS[i];
    return null;
  }

  function hashFor() {
    switch (state.view) {
      case 'journal':  return '#/journal';
      case 'themes':   return '#/journal/themes';
      case 'guests':   return '#/journal/guests';
      case 'library':  return '#/deck/library';
      case 'mine':     return '#/deck/mine';
      case 'yours':    return '#/deck/birth';
      case 'study':    return '#/learn/study';
      case 'learn':    return '#/learn/about';
      case 'sage':     return '#/learn/sage';
      case 'settings': return '#/settings';
      case 'card': {
        var c = S.cardById(state.openCardId);
        return c ? '#/card/' + cardSlug(c) : '#/deck/library';
      }
      case 'reading':
        return state.openReadingId ? '#/reading/' + state.openReadingId : '#/journal';
      default: return '#/read';
    }
  }

  /* True for a hash this router owns. Every route it emits starts with "#/",
     so anything else is an ordinary in-page anchor and none of its business.

     The Learn contents are plain "#learn-suits" links, and without this the
     router stripped the "#", failed to match any branch, and fell through to
     its default view — so clicking a section jumped to Read. */
  function isRoute(hash) {
    return /^#\//.test(hash || '');
  }

  function applyHash() {
    var parts = (location.hash || '').replace(/^#\/?/, '').split('/').filter(Boolean);
    var a = parts[0] || '', b = parts[1] || '';

    if (a === 'journal') {
      if (state.guest) { state.view = 'guests'; return; }
      state.view = b === 'themes' ? 'themes' : (b === 'guests' ? 'guests' : 'journal');
      return;
    }
    if (a === 'deck') {
      state.view = b === 'mine' ? 'mine' : (b === 'birth' ? 'yours' : 'library');
      return;
    }
    if (a === 'learn') {
      state.view = b === 'about' ? 'learn' : (b === 'sage' ? 'sage' : 'study');
      return;
    }
    if (a === 'settings') { state.view = 'settings'; return; }

    if (a === 'card') {
      var c = cardBySlug(b);
      if (c) { state.openCardId = c.id; state.view = 'card'; }
      else state.view = 'library';
      return;
    }
    if (a === 'reading') {
      if (b && S.store.reading(b)) { state.openReadingId = b; state.view = 'reading'; }
      else state.view = 'journal';
      return;
    }
    /* A link shared straight to a Learn section, for example #learn-suits.
       Open Learn and let the browser scroll to the anchor once it exists. */
    if (/^#learn-/.test(location.hash || '')) {
      state.view = 'learn';
      var anchor = location.hash;
      setTimeout(function () {
        var el = document.querySelector(anchor.replace('#', '#'));
        if (el) el.scrollIntoView();
      }, 0);
      return;
    }

    state.view = 'draw';
  }

  /* Set while we are the ones changing the hash, so our own write does not come
     back round as though the visitor had pressed back. */
  var ownHashChange = false;

  function go(view, opts) {
    meaningCloseAll();
    state.view = view;
    if (opts && opts.readingId) state.openReadingId = opts.readingId;
    if (opts && opts.cardId) state.openCardId = opts.cardId;

    var h = hashFor();
    if (location.hash !== h) {
      ownHashChange = true;
      location.hash = h;
    }
    window.scrollTo(0, 0);
    render();
  }

  window.addEventListener('hashchange', function () {
    if (ownHashChange) { ownHashChange = false; return; }

    /* An anchor within the page. Let the browser scroll to it and leave the
       view alone: re-rendering here would both change the view and throw away
       the scroll the browser just performed. */
    if (!isRoute(location.hash)) return;

    meaningCloseAll();
    applyHash();
    window.scrollTo(0, 0);
    render();
  });

  document.querySelector('.topbar').addEventListener('click', function (e) {
    var b = e.target.closest('[data-nav]');
    if (!b) return;
    /* Regular clicks stay in the app; modified clicks open the real card index. */
    if (b.tagName === 'A' &&
        (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) return;
    e.preventDefault();
    var to = b.getAttribute('data-nav');
    if (to === 'draw') state.openReadingId = null;
    /* In guest mode the Journal tab shows the guest list instead. */
    if (to === 'journal' && state.guest) to = 'guests';
    go(to);
  });
  /* The brand carries data-nav="draw", so the header listener above covers it. */

  /* Four top-level sections; everything else is a tab inside one of them. */
  var SECTION = {
    draw:'read', reading:'journal',
    journal:'journal', themes:'journal', guests:'journal',
    library:'deck', mine:'deck', yours:'deck', card:'deck',
    study:'learn', learn:'learn',
    settings:'settings'
  };
  var NAV_SECTION = { draw:'read', journal:'journal', library:'deck', study:'learn', settings:'settings' };

  function syncNav() {
    var want = SECTION[state.view] || state.view;
    document.querySelectorAll('#nav [data-nav], .top-settings').forEach(function (b) {
      b.classList.toggle('active', NAV_SECTION[b.getAttribute('data-nav')] === want);
    });
    document.body.classList.toggle('guest-mode', state.guest);

    var chip = document.getElementById('streakChip');
    if (chip) {
      var n = state.guest ? 0 : S.store.streak();
      chip.textContent = n ? n + (n === 1 ? ' day running' : ' days running') : '';
    }
  }

  /* Tab strip shown at the top of a section. */
  function sectionTabs(tabs) {
    return '<div class="sec-tabs">' + tabs.map(function (t) {
      return '<button class="sec-tab' + (t.view === state.view ? ' on' : '') +
        '" data-action="go-view" data-view="' + t.view + '">' + esc(t.label) + '</button>';
    }).join('') + '</div>';
  }

  function journalTabs() {
    if (state.guest) return '';           // guests see only their own list
    return sectionTabs([
      { view:'journal', label:'Entries' },
      { view:'themes',  label:'Themes' }
    ]);
  }

  function deckTabs() {
    var tabs = [{ view:'library', label:'Library' }];
    if (!state.guest) {
      tabs.push({ view:'mine',  label:'My Cards' });
      tabs.push({ view:'yours', label:'Birth Cards' });
    }
    return sectionTabs(tabs);
  }

  /* "Getting the most out of Sage" used to be the ninth section of a long essay
     about tarot, which is the last place anyone would look for how to use the
     app. It is its own tab now. */
  var SAGE_SECTION = 'sage';

  function learnTabs() {
    return sectionTabs([
      { view:'study', label:'Study' },
      { view:'learn', label:'Learn About Tarot' },
      { view:'sage',  label:'Get the Most from Sage' }
    ]);
  }

  /* Everything in the Learn essay except the section about Sage itself. */
  function learnEssay() {
    return S.LEARN.filter(function (s) { return s.id !== SAGE_SECTION; });
  }

  function viewSageTips() {
    var sec = null;
    S.LEARN.forEach(function (s) { if (s.id === SAGE_SECTION) sec = s; });

    var h = '<div class="wrap view"><div class="page-head">' +
      '<div class="eyebrow">Learn</div><h1>Get the most from Sage</h1>' +
      '<p class="lede">The habits that make the difference between a pile of saved readings and ' +
      'something you actually learn from.</p></div>' + learnTabs();

    if (!sec) {
      return h + '<div class="empty"><p>Nothing here yet.</p></div></div>';
    }

    h += '<p class="section-label" id="learn-' + esc(sec.id) + '">' + esc(sec.title) + '</p>' +
      '<div class="prose">';
    sec.body.forEach(function (p) { h += '<p>' + esc(p) + '</p>'; });
    h += '</div>';
    if (sec.after) {
      h += '<div class="prose">';
      sec.after.forEach(function (p) { h += '<p>' + esc(p) + '</p>'; });
      h += '</div>';
    }

    h += '<div class="ornament">✦ ✦ ✦</div>' +
      '<div class="panel"><h3 style="margin-bottom:8px">Ready to try a reading?</h3>' +
      '<p>A single card takes a minute and is the best way to start. Shuffle, pull one, and record it.</p>' +
      '<div class="actions" style="margin-top:14px">' +
      '<button class="btn" data-action="goto-draw">Draw a reading</button>' +
      '<button class="btn ghost" data-action="goto-library">Browse all 78 cards</button></div></div>';

    return h + '</div>';
  }

  /* ================= view: new reading ================= */

  function viewDraw() {
    if (!state.draft) return chooseSpread();
    return buildBoard();
  }

  /* The daily strip and streak now live in the Read band and the site header. */

  /* ================= first run ================= */

  function viewWelcome() {
    return '<div class="wrap view welcome">' +
      '<div class="welcome-inner">' +
        '<div class="eyebrow">Welcome</div>' +
        '<h1>Sage is a journal for readings you do yourself</h1>' +
        '<p class="lede">You shuffle and pull the cards from your own deck. Sage records what came out, ' +
        'writes a detailed reading from it, keeps every one, and shows you what starts repeating across them. ' +
        'There is no deck in here to shuffle — that part stays in your hands.</p>' +

        '<div class="welcome-points">' +
          '<div><b>Everything stays in this browser</b>' +
          '<p>Your readings and notes are saved on this device only — never uploaded, and there is no account. ' +
          'That also means clearing your browser data erases the lot, so an exported backup is the only copy that ' +
          'survives it. Sage does send anonymous usage statistics, which you can switch off in Settings.</p></div>' +

          '<div><b>New to tarot?</b>' +
          '<p>The Learn section explains how the deck is put together, what the suits mean and what reversed ' +
          'actually means, in plain English. Start with a single card a day; it teaches more than the occasional ' +
          'big spread.</p></div>' +

          '<div><b>Been here before?</b>' +
          '<p>If you have used Sage on another device or lost your data, import a backup file and your readings, ' +
          'notes and preferences come straight back. API keys are never in the backup, so those get re-entered.</p></div>' +
        '</div>' +

        '<div class="actions welcome-actions">' +
          '<button class="btn" data-action="welcome-start">Start fresh</button>' +
          '<button class="btn ghost" data-action="welcome-import">Import a backup</button>' +
          '<button class="btn quiet" data-action="welcome-learn">Read the basics first</button>' +
        '</div>' +
        '<input type="file" id="importFile" accept="application/json" class="hidden">' +
      '</div></div>';
  }

  function backupBar() {
    var n = S.store.backupNudge();
    if (!n) return '';
    return '<div class="nudge">' +
      '<span><b>' + n.readings + ' readings and no recent backup.</b> ' +
      (n.daysSince === null
        ? 'You have never exported one — and a backup is the only copy that survives clearing your browser data.'
        : 'Your last export was ' + n.daysSince + ' days ago.') + '</span>' +
      '<span class="nudge-acts">' +
        '<button class="btn ghost sm" data-action="export">Export now</button>' +
        '<button class="btn quiet sm" data-action="dismiss-nudge">Not now</button>' +
      '</span></div>';
  }

  function guestSwitch() {
    return '<div class="guest-switch ' + (state.guest ? 'on' : '') + '">' +
      '<button type="button" class="rev-toggle ' + (state.guest ? 'on' : '') + '" data-action="toggle-guest"' +
        ' aria-pressed="' + (state.guest ? 'true' : 'false') + '">' +
        '<span class="sw"></span><span class="lbl">For someone else</span>' +
      '</button>' +
      (state.guest
        ? '<input type="text" id="guestName" value="' + esc(state.guestName) + '" placeholder="their name">' +
          '<span class="note">Filed separately — nothing here touches your own journal, themes or streak.</span>'
        : '') +
      '</div>';
  }

  /* The Read page: a band across the top for today, then spreads on the left
     and what you were doing lately on the right. */
  function chooseSpread() {
    var days = state.guest ? {} : S.store.byDay();
    var todayKey = S.dayKey(new Date());
    var today = days[todayKey];
    var todayCard = today ? S.cardById(today.draws[0].cardId) : null;

    var h = '<div class="read">';
    if (!state.guest) h += backupBar();

    /* ---- band ---- */
    h += '<div class="read-band"><div class="band-inner">' +
      '<div class="band-top">' +
        '<span class="eyebrow">' + esc(new Date().toLocaleDateString(undefined,
          { weekday:'long', day:'numeric', month:'long' })) + '</span>' +
        guestSwitch() +
      '</div>' +
      '<div class="band-cols"><div class="band-lead">';

    if (state.guest) {
      h += '<h1>A reading for someone else</h1>' +
        '<p class="lede">Draw as normal. It will be saved under Guest Readings and counted towards none of your own statistics.</p>';
    } else if (today) {
      h += '<h1>You have drawn today</h1>' +
        '<p class="lede">' + esc(todayCard ? todayCard.name : '') +
        (today.draws[0].reversed ? ', reversed' : '') +
        (todayCard && S.cardShort(todayCard) ? ' — ' + esc(S.cardShort(todayCard)) : '') + '</p>' +
        '<div class="actions">' +
        '<button class="btn ghost" data-action="open-reading" data-id="' + today.id + '">Open today\'s reading</button>' +
        '</div>';
    } else {
      h += '<h1>You haven\'t drawn today</h1>' +
        '<p class="lede">Shuffle, cut, pull one. A card a day teaches interpretation faster than the occasional big spread.</p>' +
        '<div class="actions"><button class="btn" data-action="daily-draw">Draw today\'s card</button></div>';
    }
    h += '</div>';

    if (!state.guest) {
      h += '<div class="band-strip"><div class="eyebrow">Last thirty days</div><div class="strip">';
      for (var i = 29; i >= 0; i--) {
        var d = new Date(); d.setDate(d.getDate() - i);
        var key = S.dayKey(d), rec = days[key], isToday = key === todayKey;
        var label = d.toLocaleDateString(undefined, { weekday:'short', day:'numeric', month:'short' });
        if (rec) {
          var c = S.cardById(rec.draws[0].cardId);
          h += '<button class="day filled' + (isToday ? ' today' : '') + '" data-action="open-reading" data-id="' +
            rec.id + '" title="' + esc(label + ' — ' + (c ? c.name : '')) + '">' +
            (c ? S.cardImgHTML(c, 100) : '') + '</button>';
        } else {
          h += '<span class="day empty' + (isToday ? ' today' : '') + '" title="' + esc(label) + '"></span>';
        }
      }
      h += '</div></div>';
    }
    h += '</div></div></div>';

    /* ---- two columns ---- */
    h += '<div class="read-grid"><div class="read-spreads">' +
      '<div class="eyebrow">' + (state.guest ? 'Choose a spread' : 'Or choose a spread') + '</div><div class="rows">';

    S.SPREADS.forEach(function (sp) {
      var pips = '';
      for (var p = 0; p < sp.positions.length; p++) pips += '<i></i>';
      h += '<button class="row spread" data-action="pick-spread" data-id="' + sp.id + '">' +
        '<span><span class="rname">' + esc(sp.name) + '</span>' +
        '<span class="rsub">' + esc(sp.blurb) + '</span></span>' +
        '<span class="pips">' + pips + '</span></button>';
    });
    h += '</div></div>';

    /* right rail */
    h += '<div class="read-rail">';

    if (!state.guest) {
      var all = S.store.readings();
      var T = all.length >= 2 ? S.findThemes(all) : null;
      if (T && T.notes.length) {
        h += '<div class="eyebrow">Returning lately</div>' +
          '<p class="rail-lead">' + esc(T.notes[0].title) + '</p>' +
          '<p class="rail-sub">' + esc(firstSentences(T.notes[0].text, 2)) + '</p>' +
          '<button class="btn quiet sm" data-action="go-view" data-view="themes">All themes →</button>' +
          '<hr class="divider tight">';
      }
    }

    var recent = (state.guest ? S.store.guestReadings() : S.store.readings()).slice(0, 4);
    if (recent.length) {
      h += '<div class="eyebrow">Pick up where you left off</div><div class="rows">';
      recent.forEach(function (r) { h += journalItem(r, true); });
      h += '</div>';
    } else {
      h += '<div class="eyebrow">Nothing yet</div>' +
        '<p class="rail-sub">Your saved readings will collect here.</p>';
    }

    h += '</div></div></div>';
    return h;
  }

  function firstSentences(text, n) {
    var parts = String(text).match(/[^.!?]+[.!?]+/g) || [text];
    return parts.slice(0, n).join(' ').trim();
  }

  function slotWidth(cols) {
    if (cols <= 1) return 190;
    if (cols <= 3) return 150;
    if (cols === 4) return 132;
    if (cols === 5) return 118;
    return 104;
  }

  /* Most spreads use equal columns; a spread may declare colw to widen one
     (the Celtic Cross needs room for the sideways crossing card). */
  function boardCols(sp, w) {
    if (sp.colw) {
      return sp.colw.map(function (m) { return Math.round(w * m) + 'px'; }).join(' ');
    }
    return 'repeat(' + sp.cols + ',' + w + 'px)';
  }

  /* One slot on the board. Shared by the entry board and the saved reading. */
  function slotHTML(pos, i, placed, w, interactive) {
    var card = placed ? S.cardById(placed.cardId) : null;
    var style = pos.col ? 'grid-column:' + pos.col + ';grid-row:' + pos.row + ';' : '';

    /* An empty slot used to name its position inside the box and again in the
       .pos-label underneath it, so a single-card spread read "The Card" twice,
       above and below a dashed rectangle.

       It carries no words now, only the plus. An instruction here would be the
       same sentence repeated ten times on a Celtic Cross, and the eye has to
       skip all ten to reach the position names, which are the text that
       matters. The instruction exists twice on the page already without
       repeating: the eyebrow counts "0 of 10 placed" and the primary button
       says "Place your cards". The slot is a button with an aria-label naming
       its position, so a screen reader still hears "Choose the card you drew
       for The Crown" whether or not anything is painted.

       What that leaves is the other half of the audit's finding, that the slot
       is too quiet. Answered in theme.css with a heavier plus and a 2px edge
       rather than with words.

       A saved reading is not asking for anything, so an empty slot there says
       "Not placed" and shows no plus. */
    var content = card
      ? '<div class="card-face ' + (placed.reversed ? 'rev' : '') + '">' +
          S.cardImgHTML(card, 400) +
          (placed.reversed && !interactive ? '<span class="rev-flag">Rev</span>' : '') +
          '<span class="cap">' + esc(card.name) + '</span></div>'
      : (interactive
          ? '<span class="plus">+</span>'
          : '<span class="slot-name">Not placed</span>');

    /* On the entry board a filled card gets its own reverse control, so you can
       flip it without reopening the picker. It doubles as the reversed marker. */
    var flip = (interactive && card)
      ? '<button class="flip' + (placed.reversed ? ' on' : '') + '" data-action="flip" data-pos="' + pos.id + '" ' +
        'title="' + (placed.reversed ? 'Reversed — click to set upright' : 'Upright — click to reverse') + '" ' +
        'aria-label="Toggle reversed">↻</button>'
      : '';

    /* The slot is the single most important control in the app and it was a
       plain <div> carrying a data-action, so it could be clicked and nothing
       else: no keyboard, no focus, and a screen reader announcing nothing at
       all. On the entry board it is a button; in a saved reading it is not a
       control, so it stays a div rather than being a button that does nothing.

       The label has to say which position, because a Celtic Cross board is ten
       of these and "button" ten times is no use. */
    var label = card
      ? 'Change ' + pos.name + ', currently ' + card.name +
        (placed.reversed ? ', reversed' : ', upright')
      : 'Choose the card you drew for ' + pos.name;

    var tag = interactive ? 'button' : 'div';
    var attrs = 'class="slot-inner"' +
      (interactive
        ? ' type="button" data-action="open-picker" data-pos="' + pos.id + '"' +
          ' aria-label="' + esc(label) + '"'
        : '');

    var body;
    if (pos.rot) {
      /* A landscape box holds the card, which is rotated inside it — so the
         slot occupies the space it actually looks like it occupies. */
      body = '<div class="cross-box" style="width:' + Math.round(w * 1.714) + 'px;height:' + w + 'px">' +
        '<' + tag + ' ' + attrs + ' style="width:' + w + 'px">' + content + '</' + tag + '>' + flip + '</div>';
    } else {
      /* flip is a button and now so is the slot, and a button inside a button
         is not valid and does not receive clicks reliably. It moves out to sit
         beside the slot instead. .slot is position:relative and .slot-inner
         starts at its top-left corner, so the absolute placement is unchanged. */
      body = '<' + tag + ' ' + attrs + '>' + content + '</' + tag + '>' + flip;
    }

    return '<div class="slot ' + (card ? 'filled ' : '') + (pos.rot ? 'crossing' : '') +
      '" style="' + style + '">' +
      '<span class="num">' + (i + 1) + '</span>' + body +
      '<div class="pos-label">' + esc(pos.name) + '</div></div>';
  }

  function buildBoard() {
    var sp = S.getSpread(state.draft.spreadId);
    var d = state.draft;
    var filled = sp.positions.filter(function (p) { return d.draws[p.id]; }).length;
    var w = slotWidth(sp.cols);

    var h = '<div class="wrap view">' +
      '<div class="page-head">' +
        '<div class="eyebrow">' + esc(sp.tag) + ' · ' + filled + ' of ' + sp.positions.length + ' placed</div>' +
        '<h1>' + esc(sp.name) + '</h1>' +
        '<p class="lede">' + esc(sp.blurb) + '</p>' +
      '</div>';

    if (state.guest) {
      h += '<div class="guest-bar"><span class="tag">Guest reading</span>' +
        '<label>For <input type="text" id="guestName" value="' + esc(state.guestName) + '" placeholder="a name"></label>' +
        '<span class="msg">Filed separately — none of this touches your own journal or stats.</span></div>';
    }

    h += '<div class="ask-row">' +
      '<label class="field" style="margin-bottom:0">' +
      '<span class="lab">Your question (optional)</span>' +
      '<input type="text" id="question" value="' + esc(d.question) + '" ' +
      'placeholder="What am I not seeing about this job offer?">' +
      '<span class="hint">A stated question sharpens the reading. Leaving it blank is fine — the cards will suggest one.</span>' +
      '</label>' +
      '<div class="field" style="margin-bottom:0"><span class="lab">What is it about?</span>' +
      '<div class="chip-row">';
    S.TOPICS.forEach(function (t) {
      h += '<button class="chip ' + ((d.topic || 'none') === t.id ? 'on' : '') + '" ' +
        'data-action="pick-topic" data-id="' + t.id + '" title="' + esc(t.blurb) + '">' + esc(t.chip) + '</button>';
    });
    h += '</div><span class="hint">Changes what each suit is pointing at. Pentacles means pay and hours in a work question, ' +
      'and who does the washing up in a relationship one.</span></div></div>';

    h += '<div class="board-shell"><div class="board" style="grid-template-columns:' + boardCols(sp, w) + '">';
    sp.positions.forEach(function (pos, i) {
      h += slotHTML(pos, i, d.draws[pos.id], w, true);
    });
    h += '</div></div>';

    h += '<div class="actions" style="margin-top:28px">' +
      /* The count is already in the eyebrow above the board ("0 of 1 placed"),
         so this label does not need to carry it, and carrying it produced
         "Place all 1 cards" on a single-card spread. */
      '<button class="btn" data-action="read" ' + (filled < sp.positions.length ? 'disabled' : '') + '>' +
        (filled < sp.positions.length
          ? (sp.positions.length === 1 ? 'Place your card' : 'Place your cards')
          : 'Read the spread') +
      '</button>' +
      '<button class="btn ghost" data-action="clear-board">Clear</button>' +
      '<button class="btn quiet" data-action="abandon">Choose a different spread</button>' +
      '</div></div>';

    return h;
  }

  /* ================= card picker ================= */

  function openPicker(posId) {
    var existing = state.draft.draws[posId];
    state.picker = {
      positionId: posId,
      reversed: existing ? !!existing.reversed : false,
      query: '', suit: 'all'
    };
    renderPicker();
  }

  function renderPicker() {
    var old = document.querySelector('.modal-backdrop');
    if (old) old.remove();
    if (!state.picker) return;

    var sp = S.getSpread(state.draft.spreadId);
    var pos = null;
    sp.positions.forEach(function (p) { if (p.id === state.picker.positionId) pos = p; });

    var used = {};
    Object.keys(state.draft.draws).forEach(function (k) {
      if (k !== state.picker.positionId) used[state.draft.draws[k].cardId] = true;
    });

    var here = state.draft.draws[state.picker.positionId];
    var chosen = here ? S.cardById(here.cardId) : null;

    var h = '<div class="modal-backdrop" data-action="close-picker-bg">' +
      '<div class="modal" role="dialog" aria-modal="true" aria-label="' +
        esc('Choose the card you drew for ' + pos.name) + '">' +
      '<div class="modal-head">' +
        '<h3>' + esc(pos.name) + '</h3>' +
        '<button class="modal-close" data-action="close-picker">&times;</button>' +
        '<p class="posq">' + esc(pos.q) + '</p>' +
      '</div><div class="modal-body">' +
      '<div class="picker-controls">' +
        '<input type="text" id="pickerSearch" placeholder="Search by name or keyword…" value="' + esc(state.picker.query) + '" autofocus>' +
        '<div class="chip-row">' +
          chip('all', 'All 78') + chip('major', 'Major') + chip('minor', 'Minor') +
          chip('wands', 'Wands') + chip('cups', 'Cups') +
          chip('swords', 'Swords') + chip('pentacles', 'Pentacles') +
        '</div>' +
      '</div>' +
      '<button type="button" class="rev-toggle ' + (state.picker.reversed ? 'on' : '') + '" data-action="toggle-rev"' +
        ' aria-pressed="' + (state.picker.reversed ? 'true' : 'false') + '"' +
        ' style="margin-bottom:18px;width:max-content">' +
        '<span class="sw"></span><span class="lbl">' +
        (state.picker.reversed ? 'Reversed — card is upside down' : 'Upright') +
        (chosen ? ' · applies to ' + esc(chosen.name) + ' now' : '') + '</span>' +
      '</button>' +
      '<div class="card-grid">' + pickerGrid(used) + '</div></div></div></div>';

    var div = document.createElement('div');
    div.innerHTML = h;
    document.body.appendChild(div.firstChild);

    var si = document.getElementById('pickerSearch');
    si.addEventListener('input', function () {
      state.picker.query = si.value;
      document.querySelector('.card-grid').innerHTML = pickerGrid(used);
    });
    si.focus();
  }

  function pickerGrid(used) {
    var q = state.picker.query.toLowerCase();
    var s = state.picker.suit;
    var cards = S.CARDS.filter(function (c) {
      if (s === 'major' && c.arcana !== 'major') return false;
      if (s === 'minor' && c.arcana === 'major') return false;
      if (s !== 'all' && s !== 'major' && s !== 'minor' && c.suit !== s) return false;
      if (!q) return true;
      return c.name.toLowerCase().indexOf(q) >= 0 ||
             (c.kwU.join(' ') + ' ' + c.kwR.join(' ')).toLowerCase().indexOf(q) >= 0;
    });
    if (!cards.length) return '<p style="grid-column:1/-1;color:var(--muted)">No cards match that.</p>';
    var here = state.draft.draws[state.picker.positionId];
    var chosenId = here ? here.cardId : null;
    return cards.map(function (c) {
      var cls = used[c.id] ? 'used' : (c.id === chosenId ? 'chosen' : '');
      return '<button class="card-pick ' + cls + '" data-action="choose-card" data-id="' + c.id + '">' +
        '<span class="thumb">' + S.cardImgHTML(c, 200) + '</span>' +
        '<span class="nm">' + esc(c.name) + '</span></button>';
    }).join('');
  }

  function chip(id, label) {
    return '<button class="chip ' + (state.picker.suit === id ? 'on' : '') + '" data-action="picker-suit" data-suit="' + id + '">' +
      esc(label) + '</button>';
  }

  /* render() replaces the whole view, so whatever had focus before it is gone
     and the keyboard is dumped back at the top of the document. A handler that
     re-renders names what should hold focus once the new DOM exists, and
     afterRender puts it there. */
  function refocusAfterRender(sel) { state.refocus = sel; }

  /* ---- capturing a marked line ----
     Nothing here paints a highlight on the reading. The selection is read, the
     words are copied into a record, and the selection is let go.

     The control lives on <body> rather than inside #app, so a re-render does
     not take it out from under a press that is already happening. Its clicks
     reach the dispatch through the body listener beside handleClick. */

  var QUOTE_SKIP = '[data-quote-skip],.mine,.mine-inline,.mine-edit,textarea,input,button,a';
  var pendingQuote = null;

  function quoteBtn() {
    var b = document.getElementById('quoteBtn');
    if (b) return b;
    b = document.createElement('button');
    b.id = 'quoteBtn';
    b.className = 'quote-btn';
    b.type = 'button';
    b.hidden = true;
    b.setAttribute('data-action', 'add-quote');
    b.textContent = 'Quote';
    /* pointerdown AND mousedown, both prevented. Pressing a control outside
       the text moves the selection before a click handler runs, and the
       selection is the thing being read. Cancelling pointerdown alone is not
       enough with a mouse: the mousedown still lands, the selection moves to
       wherever this control happens to be floating, and the line gets filed
       against whichever block is underneath it. Caught by the spanning test,
       which had been passing on luck. */
    b.addEventListener('pointerdown', function (e) { e.preventDefault(); });
    b.addEventListener('mousedown', function (e) { e.preventDefault(); });
    document.body.appendChild(b);
    return b;
  }

  function hideQuoteBtn() {
    var b = document.getElementById('quoteBtn');
    if (b) b.hidden = true;
    pendingQuote = null;
  }

  function onSelectionChange() {
    if (state.view !== 'reading' || !currentRecord()) return hideQuoteBtn();

    var sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return hideQuoteBtn();
    var text = sel.toString().replace(/\s+/g, ' ').trim();
    if (!text) return hideQuoteBtn();

    /* The range's startContainer, not sel.anchorNode. Both were tried: anchor
       is the end of the gesture the drag began at, which sounds like the right
       rule and is not, because Chromium reports it inconsistently while the
       selection is still settling, and a spanning selection filed itself
       against the wrong block roughly half the time.

       startContainer is document order, always. It also matches the words
       actually stored, since sel.toString() is document order too, so a line
       spanning two blocks is credited to the block it reads from first. */
    var range = sel.getRangeAt(0);
    var node = range.startContainer;
    var el = node && (node.nodeType === 1 ? node : node.parentElement);
    if (!el || el.closest(QUOTE_SKIP)) return hideQuoteBtn();
    var block = el.closest('[data-quote-src]');
    if (!block) return hideQuoteBtn();

    var r = range.getBoundingClientRect();
    if (!r || (!r.width && !r.height)) return hideQuoteBtn();

    pendingQuote = {
      text: text,
      src: block.getAttribute('data-quote-src'),
      label: block.getAttribute('data-quote-label') || '',
      cardId: block.getAttribute('data-quote-card') || null,
      reversed: block.hasAttribute('data-quote-rev')
        ? block.getAttribute('data-quote-rev') === '1' : null
    };

    var b = quoteBtn();
    b.hidden = false;                      /* before measuring, or width is 0 */
    var left = r.left + window.scrollX + (r.width / 2) - (b.offsetWidth / 2);
    var max  = document.documentElement.clientWidth - b.offsetWidth - 10;
    b.style.top  = (r.bottom + window.scrollY + 10) + 'px';
    b.style.left = Math.max(10, Math.min(left, max)) + 'px';
  }

  document.addEventListener('selectionchange', onSelectionChange);

  function applyRefocus() {
    if (!state.refocus) return;
    var el = document.querySelector(state.refocus);
    state.refocus = null;
    if (el && el.focus) el.focus();
  }

  function closePicker() {
    var posId = state.picker ? state.picker.positionId : null;
    state.picker = null;
    var m = document.querySelector('.modal-backdrop');
    if (m) m.remove();
    /* Closing without choosing does not re-render, so the slot that opened the
       picker is still on the page and can take focus straight back. Choosing a
       card does re-render, and that path sets state.refocus instead. */
    if (posId && !state.refocus) {
      var back = document.querySelector('.slot-inner[data-pos="' + posId + '"]');
      if (back && back.focus) back.focus();
    }
  }

  /* ================= view: the reading ================= */

  function currentRecord() {
    if (state.openReadingId) return S.store.reading(state.openReadingId);
    return null;
  }

  function viewReading() {
    var rec = currentRecord();
    if (!rec) return '<div class="wrap view"><div class="empty"><h3>That reading could not be found.</h3></div></div>';

    /* A reading whose spread cannot be resolved used to throw here, and because
       the exception escaped before anything was painted the reader landed on the
       WELCOME screen — the one explaining what Sage is. To anyone with a journal
       that reads as the app having wiped itself. The record is intact; only the
       layout is missing, so show the record. */
    var sp = S.getSpread(rec.spreadId);
    if (!sp) return viewReadingOrphan(rec);

    var R = S.buildReading(rec.spreadId, rec.draws, rec.question, rec.id, null, rec.topic);
    var w = slotWidth(sp.cols);

    var h = '<div class="wrap view reading">';

    h += '<div class="reading-meta"><span>' + esc(fmtDate(rec.date)) + '</span>' +
      '<span>' + esc(sp.name) + '</span>' +
      '<span>' + rec.draws.length + ' cards</span>' +
      '<span>' + R.stats.majors + ' major · ' + R.stats.reversed + ' reversed</span>' +
      (R.topicLabel ? '<span class="topic-tag">' + esc(R.topicLabel) + '</span>' : '') +
      (rec.guest ? '<span class="topic-tag guest">' +
        (rec.guestName ? 'For ' + esc(rec.guestName) : 'Guest reading') + '</span>' : '') + '</div>';

    if (rec.guest) {
      h += '<div class="guest-bar"><span class="tag">Guest reading</span>' +
        '<label>For <input type="text" id="guestNameEdit" value="' + esc(rec.guestName || '') + '" placeholder="a name"></label>' +
        '<button class="btn quiet sm" data-action="save-guest-name">Save name</button>' +
        '<span class="msg">Counts towards none of your own statistics.</span></div>';
    }

    if (rec.question) h += '<blockquote class="q">' + esc(rec.question) + '</blockquote>';
    else h += '<h1 style="margin-bottom:22px">' + esc(sp.name) + '</h1>';

    /* the board, as drawn */
    h += '<div class="board-shell"><div class="board" style="grid-template-columns:' + boardCols(sp, w) + '">';
    sp.positions.forEach(function (pos, i) {
      var placed = null;
      rec.draws.forEach(function (d) { if (d.positionId === pos.id) placed = d; });
      if (placed) h += slotHTML(pos, i, placed, w, false);
    });
    h += '</div></div>';

    /* overview */
    h += '<p class="section-label">The Shape of It</p>' +
      '<div class="prose" data-quote-src="overview" data-quote-label="The Shape of It">';
    R.overview.forEach(function (p) { h += '<p>' + esc(p) + '</p>'; });
    h += '</div>';

    h += statBlock(R);

    h += '<div class="ornament">✦ ✦ ✦</div>';

    /* card by card */
    h += '<p class="section-label">Card by Card</p>';
    R.entries.forEach(function (e) {
      var card = S.cardById(e.cardId);
      h += '<div class="entry">' +
        '<div class="fig"><div class="shot ' + (e.reversed ? 'rev' : '') + '">' + S.cardImgHTML(card, 400) + '</div>' +
          '<div class="cname">' + esc(card.name) + '</div>' +
          '<div class="corient ' + (e.reversed ? 'rev' : '') + '">' + orientLabel(e.reversed) + ' · ' + esc(card.element) + '</div>' +
        '</div>' +
        '<div data-quote-src="card:' + card.id + ':' + (e.reversed ? 'rev' : 'up') + '"' +
          ' data-quote-label="' + esc(card.name + (e.reversed ? ', reversed' : '')) + '"' +
          ' data-quote-card="' + esc(card.id) + '"' +
          ' data-quote-rev="' + (e.reversed ? '1' : '0') + '">' +
          '<h3 class="pos-title">' + esc(e.positionName) + '</h3>' +
          '<p class="pos-q">' + esc(e.positionQ) + '</p>' +
          (e.short ? '<p class="in-short"><b>In short</b>' + esc(e.short) + '</p>' : '') +
          '<div class="prose">';
      e.paragraphs.forEach(function (p) { h += '<p>' + esc(p) + '</p>'; });
      h += '</div><div class="kw">';
      e.keywords.forEach(function (k) { h += '<span>' + esc(k) + '</span>'; });
      h += '</div>' +
        '<div class="look-closer"><b>' + esc(symLabel('Look closer', card)) + '</b>' +
          esc(symText(card)) + '</div>' +
        meaningBlock(card, e.reversed) +
        meaningEditor(card, e.reversed, true) +
        '<div style="margin-top:14px"><button class="btn quiet sm" data-action="open-card" data-id="' + card.id + '">Full card entry →</button></div>' +
        '</div></div>';
    });

    /* read against the question's topic */
    if (R.topical.length) {
      h += '<div class="ornament">✦ ✦ ✦</div><p class="section-label">Read Against Your Question</p>' +
        '<div class="prose"><p>Because you said this was about ' + esc(R.topicLabel.toLowerCase()) +
        ', here is what each group of cards is pointing at in that particular part of life.</p></div>';
      R.topical.forEach(function (t) {
        h += '<div class="note-card topical s-' + t.suit + '"' +
          ' data-quote-src="topical:' + esc(t.suit) + '" data-quote-label="' + esc(t.title) + '">' +
          '<h4>' + esc(t.title) + '</h4><p>' + esc(t.text) + '</p></div>';
      });
    }

    /* interactions */
    if (R.interactions.length) {
      h += '<div class="ornament">✦ ✦ ✦</div><p class="section-label">How the Cards Speak to Each Other</p>';
      R.interactions.forEach(function (i) {
        h += '<div class="note-card ' + i.kind + '"' +
          ' data-quote-src="interaction" data-quote-label="How the Cards Speak to Each Other">' +
          '<p>' + esc(i.text) + '</p></div>';
      });
    }

    /* one of your own cards turned up */
    var mine = personalHits(R, rec);
    if (mine.length) {
      h += '<p class="section-label" style="margin-top:34px">One of your cards is here</p>';
      mine.forEach(function (m) {
        h += '<div class="note-card personal"' +
          ' data-quote-src="personal" data-quote-label="' + esc(m.card.name + ', ' + m.why) + '">' +
          '<h4>' + esc(m.card.name) + ' — ' + esc(m.why) + '</h4>' +
          '<p>' + esc(m.card.name) + ' turned up at ' + esc(m.positionName.toLowerCase()) + '. ' +
          'This is a coincidence rather than a signal — but drawing a card already tied to you is the kind of thing ' +
          'worth noticing, and readers generally take it as a nudge to give that position more weight.</p></div>';
      });
    }

    /* patterns */
    if (R.patterns.length) {
      h += '<p class="section-label">Patterns Worth Noticing</p>';
      R.patterns.forEach(function (p) {
        h += '<div class="note-card" data-quote-src="pattern" data-quote-label="' + esc(p.title) + '">' +
          '<h4>' + esc(p.title) + '</h4><p>' + esc(p.text) + '</p></div>';
      });
    }

    /* synthesis */
    h += '<div class="ornament">✦ ✦ ✦</div><p class="section-label">What It Adds Up To</p>' +
      '<div class="prose" data-quote-src="synthesis" data-quote-label="What It Adds Up To">';
    R.synthesis.forEach(function (p) { h += '<p>' + esc(p) + '</p>'; });
    h += '</div>';

    /* advice */
    h += '<p class="section-label">If You Do One Thing</p><ul class="advice">';
    R.advice.forEach(function (a) {
      h += '<li data-quote-src="advice" data-quote-label="' + esc(a.from) + '">' +
        '<span class="src">' + esc(a.from) + '</span><span class="txt">' + esc(a.text) + '</span></li>';
    });
    h += '</ul>';

    /* AI deepening */
    h += '<div class="ornament">✦ ✦ ✦</div>' + aiSection(rec);

    /* how it landed — rating and notes, one section */
    var oc = rec.outcome || {};
    h += '<hr class="divider"><p class="section-label">How It Landed</p>' +
      '<div class="prose"><p>Come back to this once you know how things actually went. ' +
      'Rating your readings is the one part of Sage that measures anything real — with a few of them rated, ' +
      'it can tell you which cards you read well and which ones keep catching you out.</p></div>' +
      '<div class="rate-row">' +
        rateBtn('landed', oc.rating) +
        rateBtn('partly', oc.rating) +
        rateBtn('missed', oc.rating) +
        (oc.rating ? '<span class="rated-on">Rated ' + esc(fmtDate(oc.ratedAt || rec.date)) +
          ' · <a href="#" data-action="clear-outcome">clear</a></span>' : '') +
      '</div>' +
      markedLines(rec, false) +
      '<textarea id="noteBox" class="grow" rows="5" placeholder="What actually happened? What resonated, and what did you disagree with?">' +
      esc(rec.note || '') + '</textarea>' +
      '<div class="note-print" id="notePrint">' + esc(rec.note || '') + '</div>' +
      '<div class="actions" style="margin-top:14px">' +
      '<button class="btn" data-action="save-note">Save</button>' +
      '<button class="btn quiet" data-action="print">Print / save as PDF</button>' +
      '<button class="btn danger" data-action="delete-reading" data-id="' + rec.id + '">Delete this reading</button>' +
      '</div>';

    h += '</div>';
    return h;
  }

  /* ---- marked lines ----
     Lines the reader picked out of the reading, stored as their own records
     rather than pasted into the note. The words are a snapshot: engine.js
     regenerates every reading at render time, so anything anchored to the
     generated prose would drift the next time the copy changes.

     data-quote-skip keeps the selection handler out of this block. Quoting a
     quote is a loop, and the reader's own writing is not the app's to mark. */
  function markedLines(rec, readOnly) {
    var qs = S.store.quotesFor(rec.id);
    if (!qs.length) return '';
    var h = '<p class="section-label">Marked lines</p><div class="marked" data-quote-skip>';
    qs.forEach(function (q) {
      h += '<div class="note-card marked-line">' +
        '<p class="marked-text">' + esc(q.text) + '</p>' +
        '<div class="marked-foot"><span class="marked-src">' + esc(q.srcLabel || '') + '</span>' +
        (readOnly ? '' :
          '<button class="btn quiet sm marked-del" data-action="delete-quote" data-id="' +
          esc(q.id) + '">Remove</button>') +
        '</div></div>';
    });
    return h + '</div>';
  }

  /* Cards in this spread that are already tied to the reader's birthday. */
  function personalHits(R, rec) {
    if (rec && rec.guest) return [];      // not your reading, not your cards
    var bd = S.store.settings().birthDate;
    if (!bd) return [];
    var labels = S.yourCardLabels(bd);
    var out = [];
    R.entries.forEach(function (e) {
      if (labels[e.cardId]) {
        out.push({ card: S.cardById(e.cardId), why: labels[e.cardId], positionName: e.positionName });
      }
    });
    return out;
  }

  /* Stored ratings stay 'landed' / 'partly' / 'missed' — only the wording changes. */
  /* The symbolism notes were written about the Rider–Waite artwork. When
     another deck is selected they are still worth reading — that vocabulary is
     the common language of tarot — but the heading has to say so, or it reads
     as a description of a picture that is not on screen. */
  function symLabel(base, card) {
    return S.symbolismMatchesDeck(card) ? base : base + ' — in the Rider–Waite deck';
  }
  function symText(card) {
    return S.symbolismFor(card).text;
  }

  var RATE_LABEL = { landed: 'Solid Reading', partly: 'Some Matches', missed: 'Missed the Mark' };
  var RATE_SHORT = { landed: 'Solid', partly: 'Partial', missed: 'Missed' };

  function rateBtn(id, current) {
    return '<button class="rate ' + id + (current === id ? ' on' : '') + '" data-action="rate" data-id="' + id + '">' +
      esc(RATE_LABEL[id]) + '</button>';
  }

  function statBlock(R) {
    var s = R.stats, total = s.n;
    var seg = function (cls, n) {
      return n ? '<i class="' + cls + '" style="width:' + (n / total * 100) + '%"></i>' : '';
    };
    return '<div class="panel" style="margin-top:26px">' +
      '<div class="stat-row">' +
        '<div class="stat"><div class="v">' + s.n + '</div><div class="l">Cards</div></div>' +
        '<div class="stat"><div class="v">' + s.majors + '</div><div class="l">Major</div></div>' +
        '<div class="stat"><div class="v">' + s.reversed + '</div><div class="l">Reversed</div></div>' +
        '<div class="stat"><div class="v">' + (s.dominantSuit ? SUIT_LABEL[s.dominantSuit] : '—') + '</div><div class="l">Leaning</div></div>' +
      '</div>' +
      '<div class="bar">' + seg('major', s.majors) + seg('wands', s.suits.wands) +
        seg('cups', s.suits.cups) + seg('swords', s.suits.swords) + seg('pentacles', s.suits.pentacles) + '</div>' +
      '<div class="legend">' +
        '<span><b style="background:var(--gold)"></b>Major</span>' +
        '<span><b style="background:#c9683f"></b>Wands</span>' +
        '<span><b style="background:#4f83b8"></b>Cups</span>' +
        '<span><b style="background:#9aa4bd"></b>Swords</span>' +
        '<span><b style="background:#7e9a5e"></b>Pentacles</span>' +
      '</div></div>';
  }

  /* ================= AI section of a reading ================= */

  function paras(text) {
    return String(text || '').split(/\n{2,}/).map(function (p) {
      return '<p>' + esc(p.trim()) + '</p>';
    }).join('');
  }

  function aiSection(rec) {
    var runs = rec.aiRuns || [];
    var configured = S.configuredProviders();
    var primary = S.primaryProvider();

    if (!runs.length) {
      if (!configured.length) {
        return '<div class="panel"><h3 style="margin-bottom:8px">Want a second voice on this?</h3>' +
          '<p style="color:var(--cream-dim);margin-bottom:16px">Sage can send this spread to Claude, GPT or Gemini for an ' +
          'original, freshly-written interpretation alongside the one above. Add a key in Settings — it is stored ' +
          'only in this browser and sent only to the provider it belongs to.</p>' +
          '<button class="btn ghost" data-action="goto-settings">Add a key</button></div>';
      }
      return '<div class="panel"><h3 style="margin-bottom:8px">Want a second voice on this?</h3>' +
        '<p style="color:var(--cream-dim);margin-bottom:16px">' +
        (configured.length > 1
          ? 'Deepening asks ' + esc(primary.name) + ', your primary. Convening the council asks all ' + configured.length +
            ' of your providers the same question independently, then compares where they agreed and where they did not.'
          : 'This sends the spread to ' + esc(primary.name) + ' for an original interpretation.') +
        '</p><div class="actions">' +
        '<button class="btn ghost" data-action="ai-deepen"' + (netDown() ? ' disabled' : '') + '>' +
          (state.aiBusy ? 'Writing…' : 'Deepen with ' + esc(primary.name)) + '</button>' +
        (configured.length > 1
          ? '<button class="btn quiet" data-action="ai-council"' + (netDown() ? ' disabled' : '') + '>' +
            (state.aiBusy ? 'Working…' : 'Convene the council (' + configured.length + ')') + '</button>'
          : '') +
        '</div>' +
        (netDown()
          ? '<p class="hint">You are offline. This is the one part of Sage that needs a connection; ' +
            'everything else on this page still works.</p>'
          : '') +
        '</div>';
    }

    var ok = runs.filter(function (r) { return r.text; });
    var bad = runs.filter(function (r) { return r.error; });
    var h = '<p class="section-label">' + (ok.length > 1 ? 'The Council' : 'A Second Voice') + '</p>';

    if (rec.aiSummary) {
      h += '<div class="council-summary"' +
        ' data-quote-src="ai:council" data-quote-label="Where they agreed, and where they did not">' +
        '<b>Where they agreed, and where they did not</b>' +
        '<div class="prose">' + paras(rec.aiSummary) + '</div></div>';
    }

    if (ok.length > 1) {
      var tab = Math.min(state.aiTab, ok.length - 1);
      h += '<div class="ai-tabs">';
      ok.forEach(function (r, i) {
        var p = S.getProvider(r.provider);
        h += '<button class="ai-tab' + (i === tab ? ' on' : '') + '" data-action="ai-tab" data-i="' + i + '">' +
          esc(p ? p.flavour : r.provider) + '</button>';
      });
      h += '</div>';

      /* Every reading is in the page; the tabs only decide which one is visible.
         That way printing gets all of them rather than whichever was on screen. */
      h += ok.map(function (r, i) {
        var p = S.getProvider(r.provider) || {};
        var who = esc(p.name || r.provider) + (r.model ? ' · ' + esc(r.model) : '');
        return '<div class="ai-run' + (i === tab ? ' on' : '') + '"' +
          ' data-quote-src="ai:' + esc(r.provider) + '" data-quote-label="' + who + '">' +
          '<p class="ai-run-head">' + who + '</p>' +
          '<div class="prose">' + paras(r.text) + '</div>' +
          '<p class="ai-meta">' + who + '</p>' +
        '</div>';
      }).join('');
    } else if (ok.length === 1) {
      h += '<div class="prose" data-quote-src="ai:' + esc(ok[0].provider) + '"' +
        ' data-quote-label="' + esc((S.getProvider(ok[0].provider) || {}).name || ok[0].provider) + '">' +
        paras(ok[0].text) + '</div>' +
        '<p class="ai-meta">' + esc((S.getProvider(ok[0].provider) || {}).name || ok[0].provider) +
        (ok[0].model ? ' · ' + esc(ok[0].model) : '') + '</p>';
    }

    bad.forEach(function (r) {
      h += '<div class="note-card" style="border-left-color:var(--rose)"><h4>' +
        esc((S.getProvider(r.provider) || {}).name || r.provider) + ' could not be reached</h4>' +
        '<p>' + esc(r.error) + '</p></div>';
    });

    /* A saved AI pass outlives the key that made it: export on the laptop,
       import on the phone, or simply remove a key, and there is a run to show
       with no provider behind it. Reading primary.name here took the whole
       reading view down with it. */
    h += '<div class="actions">' +
      (primary
        ? '<button class="btn quiet sm" data-action="ai-deepen"' + (netDown() ? ' disabled' : '') + '>' +
            (state.aiBusy ? 'Working…' : 'Ask ' + esc(primary.name) + ' again') + '</button>'
        : '<button class="btn quiet sm" data-action="goto-settings">Add a key to ask again</button>') +
      (configured.length > 1 ? '<button class="btn quiet sm" data-action="ai-council"' +
        (netDown() ? ' disabled' : '') + '>' +
        (state.aiBusy ? 'Working…' : 'Convene the council') + '</button>' : '') +
      '<button class="btn quiet sm" data-action="ai-clear">Remove</button></div>' +
      (netDown()
        ? '<p class="hint">You are offline, so a new pass will have to wait. ' +
          'What is already written stays available.</p>'
        : '');

    return h;
  }

  /* Everything the record still holds when its spread definition is gone: the
     cards, how they fell, what was asked, what was written afterwards. The
     positions cannot be named, because their names lived on the spread, so the
     page does not pretend to. Read-only on purpose: this is a degraded state,
     and editing paths that assume a layout are exactly what broke. */
  function viewReadingOrphan(rec) {
    /* If this ever fires in the wild it answers a real question: whether the
       import path actually produces orphans, which nothing else can tell us. */
    track('spread_missing');
    var h = '<div class="wrap view reading">';

    h += '<div class="notice notice--warn notice--card" role="status">' +
      '<span class="notice-msg"><span class="notice-kind">Spread not found</span>' +
      'This reading was drawn with a spread that is no longer on this device, so it ' +
      'cannot be laid out. Nothing has been lost: the cards, your question and your ' +
      'notes are all below, and they are included in an export.</span></div>';

    h += '<div class="reading-meta"><span>' + esc(fmtDate(rec.date)) + '</span>' +
      '<span>' + rec.draws.length + ' cards</span>' +
      (rec.guest ? '<span class="topic-tag guest">' +
        (rec.guestName ? 'For ' + esc(rec.guestName) : 'Guest reading') + '</span>' : '') + '</div>';

    if (rec.question) h += '<blockquote class="q">' + esc(rec.question) + '</blockquote>';
    else h += '<h1 style="margin-bottom:22px">A saved reading</h1>';

    h += '<p class="section-label">The cards, as they fell</p><div class="journal-list">';
    rec.draws.forEach(function (d) {
      var c = S.cardById(d.cardId);
      if (!c) return;
      /* Same shape as a journal row: .rname and .rsub are what carry the
         two-line layout. An invented class left the name and the orientation
         running together as "The TowerUpright". */
      h += '<button class="row entry compact" data-action="open-card" data-id="' + esc(c.id) + '">' +
        '<span class="thumbs"><span class="th">' + S.cardImgHTML(c, 100) + '</span></span>' +
        '<span><span class="rname">' + esc(c.name) + '</span>' +
        '<span class="rsub">' + esc(orientLabel(d.reversed)) +
        (d.positionId ? ' · position no longer named' : '') + '</span></span></button>';
    });
    h += '</div>';

    /* Read-only here. There is no note box on this page to answer a quote in,
       and every editing path on a reading whose spread is missing is exactly
       what broke. Marked lines still show: losing the spread must not look
       like losing them too. */
    var orphanMarks = markedLines(rec, true);
    if (orphanMarks) h += '<hr class="divider">' + orphanMarks;

    if (rec.note) {
      h += '<hr class="divider"><p class="section-label">Your note</p>' +
        '<div class="prose"><p>' + esc(rec.note).replace(/\n/g, '<br>') + '</p></div>';
    }

    (rec.aiRuns || []).forEach(function (run) {
      if (!run.text) return;
      var pr = S.getProvider(run.provider);
      h += '<hr class="divider"><p class="section-label">' +
        esc((pr ? pr.name : run.provider) + ' reading') + '</p>' +
        '<div class="prose"><p>' + esc(run.text).replace(/\n\n/g, '</p><p>') + '</p></div>';
    });

    h += '<div style="margin-top:26px">' +
      '<button class="btn quiet sm" data-action="goto-journal">← Journal</button></div>';

    return h + '</div>';
  }

  /* ================= view: journal ================= */

  function journalItem(r, compact) {
    var d = new Date(r.date);
    var sp = S.getSpread(r.spreadId);
    var max = compact ? 3 : 5;
    var thumbs = '';
    r.draws.slice(0, max).forEach(function (dr) {
      var c = S.cardById(dr.cardId);
      if (c) thumbs += '<span class="th">' + S.cardImgHTML(c, 100) + '</span>';
    });
    if (r.draws.length > max) thumbs += '<span class="more">+' + (r.draws.length - max) + '</span>';

    var title = esc(r.question || (sp ? sp.name : 'Untitled reading'));
    var sub = esc(sp ? sp.name : '') + ' · ' + r.draws.length + ' cards' +
      (r.topic && r.topic !== 'none' && S.getTopic(r.topic) ? ' · ' + esc(S.getTopic(r.topic).chip.toLowerCase()) : '') +
      (r.guest ? ' · <b class="guest-flag">guest' + (r.guestName ? ': ' + esc(r.guestName) : '') + '</b>' : '') +
      (r.note ? ' · noted' : '') +
      (r.outcome && r.outcome.rating
        ? ' · <b class="rate-dot ' + r.outcome.rating + '"></b>' + esc(RATE_LABEL[r.outcome.rating].toLowerCase())
        : '');

    if (compact) {
      return '<button class="row entry compact" data-action="open-reading" data-id="' + r.id + '">' +
        '<span class="thumbs">' + thumbs + '</span>' +
        '<span><span class="rname">' + title + '</span><span class="rsub">' + sub + '</span></span>' +
        '</button>';
    }

    return '<button class="row entry" data-action="open-reading" data-id="' + r.id + '">' +
      '<span class="rdate"><b>' + d.getDate() + '</b>' +
        '<i>' + esc(d.toLocaleDateString(undefined, { month: 'short' })) + ' ' + d.getFullYear() + '</i></span>' +
      '<span><span class="rname">' + title + '</span><span class="rsub">' + sub + '</span></span>' +
      '<span class="thumbs">' + thumbs + '</span></button>';
  }

  function viewJournal() {
    var all = S.store.readings();
    var h = '<div class="wrap view"><div class="page-head">' +
      '<div class="eyebrow">Journal</div><h1>' +
      (all.length ? all.length + (all.length === 1 ? ' reading' : ' readings') : 'Your readings') + '</h1>' +
      '<p class="lede">Every reading you have saved, newest first. Open one to reread it, add a note, or record what actually happened.</p>' +
      '</div>' + journalTabs();

    var guests = S.store.guestReadings();
    h += '<div class="split' + (guests.length ? '' : ' solo') + '"><div class="split-main">';

    if (!all.length) {
      h += '<div class="empty"><div class="glyph">✦</div><h3>Nothing here yet</h3>' +
        '<p>Your saved readings will collect here.</p>' +
        '<button class="btn ghost" style="margin-top:16px" data-action="goto-draw">Draw your first spread</button></div>';
    } else {
      h += '<div class="rows">';
      all.forEach(function (r) { h += journalItem(r); });
      h += '</div>';
    }
    h += '</div>';

    if (guests.length) {
      h += '<div class="split-rail"><div class="eyebrow">Guest readings</div>' +
        '<p class="rail-sub">Drawn for other people, and counted towards none of your own statistics.</p>' +
        '<div class="rows">';
      guests.slice(0, 6).forEach(function (r) { h += journalItem(r, true); });
      h += '</div><div class="actions" style="margin-top:16px">' +
        (guests.length > 6
          ? '<button class="btn quiet sm" data-action="goto-guests">All ' + guests.length + ' →</button>' : '') +
        '<button class="btn quiet sm" data-action="clear-guests">Delete all</button></div></div>';
    }

    return h + '</div></div>';
  }

  /* ================= view: guest readings ================= */

  function viewGuests() {
    var all = S.store.guestReadings();
    var h = '<div class="wrap view"><div class="page-head">' +
      '<div class="eyebrow">Guest Readings</div><h1>Readings for other people</h1>' +
      '<p class="lede">Kept completely separate from your own. None of these count towards your themes, ' +
      'your streak, your draw tallies or your card accuracy, and your birth cards are never looked for in them.</p></div>';

    if (!all.length) {
      h += '<div class="empty"><div class="glyph">✦</div><h3>No guest readings</h3>' +
        '<p>Turn on “Reading for someone else” before drawing, and it will be filed here.</p>' +
        '<button class="btn ghost" style="margin-top:16px" data-action="goto-draw">Draw one</button></div></div>';
      return h;
    }

    /* Group by whoever it was for. */
    var groups = {}, order = [];
    all.forEach(function (r) {
      var k = (r.guestName || '').trim() || '—';
      if (!groups[k]) { groups[k] = []; order.push(k); }
      groups[k].push(r);
    });

    order.forEach(function (name) {
      h += '<p class="section-label">' + esc(name === '—' ? 'No name given' : name) +
        ' <span style="float:right;letter-spacing:normal;text-transform:none;color:var(--muted)">' +
        groups[name].length + '</span></p><div class="journal-list" style="margin-bottom:26px">';
      groups[name].forEach(function (r) { h += journalItem(r); });
      h += '</div>';
    });

    h += '<hr class="divider"><div class="actions">' +
      '<button class="btn danger" data-action="clear-guests">Delete all ' + all.length + ' guest readings</button>' +
      '</div></div>';
    return h;
  }

  /* ================= view: themes ================= */

  function viewThemes() {
    var all = S.store.readings();
    var h = '<div class="wrap view"><div class="page-head">' +
      '<div class="eyebrow">Journal</div><h1>What keeps coming up</h1>' +
      '<p class="lede">Patterns across your readings rather than inside any one of them. Cards that keep returning, ' +
      'the element your life is currently being decided in, and the stages you keep meeting.</p></div>' + journalTabs();

    if (all.length < 2) {
      h += '<div class="empty"><div class="glyph">✦</div><h3>Not enough readings yet</h3>' +
        '<p>Themes need at least two saved readings to compare. You have ' + all.length + '.</p></div></div>';
      return h;
    }

    var T = S.findThemes(all);

    h += '<div class="panel" style="margin-bottom:26px"><div class="stat-row">' +
      '<div class="stat"><div class="v">' + T.readingCount + '</div><div class="l">Readings</div></div>' +
      '<div class="stat"><div class="v">' + T.cardTotal + '</div><div class="l">Cards drawn</div></div>' +
      '<div class="stat"><div class="v">' + T.recurring.length + '</div><div class="l">Repeat cards</div></div>' +
      '</div></div>';

    if (!T.notes.length) {
      h += '<div class="empty"><p>No strong patterns yet — keep drawing. Themes sharpen after five or six readings.</p></div>';
    }
    T.notes.forEach(function (n) {
      h += '<div class="note-card"><h4>' + esc(n.title) + '</h4><p>' + esc(n.text) + '</p></div>';
    });

    /* how your readings have actually turned out */
    var rated = S.store.ratedReadings();
    if (rated.length) {
      var tally = { landed:0, partly:0, missed:0 };
      rated.forEach(function (r) { tally[r.outcome.rating]++; });
      var pct = Math.round((tally.landed + tally.partly * 0.5) / rated.length * 100);

      h += '<hr class="divider"><p class="section-label">How your readings have turned out</p>';
      h += '<div class="panel" style="margin-bottom:18px"><div class="stat-row">' +
        '<div class="stat"><div class="v">' + rated.length + '</div><div class="l">Rated</div></div>' +
        '<div class="stat"><div class="v" style="color:#7fa87f">' + tally.landed + '</div><div class="l">' + RATE_SHORT.landed + '</div></div>' +
        '<div class="stat"><div class="v">' + tally.partly + '</div><div class="l">' + RATE_SHORT.partly + '</div></div>' +
        '<div class="stat"><div class="v" style="color:var(--rose)">' + tally.missed + '</div><div class="l">' + RATE_SHORT.missed + '</div></div>' +
        '<div class="stat"><div class="v">' + pct + '%</div><div class="l">Hit rate</div></div>' +
        '</div></div>';

      if (rated.length >= 4) {
        var acc = S.store.cardAccuracy();
        var ranked = Object.keys(acc).map(function (id) {
          var a2 = acc[id], n = a2.landed + a2.missed;
          return { card: S.cardById(id), n: n, rate: a2.landed / n, landed: a2.landed, missed: a2.missed };
        }).filter(function (x) { return x.card && x.n >= 2; });

        var strong = ranked.filter(function (x) { return x.rate >= 0.7; }).sort(function (a2, b) { return b.n - a2.n; }).slice(0, 6);
        var weak = ranked.filter(function (x) { return x.rate <= 0.34; }).sort(function (a2, b) { return b.n - a2.n; }).slice(0, 6);

        if (strong.length) h += '<div class="note-card"><h4>Cards you read well</h4><p>' +
          esc(strong.map(function (x) { return x.card.name; }).join(', ')) +
          '. These turn up mostly in readings you rated a solid reading. Whatever you are doing with them, keep doing it.</p></div>';
        if (weak.length) h += '<div class="note-card"><h4>Cards that catch you out</h4><p>' +
          esc(weak.map(function (x) { return x.card.name; }).join(', ')) +
          '. These show up mostly in readings you rated as missing the mark. That usually means you are reading them too literally, ' +
          'or you have fixed on one of their meanings and stopped seeing the others.</p></div>';
        if (!strong.length && !weak.length) h += '<div class="note-card"><p>No card stands out yet as one you read particularly ' +
          'well or badly. Rate a few more readings and this will sharpen up.</p></div>';
      } else {
        h += '<div class="note-card"><p>Rate ' + (4 - rated.length) + ' more reading' + (4 - rated.length === 1 ? '' : 's') +
          ' and Sage will start showing you which individual cards you read well and which ones keep catching you out.</p></div>';
      }
    } else if (all.length >= 2) {
      h += '<hr class="divider"><div class="note-card"><h4>Nothing rated yet</h4><p>Open an old reading and mark whether it landed. ' +
        'Once a few are rated, this page can show you which cards you read well and which ones you keep misjudging — ' +
        'which is the fastest way to actually get better at this.</p></div>';
    }

    if (T.recurring.length) {
      h += '<hr class="divider"><p class="section-label">Cards that have returned</p><div class="lib-grid">';
      T.recurring.slice(0, 18).forEach(function (f) {
        h += '<button class="lib-card" data-action="open-card" data-id="' + f.card.id + '">' +
          '<span class="thumb">' + S.cardImgHTML(f.card, 200) + '</span>' +
          '<span class="nm">' + esc(f.card.name) + '<br><span style="color:var(--gold-dim);font-size:.7rem">×' +
          f.readings.length + '</span></span></button>';
      });
      h += '</div>';
    }

    return h + '</div>';
  }

  /* ================= view: library ================= */

  function mastery(id) {
    var st = S.store.cardStat(id);
    var tries = st.correct + st.wrong;
    if (!tries && !st.seen) return 0;
    if (!tries) return 1;
    var r = st.correct / tries;
    if (tries >= 3 && r >= 0.8) return 3;
    if (r >= 0.5) return 2;
    return 1;
  }

  function libGrid() {
    var f = state.libFilter;
    var q = f.q.toLowerCase();
    var cards = S.CARDS.filter(function (c) {
      if (f.suit === 'major' && c.arcana !== 'major') return false;
      if (f.suit === 'minor' && c.arcana === 'major') return false;
      if (f.suit !== 'all' && f.suit !== 'major' && f.suit !== 'minor' && c.suit !== f.suit) return false;
      if (!q) return true;
      return (c.name + ' ' + c.kwU.join(' ') + ' ' + c.kwR.join(' ') + ' ' + c.element).toLowerCase().indexOf(q) >= 0;
    });
    if (!cards.length) return '<p style="grid-column:1/-1;color:var(--muted)">Nothing matches that search.</p>';
    var drawn = S.store.drawCounts();
    /* Search crawlers need real hrefs after the interactive library renders.
       The same pages already exist in /cards/ with their own canonical URLs.
       On file:// (used by the UI suite), resolve relative to whichever HTML
       file is open; on the published site, point directly at canonical paths. */
    var cardBase = location.protocol === 'file:'
      ? (/\/cards\//.test(location.pathname) ? '' : 'cards/')
      : '/cards/';
    return cards.map(function (c) {
      return '<a class="lib-card" href="' + cardBase + cardSlug(c) + '.html"' +
        ' data-action="open-card" data-id="' + c.id + '">' +
        (drawn[c.id] ? '<span class="drawn-dot" title="You have drawn this ' + drawn[c.id] + '×"></span>' : '') +
        '<span class="thumb">' + S.cardImgHTML(c, 200) + '</span>' +
        '<span class="nm">' + esc(c.name) + '</span></a>';
    }).join('');
  }

  function viewLibrary() {
    var f = state.libFilter;
    var st = S.store.study();
    var known = 0;
    S.CARDS.forEach(function (c) { if (mastery(c.id) >= 2) known++; });

    var h = '<div class="wrap view"><div class="page-head">' +
      '<div class="eyebrow">Deck</div><h1>Seventy-eight cards</h1>' +
      '<p class="lede">The full deck with upright and reversed meanings, symbolism, element and attribution. ' +
      'A dot in the corner marks the cards you have drawn at least once.</p></div>' +
      deckTabs();

    h += '<div class="panel" style="margin-bottom:24px"><div class="stat-row">' +
      '<div class="stat"><div class="v">' + known + '<span style="font-size:1rem;color:var(--muted)">/78</span></div><div class="l">Cards you know</div></div>' +
      '<div class="stat"><div class="v">' + (st.quizzes || 0) + '</div><div class="l">Quiz answers</div></div>' +
      '<div class="stat"><div class="v">' + Object.keys(S.store.drawCounts()).length +
        '</div><div class="l">Cards drawn</div></div>' +
      '</div></div>';

    h += '<div class="picker-controls" style="margin-bottom:22px">' +
      '<input type="text" id="libSearch" placeholder="Search names, keywords, elements…" value="' + esc(f.q) + '">' +
      '<div class="chip-row">' +
        libChip('all', 'All 78') + libChip('major', 'Major 22') + libChip('minor', 'Minor 56') +
        libChip('wands', 'Wands') + libChip('cups', 'Cups') +
        libChip('swords', 'Swords') + libChip('pentacles', 'Pentacles') +
      '</div></div>';

    h += '<div class="lib-grid">' + libGrid() + '</div></div>';
    return h;
  }

  /* The cards you have actually pulled, most-drawn first. */
  function viewMine() {
    var counts = S.store.drawCounts();
    var ids = Object.keys(counts);
    var acc = S.store.cardAccuracy();

    var h = '<div class="wrap view"><div class="page-head">' +
      '<div class="eyebrow">Deck</div><h1>Cards you have drawn</h1>' +
      '<p class="lede">The ' + ids.length + ' card' + (ids.length === 1 ? '' : 's') +
      ' that have actually come out of your deck, most frequent first. These are the ones worth knowing best — ' +
      'they are the vocabulary your readings are actually written in.</p></div>' + deckTabs();

    if (!ids.length) {
      h += '<div class="empty"><div class="glyph">✦</div><h3>Nothing drawn yet</h3>' +
        '<p>Cards appear here once you have recorded them in a reading.</p>' +
        '<button class="btn ghost" style="margin-top:16px" data-action="goto-draw">Draw a reading</button></div></div>';
      return h;
    }

    var cards = ids.map(function (id) { return { card: S.cardById(id), n: counts[id] }; })
      .filter(function (x) { return x.card; })
      .sort(function (a, b) { return b.n - a.n || a.card.name.localeCompare(b.card.name); });

    h += '<div class="panel" style="margin-bottom:24px"><div class="stat-row">' +
      '<div class="stat"><div class="v">' + ids.length + '<span style="font-size:1rem;color:var(--muted)">/78</span></div>' +
        '<div class="l">Seen</div></div>' +
      '<div class="stat"><div class="v">' + cards[0].n + '</div><div class="l">Most drawn</div></div>' +
      '<div class="stat"><div class="v">' + esc(cards[0].card.name) + '</div><div class="l">Which was</div></div>' +
      '</div></div>';

    h += '<div class="lib-grid">';
    cards.forEach(function (x) {
      var a = acc[x.card.id];
      var tone = '';
      if (a && a.landed + a.missed >= 2) {
        tone = a.landed / (a.landed + a.missed) >= 0.7 ? ' good' : (a.landed / (a.landed + a.missed) <= 0.34 ? ' poor' : '');
      }
      h += '<button class="lib-card" data-action="open-card" data-id="' + x.card.id + '">' +
        '<span class="thumb">' + S.cardImgHTML(x.card, 200) + '</span>' +
        '<span class="nm">' + esc(x.card.name) +
        '<span class="times' + tone + '">drawn ' + x.n + '×</span></span></button>';
    });
    h += '</div></div>';
    return h;
  }

  function libChip(id, label) {
    return '<button class="chip ' + (state.libFilter.suit === id ? 'on' : '') + '" data-action="lib-suit" data-suit="' + id + '">' +
      esc(label) + '</button>';
  }

  /* ================= your own card meanings =================

     One component, three call sites: the card entry page, the Card by Card
     block in a reading, and eventually a bulk editor in Settings. It knows
     nothing about which view it is in, which is what keeps the third one a
     call site rather than a rewrite.

     Additive only. The shipped meaning above it never changes, the keyword
     chips never change, and engine.js never learns this exists. */

  /* Which editors are open, by card id. The editor is closed everywhere until
     the reader asks for it: a box already full of text, sitting open on every
     card, reads as unsaved work and buries the note it is showing. */
  function meaningOpen(cardId, set_) {
    state.meaningOpen = state.meaningOpen || {};
    if (set_ === undefined) return !!state.meaningOpen[cardId];
    if (set_) state.meaningOpen[cardId] = true; else delete state.meaningOpen[cardId];
    return set_;
  }

  /* Leaving a view abandons whatever was open. Without this an editor opened on
     one screen is still open when the same card is reached from another. */
  function meaningCloseAll() { state.meaningOpen = {}; }

  /* The read-only block, shown wherever a meaning exists. */
  function meaningBlock(card, reversed, showAll) {
    function one(m) {
      if (!m) return '';
      var scope = m.orientation === 'any' ? '' :
        ' <span class="mine-scope">when reversed</span>';
      return '<div class="note-card mine"><h4>Your meaning' + scope + '</h4>' +
        '<p>' + esc(m.text) + '</p></div>';
    }
    if (!showAll) return one(S.store.meaningFor(card.id, reversed));

    /* The card entry page has no orientation context, so it shows whatever has
       been written: the general note, and the reversed one if there is one. */
    var any = null, rev = null;
    S.store.meaningsForCard(card.id).forEach(function (m) {
      if (m.orientation === 'any') any = m;
      else if (m.orientation === 'reversed') rev = m;
    });
    return one(any) + one(rev);
  }

  /* The editor. Closed by default in both places, opened by an explicit
     button, so the page shows what you wrote rather than a form.

     BOTH textareas are always rendered, and the reversed one is hidden with the
     hidden attribute rather than left out of the markup. That is not a style
     choice. The reveal used to re-render the whole view, which rebuilt the
     editor from the store — where nothing was saved yet — and silently threw
     away whatever had been typed into the first box. Toggling visibility on
     markup that already exists cannot lose anything. */
  function meaningEditor(card, reversed, compact, extra) {
    var id = card.id;
    var any = null, rev = null;
    S.store.meaningsForCard(id).forEach(function (m) {
      if (m.orientation === 'any') any = m;
      else if (m.orientation === 'reversed') rev = m;
    });

    if (!meaningOpen(id)) {
      return '<div class="mine-inline">' +
        '<button class="btn quiet sm mine-add" data-action="meaning-open" data-id="' + esc(id) + '">' +
        ((any || rev) ? 'Edit your meaning' : '+ Add your meaning') + '</button>' +
        (extra || '') + '</div>';
    }

    var rows = compact ? 3 : 4;
    var h = '<div class="mine-edit" data-card="' + esc(id) + '">' +
      '<label class="mine-label" for="mine-' + esc(id) + '">Your meaning' +
      '<span class="mine-hint">Only you see this. It never replaces the meaning above.</span></label>' +
      '<textarea id="mine-' + esc(id) + '" class="mine-box" rows="' + rows + '" ' +
      'maxlength="' + S.store.MEANING_MAX + '" data-role="mine-any" ' +
      'placeholder="What this card means when it turns up for you.">' +
      esc(any ? any.text : '') + '</textarea>';

    h += '<div class="mine-oriented"' + (rev ? '' : ' hidden') + '>' +
      '<label class="mine-label" for="mine-o-' + esc(id) + '">When reversed' +
      '<span class="mine-hint">Used instead of the note above when the card comes up reversed.</span></label>' +
      '<textarea id="mine-o-' + esc(id) + '" class="mine-box" rows="3" ' +
      'maxlength="' + S.store.MEANING_MAX + '" data-role="mine-oriented" data-orientation="reversed" ' +
      'placeholder="What it means for you specifically when it is reversed.">' +
      esc(rev ? rev.text : '') + '</textarea></div>';

    if (!rev) {
      h += '<div class="mine-orient-ask">' +
        '<button class="btn quiet sm" data-action="meaning-orient" data-id="' + esc(id) + '">' +
        'Reads differently reversed?</button></div>';
    }

    h += '<div class="mine-act">' +
      '<button class="btn sm" data-action="meaning-save" data-id="' + esc(id) + '">Save</button>' +
      '<button class="btn quiet sm" data-action="meaning-cancel" data-id="' + esc(id) + '">Cancel</button>' +
      ((any || rev)
        ? '<button class="btn quiet sm mine-del" data-action="meaning-clear" data-id="' + esc(id) + '">Delete</button>'
        : '') +
      '</div></div>';
    return h;
  }

  /* Reads whatever is on screen for this card and writes it. Both boxes are
     saved together, so one Save does what the reader expects. */
  function meaningSave(cardId) {
    var root = document.querySelector('.mine-edit[data-card="' + cardId + '"]');
    if (!root) return;
    var hadBefore = S.store.meaningsForCard(cardId).length > 0;
    var any = root.querySelector('[data-role="mine-any"]');
    var ori = root.querySelector('[data-role="mine-oriented"]');
    S.store.saveMeaning(cardId, 'any', any ? any.value : '');
    /* Saved even when hidden: an empty hidden box clears a reversed note that
       is no longer wanted, and a visible one saves what was typed. */
    if (ori) S.store.saveMeaning(cardId, 'reversed', ori.value);
    meaningOpen(cardId, false);
    var nowHas = S.store.meaningsForCard(cardId);
    var hasRev = nowHas.some(function (m) { return m.orientation === 'reversed'; });
    var hasAny = nowHas.some(function (m) { return m.orientation === 'any'; });
    /* is_edit separates writing one from maintaining them, which is the
       difference between a feature that was tried and one that is used. */
    track('meaning_saved', {
      is_edit: hadBefore,
      orientation: hasAny && hasRev ? 'both' : (hasRev ? 'reversed' : 'any'),
      /* Not `total`: quiz_completed already uses that for its question count,
         and a GA4 dimension binds to the parameter name, so the two would land
         in one column and average into nonsense. */
      meanings_total: S.store.meaningCount()
    });
    toast('Saved.');
    render();
  }

  function viewCard() {
    var c = S.cardById(state.openCardId);
    if (!c) return '<div class="wrap view"><div class="empty"><h3>Card not found.</h3></div></div>';

    var st = S.store.cardStat(c.id);
    var appearances = [];
    S.store.readings().forEach(function (r) {
      r.draws.forEach(function (d) {
        if (d.cardId === c.id) appearances.push({ r: r, d: d });
      });
    });

    var rank = c.arcana === 'major' ? ROMAN[c.num] : (RANK[c.num] || c.num);
    var suitTxt = c.arcana === 'major' ? 'Major Arcana' : (RANK[c.num] ? RANK[c.num] : c.num) + ' of ' + SUIT_LABEL[c.suit];

    var h = '<div class="wrap view">' +
      '<button class="btn quiet sm" style="margin-bottom:20px" data-action="goto-library">← Library</button>' +
      '<div class="detail">' +
      '<div><div class="art">' + S.cardImgHTML(c, 700) + '</div>' +
        '<table class="meta-table">' +
          row('Arcana', c.arcana === 'major' ? 'Major · ' + rank : 'Minor') +
          row('Suit', c.arcana === 'major' ? '—' : SUIT_LABEL[c.suit]) +
          row('Element', c.element) +
          row('Attribution', c.astro) +
          row('Times drawn', String(st.seen || 0)) +
          row('Quiz record', (st.correct || 0) + ' right · ' + (st.wrong || 0) + ' wrong') +
          (function () {
            var acc = S.store.cardAccuracy()[c.id];
            if (!acc || !(acc.landed + acc.missed)) return '';
            return row('In rated readings', acc.landed + ' solid · ' + acc.missed + ' missed');
          })() +
        '</table>' +
        (function () {
          var acc = S.store.cardAccuracy()[c.id];
          if (!acc || acc.landed + acc.missed < 3) return '';
          var pct = acc.landed / (acc.landed + acc.missed);
          if (pct >= 0.7) return '<p class="acc-note good">You read this one well — it shows up mostly in readings you rated a solid reading.</p>';
          if (pct <= 0.34) return '<p class="acc-note bad">This one keeps catching you out. It turns up mostly in readings you rated as missing the mark — worth restudying.</p>';
          return '';
        })() +
        '</div>' +
      '<div>' +
        '<div class="eyebrow" style="font-size:.68rem;letter-spacing:.3em;text-transform:uppercase;color:var(--gold-dim);margin-bottom:10px">' +
          esc(suitTxt) + '</div>' +
        '<h1 style="margin-bottom:14px">' + esc(c.name) + '</h1>' +
        (S.cardShort(c) ? '<p class="in-short big"><b>In short</b>' + esc(S.cardShort(c)) + '</p>' : '') +

        '<div class="mean-block"><h4>Upright</h4><div class="kw" style="margin-bottom:12px">' +
          c.kwU.map(function (k) { return '<span>' + esc(k) + '</span>'; }).join('') + '</div>' +
          '<div class="prose"><p>' + esc(S.cardText(c, 'up')) + '</p></div></div>' +

        '<div class="mean-block rev"><h4>Reversed</h4><div class="kw" style="margin-bottom:12px">' +
          c.kwR.map(function (k) { return '<span>' + esc(k) + '</span>'; }).join('') + '</div>' +
          '<div class="prose"><p>' + esc(S.cardText(c, 'rev')) + '</p></div></div>' +

        '<div class="look-closer" style="margin-bottom:26px"><b>' + esc(symLabel('In the picture', c)) + '</b>' +
          esc(symText(c)) + '</div>' +

        '<div class="note-card"><h4>The turn</h4><p>' + esc(c.advice) + '</p></div>';

    if (appearances.length) {
      h += '<hr class="divider"><p class="section-label">In your readings</p><div class="journal-list">';
      appearances.slice(0, 8).forEach(function (a) {
        var sp = S.getSpread(a.r.spreadId);
        var posName = '';
        /* The spread may be gone, and one orphaned reading must not take the
           whole card page down with it. */
        if (sp) sp.positions.forEach(function (p) { if (p.id === a.d.positionId) posName = p.name; });
        var ad = new Date(a.r.date);
        h += '<button class="row entry" data-action="open-reading" data-id="' + a.r.id + '">' +
          '<span class="rdate"><b>' + ad.getDate() + '</b>' +
          '<i>' + esc(ad.toLocaleDateString(undefined, { month:'short' })) + '</i></span>' +
          '<span><span class="rname">' + esc(a.r.question || sp.name) + '</span>' +
          '<span class="rsub">as ' + esc(posName) + ' · ' + (a.d.reversed ? 'reversed' : 'upright') + '</span></span>' +
          '<span></span></button>';
      });
      h += '</div>';
    }

    /* previous and next through the deck, in the order the cards are held:
       majors, then wands, cups, swords, pentacles */
    var idx = -1;
    for (var n = 0; n < S.CARDS.length; n++) if (S.CARDS[n].id === c.id) { idx = n; break; }
    var prev = idx > 0 ? S.CARDS[idx - 1] : null;
    var next = idx >= 0 && idx < S.CARDS.length - 1 ? S.CARDS[idx + 1] : null;

    /* Your own meaning, under everything the app has to say about the card, with
       sharing beside it. Both are things you do to this card, while prev and
       next go somewhere else, and the two used to be interleaved. */
    var shareBtn = '<button class="btn quiet sm" data-action="share-card" data-slug="' + cardSlug(c) +
      '" data-name="' + esc(c.name) + '">Share this card</button>';

    h += '<div class="mine-section">' + meaningBlock(c, false, true) +
      meaningEditor(c, false, false, shareBtn) + '</div>';

    h += '<nav class="card-prevnext">' +
      (prev ? '<a href="#/card/' + cardSlug(prev) + '" data-action="open-card" data-id="' + prev.id + '">← ' +
        esc(prev.name) + '</a>' : '<span></span>') +
      (next ? '<a href="#/card/' + cardSlug(next) + '" data-action="open-card" data-id="' + next.id + '">' +
        esc(next.name) + ' →</a>' : '<span></span>') +
      '</nav>';

    h += '</div></div></div>';
    return h;
  }

  function row(k, v) { return '<tr><td>' + esc(k) + '</td><td>' + esc(v) + '</td></tr>'; }

  /* ================= view: study ================= */

  function weightedCard() {
    var drawn = S.store.drawCounts();
    var study = S.store.study();
    var pool = [];
    S.CARDS.forEach(function (c) {
      var q = study.cards[c.id] || {};
      var s = { seen: drawn[c.id] || 0, correct: q.correct || 0, wrong: q.wrong || 0 };
      var w = 1;
      if (s.seen) w += 3;                       // cards you have actually drawn
      w += Math.min(s.wrong, 5) * 3;            // cards you keep getting wrong
      if (s.correct >= 3 && s.wrong === 0) w = 1; // known cards fade back
      for (var i = 0; i < w; i++) pool.push(c);
    });
    return pool[Math.floor(Math.random() * pool.length)];
  }

  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function makeQuestion() {
    var card = weightedCard();
    var kinds = ['name', 'meaning', 'keywords', 'element'];
    var kind = kinds[Math.floor(Math.random() * kinds.length)];
    var reversed = kind === 'meaning' && Math.random() < 0.4;

    var others = shuffle(S.CARDS.filter(function (c) { return c.id !== card.id; })).slice(0, 3);

    if (kind === 'name') {
      return {
        kind: kind, card: card, reversed: false, showArt: true,
        prompt: 'Which card is this?',
        options: shuffle(others.concat([card]).map(function (c) {
          return { label: c.name, correct: c.id === card.id };
        }))
      };
    }
    if (kind === 'element') {
      var els = ['Fire', 'Water', 'Air', 'Earth'];
      return {
        kind: kind, card: card, reversed: false, showArt: true,
        prompt: 'Which element governs ' + card.name + '?',
        options: shuffle(els.map(function (e) { return { label: e, correct: e === card.element }; }))
      };
    }
    if (kind === 'keywords') {
      return {
        kind: kind, card: card, reversed: false, showArt: false,
        prompt: 'Which card carries these upright keywords? — “' + card.kwU.slice(0, 3).join(', ') + '”',
        options: shuffle(others.concat([card]).map(function (c) {
          return { label: c.name, correct: c.id === card.id };
        }))
      };
    }
    return {
      kind: 'meaning', card: card, reversed: reversed, showArt: true,
      prompt: 'What does ' + card.name + ' mean ' + (reversed ? 'reversed' : 'upright') + '?',
      options: shuffle(others.concat([card]).map(function (c) {
        return {
          label: (reversed ? c.kwR : c.kwU).slice(0, 4).join(' · '),
          correct: c.id === card.id
        };
      }))
    };
  }

  function viewStudy() {
    if (!state.quiz) {
      var st = S.store.study();
      var drawn = Object.keys(S.store.drawCounts()).length;

      /* Answered on its own says how much work you have put in and nothing
         about whether it is going anywhere. The tallies are already stored per
         card; they were just never added up. */
      var right = 0, wrong = 0, quizzed = 0;
      Object.keys(st.cards || {}).forEach(function (id) {
        var c = st.cards[id] || {};
        var r = c.correct || 0, w = c.wrong || 0;
        if (!r && !w) return;
        quizzed++; right += r; wrong += w;
      });
      var answered = right + wrong;
      var pct = answered ? Math.round(right / answered * 100) : null;

      var h = '<div class="wrap view"><div class="page-head">' +
        '<div class="eyebrow">Learn</div><h1>Learn the deck</h1>' +
        '<p class="lede">Short quizzes drawn from the whole deck, weighted toward cards you have actually pulled ' +
        'in your readings and cards you have got wrong before. Ten questions at a time.</p></div>' + learnTabs() +
        '<div class="panel" style="margin-bottom:26px"><div class="stat-row">' +
          '<div class="stat"><div class="v">' + (st.quizzes || 0) + '</div><div class="l">Answered</div></div>' +
          '<div class="stat"><div class="v" style="color:#7fa87f">' + right + '</div><div class="l">Right</div></div>' +
          '<div class="stat"><div class="v" style="color:var(--rose)">' + wrong + '</div><div class="l">Wrong</div></div>' +
          '<div class="stat"><div class="v">' + (pct === null ? '—' : pct + '%') + '</div><div class="l">Accuracy</div></div>' +
          '<div class="stat"><div class="v">' + quizzed + ' <span style="font-size:1rem;color:var(--muted)">of 78</span></div>' +
            '<div class="l">Cards quizzed</div></div>' +
          '<div class="stat"><div class="v">' + drawn + '</div><div class="l">Cards you have drawn</div></div>' +
        '</div></div>';

      /* A note naming the cards someone keeps getting wrong was here and has
         been taken out on purpose, not for a bug. Pointing at what you are
         struggling with is worth doing, but the wording read as a scolding, and
         nobody should feel graded by a study aid. It comes back when the words
         are right. The tallies it needs are all still in st.cards. */

      return h +
        '<div class="actions"><button class="btn" data-action="quiz-start">Start a quiz</button>' +
        '<button class="btn ghost" data-action="goto-library">Browse the deck instead</button></div></div>';
    }

    var Q = state.quiz;
    if (Q.index >= Q.total) {
      var pct = Math.round(Q.right / Q.total * 100);
      return '<div class="wrap view"><div class="quiz-stage">' +
        '<h1 style="margin-bottom:14px">' + Q.right + ' of ' + Q.total + '</h1>' +
        '<p style="color:var(--cream-dim);margin-bottom:28px">' +
        (pct >= 80 ? 'Strong round. The cards you missed have been flagged for next time.'
         : pct >= 50 ? 'Solid. The misses will come round again more often until they stick.'
         : 'Early days — that is what the weighting is for. These will keep returning.') + '</p>' +
        '<div class="actions" style="justify-content:center">' +
        '<button class="btn" data-action="quiz-start">Another round</button>' +
        '<button class="btn ghost" data-action="quiz-end">Done</button></div></div></div>';
    }

    var q = Q.questions[Q.index];
    var h = '<div class="wrap view"><div class="quiz-stage">' +
      '<div class="progress-track"><i style="width:' + (Q.index / Q.total * 100) + '%"></i></div>';

    if (q.showArt) {
      h += '<div class="art ' + (q.reversed ? 'rev' : '') + '">' + S.cardImgHTML(q.card, 400) + '</div>';
    }
    h += '<div class="quiz-prompt">' + esc(q.prompt) + '</div><div class="quiz-opts">';
    q.options.forEach(function (o, i) {
      var cls = '';
      if (Q.answered) {
        if (o.correct) cls = 'right';
        else if (Q.chosen === i) cls = 'wrong';
      }
      h += '<button class="quiz-opt ' + cls + '" data-action="quiz-answer" data-i="' + i + '" ' +
        (Q.answered ? 'disabled' : '') + '>' + esc(o.label) + '</button>';
    });
    h += '</div>';

    if (Q.answered) {
      h += '<div class="quiz-feedback">' +
        (S.cardShort(q.card) ? '<p class="in-short"><b>In short</b>' + esc(S.cardShort(q.card)) + '</p>' : '') +
        '<div class="note-card"><h4>' + esc(q.card.name) + '</h4>' +
        '<p>' + esc(S.cardText(q.card, q.reversed ? 'rev' : 'up')) + '</p></div>' +
        '<div class="look-closer"><b>' + esc(symLabel('Look closer', q.card)) + '</b>' +
          esc(symText(q.card)) + '</div>' +
        '<div class="actions" style="margin-top:20px;justify-content:center">' +
        '<button class="btn" data-action="quiz-next">Next →</button></div></div>';
    }

    h += '</div></div>';
    return h;
  }

  /* ================= view: your cards ================= */

  function bigCard(card, caption, why) {
    return '<button class="big-card" data-action="open-card" data-id="' + card.id + '">' +
      '<span class="art">' + S.cardImgHTML(card, 400) + '</span>' +
      '<span class="meta">' +
        (caption ? '<span class="cap">' + esc(caption) + '</span>' : '') +
        '<span class="nm">' + esc(card.name) + '</span>' +
        (S.cardShort(card) ? '<span class="sh">' + esc(S.cardShort(card)) + '</span>' : '') +
        (why ? '<span class="why">' + esc(why) + '</span>' : '') +
      '</span></button>';
  }

  function working(opening, steps) {
    return '<div class="working"><b>How this was worked out</b>' +
      '<code>' + esc(opening) + '</code>' +
      steps.map(function (s) { return '<code>' + esc(s) + '</code>'; }).join('') +
      '</div>';
  }

  function viewYours() {
    var s = S.store.settings();
    var h = '<div class="wrap view doc"><div class="page-head">' +
      '<div class="eyebrow">Deck</div><h1>Cards tied to your birthday</h1>' +
      '<p class="lede">Two old traditions that connect you to particular cards in the deck. ' +
      'Worth being straight about what these are: conventions, not mechanisms. They do not make readings ' +
      'more accurate — they give you a personal thread through the deck, which is its own kind of useful.</p></div>' +
      deckTabs();

    if (!s.birthDate) {
      h += '<div class="empty"><div class="glyph">✦</div><h3>No birth date set</h3>' +
        '<p>Add your date of birth in Settings and this page fills in. The date is stored only in this browser, ' +
        'and only the day, month and year are used — no time, no location.</p>' +
        '<button class="btn ghost" style="margin-top:16px" data-action="goto-settings">Open Settings</button></div></div>';
      return h;
    }

    var Y = S.yourCards(s.birthDate);
    if (!Y) {
      h += '<div class="empty"><h3>That birth date could not be read.</h3>' +
        '<p>Check it in Settings — it needs to be a real calendar date.</p></div></div>';
      return h;
    }

    /* ---- birth card ---- */
    h += '<p class="section-label">Your birth card</p><div class="prose">' +
      '<p>Add the month, the day and the year of your birth together, then keep adding the digits until you reach ' +
      '22 or less. The number that falls out points at a Major Arcana card, said to describe the themes you work ' +
      'with across a whole life.</p>' +
      (Y.birth.cards.length > 1
        ? '<p>Your total landed between 10 and 21, which reduces once more — so you get a pair. The first is usually ' +
          'read as the outward version of the theme and the second as what sits underneath it.</p>'
        : '') +
      (Y.birth.fool ? '<p>Your total came to 22. There is no card 22 in the Major Arcana, so by convention it reads as ' +
        'card 0, The Fool.</p>' : '') +
      '</div>';
    h += working(Y.birth.opening, Y.birth.steps);
    h += '<div class="card-row">';
    Y.birth.cards.forEach(function (c, i) {
      h += bigCard(c, Y.birth.cards.length > 1 ? (i === 0 ? 'Birth card' : 'Its pair') : 'Birth card', '');
    });
    h += '</div>';

    /* ---- year card ---- */
    var yFrom = Y.year.runsFrom, yTo = Y.year.runsTo;
    h += '<p class="section-label">Your card for this year</p><div class="prose">' +
      '<p>The same arithmetic with the current year instead of your birth year. It runs birthday to birthday rather ' +
      'than January to January, so yours covers ' + esc(fmtDate(yFrom.toISOString())) + ' to ' +
      esc(fmtDate(yTo.toISOString())) + '.</p></div>';
    h += working(Y.year.opening, Y.year.steps);
    h += '<div class="card-row">';
    Y.year.cards.forEach(function (c, i) {
      h += bigCard(c, i === 0 ? 'This year' : 'Its pair', '');
    });
    h += '</div>';

    /* ---- sun sign cards ---- */
    if (Y.sign && Y.signCards) {
      h += '<p class="section-label">The cards of your sign</p><div class="prose">' +
        '<p>This part is not arithmetic — it comes straight out of the deck. When the Golden Dawn built this system ' +
        'in the 1880s they gave every card an astrological attribution, and you can read those attributions backwards. ' +
        'Each sign owns one Major Arcana card, and the zodiac divides into 36 ten-degree segments called decans, ' +
        'each of which owns one numbered minor card. Three decans per sign, so three cards.</p>' +
        '<p>You are ' + esc(Y.sign.name) + ' (' + esc(Y.sign.element) + '), so these four are yours.</p>' +
        (Y.nearCusp ? '<p><b>One caveat:</b> your birthday sits within a day of a sign boundary, and those boundaries ' +
          'move slightly from year to year. If you have ever been told you are the neighbouring sign, you may well be — ' +
          'check an ephemeris for your birth year.</p>' : '') +
        '</div>';

      h += '<div class="card-row">';
      if (Y.signCards.major) {
        h += bigCard(Y.signCards.major, 'Major of ' + Y.sign.name, Y.signCards.major.astro);
      }
      Y.signCards.decans.forEach(function (c, i) {
        h += bigCard(c, 'Decan ' + (i + 1), c.astro);
      });
      h += '</div>';
    }

    h += '<div class="ornament">✦ ✦ ✦</div>' +
      '<div class="note-card"><h4>What these are and are not</h4>' +
      '<p>The sign cards are simply the deck read backwards — those attributions are printed on every card page ' +
      'under "Attribution", and nothing about them requires your birth data beyond the date. The birth and year ' +
      'cards are a twentieth-century numerology practice, and readers disagree about the method; ' +
      'Sage uses ' + esc(S.BIRTH_METHOD) + ', which is the most common variant. None of this changes what a card ' +
      'means when you draw it.</p></div>';

    return h + '</div>';
  }

  /* ================= view: learn ================= */

  function viewLearn() {
    var h = '<div class="wrap view doc"><div class="page-head">' +
      '<div class="eyebrow">Learn</div><h1>Starting from scratch</h1>' +
      '<p class="lede">Everything you need to make sense of a reading, in plain English. ' +
      'You do not have to read it in order — but the first three sections do most of the work.</p></div>' +
      learnTabs();

    h += '<nav class="learn-toc">';
    learnEssay().forEach(function (s) {
      h += '<a href="#learn-' + s.id + '">' + esc(s.title) + '</a>';
    });
    h += '</nav>';

    learnEssay().forEach(function (s) {
      h += '<p class="section-label" id="learn-' + s.id + '">' + esc(s.title) + '</p><div class="prose">';
      s.body.forEach(function (p) { h += '<p>' + esc(p) + '</p>'; });
      h += '</div>';

      if (s.table) {
        h += '<table class="suit-table"><thead><tr><th>Suit</th><th>Element</th><th>Covers</th></tr></thead><tbody>';
        s.table.forEach(function (row) {
          h += '<tr><td class="s-' + row[0].toLowerCase() + '">' + esc(row[0]) + '</td>' +
               '<td>' + esc(row[1]) + '</td><td>' + esc(row[2]) + '</td></tr>';
        });
        h += '</tbody></table>';
      }
      if (s.after) {
        h += '<div class="prose">';
        s.after.forEach(function (p) { h += '<p>' + esc(p) + '</p>'; });
        h += '</div>';
      }
    });

    h += '<div class="ornament">✦ ✦ ✦</div>' +
      '<div class="panel"><h3 style="margin-bottom:8px">Ready to try a reading?</h3>' +
      '<p>A single card takes a minute and is the best way to start. Shuffle, pull one, and record it.</p>' +
      '<div class="actions" style="margin-top:14px">' +
      '<button class="btn" data-action="goto-draw">Draw a reading</button>' +
      '<button class="btn ghost" data-action="goto-library">Browse all 78 cards</button></div></div>';

    return h + '</div>';
  }

  /* ================= view: settings ================= */

  /* A handful of cards rendered by every registered deck, side by side, so the
     styles can be judged against each other rather than one at a time. Picked
     for range: a figure card, a busy scene, a simple one, and two scenic pips. */
  var COMPARE_CARDS = ['fool', 'moon', 'tower', 'swords-03', 'pentacles-05', 'wands-08'];

  function deckCompare() {
    if (S.DECKS.length < 2) return '';
    var live = S.deck();

    var h = '<div class="deck-compare">';
    S.DECKS.forEach(function (d) {
      h += '<div class="dc-row' + (d.id === live.id ? ' on' : '') + '">' +
        '<div class="dc-name">' + esc(d.name) +
          (d.id === live.id ? '<span class="dc-live">in use</span>' : '') + '</div>' +
        '<div class="dc-cards">';
      COMPARE_CARDS.forEach(function (id) {
        var c = S.cardById(id);
        if (!c) return;
        h += '<span class="dc-card" title="' + esc(c.name) + '">' + deckThumb(d, c) + '</span>';
      });
      h += '</div></div>';
    });
    return h + '</div>';
  }

  /* Render one card as a specific deck would, regardless of what is selected. */
  function deckThumb(d, card) {
    var src = d.dir + d.file(card);
    var fallback = d.id === 'rws' ? '' : 'images/' + card.img;
    return '<img src="' + esc(src) + '" alt="' + esc(card.name) + '" loading="lazy"' +
      (fallback ? ' data-chain="' + esc(JSON.stringify([src, fallback])) + '" data-step="0" ' +
        'data-card="' + esc(card.id) + '" onerror="SAGE.imgFail(this)"' : '') + '>';
  }

  /* The picker only appears once there is more than one deck to choose from. */
  function deckField(s) {
    var current = S.deck();

    if (S.DECKS.length < 2) {
      return '<p class="panel-lead">The 78 ' + esc(current.name) + ' images ship with the app, so nothing is ' +
        'fetched over the network. If a file were ever missing, that one card falls back to Wikimedia on its own.</p>';
    }

    return deckCompare() +
      '<label class="field"><span class="lab">Deck</span><select id="deckPick">' +
      S.DECKS.map(function (d) {
        return '<option value="' + d.id + '"' + (d.id === current.id ? ' selected' : '') + '>' +
          esc(d.name) + '</option>';
      }).join('') +
      '</select><span class="hint">' + esc(current.sub) +
      (current.scenic ? ''
        : ' The numbered cards in this deck are suit symbols rather than scenes, so the “look closer” notes ' +
          'describe the Rider–Waite pictures instead — they are labelled where that applies.') +
      '</span></label>' +
      '<div class="actions"><button class="btn ghost sm" data-action="save-settings">Save</button></div>';
  }

  function providerFields(s) {
    var ai = s.ai || {};
    var configured = S.configuredProviders();
    var h = '<div class="ai-layout"><div class="ai-keys">';

    S.PROVIDERS.forEach(function (p) {
      var c = ai[p.id] || {};
      h += '<div class="prov"><div class="prov-head">' +
        '<b>' + esc(p.name) + '</b><span>' + esc(p.flavour) + '</span>' +
        '<a href="' + p.keysUrl + '" target="_blank" rel="noopener">get a key</a></div>' +
        '<div class="prov-fields">' +
          '<label class="field" style="margin-bottom:0"><span class="lab">API key</span>' +
          '<input type="password" id="key-' + p.id + '" value="' + esc(c.key || '') + '" placeholder="' + esc(p.keyHint) + '"></label>' +
          '<label class="field" style="margin-bottom:0"><span class="lab">Model</span>' +
          '<input type="text" id="model-' + p.id + '" value="' + esc(c.model || '') + '" placeholder="' + esc(p.defaultModel) + '"></label>' +
        '</div></div>';
    });

    h += '</div><div class="ai-primary">';

    if (configured.length > 1) {
      h += '<label class="field"><span class="lab">Primary provider</span>' +
        '<select id="aiPrimary">' +
        configured.map(function (p) {
          return '<option value="' + p.id + '"' + (S.primaryProvider().id === p.id ? ' selected' : '') + '>' +
            esc(p.name) + '</option>';
        }).join('') +
        '</select><span class="hint">“Deepen with AI” asks this one. A second button convenes the council: ' +
        'all ' + configured.length + ' answer the same prompt independently, then your primary writes a short note ' +
        'on where they agreed and where they diverged.</span></label>';
    } else if (configured.length === 1) {
      h += '<div class="ai-note"><b>' + esc(configured[0].name) + '</b>' +
        '<p>Readings gain a “Deepen with AI” button. Add a second key and you can also convene a council — ' +
        'each provider answers independently, then they are compared.</p></div>';
    } else {
      h += '<div class="ai-note"><b>No keys yet</b>' +
        '<p>Everything in Sage works without one. A key only adds a second, freshly written interpretation ' +
        'alongside the built-in reading.</p></div>';
    }

    /* Says less as things get better, like the offline panel: this only
       appears once there is both a key to send with and a note to send. */
    if (configured.length && S.store.meaningCount()) {
      var sIM = S.store.settings();
      h += '<label class="field ai-own-notes"><span class="lab">Your own card meanings</span>' +
        '<select id="aiOwnNotes">' +
        '<option value="off"' + (sIM.aiIncludeMeanings ? '' : ' selected') + '>Keep them on this device</option>' +
        '<option value="on"' + (sIM.aiIncludeMeanings ? ' selected' : '') + '>Include them in AI readings</option>' +
        '</select><span class="hint">Off by default. Turned on, the notes you have written for the cards ' +
        'in a spread are sent with it, and the reading is asked to weigh them against the traditional ' +
        'meanings rather than replace them. You have written ' + S.store.meaningCount() +
        (S.store.meaningCount() === 1 ? ' note' : ' notes') + ' so far.</span></label>';
    }

    return h + '</div></div>';
  }

  function supportPanel() {
    return '<div class="panel"><h3>Support Sage</h3>' +
      '<p class="panel-lead">Sage is free, has no ads and never will. If it has been useful, ' +
      'a coffee is a kind way to say so.</p>' +
      '<div class="actions">' +
      '<a class="btn bmc-btn" href="https://buymeacoffee.com/lweiss01" target="_blank" rel="noopener">' +
      '<img src="icon/bmc-cup.svg" alt="" width="15" height="21">Buy me a coffee</a>' +
      '</div></div>';
  }

  function privacyPanel() {
    var on = S.consent ? S.consent.granted() : true;
    return '<div class="panel"><h3>Privacy</h3>' +
      '<p class="panel-lead">Your readings, notes, birth date and API keys are saved on this device only. ' +
      'They are never uploaded, there is no account, and nobody else can see them — not even me. ' +
      'An exported backup is the only copy that ever leaves this browser, and only because you asked for it.</p>' +
      '<p class="panel-lead">Separately, Sage sends anonymous usage statistics to Google Analytics: which pages get ' +
      'opened, which spreads get drawn, whether the AI features are used. Nothing you have written or drawn is ' +
      'included — no questions, no notes, no card names, no dates. You can turn it off here and it stays off ' +
      'on this device.</p>' +
      '<div class="consent-state">' +
        '<span class="dot' + (on ? ' on' : '') + '"></span>' +
        '<span>Usage statistics are currently <b>' + (on ? 'on' : 'off') + '</b>.</span>' +
        '<button class="btn ghost sm" data-action="toggle-consent">' +
          (on ? 'Turn them off' : 'Turn them on') + '</button>' +
      '</div>' +
      '<p class="hint">The AI features are the one exception to all of the above: when you press “Deepen with AI”, ' +
      'the cards and your question are sent to whichever provider you configured. That only happens when you press it.</p>' +
      '</div>';
  }

  /* True when the browser says there is no connection. Used to disable the
     AI entry points, which are the only part of Sage that needs one. */
  function netDown() { return !!(S.offline && !S.offline.online()); }

  /* Offline status panel.
     Deliberately quiet. A user does not need to be told four things are working;
     they need to know when something is not, and what to do about it. So the
     healthy case collapses to a single line and each row below only appears when
     it has something to say. SAGE.offline.status() is asynchronous and
     viewSettings has to return a string, so the answer is cached on state and
     the callback triggers a re-render. */
  function offlinePanel() {
    if (!S.offline) return '';
    var st = state.offlineStatus;

    if (!st && !state.offlineChecking) {
      state.offlineChecking = true;
      S.offline.status(function (res) {
        state.offlineChecking = false;
        state.offlineStatus = res;
        render();
      });
    }

    function shell(inner) {
      return '<div class="panel"><h3>Working offline</h3>' +
        '<p class="panel-lead">A reading needs no connection: the draw, the interpretation, ' +
        'your notes and the save all happen in this browser. Only the AI features reach out.</p>' +
        inner + '</div>';
    }

    if (!st) return shell('<p class="hint">Checking\u2026</p>');

    function row(on, text) {
      return '<div class="status-row"><span class="dot' + (on ? ' on' : '') + '"></span>' +
        '<span>' + text + '</span></div>';
    }

    var total = st.artTotal || 0;
    var have = st.art || 0;
    var allArt = total > 0 && have >= total;
    var rows = '';

    /* The healthy core, as one line rather than three. */
    if (st.sw) {
      rows += row(true, allArt
        ? 'Ready to use offline, artwork and all.'
        : 'Ready to use offline.');
    } else {
      rows += row(false, 'Not saved for offline use yet. Open Sage once more while connected.');
    }

    /* Only worth a line when it is not the store we expect. */
    if (st.backend !== 'indexeddb') {
      rows += row(false, 'Readings are in a smaller fallback store on this device. ' +
        'Worth exporting a backup now and then.');
    }

    /* Framed as something installing gains you, not something the browser failed
       to do. Nothing is wrong here; there is simply a stronger option.

       How you install depends on the browser, so rather than explaining all of
       them: Chrome and Edge give us a real prompt, so those users get a button
       and no instructions at all. iOS has no such API and one reliable gesture,
       so it gets that one sentence. Everyone else gets a pointer at their own
       menu. Someone already running the installed app is told the truth, which
       is that there is nothing left to do. */
    var installBtn = '';
    if (st.persisted !== true) {
      var gain = 'Installing Sage marks your readings permanent, so the browser ' +
        'will not clear them to reclaim space.';

      if (st.standalone) {
        rows += row(false, 'Your browser has not marked this data permanent yet. It often does ' +
          'once Sage has been used for a while. An exported backup is the certain version.');
      } else if (st.canInstall) {
        rows += row(false, gain);
        installBtn = '<button class="btn ghost sm" data-action="install-app">Install Sage</button>';
      } else if (st.ios) {
        rows += row(false, gain + ' Tap the share button, then <b>Add to Home Screen</b>.');
      } else {
        rows += row(false, gain + ' Look for <b>Install</b> or <b>Add to Dock</b> in your ' +
          'browser\u2019s menu.');
      }
    }

    if (!allArt) {
      rows += row(false, 'Card artwork saved: <b>' + have + ' of ' + total + '</b>. ' +
        'Cards you have not opened show their symbol instead of the painting.');
    }

    var acts = '<div class="actions">' + installBtn +
      (allArt && !state.offlineArtBusy
        ? '<button class="btn ghost sm" data-action="offline-clear-art">Remove downloaded artwork</button>'
        : '<button class="btn ghost sm" data-action="offline-get-art"' +
            (state.offlineArtBusy ? ' disabled' : '') + '><span id="artDlLabel">' +
            (state.offlineArtBusy ? 'Downloading\u2026' : 'Download all artwork (about 16 MB)') +
          '</span></button>') +
      '</div>';

    /* Names the artwork explicitly: with an Install button beside it, a bare
       "Optional" could be read as applying to either. */
    var hint = allArt ? '' :
      '<p class="hint">Downloading the artwork is optional. Worth doing before a flight, ' +
      'or a week somewhere with poor signal.</p>';

    return shell(rows + acts + hint);
  }

  function viewSettings() {
    var s = S.store.settings();
    var all = S.store.readings();
    /* Eight panels in one grid had no order a reader could name, so the page
       was scanned by reading every heading. Grouping them by what someone came
       here to do, with an index that jumps to each group, means the page can be
       scanned by intent instead. The index reuses .learn-toc rather than
       inventing a second pill component for the same job. */
    return '<div class="wrap view"><div class="page-head">' +
      '<div class="eyebrow">Settings</div><h1>Setup and data</h1></div>' +

      '<div class="learn-toc set-index">' +
        '<a href="#set-data">Data and backup</a>' +
        '<a href="#set-reading">Reading</a>' +
        '<a href="#set-ai">AI</a>' +
        '<a href="#set-about">About Sage</a>' +
      '</div>' +

      '<p class="section-label" id="set-data">Data and backup</p>' +
      '<div class="set-grid">' +

      '<div class="panel"><h3>Back up your data</h3>' +
        '<p class="panel-lead">' + all.length + ' readings are stored in this browser. They survive closing the app ' +
        'but not clearing site data — an export is the only copy that does.</p>' +
        '<div class="actions">' +
          '<button class="btn ghost sm" data-action="export">Export backup</button>' +
          '<button class="btn ghost sm" data-action="import">Import backup</button>' +
          '<button class="btn danger sm" data-action="wipe">Erase everything</button>' +
        '</div>' +
        '<input type="file" id="importFile" accept="application/json" class="hidden">' +
        (S.store.available ? '' : '<p class="hint" style="color:var(--rose);margin-top:14px">Local storage is unavailable ' +
          'here, so readings cannot be saved. Try serving the folder over http rather than opening the file directly.</p>') +
      '</div>' +

      offlinePanel() +

      '</div>' +

      '<p class="section-label" id="set-reading">Reading</p>' +
      '<div class="set-grid">' +

        '<div class="panel"><h3>Your birth date</h3>' +
        '<label class="field"><span class="lab">Date of birth (optional)</span>' +
        '<input type="date" id="birthDate" value="' + esc(s.birthDate || '') + '">' +
        '<span class="hint">Used only for the Your Cards page. Day, month and year only — no time, no location, ' +
        'and it never leaves this browser.</span></label>' +
        '<div class="actions"><button class="btn ghost sm" data-action="save-settings">Save</button>' +
        (s.birthDate ? '<button class="btn quiet sm" data-action="clear-birth">Remove it</button>' : '') +
      '</div></div>' +

      '<div class="panel"><h3>Card artwork</h3>' + deckField(s) +
        '<div class="actions">' +
        '<button class="btn ghost sm" data-action="art-check">Check all 78 images</button></div>' +
        '<div id="artCheck"></div>' +
      '</div>' +

      '<div class="panel"><h3>Reading voice</h3>' +
        '<label class="field"><span class="lab">How readings are written</span>' +
        '<select id="voice">' +
          '<option value="plain"' + (s.voice === 'plain' ? ' selected' : '') + '>Plain language</option>' +
          '<option value="trad"' + (s.voice === 'trad' ? ' selected' : '') + '>Traditional</option>' +
        '</select>' +
        '<span class="hint">Plain explains its terms as it goes; Traditional uses the older, more atmospheric register. ' +
        'Changes the commentary and the card meanings, including on readings already saved.</span></label>' +
        '<div class="voice-sample">' +
          '<div><b>Plain</b><p>Most of your cards are Cups — the suit about feelings and relationships.</p></div>' +
          '<div><b>Traditional</b><p>This reading runs deep and wet. The weight of Cups says…</p></div>' +
        '</div>' +
        '<div class="actions"><button class="btn ghost sm" data-action="save-settings">Save</button></div>' +
      '</div>' +

      '</div>' +

      '<p class="section-label" id="set-ai">AI</p>' +
      '<div class="set-grid">' +

      '<div class="panel wide"><h3>AI readings (optional)</h3>' +
        '<p class="panel-lead">Add a key for any of these and readings gain a “Deepen with AI” button. ' +
        'Keys stay in this browser, go only to the provider they belong to, and are left out of exported backups.</p>' +
        providerFields(s) +
        '<div class="actions"><button class="btn ghost sm" data-action="save-settings">Save</button></div>' +
      '</div>' +

      '</div>' +

      '<p class="section-label" id="set-about">About Sage</p>' +
      '<div class="set-grid">' +

      whatsNewPanel() +

      '<div class="pair-2-1">' + privacyPanel() + supportPanel() + '</div>' +

      '</div></div>';
  }

  /* ================= AI deepening ================= */

  /* readingToPrompt and ownNotesBlock now live in ai.js, next to comparePrompt.
     All three build prompts, and putting them together is what lets the self
     test exercise the real prompt — including the guard that keeps your own
     card meanings out of it — without booting the whole app. */

  function aiDeepen(rec) {
    var primary = S.primaryProvider();
    if (!primary) { toast('Add an API key in Settings first.'); go('settings'); return; }
    if (state.aiBusy) return;

    track('ai_deepen', { provider: primary.id });
    state.aiBusy = true; render();
    S.askProvider(primary.id, S.readingToPrompt(rec))
      .then(function (run) {
        var fresh = S.store.reading(rec.id) || rec;
        fresh.aiRuns = (fresh.aiRuns || []).filter(function (r) { return r.provider !== run.provider; }).concat([run]);
        S.store.saveReading(fresh);
        state.aiBusy = false; state.aiTab = 0; render();
        toast('Reading written by ' + primary.name + '.');
      })
      .catch(function (err) {
        state.aiBusy = false; render();
        console.error(err);
        toast(err.message || ('Could not reach ' + primary.name + '.'));
      });
  }

  function aiCouncil(rec) {
    var providers = S.configuredProviders();
    if (providers.length < 2) return aiDeepen(rec);
    if (state.aiBusy) return;

    track('ai_council', { providers: providers.length });
    state.aiBusy = true; render();
    toast('Asking ' + providers.length + ' models…');

    S.convene(S.readingToPrompt(rec))
      .then(function (runs) {
        var fresh = S.store.reading(rec.id) || rec;
        fresh.aiRuns = runs;
        delete fresh.aiSummary;
        S.store.saveReading(fresh);

        var ok = runs.filter(function (r) { return r.text; });
        if (ok.length < 2) {
          state.aiBusy = false; state.aiTab = 0; render();
          toast(ok.length ? 'Only one model answered.' : 'No model could be reached.');
          return;
        }
        /* One of them writes the comparison. */
        var judge = S.primaryProvider();
        var sp = S.getSpread(rec.spreadId);
        return S.askProvider(judge.id, S.comparePrompt(ok, rec, sp ? sp.name : 'an unnamed spread'))
          .then(function (sum) {
            fresh.aiSummary = sum.text;
            S.store.saveReading(fresh);
            state.aiBusy = false; state.aiTab = 0; render();
            toast(ok.length + ' readings, compared.');
          })
          .catch(function () {
            state.aiBusy = false; state.aiTab = 0; render();
            toast('Got ' + ok.length + ' readings, but the comparison failed.');
          });
      })
      .catch(function (err) {
        state.aiBusy = false; render();
        console.error(err);
        toast(err.message || 'The council could not be convened.');
      });
  }

  /* ================= art diagnostic ================= */

  function artCheck() {
    var host = document.getElementById('artCheck');
    if (!host) return;


    host.innerHTML = '<p style="color:var(--muted);font-size:.86rem" id="artStatus">Loading 78 images…</p><div class="diag-grid" id="artGrid"></div>';
    var grid = document.getElementById('artGrid');
    var done = 0, failed = [];

    S.CARDS.forEach(function (c) {
      var cell = document.createElement('div');
      cell.className = 'd';
      cell.title = c.name + ' — ' + c.img;
      var img = document.createElement('img');
      var chain = S.imgChain(c, 200);
      var step = 0;
      img.onload = function () { tick(); };
      img.onerror = function () {
        step++;
        if (step < chain.length) { img.src = chain[step]; return; }
        cell.classList.add('fail'); failed.push(c.name + ' (' + c.img + ')'); tick();
      };
      img.src = chain[0];
      cell.appendChild(img);
      grid.appendChild(cell);
    });

    function tick() {
      done++;
      if (done === S.CARDS.length) {
        var st = document.getElementById('artStatus');
        st.innerHTML = failed.length
          ? '<span style="color:var(--rose)">' + failed.length + ' of 78 images failed:</span> ' + esc(failed.join(', '))
          : '<span style="color:#7fa87f">All 78 images loaded.</span>';
      }
    }
  }

  /* ================= actions ================= */

  app.addEventListener('click', handleClick);
  document.body.addEventListener('click', function (e) {
    if (e.target.closest('.modal-backdrop') || e.target.closest('#quoteBtn')) handleClick(e);
  });

  function handleClick(e) {
    var el = e.target.closest('[data-action]');
    if (!el) return;
    var a = el.getAttribute('data-action');

    switch (a) {
      case 'pick-spread': {
        captureGuestName();
        var psId = el.getAttribute('data-id');
        state.draft = { spreadId: psId, question: '', topic: 'none', draws: {} };
        /* Against reading_saved this gives a completion rate, which is the
           thing the old event set could not answer at all. */
        track('reading_started', { spread: psId, guest: !!state.guest });
        render(); break;
      }

      case 'welcome-start':
        S.store.markWelcomed(); state.view = 'draw'; render(); break;
      case 'welcome-import':
        document.getElementById('importFile').click(); break;
      case 'welcome-learn':
        S.store.markWelcomed(); go('learn'); break;
      case 'toggle-consent':
        if (S.consent) S.consent.set(!S.consent.granted());
        toast(S.consent && S.consent.granted() ? 'Usage statistics on.' : 'Usage statistics off.');
        render(); break;

      case 'dismiss-nudge':
        S.store.dismissNudge(); render(); break;

      case 'daily-draw':
        state.draft = { spreadId: 'single', question: '', topic: 'none', draws: {} };
        render(); break;

      case 'toggle-guest': {
        var gn = document.getElementById('guestName');
        if (gn) state.guestName = gn.value;
        state.guest = !state.guest;
        if (!state.guest) state.guestName = '';
        state.draft = null;
        state.openReadingId = null;
        go('draw'); break;
      }

      case 'clear-guests':
        if (!confirm('Delete every guest reading? Your own readings are not affected.')) return;
        S.store.clearGuests();
        state.openReadingId = null;
        toast('Guest readings cleared.'); render(); break;

      case 'pick-topic':
        captureQuestion();
        state.draft.topic = el.getAttribute('data-id');
        render(); break;

      case 'abandon':
        if (Object.keys(state.draft.draws).length && !confirm('Discard the cards you have placed?')) return;
        state.draft = null; render(); break;

      case 'clear-board':
        if (!confirm('Clear all placed cards?')) return;
        captureQuestion();
        state.draft.draws = {}; render(); break;

      case 'open-picker':
        captureQuestion();
        openPicker(el.getAttribute('data-pos')); break;

      case 'close-picker': closePicker(); break;
      case 'close-picker-bg':
        if (e.target.classList.contains('modal-backdrop')) closePicker();
        break;

      case 'picker-suit':
        state.picker.suit = el.getAttribute('data-suit'); renderPicker(); break;

      case 'flip': {
        captureQuestion();
        var fpId = el.getAttribute('data-pos');
        var fp = state.draft.draws[fpId];
        if (fp) {
          fp.reversed = !fp.reversed;
          refocusAfterRender('.flip[data-pos="' + fpId + '"]');
          render();
        }
        break;
      }

      case 'toggle-rev': {
        state.picker.reversed = !state.picker.reversed;
        /* If this position is already filled, apply it straight away rather than
           waiting for the card to be picked again. */
        var tp = state.draft.draws[state.picker.positionId];
        if (tp) { tp.reversed = state.picker.reversed; render(); }
        renderPicker();
        break;
      }

      case 'choose-card':
        state.draft.draws[state.picker.positionId] = {
          positionId: state.picker.positionId,
          cardId: el.getAttribute('data-id'),
          reversed: state.picker.reversed
        };
        refocusAfterRender('.slot-inner[data-pos="' + state.picker.positionId + '"]');
        closePicker(); render(); break;

      case 'read': {
        captureQuestion();
        var sp = S.getSpread(state.draft.spreadId);
        var draws = sp.positions.map(function (p) { return state.draft.draws[p.id]; });
        var rec = {
          id: S.uid(), date: new Date().toISOString(),
          spreadId: state.draft.spreadId, question: state.draft.question,
          topic: state.draft.topic || 'none',
          draws: draws, note: ''
        };
        if (state.guest) {
          rec.guest = true;
          rec.guestName = (state.guestName || '').trim();
        }
        S.store.saveReading(rec);
        track('reading_saved', {
          spread: rec.spreadId,
          /* Not the topic itself. "asked about health" against a pseudonymous
             Google id is special-category data, and dropping only health would
             leak it by its absence. General is the default, so this is really
             "did they bother to say what it was about". */
          has_topic: !!(rec.topic && rec.topic !== 'none'),
          cards: draws.length,
          reversed: draws.filter(function (x) { return x.reversed; }).length,
          guest: !!rec.guest,
          has_question: !!rec.question
        });
        state.draft = null;
        state.openReadingId = rec.id;
        go('reading');
        break;
      }

      case 'open-reading': {
        e.preventDefault();
        var orId = el.getAttribute('data-id');
        var orRec = S.store.reading(orId);
        if (orRec) {
          var days = Math.floor((Date.now() - new Date(orRec.date).getTime()) / 86400000);
          track('reading_revisited', {
            age_days: bucket(days, [0, 7, 30, 90]),
            has_note: !!(orRec.note || '').trim(),
            rated: !!(orRec.outcome && orRec.outcome.rating)
          });
        }
        state.openReadingId = orId; go('reading'); break;
      }
      case 'open-card': {
        /* Keep an ordinary click inside Sage, but let browsers handle
           Ctrl/Cmd-click, middle-click, Shift-click and other modified links. */
        if (el.tagName === 'A' &&
            (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)) break;
        e.preventDefault();
        track('card_opened', { from: state.view });
        state.openCardId = el.getAttribute('data-id'); go('card'); break;
      }
      case 'goto-library': go('library'); break;
      case 'goto-draw': state.draft = null; go('draw'); break;

      case 'add-quote': {
        var qRec = currentRecord();
        if (!qRec || !pendingQuote) { hideQuoteBtn(); break; }

        /* Same reason rate and clear-outcome do this: save-note is the only
           thing that writes the box into the record, so re-rendering with
           unsaved typing in it would throw the typing away. On this screen
           that is someone's own words about their own reading. */
        var qBox = document.getElementById('noteBox');
        if (qBox) qRec.note = qBox.value;
        S.store.saveReading(qRec);

        var qSaved = S.store.saveQuote(qRec.id, pendingQuote.text, pendingQuote.src,
          pendingQuote.label, {
            cardId: pendingQuote.cardId,
            reversed: pendingQuote.reversed,
            guest: !!qRec.guest
          });
        hideQuoteBtn();
        try { window.getSelection().removeAllRanges(); } catch (qErr) {}

        if (!qSaved) {
          toast('This reading already holds ' + S.store.QUOTES_PER_READING + ' marked lines.');
          break;
        }

        /* The KIND of block, never the stored src: that carries the card id,
           and card ids are on the list of things that never leave the device.
           The words are the reader's reading and the reader's choice of what to
           keep, so they are not sent either, only how long the line was.
           allQuotes() rather than quotes() for the total, so marking a line on
           a guest reading does not report a number that did not move. */
        track('quote_added', {
          src_kind: String(qSaved.src || '').split(':')[0],
          quote_length: bucket(qSaved.text.length, [0, 40, 120, 300]),
          quotes_total: S.store.allQuotes().length,
          guest: !!qRec.guest
        });

        state.quoteFocus = true;
        render();
        break;
      }

      case 'delete-quote': {
        var dRec = currentRecord();
        var dBox = document.getElementById('noteBox');
        if (dRec && dBox) { dRec.note = dBox.value; S.store.saveReading(dRec); }
        S.store.deleteQuote(el.getAttribute('data-id'));
        track('quote_deleted', { quotes_remaining: S.store.allQuotes().length });
        render();
        break;
      }

      case 'save-note': {
        var rec2 = currentRecord();
        rec2.note = document.getElementById('noteBox').value;
        S.store.saveReading(rec2);
        /* Length as a bucket, never the note. Whether people write at all is
           the difference between a journal and a card shuffler. */
        track('note_saved', { length: bucket((rec2.note || '').trim().length, [0, 40, 200, 600]) });
        toast(rec2.outcome && rec2.outcome.rating ? 'Saved.' : 'Saved — add a rating too when you know how it went.');
        break;
      }

      case 'rate': {
        var rr = currentRecord();
        var nb2 = document.getElementById('noteBox');
        if (nb2) rr.note = nb2.value;          /* don't lose typing on re-render */
        rr.outcome = rr.outcome || {};
        rr.outcome.rating = el.getAttribute('data-id');
        rr.outcome.ratedAt = new Date().toISOString();
        S.store.saveReading(rr);
        track('reading_rated', { rating: rr.outcome.rating, spread: rr.spreadId });
        render(); break;
      }
      case 'clear-outcome': {
        e.preventDefault();
        var rc = currentRecord();
        var nb3 = document.getElementById('noteBox');
        if (nb3) rc.note = nb3.value;
        delete rc.outcome;
        S.store.saveReading(rc);
        render(); break;
      }

      case 'delete-reading':
        if (!confirm('Delete this reading permanently?')) return;
        S.store.deleteReading(el.getAttribute('data-id'));
        state.openReadingId = null;
        go('journal'); break;

      case 'print': printReading(); break;

      case 'offline-get-art':
        state.offlineArtBusy = true;
        render();
        S.offline.downloadArt(function (done, total) {
          /* Updating one label beats re-rendering the view 78 times. */
          var el = document.getElementById('artDlLabel');
          if (el) el.textContent = 'Downloading… ' + done + ' of ' + total;
        }, function () {
          state.offlineArtBusy = false;
          state.offlineStatus = null;      /* force a fresh count */
          render();
        });
        break;

      case 'install-app':
        S.offline.install(function () {
          state.offlineStatus = null;   /* installing can change persistence */
          render();
        });
        break;

      case 'offline-clear-art':
        S.offline.clearArt(function () {
          state.offlineStatus = null;
          render();
        });
        break;

      case 'release-dismiss':
        track('release_card_action', { action: 'dismiss', version: S.latestRelease().version });
        S.store.markReleaseSeen();
        state.releaseDismissed = true;
        render(); break;
      case 'release-go': {
        var rl = S.latestRelease();
        /* Followed versus dismissed is what says whether `notable` is earning
           its interruption, or being swatted away unread. */
        track('release_card_action', { action: 'follow', version: rl ? rl.version : '' });
        S.store.markReleaseSeen();
        state.releaseDismissed = true;
        if (rl && rl.link) location.hash = rl.link; else render();
        break;
      }
      case 'release-open-link':
        location.hash = el.getAttribute('data-href'); break;

      case 'meaning-open':
        meaningOpen(el.getAttribute('data-id'), true); render(); break;

      /* Deliberately no render: the reversed box is already in the page, and
         re-rendering here is exactly what used to discard unsaved typing. */
      case 'meaning-orient': {
        var mo = document.querySelector('.mine-edit[data-card="' + el.getAttribute('data-id') + '"]');
        if (mo) {
          var box = mo.querySelector('.mine-oriented');
          if (box) {
            box.hidden = false;
            var ta = box.querySelector('textarea');
            if (ta) ta.focus();
          }
          var ask = mo.querySelector('.mine-orient-ask');
          if (ask) ask.remove();
        }
        break;
      }
      case 'meaning-cancel':
        meaningOpen(el.getAttribute('data-id'), false); render(); break;
      case 'meaning-save': meaningSave(el.getAttribute('data-id')); break;
      case 'meaning-clear': {
        var mk = el.getAttribute('data-id');
        S.store.saveMeaning(mk, 'any', '');
        S.store.saveMeaning(mk, 'reversed', '');
        meaningOpen(mk, false);
        track('meaning_deleted', { remaining: S.store.meaningCount() });
        toast('Your meaning was removed.');
        render(); break;
      }

      case 'ai-deepen': aiDeepen(currentRecord()); break;
      case 'ai-council': aiCouncil(currentRecord()); break;
      case 'ai-tab': state.aiTab = parseInt(el.getAttribute('data-i'), 10); render(); break;
      case 'ai-clear': {
        var r3 = currentRecord();
        delete r3.aiRuns; delete r3.aiSummary; delete r3.ai;
        S.store.saveReading(r3); state.aiTab = 0; render(); break;
      }

      case 'lib-suit': state.libFilter.suit = el.getAttribute('data-suit'); render(); break;

      case 'quiz-start': {
        var qs = [];
        for (var i = 0; i < 10; i++) qs.push(makeQuestion());
        state.quiz = { questions: qs, index: 0, right: 0, total: 10, answered: false, chosen: -1 };
        track('quiz_started');
        render(); break;
      }
      case 'quiz-answer': {
        var Q = state.quiz;
        if (Q.answered) return;
        var idx = parseInt(el.getAttribute('data-i'), 10);
        var q = Q.questions[Q.index];
        var correct = !!q.options[idx].correct;
        if (correct) Q.right++;
        Q.answered = true; Q.chosen = idx;
        S.store.recordQuiz(q.card.id, correct);
        render(); break;
      }
      case 'quiz-next':
        state.quiz.index++; state.quiz.answered = false; state.quiz.chosen = -1;
        if (state.quiz.index >= state.quiz.total) {
          track('quiz_completed', { score: state.quiz.right, questions: state.quiz.total });
        }
        render(); break;
      case 'quiz-end': state.quiz = null; render(); break;

      case 'save-settings': {
        var s = S.store.settings();
        /* Compared against the values going in, so an unchanged form does not
           report a change every time Save is pressed. */
        var wasVoice = s.voice, wasDeck = s.deck, wasOwn = !!s.aiIncludeMeanings;
        var vo = document.getElementById('voice');
        var bd = document.getElementById('birthDate');
        var dk = document.getElementById('deckPick');
        if (dk) s.deck = dk.value;

        s.ai = s.ai || {};
        S.PROVIDERS.forEach(function (p) {
          var kEl = document.getElementById('key-' + p.id);
          var mEl = document.getElementById('model-' + p.id);
          if (!kEl && !mEl) return;
          s.ai[p.id] = s.ai[p.id] || {};
          if (kEl) s.ai[p.id].key = kEl.value.trim();
          if (mEl) s.ai[p.id].model = mEl.value.trim();
        });
        var pr = document.getElementById('aiPrimary');
        if (pr) s.ai.primary = pr.value;
        var own = document.getElementById('aiOwnNotes');
        if (own) s.aiIncludeMeanings = own.value === 'on';

        if (vo) s.voice = vo.value;
        if (bd) {
          var val = bd.value.trim();
          if (val && !S.parseBirthDate(val)) { toast('That is not a valid date.'); return; }
          s.birthDate = val;
        }
        S.store.saveSettings(s);

        /* Which voice people actually read in decides where the writing effort
           goes, and two full voices are maintained today on no evidence. */
        if (s.voice !== wasVoice) track('voice_changed', { voice: s.voice });
        if (s.deck !== wasDeck) track('deck_changed', { deck: s.deck });
        if (!!s.aiIncludeMeanings !== wasOwn) {
          track('ai_meanings_toggled', { on: !!s.aiIncludeMeanings });
        }

        toast('Saved.'); render(); break;
      }

      case 'clear-birth': {
        var s2 = S.store.settings();
        s2.birthDate = '';
        S.store.saveSettings(s2);
        toast('Birth date removed.'); render(); break;
      }

      case 'share-card': {
        /* The static page, not the address bar. Arriving on /cards/the-tower.html
           rewrites the URL to the in-app route, so whatever the browser's own
           share would hand out is the app rather than the page with the meaning
           in its markup and a preview card on it. */
        var link = location.origin + '/cards/' + el.getAttribute('data-slug') + '.html';
        var title = el.getAttribute('data-name') || 'Sage';

        if (navigator.share) {
          navigator.share({ title: title + ' — tarot card meaning', url: link })
            .catch(function () { /* dismissing the sheet is not an error */ });
          break;
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(link)
            .then(function () { toast('Link copied.'); })
            .catch(function () { toast(link); });
        } else {
          toast(link);
        }
        break;
      }

      case 'goto-settings': go('settings'); break;
      case 'goto-guests': go('guests'); break;
      case 'go-view': go(el.getAttribute('data-view')); break;

      case 'save-guest-name': {
        var gr = currentRecord();
        gr.guestName = document.getElementById('guestNameEdit').value.trim();
        S.store.saveReading(gr);
        toast(gr.guestName ? 'Filed under ' + gr.guestName + '.' : 'Name cleared.');
        render(); break;
      }

      case 'art-check': artCheck(); break;

      case 'export': {
        var blob = new Blob([S.store.exportAll()], { type: 'application/json' });
        var url = URL.createObjectURL(blob);
        var link = document.createElement('a');
        link.href = url;
        var now = new Date();
        link.download = 'Sage backup ' + now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' +
          pad(now.getDate()) + ' ' + pad(now.getHours()) + pad(now.getMinutes()) + '.json';
        S.store.noteExport();
        track('export_backup', { readings: S.store.readings().length });
        link.click();
        URL.revokeObjectURL(url);
        render();
        break;
      }
      case 'import': document.getElementById('importFile').click(); break;

      case 'wipe':
        if (!confirm('This erases every reading, note and study record. Continue?')) return;
        if (!confirm('Really? There is no undo.')) return;
        S.store.wipe();
        state.openReadingId = null;
        toast('Erased.'); render(); break;
    }
  }

  function captureQuestion() {
    var q = document.getElementById('question');
    if (q && state.draft) state.draft.question = q.value;
    captureGuestName();
  }

  /* The name field only exists on the spread-choosing screen, so its value has
     to be pulled into state before that screen goes away. */
  function captureGuestName() {
    var g = document.getElementById('guestName');
    if (g) state.guestName = g.value;
  }

  /* A textarea clips its overflow when printed, so mirror its text into a
     plain block that print styles reveal in its place. */
  function syncNotePrint() {
    var box = document.getElementById('noteBox');
    var out = document.getElementById('notePrint');
    if (box && out) out.textContent = box.value;
  }

  /* ---- PDF filename ----
     Browsers take the suggested filename from document.title, so we swap it
     for something sortable just before printing and put it back afterwards.
     Shape: "Sage 2026-08-05 1432 Celtic-Cross - the question" */

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function readingFilename(rec) {
    var sp = S.getSpread(rec.spreadId) || { abbr: 'Reading' };
    var d = new Date(rec.date);
    var stamp = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
                ' ' + pad(d.getHours()) + pad(d.getMinutes());

    var name = 'Sage ' + stamp + ' ' + (sp && sp.abbr ? sp.abbr : 'Reading');

    if (rec.guest) {
      var who = (rec.guestName || '').replace(/[\\\/:*?"<>|]/g, '').replace(/[.‘’“”()]/g, '').trim();
      name += who ? ' for ' + who : ' guest';
    }

    var q = (rec.question || '')
      .replace(/[\\\/:*?"<>|]/g, ' ')   // illegal on Windows and awkward elsewhere
      .replace(/[.‘’“”]/g, '')  // dots read as extensions; smart quotes travel badly
      .replace(/\s+/g, ' ')
      .trim();
    if (q.length > 58) q = q.slice(0, 58).replace(/\s+\S*$/, '');
    if (q) name += ' - ' + q;

    return name.trim();
  }

  var titleBeforePrint = null;

  function setPrintTitle() {
    syncNotePrint();
    var rec = state.view === 'reading' ? currentRecord() : null;
    if (!rec) return;
    if (titleBeforePrint === null) titleBeforePrint = document.title;
    document.title = readingFilename(rec);
  }
  function restoreTitle() {
    if (titleBeforePrint !== null) { document.title = titleBeforePrint; titleBeforePrint = null; }
  }

  /* Covers Ctrl+P as well as the button. */
  window.addEventListener('beforeprint', setPrintTitle);
  window.addEventListener('afterprint', restoreTitle);

  function printReading() {
    setPrintTitle();
    window.print();
    setTimeout(restoreTitle, 500);   // in case afterprint never fires
  }

  /* Textareas clip their overflow and print badly, so let them grow to fit
     rather than scroll. Runs on render and on every keystroke. */
  function autoGrow(el) {
    el.style.height = 'auto';
    el.style.height = Math.max(el.scrollHeight + 2, 120) + 'px';
  }
  function growAll() {
    document.querySelectorAll('.grow').forEach(autoGrow);
  }
  window.addEventListener('resize', growAll);

  /* ================= render ================= */

  function render() {
    var html;

    /* Nothing saved and never welcomed: orient first, and offer the import
       route for anyone who is here because they lost their data. */
    if (S.store.isFirstRun() && state.view === 'draw') {
      app.innerHTML = viewWelcome();
      syncNav();
      afterRender();
      trackView('welcome');
      return;
    }

    switch (state.view) {
      case 'draw':     html = viewDraw(); break;
      case 'reading':  html = viewReading(); break;
      case 'journal':  html = viewJournal(); break;
      case 'guests':   html = viewGuests(); break;
      case 'themes':   html = viewThemes(); break;
      case 'library':  html = viewLibrary(); break;
      case 'card':     html = viewCard(); break;
      case 'study':    html = viewStudy(); break;
      case 'mine':     html = viewMine(); break;
      case 'yours':    html = viewYours(); break;
      case 'learn':    html = viewLearn(); break;
      case 'sage':     html = viewSageTips(); break;
      case 'settings': html = viewSettings(); break;
      default:         html = viewDraw();
    }
    app.innerHTML = releaseCardHTML() + html;
    syncNav();
    afterRender();
    trackView(state.view);
  }

  /* ================= what changed =================

     Two ways of saying it, deliberately different in weight:

       the badge   every release, quiet, in Settings. Never interrupts
       the card    only a release marked notable, once, dismissible

     Both features in this pass live in a corner of the app someone has to go
     looking for, which is the whole reason the card exists: a feature nobody
     is told about is a feature nobody uses. Sparingly, though. A card on every
     deploy is one people learn to dismiss without reading. */

  function releaseCardHTML() {
    var r = S.latestRelease && S.latestRelease();
    if (!r || !r.notable) return '';
    if (!S.releaseUnseen || !S.releaseUnseen()) return '';
    /* Someone still being welcomed has nothing to catch up on. */
    if (S.store.isFirstRun()) return '';
    if (state.releaseDismissed) return '';

    return '<div class="wrap"><div class="notice notice--info notice--card release-card">' +
      '<span class="notice-msg">' +
        '<span class="notice-kind">New in Sage</span>' +
        '<b class="release-headline">' + esc(r.headline) + '</b>' +
        '<span class="release-body">' + esc(r.body) + '</span>' +
      '</span>' +
      '<span class="notice-act">' +
        (r.link ? '<button type="button" class="primary" data-action="release-go">' +
          esc(r.linkLabel || 'Take a look') + '</button>' : '') +
        '<button type="button" data-action="release-dismiss">Dismiss</button>' +
      '</span></div></div>';
  }

  /* The dot clears when the notes have actually been looked at, not merely when
     Settings was opened — the panel sits below several others and someone who
     came to paste an API key has not read anything. Where IntersectionObserver
     is missing, reaching Settings at all is close enough. */
  function watchWhatsNew() {
    var el = document.querySelector('.whats-new');
    if (!el || !S.releaseUnseen || !S.releaseUnseen()) return;

    if (typeof IntersectionObserver !== 'function') {
      S.store.markReleaseSeen();
      return;
    }
    var seen = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        seen.disconnect();
        track('whats_new_read', { version: S.latestRelease().version });
        S.store.markReleaseSeen();
        var dot = el.querySelector('.new-dot');
        if (dot) dot.remove();
      });
    }, { threshold: 0.4 });
    seen.observe(el);
  }

  /* The Learn page is one long essay with a table of contents, so counting
     clicks on the contents would miss everyone who simply scrolls. Firing once
     per section that actually comes into view answers the real question: which
     of these essays does anybody read. Once per section per visit. */
  var learnSeen = {};
  function watchLearnSections() {
    if (state.view !== 'learn' && state.view !== 'sage') { learnSeen = {}; return; }
    if (typeof IntersectionObserver !== 'function') return;

    var obs = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        var id = e.target.id.replace(/^learn-/, '');
        if (learnSeen[id]) { obs.unobserve(e.target); return; }
        learnSeen[id] = 1;
        obs.unobserve(e.target);
        track('learn_section_read', { section: id });
      });
    }, { threshold: 0.6 });

    document.querySelectorAll('.section-label[id^="learn-"]').forEach(function (el) {
      obs.observe(el);
    });
  }

  /* The full list, for the Settings panel. */
  function whatsNewPanel() {
    var list = S.RELEASES || [];
    if (!list.length) return '';
    var unseen = S.releaseUnseen && S.releaseUnseen();

    var h = '<div class="panel wide whats-new"><h3>What\'s new' +
      (unseen ? '<span class="new-dot" aria-label="unread"></span>' : '') + '</h3>' +
      '<ol class="release-list">';

    list.forEach(function (r) {
      h += '<li class="release-item">' +
        '<div class="release-meta"><b>' + esc(r.headline) + '</b>' +
        '<span class="release-ver">' + esc(r.version) + ' · ' + esc(r.date) + '</span></div>' +
        '<p>' + esc(r.body) + '</p>' +
        (r.link ? '<button class="btn quiet sm" data-action="release-open-link" data-href="' +
          esc(r.link) + '">' + esc(r.linkLabel || 'Take a look') + '</button>' : '') +
        '</li>';
    });

    return h + '</ol></div>';
  }

  function afterRender() {
    applyRefocus();

    /* A marked line is a prompt to write against, so the caret lands in the
       note ready to answer it, a blank line below whatever is already there. */
    if (state.quoteFocus) {
      state.quoteFocus = false;
      var qnb = document.getElementById('noteBox');
      if (qnb) {
        if (qnb.value.trim() && !/\n\s*\n$/.test(qnb.value)) {
          qnb.value = qnb.value.replace(/\s+$/, '') + '\n\n';
        }
        autoGrow(qnb);
        syncNotePrint();
        qnb.focus();
        try { qnb.setSelectionRange(qnb.value.length, qnb.value.length); } catch (qe) {}
        qnb.scrollIntoView({ block: 'center' });
      }
    }

    watchWhatsNew();
    watchLearnSections();
    var ls = document.getElementById('libSearch');
    if (ls) {
      ls.addEventListener('input', function () {
        state.libFilter.q = ls.value;
        document.querySelector('.lib-grid').innerHTML = libGrid();
      });
    }
    var qi = document.getElementById('question');
    if (qi) qi.addEventListener('input', function () { state.draft.question = qi.value; });

    var gi = document.getElementById('guestName');
    if (gi) gi.addEventListener('input', function () { state.guestName = gi.value; });

    document.querySelectorAll('.grow').forEach(function (ta) {
      autoGrow(ta);
      ta.addEventListener('input', function () { autoGrow(ta); syncNotePrint(); });
    });

    var fi = document.getElementById('importFile');
    if (fi) {
      fi.addEventListener('change', function () {
        var f = fi.files[0];
        if (!f) return;
        var rd = new FileReader();
        rd.onload = function () {
          try {
            var existing = S.store.allReadings().length;
            var merge = existing > 0 &&
              confirm('Merge with your existing readings? Cancel to replace them entirely.');
            S.store.importAll(rd.result, merge);
            track('import_backup', { readings: S.store.readings().length, merged: !!merge });
            S.store.markWelcomed();
            state.view = 'journal';
            toast('Backup imported — ' + S.store.readings().length + ' readings restored.');
            render();
          } catch (err) { toast(err.message); }
        };
        rd.readAsText(f);
      });
    }
  }

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && state.picker) closePicker();
  });

  /* ================= boot ================= */

  if (S.CARDS.length !== 78) {
    console.warn('Sage: expected 78 cards, found ' + S.CARDS.length);
  }

  /* The store is IndexedDB backed and loads asynchronously, so nothing may read
     it until it says it is ready. In practice this is a few milliseconds and
     resolves before paint. Everything inside runs exactly as it did when the
     store was synchronous. */
  S.store.ready(function () {

    S.store.migrate();

    /* Reported from here rather than storage.js: hydration can finish before
       consent.js has run, and this is the first point where both the store and
       the tracker are certainly available.

       Somebody whose browser cannot persist anything is using a version of Sage
       that forgets everything on close, and nothing currently tells us how
       often that happens. */
    if (!S.store.available) track('storage_unavailable');

    /* Going offline or coming back changes what the AI buttons should look
       like, and nothing else would prompt a repaint. */
    if (S.offline && S.offline.onChange) S.offline.onChange(function () {
      state.offlineStatus = null;   /* the cached answer is now stale */
      render();
    });

    var fy = document.getElementById('footYear');
    if (fy) fy.textContent = String(new Date().getFullYear());

    /* A card page under /cards/ declares which card it is, so a visitor arriving
       from a search result lands inside the app looking at that card rather than
       on a separate page with a button. The URL is rewritten to the canonical
       in-app one straight away, so everything after this behaves normally. */
    if (window.SAGE_ROUTE) {
      var r0 = window.SAGE_ROUTE;
      if (r0.cardId && S.cardById(r0.cardId)) { state.openCardId = r0.cardId; state.view = 'card'; }
      else if (r0.view) { state.view = r0.view; }
      try { history.replaceState({}, '', '/' + hashFor()); } catch (e) {}
    } else {
      applyHash();      /* honour a bookmarked or shared URL before first paint */
    }

    render();

  });

})(window.SAGE = window.SAGE || {});
