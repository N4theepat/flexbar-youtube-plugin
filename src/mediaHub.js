"use strict";

const { EventEmitter } = require("node:events");
const crypto = require("node:crypto");
const https = require("node:https");
const http = require("node:http");
const { loadImage } = require("@napi-rs/canvas");
const { extractVibrantColor, cleanVideoTitle } = require("./renderer");

function fetchImageBuffer(url, timeoutMs = 4000) {
  return new Promise((resolve) => {
    if (!url || !/^https?:\/\//i.test(url)) return resolve(null);
    const client = url.startsWith("https:") ? https : http;
    const req = client.get(url, { timeout: timeoutMs }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return resolve(fetchImageBuffer(res.headers.location, timeoutMs));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return resolve(null);
      }
      const chunks = [];
      let total = 0;
      res.on("data", (chunk) => {
        total += chunk.length;
        if (total <= 5 * 1024 * 1024) chunks.push(chunk);
      });
      res.on("end", () => resolve(Buffer.concat(chunks)));
    });
    req.on("error", () => resolve(null));
    req.on("timeout", () => {
      req.destroy();
      resolve(null);
    });
  });
}

class MediaHub extends EventEmitter {
  constructor({ bridgeServer, smtcProvider, logger = console }) {
    super();
    this.bridge = bridgeServer;
    this.smtc = smtcProvider;
    this.logger = logger;

    this.ytSnapshot = null;
    this.wnpSnapshot = null;
    this.smtcSnapshot = null;

    this.artCacheKey = "";
    this.artImage = null;
    this.accentColor = null;
    this.artPendingKey = "";
    this._lastSmtcAnchor = null;

    this.current = this._emptyState();

    this._bindEvents();
  }

  _emptyState() {
    return {
      source: "none",
      title: "Waiting for YouTube / Media…",
      channel: "",
      duration: 0,
      basePosition: 0,
      lastSyncMs: 0,
      position: 0,
      buffered: 0,
      playbackRate: 1,
      isPlaying: false,
      isLive: false,
      chapters: [],
      currentChapter: "",
      hasTimeline: true,
      artImage: null,
      accentColor: null,
    };
  }

  _bindEvents() {
    this.bridge.on("youtube-update", (snap) => {
      this.ytSnapshot = snap;
      void this._reconcile();
    });
    this.bridge.on("wnp-update", (snap) => {
      this.wnpSnapshot = snap;
      void this._reconcile();
    });
    this.smtc.on("smtc-update", (snap) => {
      this.smtcSnapshot = snap;
      void this._reconcile();
    });
  }

  start() {
    this.bridge.start();
    this.smtc.start();
    this.smtcSnapshot = this.smtc.readBestSession();
    void this._reconcile();
  }

  stop() {
    this.bridge.stop();
    this.smtc.stop();
  }

  refreshSmtc() {
    if (this.smtc.available) {
      this.smtcSnapshot = this.smtc.readBestSession();
      void this._reconcile();
    }
  }

  _pickPrimarySnapshot() {
    // 1. If YouTube Bridge is actively playing, it always wins (sub-second accuracy + chapters + buffered)
    if (this.ytSnapshot?.isPlaying) return this.ytSnapshot;

    // 2. If WebNowPlaying is actively playing, use it
    if (this.wnpSnapshot?.isPlaying) return this.wnpSnapshot;

    // 3. If a native Windows app (e.g., Spotify/VLC) is actively playing in SMTC while browser is paused:
    if (this.smtcSnapshot?.isPlaying) {
      // Check if SMTC is actually the same video as a paused/transitioning YouTube Bridge snapshot
      if (this.ytSnapshot && this._titlesMatch(this.ytSnapshot.title, this.smtcSnapshot.title)) {
        return { ...this.ytSnapshot, isPlaying: true };
      }
      if (this.wnpSnapshot && this._titlesMatch(this.wnpSnapshot.title, this.smtcSnapshot.title)) {
        return { ...this.wnpSnapshot, isPlaying: true };
      }
      return this.smtcSnapshot;
    }

    // 4. Paused sessions in priority order: YouTube Bridge -> WebNowPlaying -> Windows SMTC
    return this.ytSnapshot || this.wnpSnapshot || this.smtcSnapshot || null;
  }

  _titlesMatch(a, b) {
    const ca = cleanVideoTitle(a, true).toLowerCase();
    const cb = cleanVideoTitle(b, true).toLowerCase();
    return Boolean(ca && cb && (ca.includes(cb) || cb.includes(ca)));
  }

