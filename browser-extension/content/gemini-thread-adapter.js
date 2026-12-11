/**
 * Read-only adapter for visible Gemini Workspace discussion threads.
 *
 * This intentionally extracts only on request. It does not send messages,
 * delete conversations, or inspect credentials.
 */
(function () {
  'use strict';

  const GEMINI_HOSTS = new Set(['gemini.google.com']);

  function isSupportedGeminiPage() {
    return GEMINI_HOSTS.has(window.location.hostname);
  }

  function cleanText(value, limit = 500) {
    return String(value || '').replace(/\s+/g, ' ').trim().slice(0, limit);
  }

  function isVisible(element) {
    const rect = element.getBoundingClientRect();
    const style = window.getComputedStyle(element);
    return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
  }

  function extractThreads() {
    if (!isSupportedGeminiPage()) {
      return {
        supported: false,
        url: window.location.href,
        threads: [],
        error: 'The active tab is not a supported Gemini page.'
      };
    }

    const seen = new Set();
    const threads = [];

    document.querySelectorAll('a[href]').forEach((anchor) => {
      if (!isVisible(anchor)) return;

      const href = anchor.href;
      const label = cleanText(
        anchor.getAttribute('aria-label') ||
        anchor.getAttribute('title') ||
        anchor.textContent
      );

      if (!label || !href || seen.has(href)) return;
      if (!/\/(app|chat)(\/|$)/i.test(new URL(href).pathname)) return;

      seen.add(href);
      threads.push({
        source: 'gemini-workspace',
        title: label,
        url: href,
        observedAt: new Date().toISOString(),
        labels: []
      });
    });

    return {
      supported: true,
      url: window.location.href,
      title: document.title,
      currentThread: {
        source: 'gemini-workspace',
        title: cleanText(document.title, 200),
        url: window.location.href,
        observedAt: new Date().toISOString(),
        labels: [],
        content: cleanText(document.body?.innerText, 50000)
      },
      threads: threads.slice(0, 200)
    };
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.type !== 'get_gemini_discussion_threads') return false;
    sendResponse(extractThreads());
    return false;
  });
})();
