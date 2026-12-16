(function() {
  'use strict';

  const selectors = {
    input: 'rich-textarea .ql-editor[contenteditable="true"]',
    microphone: 'button[aria-label="Use microphone"], button[aria-label="Start voice input"]',
    recording: 'button[aria-label="Stop recording"], button[aria-label="Stop voice input"]',
    send: 'button[aria-label="Send message"], button[data-test-id="send-button"]',
    stop: 'button[aria-label="Stop response"], button[aria-label="Stop generating"]',
    query: 'user-query',
    response: 'model-response',
    finished: 'button[aria-label="Good response"], button[aria-label="Bad response"]'
  };
  const find = (selector) => document.querySelector(selector);
  const count = (selector) => document.querySelectorAll(selector).length;
  const enabled = (element) => element && !element.disabled && element.getAttribute('aria-disabled') !== 'true';
  const controls = document.createElement('div');
  controls.style.cssText = 'position:fixed;bottom:12px;right:12px;z-index:2147483647;background:white;color:black;padding:10px;border:1px solid #777;border-radius:8px;font:14px sans-serif';
  controls.innerHTML = '<button type="button">Start hands-free request</button> <label><input type="checkbox"> @desktop commander</label> <span role="status" aria-live="polite"></span>';
  document.body.appendChild(controls);
  const button = controls.querySelector('button');
  const desktop = controls.querySelector('input');
  const status = controls.querySelector('[role="status"]');
  let timer = null;
  let audio = null;
  let speaking = false;
  let speechRun = 0;
  let cancelPlayback = null;

  function finish(message) {
    clearInterval(timer);
    timer = null;
    button.textContent = 'Start hands-free request';
    desktop.disabled = false;
    status.textContent = message;
  }

  async function speak(text) {
    const run = ++speechRun;
    speaking = true;
    button.textContent = 'Stop speech';
    desktop.disabled = true;
    status.textContent = 'Generating Meowstik speech…';
    try {
      const result = await chrome.runtime.sendMessage({ type: 'gemini_speech', text });
      if (run !== speechRun) return;
      if (result?.error || !result?.audio?.length) throw new Error(result?.error || 'No audio returned.');
      for (const part of result.audio) {
        if (run !== speechRun) return;
        audio = new Audio(`data:audio/mpeg;base64,${part}`);
        await new Promise((resolve, reject) => {
          cancelPlayback = resolve;
          audio.onended = resolve;
          audio.onerror = reject;
          audio.play().catch(reject);
        });
        if (run !== speechRun) return;
        cancelPlayback = null;
      }
      audio = null;
      if (run === speechRun) {
        speaking = false;
        finish('Finished.');
      }
    } catch (error) {
      if (run !== speechRun) return;
      audio = null;
      speaking = false;
      finish('Speech unavailable. Check your Meowstik connection and sign-in.');
    }
  }

  button.addEventListener('click', (event) => {
    if (!event.isTrusted) return;
    if (timer) {
      finish('Automation cancelled. Stop Gemini’s microphone if it is still recording.');
      return;
    }
    if (speaking) {
      ++speechRun;
      speaking = false;
      audio?.pause();
      cancelPlayback?.();
      cancelPlayback = null;
      audio = null;
      finish('Speech stopped.');
      return;
    }
    const input = find(selectors.input);
    const microphone = find(selectors.microphone);
    if (!input || input.textContent.trim() || !enabled(microphone) || find(selectors.stop)) {
      status.textContent = 'Open an idle Gemini chat with an empty input and microphone available.';
      return;
    }
    const local = desktop.checked;
    const initialQueries = count(selectors.query);
    const initialResponses = count(selectors.response);
    let phase = 'dictating';
    let recordingSeen = false;
    let generationSeen = false;
    let lastText = '';
    let stableSince = Date.now();
    const started = Date.now();
    desktop.disabled = true;
    button.textContent = 'Cancel';
    status.textContent = 'Listening…';
    microphone.click();
    timer = setInterval(() => {
      if (Date.now() - started > 180000) {
        finish('Timed out; no further action was taken. Stop Gemini’s microphone if it is still recording.');
        return;
      }
      const queries = count(selectors.query);
      if (phase === 'dictating') {
        if (queries !== initialQueries || find(selectors.stop)) {
          finish('Gemini submitted independently; no additional submission was made.');
          return;
        }
        if (find(selectors.recording) || !find(selectors.microphone)) recordingSeen = true;
        const text = input.textContent.trim();
        if (text !== lastText) {
          lastText = text;
          stableSince = Date.now();
        }
        const send = find(selectors.send);
        if (!recordingSeen || find(selectors.recording) || !find(selectors.microphone) ||
            !text || Date.now() - stableSince < 1000 || !enabled(send)) return;
        if (local && !/^@desktop commander(?:\s|$)/i.test(text)) {
          input.focus();
          const selection = window.getSelection();
          const range = document.createRange();
          range.selectNodeContents(input);
          range.collapse(true);
          selection.removeAllRanges();
          selection.addRange(range);
          if (!document.execCommand('insertText', false, '@desktop commander ')) {
            finish('Could not insert @desktop commander; request not submitted.');
            return;
          }
        }
        phase = 'generating';
        status.textContent = 'Waiting for Gemini…';
        send.click();
        return;
      }
      if (queries > initialQueries + 1) {
        finish('Another request was submitted; response capture cancelled.');
        return;
      }
      if (find(selectors.stop)) generationSeen = true;
      const responses = document.querySelectorAll(selectors.response);
      const response = responses.length === initialResponses + 1 ? responses[responses.length - 1] : null;
      if (!response || find(selectors.stop) || !(generationSeen || response.querySelector(selectors.finished))) return;
      const text = (response.querySelector('.markdown')?.innerText || '').trim();
      if (!text) return;
      finish('Response complete.');
      speak(text);
    }, 250);
  });
})();
