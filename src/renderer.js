"use strict";

const { createCanvas, loadImage } = require("@napi-rs/canvas");
const { buildCanvasFont } = require("./fontManager");
const { buildTimeDisplay } = require("./timeFormat");

const graphemeSegmenter = new Intl.Segmenter("th", { granularity: "grapheme" });
const wordSegmenter = new Intl.Segmenter("th", { granularity: "word" });

const MARQUEE_GAP = "      •      ";

const TIMELINE_PRESETS = {
  youtube: {
    playedStart: "#FF0033",
    playedEnd: "#FF2A6D",
    buffered: "rgba(255, 255, 255, 0.42)",
    track: "rgba(255, 255, 255, 0.20)",
    knob: "#FF0033",
  },
  youtube_classic: {
    playedStart: "#FF0000",
    playedEnd: "#FF0000",
    buffered: "rgba(255, 255, 255, 0.40)",
    track: "rgba(255, 255, 255, 0.20)",
    knob: "#FF0000",
  },
  minimal_white: {
    playedStart: "#FFFFFF",
    playedEnd: "#FFFFFF",
    buffered: "rgba(255, 255, 255, 0.35)",
    track: "rgba(255, 255, 255, 0.15)",
    knob: "#FFFFFF",
  },
  line_green: {
    playedStart: "#06C755",
    playedEnd: "#2CE074",
    buffered: "rgba(255, 255, 255, 0.36)",
    track: "rgba(255, 255, 255, 0.16)",
    knob: "#06C755",
  },
};

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

function validHex(value, fallback) {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return /^#([0-9a-f]{6}|[0-9a-f]{3})$/i.test(trimmed) ? trimmed : fallback;
}

function cleanVideoTitle(rawTitle, shouldClean = true) {
  let title = String(rawTitle || "").replace(/[\r\n\t]+/g, " ").trim();
  if (!title) return "No video playing";
  if (!shouldClean) return title;
  // Strip browser notification badge like "(3) " and trailing " - YouTube" / " - YouTube Music"
  title = title.replace(/^\(\d+\)\s+/, "");
  title = title.replace(/\s+-\s+YouTube(\s+Music)?$/i, "");
  return title.trim() || "No video playing";
}

function normalizeRenderOptions(globalConfig = {}, keyData = {}) {
  const merged = { ...globalConfig, ...keyData };
  const presetName = merged.timelinePreset || "youtube";
  const basePreset = TIMELINE_PRESETS[presetName] || TIMELINE_PRESETS.youtube;

  const customStart = validHex(merged.timelineColor, basePreset.playedStart);
  const customEnd =
    merged.useTimelineGradient === false
      ? customStart
      : validHex(merged.timelineGradientEnd, presetName === "custom" ? customStart : basePreset.playedEnd);

  return {
    fontFamily: typeof merged.fontFamily === "string" ? merged.fontFamily.trim() : "",
    titleFontSize: Number.isFinite(Number(merged.titleFontSize)) && Number(merged.titleFontSize) >= 11
      ? clamp(Number(merged.titleFontSize), 11, 26)
      : null,
    timeFontSize: Number.isFinite(Number(merged.timeFontSize)) && Number(merged.timeFontSize) >= 9
      ? clamp(Number(merged.timeFontSize), 9, 20)
      : null,

    bgMode: merged.bgMode || "ambient", // "ambient" | "solid" | "youtube_dark"
    bgColor: validHex(merged.bgColor, "#000000"),

    thumbnailMode: merged.thumbnailMode || "auto", // "auto" | "show" | "hide"
    showPlayBadge: merged.showPlayBadge !== false,
    showChannelName: merged.showChannelName !== false,
    showPlaybackRate: merged.showPlaybackRate !== false,
    cleanYoutubeTitle: merged.cleanYoutubeTitle !== false,

    titleColor: validHex(merged.titleColor, "#FFFFFF"),
    channelColor: validHex(merged.channelColor, "#A8A8B3"),
    titleOverflow: merged.titleOverflow || "auto", // "auto" | "marquee" | "wrap_wide" | "ellipsis"
    layoutMode: merged.layoutMode || "auto", // "auto" | "compact" | "standard" | "wide_inline" | "wide_split"

    // Time display options (default: "00:01 / -09:59 / 10:00")
    timePreset: merged.timePreset || "trio",
    timeSeparator: typeof merged.timeSeparator === "string" && merged.timeSeparator ? merged.timeSeparator : " / ",
    padMinutes: merged.padMinutes !== false,
    showCurrentTime: merged.showCurrentTime !== false,
    showRemainingTime: merged.showRemainingTime !== false,
    showTotalTime: merged.showTotalTime !== false,
    currentTimeColor: validHex(merged.currentTimeColor, "#FFFFFF"),
    remainingTimeColor: validHex(merged.remainingTimeColor, "#FF8FA3"),
    totalTimeColor: validHex(merged.totalTimeColor, "#A1A1AA"),
    separatorColor: validHex(merged.separatorColor, "#63636B"),

    // Timeline customization
    timelinePreset: presetName,
    timelinePlayedStart: presetName === "custom" ? customStart : basePreset.playedStart,
    timelinePlayedEnd: presetName === "custom" ? customEnd : basePreset.playedEnd,
    timelineBufferedColor:
      presetName === "custom" && merged.timelineBufferedColor
        ? validHex(merged.timelineBufferedColor, "#787880")
        : basePreset.buffered,
    timelineTrackColor:
      presetName === "custom" && merged.timelineTrackColor
        ? validHex(merged.timelineTrackColor, "#34343A")
        : basePreset.track,
    knobColor:
      presetName === "custom"
        ? validHex(merged.knobColor, customStart)
        : basePreset.knob,
    timelineHeight: clamp(Number(merged.timelineHeight) || 4, 2, 9),
    timelineFullBleed: Boolean(merged.timelineFullBleed),
    timelineRounded: merged.timelineRounded !== false,
    showBuffered: merged.showBuffered !== false,
    showKnob: merged.showKnob !== false,
    knobSize: clamp(Number(merged.knobSize) || 8, 5, 13),
    showChapters: merged.showChapters !== false,

    // Key frame rounded corners & border
    borderRadius:
      merged.borderRadius !== undefined && Number.isFinite(Number(merged.borderRadius))
        ? clamp(Number(merged.borderRadius), 0, 24)
        : 10,
    showBorder: merged.showBorder !== false,
    borderWidth:
      merged.borderWidth !== undefined && Number.isFinite(Number(merged.borderWidth))
        ? clamp(Number(merged.borderWidth), 0, 4)
        : 1.5,
    borderColor: validHex(merged.borderColor, "") || "rgba(255, 255, 255, 0.18)",
  };
}

