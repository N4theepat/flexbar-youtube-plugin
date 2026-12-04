"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { plugin, logger, pluginPath, resourcesPath } = require("@eniac/flexdesigner");
const { initFonts, getSystemFontNames, getFontStatus } = require("./fontManager");
const { renderVideoInfoBlock, stepMarqueeState, renderDirectPlayerStrip } = require("./renderer");
const { BridgeServer } = require("./bridgeServer");
const { SmtcProvider } = require("./smtcProvider");
const { MediaHub } = require("./mediaHub");

const CID = {
  VIDEO_INFO: "com.flextube.youtube.videoinfo",
  SCRUBBER: "com.flextube.youtube.scrubber",
  DIRECT_PLAYER: "com.flextube.youtube.directplayer",
  PLAY_PAUSE: "com.flextube.youtube.playpause",
  REWIND: "com.flextube.youtube.rewind",
  FORWARD: "com.flextube.youtube.forward",
  PREVIOUS: "com.flextube.youtube.previous",
  NEXT: "com.flextube.youtube.next",
};

const TIME_PRESET_CYCLE = ["trio", "current_total", "current_remaining", "trio_parens"];

initFonts(resourcesPath);

let globalConfig = {
  youtubePort: 29745,
  wnpPort: 8974,
  enableWnp: true,
  fontFamily: "LINE Seed Sans TH Bold",
  timelinePreset: "youtube",
  timelineColor: "#FF0033",
  timelineGradientEnd: "#FF2A6D",
  useTimelineGradient: true,
  timelineBufferedColor: "#787880",
  timelineTrackColor: "#34343A",
  knobColor: "#FF0033",
  timelineHeight: 4,
  timelineRounded: true,
  timelineFullBleed: false,
  showBuffered: true,
  showKnob: true,
  knobSize: 8,
  showChapters: true,
  bgMode: "ambient",
  bgColor: "#000000",
  borderRadius: 10,
  showBorder: true,
  borderWidth: 1.5,
  borderColor: "",
  thumbnailMode: "auto",
  showPlayBadge: true,
  showChannelName: true,
  showPlaybackRate: true,
  cleanYoutubeTitle: true,
  titleOverflow: "auto",
  layoutMode: "auto",
  timePreset: "trio",
  timeSeparator: " / ",
  padMinutes: true,
  currentTimeColor: "#FFFFFF",
  remainingTimeColor: "#FF8FA3",
  totalTimeColor: "#A1A1AA",
  marqueeStepPx: 4,
  flipDirectTouchX: false,
};

// Active keys indexed by `${serialNumber}:${key.uid}`
const activeKeys = new Map();
const marqueeByKey = new Map();
const directPlayerZones = new Map(); // serialNumber -> hitZones
const lastFrameByKey = new Map();
const lastSliderValByKey = new Map();
const lastPlayIconByKey = new Map();

const bridgeServer = new BridgeServer(logger);
const smtcProvider = new SmtcProvider(logger);
const mediaHub = new MediaHub({ bridgeServer, smtcProvider, logger });

let renderInFlight = false;
let renderQueued = false;
let lastSeekTouchAt = 0;

function makeKeyId(serialNumber, uid) {
  return `${serialNumber}:${uid}`;
}

function getEffectiveKeyWidth(key) {
  const w = Number(key?.width ?? key?.style?.width);
  return Number.isFinite(w) && w >= 60 ? Math.round(w) : 600;
}

async function loadGlobalConfig() {
  try {
    const saved = await plugin.getConfig();
    if (saved && typeof saved === "object" && !Array.isArray(saved)) {
      globalConfig = { ...globalConfig, ...saved };
      bridgeServer.configure({
        youtubePort: globalConfig.youtubePort,
        wnpPort: globalConfig.wnpPort,
        enableWnp: globalConfig.enableWnp !== false,
      });
    }
  } catch (err) {
    logger.debug(`Could not read initial config: ${err?.message || err}`);
  }
}

