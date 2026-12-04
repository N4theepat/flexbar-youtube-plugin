"use strict";

const { EventEmitter } = require("node:events");
const { exec } = require("node:child_process");

const BROWSER_APP_REGEX = /chrome|msedge|brave|firefox|opera|vivaldi|arc|zen|floorp|waterfox|youtube/i;

function buildEncodedPowerShell(script) {
  const encoded = Buffer.from(script, "utf16le").toString("base64");
  return `powershell -NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand ${encoded}`;
}

const VK_MEDIA_NEXT_TRACK = 0xB0;
const VK_MEDIA_PREV_TRACK = 0xB1;
const VK_MEDIA_PLAY_PAUSE = 0xB3;

function sendVirtualKey(vkCode, logger) {
  if (process.platform !== "win32") return false;
  const ps = `$w = Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, int dwExtraInfo);' -Name 'FlexKey' -Namespace 'Win32' -PassThru; $w::keybd_event(${vkCode}, 0, 0, 0); $w::keybd_event(${vkCode}, 0, 2, 0)`;
  exec(buildEncodedPowerShell(ps), { windowsHide: true }, (err) => {
    if (err && logger) logger.debug(`Virtual key ${vkCode} error: ${err.message}`);
  });
  return true;
}

/**
 * Seeks the active Windows 11 SMTC session via WinRT TryChangePlaybackPositionAsync (in 100ns ticks).
 */
function seekViaWinRT(seconds, logger) {
  if (process.platform !== "win32" || !Number.isFinite(seconds)) return false;
  const ticks = Math.max(0, Math.round(seconds * 10000000));
  const ps = `
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
Function Await($WinRtTask, $ResultType) {
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType)
  $netTask = $asTask.Invoke($null, @($WinRtTask))
  $netTask.Wait(1500) | Out-Null
  $netTask.Result
}
[Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager,Windows.Media.Control,ContentType=WindowsRuntime] | Out-Null
$mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$session = $mgr.GetCurrentSession()
if ($null -ne $session) {
  Await ($session.TryChangePlaybackPositionAsync(${ticks})) ([bool]) | Out-Null
}
`;
  exec(buildEncodedPowerShell(ps), { windowsHide: true }, (err) => {
    if (err && logger) logger.debug(`WinRT SMTC seek error: ${err.message}`);
  });
  return true;
}

class SmtcProvider extends EventEmitter {
  constructor(logger = console) {
    super();
    this.logger = logger;
    this.SMTCMonitor = null;
    this.monitor = null;
    this.debounceTimer = null;
    this.available = false;
  }

  start() {
    if (process.platform !== "win32") {
      this.available = false;
      return;
    }

    if (this.monitor) return;

    try {
      const mod = require("@coooookies/windows-smtc-monitor");
      this.SMTCMonitor = mod.SMTCMonitor || mod;
      this.monitor = new this.SMTCMonitor();
      this.available = true;

      const trigger = () => this._scheduleRead(60);
      this.monitor.on("session-media-changed", trigger);
      this.monitor.on("session-playback-changed", trigger);
      this.monitor.on("session-timeline-changed", () => this._scheduleRead(10));
      this.monitor.on("current-session-changed", trigger);
      this.monitor.on("session-added", trigger);
      this.monitor.on("session-removed", trigger);

      this._scheduleRead(50);
      this.logger.info("Windows 11 SMTC Monitor initialized.");
    } catch (err) {
      this.available = false;
      this.logger.warn(`Windows SMTC native monitor unavailable: ${err.message}`);
    }
  }

  stop() {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    if (this.monitor && typeof this.monitor.removeAllListeners === "function") {
      this.monitor.removeAllListeners();
    }
    this.monitor = null;
  }