function splitGraphemes(text) {
  return Array.from(graphemeSegmenter.segment(String(text || "")), (s) => s.segment);
}

function truncateGraphemes(ctx, text, maxWidth) {
  const str = String(text || "");
  if (!str || maxWidth <= 4) return "";
  if (ctx.measureText(str).width <= maxWidth) return str;

  const clusters = splitGraphemes(str);
  while (clusters.length > 0 && ctx.measureText(`${clusters.join("")}…`).width > maxWidth) {
    clusters.pop();
  }
  return clusters.length > 0 ? `${clusters.join("")}…` : "";
}

/**
 * Wraps text into at most 2 grapheme/word-safe lines (preserving Thai syllable clusters).
 */
function wrapTwoLines(ctx, text, maxWidth) {
  const str = String(text || "").trim();
  if (!str || maxWidth <= 10) return [""];
  if (ctx.measureText(str).width <= maxWidth) return [str];

  const segments = Array.from(wordSegmenter.segment(str), (s) => s.segment);
  let line1 = "";
  let idx = 0;

  while (idx < segments.length) {
    const candidate = line1 + segments[idx];
    if (ctx.measureText(candidate).width <= maxWidth) {
      line1 = candidate;
      idx++;
    } else if (!line1) {
      // Single very long token (e.g., Thai phrase without spaces or URL): split by grapheme
      const clusters = splitGraphemes(segments[idx]);
      let fit = "";
      let cIdx = 0;
      while (cIdx < clusters.length && ctx.measureText(fit + clusters[cIdx]).width <= maxWidth) {
        fit += clusters[cIdx];
        cIdx++;
      }
      line1 = fit;
      const leftover = clusters.slice(cIdx).join("") + segments.slice(idx + 1).join("");
      const line2 = truncateGraphemes(ctx, leftover.trimStart(), maxWidth);
      return line2 ? [line1, line2] : [line1];
    } else {
      break;
    }
  }

  const remaining = segments.slice(idx).join("").trimStart();
  if (!remaining) return [line1.trimEnd()];
  const line2 = truncateGraphemes(ctx, remaining, maxWidth);
  return [line1.trimEnd(), line2];
}

function roundRectPath(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (radius === 0) {
    ctx.rect(x, y, w, h);
  } else {
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.lineTo(x + radius, y + h);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.lineTo(x, y + radius);
    ctx.arcTo(x, y, x + w, y, radius);
  }
  ctx.closePath();
}

function extractVibrantColor(img) {
  try {
    const sample = createCanvas(16, 16);
    const sctx = sample.getContext("2d");
    sctx.drawImage(img, 0, 0, 16, 16);
    const pixels = sctx.getImageData(0, 0, 16, 16).data;
    let best = null;
    let bestScore = -1;

    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i];
      const g = pixels[i + 1];
      const b = pixels[i + 2];
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      const sat = max - min;
      const lum = (r + g + b) / 3;
      if (lum < 22 || lum > 240) continue;
      const score = sat * 1.65 + lum * 0.25;
      if (score > bestScore) {
        bestScore = score;
        best = { r, g, b };
      }
    }
    return best || { r: 180, g: 24, b: 48 };
  } catch {
    return { r: 180, g: 24, b: 48 };
  }
}

function drawBackground(ctx, width, height, opts, accentColor) {
  ctx.clearRect(0, 0, width, height);
  if (opts.bgMode === "ambient") {
    const grad = ctx.createLinearGradient(0, 0, width, 0);
    const c = accentColor || { r: 110, g: 18, b: 32 };
    const dim = 0.36;
    const r = Math.round(c.r * dim);
    const g = Math.round(c.g * dim);
    const b = Math.round(c.b * dim);
    grad.addColorStop(0, `rgb(${r}, ${g}, ${b})`);
    grad.addColorStop(0.32, `rgb(${Math.round(r * 0.55)}, ${Math.round(g * 0.55)}, ${Math.round(b * 0.55)})`);
    grad.addColorStop(0.68, "#0A0A0C");
    grad.addColorStop(1, "#000000");
    ctx.fillStyle = grad;
  } else if (opts.bgMode === "youtube_dark") {
    ctx.fillStyle = "#0F0F0F";
  } else {
    ctx.fillStyle = opts.bgColor || "#000000";
  }
  ctx.fillRect(0, 0, width, height);
}

