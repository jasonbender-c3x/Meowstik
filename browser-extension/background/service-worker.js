/**
 * Meowstik AI - Background Service Worker (Enhanced for Downloads)
 */

class BackgroundService {
  constructor() {
    this.wsUrl = 'ws://localhost:5000/api/extension/connect';
    this.socket = null;
    this.connected = false;
    this.voiceRequests = new Map();
    this.ready = this.loadConnection();
    this.init();
  }

  async loadConnection() {
    try {
      const { wsUrl } = await chrome.storage.local.get('wsUrl');
      if (wsUrl) {
        this.wsUrl = this.normalizeUrl(wsUrl);
      }
    } catch (error) {
      // Use the default URL when saved settings cannot be loaded.
    }
    // Always connect: a fresh install or an unreadable/invalid saved URL
    // should still fall back to the default ws://localhost:5000 URL.
    this.connect();
  }

  normalizeUrl(value) {
    const url = new URL(value);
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
        socket.send(JSON.stringify({ type: 'extension_connected', capabilities: [] }));
        this.heartbeat = setInterval(() => {
          if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'heartbeat' }));
        }, 25000);
        this.notifyConnectionStatus();
      });
      socket.addEventListener('message', (event) => {
        try {
          const message = JSON.parse(event.data);
          if (message.id && this.socket === socket && socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ id: message.id, error: 'Request not supported by this extension.' }));
          }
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
    this.setupMessageListeners();
    this.setupCommandListeners();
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

  setupCommandListeners() {
    chrome.commands.onCommand.addListener((command) => {
      if (command === 'export-canvas') {
        // Triggers a request to the active tab to grab content
        this.requestExportFromActiveTab();
      }
    });
  }

  async handleDownload(content, filename, sendResponse) {
    try {
      // Create a data URL for the content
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
    if (tab) {
      chrome.tabs.sendMessage(tab.id, { type: 'trigger_canvas_export' });
    }
  }
}

new BackgroundService();
