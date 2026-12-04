# FlexTube — Adaptive YouTube Video Info & Timeline Plugin for ENIAC Flexbar

A complete, plug-and-play custom **FlexDesigner** plugin (`com.flextube.youtube`) built for **Windows 11** and **YouTube** (plus YouTube Music and Windows 11 media apps).

![Adaptive Showcase](./previews/adaptive-showcase.png)

## Features

- **Full Video Title**: Displays the complete un-truncated YouTube video title with smooth edge-faded marquee scrolling on narrow blocks and full single-line or 2-line split display on wide blocks.
- **Authentic, Customizable YouTube Timeline**:
  - Matches YouTube's modern player bar out-of-the-box (`#FF0033 → #FF2A6D` red-pink gradient, translucent buffered bar, dark track, chapter segment notches, and circular red scrubber dot).
  - Fully customizable per block inside FlexDesigner: presets (`YouTube Modern`, `YouTube Classic Red`, `Thumbnail Ambient`, `Minimal White`, `LINE Seed Green`, `Custom`), custom hex color pickers, bar thickness (`2–8px`), scrubber dot toggle & size (`5–12px`), buffered bar toggle, chapter markers toggle, and bottom-edge full-bleed mode.
- **Complete Video Timestamps (`00:01 / -09:59 / 10:00`)**:
  - Displays **Current Time**, **Remaining Time**, and **Full Video Length** formatted as `00:01 / -09:59 / 10:00` (automatically expands to `HH:MM:SS` on `>1h` videos and `● LIVE` on live streams).
  - Customizable presets, separators (` / `, ` • `, ` | `), and per-segment colors.
- **`LINE Seed Sans TH Bold` Interface Font**:
  - Automatically discovers and prioritizes **`LINE Seed Sans TH Bold`** installed on Windows 11 (both `C:\Windows\Fonts` and per-user `%LOCALAPPDATA%\Microsoft\Windows\Fonts`), with a bundled SIL OFL 1.1 copy + HarfBuzz/ICU (`icudtl.dat`) shaping so Thai vowels and stacked tone marks render crisply without clipping.
- **True Width-Adaptive Layout (`120px` → `2170px`)**:
  - **Ultra-Compact (`< 280px`)**: Hides thumbnail automatically and scales timestamps cleanly so Title + `00:01 / -09:59 / 10:00` + YouTube Timeline fit without crowding.
  - **Narrow (`280–459px`)**: Smooth edge-faded marquee title + channel/chapter + `00:01 / -09:59 / 10:00` + bottom YouTube timeline.
  - **Standard (`460–819px`, default `600px`)**: 16:9 YouTube thumbnail (auto-crops 4:3 letterbox bars) + Full Title + Channel/Chapter + `00:01 / -09:59 / 10:00` + YouTube timeline.
  - **Wide (`≥ 820px`)**: Expands into either an **Expansive Single-Line YouTube Player Bar** with an inline scrubber timeline, or a **2-Line Full-Title Split View** for long titles.
- **Complete Key Library Included**:
  1. **YouTube Video Info** (`com.flextube.youtube.videoinfo`) — Resizable adaptive info block
  2. **Timeline Scrubber** (`com.flextube.youtube.scrubber`) — Drag slider on Flexbar to seek `0–100%`
  3. **Full-Bar YouTube Strip** (`com.flextube.youtube.directplayer`) — `2170×60` DirectDraw interactive touch-to-seek strip
  4. **Play / Pause**, **Rewind -10s**, **Forward +10s**, **Previous Video**, **Next Video**

---

## Quick Plug-and-Play Installation (Windows 11 — No Coding or Node.js Required!)

The pre-packaged **`com.flextube.youtube.flexplugin`** file already bundles Windows 11 `x64` and `ARM64` native binaries.

### Step 1: Import Plugin into FlexDesigner
1. Open **FlexDesigner** on Windows 11.
2. In the **Key Library** panel (right side), click the **`+`** button → **Import from File**.
3. Select **`com.flextube.youtube.flexplugin`**.
4. Drag **YouTube Video Info** (and any companion keys you like) onto your Flexbar profile, resize its width however narrow or wide you want, and upload/save your profile!

### Step 2: Enable Full YouTube Browser Timeline (30 Seconds)
> **Why this matters on Windows 11:** Windows 11 SMTC works immediately for video titles and play/pause, **but Chrome, Edge, Brave, and Firefox on Windows do not send video duration or timestamps to Windows SMTC** (so OS-only plugins show `0:00 / 0:00` on browser YouTube). FlexTube includes **three built-in local bridges** (`127.0.0.1` only) — pick whichever single one you prefer:

- **Option A — Bundled Chrome / Edge / Brave Extension (Recommended — Richest Data: Exact Time + Buffered Bar + Chapters + Seek):**
  1. Open `chrome://extensions` or `edge://extensions` in your browser.
  2. Toggle **Developer mode** ON (top-right corner).
  3. Click **Load unpacked** and select the **`browser-extension`** folder (or click **Export Chrome / Edge Extension** inside **FlexDesigner → Settings → Applications → FlexTube Video Info**!).
  4. Open any YouTube tab — the extension icon shows a green **ON** badge and streams live timeline data to your Flexbar!
- **Option B — Official WebNowPlaying Extension (1-Click Store Install):**
  - Install **WebNowPlaying** from the Chrome Web Store / Edge Add-ons / Firefox Add-ons. FlexTube automatically listens on WebNowPlaying's default port `8974` with zero configuration.
- **Option C — Tampermonkey / Violentmonkey Userscript:**
  - Install `userscript/flexbar-youtube-bridge.user.js` (or export it from FlexDesigner Settings).

---

## Developer Commands (Optional)

If you ever want to modify the source code:

```bash
npm install
npm run install:win-binaries   # Downloads prebuilt win32-x64 & win32-arm64 N-API addons
npm run build                  # Bundles backend into com.flextube.youtube.plugin/backend/plugin.cjs
npm test                       # Runs unit & integration tests
npm run preview                # Generates previews/adaptive-showcase.png
npm run plugin:validate        # Validates manifest & key schemas
npm run plugin:pack            # Produces com.flextube.youtube.flexplugin
```
