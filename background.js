// In-memory session state (persist to storage if you want durability across restarts)
let session = null; // { id, rootTabId, rootUrl, nodes: Map(url->node), edges: [], byTab: Map(tabId->url) }

const newSession = (rootTabId, rootUrl) => ({
  id: Date.now().toString(),
  rootTabId,
  rootUrl,
  nodes: new Map(),  // url -> { url, title, tabIds:Set<number>, lastSeen: number }
  edges: [],         // { fromUrl, toUrl }
  byTab: new Map()   // tabId -> url
});

const ensureNode = (url, title = "") => {
  const key = normalize(url);
  if (!session.nodes.has(key)) {
    session.nodes.set(key, { url: key, title, tabIds: new Set(), lastSeen: Date.now() });
  }
  return session.nodes.get(key);
};

const addEdge = (fromUrl, toUrl) => {
  const f = normalize(fromUrl), t = normalize(toUrl);
  if (f && t && f !== t && !session.edges.find(e => e.fromUrl === f && e.toUrl === t)) {
    session.edges.push({ fromUrl: f, toUrl: t });
  }
};

const normalize = (u) => {
  try {
    const url = new URL(u);
    url.hash = ""; // ignore hash to reduce duplicates; comment out if you want hash routes
    return url.toString();
  } catch { return ""; }
};

const captureTitle = async (tabId) => {
  try {
    const [tab] = await chrome.tabs.query({ active: false, currentWindow: false }); // dummy call to enable await
    const tabInfo = await chrome.tabs.get(tabId);
    return tabInfo.title || "";
  } catch { return ""; }
};

// Start / Stop
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "START_SESSION") {
    chrome.tabs.query({ active: true, currentWindow: true }, async (tabs) => {
      const t = tabs[0];
      if (!t?.url) return;
      session = newSession(t.id, t.url);
      const n = ensureNode(t.url, t.title || "");
      n.tabIds.add(t.id);
      session.byTab.set(t.id, n.url);
      sendResponse({ ok: true, sessionId: session.id });
    });
    return true;
  }
  if (msg.type === "STOP_SESSION") {
    session = null;
    sendResponse({ ok: true });
    return false;
  }
  if (msg.type === "GET_GRAPH") {
    if (!session) return sendResponse({ active: false });
    // Serialize Sets
    const nodes = [...session.nodes.values()].map(n => ({ ...n, tabIds: [...n.tabIds] }));
    return sendResponse({ active: true, graph: { nodes, edges: session.edges, root: session.rootUrl } });
  }
  if (msg.type === "FOCUS_OR_OPEN") {
    if (!session) return sendResponse({ ok: false });
    const url = normalize(msg.url);
    // Try to focus any matching open tab first
    const candidates = [];
    for (const [tabId, u] of session.byTab.entries()) if (u === url) candidates.push(tabId);
    const focus = async () => {
      if (candidates.length) {
        try {
          const tab = await chrome.tabs.get(candidates[0]);
          await chrome.tabs.update(tab.id, { active: true });
          await chrome.windows.update(tab.windowId, { focused: true });
          return true;
        } catch { /* fallthrough */ }
      }
      const created = await chrome.tabs.create({ url });
      // Track new tab
      const node = ensureNode(url);
      node.tabIds.add(created.id);
      session.byTab.set(created.id, url);
      return true;
    };
    focus().then(ok => sendResponse({ ok })).catch(() => sendResponse({ ok: false }));
    return true;
  }
});

// Build graph with webNavigation
chrome.webNavigation.onCreatedNavigationTarget.addListener(async (details) => {
  if (!session) return;
  // New tab/window opened from a source tab (e.g., target=_blank or window.open)
  const sourceUrl = session.byTab.get(details.sourceTabId);
  const toUrl = details.url;
  const toNode = ensureNode(toUrl, "");
  session.byTab.set(details.tabId, normalize(toUrl));
  toNode.tabIds.add(details.tabId);

  if (sourceUrl) addEdge(sourceUrl, toUrl);
});

chrome.webNavigation.onCommitted.addListener(async (details) => {
  if (!session) return;
  if (details.frameId !== 0) return; // only top frame

  const toUrl = details.url;
  if (!toUrl) return;

  // Determine fromUrl:
  // 1) If we already had a URL for this tab, that’s the "from"
  // 2) Fall back to referrer if available (often blank in MV3, but still try)
  const prevUrl = session.byTab.get(details.tabId);
  const fromUrl = prevUrl || details.transitionQualifiers?.includes("from_address_bar") ? session.rootUrl : null;

  // Update mappings
  const title = await captureTitle(details.tabId);
  const toNode = ensureNode(toUrl, title);
  toNode.lastSeen = Date.now();
  toNode.tabIds.add(details.tabId);
  session.byTab.set(details.tabId, normalize(toUrl));

  if (fromUrl) addEdge(fromUrl, toUrl);
});

// Cleanup on tab removed
chrome.tabs.onRemoved.addListener((tabId) => {
  if (!session) return;
  const url = session.byTab.get(tabId);
  if (!url) return;
  session.byTab.delete(tabId);
  const n = session.nodes.get(url);
  if (n) n.tabIds.delete(tabId);
});

// Receive SPA route-change pings from content script
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (!session) return;
  if (msg.type === "SPA_ROUTE") {
    const tabId = sender.tab?.id;
    if (!tabId) return;
    const fromUrl = session.byTab.get(tabId);
    const toUrl = msg.url;
    const node = ensureNode(toUrl, msg.title || "");
    node.tabIds.add(tabId);
    node.lastSeen = Date.now();
    session.byTab.set(tabId, normalize(toUrl));
    if (fromUrl) addEdge(fromUrl, toUrl);
  }
});
