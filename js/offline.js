/* Sage — https://sagetarot.app
 * Copyright © 2026 Future Proof Works. All rights reserved.
 * Not licensed for reuse or redistribution. See LICENSE.
 */

/* Sage — offline support.
 *
 * Registers the service worker, asks for persistent storage, and exposes the
 * few things the UI needs to talk about being offline:
 *
 *   SAGE.offline.online()          is there a connection right now
 *   SAGE.offline.status(cb)        everything the settings panel needs, in one object
 *   SAGE.offline.downloadArt(cb)   fetch the whole deck for offline use
 *   SAGE.offline.clearArt(cb)      give that space back
 *   SAGE.offline.onChange(fn)      connection or installability changed
 *   SAGE.offline.standalone()      running as an installed app rather than a tab
 *   SAGE.offline.canInstall()      the browser gave us a prompt we can fire
 *   SAGE.offline.install(cb)       fire it
 *
 * Nothing here is required for the app to work. If service workers are
 * unavailable, every function degrades to a sensible answer and the app behaves
 * exactly as it did before.
 */
(function (S) {
  'use strict';

  var reg = null;
  var listeners = [];
  var deferredInstall = null;   /* set by beforeinstallprompt, where it exists */

  S.offline = {

    /* Installed as an app rather than running in a tab. */
    standalone: function () {
      try {
        return (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
               navigator.standalone === true;
      } catch (e) { return false; }
    },

    /* iPadOS reports itself as a Mac, so touch points are the tell. */
    isIOS: function () {
      var ua = navigator.userAgent || '';
      return /iPad|iPhone|iPod/.test(ua) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    },

    /* Chrome and Edge hand us the install prompt, so those users get a button
       instead of instructions. Safari and Firefox do not, hence the fallbacks
       in the UI. */
    canInstall: function () { return !!deferredInstall; },

    install: function (cb) {
      if (!deferredInstall) { if (cb) cb('unavailable'); return; }
      var d = deferredInstall;
      deferredInstall = null;
      try { d.prompt(); } catch (e) { if (cb) cb('failed'); return; }
      var choice = d.userChoice;
      if (choice && choice.then) {
        choice.then(function (r) { if (cb) cb((r && r.outcome) || 'unknown'); announce(); },
                    function () { if (cb) cb('failed'); });
      } else if (cb) { cb('unknown'); }
    },

    online: function () {
      return (typeof navigator.onLine === 'boolean') ? navigator.onLine : true;
    },

    onChange: function (fn) { listeners.push(fn); },

    /* Every card image for the current deck, using the same chain the app uses
       to render, so the cache holds exactly the files the UI will ask for. */
    artUrls: function () {
      if (!S.CARDS || !S.imgChain) return [];
      var seen = {}, out = [];
      S.CARDS.forEach(function (c) {
        var first = S.imgChain(c, 600)[0];
        /* Local files only. The Wikimedia fallback is another origin and the
           service worker deliberately does not touch it. */
        if (!first || /^https?:/i.test(first)) return;
        var abs = new URL(first, location.origin + '/').pathname;
        if (!seen[abs]) { seen[abs] = 1; out.push(abs); }
      });
      return out;
    },

    status: function (cb) {
      var out = {
        sw: !!reg,
        backend: (S.store && S.store.backend) ? S.store.backend() : 'unknown',
        persisted: null,
        art: 0,
        artTotal: S.offline.artUrls().length,
        standalone: S.offline.standalone(),
        canInstall: S.offline.canInstall(),
        ios: S.offline.isIOS()
      };

      var pending = 2;
      var done = function () { if (!--pending) cb(out); };

      if (navigator.storage && navigator.storage.persisted) {
        navigator.storage.persisted().then(function (p) { out.persisted = p; done(); }, done);
      } else { done(); }

      ask({ type: 'ART_STATUS' }, function (res) {
        if (res) out.art = res.cached || 0;
        done();
      });
    },

    /* onProgress is called with (done, total) as it goes. */
    downloadArt: function (onProgress, cb) {
      var urls = S.offline.artUrls();
      if (!urls.length) { if (cb) cb({ ok: false, reason: 'no-cards' }); return; }
      if (!navigator.serviceWorker || !navigator.serviceWorker.controller) {
        if (cb) cb({ ok: false, reason: 'no-sw' });
        return;
      }
      progressFn = onProgress || null;
      if (S.track) S.track('offline_art_started', { files: urls.length });
      ask({ type: 'CACHE_ART', urls: urls }, function (res) {
        progressFn = null;
        /* Option C was a judgement call: precache the shell, make the 16 MB of
           card art an explicit choice. Nothing has ever said whether anyone
           takes it. */
        if (S.track) S.track('offline_art_downloaded', {
          ok: !!(res && res.ok),
          files: urls.length
        });
        if (cb) cb(res || { ok: false, reason: 'no-reply' });
      });
    },

    clearArt: function (cb) {
      if (S.track) S.track('offline_art_cleared');
      ask({ type: 'CLEAR_ART' }, cb);
    }
  };

  /* ---------------- talking to the worker ---------------- */

  var progressFn = null;

  function ask(msg, cb) {
    if (!navigator.serviceWorker || !navigator.serviceWorker.controller) { if (cb) cb(null); return; }
    var ch = new MessageChannel();
    var answered = false;
    ch.port1.onmessage = function (e) { answered = true; if (cb) cb(e.data); };
    try { navigator.serviceWorker.controller.postMessage(msg, [ch.port2]); }
    catch (err) { if (cb) cb(null); return; }
    /* A worker that never replies must not hang the UI. */
    setTimeout(function () { if (!answered && cb) cb(null); }, 60000);
  }

  if (navigator.serviceWorker) {
    navigator.serviceWorker.addEventListener('message', function (e) {
      var d = e.data || {};
      if (d.type === 'CACHE_ART_PROGRESS' && progressFn) progressFn(d.done, d.total);
    });
  }

  /* ---------------- connection state ---------------- */

  function announce() {
    var on = S.offline.online();
    listeners.forEach(function (fn) {
      try { fn(on); } catch (e) { console.error('Sage: offline listener failed.', e); }
    });
  }
  window.addEventListener('online', announce);
  window.addEventListener('offline', announce);

  /* Chrome fires this when the app becomes installable, which can be after the
     settings panel has already drawn. Stash it and repaint. */
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    deferredInstall = e;
    announce();
  });
  window.addEventListener('appinstalled', function () {
    deferredInstall = null;
    /* Fires however it was installed, including from the browser's own menu
       rather than our button, which the install() callback would miss. */
    if (S.track) S.track('app_installed', { standalone: S.offline.standalone() });
    announce();
  });

  /* ---------------- persistent storage ----------------
     Asked once, after the first real interaction rather than on load. Browsers
     weigh engagement when deciding, so asking immediately tends to get a no.
     A denial is not a failure: it only means eviction is possible under
     pressure, which is exactly what Drive sync is for later. */

  var asked = false;
  function askPersist() {
    if (asked) return;
    asked = true;
    ['pointerdown', 'keydown'].forEach(function (ev) {
      document.removeEventListener(ev, askPersist);
    });
    if (!navigator.storage || !navigator.storage.persist) return;
    navigator.storage.persisted().then(function (already) {
      if (already) return;
      navigator.storage.persist().then(function (granted) {
        if (!granted) console.info('Sage: persistent storage not granted; data may be evicted under storage pressure.');
      });
    });
  }
  ['pointerdown', 'keydown'].forEach(function (ev) {
    document.addEventListener(ev, askPersist, { once: true, passive: true });
  });

  /* ---------------- update prompt ----------------
     A service worker normally waits until every tab is closed before taking
     over, which is how people end up staring at an old build wondering why
     their deploy did nothing. This offers the reload instead of forcing it. */

  function offerUpdate(worker) {
    if (document.querySelector('.sage-update-bar')) return;
    var bar = document.createElement('div');
    /* .notice carries the colour and layout now, from theme tokens, so this
       adapts to light and dark instead of being a hardcoded #2b2f42 that
       disappeared into the dark theme's own surfaces. The class name stays for
       the querySelector guard above and for the tests. */
    bar.className = 'sage-update-bar notice notice--info notice--bar';
    bar.setAttribute('role', 'status');
    bar.innerHTML =
      '<span class="notice-msg">A new version of Sage is ready.</span>' +
      '<span class="notice-act">' +
      '<button type="button" class="primary" data-act="reload">Reload</button>' +
      '<button type="button" data-act="later">Later</button>' +
      '</span>';

    bar.addEventListener('click', function (e) {
      var b = e.target.closest('[data-act]');
      if (!b) return;
      var act = b.getAttribute('data-act');
      /* Whether updates actually reach people, or the bar is dismissed on
         reflex and everyone stays on an old build until they close the tab. */
      if (S.track) S.track('update_bar_action', { action: act === 'later' ? 'later' : 'reload' });
      if (act === 'later') { bar.remove(); return; }
      /* Reload once the new worker has actually taken over, otherwise the page
         can come back still controlled by the old one. */
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        location.reload();
      }, { once: true });
      worker.postMessage({ type: 'SKIP_WAITING' });
      bar.remove();
    });

    document.body.appendChild(bar);
  }

  /* ---------------- registration ---------------- */

  var secure = location.protocol === 'https:' || location.hostname === 'localhost';

  if (navigator.serviceWorker && secure) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/sw.js').then(function (r) {
        reg = r;

        if (r.waiting && navigator.serviceWorker.controller) offerUpdate(r.waiting);

        r.addEventListener('updatefound', function () {
          var nw = r.installing;
          if (!nw) return;
          nw.addEventListener('statechange', function () {
            /* installed plus an existing controller means this is an update
               rather than the very first install. */
            if (nw.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(nw);
          });
        });
      }).catch(function (err) {
        console.warn('Sage: service worker did not register.', err);
      });
    });
  }

})(window.SAGE = window.SAGE || {});
