/**
 * Meowstik AI Assistant - Unified Popup Controller
 * Integrated with Native Downloader for Markdown Exports
 */

import { SidePanelCatCompanion } from './companion-avatar.js';

class MeowstikPopup {
  constructor() {
    this.setupUI();
    this.companion = new SidePanelCatCompanion(this.companionMount, this.companionBadge);
    this.setupListeners();
    this.initAudio();
    this.refreshConnectionStatus();
  }

  setupUI() {
    this.companionMount = document.getElementById('companion-avatar-mount');
    this.companionBadge = document.getElementById('companion-mode-badge');
    this.shareTabToggle = document.getElementById('share-active-tab-toggle');
    this.shareTabState = document.getElementById('share-active-tab-state');
    this.chatContainer = document.getElementById('chat-messages');
    this.userInput = document.getElementById('chat-input');
    this.sendBtn = document.getElementById('send-btn');
    this.exportBtn = document.getElementById('export-btn'); // New Export Button
    this.statusIndicator = document.getElementById('status-indicator');
    this.connectionStatus = document.getElementById('connection-status');
    this.serverUrl = document.getElementById('server-url');
    this.saveSettingsBtn = document.getElementById('save-settings-btn');
    this.connectBtn = document.getElementById('connect-btn');
    this.threadList = document.getElementById('thread-list');
    this.threadStatus = document.getElementById('threads-status');
    this.refreshThreadsBtn = document.getElementById('refresh-threads-btn');
  }

