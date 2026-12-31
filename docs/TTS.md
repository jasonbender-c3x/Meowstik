# Text-to-Speech

## Cloud voice and local fallback

Google Cloud Chirp 3 HD remains Meowstik's primary generated voice. Existing
Chirp audio is played first and is not routed through the local model.

When a response needs client-side fallback speech, the client first asks the
Meowstik server to synthesize it with Piper. This runs on the server's CPU. For
offline desktop use, run Meowstik on that desktop and configure a local Piper
voice. If Piper or its model is unavailable, Meowstik falls back to the
browser's Web Speech API.

## Optional Piper setup

1. Install the Piper CLI in the environment used by the Meowstik server.
2. Download a Piper voice model and its matching `.onnx.json` configuration
   file (for English, `en_US-lessac-medium` is one example). Choose a voice and
   license appropriate for your use.
3. Set `PIPER_MODEL_PATH` to the full path of the `.onnx` model. The configured
   executable must support `--model <path> --output_file <path>` and accept text
   on standard input. Set `PIPER_EXECUTABLE` if the executable is not named
   `piper` on the server's `PATH`.
4. Restart the Meowstik server and sign in. Local synthesis is available only
   to authenticated users.

Synthesis itself needs no network connection after Piper and its model are
installed. The local endpoint accepts up to 5,000 characters per request and
returns WAV audio, with a limit of 30 synthesis requests per minute per client.
Missing models, unavailable Piper, and synthesis failures fall back to browser
speech. The model is optional and is not downloaded or bundled by Meowstik.

The configured server executes the model, so use this integration with a
trusted, self-hosted server on the desktop whose CPU should do the work. A
remote server runs Piper on its own host instead.