  _scheduleRead(delayMs = 80) {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      this.emit("smtc-update", this.readBestSession());
    }, delayMs);
    this.debounceTimer.unref?.();
  }

  readBestSession() {
    if (!this.available || !this.SMTCMonitor) return null;

    let sessions = [];
    try {
      sessions = this.SMTCMonitor.getMediaSessions?.() || [];
    } catch {
      sessions = [];
    }

    let chosen = null;

    if (Array.isArray(sessions) && sessions.length > 0) {
      const isPlayingSession = (s) => {
        try {
          const st = s?.playback?.playbackStatus ?? s?.playback?.status;
          return st === 4 || st === "Playing";
        } catch {
          return false;
        }
      };

      // 1. Prefer playing browser/YouTube session
      chosen =
        sessions.find((s) => isPlayingSession(s) && BROWSER_APP_REGEX.test(String(s.sourceAppId || s.appId || ""))) ||
        // 2. Any playing session
        sessions.find((s) => isPlayingSession(s)) ||
        // 3. Paused browser/YouTube session
        sessions.find((s) => BROWSER_APP_REGEX.test(String(s.sourceAppId || s.appId || "")));
    }

    if (!chosen) {
      try {
        chosen = this.SMTCMonitor.getCurrentMediaSession?.() || sessions[0] || null;
      } catch {
        chosen = null;
      }
    }

    if (!chosen) return null;

    try {
      const media = chosen.media || {};
      const timeline = chosen.timeline || {};
      const playback = chosen.playback || {};
      const appId = String(chosen.sourceAppId || chosen.appId || "");

      const title = String(media.title || "").trim();
      if (!title) return null;

      const duration = Math.max(0, Number(timeline.duration ?? timeline.endTime) || 0);
      const rawPosition = Math.max(0, Number(timeline.position) || 0);
      const isPlaying = playback.playbackStatus === 4 || playback.status === "Playing";
      const playbackRate = Number(playback.playbackRate) > 0 ? Number(playback.playbackRate) : 1;
      const thumbBuf = Buffer.isBuffer(media.thumbnail) && media.thumbnail.length > 0 ? media.thumbnail : null;

      const now = Date.now();
      const rawUpdatedAt = Number(timeline.lastUpdatedTime ?? chosen.lastUpdatedTime) || 0;
      const hasValidUpdatedAt = rawUpdatedAt > 1e12 && rawUpdatedAt <= now + 5000 && now - rawUpdatedAt < 24 * 3600 * 1000;

      let position = rawPosition;
      if (isPlaying && hasValidUpdatedAt) {
        const elapsedSec = Math.max(0, (now - rawUpdatedAt) / 1000) * playbackRate;
        position = duration > 0 ? Math.min(duration, rawPosition + elapsedSec) : rawPosition + elapsedSec;
      }

      return {
        source: "windows-smtc",
        appId,
        title,
        channel: String(media.artist || media.albumArtist || "").trim(),
        artBuffer: thumbBuf,
        duration,
        position,
        rawPosition,
        timelineUpdatedAt: hasValidUpdatedAt ? rawUpdatedAt : 0,
        buffered: 0,
        playbackRate,
        isPlaying,
        isLive: false,
        chapters: [],
        currentChapter: "",
        hasTimeline: duration > 0,
        updatedAt: now,
      };
    } catch {
      return null;
    }
  }

  sendCommand(action, value = null, currentPosition = 0, duration = 0) {
    if (process.platform !== "win32") return false;
    switch (action) {
      case "togglePlayPause":
        return sendVirtualKey(VK_MEDIA_PLAY_PAUSE, this.logger);
      case "next":
        return sendVirtualKey(VK_MEDIA_NEXT_TRACK, this.logger);
      case "previous":
        return sendVirtualKey(VK_MEDIA_PREV_TRACK, this.logger);
      case "seekTo":
        return seekViaWinRT(Number(value) || 0, this.logger);
      case "seekBy": {
        const target = Math.max(0, (Number(currentPosition) || 0) + (Number(value) || 0));
        const clamped = duration > 0 ? Math.min(duration, target) : target;
        return seekViaWinRT(clamped, this.logger);
      }
      default:
        return false;
    }
  }
}

module.exports = {
  SmtcProvider,
};
