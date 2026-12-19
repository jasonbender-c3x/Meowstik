# Distributed Multi-Screen Kiosk Network

**Status: Proposal — not implemented.**

This design uses one Meowstik server as the LAN master and lightweight browser
clients as subordinate displays. It supports iMacs, Dell desktops, a touch
kiosk, and TVs without installing the full application on every screen.

## Architecture

```text
                  Owner / controller
                         │
                  Meowstik UI or MCP
                         │
           ┌─────────────▼─────────────┐
           │ Master: Meowstik server   │
           │ Express, port 5000         │
           │ Screen registry + state   │
           │ LAN MCP control endpoint  │
           └───────┬───────────┬───────┘
                   │ WSS       │ HTTPS assets
            ┌──────▼─────┐ ┌───▼──────────┐
            │ iMac / Dell│ │ TV / touch   │
            │ PWA client │ │ kiosk browser│
            └────────────┘ └──────────────┘
```

The master runs on the most reliable machine with persistent storage. The
existing server defaults to port `5000` and listens on `0.0.0.0`; on a LAN
deployment, clients use the master's private hostname or reserved IP, for
example `https://meowstik.home`, with a trusted reverse proxy terminating TLS
and forwarding to the server on port `5000`. Restrict the server port at the
host firewall to the trusted LAN. Do not port-forward the control endpoint to
the public internet.

## Roles and responsibilities

- **Master:** Owns the screen registry, current desired state for each screen,
  asset delivery, authorization, and audit events. A screen's latest state is
  retained so it can recover after a restart or reconnect.
- **Controller:** An authenticated Meowstik user or an authorized MCP client.
  It can list screens and issue allowlisted display commands.
- **Display client:** A PWA or a browser launched in kiosk mode. It initiates
  an outbound secure connection to the master, registers its stable device ID,
  display name, and capabilities, then renders only state addressed to it.
  Subordinate screens do not need inbound network ports or the full server.
- **Internal site:** A display target loaded by the browser client. It is not
  hosted or proxied by the master unless separately configured as an asset.

## State and control flow

The MCP control surface should expose narrowly scoped tools such as
`screens.list`, `screens.set_content`, and `screens.clear`. `set_content`
targets one or more registered screen IDs and accepts a validated URI or an
uploaded asset reference; it does not accept arbitrary filesystem paths or
shell commands. MCP is the controller-to-master interface, not the display
transport. Displays receive updates over an authenticated WebSocket and fetch
assets over HTTPS.

A state update should have a version/revision and a constrained payload, for
example:

```json
{
  "type": "screen.state",
  "screenId": "lobby-tv",
  "revision": 18,
  "content": {
    "kind": "uri",
    "uri": "https://intranet.example/status"
  }
}
```

On connect or reconnect, the master sends the current snapshot before
subsequent updates. Clients ignore stale revisions, report online status with
a heartbeat, and reconnect with backoff. The master marks a screen offline
after a configurable heartbeat timeout. Commands report accepted/rejected
status and the target screen's applied revision, so the controller can
distinguish a queued update from a rendered one.

For files and media, the controller uploads content to master-managed storage.
The master returns a content ID and serves it to authorized displays through
short-lived, screen-scoped HTTPS URLs. Enforce file size and content-type
limits; never resolve client-supplied paths on the master. URI targets must
use `https` or explicitly approved `http` origins. Reject executable URL
schemes (`javascript:`, `data:`, and `file:`); internal sites require an
administrator-maintained origin allowlist.

## Enrollment and security

LAN reachability is not authentication. An owner starts enrollment in the
authenticated controller UI and approves a one-time pairing code shown on the
new display. The master exchanges that code for a unique revocable credential
for that screen. Store only a verifier/hash on the master, keep the credential
in the display's protected local storage where available, and never embed a
shared long-lived secret in PWA source or kiosk URLs. The bootstrap secret
should be owner-configured, rotateable, and used only to authorize enrollment;
per-screen credentials authenticate normal traffic.

The MCP endpoint and display channel must authenticate independently. Limit
MCP access to screen-management tools and the owner's authorized devices;
limit display credentials to registering that screen, receiving its state,
fetching its assets, and reporting health. Validate WebSocket origin and
message schemas, rate-limit enrollment and commands, revoke credentials per
screen, and record who changed a screen and when. Apply network firewall rules
even when TLS and credentials are enabled.

## Rollout

1. **Foundation:** Add persistent screen records and desired-state revisions;
   define validation and tests for registration, authorization, routing, and
   stale/replayed updates.
2. **Control plane:** Add authenticated enrollment and a LAN MCP endpoint with
   only list, set-content, and clear operations.
3. **Display client:** Add a minimal kiosk/PWA route with reconnect, snapshot
   handling, heartbeat, and safe URI/media rendering.
4. **Operations:** Add screen health/status UI, credential revocation,
   firewall/TLS setup guidance, and a multi-client acceptance test.

Initial acceptance criteria: an approved display appears online; an
authorized controller can update exactly the selected screen with a safe URL
or uploaded media; an unpaired or revoked device cannot receive state or
assets; reconnecting displays converge to the latest revision; and an
unauthorized client cannot issue MCP control commands.

## Current implementation boundary

Meowstik already listens on port `5000` by default and has authenticated
WebSocket patterns for desktop/browser agents. Its current MCP integration is
a local stdio client, not a LAN MCP server, and there is no general screen
registry, kiosk route, or screen-state push service. The steps above describe
future work; this proposal does not claim those features are available today.
See [Architecture](./ARCHITECTURE.md) for the implemented system overview.
