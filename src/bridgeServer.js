"use strict";

const http = require("node:http");
const { EventEmitter } = require("node:events");
const { WebSocketServer } = require("ws");

function parseClockToSeconds(str) {
  if (typeof str === "number") return Number.isFinite(str) ? str : 0;
  const parts = String(str || "")
    .trim()
    .split(":")
    .map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return parts[0] || 0;
}

class BridgeServer extends EventEmitter {
  constructor(logger = console) {
    super();
    this.logger = logger;
    this.youtubePort = 29745;
    this.wnpPort = 8974;
    this.enableWnp = true;

    this.ytHttpServer = null;
    this.ytWss = null;
    this.wnpHttpServer = null;
    this.wnpWss = null;

    // Track active YouTube tabs: Map<tabKey, state>
    this.ytSessions = new Map();
    this.ytSockets = new Map();
    this.pendingHttpCommands = [];

    // Track WebNowPlaying state
    this.wnpClients = new Set();
    this.wnpState = {
      connected: false,
      playerName: "",
      title: "",
      artist: "",
      album: "",
      coverUrl: "",
      isPlaying: false,
      state: "STOPPED",
      position: 0,
      duration: 0,
      updatedAt: 0,
    };

    this.status = {
      youtubeServerListening: false,
      youtubePort: 29745,
      youtubeClients: 0,
      wnpServerListening: false,
      wnpPort: 8974,
      wnpClients: 0,
    };
  }

  configure({ youtubePort = 29745, wnpPort = 8974, enableWnp = true } = {}) {
    const nextYtPort = Number(youtubePort) || 29745;
    const nextWnpPort = Number(wnpPort) || 8974;
    const nextEnableWnp = enableWnp !== false;

    const changed =
      nextYtPort !== this.youtubePort ||
      nextWnpPort !== this.wnpPort ||
      nextEnableWnp !== this.enableWnp;

    this.youtubePort = nextYtPort;
    this.wnpPort = nextWnpPort;
    this.enableWnp = nextEnableWnp;

    if (changed && (this.ytHttpServer || this.wnpHttpServer)) {
      this.stop();
      this.start();
    }
  }

  start() {
    this._startYoutubeServer();
    if (this.enableWnp) {
      this._startWnpServer();
    }
  }

  stop() {
    try {
      if (this.ytWss) this.ytWss.close();
      if (this.ytHttpServer) this.ytHttpServer.close();
    } catch {}
    try {
      if (this.wnpWss) this.wnpWss.close();
      if (this.wnpHttpServer) this.wnpHttpServer.close();
    } catch {}
    this.ytWss = null;
    this.ytHttpServer = null;
    this.wnpWss = null;
    this.wnpHttpServer = null;
    this.ytSockets.clear();
    this.wnpClients.clear();
    this.status.youtubeServerListening = false;
    this.status.wnpServerListening = false;
  }

  getStatus() {
    return {
      ...this.status,
      youtubeClients: this.ytSockets.size,
      youtubeActiveTabs: this.ytSessions.size,
      wnpClients: this.wnpClients.size,
    };
  }

  _setCorsHeaders(res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Private-Network", "true");
  }

