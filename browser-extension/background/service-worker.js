/**
 * Meowstik Browser Extension - Background Service Worker
 * Bridges Chrome tabs & content-script.js to server/websocket-extension.ts (/api/extension/connect)
 */

const DEFAULT_WS_URL = 'ws://localhost:5000/api/extension/connect';
const RECONNECT_DELAY_MS = 5000;

class BackgroundService {
  constructor() {
    this.ws = null;
    this.wsUrl = DEFAULT_WS_URL;
    this.reconnectTimer = null;
    this.isConnected = false;
    this.init();
  }

  async init() {
    this.setupSidePanel();
    this.setupMessageListeners();
    this.setupCommandListeners();

    try {
      const stored = await chrome.storage.local.get(['serverUrl']);
      if (stored.serverUrl) {
        this.wsUrl = this.normalizeWsUrl(stored.serverUrl);
      }
    } catch (err) {
      console.warn('[Meowstik SW] Could not read storage:', err);
    }

    this.connect();
  }

  setupSidePanel() {
    if (chrome.sidePanel?.setPanelBehavior) {
      chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
    }
  }

  normalizeWsUrl(url) {
    let trimmed = (url || '').trim();
    if (!trimmed) return DEFAULT_WS_URL;
    if (trimmed.startsWith('http://')) trimmed = 'ws://' + trimmed.slice(7);
    if (trimmed.startsWith('https://')) trimmed = 'wss://' + trimmed.slice(8);
    if (!trimmed.endsWith('/api/extension/connect')) {
      trimmed = trimmed.replace(/\/+$/, '') + '/api/extension/connect';
    }
    return trimmed;
  }

  connect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    try {
      console.log('[Meowstik SW] Connecting to', this.wsUrl);
      this.ws = new WebSocket(this.wsUrl);

      this.ws.onopen = () => {
        this.isConnected = true;
        console.log('[Meowstik SW] Connected to Meowstik server');
        this.ws.send(JSON.stringify({
          type: 'extension_connected',
          capabilities: ['scrape', 'tab_control', 'execute_command', 'screenshot', 'downloads']
        }));
      };

      this.ws.onmessage = async (event) => {
        try {
          const msg = JSON.parse(event.data);
          await this.handleServerMessage(msg);
        } catch (err) {
          console.error('[Meowstik SW] Failed to handle server message:', err);
        }
      };

      this.ws.onclose = () => {
        this.isConnected = false;
        this.ws = null;
        this.scheduleReconnect();
      };

      this.ws.onerror = (err) => {
        console.warn('[Meowstik SW] WebSocket error:', err);
      };
    } catch (err) {
      console.error('[Meowstik SW] Connection failed:', err);
      this.scheduleReconnect();
    }
  }

  scheduleReconnect() {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, RECONNECT_DELAY_MS);
  }

  reply(id, payload) {
    if (!id || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ id, ...payload }));
  }

  async resolveTabId(tabId) {
    if (tabId) return tabId;
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!active?.id) throw new Error('No active tab available');
    return active.id;
  }

  async handleServerMessage(msg) {
    const { id, type } = msg;
    try {
      if (type === 'tab_control') {
        const result = await this.handleTabControl(msg);
        this.reply(id, { result });
        return;
      }

      if (type === 'page_content_request') {
        const tabId = await this.resolveTabId(msg.tabId);
        const content = await chrome.tabs.sendMessage(tabId, { type: 'get_page_content' });
        this.reply(id, {
          url: content?.url || '',
          title: content?.title || '',
          content: content?.text || content?.content || '',
          html: content?.html || '',
          result: content
        });
        return;
      }

      if (type === 'get_gemini_discussion_threads') {
        const tabId = await this.resolveTabId(msg.tabId);
        const result = await chrome.tabs.sendMessage(tabId, {
          type: 'get_gemini_discussion_threads'
        });
        this.reply(id, { result });
        return;
      }

      if (type === 'execute_command') {
        const tabId = await this.resolveTabId(msg.tabId);
        const result = await chrome.tabs.sendMessage(tabId, {
          type: 'execute_command',
          command: msg.command,
          params: msg.params || {}
        });
        this.reply(id, { result });
        return;
      }

      if (type === 'screenshot' || type === 'capture_screenshot') {
        const dataUrl = await chrome.tabs.captureVisibleTab(null, { format: 'png' });
        this.reply(id, { dataUrl, result: { dataUrl } });
        return;
      }

      if (id) {
        this.reply(id, { error: `Unsupported extension command: ${type}` });
      }
    } catch (err) {
      this.reply(id, { error: err?.message || String(err) });
    }
  }

  async handleTabControl(msg) {
    switch (msg.action) {
      case 'new': {
        const tab = await chrome.tabs.create({ url: msg.url, active: msg.active ?? false });
        return { id: tab.id, url: tab.url };
      }
      case 'close': {
        await chrome.tabs.remove(msg.tabId);
        return { success: true };
      }
      case 'navigate': {
        const tabId = await this.resolveTabId(msg.tabId);
        const tab = await chrome.tabs.update(tabId, { url: msg.url });
        return { id: tab.id, url: tab.url };
      }
      case 'list': {
        const tabs = await chrome.tabs.query({});
        return tabs.map((t) => ({ id: t.id, title: t.title, url: t.url, active: t.active }));
      }
      default:
        throw new Error(`Unsupported tab_control action: ${msg.action}`);
    }
  }

  setupMessageListeners() {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message.type === 'download_file') {
        this.handleDownload(message.content, message.filename, sendResponse);
        return true;
      }
      if (message.type === 'get_connection_status') {
        sendResponse({ connected: this.isConnected, wsUrl: this.wsUrl });
        return false;
      }
      if (message.type === 'get_gemini_discussion_threads') {
        this.getGeminiDiscussionThreads(message.tabId)
          .then((result) => sendResponse(result))
          .catch((error) => sendResponse({ supported: false, threads: [], error: error.message }));
        return true;
      }
      if (message.type === 'set_server_url') {
        this.wsUrl = this.normalizeWsUrl(message.url);
        chrome.storage.local.set({ serverUrl: this.wsUrl }).catch(() => {});
        if (this.ws) this.ws.close();
        this.connect();
        sendResponse({ success: true, wsUrl: this.wsUrl });
        return false;
      }
    });
  }

  async getGeminiDiscussionThreads(tabId) {
    const resolvedTabId = await this.resolveTabId(tabId);
    return chrome.tabs.sendMessage(resolvedTabId, {
      type: 'get_gemini_discussion_threads'
    });
  }

  setupCommandListeners() {
    chrome.commands.onCommand.addListener((command) => {
      if (command === 'export-canvas') {
        this.requestExportFromActiveTab();
      }
    });
  }

  async handleDownload(content, filename, sendResponse) {
    try {
      const base64Content = btoa(unescape(encodeURIComponent(content)));
      const dataUrl = `data:text/markdown;base64,${base64Content}`;
      chrome.downloads.download({
        url: dataUrl,
        filename: filename || 'meowstik_export.md',
        saveAs: true
      }, (downloadId) => {
        if (chrome.runtime.lastError) {
          sendResponse({ success: false, error: chrome.runtime.lastError.message });
        } else {
          sendResponse({ success: true, id: downloadId });
        }
      });
    } catch (error) {
      sendResponse({ success: false, error: error.message });
    }
  }

  async requestExportFromActiveTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      chrome.tabs.sendMessage(tab.id, { type: 'trigger_canvas_export' });
    }
  }
}

new BackgroundService();
