<p align="center">
  <img src="icons/icon128.png" width="96" alt="Viewport Mount icon" />
</p>

<h1 align="center">Viewport Mount</h1>

<p align="center"><strong>See any page at every breakpoint, side by side.</strong></p>

<p align="center">
  <img alt="Manifest V3" src="https://img.shields.io/badge/Manifest-V3-4c8dff" />
  <img alt="Chrome 100+" src="https://img.shields.io/badge/Chrome-100%2B-4c8dff" />
  <img alt="No build step" src="https://img.shields.io/badge/build-none-6fd08c" />
  <img alt="Local only" src="https://img.shields.io/badge/data-local--only-6fd08c" />
</p>

A Chrome extension for checking responsive layouts. Pick a page, pick a few devices, and Viewport Mount lays them out next to each other — each one rendered at its exact device width, so media queries fire exactly as they would on real hardware. For everything that needs a genuine viewport (device pixel ratio, touch, mobile flag), you can also emulate a device on the tab you're already looking at.

Nothing leaves your browser: there is no account, no backend, and no analytics.

---

## Installation

1. Download the latest `viewport-mount-vX.Y.Z.zip` from [Releases](https://github.com/xolarvill/viewport-mount/releases).
2. Unzip it into a **permanent** folder (for example `~/Tools/viewport-mount`) and keep it there — Chrome loads the extension from this folder. You should see `manifest.json` directly inside it.
3. Open `chrome://extensions` and turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the unzipped folder.
5. Pin Viewport Mount to the toolbar.

Requires **Chrome 100 or newer**. Edge, Brave and other Chromium browsers work the same way. The extension isn't on the Web Store, so Chrome shows a developer-mode notice — that's expected.

The first time you emulate a device, Chrome shows a bar saying “Viewport Mount started debugging this browser”. That's how the extension applies emulation and is also expected.

## Using it

### Compare devices side by side

1. Click the Viewport Mount icon. The popup fills in the page you're currently on.
2. Check or uncheck the URL as needed — you can type it without `https://`. Recent addresses are suggested as you type (`↑`/`↓` to select, `Enter` to open, `Esc` to dismiss, `↺` to grab the current tab's address).
3. Pick the devices you want. If you pick none, you get iPhone 15, iPad Air and a 1024px Tailwind `lg` viewport.
4. Click **并排预览** (side-by-side preview).

In the preview window:

| What you want | How |
| --- | --- |
| Load a different URL into every viewport | Use the address bar at the top |
| Reload everything | `↻` |
| Zoom | 适应高度 / 适应宽度 / 25%–150% |
| Keep viewports scrolling together | 同步滚动 (on by default; can also be preset from the popup) |
| Add or remove devices | **＋ 添加设备** — existing viewports stay loaded; new ones are slotted in by width |
| Reorder viewports | Drag a viewport header left or right |
| Scroll the stage horizontally | `Shift` + wheel, `Space` + drag, or middle-click drag |
| Work on one viewport | Its header has resize, `⟳` rotate 90°, `↻` reload, `⧉` open in a real window, and `✕` remove |
| Get each viewport its own real browser window | **真实窗口打开** |

Each viewport header shows a status dot for load progress and scroll-sync readiness. Your URL, device selection, zoom and sync-scroll preference are all remembered for next time.

### Emulate a device on the current tab

1. In the popup, select **exactly one** device.
2. Click **模拟到当前页**. The tab is now rendered at that device's size, pixel ratio, orientation, with mobile and touch flags set.
3. Click **还原** to remove the emulation and detach.

While emulation is active, DevTools can't be attached to the same tab — close it first if you get a “another debugger is running” error. The emulation doesn't change the User-Agent, so server-side UA sniffing won't notice.

### Custom sizes

Add a custom viewport with any width and height from 120 to 9999 pixels in the popup, or from **＋ 添加设备** inside the preview. Custom devices are shared between both places and can be removed with the `✕` on their chip.

## What's included

- **Side-by-side viewports** at exact device sizes, scaled down only visually.
- **Built-in devices and breakpoints**: iPhone, Pixel and Galaxy; iPad and Surface; MacBook; 1080p, 2K, ultrawide and 4K; plus Tailwind (`sm`–`2xl`) and Bootstrap (`sm`–`xxl`) breakpoints.
- **Custom sizes**, synced between the popup and the preview.
- **Scroll sync** by scroll ratio, with automatic alignment for viewports that finish loading late.
- **Drag-to-reorder** viewports; new viewports are inserted by width.
- **Device emulation** on the current tab, with one-click restore.
- **Sites that block embedding** are handled automatically for the preview tab only, and cleaned up when it closes.

## Known limitations

- Sites that detect `window.top` in JavaScript or actively break out of frames can't be previewed, even though security headers are lifted.
- `chrome://` pages, the Chrome Web Store and some OAuth/login pages can't be used as preview targets.
- Side-by-side preview matches layout by **CSS pixel width only** — no DPR, touch or mobile UA. Use device emulation when you need those.
- Emulation can't run alongside DevTools on the same tab, and **还原** only affects the active tab.
- Incognito requires allowing the extension manually in its details page.

## Privacy

Everything is stored locally in `chrome.storage.local`. The extension makes no network requests of its own.

---

Engineers: see [AGENTS.md](AGENTS.md) for development rules, and [`docs/`](docs/) for design and release notes.