async function renderAllActiveKeys(force = false) {
  if (activeKeys.size === 0) return;
  if (renderInFlight) {
    renderQueued = true;
    return;
  }

  renderInFlight = true;
  try {
    do {
      renderQueued = false;
      const media = mediaHub.getState();

      for (const [id, entry] of activeKeys.entries()) {
        const { serialNumber, key } = entry;
        if (!serialNumber || !key) continue;

        try {
          if (key.cid === CID.VIDEO_INFO) {
            const width = getEffectiveKeyWidth(key);
            const mState = marqueeByKey.get(id) || { offset: 0, pauseTicks: 12 };
            const dataUrl = await renderVideoInfoBlock(media, width, globalConfig, key.data || {}, mState.offset);

            if (!force && lastFrameByKey.get(id) === dataUrl) continue;
            lastFrameByKey.set(id, dataUrl);

            const drawKey = {
              ...key,
              style: {
                ...key.style,
                showImage: true,
                showIcon: false,
                showTitle: false,
                borderStyle: "none",
              },
            };
            await plugin.draw(serialNumber, drawKey, "base64", dataUrl);
          } else if (key.cid === CID.DIRECT_PLAYER) {
            const mState = marqueeByKey.get(id) || { offset: 0, pauseTicks: 12 };
            const { dataUrl, hitZones } = await renderDirectPlayerStrip(media, globalConfig, key.data || {}, mState.offset);
            directPlayerZones.set(serialNumber, hitZones);

            if (!force && lastFrameByKey.get(id) === dataUrl) continue;
            lastFrameByKey.set(id, dataUrl);

            await plugin.directDraw(serialNumber, key, dataUrl, true, 0);
          } else if (key.cid === CID.SCRUBBER) {
            const pct = media.duration > 0 ? Math.round((media.position / media.duration) * 100) : 0;
            if (!force && lastSliderValByKey.get(id) === pct) continue;
            lastSliderValByKey.set(id, pct);
            if (typeof plugin.setSlider === "function") {
              await plugin.setSlider(serialNumber, key, pct);
            } else if (typeof plugin.set === "function") {
              await plugin.set(serialNumber, key, { value: pct });
            }
          } else if (key.cid === CID.PLAY_PAUSE) {
            const icon = media.isPlaying ? "mdi mdi-pause" : "mdi mdi-play";
            if (!force && lastPlayIconByKey.get(id) === icon) continue;
            lastPlayIconByKey.set(id, icon);
            key.style = {
              ...key.style,
              showIcon: true,
              showImage: false,
              icon,
            };
            await plugin.draw(serialNumber, key, "draw");
          }
        } catch (keyErr) {
          logger.debug(`Render error for key ${id}: ${keyErr?.message || keyErr}`);
        }
      }
    } while (renderQueued);
  } finally {
    renderInFlight = false;
  }
}

mediaHub.on("change", (state) => {
  if (state.titleChanged) {
    for (const k of marqueeByKey.keys()) {
      marqueeByKey.set(k, { offset: 0, pauseTicks: 12 });
    }
  }
  void renderAllActiveKeys(false);
});

// 250ms (4 FPS) realtime playback ticker for crisp second transitions & smooth timeline movement
const secondTimer = setInterval(() => {
  if (activeKeys.size === 0) return;
  const state = mediaHub.getState();
  if (state.isPlaying) {
    void renderAllActiveKeys(false);
  }
}, 250);
secondTimer.unref?.();

// Periodic Windows SMTC resync fallback (every 3s) for apps that don't fire timeline events
const smtcSyncTimer = setInterval(() => {
  if (activeKeys.size === 0) return;
  mediaHub.refreshSmtc();
}, 3000);
smtcSyncTimer.unref?.();

