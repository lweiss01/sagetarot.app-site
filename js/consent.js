/* Sage — https://sagetarot.app
 * Copyright © 2026 Future Proof Works. All rights reserved.
 * Not licensed for reuse or redistribution. See LICENSE.
 */

/* Sage — analytics consent.
 *
 * gtag.js is not in the page by default. index.html decides the starting
 * position and exposes SAGE_LOAD_GA(), which injects and configures the tag.
 * Nothing is fetched from Google unless and until that runs, so a visitor who
 * declines never sends them a request at all. This file only handles the
 * banner and the stored choice.
 *
 * The banner is shown to visitors whose timezone looks European — the EEA and
 * the UK are where consent is actually required — and the check errs towards
 * showing it. Anyone anywhere can change their mind later in Settings.
 */
(function (S) {
  'use strict';

  var KEY = 'sage.consent';
  var cfg = window.SAGE_CONSENT || { eu: false, stored: null, granted: true };

  function remember(value) {
    try { localStorage.setItem(KEY, value); } catch (e) {}
  }

  /* Shared with the Settings panel. */
  S.consent = {
    required: function () { return !!cfg.eu; },
    granted: function () {
      var stored = null;
      try { stored = localStorage.getItem(KEY); } catch (e) {}
      return stored ? stored === 'granted' : !cfg.eu;
    },
    set: function (granted) {
      remember(granted ? 'granted' : 'denied');

      if (granted) {
        /* Load the tag now rather than on the next page view, so saying yes
           takes effect in this session. Safe to call more than once. */
        if (typeof window.SAGE_LOAD_GA === 'function') window.SAGE_LOAD_GA();
        return;
      }

      /* Declining is usually a no-op: nothing was ever fetched, so there is
         nothing to tell. The exception is someone turning it back off in
         Settings after having allowed it, where the tag is already live. */
      if (typeof window.gtag === 'function') {
        window.gtag('consent', 'update', {
          ad_storage: 'denied',
          ad_user_data: 'denied',
          ad_personalization: 'denied',
          analytics_storage: 'denied'
        });
      }
    }
  };

  /* ---- the banner ---- */

  function dismiss(granted) {
    S.consent.set(granted);
    var bar = document.querySelector('.consent-bar');
    if (bar) bar.remove();
  }

  function show() {
    if (document.querySelector('.consent-bar')) return;

    var bar = document.createElement('div');
    bar.className = 'consent-bar';
    bar.setAttribute('role', 'dialog');
    bar.setAttribute('aria-label', 'Analytics consent');
    bar.innerHTML =
      '<div class="consent-inner">' +
        '<p>Sage keeps your readings on this device and never uploads them. ' +
        'Separately, it can send anonymous usage statistics — which pages get opened, which features get used — ' +
        'to Google Analytics, which sets a cookie. Nothing you have written or drawn is ever included.</p>' +
        '<div class="consent-acts">' +
          '<button class="btn sm" data-consent="yes">Allow</button>' +
          '<button class="btn ghost sm" data-consent="no">No thanks</button>' +
        '</div>' +
      '</div>';

    bar.addEventListener('click', function (e) {
      var b = e.target.closest('[data-consent]');
      if (b) dismiss(b.getAttribute('data-consent') === 'yes');
    });

    document.body.appendChild(bar);
  }

  /* ---------------- events ----------------
     One tracker, reachable from every file, so storage.js and offline.js can
     report what they see without each rolling their own gtag check.

     THE RULE FOR EVERY CALL SITE: counts, enums and booleans only. Never a
     question, a note, a personal card meaning, a guest name or a card id. Those
     are the reader's own words, and sending them here would be sending reading
     content to a third party. `has_topic` rather than the topic itself for the
     same reason: naming the topic would attach "asked about health" to a
     pseudonymous Google id, which is special-category data under GDPR, and
     omitting only health would leak it by absence.

     A no-op until consent has actually loaded gtag, which is most of the time
     in the EU, so no call site needs to check first. */
  S.track = function (name, params) {
    if (typeof window.gtag !== 'function') return;
    try { window.gtag('event', name, params || {}); } catch (e) {}
  };

  /* Buckets, so a length or an age never goes out as a precise number. */
  S.bucket = function (n, edges) {
    for (var i = 0; i < edges.length; i++) if (n <= edges[i]) return String(edges[i]);
    return 'over-' + edges[edges.length - 1];
  };

  /* Only ask where it is required, and only once. */
  if (cfg.eu && !cfg.stored) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', show);
    } else {
      show();
    }
  }

})(window.SAGE = window.SAGE || {});
