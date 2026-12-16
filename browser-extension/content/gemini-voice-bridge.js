/**
 * Opt-in Galatea voice orchestration for Gemini web.
 * Captures completed response paragraphs and sends them to the local TTS bridge.
 */

(function () {
  "use strict";

  const ORCHESTRATOR_PROMPT =
    "You are Gemini, Galatea's backend worker. Galatea is the user's assistant and speaking persona. " +
    "Return clear, natural paragraphs for Galatea to deliver aloud. Avoid greetings or sign-offs unless useful.";
  const responseNodes = new WeakMap();
  const knownResponses = new WeakSet();
  const activeResponseStates = new Set();
  const audioQueue = [];
  const paragraphQueue = [];
  let currentAudio = null;
  let previousAudio = null;
  let playbackGeneration = 0;
  const voiceSessionId = crypto.randomUUID();
  let nextSynthesisId = 0;
  let activeSynthesisId = null;
  let synthesizing = false;
  let paused = false;
  let recognition = null;
  let micStream = null;
  let audioContext = null;
  let analyser = null;
  let frameId = null;
  let speechFrames = 0;
  let silenceFrames = 0;
  let recognitionActive = false;
  let captureEnabled = false;
  let speechStopped = false;

  function sendToService(type, data) {
    return new Promise((resolve, reject) => {
      chrome.runtime.sendMessage({ type, ...data }, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else if (!response || response.error) {
          reject(new Error(response?.error || "Voice service request failed"));
        } else {
          resolve(response);
        }
      });
    });
  }

  function setStatus(message) {
    const status = document.getElementById("galatea-voice-status");
    if (status) status.textContent = message;
  }

  function stopCurrentAudio() {
    if (!currentAudio) return;
    currentAudio.onended = null;
    currentAudio.onerror = null;
    currentAudio.pause();
    currentAudio.currentTime = 0;
    currentAudio = null;
  }

  function playNext() {
    if (paused || currentAudio || audioQueue.length === 0) return;
    const item = audioQueue.shift();
    currentAudio = new Audio(`data:${item.mimeType};base64,${item.audioBase64}`);
    currentAudio.onended = () => {
      previousAudio = item;
      currentAudio = null;
      playNext();
    };
    currentAudio.onerror = () => {
      currentAudio = null;
      setStatus("Audio playback failed.");
      playNext();
    };
    currentAudio.play().catch(() => {
      currentAudio = null;
      setStatus("Allow audio playback in this tab, then try again.");
    });
  }

  function queueParagraph(text) {
    if (speechStopped) return;
    paragraphQueue.push(text);
    synthesizeNext();
  }

  function synthesizeNext() {
    if (synthesizing || paragraphQueue.length === 0) return;
    synthesizing = true;
    const text = paragraphQueue.shift();
    const generation = playbackGeneration;
    const synthesisId = `${voiceSessionId}:${++nextSynthesisId}`;
    activeSynthesisId = synthesisId;
    sendToService("gemini_voice_synthesize", { text, requestId: synthesisId })
      .then((audio) => {
        if (generation !== playbackGeneration || synthesisId !== activeSynthesisId) return;
        audioQueue.push(audio);
        playNext();
      })
      .catch((error) => {
        if (generation === playbackGeneration && synthesisId === activeSynthesisId) {
          setStatus(error.message);
        }
      })
      .finally(() => {
        if (activeSynthesisId === synthesisId) activeSynthesisId = null;
        synthesizing = false;
        synthesizeNext();
      });
  }

  function clearQueuedSpeech() {
    speechStopped = true;
    for (const state of activeResponseStates) state.suppressed = true;
    activeResponseStates.clear();
    playbackGeneration++;
    cancelInFlightSynthesis();
    paragraphQueue.length = 0;
    audioQueue.length = 0;
    stopCurrentAudio();
  }

  function cancelInFlightSynthesis() {
    if (activeSynthesisId === null) return;
    const requestId = activeSynthesisId;
    activeSynthesisId = null;
    chrome.runtime.sendMessage(
      { type: "gemini_voice_cancel", requestId },
      () => { void chrome.runtime.lastError; }
    );
  }

  function commandAction(action) {
    switch (action) {
      case "skip":
        const wasPlaying = Boolean(currentAudio);
        stopCurrentAudio();
        if (!wasPlaying) cancelInFlightSynthesis();
        playNext();
        break;
      case "stop":
        clearQueuedSpeech();
        paused = false;
        break;
      case "pause":
        paused = true;
        currentAudio?.pause();
        break;
      case "resume":
        paused = false;
        if (currentAudio) currentAudio.play().catch(() => {});
        else playNext();
        break;
      case "back":
        if (previousAudio) audioQueue.unshift(previousAudio);
        playNext();
        break;
      case "summarize":
        clearQueuedSpeech();
        submitPrompt("Summarize your last response in a few concise spoken paragraphs.");
        break;
      case "explain":
        clearQueuedSpeech();
        submitPrompt("Explain your last response in more detail, in clear spoken paragraphs.");
        break;
      default:
        return false;
    }
    return true;
  }

  async function handleTranscript(text) {
    try {
      const result = await sendToService("gemini_voice_command", { text });
      if (result.action === "transcript") {
        submitPrompt(result.text);
      } else {
        commandAction(result.action);
      }
    } catch (error) {
      setStatus(error.message);
    }
  }

  function editorElement() {
    return document.querySelector(
      'rich-textarea [contenteditable="true"], div[contenteditable="true"][role="textbox"], textarea'
    );
  }

  function submitPrompt(text) {
    for (const node of findResponses()) {
      knownResponses.add(node);
      const state = responseNodes.get(node);
      if (state) {
        state.suppressed = true;
        activeResponseStates.delete(state);
      }
    }
    speechStopped = false;
    captureEnabled = true;
    const editor = editorElement();
    if (!editor) {
      setStatus("Gemini's message box was not found.");
      return;
    }
    const prompt = `${ORCHESTRATOR_PROMPT}\n\nUser request: ${text}`;
    editor.focus();
    if (editor instanceof HTMLTextAreaElement) {
      editor.value = prompt;
      editor.dispatchEvent(new Event("input", { bubbles: true }));
    } else {
      editor.textContent = prompt;
      editor.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: prompt }));
    }

    const sendButton = document.querySelector(
      'button[aria-label*="Send"], button[aria-label*="send"], button[aria-label*="Submit"]'
    );
    if (sendButton && !sendButton.disabled) {
      sendButton.click();
    } else {
      editor.dispatchEvent(new KeyboardEvent("keydown", {
        key: "Enter",
        code: "Enter",
        bubbles: true,
        cancelable: true,
      }));
    }
    setStatus("Prompt sent to Gemini.");
  }

  function responseParagraphs(element) {
    const blocks = [...element.querySelectorAll("p")]
      .map((paragraph) => (paragraph.innerText || paragraph.textContent || "").trim())
      .filter(Boolean);
    if (blocks.length) return blocks;
    const text = (element.innerText || element.textContent || "").trim();
    if (!text) return [];
    return text.split(/\n+/).map((part) => part.trim()).filter(Boolean);
  }

  function observeResponse(element) {
    if (knownResponses.has(element)) {
      responseNodes.get(element)?.collect();
      return;
    }
    knownResponses.add(element);
    const state = { emitted: new Set(), timer: null, suppressed: false };
    responseNodes.set(element, state);
    activeResponseStates.add(state);

    const collect = () => {
      clearTimeout(state.timer);
      const isGenerating = Boolean(document.querySelector(
        'button[aria-label*="Stop"], button[aria-label*="stop"]'
      ));
      if (state.suppressed) {
        if (!isGenerating) activeResponseStates.delete(state);
        return;
      }
      const paragraphs = responseParagraphs(element);
      const hasParagraphBoundary =
        element.querySelectorAll("p").length > 1 || /\n/.test(element.innerText || "");
      const ready = isGenerating
        ? (hasParagraphBoundary ? paragraphs.slice(0, -1) : [])
        : paragraphs;
      for (const paragraph of ready) {
        if (state.emitted.has(paragraph)) continue;
        state.emitted.add(paragraph);
        void queueParagraph(paragraph);
      }
      if (isGenerating && paragraphs.length && !hasParagraphBoundary) {
        state.timer = setTimeout(collect, 900);
      }
      if (!isGenerating) activeResponseStates.delete(state);
    };
    state.collect = collect;
    const observer = new MutationObserver(collect);
    observer.observe(element, { childList: true, subtree: true, characterData: true });
    collect();
    state.timer = setTimeout(collect, 900);
  }

  function findResponses() {
    const selectors = [
      "model-response",
      '[data-message-author-role="assistant"]',
      "message-content",
    ];
    for (const selector of selectors) {
      const nodes = [...document.querySelectorAll(selector)].filter((node) =>
        (node.innerText || node.textContent || "").trim()
      );
      if (nodes.length) return nodes;
    }
    return [];
  }

  function watchResponses() {
    const observer = new MutationObserver(() => {
      if (!captureEnabled) return;
      for (const node of findResponses()) observeResponse(node);
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  async function startListening() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setStatus("Voice recognition is not supported by this browser.");
      return;
    }
    if (recognition) return;
    try {
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      audioContext = new AudioContext();
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 1024;
      audioContext.createMediaStreamSource(micStream).connect(analyser);
      recognition = new SpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.onresult = (event) => {
        const result = event.results[event.results.length - 1];
        if (result?.isFinal && result[0]?.transcript) {
          void handleTranscript(result[0].transcript.trim());
        }
      };
      recognition.onerror = (event) => setStatus(`Voice recognition: ${event.error}`);
      recognition.onend = () => { recognitionActive = false; };
      monitorMicrophone();
      setStatus("Listening for commands and prompts.");
    } catch (error) {
      stopListening();
      setStatus("Microphone access is required for voice control.");
    }
  }

  function monitorMicrophone() {
    if (!analyser) return;
    const samples = new Uint8Array(analyser.fftSize);
    const check = () => {
      if (!analyser || !micStream) return;
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const sample of samples) {
        const value = (sample - 128) / 128;
        sum += value * value;
      }
      const rms = Math.sqrt(sum / samples.length);
      if (rms > 0.02) {
        speechFrames++;
        silenceFrames = 0;
      } else if (speechFrames > 0) {
        silenceFrames++;
      }
      if (speechFrames >= 12 && !recognitionActive) {
        try {
          recognition?.start();
          recognitionActive = true;
        } catch {}
      }
      if (silenceFrames >= 45) {
        if (recognitionActive) recognition?.stop();
        recognitionActive = false;
        speechFrames = 0;
        silenceFrames = 0;
      }
      frameId = requestAnimationFrame(check);
    };
    frameId = requestAnimationFrame(check);
  }

  function stopListening() {
    if (frameId !== null) cancelAnimationFrame(frameId);
    frameId = null;
    recognition?.stop();
    recognition = null;
    recognitionActive = false;
    micStream?.getTracks().forEach((track) => track.stop());
    micStream = null;
    audioContext?.close();
    audioContext = null;
    analyser = null;
    speechFrames = 0;
    silenceFrames = 0;
  }

  function addPanel() {
    if (document.getElementById("galatea-voice-panel")) return;
    const panel = document.createElement("section");
    panel.id = "galatea-voice-panel";
    panel.innerHTML = `
      <strong>Galatea · Gemini</strong>
      <textarea aria-label="Prompt Gemini" placeholder="Ask Gemini through Galatea"></textarea>
      <div>
        <button type="button" data-action="send">Send</button>
        <button type="button" data-action="listen">Listen</button>
        <button type="button" data-action="pause">Pause</button>
        <button type="button" data-action="stop">Stop</button>
      </div>
      <small id="galatea-voice-status" role="status">Ready</small>`;
    panel.style.cssText =
      "position:fixed;right:16px;bottom:16px;z-index:2147483647;width:280px;padding:12px;" +
      "border-radius:10px;background:#20212a;color:white;font:14px sans-serif;" +
      "box-shadow:0 4px 20px #0006";
    panel.querySelector("textarea").style.cssText =
      "box-sizing:border-box;width:100%;height:64px;margin:8px 0;padding:8px";
    panel.querySelectorAll("button").forEach((button) => {
      button.style.cssText = "margin:2px;padding:5px 8px;cursor:pointer";
    });
    panel.querySelector('[data-action="send"]').addEventListener("click", () => {
      const input = panel.querySelector("textarea");
      if (input.value.trim()) submitPrompt(input.value.trim());
    });
    panel.querySelector('[data-action="listen"]').addEventListener("click", () => {
      if (recognition) {
        stopListening();
        setStatus("Voice control stopped.");
      } else {
        void startListening();
      }
    });
    panel.querySelector('[data-action="pause"]').addEventListener("click", () => {
      commandAction(paused ? "resume" : "pause");
    });
    panel.querySelector('[data-action="stop"]').addEventListener("click", () => commandAction("stop"));
    document.body.appendChild(panel);
  }

  function init() {
    addPanel();
    watchResponses();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  } else {
    init();
  }
  window.addEventListener("pagehide", stopListening, { once: true });
})();