// Smooth marquee ticker (5 FPS, only redraws keys whose title actually overflows!)
const marqueeTimer = setInterval(() => {
  if (activeKeys.size === 0 || renderInFlight) return;
  const media = mediaHub.getState();
  let anyChanged = false;

  for (const [id, { key }] of activeKeys.entries()) {
    if (key.cid !== CID.VIDEO_INFO && key.cid !== CID.DIRECT_PLAYER) continue;
    const width = key.cid === CID.DIRECT_PLAYER ? 1600 : getEffectiveKeyWidth(key);
    const prev = marqueeByKey.get(id) || { offset: 0, pauseTicks: 12 };
    const next = stepMarqueeState(media, width, globalConfig, key.data || {}, prev);
    marqueeByKey.set(id, { offset: next.offset, pauseTicks: next.pauseTicks });
    if (next.changed) anyChanged = true;
  }

  if (anyChanged) {
    void renderAllActiveKeys(false);
  }
}, 200);
marqueeTimer.unref?.();

plugin.on("plugin.alive", async (payload) => {
  const { serialNumber, keys } = payload || {};
  if (!serialNumber || !Array.isArray(keys)) return;

  // Replace previous keys for this device (FlexDesigner re-emits plugin.alive on layout save/resize)
  for (const [id, entry] of activeKeys.entries()) {
    if (entry.serialNumber === serialNumber) {
      activeKeys.delete(id);
      lastFrameByKey.delete(id);
      lastSliderValByKey.delete(id);
      lastPlayIconByKey.delete(id);
    }
  }
  directPlayerZones.delete(serialNumber);

  for (const key of keys) {
    const id = makeKeyId(serialNumber, key.uid);
    activeKeys.set(id, { serialNumber, key });
    if (!marqueeByKey.has(id)) {
      marqueeByKey.set(id, { offset: 0, pauseTicks: 12 });
    }
  }

  await renderAllActiveKeys(true);
});

plugin.on("plugin.dead", (payload) => {
  const { serialNumber, keys } = payload || {};
  if (!serialNumber || !Array.isArray(keys)) return;
  for (const key of keys) {
    const id = makeKeyId(serialNumber, key.uid);
    activeKeys.delete(id);
    marqueeByKey.delete(id);
    lastFrameByKey.delete(id);
    lastSliderValByKey.delete(id);
    lastPlayIconByKey.delete(id);
  }
});

plugin.on("device.status", (devices) => {
  if (!Array.isArray(devices)) return;
  for (const dev of devices) {
    if (dev.status === "disconnected") {
      for (const [id, entry] of activeKeys.entries()) {
        if (entry.serialNumber === dev.serialNumber) {
          activeKeys.delete(id);
          lastFrameByKey.delete(id);
        }
      }
      directPlayerZones.delete(dev.serialNumber);
    }
  }
});

plugin.on("plugin.config.updated", async (payload) => {
  const incoming = payload?.config ?? payload;
  if (incoming && typeof incoming === "object" && !Array.isArray(incoming)) {
    // Also handle per-key updates sent by FlexDesigner when key properties change
    if (incoming.keys && Array.isArray(incoming.keys) && incoming.serialNumber) {
      for (const k of incoming.keys) {
        const id = makeKeyId(incoming.serialNumber, k.uid);
        if (activeKeys.has(id)) {
          activeKeys.set(id, { serialNumber: incoming.serialNumber, key: k });
          lastFrameByKey.delete(id);
        }
      }
    } else {
      globalConfig = { ...globalConfig, ...incoming };
      bridgeServer.configure({
        youtubePort: globalConfig.youtubePort,
        wnpPort: globalConfig.wnpPort,
        enableWnp: globalConfig.enableWnp !== false,
      });
      lastFrameByKey.clear();
    }
  } else {
    await loadGlobalConfig();
    lastFrameByKey.clear();
  }
  await renderAllActiveKeys(true);
});

