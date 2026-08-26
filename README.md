# Sage

A tarot reading journal for people who read with a physical deck.

**[sagetarot.app](https://sagetarot.app)**

You shuffle and pull the cards yourself. Sage records what you drew, writes a
detailed reading from it, keeps every reading, tells you what keeps recurring
across them, and teaches you the deck as you go.

No account, nothing to install, nothing uploaded. Your readings live in your
browser and never leave it.

---

## Using it

Open [sagetarot.app](https://sagetarot.app) and draw a card. That is the whole
setup. There is no sign-up, no email, no trial, and no server holding your
readings. The site is static files with no back end at all.

### Install it

On a phone, use your browser's **Add to Home Screen**. On a desktop, Chrome and
Edge show an install button in the address bar. Either way you get an app icon,
a window without browser chrome, and (the part that actually matters) better
protection from the browser clearing your data to reclaim space.

### It works offline

After your first visit, Sage is stored in your browser. Everything a reading
needs is already on the device: all 78 cards, both sets of meanings, the seven
spreads, and the whole interpretation engine. Draw, read, write your note and
save it with no connection at all.

Two things to know:

- **Card artwork is not downloaded up front.** The paintings are about 16 MB and
  nobody should pay that on a first visit. Cards you have looked at are kept
  automatically. **Settings → Working offline → Download all artwork** fetches
  the rest in one go, which is worth doing before a flight. Without it, a card
  you have never seen shows its symbol rather than its painting, and everything
  else still works.
- **The AI features need a connection**, because they call a provider. They are
  the only part that does. When you are offline the buttons are disabled with a
  note saying so, and the rest of the reading is unaffected.

**Settings → Working offline** reports the real state on your device: whether the
app is cached, where readings are stored, whether the browser has marked that
data permanent, and how much artwork you have.

### Sharing it

Send the link. Everyone gets updates as they ship, and nobody has to unzip
anything.

Nothing of yours travels with it. Your readings, notes, birth date and API keys
are in your browser, not in the site.

---

## What it does

**New Reading.** Pick one of seven spreads, then click each position and choose
the card you actually drew, with a toggle for reversed. When every position is
filled, Sage writes the reading and saves it.

You can also tag the question by area: work, relationship, money, health or
direction. The built-in engine can't read your question, but knowing the area is
enough to change what each suit is taken to mean: Pentacles is pay and hours in a
work question and who does the washing up in a relationship one. Tagged readings
gain a *Read Against Your Question* section and topic-specific advice.

**Reading for someone else.** A toggle on the New Reading page. Guest readings
are saved so your friend can reread, note and print them, but they're filed
separately and count towards none of your own statistics: not the journal, not
Themes, not your streak, not your draw tallies, not your card accuracy, and your
birth cards are never looked for in them. While it's on, your Journal, Themes and
Your Cards tabs are hidden so nobody wanders into your saved readings. One button
clears every guest reading without touching yours.

**Daily practice.** The home screen shows the last thirty days as a strip of
cards, a running count of consecutive days, and a one-click way to draw today's
card. One card a day teaches interpretation far faster than occasional big spreads.

**Journal.** Every reading, newest first. Reopen one to reread it or add a note
about what actually happened. The reading text regenerates identically each time,
so the same draw always gives the same words.

**How it landed.** Come back to a reading once you know how things went and rate
it *Solid Reading*, *Some Matches* or *Missed the Mark*, with a note on what
actually happened. This is the only part of Sage that measures anything real, and
it feeds everything below.

**Themes.** Needs two or more readings. Finds cards that keep returning across
separate readings, the suit your life is currently being decided in, the suit
that has gone quiet, unusual major-arcana density, and numerological stages you
keep meeting. Once a few readings are rated it also reports your hit rate and,
more usefully, which individual cards you read well and which ones keep catching
you out. Those show up on the card's own page too.

**Library.** All 78 cards with upright and reversed meanings, what to look at in
the picture, element, and astrological attribution. Each card shows how many
times you have drawn it and where. The dot tracks how well you know it:
grey unseen · rose shaky · gold getting there · green solid.

**Your Cards.** Optional, and off until you enter a birth date in Settings.
Two old traditions that tie you to particular cards: your **birth card** (and its
pair, where the arithmetic produces one), your **card for the current year**,
which runs birthday to birthday, and the four cards belonging to your **sun
sign**, one Major Arcana card plus the three decans.

The sign cards aren't invented; they're the deck read backwards. Every card in
this deck carries a Golden Dawn astrological attribution, so each sign owns one
Major and three of the numbered minors. The birth-card arithmetic is a
twentieth-century numerology practice and readers disagree on the
method, so Sage names the variant it uses and shows every step of the working.

None of this makes a reading more accurate, and the app says so on the page.
Only the day, month and year are used. No time, no location, nothing leaves the
browser. If a spread happens to contain one of your cards, the reading adds a
short note.

**Learn.** A plain-English orientation for anyone new to this: how the deck is
put together, what the four suits cover, what reversed actually means (not "the
opposite"), how to choose a spread, and how to read one.

**Study.** Ten-question rounds mixing four formats: name the card from its art,
match a card to its keywords, recall its meaning, name its element. Weighted
toward cards you have actually pulled in readings and cards you have got wrong
before, so it teaches your deck rather than a generic curriculum.

---

## The spreads

| Spread | Cards | For |
|---|---|---|
| Single Card | 1 | Daily practice, one clean question |
| Past · Present · Future | 3 | How it arrived, where it stands, where it's going |
| Celtic Cross | 10 | Full diagnostic |
| The Horseshoe | 7 | Situation → obstacle → guidance → outcome |
| The Relationship | 6 | You, them, the bond, the strain, the trajectory |
| The Crossroads | 5 | A decision: what each option offers and costs |
| Two Paths | 7 | Two roads, three cards down each |

---

## Two voices

Settings has a voice toggle that changes both the generated commentary and the
78 card meanings themselves.

**Plain language** is the default. Everyday words, no assumed knowledge: the
first time a reading mentions the Major Arcana, court cards or a reversed card,
it explains what that means in the same sentence. Elemental pairings say which
element each card is and what it stands for, rather than asserting that "Fire and
Water cancel". Every card also carries a one-line summary, *"A fresh start you
have not taken yet"*, above the fuller meaning.

**Traditional** is the older, more atmospheric register, for when you want the
tarot-book voice.

Readings are composed on the fly from the cards you recorded, so switching the
toggle rewrites everything you have already saved as well as anything new.

---

## How the readings are written

Everything runs locally. The engine composes each reading from:

- the card's upright or reversed meaning, bent by the specific position it landed in
- **elemental dignities** between structurally linked pairs: Fire and Air feed
  each other, Water and Earth nourish each other, Fire and Water cancel, Air and
  Earth resist
- **suit and element balance**, including which element is entirely missing
- **major arcana density**, how much of this is bigger than your daily choices
- **reversal ratio** and where in the spread the reversals fall
- **repeated numbers** read numerologically, court-card density, multiple aces
- a **spine** of the two to four positions that carry that particular spread,
  woven into a synthesis and a short list of concrete actions

The same draw always produces the same reading. It is seeded from the cards
themselves, not randomized.

### Optional: a second voice

Settings takes API keys for **Anthropic, OpenAI and Google**, each with an
editable model name. Keys are stored only in this browser, sent only to the
provider they belong to, and stripped from exported backups.

With one key set, every reading gets a **Deepen with AI** button: one call to
that provider for an original interpretation alongside the built-in one.

With two or more, you nominate a primary and gain a second button: **Convene the
council**. Each provider answers the same prompt *independently*, deliberately
not in sequence, because the first answer would otherwise anchor the rest and
you'd get three variations on one reading instead of three readings. The results
appear as tabs, with a short note above them on where they agreed and where they
actually diverged. That divergence is the point; the summary is instructed not
to smooth it into a consensus.

Costs a few cents per call. Everything else works without any of it.

---

## Your data and privacy

Readings, notes, birth date and API keys are stored in your browser, in
IndexedDB, with a copy kept in local storage as a fallback. They are never
uploaded, there is no account, and no server holds a copy. They survive closing
the app, restarting the machine and going offline, but not clearing site data.

Sage asks the browser to mark that storage permanent, which makes it far less
likely to be cleared automatically to reclaim space. Browsers decide this for
themselves; **Settings → Working offline** tells you the answer on your device.

**Settings → Export backup** writes a `.json` file with everything except the API
keys, which are deliberately stripped. Import restores it, merging or replacing.
Sage nudges you if you have ten or more readings and haven't exported in thirty
days. An export is the only copy that ever leaves your browser, and only because
you asked for it.

Nothing is loaded from a third party. Fonts are served from this domain rather
than Google Fonts, so no request is made to anyone else just to render the page.

Two things can leave the browser, both narrow and both under your control:

**Anonymous usage statistics**, if you allow them. Which views get opened, which
spreads get drawn, whether the AI features get used. No questions, notes, card
names or dates are ever sent. The analytics script is **not loaded at all** until
consent is given, so declining means nothing is requested, not merely that no
cookie is set. Visitors in Europe and the UK are asked before anything loads;
anyone can turn it on or off in **Settings → Privacy**, and the choice is
remembered per device.

**AI readings**, when you press "Deepen with AI" or "Convene the council". That
sends the spread and your question to whichever provider you configured, and only
at the moment you press it.

Everything else runs entirely on your machine: the readings themselves, the 78
card meanings, the interpretation engine, the themes analysis, the study rounds.

---

## Running your own copy

The repo is the whole site. There is no build step, no dependencies and no
server, so a clone is a working copy.

```
git clone <this repo>
cd sage
python -m http.server 8000     # then open http://localhost:8000
```

Opening `index.html` directly off disk mostly works, but browsers restrict some
storage APIs on `file://` pages and service workers do not run there at all, so
the offline behavior cannot be tested that way. Serving the folder over http
avoids both problems.

Two things to know if you are running a copy:

- **`index.html` carries a Google Analytics tag** pointed at the hosted site. It
  only loads after consent, but visits that do consent will land in the same
  statistics. Remove the block if that matters to you.
- **AI features need your own key.** None ship in the repo.

See `images/README.md` to swap in scans of your own deck.

---

## Development

### Checking it still works

- **`tools/test.html`** is the self test. Not published; `tools/` is excluded from
  the deploy. Serve the folder and open it. Verifies deck integrity and spread
  definitions, runs thousands of randomly generated readings through the engine
  in both voices looking for errors, template leaks and thin output, checks that
  plain mode never leaks traditional phrasing and always explains Major Arcana,
  court cards and reversals on first use, and exercises the store: guest
  isolation, tombstoned deletes, settings migration, and that API keys never
  reach an export. Open it after any edit.
- **Settings → Check all 78 images** loads every card image and reports exactly
  which files failed. Worth running after any deploy that touches artwork, since
  Windows ignores filename case and the servers behind Pages do not.

### Publishing

`tools/deploy.ps1` copies the working copy into the published repo and pushes it.
It also computes the service worker's cache version from a hash of every
precached file, so a stale cache cannot survive a deploy and nobody has to
remember to bump anything. `DEPLOY.md` in the published repo has the detail.

### Files

```
index.html              the app
sw.js                   service worker: offline shell and card artwork caching
manifest.webmanifest    install metadata

css/styles.css          all styling
css/theme.css           light and dark palettes
css/fonts.css           self-hosted webfaces
css/fonts/              Cormorant Garamond and Inter, woff2

js/cards.js             major arcana, traditional voice
js/cards-minor.js       wands and cups, traditional voice
js/cards-minor2.js      swords and pentacles, traditional voice
js/cards-plain.js       major arcana, plain language + summaries
js/cards-plain2.js      wands and cups, plain language
js/cards-plain3.js      swords and pentacles, plain language
js/spreads.js           the seven spreads and their position meanings
js/topics.js            what each suit means within each area of life
js/decks.js             deck registry and per-deck filename rules
js/yourcards.js         birth, year and sun-sign card arithmetic
js/learn.js             the Learn page content
js/engine.js            reading composition and cross-reading themes
js/storage.js           IndexedDB store, migrations, export and import
js/offline.js           service worker registration, offline state, artwork download
js/consent.js           analytics consent banner and preference
js/theme-toggle.js      light and dark switching
js/ai.js                provider calls and the council
js/app.js               views and interaction

cards/                  one static page per card, for search results
images/                 card artwork, drop your own scans here
icon/                   favicons and app icons
tools/                  developer scaffolding, never published
```

---

Artwork: Rider–Waite–Smith, Pamela Colman Smith, 1909. Public domain in the
United States and the United Kingdom.
