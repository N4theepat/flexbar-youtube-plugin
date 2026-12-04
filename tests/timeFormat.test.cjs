"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { formatClock, buildTimeDisplay } = require("../src/timeFormat");

test("formats exact user specification: 00:01 / -09:59 / 10:00", () => {
  const res = buildTimeDisplay({ position: 1, duration: 600 });
  assert.equal(res.text, "00:01 / -09:59 / 10:00");
  assert.equal(res.parts.length, 5);
  assert.deepEqual(res.parts[0], { text: "00:01", role: "current" });
  assert.deepEqual(res.parts[2], { text: "-09:59", role: "remaining" });
  assert.deepEqual(res.parts[4], { text: "10:00", role: "total" });
});

test("handles >1 hour videos consistently with HH:MM:SS", () => {
  const res = buildTimeDisplay({ position: 65, duration: 3900 });
  assert.equal(res.text, "00:01:05 / -01:03:55 / 01:05:00");
});

test("handles unpadded preset and parentheses preset", () => {
  const unpadded = buildTimeDisplay({ position: 1, duration: 600 }, { timePreset: "trio_unpadded" });
  assert.equal(unpadded.text, "0:01 / -9:59 / 10:00");

  const parens = buildTimeDisplay({ position: 1, duration: 600 }, { timePreset: "trio_parens" });
  assert.equal(parens.text, "00:01 / 10:00 (-09:59)");
});

test("handles live streams and unknown SMTC timeline cleanly", () => {
  const live = buildTimeDisplay({ position: 754, duration: 0, isLive: true });
  assert.equal(live.text, "● LIVE / 12:34");

  const unknown = buildTimeDisplay({ position: 0, duration: 0, hasTimeline: false });
  assert.equal(unknown.text, "--:-- / ---:-- / --:--");
});

test("clamps negative or overflow positions safely", () => {
  assert.equal(formatClock(-5), "00:00");
  const over = buildTimeDisplay({ position: 650, duration: 600 });
  assert.equal(over.text, "10:00 / -00:00 / 10:00");
});
