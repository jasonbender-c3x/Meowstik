/**
 * Meowstik Browser Extension - Background Service Worker
 * Bridges Chrome tabs & content-script.js to server/websocket-extension.ts (/api/extension/connect)
 */

const DEFAULT_WS_URL = 'ws://localhost:5000/api/extension/connect';

class BackgroundService {
  constructor() {
    this.wsUrl = DEFAULT_WS_URL;
    this.socket = null;
    this.connected = false;
    this.voiceRequests = new Map();
    this.heartbeat = null;
    this.ready = this.loadConnection();
    this.init();
  }

  async loadConnection() {
    try {
      const stored = await chrome.storage.local.get(['wsUrl', 'serverUrl']);
      const savedUrl = stored?.wsUrl || stored?.serverUrl;
      if (savedUrl) {
        this.wsUrl = this.normalizeUrl(savedUrl);
        this.connect();
      }
    } catch (error) {
      // Use the default URL when saved settings cannot be loaded.
    }
  }

  normalizeUrl(value) {
    const url = new URL((value || '').trim());
    if (url.protocol === 'http:') url.protocol = 'ws:';
    if (url.protocol === 'https:') url.protocol = 'wss:';
    if (!['ws:', 'wss:'].includes(url.protocol) || url.username || url.password || url.hash) {
      throw new Error('Enter a valid WebSocket server URL.');
    }
    if (url.pathname === '/') url.pathname = '/api/extension/connect';
    return url.toString();
  }

  connectionStatus() {
    return { connected: this.connected, wsUrl: this.wsUrl };
  }

  notifyConnectionStatus() {
    if (!chrome.runtime?.sendMessage) return;
    chrome.runtime.sendMessage({ type: 'connection_status', ...this.connectionStatus() }, () => {
      void chrome.runtime.lastError;
    });
  }

  connect() {
    clearInterval(this.heartbeat);
    const previous = this.socket;
    this.socket = null;
    this.connected = false;
    if (previous) previous.close();
    try {
      const socket = new WebSocket(this.wsUrl);
      this.socket = socket;
      socket.addEventListener('open', () => {
        if (this.socket !== socket) return;
        this.connected = true;
        socket.send(JSON.stringify({
          type: 'extension_connected',
          capabilities: ['scrape', 'tab_control', 'execute_command', 'screenshot', 'downloads', 'gemini_control']
        }));
        this.heartbeat = setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ type: 'heartbeat' }));
          }
        }, 25000);
        this.notifyConnectionStatus();
      });
      socket.addEventListener('message', async (event) => {
        try {
          const message = JSON.parse(event.data);
          await this.handleServerMessage(message, socket);
        } catch (error) {
          // Ignore messages that are not valid JSON.
        }
      });
      const disconnected = () => {
        if (this.socket !== socket) return;
        this.connected = false;
        clearInterval(this.heartbeat);
        this.notifyConnectionStatus();
      };
      socket.addEventListener('close', disconnected);
      socket.addEventListener('error', disconnected);
    } catch (error) {
      this.socket = null;
    }
    this.notifyConnectionStatus();
  }

  init() {
    this.setupSidePanel();
    this.setupMessageListeners();
    this.setupCommandListeners();
  }

  setupSidePanel() {
    if (chrome.sidePanel?.setPanelBehavior) {
      chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
    }
  }

  reply(id, payload, socket = this.socket) {
    if (!id || !socket || this.socket !== socket || socket.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify({ id, ...payload }));
  }

  async resolveTabId(tabId) {
    if (tabId) return tabId;
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!active?.id) throw new Error('No active tab available');
    return active.id;
  }

  async handleServerMessage(msg, socket = this.socket) {
    const { id, type } = msg;
    if (!chrome.tabs) {
      if (id) {
        this.reply(id, { error: 'Request not supported by this extension.' }, socket);
      }
      return;
    }

    try {
      if (type === 'tab_control') {
        const result = await this.handleTabControl(msg);
        this.reply(id, { result }, socket);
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
        }, socket);
        return;
      }

      if (type === 'get_gemini_discussion_threads') {
        const tabId = await this.resolveTabId(msg.tabId);
        const result = await chrome.tabs.sendMessage(tabId, {
          type: 'get_gemini_discussion_threads'
        });
        this.reply(id, { result }, socket);
        return;
      }

      if (type === 'execute_command') {
        const tabId = await this.resolveTabId(msg.tabId);
        const result = await chrome.tabs.sendMessage(tabId, {
          type: 'execute_command',
          command: msg.command,
          params: msg.params || {}
        });
        this.reply(id, { result }, socket);
        return;
      }

      if (type === 'gemini_control') {
        const tabId = await this.resolveTabId(msg.tabId);
        const result = await chrome.tabs.sendMessage(tabId, {
          type: 'gemini_control',
          action: msg.action,
          params: msg.params || {}
        });
        this.reply(id, { result }, socket);
        return;
      }

      if (type === 'screenshot' || type === 'capture_screenshot') {
        const dataUrl = await chrome.tabs.captureVisibleTab(null, { format: 'png' });
        this.reply(id, { dataUrl, result: { dataUrl } }, socket);
        return;
      }

      if (id) {
        this.reply(id, { error: 'Request not supported by this extension.' }, socket);
      }
    } catch (err) {
      this.reply(id, { error: err?.message || String(err) }, socket);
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
        this.ready.then(() => sendResponse(this.connectionStatus()));
        return true;
      }
      if (message.type === 'get_gemini_discussion_threads') {
        this.getGeminiDiscussionThreads(message.tabId)
          .then((result) => sendResponse(result))
          .catch((error) => sendResponse({ supported: false, threads: [], error: error.message }));
        return true;
      }
      if (message.type === 'set_server_url') {
        this.ready.then(async () => {
          try {
            const url = this.normalizeUrl(message.url);
            await chrome.storage.local.set({ wsUrl: url });
            this.wsUrl = url;
            this.connect();
            sendResponse(this.connectionStatus());
          } catch (error) {
            sendResponse({ error: 'Unable to save server URL. Enter a valid WebSocket URL.' });
          }
        });
        return true;
      }
      if (message.type === 'gemini_voice_synthesize' || message.type === 'gemini_voice_command') {
        if (!sender.url?.startsWith('https://gemini.google.com/')) {
          sendResponse({ error: 'Voice orchestration is only available on Gemini.' });
          return;
        }
        const endpoint = message.type === 'gemini_voice_synthesize'
          ? '/api/voice/synthesize'
          : '/api/voice/command';
        const controller = message.type === 'gemini_voice_synthesize'
          ? new AbortController()
          : null;
        if (controller) this.voiceRequests.set(message.requestId, controller);
        fetch(`http://127.0.0.1:5055${endpoint}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: message.text }),
          signal: controller?.signal,
        })
          .then(async (response) => {
            const result = await response.json();
            if (!response.ok) throw new Error(result.error || 'Voice service request failed');
            sendResponse(result);
          })
          .catch(() => sendResponse({ error: 'Start the local Galatea voice service and try again.' }))
          .finally(() => {
            if (controller && this.voiceRequests.get(message.requestId) === controller) {
              this.voiceRequests.delete(message.requestId);
            }
          });
        return true;
      }
      if (message.type === 'gemini_voice_cancel') {
        if (!sender.url?.startsWith('https://gemini.google.com/')) {
          sendResponse({ error: 'Voice orchestration is only available on Gemini.' });
          return;
        }
        this.voiceRequests.get(message.requestId)?.abort();
        sendResponse({ cancelled: true });
        return true;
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