plugin.on("plugin.data", async (payload) => {
  const serialNumber = payload?.serialNumber;
  const data = payload?.data || {};
  const key = data.key;
  if (!key?.cid) return { status: "error" };

  switch (key.cid) {
    case CID.VIDEO_INFO: {
      const tapAction = key.data?.tapAction || "togglePlayPause";
      if (tapAction === "togglePlayPause") {
        mediaHub.executeAction("togglePlayPause");
      } else if (tapAction === "cycleTimePreset") {
        key.data = key.data || {};
        const cur = key.data.timePreset || globalConfig.timePreset || "trio";
        const nextIdx = (TIME_PRESET_CYCLE.indexOf(cur) + 1) % TIME_PRESET_CYCLE.length;
        key.data.timePreset = TIME_PRESET_CYCLE[nextIdx];
        const id = makeKeyId(serialNumber, key.uid);
        if (activeKeys.has(id)) activeKeys.get(id).key = key;
        lastFrameByKey.delete(id);
        await renderAllActiveKeys(true);
      } else if (tapAction === "seekForward10") {
        mediaHub.executeAction("seekBy", 10);
      }
      return { status: "success" };
    }

    case CID.PLAY_PAUSE:
      mediaHub.executeAction("togglePlayPause");
      return { status: "success" };

    case CID.REWIND: {
      const step = Math.abs(Number(key.data?.seekSeconds) || 10);
      mediaHub.executeAction("seekBy", -step);
      return { status: "success" };
    }

    case CID.FORWARD: {
      const step = Math.abs(Number(key.data?.seekSeconds) || 10);
      mediaHub.executeAction("seekBy", step);
      return { status: "success" };
    }

    case CID.PREVIOUS:
      mediaHub.executeAction("previous");
      return { status: "success" };

    case CID.NEXT:
      mediaHub.executeAction("next");
      return { status: "success" };

    case CID.SCRUBBER: {
      const pct = Number(data.value);
      const state = mediaHub.getState();
      if (Number.isFinite(pct) && state.duration > 0) {
        const targetSec = (Math.max(0, Math.min(100, pct)) / 100) * state.duration;
        mediaHub.executeAction("seekTo", targetSec);
      }
      return { status: "success" };
    }

    default:
      return { status: "success" };
  }
});

// Touch-to-seek and transport buttons for DirectDraw full-strip player
plugin.on("device.touch", (payload) => {
  const { serialNumber, state } = payload || {};
  if (!serialNumber || !directPlayerZones.has(serialNumber)) return;

  const zones = directPlayerZones.get(serialNumber);
  const rawX = Number(payload.x) || 0;
  const x = globalConfig.flipDirectTouchX ? 2170 - rawX : rawX;
  const y = Number(payload.y) || 0;

  // Timeline scrubbing on down or dragging ('pressing')
  if ((state === "down" || state === "pressing") && zones.timeline) {
    const tl = zones.timeline;
    if (x >= tl.x0 && x <= tl.x1 && y >= tl.y0) {
      const now = Date.now();
      if (state === "pressing" && now - lastSeekTouchAt < 140) return;
      lastSeekTouchAt = now;

      const media = mediaHub.getState();
      if (media.duration > 0) {
        const ratio = Math.max(0, Math.min(1, (x - tl.x0) / Math.max(1, tl.x1 - tl.x0)));
        mediaHub.executeAction("seekTo", ratio * media.duration);
        if (state === "down") {
          try {
            plugin.sendControlCommand(serialNumber, "haptic.click");
          } catch {}
        }
      }
      return;
    }
  }

  // Transport buttons trigger cleanly on touch 'up'
  if (state === "up" && Array.isArray(zones.buttons)) {
    const hit = zones.buttons.find((b) => x >= b.x0 && x <= b.x1);
    if (!hit) return;
    if (hit.id === "playPause") mediaHub.executeAction("togglePlayPause");
    else if (hit.id === "previous") mediaHub.executeAction("previous");
    else if (hit.id === "next") mediaHub.executeAction("next");
    else if (hit.id === "rewind") mediaHub.executeAction("seekBy", -10);
    else if (hit.id === "forward") mediaHub.executeAction("seekBy", 10);

    try {
      plugin.sendControlCommand(serialNumber, "haptic.click");
    } catch {}
  }
});

