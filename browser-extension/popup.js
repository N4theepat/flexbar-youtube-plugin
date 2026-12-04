const dot = document.getElementById("dot");
const badge = document.getElementById("badge");
const desc = document.getElementById("desc");
const portInput = document.getElementById("portInput");
const saveBtn = document.getElementById("saveBtn");

function refreshStatus() {
  chrome.runtime.sendMessage({ type: "popup-status" }, (res) => {
    if (!res) return;
    portInput.value = res.port || 29745;
    if (res.connected) {
      dot.classList.add("ok");
      badge.textContent = "Connected";
      badge.style.color = "#06C755";
      desc.textContent = `Streaming real-time YouTube video info & timeline to Flexbar (127.0.0.1:${res.port}).`;
    } else {
      dot.classList.remove("ok");
      badge.textContent = "Waiting";
      badge.style.color = "#F59E0B";
      desc.textContent = "Make sure FlexDesigner is running with the FlexTube plugin active.";
    }
  });
}

saveBtn.addEventListener("click", () => {
  const p = Number(portInput.value) || 29745;
  chrome.storage.local.set({ flextubePort: p }, () => {
    badge.textContent = "Saved";
    setTimeout(refreshStatus, 600);
  });
});

refreshStatus();
