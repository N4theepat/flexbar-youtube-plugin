const DEFAULT_PORT = 29745;
let ws = null;
let wsConnected = false;
let reconnectTimer = null;
let currentPort = DEFAULT_PORT;

chrome.storage.local.get(["flextubePort"], (res) => {
  if (res && Number(res.flextubePort) > 0) {
    currentPort = Number(res.flextubePort);
  }
  connectWebSocket();
});

chrome.storage.onChanged.addListener((changes) => {
  if (changes.flextubePort?.newValue) {
    currentPort = Number(changes.flextubePort.newValue) || DEFAULT_PORT;
    if (ws) {
      try {
        ws.close();
      } catch {}
    }
    connectWebSocket();
  }
});

function connectWebSocket() {
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
    return;
  }
  clearTimeout(reconnectTimer);

  try {
    ws = new WebSocket(`ws://127.0.0.1:${currentPort}`);
  } catch {
    scheduleReconnect();
    return;
  }

  ws.onopen = () => {
    wsConnected = true;
    chrome.action.setBadgeText({ text: "ON" });
    chrome.action.setBadgeBackgroundColor({ color: "#06C755" });
  };

  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data);
      if (msg.type === "command") {
        dispatchCommandToTabs(msg);
      }
    } catch {}
  };

  ws.onclose = () => {
    wsConnected = false;
    ws = null;
    chrome.action.setBadgeText({ text: "" });
    scheduleReconnect();
  };

  ws.onerror = () => {
    wsConnected = false;
  };
}

function scheduleReconnect() {
  clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(connectWebSocket, 3000);
}

function dispatchCommandToTabs(cmd) {
  const numericTabId = cmd.tabId && /^tab-(\d+)$/.test(cmd.tabId) ? Number(cmd.tabId.slice(4)) : null;
  if (numericTabId) {
    chrome.tabs.sendMessage(numericTabId, cmd).catch(() => {});
    return;
  }
  chrome.tabs.query({ url: ["*://*.youtube.com/*"] }, (tabs) => {
    for (const tab of tabs) {
      if (tab.id) {
        chrome.tabs.sendMessage(tab.id, cmd).catch(() => {});
      }
    }
  });
}

async function sendStateUpdate(payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
    return;
  }
  connectWebSocket();
  // HTTP fallback if service worker just woke up before WS handshake finishes
  try {
    const res = await fetch(`http://127.0.0.1:${currentPort}/update`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.commands)) {
        for (const c of data.commands) {
          dispatchCommandToTabs({ type: "command", tabId: payload.tabId, ...c });
        }
      }
    }
  } catch {}
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "yt-state") {
    const tabId = sender.tab?.id ? `tab-${sender.tab.id}` : "tab-unknown";
    void sendStateUpdate({ ...msg.payload, tabId });
    sendResponse({ ok: true, connected: wsConnected });
    return false;
  }

  if (msg?.type === "popup-status") {
    sendResponse({ connected: wsConnected, port: currentPort });
    return false;
  }
  return false;
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void sendStateUpdate({ type: "tab-closed", tabId: `tab-${tabId}` });
});
