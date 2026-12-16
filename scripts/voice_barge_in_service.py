"""Local paragraph-level TTS bridge and barge-in command parser."""

import os
import re

import requests
from flask import Flask, jsonify, request

app = Flask(__name__)

TTS_URL = os.environ.get(
    "MEOWSTIK_TTS_URL", "http://127.0.0.1:5000/api/speech/tts"
)
TTS_VOICE = os.environ.get("MEOWSTIK_TTS_VOICE", "Kore")
MAX_PARAGRAPH_LENGTH = 5000

COMMANDS = {
    "skip": "skip",
    "next": "skip",
    "next paragraph": "skip",
    "stop": "stop",
    "pause": "pause",
    "resume": "resume",
    "continue": "resume",
    "go back": "back",
    "back": "back",
    "summarize": "summarize",
    "summary": "summarize",
    "explain in more detail": "explain",
    "explain more": "explain",
}


def parse_command(text):
    normalized = re.sub(r"[^\w\s]", "", text.lower()).strip()
    return COMMANDS.get(normalized)


@app.get("/health")
def health():
    return jsonify({"status": "ok"})


@app.post("/api/voice/command")
def command():
    body = request.get_json(silent=True) or {}
    text = body.get("text")
    if not isinstance(text, str) or not text.strip() or len(text) > 200:
        return jsonify({"error": "text must be a non-empty string of at most 200 characters"}), 400
    action = parse_command(text)
    if action is None:
        return jsonify({"action": "transcript", "text": text.strip()})
    return jsonify({"action": action})


@app.post("/api/voice/synthesize")
def synthesize():
    body = request.get_json(silent=True) or {}
    text = body.get("text")
    if not isinstance(text, str) or not text.strip():
        return jsonify({"error": "text is required"}), 400
    if len(text) > MAX_PARAGRAPH_LENGTH:
        return jsonify({"error": "paragraph exceeds the 5000 character limit"}), 413

    try:
        response = requests.post(
            TTS_URL,
            json={"text": text.strip(), "voice": TTS_VOICE},
            timeout=30,
        )
        response.raise_for_status()
        result = response.json()
    except (requests.RequestException, ValueError):
        return jsonify({"error": "TTS service is unavailable"}), 502

    audio = result.get("audioBase64")
    if not result.get("success") or not isinstance(audio, str) or not audio:
        return jsonify({"error": "TTS service did not return audio"}), 502
    return jsonify({
        "audioBase64": audio,
        "mimeType": result.get("mimeType") or "audio/mpeg",
    })


if __name__ == "__main__":
    app.run(
        host=os.environ.get("VOICE_SERVICE_HOST", "127.0.0.1"),
        port=int(os.environ.get("VOICE_SERVICE_PORT", "5055")),
        debug=False,
        threaded=True,
    )
