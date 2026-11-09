/* Sage — https://sagetarot.app
 * Copyright © 2026 Future Proof Works. All rights reserved.
 * Not licensed for reuse or redistribution. See LICENSE.
 */

/* Sage — persistence. IndexedDB backed, with JSON export/import as a backup path.
 *
 * Why an in-memory copy sits in front of IndexedDB:
 * IndexedDB is asynchronous and every caller here expects a synchronous answer
 * (S.store.readings() returns an array, not a promise). So the whole store is
 * read into memory once at boot, every read is served from that copy, and
 * writes update memory immediately and persist in the background. The public
 * API is unchanged from the localStorage version, which is why nothing outside
 * this file had to be rewritten.
 *
 * The one thing callers must respect: nothing may read the store until
 * hydration finishes. S.store.ready(fn) is the gate, and app.js boots inside it.
 *
 * localStorage is still written to as a mirror. It is the rollback path and the
 * fallback when IndexedDB is unavailable (private windows, disabled storage).
 * It is capped around 5 MB, so a mirror write that fails is not an error worth
 * showing as long as the IndexedDB write succeeded.
 */
(function (S) {
  'use strict';

  var K_READINGS = 'sage.readings.v1';
  var K_SETTINGS = 'sage.settings.v1';
  var K_STUDY    = 'sage.study.v1';
  var K_MEANINGS = 'sage.meanings.v1';
  var K_QUOTES   = 'sage.quotes.v1';
  var K_BACKUP   = 'sage.backup.pre-idb.v1';   /* untouched snapshot, taken once */

  var DB_NAME = 'sage', DB_VERSION = 1, DB_STORE = 'kv';

  var mem      = {};      /* the live copy every read is served from */
  var db       = null;    /* IndexedDB handle, or null when unavailable */
  var idbOK    = false;
  var hydrated = false;
  var waiting  = [];
  var dirty    = {};
  var flushT   = null;

  var drawCache = null;   /* memoised draw tally; cleared whenever readings change */

  /* ---------------- localStorage, the mirror and the fallback ---------------- */

  function lsGet(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }
  function lsSet(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); return true; }
    catch (e) { return false; }
  }

  /* Probed once, synchronously. Settings shows a warning when nothing can
     persist, which is what someone opening index.html straight off disk hits. */
  var lsOK = (function () {
    try { localStorage.setItem('sage.test', '1'); localStorage.removeItem('sage.test'); return true; }
    catch (e) { return false; }
  })();

  var idbPresent = (function () {
    try { return typeof indexedDB !== 'undefined' && !!indexedDB; }
    catch (e) { return false; }
  })();

  /* ---------------- IndexedDB ---------------- */

  function idbOpen(done) {
    var req;
    try { req = indexedDB.open(DB_NAME, DB_VERSION); }
    catch (e) { return done(null); }
    if (!req) return done(null);

    req.onupgradeneeded = function () {
      var d = req.result;
      if (!d.objectStoreNames.contains(DB_STORE)) d.createObjectStore(DB_STORE);
    };
    req.onsuccess = function () { done(req.result); };
    req.onerror   = function () { done(null); };
    req.onblocked = function () { done(null); };
  }

  function idbGetAll(keys, done) {
    var out = {}, left = keys.length;
    if (!left) return done(out);
    var tx;
    try { tx = db.transaction(DB_STORE, 'readonly'); }
    catch (e) { return done(null); }
    var os = tx.objectStore(DB_STORE);
    keys.forEach(function (k) {
      var r = os.get(k);
      r.onsuccess = function () { out[k] = r.result; if (!--left) done(out); };
      r.onerror   = function () { out[k] = undefined; if (!--left) done(out); };
    });
  }

  function idbPut(pairs, done) {
    var tx;
    try { tx = db.transaction(DB_STORE, 'readwrite'); }
    catch (e) { return done(false, e); }
    var os = tx.objectStore(DB_STORE), err = null;
    Object.keys(pairs).forEach(function (k) {
      try { os.put(pairs[k], k); } catch (e) { err = e; }
    });
    tx.oncomplete = function () { done(!err, err); };
    tx.onerror    = function () { done(false, tx.error); };
    tx.onabort    = function () { done(false, tx.error); };
  }

  /* ---------------- save failures are shown, not swallowed ----------------
     The old code caught a quota exception, logged a warning and returned false,
     and no caller ever checked the return value. Someone whose storage filled
     up lost readings silently. This says so instead. Styling is inline so the
     message cannot itself be broken by a missing stylesheet. */

  var errShown = false;
  function saveFailed(e) {
    console.error('Sage: could not save.', e);
    /* This bar is what principle 7 exists for, and until now it could fire in
       the wild without anyone ever knowing. No detail beyond which backend was
       in use: the error text can carry a quota figure, and that is closer to
       device fingerprinting than anything else here sends. */
    if (S.track) S.track('save_failed', { backend: idbOK ? 'indexeddb' : 'localstorage' });
    if (errShown || typeof document === 'undefined' || !document.body) return;
    errShown = true;
    var bar = document.createElement('div');
    bar.setAttribute('role', 'alert');
    bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:9999;' +
      'background:#7a1f1f;color:#fff;padding:12px 16px;font:14px/1.4 system-ui,sans-serif;' +
      'display:flex;gap:12px;align-items:center;justify-content:center;flex-wrap:wrap;';
    bar.innerHTML =
      '<span>Sage could not save your last change. Your existing readings are safe. ' +
      'Export a backup from Settings, then free up space in this browser.</span>' +
      '<button type="button" style="background:#fff;color:#7a1f1f;border:0;border-radius:4px;' +
      'padding:6px 12px;font:inherit;font-weight:600;cursor:pointer;">Dismiss</button>';
    bar.querySelector('button').onclick = function () {
      bar.remove(); errShown = false;
    };
    document.body.appendChild(bar);
  }

  /* ---------------- read and write through the memory copy ---------------- */

  function get(key, fallback) {
    var v = mem[key];
    return (v === undefined || v === null) ? fallback : v;
  }

  function set(key, val) {
    /* Refuse to persist before hydration has finished.

       settings() applies its defaults and writes them back on read. Called
       before the store has loaded, get() returns an empty object, the defaults
       are applied to nothing, and that empty result is written straight over
       whatever the user actually had. That is how a set of API keys was lost.

       Nothing legitimate writes this early: app.js boots inside ready(). A read
       before then is a bug in the caller, and refusing the write makes it a
       visible one rather than a destructive one. */
    if (!hydrated) {
      console.warn('Sage: refusing to write "' + key + '" before the store finished loading. ' +
        'Wrap the caller in SAGE.store.ready().');
      return false;
    }

    mem[key] = val;

    /* localStorage is written synchronously, so a save is durable the instant
       this returns, exactly as it was before IndexedDB. That matters: someone
       can save a reading and close the tab in the same breath, and an async
       write would still be in flight when the page is torn down.
       A quota failure here is only fatal when there is no IndexedDB to fall
       back on, because IndexedDB holds the authoritative copy. */
    var mirrored = lsSet(key, val);

    dirty[key] = true;
    /* Coalesce: a burst of writes in one interaction becomes one transaction. */
    if (!flushT) flushT = setTimeout(flush, 0);

    if (!idbOK && !mirrored) saveFailed(new Error('localStorage write failed (quota)'));
    return true;
  }

  function flush() {
    flushT = null;
    var keys = Object.keys(dirty);
    if (!keys.length) return;
    dirty = {};

    /* Without IndexedDB, set() has already done the only write there is. */
    if (!idbOK) return;

    var pairs = {};
    keys.forEach(function (k) { pairs[k] = mem[k]; });
    idbPut(pairs, function (ok, err) { if (!ok) saveFailed(err); });
  }

  /* ---------------- other tabs ----------------
     Serving reads from memory has one consequence worth handling: a second tab
     holds its own copy, taken when it booted. Without this, saving in tab B
     writes B's stale array over everything tab A has done since, and the reading
     is gone with no error. The localStorage version never had this problem,
     because every read went back to disk.

     A storage event fires in every OTHER tab whenever this origin writes, which
     is why set() writes localStorage synchronously. Union rather than replace:
     the other tab may hold records this one has never seen, and the reverse.
     Same rule as hydration, and the same rule the sync merge will use. */
  function adopt(e) {
    if (!e.key || e.newValue === null) return;
    var incoming;
    try { incoming = JSON.parse(e.newValue); } catch (err) { return; }

    if (e.key === K_READINGS) {
      mem[K_READINGS] = unionById(mem[K_READINGS], incoming);
      drawCache = null;
    } else if (e.key === K_MEANINGS) {
      /* Same union rule as readings: the other tab may hold a meaning this one
         has never seen, and the reverse. */
      mem[K_MEANINGS] = unionById(mem[K_MEANINGS], incoming);
    } else if (e.key === K_QUOTES) {
      /* Same union rule again. Quotes are per-record, so a line marked in the
         other tab and a line marked in this one both survive. */
      mem[K_QUOTES] = unionById(mem[K_QUOTES], incoming);
    } else if (e.key === K_SETTINGS || e.key === K_STUDY) {
      mem[e.key] = incoming;
    } else {
      return;
    }

    /* So a UI can repaint if it wants to. Nothing is required to listen. */
    try {
      window.dispatchEvent(new CustomEvent('sage:store-changed', { detail: { key: e.key } }));
    } catch (err) {}
  }
  if (typeof window !== 'undefined') window.addEventListener('storage', adopt);

  /* Persist anything outstanding before the tab goes away. */
  function flushNow() {
    if (flushT) { clearTimeout(flushT); flushT = null; }
    flush();
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', flushNow);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') flushNow();
    });
  }

  /* ---------------- hydration ---------------- */

  function finishHydrate() {
    hydrated = true;
    /* Only now is it known whether anything can actually be persisted. Memory
       alone always works, but it dies with the tab, so that does not count. */
    S.store.available = idbOK || lsOK;
    var q = waiting; waiting = [];
    q.forEach(function (fn) {
      try { fn(); } catch (e) { console.error('Sage: boot callback failed.', e); }
    });
  }

  function hydrateFromLocalStorage() {
    mem[K_READINGS] = lsGet(K_READINGS, []);
    mem[K_SETTINGS] = lsGet(K_SETTINGS, {});
    mem[K_STUDY]    = lsGet(K_STUDY, { cards: {}, quizzes: 0 });
    mem[K_MEANINGS] = lsGet(K_MEANINGS, []);
    mem[K_QUOTES]   = lsGet(K_QUOTES, []);
  }

  /* Kicked off at the very bottom of this file, not here. When IndexedDB throws
     synchronously (a private window, storage disabled) idbOpen calls back before
     it returns, and hydration would finish while S.store was still undefined. */
  function startHydration() {
    idbOpen(function (handle) {
      if (!handle) {
        /* No IndexedDB. Behave exactly like the old localStorage build. */
        idbOK = false;
        hydrateFromLocalStorage();
        return finishHydrate();
      }
      db = handle; idbOK = true;

      idbGetAll([K_READINGS, K_SETTINGS, K_STUDY, K_MEANINGS, K_QUOTES, K_BACKUP], function (got) {
        if (!got) { idbOK = false; hydrateFromLocalStorage(); return finishHydrate(); }

        var fresh = got[K_READINGS] === undefined &&
                    got[K_SETTINGS] === undefined &&
                    got[K_STUDY]    === undefined;

        if (fresh) {
          /* First run on this build. Take whatever localStorage holds, and keep an
             untouched snapshot of it as the rollback path before anything else
             writes. The snapshot is written once and never overwritten. */
          hydrateFromLocalStorage();
          var seed = {};
          seed[K_READINGS] = mem[K_READINGS];
          seed[K_SETTINGS] = mem[K_SETTINGS];
          seed[K_STUDY]    = mem[K_STUDY];
          seed[K_MEANINGS] = mem[K_MEANINGS];
          seed[K_QUOTES]   = mem[K_QUOTES];
          if (got[K_BACKUP] === undefined) {
            seed[K_BACKUP] = {
              takenAt: new Date().toISOString(),
              note: 'Snapshot of localStorage taken before the IndexedDB migration.',
              readings: mem[K_READINGS],
              settings: mem[K_SETTINGS],
              study: mem[K_STUDY]
            };
          }
          idbPut(seed, function (ok, err) {
            if (!ok) {
              /* Could not establish the IndexedDB copy. Stay on localStorage
                 rather than running with a store we cannot persist. */
              console.warn('Sage: falling back to localStorage.', err);
              idbOK = false;
            }
            finishHydrate();
          });
          return;
        }

        /* Union the two copies rather than trusting IndexedDB alone. A record can
           legitimately exist only in localStorage: written in the moment before a
           tab closed, or written by an older build after a rollback. Higher
           updatedAt wins, and a record with no updatedAt at all loses to one that
           has been through the migration. */
        mem[K_READINGS] = unionById(got[K_READINGS], lsGet(K_READINGS, []));
        mem[K_SETTINGS] = got[K_SETTINGS] !== undefined ? got[K_SETTINGS] : lsGet(K_SETTINGS, {});
        mem[K_STUDY]    = got[K_STUDY]    !== undefined ? got[K_STUDY]    : lsGet(K_STUDY, { cards: {}, quizzes: 0 });
        mem[K_MEANINGS] = unionById(got[K_MEANINGS], lsGet(K_MEANINGS, []));
        mem[K_QUOTES]   = unionById(got[K_QUOTES], lsGet(K_QUOTES, []));
        finishHydrate();
      });
    });
  }

  /* ---------------- tombstones ----------------
     A deleted reading keeps its id and gains deletedAt, so that a delete on one
     device survives a merge with a device that has not seen it yet. Content is
     dropped, because that is what deleting means, and because a tombstone that
     carried its AI text would keep the sync payload large forever. Everything
     that reads the journal filters these out. */

  function live(list) {
    return list.filter(function (r) { return !r.deletedAt; });
  }

  /* A quote tombstone drops the text for the same reason a reading tombstone
     drops its content: deleting means the words go, and a tombstone that kept
     them would keep the sync payload large forever. */
  function quoteTombstone(q, now) {
    return {
      id: q.id, readingId: q.readingId || null, guest: !!q.guest,
      createdAt: q.createdAt, updatedAt: now, deletedAt: now
    };
  }

  S.store = {
    /* Whether a save will outlive the tab. Settings shows a warning when this
       is false, so it has to be answerable synchronously, before hydration has
       finished: callers read it during the first render. Both backends can be
       probed for existence up front, and finishHydrate() replaces this with
       what actually turned out to work. */
    available: lsOK || idbPresent,

    /* True once the store is loaded and safe to read. */
    isReady: function () { return hydrated; },

    /* Run fn once the store is loaded. Runs immediately if it already is. */
    ready: function (fn) {
      if (hydrated) { fn(); return; }
      waiting.push(fn);
    },

    /* Where the data actually lives, for the settings screen to report. */
    backend: function () { return idbOK ? 'indexeddb' : 'localstorage'; },

    /* ---- readings ----
       Guest readings live in the same store but are excluded from everything
       that counts: the journal, themes, draw tallies, streaks and accuracy.
       readings() is therefore *yours*; allReadings() is everything. */
    allReadings: function () {
      var list = live(get(K_READINGS, []));
      list.sort(function (a, b) { return (b.date || '').localeCompare(a.date || ''); });
      return list;
    },
    readings: function () {
      return S.store.allReadings().filter(function (r) { return !r.guest; });
    },
    guestReadings: function () {
      return S.store.allReadings().filter(function (r) { return r.guest; });
    },
    reading: function (id) {
      var all = S.store.allReadings();
      for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
      return null;
    },

    /* Tombstones included. For the sync engine, not for the UI. */
    allRecordsForSync: function () { return get(K_READINGS, []).slice(); },

    clearGuests: function () {
      var now = new Date().toISOString();
      var all = get(K_READINGS, []).map(function (r) {
        if (r.guest && !r.deletedAt) return tombstone(r, now);
        return r;
      });
      set(K_READINGS, all);
      drawCache = null;
    },
    saveReading: function (rec) {
      var all = get(K_READINGS, []);
      rec.updatedAt = new Date().toISOString();
      if (!rec.createdAt) rec.createdAt = rec.date || rec.updatedAt;
      var i = all.findIndex(function (r) { return r.id === rec.id; });
      if (i >= 0) all[i] = rec; else all.push(rec);
      set(K_READINGS, all);
      drawCache = null;
      return rec;
    },
    deleteReading: function (id) {
      var now = new Date().toISOString();
      var all = get(K_READINGS, []).map(function (r) {
        return r.id === id ? tombstone(r, now) : r;
      });
      set(K_READINGS, all);
      /* A quote outliving its reading carries a source label pointing at
         nothing, and would still count towards anything that reads quotes. */
      S.store.deleteQuotesFor(id);
      drawCache = null;
    },

    /* ---- how often each card has actually been drawn ----
       Derived from the saved readings rather than counted up as we go, so it
       cannot drift when a reading is re-saved (a note, an AI pass) and it
       corrects itself when a reading is deleted. */
    drawCounts: function () {
      if (drawCache) return drawCache;
      var counts = {};
      S.store.readings().forEach(function (r) {
        (r.draws || []).forEach(function (d) {
          counts[d.cardId] = (counts[d.cardId] || 0) + 1;
        });
      });
      drawCache = counts;
      return counts;
    },

    /* ---- how each card has fared in readings you rated ----
       For every card: how often it appeared in a reading you later marked as
       landing, versus one you marked as missing. Tells you which cards you
       read well and which you consistently misjudge. */
    cardAccuracy: function () {
      var acc = {};
      S.store.readings().forEach(function (r) {
        var o = r.outcome && r.outcome.rating;
        if (!o || o === 'partly') return;
        (r.draws || []).forEach(function (d) {
          var c = acc[d.cardId] || (acc[d.cardId] = { landed: 0, missed: 0 });
          if (o === 'landed') c.landed++; else c.missed++;
        });
      });
      return acc;
    },

    ratedReadings: function () {
      return S.store.readings().filter(function (r) { return r.outcome && r.outcome.rating; });
    },

    /* ---- daily practice ----
       One entry per calendar day, keyed YYYY-MM-DD, holding that day's first
       reading. Used for the streak and the thirty-day strip. */
    byDay: function () {
      var days = {};
      S.store.readings().forEach(function (r) {
        var k = S.dayKey(new Date(r.date));
        if (!days[k] || r.date < days[k].date) days[k] = r;
      });
      return days;
    },

    streak: function () {
      var days = S.store.byDay();
      var d = new Date();
      /* A streak survives today not being done yet — it breaks only once
         yesterday is also missed. */
      if (!days[S.dayKey(d)]) d.setDate(d.getDate() - 1);
      var n = 0;
      while (days[S.dayKey(d)]) { n++; d.setDate(d.getDate() - 1); }
      return n;
    },

    /* ---- study stats ---- per card: { correct, wrong, lastQuizzed } */
    study: function () { return get(K_STUDY, { cards: {}, quizzes: 0 }); },
    cardStat: function (id) {
      var c = S.store.study().cards[id] || {};
      return {
        seen: S.store.drawCounts()[id] || 0,
        correct: c.correct || 0,
        wrong: c.wrong || 0,
        lastQuizzed: c.lastQuizzed || null
      };
    },
    recordQuiz: function (cardId, correct) {
      var st = S.store.study();
      var c = st.cards[cardId] || { correct: 0, wrong: 0, lastQuizzed: null };
      if (correct) c.correct = (c.correct || 0) + 1; else c.wrong = (c.wrong || 0) + 1;
      c.lastQuizzed = new Date().toISOString();
      st.cards[cardId] = c;
      st.quizzes = (st.quizzes || 0) + 1;
      set(K_STUDY, st);
    },

    /* ---- your own card meanings ----
       Additive, never a replacement: the shipped meaning is untouched and the
       engine never learns this exists. Deleting a note gives the original app
       back exactly.

       The id is DERIVED from the card and the orientation, not from S.uid().
       A random id would give the same card two records on two devices, and the
       merge would keep both — so a meaning written on the laptop and edited on
       the phone would come back as two meanings for The Tower with no way to
       tell which is which. Deriving it makes them collide, and last-write-wins
       resolves it the same way it resolves a reading. */

    MEANING_MAX: 2000,

    meaningId: function (cardId, orientation) {
      return 'm:' + cardId + ':' + (orientation || 'any');
    },

    meanings: function () {
      return live(get(K_MEANINGS, []));
    },

    /* Tombstones included. For the sync engine, not for the UI. */
    allMeaningsForSync: function () { return get(K_MEANINGS, []).slice(); },

    meaningCount: function () { return S.store.meanings().length; },

    /* The orientation-specific note wins over the one written for both. */
    meaningFor: function (cardId, reversed) {
      var all = S.store.meanings();
      var want = reversed ? 'reversed' : 'upright';
      var specific = null, any = null;
      all.forEach(function (m) {
        if (m.cardId !== cardId) return;
        if (m.orientation === want) specific = m;
        else if (m.orientation === 'any') any = m;
      });
      return specific || any || null;
    },

    /* Every meaning written for one card, whatever its orientation. */
    meaningsForCard: function (cardId) {
      return S.store.meanings().filter(function (m) { return m.cardId === cardId; });
    },

    /* Empty text writes a tombstone rather than storing an empty string, so
       clearing the box on one device clears it on the other rather than losing
       to the older non-empty record on merge. */
    saveMeaning: function (cardId, orientation, text) {
      orientation = orientation || 'any';
      var id = S.store.meaningId(cardId, orientation);
      var now = new Date().toISOString();
      var body = String(text == null ? '' : text).trim().slice(0, S.store.MEANING_MAX);
      var all = get(K_MEANINGS, []);
      var i = all.findIndex(function (m) { return m.id === id; });

      if (!body) {
        if (i < 0) return null;                       /* nothing to clear */
        all[i] = { id: id, cardId: cardId, orientation: orientation,
                   createdAt: all[i].createdAt || now, updatedAt: now, deletedAt: now };
        set(K_MEANINGS, all);
        return null;
      }

      var rec = {
        id: id, cardId: cardId, orientation: orientation, text: body,
        createdAt: (i >= 0 && all[i].createdAt) || now,
        updatedAt: now, deletedAt: null
      };
      if (i >= 0) all[i] = rec; else all.push(rec);
      set(K_MEANINGS, all);
      return rec;
    },

    deleteMeaning: function (id) {
      var now = new Date().toISOString();
      var all = get(K_MEANINGS, []).map(function (m) {
        if (m.id !== id || m.deletedAt) return m;
        return { id: m.id, cardId: m.cardId, orientation: m.orientation,
                 createdAt: m.createdAt, updatedAt: now, deletedAt: now };
      });
      set(K_MEANINGS, all);
    },

    /* ---- marked lines ----
       A quote is a SNAPSHOT of interpretation text, never a pointer into it.
       engine.js regenerates every reading at render time, so a stored anchor
       (character offset, node path, text match) points at prose that can move:
       the September 4 copy pass changed text inside readings that were already
       saved, and nobody touched those readings. Copying the words is what makes
       a marked line survive a copy fix.

       Unlike a meaning, the id is RANDOM. Two meanings for the same card and
       orientation are one record and must collide; two quotes from the same
       reading are separate records even when the text matches. So this follows
       the readings rule rather than the meanings rule.

       readingId is nullable on purpose. A standalone notebook is expected
       eventually, and allowing null now costs a check in two places, where
       adding it later would mean touching every stored record. Nothing writes
       a null yet. */

    QUOTE_MAX: 600,
    QUOTES_PER_READING: 20,

    quoteId: function () {
      /* S.uid() is 'r'-prefixed for readings. Same entropy, marked as a quote. */
      return 'q' + S.uid().slice(1);
    },

    /* Yours only. Tombstones and guest quotes are both out, which is the same
       guarantee readings() gives, and it holds without resolving the reading:
       guest is snapshotted on the record at capture. */
    quotes: function () {
      return live(get(K_QUOTES, [])).filter(function (q) { return !q.guest; });
    },

    /* Guest quotes included. What a reading view renders, since a guest reading
       shows its own marked lines. */
    allQuotes: function () { return live(get(K_QUOTES, [])); },

    /* Tombstones included. For the sync engine, not for the UI. */
    allQuotesForSync: function () { return get(K_QUOTES, []).slice(); },

    quoteCount: function () { return S.store.quotes().length; },

    /* Oldest first: they are read in the order they were marked. */
    quotesFor: function (readingId) {
      return S.store.allQuotes().filter(function (q) {
        return q.readingId === readingId;
      }).sort(function (a, b) {
        return (a.createdAt || '').localeCompare(b.createdAt || '');
      });
    },

    /* opts: { cardId, reversed, guest }. Returns the record, or null when there
       is nothing to store or the reading is already at its cap. */
    saveQuote: function (readingId, text, src, srcLabel, opts) {
      opts = opts || {};

      /* One line, whatever was selected. A selection can span paragraphs, and
         the card shows it as a quote rather than as a fragment of layout. */
      var body = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
      if (!body) return null;
      if (body.length > S.store.QUOTE_MAX) {
        body = body.slice(0, S.store.QUOTE_MAX) + '\u2026';
      }

      if (readingId && S.store.quotesFor(readingId).length >= S.store.QUOTES_PER_READING) {
        return null;
      }

      var now = new Date().toISOString();
      var rec = {
        id: S.store.quoteId(),
        readingId: readingId || null,
        text: body,
        src: src || null,
        srcLabel: srcLabel || null,
        cardId: opts.cardId || null,
        reversed: typeof opts.reversed === 'boolean' ? opts.reversed : null,
        guest: !!opts.guest,
        createdAt: now, updatedAt: now, deletedAt: null
      };

      var all = get(K_QUOTES, []);
      all.push(rec);
      set(K_QUOTES, all);
      return rec;
    },

    deleteQuote: function (id) {
      var now = new Date().toISOString();
      var all = get(K_QUOTES, []).map(function (q) {
        return (q.id === id && !q.deletedAt) ? quoteTombstone(q, now) : q;
      });
      set(K_QUOTES, all);
    },

    /* Called when a reading is deleted. Silent: the reader is deleting the
       reading, not being asked about its marked lines. */
    deleteQuotesFor: function (readingId) {
      if (!readingId) return;
      var now = new Date().toISOString();
      var touched = false;
      var all = get(K_QUOTES, []).map(function (q) {
        if (q.readingId !== readingId || q.deletedAt) return q;
        touched = true;
        return quoteTombstone(q, now);
      });
      if (touched) set(K_QUOTES, all);
    },

    /* ---- settings ---- */
    settings: function () {
      var s = get(K_SETTINGS, {});
      var dirtyS = false;

      /* The 78 card images now ship in images/, so local is the sensible
         default — it works offline and needs nothing from the network. It falls
         back to Wikimedia per-image if a file is missing. Anyone still carrying
         the old Wikimedia default is moved across once; choosing Wikimedia
         deliberately after that sticks. */
      if (!s.imageSource) { s.imageSource = 'local'; dirtyS = true; }
      if (!s.imgDefaultV2) {
        if (s.imageSource === 'commons') s.imageSource = 'local';
        s.imgDefaultV2 = true;
        dirtyS = true;
      }

      if (!s.voice) s.voice = 'plain';      // 'plain' | 'trad'
      if (!s.deck) s.deck = 'rws';          // id from SAGE.DECKS

      /* AI keys used to be a single Anthropic key; they are per-provider now. */
      if (!s.ai) s.ai = {};
      if (s.apiKey) {
        s.ai.anthropic = s.ai.anthropic || {};
        if (!s.ai.anthropic.key) s.ai.anthropic.key = s.apiKey;
        delete s.apiKey;
        set(K_SETTINGS, s);
      }
      if (!s.ai.primary) s.ai.primary = 'anthropic';
      if (dirtyS) set(K_SETTINGS, s);
      return s;
    },
    saveSettings: function (s) { set(K_SETTINGS, s); },

    /* ---- first run and backup reminders ---- */

    /* True until the welcome has been dismissed. Someone who has cleared their
       site data looks exactly like a new user, which is the whole reason the
       welcome offers an import as well as a fresh start. */
    isFirstRun: function () {
      var s = S.store.settings();
      return !s.welcomed && !S.store.allReadings().length;
    },
    markWelcomed: function () {
      var s = S.store.settings();
      s.welcomed = new Date().toISOString();
      /* Someone arriving for the first time has nothing to catch up on, so they
         start level with the current release rather than being told what is new
         about an app they have never seen. They will get the next one. */
      if (S.RELEASES && S.RELEASES[0]) s.seenRelease = S.RELEASES[0].version;
      set(K_SETTINGS, s);
    },

    /* Acknowledge the current release. Called both by dismissing the card and
       by opening What's new, because a reader who has just read the notes
       should not still be looking at an unread dot. */
    markReleaseSeen: function () {
      var r = (S.RELEASES && S.RELEASES[0]) ? S.RELEASES[0] : null;
      if (!r) return;
      var s = S.store.settings();
      if (s.seenRelease === r.version) return;
      s.seenRelease = r.version;
      set(K_SETTINGS, s);
    },
    noteExport: function () {
      var s = S.store.settings();
      s.lastExport = new Date().toISOString();
      set(K_SETTINGS, s);
    },

    /* Quiet nudge: enough readings to be worth losing, and nothing exported
       recently. Returns null when there is nothing to say. */
    backupNudge: function () {
      var s = S.store.settings();
      if (s.nudgeOff) return null;
      var n = S.store.readings().length;
      if (n < 10) return null;
      var days = s.lastExport
        ? Math.floor((Date.now() - new Date(s.lastExport).getTime()) / 86400000)
        : null;
      if (days !== null && days < 30) return null;
      return { readings: n, daysSince: days };
    },
    dismissNudge: function () {
      var s = S.store.settings();
      s.nudgeOff = true;
      set(K_SETTINGS, s);
    },

    /* ---- backup ----
       Tombstones are left out. An export is the reader's journal, not the sync
       log, and nobody wants deleted readings back when they restore. */
    exportAll: function () {
      return JSON.stringify({
        app: 'sage', version: 3, exported: new Date().toISOString(),
        readings: live(get(K_READINGS, [])),
        meanings: live(get(K_MEANINGS, [])),
        quotes: live(get(K_QUOTES, [])),
        study: get(K_STUDY, { cards: {}, quizzes: 0 }),
        settings: (function () {
          var s = JSON.parse(JSON.stringify(S.store.settings()));
          delete s.apiKey;
          if (s.ai) Object.keys(s.ai).forEach(function (k) {
            if (s.ai[k] && typeof s.ai[k] === 'object') s.ai[k].key = '';   // never export keys
          });
          return s;
        })()
      }, null, 2);
    },
    importAll: function (json, merge) {
      var data = JSON.parse(json);
      if (data.app !== 'sage') throw new Error('That does not look like a Sage backup file.');
      var incoming = (data.readings || []).map(stamp);

      /* Absent in a version 1 backup, which must keep importing unchanged. */
      var incomingM = (data.meanings || []).filter(function (m) { return m && m.id; });
      /* Absent in versions 1 and 2, same rule. */
      var incomingQ = (data.quotes || []).filter(function (q) { return q && q.id; });

      if (merge) {
        var existing = get(K_READINGS, []);
        var ids = {};
        existing.forEach(function (r) { ids[r.id] = 1; });
        incoming.forEach(function (r) { if (!ids[r.id]) existing.push(r); });
        set(K_READINGS, existing);
        /* Meanings merge by the same rule the sync engine will use, rather than
           first-one-wins: these are edited in place, so the later note is the
           one the reader means to keep. */
        if (incomingM.length) set(K_MEANINGS, unionById(get(K_MEANINGS, []), incomingM));
        /* Union rather than first-one-wins for the same reason: two devices can
           each hold a marked line the other has never seen. */
        if (incomingQ.length) set(K_QUOTES, unionById(get(K_QUOTES, []), incomingQ));
      } else {
        set(K_READINGS, incoming);
        set(K_STUDY, data.study || { cards: {}, quizzes: 0 });
        set(K_MEANINGS, incomingM);
        set(K_QUOTES, incomingQ);
      }

      /* Restore the preferences that travel in a backup — birth date, voice,
         image source. API keys are never in the file and whatever keys are set
         on this machine are left alone. */
      if (data.settings) {
        var liveS = S.store.settings();
        ['birthDate', 'voice', 'imageSource'].forEach(function (k) {
          if (typeof data.settings[k] === 'string' && data.settings[k]) liveS[k] = data.settings[k];
        });
        if (data.settings.ai && data.settings.ai.primary) {
          liveS.ai = liveS.ai || {};
          liveS.ai.primary = data.settings.ai.primary;
        }
        set(K_SETTINGS, liveS);
      }

      drawCache = null;
      return true;
    },
    wipe: function () {
      set(K_READINGS, []);
      set(K_STUDY, { cards: {}, quizzes: 0 });
      set(K_MEANINGS, []);
      set(K_QUOTES, []);
      drawCache = null;
    },

    /* ---- migrations ---- run once at boot; a no-op after that ---- */
    migrate: function () {
      var all = get(K_READINGS, []);
      var changed = false;

      all.forEach(function (r) {
        /* Outcome notes and reading notes used to be two separate boxes asking
           much the same question. They are one box now, so fold any old outcome
           text into the note. */
        if (r.outcome && typeof r.outcome.what === 'string') {
          var extra = r.outcome.what.trim();
          if (extra && (r.note || '').indexOf(extra) < 0) {
            r.note = (r.note || '').trim() ? r.note.trim() + '\n\n' + extra : extra;
          }
          delete r.outcome.what;
          changed = true;
        }

        /* AI readings used to be a single Anthropic string; they are a list of
           runs now, so several providers can each have one. */
        if (typeof r.ai === 'string') {
          if (r.ai.trim()) {
            r.aiRuns = (r.aiRuns || []).concat([{
              provider: 'anthropic', model: '', text: r.ai.trim(), at: r.date
            }]);
          }
          delete r.ai;
          changed = true;
        }

        /* Sync needs to know when a reading last changed, and the old records
           only carried their creation date. Rather than flattening everything
           to that, reconstruct the real last-touched time from the timestamps
           already in the record: when it was rated, and when each AI run ran.
           Every existing reading has at least one of these, so edit ordering
           survives the migration instead of being invented on first sync. */
        if (!r.updatedAt) { r.updatedAt = lastTouched(r); changed = true; }
        if (!r.createdAt) { r.createdAt = r.date || r.updatedAt; changed = true; }
      });

      if (changed) { set(K_READINGS, all); drawCache = null; }
      return changed;
    }
  };

  /* Merge two record lists by id, keeping whichever was touched last. This is a
     deliberately small preview of the sync merge engine: same rule, same
     tie-breaking, so the behaviour is already familiar by the time it matters
     across devices rather than across two local stores. */
  function unionById(a, b) {
    var by = {}, order = [];
    function take(r) {
      if (!r || !r.id) return;
      var cur = by[r.id];
      if (!cur) { by[r.id] = r; order.push(r.id); return; }
      if ((r.updatedAt || '') > (cur.updatedAt || '')) by[r.id] = r;
    }
    (a || []).forEach(take);
    (b || []).forEach(take);
    return order.map(function (id) { return by[id]; });
  }

  /* The most recent moment a record can be shown to have changed. */
  function lastTouched(r) {
    var t = r.date || '';
    if (r.outcome && r.outcome.ratedAt && r.outcome.ratedAt > t) t = r.outcome.ratedAt;
    (r.aiRuns || []).forEach(function (a) { if (a && a.at && a.at > t) t = a.at; });
    return t || new Date().toISOString();
  }

  function stamp(r) {
    if (!r.updatedAt) r.updatedAt = lastTouched(r);
    if (!r.createdAt) r.createdAt = r.date || r.updatedAt;
    return r;
  }

  /* Keep id, dates and the guest flag so ordering and filtering still work;
     drop the content, which is the part deleting is meant to remove. */
  function tombstone(r, now) {
    return {
      id: r.id,
      date: r.date,
      createdAt: r.createdAt || r.date,
      updatedAt: now,
      deletedAt: now,
      guest: !!r.guest
    };
  }

  S.uid = function () {
    return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  };

  /* Local calendar day, not UTC — a reading at 11pm belongs to that evening. */
  S.dayKey = function (d) {
    return d.getFullYear() + '-' +
      ('0' + (d.getMonth() + 1)).slice(-2) + '-' +
      ('0' + d.getDate()).slice(-2);
  };

  startHydration();

})(window.SAGE = window.SAGE || {});
