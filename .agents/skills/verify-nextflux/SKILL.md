---
name: verify-nextflux
description: Verify a Nextflux change by running the app the way a user does. Use before claiming a UI, service-worker, settings, or backup change works, and whenever a diff touches src/components, src/services, src/stores, src/pages, or src/sw.js.
---

# Verify Nextflux

Nextflux is a React + Vite PWA that reads a Miniflux server. Verify a change by driving the
real app, not by reading the diff. There are two tiers: a credential-free gate that always
runs, and an authenticated browser pass that needs a Miniflux account.

## Tier 1 - credential-free gate (always run, show the output)

```bash
npm ci
npm test          # node --test
npm run lint      # eslint .
npm run build     # vite build, emits dist/sw.js
```

Node 22 is required (`.node-version`); CI uses 22. All four must pass. A change that only
passes `npm test` is not verified.

Also confirm the service worker was emitted: `ls dist/sw.js`. The PWA uses `injectManifest`
with `src/sw.js` as the source, so a broken `src/sw.js` fails the build rather than shipping
silently.

## Tier 2 - authenticated browser pass (needs a Miniflux account)

The app has no environment-variable config. `import.meta.env` is not used anywhere in `src/`;
the server URL and credentials are typed into the login form and kept in `localStorage` under
`accounts:v1` (`src/stores/authStore.js:31`). So the credentials must come from the user at
run time.

**Never hardcode, log, or commit a Miniflux URL, API token, VAPID key, or GitHub token.** If
the user has not supplied them, stop and ask. Do not invent a token and do not reuse one from
shell history, dotfiles, or another project.

When credentials are available:

```bash
npm run dev -- --port 5173 --strictPort
```

Then drive the app with Playwright. System `python3` has no `playwright` module; use `uv` (check with `command -v uv`, install
from https://docs.astral.sh/uv/ if missing):

```bash
uv run --with playwright python3 your_script.py
```

Use the Chromium binary at `${CHROME_PATH:-$HOME/.cache/ms-playwright/chromium-1228/chrome-linux64/chrome}`.
The machine's `google-chrome` shim is broken, so pass `executable_path` explicitly rather than
letting Playwright pick a default. If the cached build is missing, fetch one with
`uv run --with playwright python3 -c "from playwright.sync_api import sync_playwright; sync_playwright().start().chromium.launch()"`
or set `CHROME_PATH` to any usable Chromium. Launch with
`--no-sandbox` and a 1440x900 viewport.

Force the `en-US` locale before driving: the UI text is localized (`react-i18next` with
`i18next-browser-languagedetector`), and every label below is the English string. Add an init
script so it applies on every navigation:

```python
page.add_init_script("try { localStorage.setItem('i18nextLng', 'en-US') } catch (e) {}")
```

Login flow (`src/pages/LoginPage.jsx`):

1. Go to `/login`.
2. Fill `#serverUrl` with the Miniflux server URL.
3. Pick the auth type that matches the credentials:
   - **Basic auth (username + password)**: this is the default form - do nothing. Fill
     `#username` and `#password`, then submit.
   - **API token**: click the "Token Auth" button first - it is a full-width secondary button
     below the form (`t("auth.tokenAuth")`), not a tab. The form then swaps to `#token`; fill it.
4. Submit with "Login" (`t("common.login")`).
5. Wait for the feed list, then open the account menu by clicking the element whose text is
   the server URL (the exact host depends on the account).
6. Click the "Settings" menu item.

## What to check per change

Settings tabs are defined in `src/components/Settings/Settings.jsx` - `general`, `appearance`,
`readability`, `ai`, `backup` (labelled "Data", `settings.backup.title`), `shortcuts`, `about`.
Open Settings, select the tab, screenshot the panel, and state what you saw.

- **Data tab** (`src/components/Settings/Backup.jsx`): subscription backup, settings backup,
  and GitHub backup (`src/components/Settings/GitHubBackup.jsx`, merged in PR #7 and hardened
  in PR #14). For a change to any of these, run the affected operation with disposable data
  (export, then restore or inspect the produced file) and report its result, not only the
  rendered panel. The GitHub card needs a real token and repository, so record it as
  "not checked" when those are unavailable rather than reporting a failure.
- **Service worker / push**: confirm `dist/sw.js` exists after build. If the diff adds push or
  notification code, check that nothing awaits `navigator.serviceWorker.ready` unconditionally -
  it never settles when no worker is registered, so the call must check `getRegistration()`
  first and return early.
- **Backend `functions/`**: only exists on the web-push branches, not at `main`. When verifying
  those branches, `functions/` is Cloudflare Pages Functions; there is no local dev server for
  it, so exercise it through the deployed endpoint or with `node --test` in that directory.
- **Any new `t("...")` key**: confirm it exists in all four locales (`en-US`, `zh-CN`, `fr-FR`,
  `tr-TR`). A missing key renders the raw key string.

## Known failure to watch for

Base UI parts must live inside their Root. A `FieldLabel` or `FieldDescription` rendered
outside `Field.Root` crashes the entire route with
`Base UI: FieldRootContext is missing. Field parts must be placed within <Field.Root>.`
Lint and build both pass. If a settings page shows that error, look for a label that escaped
its field wrapper; horizontal checkbox rows use `Field orientation="horizontal"` plus
`FieldContent`.

## Evidence

Save screenshots to a temp directory (for example `/tmp/verify-<change>/`) and report the
paths. Report what you observed, including what you could not check. If the authenticated
pass was skipped for lack of credentials, say so explicitly - do not imply it ran.