function drawYoutubePlaceholder(ctx, x, y, w, h, radius, isPlaying) {
  ctx.save();
  roundRectPath(ctx, x, y, w, h, radius);
  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  grad.addColorStop(0, "#241217");
  grad.addColorStop(1, "#141418");
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = "rgba(255, 255, 255, 0.10)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Draw crisp YouTube-style rounded play button emblem
  const badgeW = Math.min(30, w * 0.44);
  const badgeH = badgeW * 0.7;
  const bx = x + (w - badgeW) / 2;
  const by = y + (h - badgeH) / 2;
  roundRectPath(ctx, bx, by, badgeW, badgeH, Math.max(4, badgeH * 0.28));
  ctx.fillStyle = isPlaying ? "#FF0033" : "#52525B";
  ctx.fill();

  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  const cx = x + w / 2;
  const cy = y + h / 2;
  const tri = badgeH * 0.26;
  ctx.moveTo(cx - tri * 0.7, cy - tri);
  ctx.lineTo(cx + tri * 1.05, cy);
  ctx.lineTo(cx - tri * 0.7, cy + tri);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawThumbnail(ctx, img, x, y, w, h, radius, opts, isPlaying) {
  if (!img) {
    drawYoutubePlaceholder(ctx, x, y, w, h, radius, isPlaying);
    return;
  }

  ctx.save();
  roundRectPath(ctx, x, y, w, h, radius);
  ctx.clip();

  // Center-crop image to target aspect ratio (automatically strips 4:3 YouTube hqdefault letterbox bars!)
  const targetAspect = w / h;
  const srcAspect = img.width / img.height;
  let sx = 0;
  let sy = 0;
  let sw = img.width;
  let sh = img.height;

  if (srcAspect > targetAspect) {
    sw = img.height * targetAspect;
    sx = (img.width - sw) / 2;
  } else if (srcAspect < targetAspect) {
    sh = img.width / targetAspect;
    sy = (img.height - sh) / 2;
  }

  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);

  if (opts.showPlayBadge) {
    // Subtle corner playback state micro-pill
    const pillSize = 14;
    const px = x + w - pillSize - 3;
    const py = y + h - pillSize - 3;
    roundRectPath(ctx, px, py, pillSize, pillSize, 4);
    ctx.fillStyle = "rgba(0, 0, 0, 0.72)";
    ctx.fill();

    ctx.fillStyle = isPlaying ? "#FF2A55" : "#FFFFFF";
    const cx = px + pillSize / 2;
    const cy = py + pillSize / 2;
    if (isPlaying) {
      ctx.fillRect(cx - 3.2, cy - 3.5, 2.2, 7);
      ctx.fillRect(cx + 1.0, cy - 3.5, 2.2, 7);
    } else {
      ctx.beginPath();
      ctx.moveTo(cx - 2.5, cy - 3.8);
      ctx.lineTo(cx + 3.5, cy);
      ctx.lineTo(cx - 2.5, cy + 3.8);
      ctx.closePath();
      ctx.fill();
    }
  }

  ctx.restore();

  ctx.save();
  roundRectPath(ctx, x + 0.5, y + 0.5, w - 1, h - 1, radius);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.12)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

function drawMarqueeOrFittedTitle(ctx, text, x, baselineY, maxWidth, font, color, offsetPx, overflowMode) {
  if (!text || maxWidth <= 6) return;
  ctx.save();
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  const fullWidth = ctx.measureText(text).width;
  if (fullWidth <= maxWidth) {
    ctx.fillText(text, x, baselineY);
    ctx.restore();
    return;
  }

  if (overflowMode === "ellipsis") {
    ctx.fillText(truncateGraphemes(ctx, text, maxWidth), x, baselineY);
    ctx.restore();
    return;
  }

  ctx.restore();

  // Render scrolling marquee on a dedicated layer so we can apply a smooth edge fade-out mask
  // without affecting the underlying ambient background gradient!
  const layerW = Math.max(8, Math.round(maxWidth));
  const layerH = 30;
  const topY = Math.max(0, Math.round(baselineY - 22));
  const localBaseline = baselineY - topY;

  const layer = createCanvas(layerW, layerH);
  const lctx = layer.getContext("2d");
  lctx.font = font;
  lctx.fillStyle = color;
  lctx.textAlign = "left";
  lctx.textBaseline = "alphabetic";

  const loopUnit = text + MARQUEE_GAP;
  const loopWidth = lctx.measureText(loopUnit).width;
  const normalizedOffset = loopWidth > 0 ? offsetPx % loopWidth : 0;
  const drawX = -normalizedOffset;

  lctx.fillText(loopUnit, drawX, localBaseline);
  if (drawX + loopWidth < layerW) {
    lctx.fillText(loopUnit, drawX + loopWidth, localBaseline);
  }

  // Smooth horizontal fade at right edge (and left edge while actively scrolled)
  const fadeW = Math.min(18, Math.floor(layerW * 0.14));
  if (fadeW >= 4) {
    lctx.globalCompositeOperation = "destination-out";

    const rightFade = lctx.createLinearGradient(layerW - fadeW, 0, layerW, 0);
    rightFade.addColorStop(0, "rgba(0, 0, 0, 0)");
    rightFade.addColorStop(1, "rgba(0, 0, 0, 1)");
    lctx.fillStyle = rightFade;
    lctx.fillRect(layerW - fadeW, 0, fadeW, layerH);

    if (normalizedOffset > 0) {
      const leftFadeW = Math.min(12, fadeW);
      const leftFade = lctx.createLinearGradient(0, 0, leftFadeW, 0);
      leftFade.addColorStop(0, "rgba(0, 0, 0, 1)");
      leftFade.addColorStop(1, "rgba(0, 0, 0, 0)");
      lctx.fillStyle = leftFade;
      lctx.fillRect(0, 0, leftFadeW, layerH);
    }
  }

  ctx.drawImage(layer, x, topY);
}

