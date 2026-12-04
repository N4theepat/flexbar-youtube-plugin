(() => {
  let boundVideo = null;
  let lastSentJson = "";
  let lastSentAt = 0;

  function getVideoId() {
    try {
      const url = new URL(location.href);
      if (url.hostname === "youtu.be") return url.pathname.slice(1);
      if (url.searchParams.get("v")) return url.searchParams.get("v");
      const shortsMatch = url.pathname.match(/\/(shorts|embed|live)\/([a-zA-Z0-9_-]{6,})/);
      if (shortsMatch) return shortsMatch[2];
    } catch {}
    return "";
  }

  function extractTitle() {
    const isMusic = location.hostname === "music.youtube.com";
    if (isMusic) {
      const ytMusicTitle = document.querySelector("ytmusic-player-bar .title")?.textContent?.trim();
      if (ytMusicTitle) return ytMusicTitle;
    }

    const candidates = [
      "ytd-watch-metadata h1 yt-formatted-string",
      "#above-the-fold #title h1",
      "h1.ytd-video-primary-info-renderer",
      "ytd-reel-video-renderer[is-active] h2",
      ".ytp-title-link",
    ];
    for (const sel of candidates) {
      const el = document.querySelector(sel);
      const txt = el?.textContent?.trim();
      if (txt) return txt;
    }

    if (navigator.mediaSession?.metadata?.title) {
      return navigator.mediaSession.metadata.title.trim();
    }

    return document.title.replace(/^\(\d+\)\s+/, "").replace(/\s+-\s+YouTube(\s+Music)?$/i, "").trim();
  }

  function extractChannel() {
    if (location.hostname === "music.youtube.com") {
      const byline = document.querySelector("ytmusic-player-bar .byline")?.textContent?.trim();
      if (byline) return byline.split("•")[0].trim();
    }

    const selectors = [
      "ytd-watch-metadata #owner #channel-name a",
      "#upload-info #channel-name a",
      "ytd-reel-video-renderer[is-active] #channel-name a",
    ];
    for (const sel of selectors) {
      const txt = document.querySelector(sel)?.textContent?.trim();
      if (txt) return txt;
    }

    return navigator.mediaSession?.metadata?.artist?.trim() || "";
  }

  function extractThumbnail(videoId) {
    if (videoId) {
      return `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`;
    }
    const artworks = navigator.mediaSession?.metadata?.artwork;
    if (Array.isArray(artworks) && artworks.length > 0) {
      return artworks[artworks.length - 1].src || "";
    }
    return "";
  }

  function extractBufferedEnd(video) {
    try {
      const ct = video.currentTime || 0;
      const buf = video.buffered;
      for (let i = 0; i < buf.length; i++) {
        if (buf.start(i) <= ct + 0.5 && buf.end(i) >= ct) {
          return buf.end(i);
        }
      }
      return buf.length > 0 ? buf.end(buf.length - 1) : 0;
    } catch {
      return 0;
    }
  }

  function extractCurrentChapterTitle() {
    const ch = document.querySelector(".ytp-chapter-title-content");
    return ch?.textContent?.trim() || "";
  }

  function extractChaptersFromMarkers(duration) {
    if (!duration || !Number.isFinite(duration) || duration <= 0) return [];
    const containers = document.querySelectorAll(".ytp-progress-bar .ytp-chapter-hover-container");
    if (!containers || containers.length <= 1) return [];

    let totalPx = 0;
    const widths = [];
    containers.forEach((el) => {
      const w = el.getBoundingClientRect().width || parseFloat(el.style.width) || 0;
      widths.push(w);
      totalPx += w;
    });
    if (totalPx <= 0) return [];

    const chapters = [];
    let accPx = 0;
    for (let i = 0; i < widths.length; i++) {
      chapters.push({ startTime: Math.round((accPx / totalPx) * duration) });
      accPx += widths[i];
    }
    return chapters;
  }

  function isLiveStream(video) {
    if (!Number.isFinite(video.duration)) return true;
    const badge = document.querySelector(".ytp-live-badge");
    if (badge && badge.offsetParent !== null && !badge.hasAttribute("disabled")) {
      return true;
    }
    return false;
  }

  function collectAndSend(force = false) {
    const video = document.querySelector("video.html5-main-video") || document.querySelector("video");
    if (!video || (!video.src && video.readyState === 0)) return;

    const videoId = getVideoId();
    const title = extractTitle();
    if (!title || title === "YouTube") return;

    const live = isLiveStream(video);
    const duration = live ? 0 : Number.isFinite(video.duration) ? video.duration : 0;
    const currentTime = Number.isFinite(video.currentTime) ? video.currentTime : 0;
    const isPlaying = !video.paused && !video.ended;

    const payload = {
      hasVideo: true,
      videoId,
      title,
      channel: extractChannel(),
      thumbnailUrl: extractThumbnail(videoId),
      duration,
      currentTime,
      buffered: extractBufferedEnd(video),
      playbackRate: video.playbackRate || 1,
      isPlaying,
      isLive: live,
      currentChapter: extractCurrentChapterTitle(),
      chapters: extractChaptersFromMarkers(duration),
    };

    const now = Date.now();
    const signature = JSON.stringify({
      t: payload.title,
      c: payload.channel,
      p: payload.isPlaying,
      d: Math.round(payload.duration),
      s: Math.floor(payload.currentTime),
      r: payload.playbackRate,
      ch: payload.currentChapter,
    });

    if (!force && signature === lastSentJson && now - lastSentAt < 2500) {
      return;
    }
    lastSentJson = signature;
    lastSentAt = now;

    try {
      chrome.runtime.sendMessage({ type: "yt-state", payload });
    } catch {}
  }

  function attachVideoListeners() {
    const video = document.querySelector("video.html5-main-video") || document.querySelector("video");
    if (!video || video === boundVideo) return;
    boundVideo = video;

    const immediateEvents = ["play", "pause", "seeked", "ratechange", "loadedmetadata", "durationchange"];
    for (const ev of immediateEvents) {
      video.addEventListener(ev, () => collectAndSend(true), { passive: true });
    }
    video.addEventListener("timeupdate", () => collectAndSend(false), { passive: true });
    collectAndSend(true);
  }

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type !== "command") return;
    const video = document.querySelector("video.html5-main-video") || document.querySelector("video");
    if (!video) return;

    switch (msg.action) {
      case "togglePlayPause":
        if (video.paused) video.play().catch(() => {});
        else video.pause();
        break;
      case "seekTo":
        if (Number.isFinite(Number(msg.value))) {
          video.currentTime = Math.max(0, Math.min(video.duration || Infinity, Number(msg.value)));
        }
        break;
      case "seekBy":
        if (Number.isFinite(Number(msg.value))) {
          video.currentTime = Math.max(0, Math.min(video.duration || Infinity, video.currentTime + Number(msg.value)));
        }
        break;
      case "next": {
        const nextBtn = document.querySelector(".ytp-next-button, ytmusic-player-bar .next-button");
        if (nextBtn) nextBtn.click();
        break;
      }
      case "previous": {
        if (video.currentTime > 4) {
          video.currentTime = 0;
        } else {
          const prevBtn = document.querySelector(".ytp-prev-button, ytmusic-player-bar .previous-button");
          if (prevBtn) prevBtn.click();
          else history.back();
        }
        break;
      }
    }
    setTimeout(() => collectAndSend(true), 60);
  });

  window.addEventListener("yt-navigate-finish", () => {
    setTimeout(() => {
      attachVideoListeners();
      collectAndSend(true);
    }, 300);
  });

  setInterval(() => {
    attachVideoListeners();
    collectAndSend(false);
  }, 800);

  attachVideoListeners();
})();
