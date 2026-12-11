# AGENTS.md

Operational rules for coding agents working on Viewport Mount.

## Project shape

A Chrome extension (Manifest V3) written in plain browser JavaScript. It has **no build step, no package manager and no third-party dependencies**. Every file in the repository root is loaded by the browser as-is.

| File | Role |
| --- | --- |
| `manifest.json` | MV3 manifest: permissions, icons, popup. |
| `background.js` | Service worker. Installs and cleans up the `declarativeNetRequest` session rule that lets preview tabs embed framed pages. |
| `popup.html` / `.css` / `.js` | Toolbar popup: URL input, device selection, open preview, emulate current tab. |
| `preview.html` / `.css` / `.js` | Side-by-side preview tab: iframe per viewport, scaling, scroll sync, drag reorder, DevTools emulation. |
| `presets.js` | `VM_PRESETS`, `VM_DEFAULT_IDS`, `VM_findDevice`. Shared by popup and preview via `window`. |
| `history.js` / `history.css` | Recent-URL dropdown and storage. Shared by popup and preview. |
| `content.js` | Scroll-sync bridge, injected on demand into preview iframes. |
| `icons/` | 16 / 32 / 48 / 128 px icons. |
| `docs/` | Design notes, release plans, handoffs. Not shipped in the extension. |
| `dist/` | Packaged release ZIPs. |

## Code conventions

- Stay in the existing style: plain `<script>` files, IIFE-free top-level code, `window.VM_*` globals for shared scripts, `const $ = (sel) => document.querySelector(sel)` helpers, string-keyed `chrome.storage.local` keys prefixed `vm.`.
- UI text is **Simplified Chinese**. Code comments are Chinese; identifiers are English. Keep it that way in both directions.
- No frameworks, no bundlers, no npm packages. Do not add a build step or a `package.json` unless the task explicitly calls for one.
- Data stays local. Do not add network calls, telemetry, or remote scripts.
- When editing permissions in `manifest.json`, update the permission table in `docs/` notes and explain the need in the commit.

## Storage keys

Keep these key names stable — existing users' saved state depends on them.

| Key | Shape |
| --- | --- |
| `vm.session` | `{ url, devices, scale, sync }` — last preview session. |
| `vm.pending` | `{ url, devices, ts }` — one-shot handoff from popup to preview; consumed if younger than 2 minutes. |
| `vm.prefs` | `{ scale, sync }` — global preview preferences. |
| `vm.customs` | Array of custom devices. |

## How to verify changes

There is no test suite. Verify by loading the extension and exercising the flow:

1. Open `chrome://extensions`, enable Developer mode, click **Load unpacked** and pick the repository root (or click the refresh icon on the extension card after editing files).
2. Test both entry points: the popup → **并排预览**, and **模拟到当前页** (pick exactly one device first).
3. For preview changes, check at least: loading a URL, 缩放 modes, 同步滚动, adding/removing/reordering viewports, and that preferences survive a reload of the preview tab.
4. For header/rule changes, reload `background.js` from `chrome://extensions` and confirm the preview tab can embed a site that sends `X-Frame-Options: DENY`.

## Commits and releases

- Conventional Commits, English, matching `git log`.
- Commit each self-contained layer separately.
- A release bumps `version` in `manifest.json`, adds the packaged ZIP to `dist/`, and records a `chore: release vX.Y.Z` commit. Release notes go in `docs/`.
- Package command (Windows PowerShell):

```powershell
Compress-Archive -Path manifest.json,popup.html,popup.css,popup.js,preview.html,preview.css,preview.js,presets.js,history.js,history.css,content.js,background.js,icons -DestinationPath dist/viewport-mount-vX.Y.Z.zip
```

The ZIP root must be the extension root (`manifest.json` at the top level).

## Documentation

- `README.md` is for end users: install, use, limitations. Keep implementation details out of it.
- Technical notes, release histories, design decisions and handoffs go in `docs/`.