  _startYoutubeServer() {
    if (this.ytHttpServer) return;

    const server = http.createServer((req, res) => {
      this._setCorsHeaders(res);

      if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }

      if (req.method === "GET" && req.url === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, service: "flextube-youtube-bridge", status: this.getStatus() }));
        return;
      }

      if (req.method === "POST" && (req.url === "/update" || req.url === "/")) {
        let body = "";
        req.on("data", (chunk) => {
          if (body.length < 262144) body += chunk;
        });
        req.on("end", () => {
          try {
            const payload = JSON.parse(body || "{}");
            this._handleYoutubePayload(payload, payload.tabId || "http-default");
            const commands = this.pendingHttpCommands.splice(0, this.pendingHttpCommands.length);
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: true, commands }));
          } catch {
            res.writeHead(400, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ ok: false }));
          }
        });
        return;
      }

      res.writeHead(404);
      res.end();
    });

    const wss = new WebSocketServer({ server });

    wss.on("connection", (ws) => {
      const connId = `ws-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      this.ytSockets.set(connId, { ws, tabIds: new Set() });
      this.emit("status-changed", this.getStatus());

      ws.on("message", (raw) => {
        try {
          const msg = JSON.parse(String(raw));
          if (msg.type === "ping") {
            ws.send(JSON.stringify({ type: "pong" }));
            return;
          }
          if (msg.type === "tab-closed" && msg.tabId) {
            this.ytSessions.delete(String(msg.tabId));
            this._emitBestYoutubeSession();
            return;
          }
          const tabKey = String(msg.tabId || connId);
          this.ytSockets.get(connId)?.tabIds.add(tabKey);
          this._handleYoutubePayload(msg, tabKey);
        } catch {
          // Ignore malformed client message
        }
      });

      ws.on("close", () => {
        const entry = this.ytSockets.get(connId);
        if (entry) {
          for (const tId of entry.tabIds) {
            this.ytSessions.delete(tId);
          }
          this.ytSockets.delete(connId);
        }
        this._emitBestYoutubeSession();
        this.emit("status-changed", this.getStatus());
      });

      ws.on("error", () => {});
    });

    server.on("error", (err) => {
      this.status.youtubeServerListening = false;
      this.logger.warn(`FlexTube YouTube Bridge port ${this.youtubePort} unavailable: ${err.message}`);
    });

    server.listen(this.youtubePort, "127.0.0.1", () => {
      this.status.youtubeServerListening = true;
      this.status.youtubePort = this.youtubePort;
      this.logger.info(`FlexTube YouTube Bridge listening on 127.0.0.1:${this.youtubePort}`);
      this.emit("status-changed", this.getStatus());
    });

    server.unref();
    this.ytHttpServer = server;
    this.ytWss = wss;
  }

  _handleYoutubePayload(msg, tabKey) {
    if (msg.type === "idle" || msg.hasVideo === false) {
      this.ytSessions.delete(tabKey);
      this._emitBestYoutubeSession();
      return;
    }

    const prev = this.ytSessions.get(tabKey);
    const now = Date.now();
    const isPlaying = Boolean(msg.isPlaying);

    const session = {
      source: "youtube-bridge",
      tabKey,
      videoId: String(msg.videoId || ""),
      title: String(msg.title || "").trim(),
      channel: String(msg.channel || msg.artist || "").trim(),
      thumbnailUrl: String(msg.thumbnailUrl || msg.artwork || "").trim(),
      duration: Math.max(0, Number(msg.duration) || 0),
      position: Math.max(0, Number(msg.currentTime ?? msg.position) || 0),
      buffered: Math.max(0, Number(msg.buffered) || 0),
      playbackRate: Number(msg.playbackRate) > 0 ? Number(msg.playbackRate) : 1,
      isPlaying,
      isLive: Boolean(msg.isLive),
      chapters: Array.isArray(msg.chapters) ? msg.chapters : prev?.chapters || [],
      currentChapter: String(msg.currentChapter || "").trim(),
      hasTimeline: true,
      updatedAt: now,
      lastPlayedAt: isPlaying ? now : prev?.lastPlayedAt || 0,
    };

    if (session.title) {
      this.ytSessions.set(tabKey, session);
    }
    this._emitBestYoutubeSession();
  }

  getActiveYoutubeSession() {
    const now = Date.now();
    let best = null;
    for (const [key, session] of this.ytSessions.entries()) {
      // Expire stale HTTP-polled tabs that stopped reporting >15s ago
      if (key.startsWith("http-") && now - session.updatedAt > 15000) {
        this.ytSessions.delete(key);
        continue;
      }
      if (!best) {
        best = session;
        continue;
      }
      if (session.isPlaying && !best.isPlaying) {
        best = session;
      } else if (session.isPlaying === best.isPlaying) {
        const sScore = Math.max(session.lastPlayedAt, session.updatedAt);
        const bScore = Math.max(best.lastPlayedAt, best.updatedAt);
        if (sScore >= bScore) best = session;
      }
    }
    return best;
  }

  _emitBestYoutubeSession() {
    this.emit("youtube-update", this.getActiveYoutubeSession());
  }

  _startWnpServer() {
    if (this.wnpHttpServer) return;

    const server = http.createServer((_req, res) => {
      res.writeHead(200);
      res.end("FlexTube WebNowPlaying Adapter");
    });

    const wss = new WebSocketServer({ server });

    wss.on("connection", (ws) => {
      this.wnpClients.add(ws);
      this.wnpState.connected = true;
      this.emit("status-changed", this.getStatus());

      // Announce Rev 2 adapter so WebNowPlaying sends structured POSITION_SECONDS / DURATION_SECONDS
      try {
        ws.send("ADAPTER_VERSION 2.0.0;WNPLIB_REVISION 2");
      } catch {}

      ws.on("message", (data, isBinary) => {
        if (isBinary) return;
        this._handleWnpMessage(String(data));
      });

      ws.on("close", () => {
        this.wnpClients.delete(ws);
        if (this.wnpClients.size === 0) {
          this.wnpState.connected = false;
          this.emit("wnp-update", null);
        }
        this.emit("status-changed", this.getStatus());
      });

      ws.on("error", () => {});
    });

    server.on("error", (err) => {
      this.status.wnpServerListening = false;
      this.logger.warn(`WebNowPlaying port ${this.wnpPort} in use or unavailable (${err.message}); continuing without WNP.`);
    });

    server.listen(this.wnpPort, "127.0.0.1", () => {
      this.status.wnpServerListening = true;
      this.status.wnpPort = this.wnpPort;
      this.logger.info(`WebNowPlaying compatible listener active on 127.0.0.1:${this.wnpPort}`);
      this.emit("status-changed", this.getStatus());
    });

    server.unref();
    this.wnpHttpServer = server;
    this.wnpWss = wss;
  }

  _handleWnpMessage(line) {
    if (!line || line.startsWith("USE_NATIVE_APIS")) return;

    // Support both Rev 2 ("KEY value") and Legacy ("KEY:value")
    let key = "";
    let val = "";
    const spaceIdx = line.indexOf(" ");
    const colonIdx = line.indexOf(":");

    if (spaceIdx !== -1 && (colonIdx === -1 || spaceIdx < colonIdx)) {
      key = line.slice(0, spaceIdx).trim().toUpperCase();
      val = line.slice(spaceIdx + 1).trim();
    } else if (colonIdx !== -1) {
      key = line.slice(0, colonIdx).trim().toUpperCase();
      val = line.slice(colonIdx + 1).trim();
    } else {
      return;
    }

    switch (key) {
      case "PLAYER_NAME":
      case "PLAYER":
        this.wnpState.playerName = val;
        break;
      case "TITLE":
        this.wnpState.title = val;
        break;
      case "ARTIST":
        this.wnpState.artist = val;
        break;
      case "ALBUM":
        this.wnpState.album = val;
        break;
      case "COVER_URL":
      case "COVER":
        this.wnpState.coverUrl = val;
        break;
      case "STATE":
        if (val === "PLAYING" || val === "1") {
          this.wnpState.state = "PLAYING";
          this.wnpState.isPlaying = true;
        } else if (val === "PAUSED" || val === "2") {
          this.wnpState.state = "PAUSED";
          this.wnpState.isPlaying = false;
        } else {
          this.wnpState.state = "STOPPED";
          this.wnpState.isPlaying = false;
        }
        break;
      case "POSITION_SECONDS":
        this.wnpState.position = Math.max(0, Number(val) || 0);
        break;
      case "POSITION":
        this.wnpState.position = parseClockToSeconds(val);
        break;
      case "DURATION_SECONDS":
        this.wnpState.duration = Math.max(0, Number(val) || 0);
        break;
      case "DURATION":
        this.wnpState.duration = parseClockToSeconds(val);
        break;
      default:
        return;
    }

    this.wnpState.updatedAt = Date.now();
    this.emit("wnp-update", this.getActiveWnpSession());
  }

  getActiveWnpSession() {
    if (!this.wnpState.connected || !this.wnpState.title || this.wnpState.state === "STOPPED") {
      return null;
    }
    return {
      source: "webnowplaying",
      title: this.wnpState.title,
      channel: this.wnpState.artist,
      thumbnailUrl: this.wnpState.coverUrl,
      duration: this.wnpState.duration,
      position: this.wnpState.position,
      buffered: 0,
      playbackRate: 1,
      isPlaying: this.wnpState.isPlaying,
      isLive: false,
      chapters: [],
      currentChapter: "",
      hasTimeline: this.wnpState.duration > 0,
      updatedAt: this.wnpState.updatedAt,
    };
  }

  /**
   * Sends a playback command to the active browser source (YouTube Bridge first, then WebNowPlaying).
   * Returns true if dispatched to an active browser client.
   */
  sendCommand(action, value = null) {
    const activeYt = this.getActiveYoutubeSession();
    if (activeYt) {
      const msg = JSON.stringify({
        type: "command",
        tabId: activeYt.tabKey,
        action,
        value,
      });
      let sentWs = false;
      for (const { ws, tabIds } of this.ytSockets.values()) {
        if (ws.readyState === 1 && (tabIds.has(activeYt.tabKey) || this.ytSockets.size === 1)) {
          ws.send(msg);
          sentWs = true;
        }
      }
      if (!sentWs && activeYt.tabKey.startsWith("http-")) {
        this.pendingHttpCommands.push({ action, value });
        return true;
      }
      if (sentWs) return true;
    }

    const activeWnp = this.getActiveWnpSession();
    if (activeWnp && this.wnpClients.size > 0) {
      let wnpCmd = null;
      if (action === "togglePlayPause") {
        wnpCmd = `TRY_SET_STATE ${activeWnp.isPlaying ? "PAUSED" : "PLAYING"}`;
      } else if (action === "previous") {
        wnpCmd = "TRY_SKIP_PREVIOUS";
      } else if (action === "next") {
        wnpCmd = "TRY_SKIP_NEXT";
      } else if (action === "seekTo" && Number.isFinite(Number(value))) {
        wnpCmd = `TRY_SET_POSITION ${Math.max(0, Math.round(Number(value)))}:`;
      } else if (action === "seekBy" && Number.isFinite(Number(value))) {
        const target = clampSeek(activeWnp.position + Number(value), activeWnp.duration);
        wnpCmd = `TRY_SET_POSITION ${Math.round(target)}:`;
      }

      if (wnpCmd) {
        for (const ws of this.wnpClients) {
          if (ws.readyState === 1) ws.send(wnpCmd);
        }
        return true;
      }
    }

    return false;
  }
}

function clampSeek(sec, duration) {
  if (duration > 0) return Math.min(duration, Math.max(0, sec));
  return Math.max(0, sec);
}

module.exports = {
  BridgeServer,
  parseClockToSeconds,
};