function measureTimeParts(ctx, parts, font) {
  ctx.font = font;
  let total = 0;
  for (const part of parts) {
    total += ctx.measureText(part.text).width;
  }
  return total;
}

function fitTimeFont(ctx, parts, preferredSize, minSize, maxWidth, fontFamily) {
  let size = preferredSize;
  while (size > minSize) {
    const font = buildCanvasFont({ size, weight: "bold", customFamily: fontFamily });
    if (measureTimeParts(ctx, parts, font) <= maxWidth) {
      return { size, font, width: measureTimeParts(ctx, parts, font) };
    }
    size -= 0.5;
  }
  const font = buildCanvasFont({ size: minSize, weight: "bold", customFamily: fontFamily });
  return { size: minSize, font, width: measureTimeParts(ctx, parts, font) };
}

function drawTimePartsRight(ctx, parts, rightX, baselineY, font, opts) {
  ctx.save();
  ctx.font = font;
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";

  const totalWidth = measureTimeParts(ctx, parts, font);
  let cursorX = rightX - totalWidth;

  for (const part of parts) {
    if (part.role === "current") ctx.fillStyle = opts.currentTimeColor;
    else if (part.role === "remaining") ctx.fillStyle = opts.remainingTimeColor;
    else if (part.role === "total") ctx.fillStyle = opts.totalTimeColor;
    else if (part.role === "live") ctx.fillStyle = "#FF2A55";
    else ctx.fillStyle = opts.separatorColor;

    ctx.fillText(part.text, cursorX, baselineY);
    cursorX += ctx.measureText(part.text).width;
  }
  ctx.restore();
  return totalWidth;
}

/**
 * Draws the customizable YouTube-style timeline bar with:
 * - Track background
 * - Buffered range bar
 * - Played progress bar (solid or modern YouTube red-pink gradient, or thumbnail ambient)
 * - Optional chapter gap notches
 * - Optional YouTube playhead scrubber dot (knob)
 */