  async _reconcile() {
    const snap = this._pickPrimarySnapshot();
    if (!snap) {
      const wasActive = this.current.source !== "none";
      this.current = this._emptyState();
      this.artCacheKey = "";
      this.artImage = null;
      this.accentColor = null;
      this._lastSmtcAnchor = null;
      if (wasActive) this.emit("change", this.getState());
      return;
    }

    const prev = this.current;
    const titleChanged = snap.title !== prev.title || snap.source !== prev.source;
    const playChanged = snap.isPlaying !== prev.isPlaying;
    const expectedNow = this.getInterpolatedPosition();

    // Windows SMTC (especially Chromium/Edge/Firefox on YouTube) often keeps timeline.position
    // frozen at the last play/seek snapshot while the video continues playing. When periodic
    // refreshSmtc() polls return the exact same rawPosition while playing, do NOT snap backward.
    let isStaleSmtcTimeline = false;
    if (snap.source === "windows-smtc") {
      const rawPos = Number.isFinite(snap.rawPosition) ? snap.rawPosition : Number(snap.position) || 0;
      const anchor = this._lastSmtcAnchor;
      if (
        anchor &&
        !titleChanged &&
        !playChanged &&
        snap.isPlaying &&
        prev.source === "windows-smtc" &&
        anchor.isPlaying &&
        anchor.title === snap.title &&
        Math.abs((anchor.duration || 0) - (snap.duration || 0)) < 1 &&
        Math.abs(rawPos - anchor.rawPosition) < 0.05
      ) {
        isStaleSmtcTimeline = true;
      }
      this._lastSmtcAnchor = {
        appId: snap.appId || "",
        title: snap.title,
        duration: snap.duration || 0,
        rawPosition: rawPos,
        isPlaying: Boolean(snap.isPlaying),
        timelineUpdatedAt: snap.timelineUpdatedAt || 0,
      };
    } else {
      this._lastSmtcAnchor = null;
    }

    const posJump = !isStaleSmtcTimeline && Math.abs((snap.position || 0) - expectedNow) > 0.5;

    if (titleChanged || playChanged || posJump || prev.lastSyncMs === 0) {
      this.current.basePosition = snap.position || 0;
      this.current.lastSyncMs = Date.now();
    }

    this.current.source = snap.source;
    this.current.title = snap.title;
    this.current.channel = snap.channel || this.smtcSnapshot?.channel || "";
    this.current.duration = snap.duration || 0;
    this.current.buffered = snap.buffered || 0;
    this.current.playbackRate = snap.playbackRate || 1;
    this.current.isPlaying = Boolean(snap.isPlaying);
    this.current.isLive = Boolean(snap.isLive);
    this.current.chapters = snap.chapters || [];
    this.current.currentChapter = snap.currentChapter || "";
    this.current.hasTimeline = snap.hasTimeline !== false;
    this.current.position = this.getInterpolatedPosition();

    // Resolve artwork (prefer SMTC in-memory buffer if matching title, else download thumbnail URL once)
    await this._resolveArtwork(snap);

    this.current.artImage = this.artImage;
    this.current.accentColor = this.accentColor;

    this.emit("change", this.getState({ titleChanged }));
  }

  async _resolveArtwork(snap) {
    const smtcBuf =
      snap.artBuffer ||
      (this.smtcSnapshot?.artBuffer && this._titlesMatch(snap.title, this.smtcSnapshot.title)
        ? this.smtcSnapshot.artBuffer
        : null);

    if (smtcBuf) {
      const hash = "buf:" + crypto.createHash("sha1").update(smtcBuf).digest("hex");
      if (hash === this.artCacheKey) return;
      this.artCacheKey = hash;
      try {
        this.artImage = await loadImage(smtcBuf);
        this.accentColor = extractVibrantColor(this.artImage);
      } catch {
        this.artImage = null;
        this.accentColor = null;
      }
      return;
    }

    const url = snap.thumbnailUrl || (snap.videoId ? `https://i.ytimg.com/vi/${snap.videoId}/mqdefault.jpg` : "");
    if (!url) {
      this.artCacheKey = "";
      this.artImage = null;
      this.accentColor = null;
      return;
    }

    const key = `url:${url}`;
    if (key === this.artCacheKey || key === this.artPendingKey) return;
    this.artPendingKey = key;

    const buf = await fetchImageBuffer(url);
    this.artPendingKey = "";
    if (!buf) return;

    try {
      const img = await loadImage(buf);
      this.artCacheKey = key;
      this.artImage = img;
      this.accentColor = extractVibrantColor(img);
    } catch {
      // Keep previous or null artwork on decode error
    }
  }

  getInterpolatedPosition() {
    if (!this.current.isPlaying || this.current.lastSyncMs === 0) {
      return this.current.basePosition;
    }
    const elapsedSec = ((Date.now() - this.current.lastSyncMs) / 1000) * (this.current.playbackRate || 1);
    const pos = this.current.basePosition + elapsedSec;
    if (this.current.duration > 0 && !this.current.isLive) {
      return Math.min(this.current.duration, pos);
    }
    return pos;
  }

  getState(extra = {}) {
    this.current.position = this.getInterpolatedPosition();
    return {
      ...this.current,
      ...extra,
    };
  }

  executeAction(action, value = null) {
    const pos = this.getInterpolatedPosition();
    const dur = this.current.duration;

    // Optimistic UI update for seek & play/pause responsiveness on Flexbar!
    if (action === "seekTo" && Number.isFinite(Number(value))) {
      const target = dur > 0 ? Math.min(dur, Math.max(0, Number(value))) : Math.max(0, Number(value));
      this.current.basePosition = target;
      this.current.lastSyncMs = Date.now();
    } else if (action === "seekBy" && Number.isFinite(Number(value))) {
      const target = dur > 0 ? Math.min(dur, Math.max(0, pos + Number(value))) : Math.max(0, pos + Number(value));
      this.current.basePosition = target;
      this.current.lastSyncMs = Date.now();
    } else if (action === "togglePlayPause" && this.current.source !== "none") {
      this.current.basePosition = pos;
      this.current.lastSyncMs = Date.now();
      this.current.isPlaying = !this.current.isPlaying;
    }

    const handledByBridge = this.bridge.sendCommand(action, value);
    if (!handledByBridge) {
      this.smtc.sendCommand(action, value, pos, dur);
    }
    this.emit("change", this.getState());
    return true;
  }
}

module.exports = {
  MediaHub,
};
