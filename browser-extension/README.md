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
