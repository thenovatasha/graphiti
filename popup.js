const $ = (id) => document.getElementById(id);

$("start").onclick = () => {
  chrome.runtime.sendMessage({ type: "START_SESSION" }, (res) => {
    $("status").textContent = res?.ok ? "Session started." : "Failed to start.";
  });
};

$("stop").onclick = () => {
  chrome.runtime.sendMessage({ type: "STOP_SESSION" }, (res) => {
    $("status").textContent = "Session stopped.";
  });
};

$("open-graph").onclick = () => {
  chrome.tabs.create({ url: chrome.runtime.getURL("graph.html") });
};

// Show whether active
chrome.runtime.sendMessage({ type: "GET_GRAPH" }, (res) => {
  $("status").textContent = res?.active ? "Session is active." : "No active session.";
});
