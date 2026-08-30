/* Sage â€” https://sagetarot.app
 * Copyright Â© 2026 Future Proof Works. All rights reserved.
 * Not licensed for reuse or redistribution. See LICENSE.
 */

/* Sage â€” service worker.
 *
 * Two caches, kept apart on purpose:
 *
 *   SHELL  the app itself. Small, precached on install, replaced wholesale
 *          whenever VERSION changes. Roughly 550 KB.
 *   ART    card images. Large, never precached. Filled either as cards are
 *          drawn, or in one go when someone asks for the deck offline.
 *
 * Bumping VERSION is what ships an update. The old shell cache is deleted on
 * activate, so a stale asset cannot outlive a deploy. ART is deliberately left
 * alone across versions, because the card images never change and re-downloading
 * 16 MB on every deploy would be rude.
 *
 * Cross-origin requests are never touched. The AI providers, and Google
 * Analytics when consented to, always go straight to the network.
 */

var VERSION    = 'c1df1f3d790e';
var SHELL      = 'sage-shell-' + VERSION;
var ART        = 'sage-art-v1';

/* Everything needed to open the app and complete a reading with no network.
   Card art is not here by design: see ART above. */
var SHELL_FILES = [
  '/',
  '/index.html',
  '/manifest.webmanifest',

  '/css/fonts.css',
  '/css/styles.css',
  '/css/theme.css',

  /* Latin only. latin-ext is fetched on demand by the few pages that need it,
     which keeps the install roughly 200 KB lighter for everyone else. */
  '/css/fonts/cormorant-garamond-latin-300-normal.woff2',
  '/css/fonts/cormorant-garamond-latin-400-normal.woff2',
  '/css/fonts/cormorant-garamond-latin-400-italic.woff2',
  '/css/fonts/cormorant-garamond-latin-500-normal.woff2',
  '/css/fonts/cormorant-garamond-latin-600-normal.woff2',
  '/css/fonts/inter-latin-400-normal.woff2',
  '/css/fonts/inter-latin-500-normal.woff2',
  '/css/fonts/inter-latin-600-normal.woff2',

  '/js/theme-toggle.js',
  '/js/consent.js',
  '/js/cards.js',
  '/js/cards-minor.js',
  '/js/cards-minor2.js',
  '/js/cards-plain.js',
  '/js/cards-plain2.js',
  '/js/cards-plain3.js',
  '/js/spreads.js',
  '/js/topics.js',
  '/js/decks.js',
  '/js/yourcards.js',
  '/js/learn.js',
  '/js/engine.js',
  '/js/storage.js',
  '/js/ai.js',
  '/js/release.js',
  '/js/offline.js',
  '/js/app.js',

  '/icon/favicon.svg',
  '/icon/favicon-32.png',
  '/icon/icon-192.png',
  '/icon/icon-512.png',
  '/icon/apple-touch-icon-180.png'
];

/* ---------------- install ---------------- */

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(SHELL).then(function (c) {
      /* addAll is all-or-nothing, so one typo would silently leave the app with
         no offline support at all. Fetch individually and report what failed. */
      return Promise.all(SHELL_FILES.map(function (url) {
        return fetch(new Request(url, { cache: 'reload' }))
          .then(function (res) {
            if (!res.ok) throw new Error(res.status + ' ' + url);
            return c.put(url, res);
          })
          .catch(function (err) { console.warn('Sage SW: could not precache', url, err); });
      }));
    })
  );
});

/* ---------------- activate ---------------- */

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        /* Drop old shells. Keep ART, which is version independent. */
        if (k !== SHELL && k !== ART && k.indexOf('sage-') === 0) return caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

/* ---------------- fetch ---------------- */

function isArt(url) {
  return url.pathname.indexOf('/images/') === 0;
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (err) { return; }

  /* Never touch another origin. AI calls and analytics go straight out. */
  if (url.origin !== self.location.origin) return;

  /* Navigations: try the network so a deploy is picked up promptly, and fall
     back to the cached shell so a deep link still opens with no connection. */
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).catch(function () {
        return caches.match(req).then(function (hit) {
          return hit || caches.match('/index.html') || caches.match('/');
        });
      })
    );
    return;
  }

  /* Card art: cache first, and keep whatever the network returns. */
  if (isArt(url)) {
    e.respondWith(
      caches.match(req).then(function (hit) {
        if (hit) return hit;
        return fetch(req).then(function (res) {
          if (res && res.ok) {
            var copy = res.clone();
            caches.open(ART).then(function (c) { c.put(req, copy); });
          }
          return res;
        });
      })
    );
    return;
  }

  /* Everything else same-origin: cache first, fall back to the network, and
     keep anything new that arrives (latin-ext fonts, card pages). */
  e.respondWith(
    caches.match(req).then(function (hit) {
      if (hit) return hit;
      return fetch(req).then(function (res) {
        if (res && res.ok && res.type === 'basic') {
          var copy = res.clone();
          caches.open(SHELL).then(function (c) { c.put(req, copy); });
        }
        return res;
      });
    })
  );
});

/* ---------------- messages from the page ---------------- */

self.addEventListener('message', function (e) {
  var msg = e.data || {};
  var reply = function (payload) {
    if (e.ports && e.ports[0]) e.ports[0].postMessage(payload);
  };

  /* The page asks for this after the user agrees to update. */
  if (msg.type === 'SKIP_WAITING') { self.skipWaiting(); return; }

  /* Fill the art cache in one go. Reports progress so the UI can show it. */
  if (msg.type === 'CACHE_ART') {
    var urls = msg.urls || [];
    caches.open(ART).then(function (c) {
      var done = 0, failed = 0;
      var next = function (i) {
        if (i >= urls.length) return reply({ ok: failed === 0, done: done, failed: failed, total: urls.length });
        return c.match(urls[i]).then(function (hit) {
          if (hit) { done++; return; }
          return fetch(urls[i], { cache: 'reload' }).then(function (res) {
            if (res && res.ok) { done++; return c.put(urls[i], res); }
            failed++;
          }).catch(function () { failed++; });
        }).then(function () {
          if (e.source && e.source.postMessage) {
            e.source.postMessage({ type: 'CACHE_ART_PROGRESS', done: done, failed: failed, total: urls.length });
          }
          return next(i + 1);
        });
      };
      return next(0);
    });
    return;
  }

  /* How much of the art cache is already here. */
  if (msg.type === 'ART_STATUS') {
    caches.open(ART).then(function (c) { return c.keys(); }).then(function (keys) {
      reply({ cached: keys.length });
    });
    return;
  }

  if (msg.type === 'CLEAR_ART') {
    caches.delete(ART).then(function () { reply({ ok: true }); });
    return;
  }
});
