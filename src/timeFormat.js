"use strict";

/**
 * Formats seconds into zero-padded MM:SS or HH:MM:SS (matching YouTube & user spec 00:01 / -09:59 / 10:00).
 * @param {number} seconds
 * @param {object} [options]
 * @param {boolean} [options.padMinutes=true] - Pad minutes to 2 digits (00:01 vs 0:01)
 * @param {boolean} [options.forceHours=false] - Force HH:MM:SS when total duration >= 3600s
 * @param {string} [options.prefix=""] - Prefix such as "-" for remaining time
 * @returns {string}
 */
function formatClock(seconds, options = {}) {
  const { padMinutes = true, forceHours = false, prefix = "" } = options;
  if (!Number.isFinite(seconds) || seconds < 0) {
    return `${prefix}${forceHours ? "00:00:00" : padMinutes ? "00:00" : "0:00"}`;
  }

  const total = Math.max(0, Math.floor(seconds));
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;

  const secStr = String(secs).padStart(2, "0");

  if (hrs > 0 || forceHours) {
    const hrStr = padMinutes ? String(hrs).padStart(2, "0") : String(hrs);
    const minStr = String(mins).padStart(2, "0");
    return `${prefix}${hrStr}:${minStr}:${secStr}`;
  }

  const minStr = padMinutes ? String(mins).padStart(2, "0") : String(mins);
  return `${prefix}${minStr}:${secStr}`;
}

/**
 * Builds structured time segments and full string for rendering.
 * Default preset ("trio") produces: "00:01 / -09:59 / 10:00"
 *
 * @param {object} timing
 * @param {number} timing.position - Current playback position in seconds
 * @param {number} timing.duration - Full video length in seconds
 * @param {boolean} [timing.isLive=false] - True if YouTube video is a live stream
 * @param {boolean} [timing.hasTimeline=true] - False if browser SMTC has not reported duration yet
 * @param {object} [config]
 * @returns {{ text: string, parts: Array<{ text: string, role: string }> }}
 */
function buildTimeDisplay(timing = {}, config = {}) {
  const preset = config.timePreset || "trio";
  const separator = typeof config.timeSeparator === "string" && config.timeSeparator.length > 0
    ? config.timeSeparator
    : " / ";
  const padMinutes = preset === "trio_unpadded" ? false : config.padMinutes !== false;

  const isLive = Boolean(timing.isLive);
  const rawDuration = Number(timing.duration);
  const rawPosition = Number(timing.position);
  const hasValidDuration = Number.isFinite(rawDuration) && rawDuration > 0;

  if (isLive) {
    const liveElapsed = Number.isFinite(rawPosition) && rawPosition > 0
      ? formatClock(rawPosition, { padMinutes })
      : "";
    const parts = [{ text: "● LIVE", role: "live" }];
    if (liveElapsed) {
      parts.push({ text: separator, role: "sep" });
      parts.push({ text: liveElapsed, role: "current" });
    }
    return {
      text: parts.map((p) => p.text).join(""),
      parts,
    };
  }

  if (!hasValidDuration && timing.hasTimeline === false) {
    const placeholder = padMinutes ? "--:--" : "-:--";
    if (preset === "current_total" || preset === "current_remaining") {
      const parts = [
        { text: placeholder, role: "current" },
        { text: separator, role: "sep" },
        { text: placeholder, role: "total" },
      ];
      return { text: parts.map((p) => p.text).join(""), parts };
    }
    const parts = [
      { text: placeholder, role: "current" },
      { text: separator, role: "sep" },
      { text: `-${placeholder}`, role: "remaining" },
      { text: separator, role: "sep" },
      { text: placeholder, role: "total" },
    ];
    return { text: parts.map((p) => p.text).join(""), parts };
  }

  const durationSec = hasValidDuration ? Math.max(0, Math.round(rawDuration)) : 0;
  const clampedPosSec = hasValidDuration
    ? Math.min(durationSec, Math.max(0, Math.floor(Number.isFinite(rawPosition) ? rawPosition : 0)))
    : Math.max(0, Math.floor(Number.isFinite(rawPosition) ? rawPosition : 0));
  const remainingSec = Math.max(0, durationSec - clampedPosSec);
  const forceHours = durationSec >= 3600 || clampedPosSec >= 3600;

  const currentStr = formatClock(clampedPosSec, { padMinutes, forceHours });
  const remainingStr = formatClock(remainingSec, { padMinutes, forceHours, prefix: "-" });
  const totalStr = formatClock(durationSec, { padMinutes, forceHours });

  if (preset === "trio_parens") {
    const parts = [
      { text: currentStr, role: "current" },
      { text: separator, role: "sep" },
      { text: totalStr, role: "total" },
      { text: ` (${remainingStr})`, role: "remaining" },
    ];
    return { text: parts.map((p) => p.text).join(""), parts };
  }

  const showCurrent = preset === "remaining_only" ? false : config.showCurrentTime !== false;
  const showRemaining =
    preset === "current_total" ? false : config.showRemainingTime !== false;
  const showTotal =
    preset === "current_remaining" || preset === "remaining_only"
      ? false
      : config.showTotalTime !== false;

  const items = [];
  if (showCurrent) items.push({ text: currentStr, role: "current" });
  if (showRemaining) items.push({ text: remainingStr, role: "remaining" });
  if (showTotal) items.push({ text: totalStr, role: "total" });

  if (items.length === 0) {
    items.push({ text: currentStr, role: "current" });
  }

  const parts = [];
  items.forEach((item, index) => {
    if (index > 0) {
      parts.push({ text: separator, role: "sep" });
    }
    parts.push(item);
  });

  return {
    text: parts.map((p) => p.text).join(""),
    parts,
  };
}

module.exports = {
  formatClock,
  buildTimeDisplay,
};