  setupListeners() {
    this.sendBtn?.addEventListener('click', () => this.handleSendMessage());
    this.userInput?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        this.handleSendMessage();
      }
    });

    document.querySelectorAll?.('.tab')?.forEach((tab) => {
      tab.addEventListener('click', () => {
        document.querySelectorAll?.('.tab')?.forEach((item) => item.classList.toggle('active', item === tab));
        document.querySelectorAll?.('.tab-content')?.forEach((content) => {
          content.classList.toggle('hidden', content.id !== `${tab.dataset.tab}-tab`);
        });
        if (tab.dataset.tab === 'threads') this.loadThreads();
      });
    });

    this.refreshThreadsBtn?.addEventListener('click', () => this.loadThreads());
    this.saveSettingsBtn?.addEventListener('click', () => this.saveServerUrl());
    this.connectBtn?.addEventListener('click', () => this.saveServerUrl());

    // Integrated Downloader Trigger
    if (this.exportBtn) {
      this.exportBtn.addEventListener('click', () => this.exportCurrentChat());
    }

    this.shareTabToggle?.addEventListener('change', () => {
      const enabled = !!this.shareTabToggle.checked;
      if (this.shareTabState) {
        this.shareTabState.textContent = enabled ? 'Active' : 'Gated';
        this.shareTabState.classList.toggle('active', enabled);
      }
      chrome.storage?.local?.set({ shareActiveTabContext: enabled });
    });

    chrome.storage?.local?.get(['shareActiveTabContext'], (stored) => {
      const enabled = !!stored?.shareActiveTabContext;
      if (this.shareTabToggle) this.shareTabToggle.checked = enabled;
      if (this.shareTabState) {
        this.shareTabState.textContent = enabled ? 'Active' : 'Gated';
        this.shareTabState.classList.toggle('active', enabled);
      }
    });

    // Listen for messages from background/content scripts
    chrome.runtime.onMessage.addListener((message) => {
      if (message.type === 'new_ai_response') {
        this.appendMessage('ai', message.content);
        this.companion?.triggerSpeechPulse(Math.min(5000, Math.max(1400, (message.content?.length || 40) * 35)));
      } else if (message.type === 'connection_status') {
        this.updateConnectionStatus(message);
      } else if (message.type === 'companion_state' && message.mode) {
        this.companion?.setMode(message.mode);
        if (typeof message.mouthOpen === 'number') {
          this.companion?.setMouthOpen(message.mouthOpen);
        }
      }
    });
  }

  async loadThreads() {
    if (!this.threadList || !this.threadStatus) return;

    this.threadStatus.textContent = 'Reading visible threads from the active tab...';
    this.threadList.replaceChildren();

    try {
      const result = await chrome.runtime.sendMessage({
        type: 'get_gemini_discussion_threads'
      });

      if (!result?.supported) {
        this.threadStatus.textContent = result?.error || 'Open Gemini Workspace in the active tab.';
        this.renderThreadPlaceholder('No supported Gemini page detected.');
        return;
      }

      const threads = result.threads || [];
      this.threadStatus.textContent = `${threads.length} visible thread${threads.length === 1 ? '' : 's'} found.`;
      if (!threads.length) {
        this.renderThreadPlaceholder('No visible discussion links were found.');
        return;
      }

      threads.forEach((thread) => {
        const card = document.createElement('article');
        card.className = 'thread-card';

        const link = document.createElement('a');
        link.href = thread.url;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        link.textContent = thread.title || 'Untitled thread';

        const meta = document.createElement('div');
        meta.className = 'thread-meta';
        meta.textContent = thread.url;

        card.append(link, meta);
        this.threadList.appendChild(card);
      });
    } catch (error) {
      this.threadStatus.textContent = `Unable to read threads: ${error.message}`;
      this.renderThreadPlaceholder('The active tab may not be ready.');
    }
  }

  renderThreadPlaceholder(text) {
    const placeholder = document.createElement('div');
    placeholder.className = 'capture-placeholder';
    placeholder.textContent = text;
    this.threadList?.appendChild(placeholder);
  }

  updateConnectionStatus(status) {
    const dot = this.connectionStatus?.querySelector('.status-dot');
    const text = this.connectionStatus?.querySelector('.status-text');
    dot?.classList.toggle('connected', !!status?.connected);
    dot?.classList.toggle('disconnected', !status?.connected);
    if (text) text.textContent = status?.connected ? 'Connected' : 'Disconnected';
  }

  refreshConnectionStatus() {
    chrome.runtime.sendMessage({ type: 'get_connection_status' }, (response) => {
      if (chrome.runtime.lastError || !response) {
        this.updateConnectionStatus(null);
        this.connectCompanionStream();
        return;
      }
      if (this.serverUrl && typeof response.wsUrl === 'string') this.serverUrl.value = response.wsUrl;
      this.updateConnectionStatus(response);
      this.connectCompanionStream(response.wsUrl);
    });
  }

  resolveCompanionWsUrl(rawUrl) {
    try {
      const candidate = (rawUrl || this.serverUrl?.value || 'http://localhost:5000').trim();
      const parsed = new URL(candidate);
      const wsProto = parsed.protocol === 'https:' || parsed.protocol === 'wss:' ? 'wss:' : 'ws:';
      return `${wsProto}//${parsed.host}/ws/companion`;
    } catch {
      return 'ws://localhost:5000/ws/companion';
    }
  }

  connectCompanionStream(rawUrl) {
    const targetUrl = this.resolveCompanionWsUrl(rawUrl);
    if (this.companionWs && this.companionWsUrl === targetUrl && this.companionWs.readyState <= 1) {
      return;
    }
    if (this.companionWs) {
      try {
        this.companionWs.close();
      } catch {
        // Ignore close failures
      }
    }
    this.companionWsUrl = targetUrl;
    clearTimeout(this.companionReconnectTimer);

    try {
      const ws = new WebSocket(targetUrl);
      this.companionWs = ws;

      ws.addEventListener('open', () => {
        ws.send(JSON.stringify({
          type: 'companion:hello',
          senderId: 'chrome-side-panel',
          role: 'extension',
        }));
      });

      ws.addEventListener('message', (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'companion:state' && msg.mode) {
            this.companion?.setMode(msg.mode);
            if (typeof msg.mouthOpen === 'number') {
              this.companion?.setMouthOpen(msg.mouthOpen);
            }
          } else if (msg.type === 'companion:lipsync' && typeof msg.mouthOpen === 'number') {
            this.companion?.setMouthOpen(msg.mouthOpen);
          }
        } catch {
          // Ignore malformed frames
        }
      });

      ws.addEventListener('close', () => {
        if (this.companionWs === ws) {
          this.companionWs = null;
          this.companionReconnectTimer = setTimeout(() => {
            this.connectCompanionStream(this.companionWsUrl);
          }, 4000);
        }
      });
    } catch {
      // Extension may be pointed at an offline local server
    }
  }

  saveServerUrl() {
    if (!this.serverUrl) return;
    chrome.runtime.sendMessage({ type: 'set_server_url', url: this.serverUrl.value.trim() }, (response) => {
      if (chrome.runtime.lastError || !response || response.error) {
        this.showNotification(response?.error || 'Unable to save server URL.');
        return;
      }
      this.refreshConnectionStatus();
    });
  }

  async handleSendMessage() {
    const text = this.userInput?.value.trim();
    if (!text) return;

    this.appendMessage('user', text);
    this.userInput.value = '';
    this.companion?.setMode('thinking');

    // Send to background service worker for processing
    chrome.runtime.sendMessage({
      type: 'process_chat',
      content: text,
      shareActiveTab: !!this.shareTabToggle?.checked
    }, () => {
      if (chrome.runtime.lastError) {
        this.companion?.setMode('idle');
        this.showNotification('Chat is unavailable.');
      }
    });
  }

  appendMessage(sender, text) {
    if (!this.chatContainer) return;
    const msgDiv = document.createElement('div');
    msgDiv.className = `message ${sender === 'user' ? 'user' : 'assistant'} ${sender}-message p-2 my-1 rounded-lg ${
      sender === 'user' ? 'bg-blue-100 ml-4' : 'bg-gray-100 mr-4'
    }`;
    msgDiv.innerText = text;
    this.chatContainer.appendChild(msgDiv);
    this.chatContainer.scrollTop = this.chatContainer.scrollHeight;
  }

  /**
   * Native Downloader Logic
   * Exports the current chat history to a Markdown file on Debian 13
   */
  async exportCurrentChat() {
    if (!this.chatContainer) return;
    const messages = Array.from(this.chatContainer.querySelectorAll('.message'))
      .map(m => {
        const role = m.classList.contains('user-message') ? 'USER' : 'AI';
        return `### ${role}\n${m.innerText}\n`;
      })
      .join('\n---\n\n');

    if (!messages.trim()) {
      this.showNotification("Nothing to export yet.");
      return;
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const content = `# Meowstik - Chat Export\nGenerated: ${new Date().toLocaleString()}\n\n${messages}`;
    const filename = `meowstik_export_${timestamp}.md`;

    // Request the background worker to handle the 'downloads' permission
    chrome.runtime.sendMessage({
      type: 'download_file',
      content: content,
      filename: filename
    }, (response) => {
      if (!chrome.runtime.lastError && response?.success) {
        this.showNotification(`File saved: ${filename}`);
      } else {
        this.showNotification("Export failed.");
      }
    });
  }

  showNotification(msg) {
    if (this.statusIndicator) {
      this.statusIndicator.innerText = msg;
      clearTimeout(this.notificationTimer);
      this.notificationTimer = setTimeout(() => { this.statusIndicator.innerText = ''; }, 3000);
    }
  }

  initAudio() {
    // Original Meowstik audio initialization logic goes here
    console.log("Audio systems initialized for voice commands.");
  }
}

// Start the UI
document.addEventListener('DOMContentLoaded', () => {
  window.meowstikUI = new MeowstikPopup();
});
