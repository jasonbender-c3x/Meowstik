# Meowstik Browser Extension

AI-powered browser assistant with voice, screen capture, and automation capabilities.

## Features

- **Chat Interface**: Chat with Meowstik AI directly from your browser
- **Live Voice**: Real-time voice conversations using WebSocket streaming
- **Screen Capture**: Capture visible area, full page, or select elements for AI analysis
- **Page Analysis**: Extract and analyze page content, links, forms
- **Browser Automation**: AI can navigate, click, type, and interact with pages
- **Console/Network Logs**: Capture and send logs to AI for debugging

## Installation

### From Source (Development)

The extension is plain JavaScript and loads directly from `browser-extension/`;
no build step is required.

1. Clone or download the repository
2. Generate icons (if not already present):
   ```bash
   python3 scripts/generate-icons.py
   ```
3. Open Chrome and go to `chrome://extensions/`
4. Enable "Developer mode" (top right toggle)
5. Click "Load unpacked"
6. Select the `browser-extension` directory

After changing extension files, reload the extension on `chrome://extensions/`.
To check the JavaScript files with TypeScript without emitting build output, run
`npx tsc -p tsconfig.extension.json --noEmit` from the repository root.

### Configuration

1. Click the Meowstik extension icon
2. Go to Settings tab
3. Enter your server URL (default: `wss://your-app-url.com`)
4. Click "Connect"

### Gemini hands-free

Sign in to Gemini and the configured Meowstik server in Chrome. On
`https://gemini.google.com/`, open an idle chat with an empty composer and
select **Start hands-free request**. Allow microphone access if prompted, speak,
and finish dictation using Gemini's microphone control. The extension sends the
dictated request once and reads the completed response using Meowstik's speech
service. Select **@desktop commander** before starting only when the request
needs local computer interaction. Cancel stops the pending automation; it cannot
undo a submission already made or stop Gemini's microphone. Stop the microphone
in Gemini if it is still recording after cancellation or timeout.

The extension does not send extra prompts or bypass Gemini authentication,
provider limits, or safeguards. Gemini Canvas uploads and iterative edits remain
user-controlled in Gemini. The extension relies on Gemini's English-labelled
controls and response markup; if those change, it may time out rather than
submit or speak. If Gemini submits dictation itself, the extension will not
submit it again and cannot add the optional mention after the fact. Speech
requires access to the configured server and its TTS service; responses over
20,000 characters are not sent to speech. See `gemini.md` for the behavior.

## Keyboard Shortcuts

- `Ctrl+Shift+M` (Cmd+Shift+M on Mac): Open popup
- `Ctrl+Shift+V`: Start voice conversation
- `Ctrl+Shift+S`: Quick capture screen

## Architecture

```
browser-extension/
├── manifest.json          # Extension configuration
├── background/
│   └── service-worker.js  # Persistent WebSocket connection
├── content/
│   ├── content-script.js  # Page interaction & DOM access
│   └── content-style.css  # Injected styles
├── side_panel/
│   ├── index.html         # Side panel UI
│   ├── popup.css          # Popup styles
│   ├── popup.js           # Popup logic
│   └── audio-processor.js # Voice audio worklet
└── icons/                 # Extension icons
```

## Communication Flow

```
┌─────────────┐    WebSocket    ┌─────────────────┐
│   Popup     │◄──────────────►│ Meowstik Server │
└─────────────┘                 └─────────────────┘
       │                               │
       │ Chrome APIs                   │
       ▼                               ▼
┌─────────────┐                 ┌─────────────────┐
│  Background │◄──────────────►│   Local Agent   │
│   Worker    │    WebSocket    │   (Playwright)  │
└─────────────┘                 └─────────────────┘
       │
       │ chrome.tabs.sendMessage
       ▼
┌─────────────┐
│   Content   │
│   Script    │
└─────────────┘
```

## Permissions

- `tabs`: Access tab information
- `activeTab`: Interact with current tab
- `storage`: Save settings
- `scripting`: Execute scripts in pages
- `contextMenus`: Right-click menu
- `notifications`: Show notifications
- `<all_urls>`: Access all websites

## Integration with Local Agent

The extension can communicate with the Meowstik Local Agent running on your computer for enhanced capabilities:

1. Start the local agent: `npm start` in `local-agent/`
2. Extension automatically connects via WebSocket
3. Local agent provides Playwright browser automation

## Privacy

- All communication is encrypted via WSS
- No data is stored on third-party servers
- Console logs are only sent when explicitly requested
- You control what pages the extension can access
