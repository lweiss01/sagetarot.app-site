/* Sage — https://sagetarot.app
 * Copyright © 2026 Future Proof Works. All rights reserved.
 * Not licensed for reuse or redistribution. See LICENSE.
 */

/* Sage — what changed, and when.
 *
 * Bundled with the build rather than fetched, so it works offline, adds no
 * request, needs nothing on a server, and cannot drift from the code it
 * describes: the notes ship in the same commit as the feature.
 *
 * WHY THIS IS NOT sw.js VERSION. That one is a hash of every precached file,
 * computed by tools/deploy.ps1, and it changes when a typo is fixed. It answers
 * "is this build different", which is the right question for a cache and the
 * wrong one for a person. The version below is bumped by hand, on purpose, when
 * there is something worth saying.
 *
 * THE NUMBERING. Semver, with the digits meaning something specific here:
 *
 *   MAJOR  what the app fundamentally is has changed. The offline and
 *          installable rework was one of these. Expect years between them
 *   MINOR  a feature someone can now use that they could not before
 *   PATCH  fixes and copy only. Nothing new to learn
 *
 * A release with nothing for a person to notice does not need a number bump at
 * all: sw.js VERSION already moves on its own and will ship the fix.
 *
 * "Any string that sorts sensibly" was the earlier note here and it invited a
 * date-shaped version, which sat next to the date field and read like a bug:
 * 2026.08.1 dated 2026-08-29 looks like something has gone wrong even though
 * both are correct. Two different things should not look like the same thing
 * twice.
 *
 * TO SHIP A RELEASE: unshift a new entry onto S.RELEASES. Newest first.
 *
 *   version   MAJOR.MINOR.PATCH, bumped by hand. See the scheme below
 *   date      ISO, shown in the What's new list
 *   notable   true puts a dismissible card in front of people once. Use it
 *             sparingly: a fix nobody noticed was broken does not earn one,
 *             and a card that fires every deploy gets dismissed on reflex
 *   headline  a few words, the thing itself
 *   body      one or two sentences. What it is and where to find it
 *   link      optional hash route straight to the feature, since most of
 *             these live in a corner of Settings or the deck
 *   linkLabel the button
 *
 * The card only ever appears AFTER the reload. The update bar says a new
 * version is ready, the reader reloads, and this file — from the new build —
 * announces itself. Announcing before the reload would describe features that
 * are not loaded yet, so the ordering is deliberate and not a bug to fix.
 */
(function (S) {
  'use strict';

  S.RELEASES = [
    {
      version: '2.4.0',
      date: '2026-09-14',
      notable: true,
      headline: 'Mark a line and keep it',
      body: 'Select any line in a reading and send it to your notes as a quote, with the card or ' +
            'section it came from attached. Write what you make of it underneath. Marked lines are ' +
            'saved with the reading, they travel in a backup, and like everything else in Sage they ' +
            'stay on your device.',
      link: '#/journal',
      linkLabel: 'Open your journal'
    },
    {
      version: '2.3.0',
      date: '2026-09-04',
      notable: true,
      headline: 'Themes reads more of your journal',
      body: 'The Themes page now looks at which part of the deck your reversals land in, names a card ' +
            'that has come up the same way up every time you have met it, counts a repeated stage across ' +
            'separate readings rather than inside one spread, and says how much of a quiet suit you have ' +
            'ever met. Each note measures against your own journal, so nothing fires just because a ' +
            'threshold was set for someone else.',
      link: '#/journal/themes',
      linkLabel: 'Open Themes'
    },
    {
      version: '2.2.0',
      date: '2026-08-30',
      notable: false,
      headline: 'Study progress, and a clearer Learn section',
      body: 'The Study page now shows how many questions you have got right and wrong, your ' +
            'accuracy, and how much of the deck you have been quizzed on. ' +
            'Getting the most out of Sage has its own tab rather than sitting ' +
            'at the end of a long essay, and the contents links on Learn now jump to the section ' +
            'they name instead of the Read page.',
      link: '#/learn/study',
      linkLabel: 'Open Study'
    },
    {
      version: '2.1.0',
      date: '2026-08-29',
      notable: true,
      headline: 'Write your own card meanings',
      body: 'Every card now has room for what it means to you, kept alongside the built-in ' +
            'meaning rather than replacing it. Add one from any card in a reading, or from the ' +
            'card\'s own page in the deck.',
      link: '#/deck/library',
      linkLabel: 'Open the deck'
    }
  ];

  S.latestRelease = function () { return S.RELEASES[0] || null; };

  /* True when this reader has not acknowledged the current release. Drives both
     the badge in Settings and, for a notable release, the card. */
  S.releaseUnseen = function () {
    var r = S.latestRelease();
    if (!r || !S.store || !S.store.isReady()) return false;
    return S.store.settings().seenRelease !== r.version;
  };

})(window.SAGE = window.SAGE || {});