// UI <-> Backend RPC handler
plugin.on("ui.message", async (payload) => {
  const req = payload?.data && typeof payload.data === "object" ? payload.data : payload;
  const action = req?.action || req?.type;

  if (action === "get-status") {
    const media = mediaHub.getState();
    return {
      ok: true,
      bridge: bridgeServer.getStatus(),
      smtcAvailable: smtcProvider.available,
      fontStatus: getFontStatus(),
      fonts: getSystemFontNames(),
      media: {
        source: media.source,
        title: media.title,
        channel: media.channel,
        position: Math.round(media.position),
        duration: Math.round(media.duration),
        isPlaying: media.isPlaying,
      },
    };
  }

  if (action === "update-key-settings") {
    const { uid, keyData } = req;
    for (const [id, entry] of activeKeys.entries()) {
      if ((uid != null && entry.key.uid === uid) || (uid == null && entry.key.cid === req.cid)) {
        entry.key.data = { ...(entry.key.data || {}), ...(keyData || {}) };
        lastFrameByKey.delete(id);
      }
    }
    await renderAllActiveKeys(true);
    return { ok: true };
  }

  if (action === "update-global-settings") {
    if (req.config && typeof req.config === "object") {
      globalConfig = { ...globalConfig, ...req.config };
      bridgeServer.configure({
        youtubePort: globalConfig.youtubePort,
        wnpPort: globalConfig.wnpPort,
        enableWnp: globalConfig.enableWnp !== false,
      });
      lastFrameByKey.clear();
      await renderAllActiveKeys(true);
    }
    return { ok: true };
  }

  if (action === "export-browser-extension") {
    try {
      const dialogRes = await plugin.electronAPI("dialog.showOpenDialog", {
        title: "Choose folder to export FlexTube Browser Extension",
        properties: ["openDirectory", "createDirectory"],
      });
      if (dialogRes?.canceled || !dialogRes?.filePaths?.[0]) {
        return { ok: false, canceled: true };
      }
      const srcExt = path.join(resourcesPath || path.join(pluginPath, "resources"), "browser-extension");
      const destExt = path.join(dialogRes.filePaths[0], "FlexTube-YouTube-Extension");
      fs.cpSync(srcExt, destExt, { recursive: true, force: true });
      return { ok: true, exportedPath: destExt };
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  }

  if (action === "export-userscript") {
    try {
      const dialogRes = await plugin.electronAPI("dialog.showSaveDialog", {
        title: "Save FlexTube YouTube Tampermonkey Userscript",
        defaultPath: "flexbar-youtube-bridge.user.js",
        filters: [{ name: "Userscript", extensions: ["js"] }],
      });
      if (dialogRes?.canceled || !dialogRes?.filePath) {
        return { ok: false, canceled: true };
      }
      const srcFile = path.join(resourcesPath || path.join(pluginPath, "resources"), "flexbar-youtube-bridge.user.js");
      fs.copyFileSync(srcFile, dialogRes.filePath);
      return { ok: true, exportedPath: dialogRes.filePath };
    } catch (err) {
      return { ok: false, error: err?.message || String(err) };
    }
  }

  if (action === "test-control") {
    mediaHub.executeAction(req.command || "togglePlayPause", req.value ?? null);
    return { ok: true };
  }

  return { ok: false, message: "Unknown action" };
});

function shutdown() {
  clearInterval(secondTimer);
  clearInterval(smtcSyncTimer);
  clearInterval(marqueeTimer);
  mediaHub.stop();
}

plugin.on("plugin.stop", shutdown);
plugin.on("plugin.unload", shutdown);
process.on("SIGINT", () => {
  shutdown();
  process.exit(0);
});
process.on("SIGTERM", () => {
  shutdown();
  process.exit(0);
});

plugin.start();
mediaHub.start();

if (plugin.transport?.ws) {
  plugin.transport.ws.once("open", () => {
    void loadGlobalConfig();
  });
} else {
  setTimeout(() => void loadGlobalConfig(), 400).unref?.();
}
