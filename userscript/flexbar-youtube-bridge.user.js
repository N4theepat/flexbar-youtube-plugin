// ==UserScript==
// @name         FlexTube — Flexbar YouTube Timeline & Video Info Bridge
// @namespace    https://github.com/ENIAC-Tech/FlexDesigner
// @version      1.0.0
// @description  Streams real-time YouTube Full Title, Timeline (00:01 / -09:59 / 10:00), Buffered Bar, Chapters, and Seek Controls to ENIAC Flexbar on Windows 11.
// @author       FlexTube
// @match        *://www.youtube.com/*
// @match        *://m.youtube.com/*
// @match        *://music.youtube.com/*
// @grant        GM_xmlhttpRequest
// @connect      127.0.0.1
// @connect      localhost
// @run-at       document-idle
// ==/UserScript==

(function () {
  "use strict";

  const PORT = 29745;
  const TAB_ID = "http-userscript-" + Math.random().toString(36).slice(2, 9);
  let ws = null;
  let boundVideo = null;
  let lastSig = "";
  let lastSentAt = 0;

  function connectWs() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    try {
      ws = new WebSocket(`ws://127.0.0.1:${PORT}`);
      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.type === "command") applyCommand(msg);
        } catch {}
      };
      ws.onclose = () => {
        ws = null;
      };
      ws.onerror = () => {};
    } catch {
      ws = null;
    }
  }

  function postViaHttp(payload) {
    const url = `http://127.0.0.1:${PORT}/update`;
    const body = JSON.stringify(payload);
    if (typeof GM_xmlhttpRequest === "function") {
      GM_xmlhttpRequest({
        method: "POST",
        url,
        headers: { "Content-Type": "application/json" },
        data: body,
        onload: (res) => {
          try {
            const data = JSON.parse(res.responseText || "{}");
            if (Array.isArray(data.commands)) data.commands.forEach(applyCommand);
          } catch {}
        },
      });
    } else {
      fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body })
        .then((r) => r.json())
        .then((d) => Array.isArray(d?.commands) && d.commands.forEach(applyCommand))
        .catch(() => {});
    }
  }

  function getVideoId() {
    try {
      const u = new URL(location.href);
      if (u.searchParams.get("v")) return u.searchParams.get("v");
      const m = u.pathname.match(/\/(shorts|embed|live)\/([a-zA-Z0-9_-]{6,})/);
      if (m) return m[2];
    } catch {}
    return "";
  }

  function getTitle() {
    if (location.hostname === "music.youtube.com") {
      const t = document.querySelector("ytmusic-player-bar .title")?.textContent?.trim();
      if (t) return t;
    }
    const el =
      document.querySelector("ytd-watch-metadata h1 yt-formatted-string") ||
      document.querySelector("#above-the-fold #title h1") ||
      document.querySelector(".ytp-title-link");
    return (
      el?.textContent?.trim() ||
      navigator.mediaSession?.metadata?.title?.trim() ||
      document.title.replace(/^\(\d+\)\s+/, "").replace(/\s+-\s+YouTube(\s+Music)?$/i, "").trim()
    );
  }

  function getChannel() {
    const el =
      document.querySelector("ytd-watch-metadata #owner #channel-name a") ||
      document.querySelector("ytmusic-player-bar .byline");
    return el?.textContent?.split("•")[0]?.trim() || navigator.mediaSession?.metadata?.artist?.trim() || "";
  }

  function getBufferedEnd(video) {
    try {
      const ct = video.currentTime || 0;
      const b = video.buffered;
      for (let i = 0; i < b.length; i++) {
        if (b.start(i) <= ct + 0.5 && b.end(i) >= ct) return b.end(i);
      }
      return b.length > 0 ? b.end(b.length - 1) : 0;
    } catch {
      return 0;
    }
  }

  function applyCommand(cmd) {
    const video = document.querySelector("video.html5-main-video") || document.querySelector("video");
    if (!video || !cmd) return;
    if (cmd.action === "togglePlayPause") {
      if (video.paused) video.play().catch(() => {});
      else video.pause();
    } else if (cmd.action === "seekTo" && Number.isFinite(Number(cmd.value))) {
      video.currentTime = Math.max(0, Math.min(video.duration || Infinity, Number(cmd.value)));
    } else if (cmd.action === "seekBy" && Number.isFinite(Number(cmd.value))) {
      video.currentTime = Math.max(0, Math.min(video.duration || Infinity, video.currentTime + Number(cmd.value)));
    } else if (cmd.action === "next") {
      document.querySelector(".ytp-next-button, ytmusic-player-bar .next-button")?.click();
    } else if (cmd.action === "previous") {
      if (video.currentTime > 4) video.currentTime = 0;
      else document.querySelector(".ytp-prev-button, ytmusic-player-bar .previous-button")?.click();
    }
    setTimeout(() => sync(true), 60);
  }

  function sync(force = false) {
    const video = document.querySelector("video.html5-main-video") || document.querySelector("video");
    if (!video || (!video.src && video.readyState === 0)) return;
    const title = getTitle();
    if (!title || title === "YouTube") return;

    const badge = document.querySelector(".ytp-live-badge");
    const isLive = !Number.isFinite(video.duration) || Boolean(badge && badge.offsetParent !== null && !badge.hasAttribute("disabled"));
    const videoId = getVideoId();

    const payload = {
      tabId: TAB_ID,
      hasVideo: true,
      videoId,
      title,
      channel: getChannel(),
      thumbnailUrl: videoId ? `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` : "",
      duration: isLive ? 0 : Number.isFinite(video.duration) ? video.duration : 0,
      currentTime: Number.isFinite(video.currentTime) ? video.currentTime : 0,
      buffered: getBufferedEnd(video),
      playbackRate: video.playbackRate || 1,
      isPlaying: !video.paused && !video.ended,
      isLive,
      currentChapter: document.querySelector(".ytp-chapter-title-content")?.textContent?.trim() || "",
    };

    const sig = `${payload.title}|${payload.isPlaying}|${Math.floor(payload.currentTime)}|${Math.round(payload.duration)}`;
    const now = Date.now();
    if (!force && sig === lastSig && now - lastSentAt < 2500) return;
    lastSig = sig;
    lastSentAt = now;

    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    } else {
      connectWs();
      postViaHttp(payload);
    }
  }

  function bindVideo() {
    const video = document.querySelector("video.html5-main-video") || document.querySelector("video");
    if (!video || video === boundVideo) return;
    boundVideo = video;
    ["play", "pause", "seeked", "ratechange", "loadedmetadata", "durationchange"].forEach((ev) =>
      video.addEventListener(ev, () => sync(true), { passive: true })
    );
    video.addEventListener("timeupdate", () => sync(false), { passive: true });
    sync(true);
  }

  window.addEventListener("yt-navigate-finish", () => setTimeout(() => { bindVideo(); sync(true); }, 300));
  window.addEventListener("beforeunload", () => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "tab-closed", tabId: TAB_ID }));
    }
  });

  connectWs();
  setInterval(() => {
    bindVideo();
    sync(false);
  }, 800);
})();
