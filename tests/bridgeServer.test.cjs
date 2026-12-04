"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const WebSocket = require("ws");
const { BridgeServer } = require("../src/bridgeServer");

const silentLogger = { info() {}, warn() {}, debug() {}, error() {} };

test("YouTube Bridge receives WebSocket state and dispatches seekTo / togglePlayPause commands", async () => {
  const ytPort = 39101;
  const wnpPort = 39102;
  const bridge = new BridgeServer(silentLogger);
  bridge.configure({ youtubePort: ytPort, wnpPort, enableWnp: true });
  bridge.start();

  try {
    await new Promise((r) => setTimeout(r, 120));

    const updates = [];
    bridge.on("youtube-update", (u) => updates.push(u));

    const client = new WebSocket(`ws://127.0.0.1:${ytPort}`);
    await new Promise((resolve, reject) => {
      client.once("open", resolve);
      client.once("error", reject);
    });

    const receivedCommands = [];
    client.on("message", (raw) => {
      receivedCommands.push(JSON.parse(String(raw)));
    });

    client.send(
      JSON.stringify({
        tabId: "tab-42",
        hasVideo: true,
        videoId: "dQw4w9WgXcQ",
        title: "Sample YouTube Video",
        channel: "Sample Channel",
        duration: 600,
        currentTime: 1,
        buffered: 120,
        isPlaying: true,
      })
    );

    await new Promise((r) => setTimeout(r, 80));
    assert.ok(updates.length >= 1);
    assert.equal(updates[updates.length - 1].title, "Sample YouTube Video");
    assert.equal(updates[updates.length - 1].position, 1);
    assert.equal(updates[updates.length - 1].duration, 600);

    const dispatched = bridge.sendCommand("seekTo", 240);
    assert.equal(dispatched, true);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(receivedCommands.length, 1);
    assert.equal(receivedCommands[0].action, "seekTo");
    assert.equal(receivedCommands[0].value, 240);

    client.close();
  } finally {
    bridge.stop();
  }
});

test("WebNowPlaying Rev 2 adapter handshakes and parses timeline updates", async () => {
  const ytPort = 39103;
  const wnpPort = 39104;
  const bridge = new BridgeServer(silentLogger);
  bridge.configure({ youtubePort: ytPort, wnpPort, enableWnp: true });
  bridge.start();

  try {
    await new Promise((r) => setTimeout(r, 120));

    const wnpUpdates = [];
    bridge.on("wnp-update", (u) => wnpUpdates.push(u));

    const client = new WebSocket(`ws://127.0.0.1:${wnpPort}`);
    const serverMsgs = [];
    client.on("message", (m) => serverMsgs.push(String(m)));

    await new Promise((resolve, reject) => {
      client.once("open", resolve);
      client.once("error", reject);
    });

    await new Promise((r) => setTimeout(r, 60));
    assert.ok(serverMsgs.some((m) => m.startsWith("ADAPTER_VERSION ")));

    client.send("PLAYER_NAME YouTube");
    client.send("TITLE Thai Music Video ทดสอบภาษาไทย");
    client.send("ARTIST Official Channel");
    client.send("DURATION_SECONDS 600");
    client.send("POSITION_SECONDS 1");
    client.send("STATE PLAYING");

    await new Promise((r) => setTimeout(r, 80));
    const latest = wnpUpdates[wnpUpdates.length - 1];
    assert.ok(latest);
    assert.equal(latest.title, "Thai Music Video ทดสอบภาษาไทย");
    assert.equal(latest.duration, 600);
    assert.equal(latest.position, 1);
    assert.equal(latest.isPlaying, true);

    bridge.sendCommand("seekTo", 300);
    await new Promise((r) => setTimeout(r, 60));
    assert.ok(serverMsgs.includes("TRY_SET_POSITION 300:"));

    client.close();
  } finally {
    bridge.stop();
  }
});

test("MediaHub ignores stale frozen SMTC polls while playing and syncs immediately on seek or pause", async () => {
  const { EventEmitter } = require("node:events");
  const { MediaHub } = require("../src/mediaHub");

  const fakeBridge = new EventEmitter();
  fakeBridge.start = () => {};
  fakeBridge.stop = () => {};
  fakeBridge.sendCommand = () => false;

  const fakeSmtc = new EventEmitter();
  fakeSmtc.available = true;
  fakeSmtc.start = () => {};
  fakeSmtc.stop = () => {};
  fakeSmtc.readBestSession = () => null;
  fakeSmtc.sendCommand = () => true;

  const hub = new MediaHub({ bridgeServer: fakeBridge, smtcProvider: fakeSmtc, logger: silentLogger });

  // Initial SMTC playback starts at 10s
  fakeSmtc.emit("smtc-update", {
    source: "windows-smtc",
    appId: "chrome.exe",
    title: "Test YouTube Video",
    duration: 600,
    position: 10,
    rawPosition: 10,
    isPlaying: true,
    playbackRate: 1,
    hasTimeline: true,
  });

  // Simulate 3 seconds having elapsed smoothly in MediaHub
  hub.current.lastSyncMs = Date.now() - 3000;
  assert.ok(hub.getState().position >= 12.9, "Position should interpolate forward to ~13s");

  // Periodic SMTC poll returns the exact same frozen rawPosition = 10 while still playing
  fakeSmtc.emit("smtc-update", {
    source: "windows-smtc",
    appId: "chrome.exe",
    title: "Test YouTube Video",
    duration: 600,
    position: 10,
    rawPosition: 10,
    isPlaying: true,
    playbackRate: 1,
    hasTimeline: true,
  });

  assert.ok(hub.getState().position >= 12.9, "Stale SMTC poll must NOT jump timeline back to 10s");

  // Real seek event arrives with a new rawPosition = 120s
  fakeSmtc.emit("smtc-update", {
    source: "windows-smtc",
    appId: "chrome.exe",
    title: "Test YouTube Video",
    duration: 600,
    position: 120,
    rawPosition: 120,
    isPlaying: true,
    playbackRate: 1,
    hasTimeline: true,
  });

  assert.ok(Math.abs(hub.getState().position - 120) < 0.5, "Real seek must sync immediately to 120s");

  // Pause event arrives with real position = 125s
  fakeSmtc.emit("smtc-update", {
    source: "windows-smtc",
    appId: "chrome.exe",
    title: "Test YouTube Video",
    duration: 600,
    position: 125,
    rawPosition: 125,
    isPlaying: false,
    playbackRate: 1,
    hasTimeline: true,
  });

  assert.equal(hub.getState().position, 125, "Pause must sync cleanly to 125s");
});