function drawYoutubeTimeline(ctx, x, y, width, height, media, opts, accentColor) {
  if (width <= 8) return;

  const duration = Number(media?.duration) || 0;
  const position = Number(media?.position) || 0;
  const buffered = Number(media?.buffered) || 0;
  const isLive = Boolean(media?.isLive);

  const playedRatio = isLive
    ? 1
    : duration > 0
      ? clamp(position / duration, 0, 1)
      : 0;
  const bufferedRatio = isLive
    ? 1
    : duration > 0
      ? clamp(buffered / duration, playedRatio, 1)
      : 0;

  const radius = opts.timelineRounded ? height / 2 : 0;

  let startColor = opts.timelinePlayedStart;
  let endColor = opts.timelinePlayedEnd;
  let knobColor = opts.knobColor;

  if (opts.timelinePreset === "ambient" && accentColor) {
    const boost = (v) => clamp(Math.round(v * 1.25 + 25), 60, 255);
    startColor = `rgb(${boost(accentColor.r)}, ${boost(accentColor.g)}, ${boost(accentColor.b)})`;
    endColor = startColor;
    knobColor = startColor;
  }

  ctx.save();

  // 1. Unplayed base track
  roundRectPath(ctx, x, y, width, height, radius);
  ctx.fillStyle = opts.timelineTrackColor;
  ctx.fill();

  // 2. Buffered progress bar (same as YouTube's translucent light-gray buffer indicator)
  if (opts.showBuffered && bufferedRatio > playedRatio && bufferedRatio > 0) {
    const bufW = Math.max(height, width * bufferedRatio);
    roundRectPath(ctx, x, y, bufW, height, radius);
    ctx.fillStyle = opts.timelineBufferedColor;
    ctx.fill();
  }

  // 3. Played progress bar
  const playedW = playedRatio > 0 ? Math.max(radius * 2, width * playedRatio) : 0;
  if (playedW > 0) {
    roundRectPath(ctx, x, y, playedW, height, radius);
    if (startColor !== endColor) {
      const grad = ctx.createLinearGradient(x, y, x + Math.max(playedW, 40), y);
      grad.addColorStop(0, startColor);
      grad.addColorStop(1, endColor);
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = startColor;
    }
    ctx.fill();
  }

  // 4. YouTube chapter gap notches (2px dark cuts at chapter start timestamps)
  if (opts.showChapters && duration > 0 && Array.isArray(media?.chapters) && media.chapters.length > 1) {
    ctx.fillStyle = "#09090B";
    for (const ch of media.chapters) {
      const startSec = Number(ch?.startTime ?? ch?.start);
      if (!Number.isFinite(startSec) || startSec <= 1 || startSec >= duration - 1) continue;
      const notchX = Math.round(x + (startSec / duration) * width);
      if (notchX > x + 3 && notchX < x + width - 3) {
        ctx.fillRect(notchX - 1, y - 0.5, 2, height + 1);
      }
    }
  }

  // 5. YouTube scrubber dot (playhead knob)
  if (opts.showKnob && (duration > 0 || isLive)) {
    const knobRadius = opts.knobSize / 2;
    const knobX = clamp(x + width * playedRatio, x + knobRadius, x + width - knobRadius);
    const knobY = y + height / 2;

    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, 0.65)";
    ctx.shadowBlur = 3;
    ctx.beginPath();
    ctx.arc(knobX, knobY, knobRadius, 0, Math.PI * 2);
    ctx.fillStyle = knobColor;
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Resolves which responsive layout mode to use based on block width (px) and user preference.
 */
function resolveResponsiveTier(width, opts, titleWidthAtStandard) {
  if (opts.layoutMode && opts.layoutMode !== "auto") {
    return opts.layoutMode;
  }
  if (width < 280) return "compact";
  if (width < 460) return "narrow";
  if (width < 820) return "standard";

  // Wide space (>= 820px):
  // If user chose wrap_wide or title is very long (> single wide line), split mode lets 2 lines of title breathe!
  if (opts.titleOverflow === "wrap_wide" || (opts.titleOverflow === "auto" && width >= 920 && titleWidthAtStandard > width - 130)) {
    return "wide_split";
  }
  return "wide_inline";
}

/**
 * Renders the adaptive Video Info block (60px height, any width from 120px to 2170px).
 * Returns PNG Data URL ready for `plugin.draw(serialNumber, key, "base64", dataUrl)`.
 */
async function renderVideoInfoBlock(media = {}, width = 600, globalConfig = {}, keyData = {}, marqueeOffset = 0) {
  const safeWidth = clamp(Math.round(Number(width) || 600), 120, 2170);
  const height = 60;
  const canvas = createCanvas(safeWidth, height);
  const ctx = canvas.getContext("2d");

  const opts = normalizeRenderOptions(globalConfig, keyData);
  const title = cleanVideoTitle(media.title, opts.cleanYoutubeTitle);
  const channel = opts.showChannelName ? String(media.channel || media.artist || "").trim() : "";
  const chapterTitle = String(media.currentChapter || "").trim();
  const rate = Number(media.playbackRate) || 1;
  const rateBadge = opts.showPlaybackRate && Math.abs(rate - 1) > 0.02 ? `${Number(rate.toFixed(2))}x` : "";

  let thumbImg = media.artImage || null;
  if (!thumbImg && media.artBuffer) {
    try {
      thumbImg = await loadImage(media.artBuffer);
    } catch {
      thumbImg = null;
    }
  }
  const accent = media.accentColor || (thumbImg ? extractVibrantColor(thumbImg) : null);

  ctx.clearRect(0, 0, safeWidth, height);
  ctx.save();
  if (opts.borderRadius > 0) {
    roundRectPath(ctx, 0, 0, safeWidth, height, opts.borderRadius);
    ctx.clip();
  }

  drawBackground(ctx, safeWidth, height, opts, accent);

  const timeDisplay = buildTimeDisplay(
    {
      position: media.position,
      duration: media.duration,
      isLive: media.isLive,
      hasTimeline: media.hasTimeline,
    },
    opts
  );

  // Measure title width at 18px to inform wide auto-tier selection
  const probeFont = buildCanvasFont({ size: opts.titleFontSize || 18, weight: "bold", customFamily: opts.fontFamily });
  ctx.font = probeFont;
  const probeTitleWidth = ctx.measureText(title).width;
  const tier = resolveResponsiveTier(safeWidth, opts, probeTitleWidth);

  // Thumbnail geometry (adaptive by width)
  const wantThumb =
    opts.thumbnailMode === "show"
      ? safeWidth >= 230
      : opts.thumbnailMode === "hide"
        ? false
        : safeWidth >= 420;

  let contentLeft = safeWidth < 260 ? 7 : 10;
  const rightPad = safeWidth < 260 ? 7 : 10;

  if (wantThumb) {
    const isWideThumb = safeWidth >= 500;
    const thumbH = tier === "wide_inline" || tier === "wide_split" ? 48 : 44;
    const thumbW = isWideThumb ? Math.round(thumbH * (16 / 9)) : thumbH;
    const thumbX = 6;
    const thumbY = Math.round((height - (opts.timelineFullBleed ? opts.timelineHeight : 0) - thumbH) / 2);
    drawThumbnail(ctx, thumbImg, thumbX, thumbY, thumbW, thumbH, 6, opts, Boolean(media.isPlaying));
    contentLeft = thumbX + thumbW + 10;
  }

  const contentWidth = Math.max(20, safeWidth - contentLeft - rightPad);

  if (tier === "wide_split" && safeWidth >= 760) {
    // =========================================================================
    // WIDE SPLIT LAYOUT (Large blocks >= 760px with long video titles):
    // Left ~56%: Up to 2 full wrapped lines of Video Title in LINE Seed Sans TH Bold
    // Right ~44%: Crisp 00:01 / -09:59 / 10:00 + Channel/Chapter + Dedicated YouTube Timeline
    // =========================================================================
    const rightPanelWidth = clamp(Math.round(contentWidth * 0.42), 250, 520);
    const gap = 16;
    const leftTitleWidth = Math.max(120, contentWidth - rightPanelWidth - gap);
    const rightPanelX = contentLeft + leftTitleWidth + gap;

    // Subtle vertical separator
    ctx.fillStyle = "rgba(255, 255, 255, 0.10)";
    ctx.fillRect(rightPanelX - Math.round(gap / 2), 9, 1, height - 18);

    // Left: 2-line wrapped Full Video Title (or centered 1-line if short)
    const titleSize = opts.titleFontSize || 16;
    const titleFont = buildCanvasFont({ size: titleSize, weight: "bold", customFamily: opts.fontFamily });
    ctx.font = titleFont;
    const lines = wrapTwoLines(ctx, title, leftTitleWidth);

    ctx.fillStyle = opts.titleColor;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    if (lines.length === 1) {
      ctx.fillText(lines[0], contentLeft, 35);
    } else {
      ctx.fillText(lines[0], contentLeft, 22);
      ctx.fillText(lines[1], contentLeft, 46);
    }

    // Right Top: Channel/Chapter on left + 00:01 / -09:59 / 10:00 on right
    const prefTimeSize = opts.timeFontSize || 14.5;
    const fittedTime = fitTimeFont(ctx, timeDisplay.parts, prefTimeSize, 10, rightPanelWidth, opts.fontFamily);
    const timeUsedW = drawTimePartsRight(ctx, timeDisplay.parts, safeWidth - rightPad, 25, fittedTime.font, opts);

    const metaAvailW = rightPanelWidth - timeUsedW - 10;
    const metaLabel = [chapterTitle || channel, rateBadge].filter(Boolean).join(" • ");
    if (metaLabel && metaAvailW >= 45) {
      ctx.font = buildCanvasFont({ size: 12, weight: "normal", customFamily: opts.fontFamily });
      ctx.fillStyle = opts.channelColor;
      ctx.textAlign = "left";
      ctx.fillText(truncateGraphemes(ctx, metaLabel, metaAvailW), rightPanelX, 25);
    }

    // Right Bottom: Dedicated Spacious YouTube Timeline
    const barH = opts.timelineHeight;
    const barY = Math.round(43 - barH / 2);
    drawYoutubeTimeline(ctx, rightPanelX, barY, rightPanelWidth, barH, media, opts, accent);
  } else if (tier === "wide_inline") {
    // =========================================================================
    // WIDE INLINE YOUTUBE PLAYER BAR (Blocks >= 820px):
    // Top Row: Expansive Full Video Title across full width
    // Bottom Row: [Channel / Chapter]  [==== YouTube Timeline ====]  [00:01 / -09:59 / 10:00]
    // =========================================================================
    const titleSize = opts.titleFontSize || 18.5;
    const titleFont = buildCanvasFont({ size: titleSize, weight: "bold", customFamily: opts.fontFamily });
    const overflowMode = opts.titleOverflow === "auto" ? "marquee" : opts.titleOverflow;

    drawMarqueeOrFittedTitle(ctx, title, contentLeft, 22, contentWidth, titleFont, opts.titleColor, marqueeOffset, overflowMode);

    if (opts.timelineFullBleed) {
      // Bottom-edge full-bleed timeline + spacious metadata & time row above it
      const prefTimeSize = opts.timeFontSize || 14.5;
      const fittedTime = fitTimeFont(ctx, timeDisplay.parts, prefTimeSize, 10, contentWidth, opts.fontFamily);
      const timeW = drawTimePartsRight(ctx, timeDisplay.parts, safeWidth - rightPad, 44, fittedTime.font, opts);

      const metaText = [channel, chapterTitle, rateBadge].filter(Boolean).join("  •  ");
      const metaAvailW = contentWidth - timeW - 14;
      if (metaText && metaAvailW >= 50) {
        ctx.font = buildCanvasFont({ size: 13, weight: "normal", customFamily: opts.fontFamily });
        ctx.fillStyle = opts.channelColor;
        ctx.textAlign = "left";
        ctx.fillText(truncateGraphemes(ctx, metaText, metaAvailW), contentLeft, 44);
      }

      const barH = opts.timelineHeight;
      drawYoutubeTimeline(ctx, 0, height - barH, safeWidth, barH, media, { ...opts, timelineRounded: false }, accent);
    } else {
      // Inline YouTube Timeline flanked by Channel/Chapter on left & 00:01 / -09:59 / 10:00 on right!
      const prefTimeSize = opts.timeFontSize || 14;
      const fittedTime = fitTimeFont(ctx, timeDisplay.parts, prefTimeSize, 10, Math.round(contentWidth * 0.55), opts.fontFamily);
      const timeW = drawTimePartsRight(ctx, timeDisplay.parts, safeWidth - rightPad, 46, fittedTime.font, opts);

      let timelineLeft = contentLeft;
      const metaText = [channel, chapterTitle, rateBadge].filter(Boolean).join(" • ");
      if (metaText) {
        ctx.font = buildCanvasFont({ size: 12.5, weight: "normal", customFamily: opts.fontFamily });
        const maxMetaW = Math.min(220, Math.round((contentWidth - timeW) * 0.36));
        if (maxMetaW >= 55) {
          const fittedMeta = truncateGraphemes(ctx, metaText, maxMetaW);
          ctx.fillStyle = opts.channelColor;
          ctx.textAlign = "left";
          ctx.fillText(fittedMeta, contentLeft, 46);
          timelineLeft = contentLeft + ctx.measureText(fittedMeta).width + 14;
        }
      }

      const timelineRight = safeWidth - rightPad - timeW - 14;
      const inlineBarW = Math.max(60, timelineRight - timelineLeft);
      const barH = opts.timelineHeight;
      const barY = Math.round(41 - barH / 2);
      drawYoutubeTimeline(ctx, timelineLeft, barY, inlineBarW, barH, media, opts, accent);
    }
  } else {
    // =========================================================================
    // COMPACT (< 280px), NARROW (280..459px), & STANDARD (460..819px) LAYOUTS:
    // Row 1: Full Video Title (LINE Seed Sans TH Bold, smooth marquee if overflowing)
    // Row 2: [Channel if fits] + [00:01 / -09:59 / 10:00] (auto-scaled to ALWAYS fit!)
    // Row 3: Customizable YouTube Timeline along the bottom
    // =========================================================================
    const defaultTitleSize = tier === "compact" ? 14.5 : tier === "narrow" ? 16 : 17.5;
    const defaultTimeSize = tier === "compact" ? 11.5 : tier === "narrow" ? 12.5 : 13.5;

    const titleSize = opts.titleFontSize
      ? tier === "compact"
        ? Math.min(opts.titleFontSize, 16)
        : opts.titleFontSize
      : defaultTitleSize;
    const prefTimeSize = opts.timeFontSize
      ? tier === "compact"
        ? Math.min(opts.timeFontSize, 13)
        : opts.timeFontSize
      : defaultTimeSize;

    const titleBaseline = tier === "compact" ? 19 : 20;
    const timeBaseline = tier === "compact" ? 39 : 41;

    const titleFont = buildCanvasFont({ size: titleSize, weight: "bold", customFamily: opts.fontFamily });
    const overflowMode = opts.titleOverflow === "auto" || opts.titleOverflow === "wrap_wide" ? "marquee" : opts.titleOverflow;

    drawMarqueeOrFittedTitle(ctx, title, contentLeft, titleBaseline, contentWidth, titleFont, opts.titleColor, marqueeOffset, overflowMode);

    const fittedTime = fitTimeFont(ctx, timeDisplay.parts, prefTimeSize, 9, contentWidth, opts.fontFamily);
    // In ultra-compact mode when there's no channel, center or right-align cleanly
    const alignRightX =
      tier === "compact" && fittedTime.width < contentWidth - 8
        ? contentLeft + Math.round((contentWidth + fittedTime.width) / 2)
        : safeWidth - rightPad;

    const timeW = drawTimePartsRight(ctx, timeDisplay.parts, alignRightX, timeBaseline, fittedTime.font, opts);

    // Draw channel/rate on the left of Row 2 only when enough breathing room exists
    if (tier !== "compact") {
      const metaText = [rateBadge, chapterTitle || channel].filter(Boolean).join(" • ");
      const metaAvailW = contentWidth - timeW - 10;
      if (metaText && metaAvailW >= 52) {
        ctx.font = buildCanvasFont({ size: Math.max(11, fittedTime.size - 1), weight: "normal", customFamily: opts.fontFamily });
        ctx.fillStyle = opts.channelColor;
        ctx.textAlign = "left";
        ctx.fillText(truncateGraphemes(ctx, metaText, metaAvailW), contentLeft, timeBaseline);
      }
    }

    // Bottom YouTube Timeline
    const barH = opts.timelineHeight;
    if (opts.timelineFullBleed) {
      drawYoutubeTimeline(ctx, 0, height - barH, safeWidth, barH, media, { ...opts, timelineRounded: false }, accent);
    } else {
      const barY = Math.min(height - barH - 2, Math.round(52 - barH / 2));
      drawYoutubeTimeline(ctx, contentLeft, barY, contentWidth, barH, media, opts, accent);
    }
  }

  ctx.restore();

  if (opts.showBorder && opts.borderWidth > 0) {
    const inset = opts.borderWidth / 2;
    ctx.save();
    roundRectPath(
      ctx,
      inset,
      inset,
      safeWidth - opts.borderWidth,
      height - opts.borderWidth,
      Math.max(0, opts.borderRadius - inset)
    );
    ctx.strokeStyle = opts.borderColor;
    ctx.lineWidth = opts.borderWidth;
    ctx.stroke();
    ctx.restore();
  }

  return canvas.toDataURL("image/png");
}

/**
 * Computes whether marquee offset needs to advance on this tick.
 * Returns { changed: boolean, nextOffset: number, nextPauseTicks: number }
 */
function stepMarqueeState(media = {}, width = 600, globalConfig = {}, keyData = {}, state = { offset: 0, pauseTicks: 12 }) {
  const safeWidth = clamp(Math.round(Number(width) || 600), 120, 2170);
  const opts = normalizeRenderOptions(globalConfig, keyData);
  const title = cleanVideoTitle(media.title, opts.cleanYoutubeTitle);

  const scratch = createCanvas(32, 32);
  const ctx = scratch.getContext("2d");

  const probeFont = buildCanvasFont({ size: opts.titleFontSize || 18, weight: "bold", customFamily: opts.fontFamily });
  ctx.font = probeFont;
  const probeW = ctx.measureText(title).width;
  const tier = resolveResponsiveTier(safeWidth, opts, probeW);

  if (tier === "wide_split" || opts.titleOverflow === "ellipsis") {
    return { changed: state.offset !== 0, offset: 0, pauseTicks: 12 };
  }

  const wantThumb =
    opts.thumbnailMode === "show"
      ? safeWidth >= 230
      : opts.thumbnailMode === "hide"
        ? false
        : safeWidth >= 420;

  let contentLeft = safeWidth < 260 ? 7 : 10;
  const rightPad = safeWidth < 260 ? 7 : 10;
  if (wantThumb) {
    const thumbH = tier === "wide_inline" ? 48 : 44;
    const thumbW = safeWidth >= 500 ? Math.round(thumbH * (16 / 9)) : thumbH;
    contentLeft = 6 + thumbW + 10;
  }
  const contentWidth = Math.max(20, safeWidth - contentLeft - rightPad);

  const defaultTitleSize = tier === "compact" ? 14.5 : tier === "narrow" ? 16 : tier === "wide_inline" ? 18.5 : 17.5;
  const titleSize = opts.titleFontSize
    ? tier === "compact"
      ? Math.min(opts.titleFontSize, 16)
      : opts.titleFontSize
    : defaultTitleSize;

  ctx.font = buildCanvasFont({ size: titleSize, weight: "bold", customFamily: opts.fontFamily });
  const textWidth = ctx.measureText(title).width;

  if (textWidth <= contentWidth) {
    return { changed: state.offset !== 0, offset: 0, pauseTicks: 12 };
  }

  if (state.pauseTicks > 0) {
    return { changed: false, offset: state.offset, pauseTicks: state.pauseTicks - 1 };
  }

  const loopWidth = ctx.measureText(title + MARQUEE_GAP).width;
  const speedPx = Number(globalConfig.marqueeStepPx || keyData.marqueeStepPx) || 4;
  const nextOffset = state.offset + speedPx;

  if (nextOffset >= loopWidth) {
    return { changed: true, offset: 0, pauseTicks: 12 };
  }
  return { changed: true, offset: nextOffset, pauseTicks: 0 };
}

/**
 * Renders the Full-Bar 2170x60 Interactive DirectDraw YouTube Player Strip,
 * returning both the PNG dataUrl and exact touch hit-zones for Play/Pause, Prev, Next, -10s, +10s, and Timeline Scrubbing!
 */
async function renderDirectPlayerStrip(media = {}, globalConfig = {}, keyData = {}, marqueeOffset = 0) {
  const width = 2170;
  const height = 60;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const opts = normalizeRenderOptions(globalConfig, keyData);

  let thumbImg = media.artImage || null;
  if (!thumbImg && media.artBuffer) {
    try {
      thumbImg = await loadImage(media.artBuffer);
    } catch {
      thumbImg = null;
    }
  }
  const accent = media.accentColor || (thumbImg ? extractVibrantColor(thumbImg) : null);
  drawBackground(ctx, width, height, opts, accent);

  // Left interactive transport buttons
  const controls = [
    { id: "previous", label: "⏮", w: 66 },
    { id: "rewind", label: "-10s", w: 72 },
    { id: "playPause", label: media.isPlaying ? "❚❚" : "▶", w: 76, primary: true },
    { id: "forward", label: "+10s", w: 72 },
    { id: "next", label: "⏭", w: 66 },
  ];

  const hitZones = { buttons: [], timeline: null };
  let cursorX = 10;
  for (const btn of controls) {
    const bx = cursorX;
    const by = 8;
    const bh = 44;
    roundRectPath(ctx, bx, by, btn.w, bh, 8);
    ctx.fillStyle = btn.primary ? "#FF0033" : "rgba(255, 255, 255, 0.10)";
    ctx.fill();

    ctx.font = buildCanvasFont({ size: btn.id.includes("wind") ? 14 : 16, weight: "bold", customFamily: opts.fontFamily });
    ctx.fillStyle = "#FFFFFF";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(btn.label, bx + btn.w / 2, by + bh / 2 + 1);

    hitZones.buttons.push({ id: btn.id, x0: bx, x1: bx + btn.w, y0: 0, y1: height });
    cursorX += btn.w + 8;
  }

  // Thumbnail
  const thumbX = cursorX + 6;
  const thumbW = 88;
  const thumbH = 50;
  drawThumbnail(ctx, thumbImg, thumbX, 5, thumbW, thumbH, 6, opts, Boolean(media.isPlaying));

  const infoX = thumbX + thumbW + 16;
  const rightPad = 16;
  const infoWidth = width - infoX - rightPad;

  const title = cleanVideoTitle(media.title, opts.cleanYoutubeTitle);
  const titleFont = buildCanvasFont({ size: 19, weight: "bold", customFamily: opts.fontFamily });
  drawMarqueeOrFittedTitle(ctx, title, infoX, 22, infoWidth, titleFont, opts.titleColor, marqueeOffset, "marquee");

  const timeDisplay = buildTimeDisplay(
    {
      position: media.position,
      duration: media.duration,
      isLive: media.isLive,
      hasTimeline: media.hasTimeline,
    },
    opts
  );
  const timeFont = buildCanvasFont({ size: 15, weight: "bold", customFamily: opts.fontFamily });
  const timeW = drawTimePartsRight(ctx, timeDisplay.parts, width - rightPad, 46, timeFont, opts);

  const timelineLeft = infoX;
  const timelineW = Math.max(200, width - rightPad - timeW - 20 - timelineLeft);
  const barH = Math.max(5, opts.timelineHeight);
  const barY = Math.round(41 - barH / 2);

  drawYoutubeTimeline(ctx, timelineLeft, barY, timelineW, barH, media, { ...opts, timelineHeight: barH, knobSize: Math.max(10, opts.knobSize) }, accent);

  // Entire bottom-half & timeline horizontal span acts as touch-to-seek scrubber!
  hitZones.timeline = {
    x0: timelineLeft,
    x1: timelineLeft + timelineW,
    y0: 26,
    y1: height,
  };

  return {
    dataUrl: canvas.toDataURL("image/png"),
    hitZones,
  };
}

module.exports = {
  TIMELINE_PRESETS,
  cleanVideoTitle,
  normalizeRenderOptions,
  extractVibrantColor,
  renderVideoInfoBlock,
  stepMarqueeState,
  renderDirectPlayerStrip,
};
