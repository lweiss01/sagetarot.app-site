# Deploying sagetarot.app

This repo is the published copy of Sage. It is a plain static site — no build
step, no dependencies, no server. GitHub Pages serves the files exactly as they
are committed.

Working copy lives in `D:\Projects\active\sage`. Develop there, publish here.

---

## Publishing an update

Use the script. It lives in the working copy, not here.

```powershell
cd D:\Projects\active\sage
.\tools\deploy.ps1                                  # copy, show what changed, stop
.\tools\deploy.ps1 -Message "Short summary line"     # copy, confirm, commit, push
.\tools\deploy.ps1 -Message "Summary" -Detail "First paragraph.","Second paragraph."
.\tools\deploy.ps1 -Message "Summary" -NoPush        # commit now, push later
```

It always prints the file list and asks before committing, so a bare run is safe.

What it handles that catches people out by hand:

* **Robocopy exits non-zero on success.** It is a bit-field: 1 copied, 2 extras,
  4 mismatched, 8 or above failed. A script that checks for zero calls every
  successful deploy a failure. This one only aborts at 8 and up, and prints the
  robocopy log when it does.
* **`CNAME` and `.nojekyll` only exist here.** Both are checked after the copy,
  and `CNAME` is checked to still read `sagetarot.app`. Losing it detaches the
  custom domain.
* **`-Detail` gives one `-m` per paragraph**, which sidesteps the quoting rules
  below entirely.
* **Robocopy never deletes.** If a folder is newly excluded, the old published
  copy stays live until removed by hand. The script warns when it spots one.

### Doing it by hand

If the script is unavailable:

```powershell
& "$env:SystemRoot\System32\Robocopy.exe" `
  "D:\Projects\active\sage" "D:\Projects\active\sagetarot.app-site" `
  /E /XD ".git" "tools" "rider_waite_tarot" "minimalist_custom_tarot"
```

Then:

```
cd D:\Projects\active\sagetarot.app-site
git add -A
git commit -m "Update"
git push
```

GitHub Pages redeploys within a minute or so.

### What is excluded, and why

| Excluded | Reason |
|---|---|
| `.git` | The working copy's own metadata, if it ever has any |
| `tools` | Developer scaffolding. `deploy.ps1`, deck restyling, card page generation. Nothing a visitor should be able to download |
| `rider_waite_tarot` | Work-in-progress deck |
| `minimalist_custom_tarot` | Work-in-progress deck |

All four are also in `.gitignore`, so they cannot be committed by accident even
if something does bring them across.

### Commit messages in PowerShell

Two rules, both learned the hard way. `-Detail` avoids the first one entirely.

**No double quotes inside a double-quoted argument.** PowerShell ends the string
at the first inner quote and hands the rest to git as filenames, which produces
a wall of `error: pathspec ... did not match any file(s) known to git`. Same goes
for `$`, which PowerShell will try to expand, and backticks, which it treats as
escapes.

**One `-m` per paragraph** rather than embedding line breaks:

```powershell
git commit -m "Short summary line" -m "The longer explanation, as one paragraph." -m "A second paragraph if needed."
```

For anything genuinely long, run `git commit` with no `-m` at all — it opens your
editor and sidesteps the quoting entirely.

---

## The service worker

`sw.js` precaches the app shell, which is what makes Sage work offline. It also
means **a cached file is served from the cache until the worker is replaced**,
and the worker is only replaced when `VERSION` changes.

**You do not have to remember to bump it.** `deploy.ps1` sets `VERSION` to a
SHA-256 hash of every file listed in `SHELL_FILES`, plus `sw.js` itself, before
copying anything:

* Change a precached file, the hash changes, every returning visitor is offered
  the update.
* Change nothing precached (a card page, the sitemap), the hash is identical and
  nobody re-downloads a shell they already have.
* Add a path to `SHELL_FILES` that does not exist and the deploy **stops**,
  because a typo there would silently leave that file uncached forever.

`-NoVersionBump` skips it, which should only ever be needed for debugging.

Changing `VERSION` replaces the shell cache and leaves the card art cache alone,
because card images never change and re-downloading 16 MB on every deploy would
be rude.

After deploying, check **DevTools → Application → Service workers** on the live
site and confirm the status reads activated and running.

---

## What must not be deleted

| File | Why |
|---|---|
| `CNAME` | Contains `sagetarot.app`. Without it the custom domain detaches and the site reverts to the github.io URL. GitHub rewrites this file whenever you change the domain in Settings → Pages. |
| `.nojekyll` | Tells Pages to serve the files as-is rather than running them through Jekyll. Jekyll ignores anything starting with an underscore and slows deploys down. |

---

## First-time setup

Already done, recorded here in case it needs redoing.

**GitHub:** Settings → Pages → Build and deployment → Source: *Deploy from a
branch* → Branch `main`, folder `/ (root)` → Save. Then set Custom domain to
`sagetarot.app`, wait for the DNS check to pass, and tick **Enforce HTTPS**.

**Namecheap** (Domain List → Manage → Advanced DNS). Delete the parking-page
records first, then add:

| Type | Host | Value |
|---|---|---|
| A | @ | 185.199.108.153 |
| A | @ | 185.199.109.153 |
| A | @ | 185.199.110.153 |
| A | @ | 185.199.111.153 |
| CNAME | www | lweiss01.github.io. |

Optional IPv6, same `@` host: `2606:50c0:8000::153`, `2606:50c0:8001::153`,
`2606:50c0:8002::153`, `2606:50c0:8003::153` as AAAA records.

Nameservers on the Domain tab must be **Namecheap BasicDNS**, or the Advanced DNS
records are ignored.

---

## Things that bite

**Deploying by hand instead of with the script.** The manual robocopy does not
recompute the service worker `VERSION`, so returning visitors keep running the
old code while your own hard reload looks perfectly fine. If you do deploy by
hand, change `VERSION` in `sw.js` to anything different first.

**Filename case.** Windows does not care about case; the Linux servers behind
Pages do. An image referenced as `Cups01.jpg` but committed as `cups01.jpg` works
perfectly on your machine and 404s in production. After every deploy that touches
images, open the live site and run **Settings → Check all 78 images**.

**Robocopy never deletes.** Removing a file from the working copy does not remove
it from here, and it stays live. Adding something to `.gitignore` does not
untrack a file that was already committed either — that needs
`git rm -r --cached <path>`.

**`.app` demands HTTPS.** The `.app` top-level domain is on the browser HSTS
preload list, so plain `http://` is refused outright — there is no insecure
fallback. Between attaching the domain and GitHub issuing the certificate the
site will look broken. Usually minutes; allow up to 24 hours before worrying.

**Nothing secret is in here.** API keys, readings, notes and birth date all live
in the visitor's own browser storage, never in these files. The repo can be
public safely.
