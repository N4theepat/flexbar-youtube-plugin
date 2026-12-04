"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createCanvas, loadImage } = require("@napi-rs/canvas");
const { initFonts, buildCanvasFont } = require("../src/fontManager");
const { renderVideoInfoBlock } = require("../src/renderer");

const root = path.resolve(__dirname, "..");
const resourcesDir = path.join(root, "com.flextube.youtube.plugin", "resources");
const outDir = path.join(root, "previews");

function generateSyntheticYoutubeThumb() {
  const c = createCanvas(320, 180);
  const ctx = c.getContext("2d");

  const bg = ctx.createLinearGradient(0, 0, 320, 180);
  bg.addColorStop(0, "#B91C1C");
  bg.addColorStop(0.45, "#6D28D9");
  bg.addColorStop(1, "#0F172A");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 320, 180);

  // Decorative studio glow circles
  ctx.fillStyle = "rgba(255, 42, 109, 0.35)";
  ctx.beginPath();
  ctx.arc(245, 55, 65, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#FFFFFF";
  ctx.font = buildCanvasFont({ size: 28, weight: "bold" });
  ctx.fillText("FLEXBAR", 22, 85);
  ctx.fillStyle = "#FCA5A5";
  ctx.font = buildCanvasFont({ size: 20, weight: "bold" });
  ctx.fillText("SETUP 2026", 22, 118);

  return c.toBuffer("image/png");
}

async function main() {
  initFonts(resourcesDir);
  fs.mkdirSync(outDir, { recursive: true });

  const thumbBuf = generateSyntheticYoutubeThumb();

  const sampleVideo = {
    title: "รีวิวจัดเต็ม ENIAC Flexbar บน Windows 11 + แต่งปุ่มลัด YouTube สุดล้ำ! (Full Desk Setup Guide 2026)",
    channel: "N4 Studio TH",
    currentChapter: "Adaptive Plugin Demo",
    position: 1,
    duration: 600,
    buffered: 245,
    playbackRate: 1,
    isPlaying: true,
    isLive: false,
    hasTimeline: true,
    chapters: [{ startTime: 0 }, { startTime: 95 }, { startTime: 260 }, { startTime: 440 }],
    artBuffer: thumbBuf,
  };

  const cases = [
    { label: "1. Ultra-Compact Block (220 × 60 px) — Fits Title + 00:01 / -09:59 / 10:00 + YouTube Timeline", width: 220, pos: 1, keyData: {} },
    { label: "2. Narrow Block (360 × 60 px) — Smooth Edge-Faded Marquee Title + 00:01 / -09:59 / 10:00", width: 360, pos: 1, keyData: {} },
    { label: "3. Standard Block (600 × 60 px, Default) — 16:9 Thumbnail + YouTube Red-Pink Gradient + Chapters", width: 600, pos: 222, keyData: {} },
    { label: "4. Wide Inline Block (980 × 60 px) — Expansive Single-Line Title + Inline YouTube Scrubber Bar", width: 980, pos: 222, keyData: { layoutMode: "wide_inline" } },
    { label: "5. Wide Split Block (980 × 60 px, Auto on Long Titles) — 2-Line Full Title + Dedicated Timeline Panel", width: 980, pos: 1, keyData: { layoutMode: "wide_split" } },
    { label: "6. Custom LINE Green Timeline Theme (600 × 60 px) — Customizable Colors, Thickness & Scrubber Dot", width: 600, pos: 340, keyData: { timelinePreset: "line_green", timelineHeight: 5, knobSize: 10 } },
  ];

  const sheetW = 1040;
  const rowStride = 104;
  const sheetH = 60 + cases.length * rowStride;
  const sheet = createCanvas(sheetW, sheetH);
  const sctx = sheet.getContext("2d");

  sctx.fillStyle = "#141419";
  sctx.fillRect(0, 0, sheetW, sheetH);

  sctx.fillStyle = "#F4F4F6";
  sctx.font = buildCanvasFont({ size: 18, weight: "bold" });
  sctx.fillText("FlexTube — Adaptive YouTube Video Info Plugin Preview (LINE Seed Sans TH Bold)", 28, 36);

  let y = 58;
  for (let i = 0; i < cases.length; i++) {
    const c = cases[i];
    sctx.fillStyle = "#A1A1AA";
    sctx.font = buildCanvasFont({ size: 12.5, weight: "normal" });
    sctx.fillText(c.label, 28, y + 16);

    const videoForCase = { ...sampleVideo, position: c.pos, buffered: Math.min(600, c.pos + 150) };
    const dataUrl = await renderVideoInfoBlock(videoForCase, c.width, {}, c.keyData, 0);
    const buf = Buffer.from(dataUrl.split(",")[1], "base64");
    const singleFile = path.join(outDir, `preview-${i + 1}-${c.width}w.png`);
    fs.writeFileSync(singleFile, buf);

    const img = await loadImage(buf);
    // Hardware bezel frame around each 60px strip
    sctx.save();
    sctx.strokeStyle = "#32323E";
    sctx.lineWidth = 2;
    sctx.strokeRect(27, y + 25, c.width + 2, 62);
    sctx.drawImage(img, 28, y + 26);
    sctx.restore();

    y += rowStride;
  }

  const sheetPath = path.join(outDir, "adaptive-showcase.png");
  fs.writeFileSync(sheetPath, sheet.toBuffer("image/png"));
  console.log(`Generated showcase: ${sheetPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
