# Voice Barge-In & Gemini DOM Orchestration Pipeline

The browser extension is Galatea's human-machine interface; Gemini is the
backend worker. The opt-in bridge on `gemini.google.com` submits a prompt with
Galatea's orchestration instructions, observes newly generated Gemini
responses, and sends response paragraphs to a local Python TTS bridge as they
arrive. The bridge calls Meowstik's existing speech endpoint one paragraph at a
time, and the extension plays each returned audio chunk in order.

## Vision and context

The "Borg Queen & The General" vision positions Meowstik as the persona,
orchestrator, and human-machine interface, with Gemini as a worker for complex
tasks. The goal is a hands-free, conversational workflow that routes vocal
intent to Gemini or other tools, including `@mcp-connector` invocations.

The Dec 14, 2026 concept also envisions a shared NotebookLM memory pool for
Gemini and Meowstik conversations. This is a goal, not a feature provided by
the voice bridge described here.

## Run locally

1. Start Meowstik with the speech endpoint available at
   `http://127.0.0.1:5000/api/speech/tts`.
2. Install the existing Python requirements and start the bridge:

   ```bash
   python -m pip install -r requirements.txt
   python scripts/voice_barge_in_service.py
   ```

3. Load `browser-extension/` as an unpacked Chrome extension, open
   `https://gemini.google.com/`, and use the Galatea panel.
4. Grant microphone permission when enabling **Listen**. Speak prompts or
   commands such as “skip”, “stop”, “pause”, “resume”, “go back”, “summarize”,
   or “explain in more detail”.

The Python bridge binds to `127.0.0.1:5055`. Set `MEOWSTIK_TTS_URL`,
`MEOWSTIK_TTS_VOICE`, `VOICE_SERVICE_HOST`, or `VOICE_SERVICE_PORT` to override
its defaults. The extension proxies requests through its service worker so
Gemini's page does not need direct cross-origin access to the local service.

## Audio and device notes

The bridge synthesizes and plays paragraphs independently, so skip and stop
interrupt queued or currently playing audio without waiting for Gemini to finish.
The microphone requests browser echo cancellation, noise suppression, and
automatic gain control. Multi-microphone array beamforming depends on the
selected operating-system input device and browser; this bridge does not
implement hardware-specific beamforming.

Gemini's DOM is not a stable public API. If Google changes its message-box or
response elements, the extension selectors in
`browser-extension/content/gemini-voice-bridge.js` may need updating.
