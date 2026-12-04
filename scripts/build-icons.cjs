"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { createCanvas } = require("@napi-rs/canvas");

const iconsDir = path.resolve(__dirname, "..", "browser-extension", "icons");
fs.mkdirSync(iconsDir, { recursive: true });

for (const size of [16, 48, 128]) {
  const canvas = createCanvas(size, size);
  const ctx = canvas.getContext("2d");

  const r = size * 0.22;
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(size - r, 0);
  ctx.arcTo(size, 0, size, r, r);
  ctx.lineTo(size, size - r);
  ctx.arcTo(size, size, size - r, size, r);
  ctx.lineTo(r, size);
  ctx.arcTo(0, size, 0, size - r, r);
  ctx.lineTo(0, r);
  ctx.arcTo(0, 0, r, 0, r);
  ctx.closePath();

  const bg = ctx.createLinearGradient(0, 0, size, size);
  bg.addColorStop(0, "#FF0033");
  bg.addColorStop(1, "#C80048");
  ctx.fillStyle = bg;
  ctx.fill();

  // White play triangle
  ctx.fillStyle = "#FFFFFF";
  ctx.beginPath();
  ctx.moveTo(size * 0.36, size * 0.25);
  ctx.lineTo(size * 0.72, size * 0.46);
  ctx.lineTo(size * 0.36, size * 0.67);
  ctx.closePath();
  ctx.fill();

  // Bottom Flexbar timeline accent bar
  const barY = size * 0.79;
  const barH = Math.max(2, size * 0.08);
  ctx.fillStyle = "rgba(255,255,255,0.38)";
  ctx.fillRect(size * 0.16, barY, size * 0.68, barH);
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(size * 0.16, barY, size * 0.44, barH);

  fs.writeFileSync(path.join(iconsDir, `icon${size}.png`), canvas.toBuffer("image/png"));
}

console.log("Generated browser-extension icons (16, 48, 128).");
