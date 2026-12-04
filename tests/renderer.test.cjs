"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { createCanvas } = require("@napi-rs/canvas");
const { initFonts, getFontStatus } = require("../src/fontManager");
const { renderVideoInfoBlock, stepMarqueeState, renderDirectPlayerStrip } = require("../src/renderer");

const resourcesDir = path.resolve(__dirname, "..", "com.flextube.youtube.plugin", "resources");

function makeSampleThumbBuffer() {
  const c = createCanvas(320, 180);
  const ctx = c.getContext("2d");
  const grad = ctx.createLinearGradient(0, 0, 320, 180);
  grad.addColorStop(0, "#E11D48");
  grad.addColorStop(0.5, "#7C3AED");
  grad.addColorStop(1, "#0F172A");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 320, 180);
  return c.toBuffer("image/png");
}

test("initializes LINE Seed Sans TH Bold font from resources/Windows", () => {
  const st = initFonts(resourcesDir);
  assert.equal(st.requestedFont, "LINE Seed Sans TH Bold");
  assert.ok(st.bundledFound || st.windowsInstalledFound, "Should register LINE Seed Sans TH Bold");
  assert.ok(getFontStatus().registeredPaths.length > 0);
});

test("renders adaptive Video Info block cleanly across XS, S, M, L, XL widths with Thai + English title", async () => {
  initFonts(resourcesDir);
  const sampleMedia = {
    title: "สรุปวิธีจัดโต๊ะคอมพิวเตอร์ 2026 + รีวิว ENIAC Flexbar แบบจัดเต็ม! (Full Setup Guide) - YouTube",
    channel: "Tech Studio TH",
    currentChapter: "Flexbar Custom Plugin",
    position: 1,
    duration: 600,
    buffered: 195,
    playbackRate: 1.25,
    isPlaying: true,
    isLive: false,
    hasTimeline: true,
    chapters: [{ startTime: 0 }, { startTime: 120 }, { startTime: 310 }, { startTime: 480 }],
    artBuffer: makeSampleThumbBuffer(),
  };

  for (const width of [180, 260, 360, 600, 960, 1400]) {
    const dataUrl = await renderVideoInfoBlock(sampleMedia, width, {}, {}, 0);
    assert.ok(dataUrl.startsWith("data:image/png;base64,"), `Expected PNG data URL for width=${width}`);
    const pngBuf = Buffer.from(dataUrl.split(",")[1], "base64");
    assert.ok(pngBuf.length > 800, `Expected non-empty PNG buffer for width=${width}`);
    // Check PNG IHDR width & height (bytes 16..23)
    assert.equal(pngBuf.readUInt32BE(16), width);
    assert.equal(pngBuf.readUInt32BE(20), 60);
  }
});

test("steps marquee when title overflows narrow block and pauses/stops when it fits wide block", () => {
  initFonts(resourcesDir);
  const media = {
    title: "Very Long YouTube Video Title That Definitely Overflows A 260px Narrow Block On Flexbar",
    position: 45,
    duration: 600,
  };
  const step1 = stepMarqueeState(media, 260, {}, {}, { offset: 0, pauseTicks: 0 });
  assert.equal(step1.changed, true);
  assert.ok(step1.offset > 0);

  const wideFits = stepMarqueeState({ title: "Short Title", position: 1, duration: 600 }, 1200, {}, {}, { offset: 20, pauseTicks: 0 });
  assert.equal(wideFits.offset, 0);
});

test("renders 2170x60 DirectDraw interactive player strip with valid timeline hit-zone", async () => {
  initFonts(resourcesDir);
  const { dataUrl, hitZones } = await renderDirectPlayerStrip({
    title: "Testing Full Strip DirectDraw Interactive Scrubber",
    position: 150,
    duration: 600,
    buffered: 300,
    isPlaying: true,
  });
  assert.ok(dataUrl.startsWith("data:image/png;base64,"));
  assert.ok(hitZones.timeline.x1 > hitZones.timeline.x0 + 400);
  assert.equal(hitZones.buttons.length, 5);
});

test("renders Video Info key with rounded transparent outer corners by default", async () => {
  initFonts(resourcesDir);
  const { loadImage } = require("@napi-rs/canvas");
  const dataUrl = await renderVideoInfoBlock(
    { title: "Rounded Key Test", position: 10, duration: 120, isPlaying: true },
    360,
    {},
    { bgMode: "youtube_dark", borderRadius: 10, showBorder: true },
    0
  );
  const pngBuf = Buffer.from(dataUrl.split(",")[1], "base64");
  const img = await loadImage(pngBuf);
  const c = createCanvas(360, 60);
  const ctx = c.getContext("2d");
  ctx.drawImage(img, 0, 0);
  const cornerAlpha = ctx.getImageData(0, 0, 1, 1).data[3];
  const centerAlpha = ctx.getImageData(180, 30, 1, 1).data[3];
  assert.equal(cornerAlpha, 0, "Outer corner (0,0) should be transparent for rounded key border");
  assert.equal(centerAlpha, 255, "Center of key should be opaque");
});
