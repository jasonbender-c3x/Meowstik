# Quick Start

This guide runs Meowstik on a single machine in about five minutes. For the full
setup matrix, see [04-SETUP-AND-OPERATIONS.md](./04-SETUP-AND-OPERATIONS.md).

## 1. Prerequisites

- Node.js 20 or newer (`engines` in `package.json`)
- npm (the README install path; the repo also contains `pnpm-lock.yaml`)
- A Gemini API key for chat and voice
- Google Chrome, only if you want the browser tools or the browser extension

## 2. Install

```bash
git clone https://github.com/jasonbender-c3x/Meowstik.git
cd Meowstik
npm install
```

## 3. Configure

Create a `.env` file in the repository root. The server loads it through
`server/load-env.js`, and `meow.sh` reads it too.

```bash
GEMINI_API_KEY=your-gemini-api-key
SESSION_SECRET=a-long-random-string
```

`SESSION_SECRET` falls back to a development value when unset. Set it for any
shared or public deployment (see [05-SECURITY-AND-AUTH.md](./05-SECURITY-AND-AUTH.md)).

Google sign-in and Google Workspace features are optional. Without
`GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, the server logs a warning and skips
OAuth setup (`server/googleAuth.ts`).

## 4. Create the database schema

The SQLite file is `data/meowstik.db`. `data/` is git-ignored and is not created
automatically, so create it before applying the Drizzle schema once:

```bash
mkdir -p data
npm run db:push
```

## 5. Run

```bash
npm run dev
```

`npm run dev` runs `tsx server/index.ts`. The Express server listens on `PORT`
(default `5000`) and serves the React client through Vite middleware in development.

Check that the server is alive:

```bash
curl http://localhost:5000/api/health
# {"status":"alive","message":"Sonar is pinging."}
```

Then open <http://localhost:5000> in a browser.

## 6. Optional: load the browser extension

1. Open `chrome://extensions` and enable **Developer mode**.
2. Choose **Load unpacked** and select the `browser-extension/` directory.
3. The extension connects to `ws://localhost:5000/api/extension/connect` by default.
   Open its side panel from the Chrome side panel menu.

Details are in [03-CLIENT-AND-EXTENSION.md](./03-CLIENT-AND-EXTENSION.md#browser-extension).

## 7. Optional: Linux launch script with Chrome debugging

On Linux with Google Chrome installed, `meow.sh` starts the server, opens Chrome
with remote debugging on port `9222`, and points it at `http://localhost:5000`:

```bash
./meow.sh
```

This script expects several Linux tools and paths. Read
[04-SETUP-AND-OPERATIONS.md](./04-SETUP-AND-OPERATIONS.md#meowsh-linux) before you run it.

## Next steps

- Architecture and request flow: [01-ARCHITECTURE.md](./01-ARCHITECTURE.md)
- Tool calling: [02-MCP-AND-TOOL-PROTOCOL.md](./02-MCP-AND-TOOL-PROTOCOL.md)
- Running tests and building for production: [04-SETUP-AND-OPERATIONS.md](./04-SETUP-AND-OPERATIONS.md#testing)
