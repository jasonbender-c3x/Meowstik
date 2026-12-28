---
name: fleet-operations
description: Operate Jason's touchscreen home-hub fleet — machine inventory, LAN services, fallback access, and verification rules.
---

# Fleet Operations

Jason is turning old touchscreen all-in-one computers into a cross-platform
home hub with his custom AI backend (Meowstik) at the center — "Ultron without
all the stuff that blows up." Agents may be asked to inspect, configure, or
repair these machines remotely (e.g. via Desktop Commander or SSH over
Tailscale). These are real machines in his home; act accordingly.

## Inventory (LAN 192.168.86.0/24, gateway 192.168.86.1)

| Machine | Address | Hardware / OS | Role |
|---------|---------|---------------|------|
| Mac14-2 | 192.168.86.50 | 27" 5K iMac (iMac14,2) + IR multi-touch overlay, Ubuntu | Primary hub: Home Assistant :8123, HASS Configurator :3218, WebThings Gateway :8080/:4443, ReStreamer :5080, Gemma via Inference Snaps :8337 (localhost only) |
| kiosk | 192.168.86.55 | 45" touchscreen + Dell Inspiron 24-5459 AIO, Debian 13 | Big display node; SSH, Apache (idle default page), KDE Connect |
| kiosk-2 | 192.168.86.21 | HP 22-b013w AIO, Debian 13 | Infrastructure: Samba, dnsmasq, CUPS (LAN-wide), rclone-gdrive, nightly backup cron 02:00 |

More nodes are planned (e.g. an HP TouchSmart). Re-inventory before relying on
this table; it is a starting point, not ground truth.

## Rules

- **Name the machine** you are acting on, every time. "The iMac" and "kiosk-2"
  are different computers with different jobs.
- **Verify before claiming.** A connected account is not a working device.
  Lesson: Philips Hue account connected but no Hue Bridge linked meant no
  light control — announcing "your lights joined the fleet" was wrong. Test
  the actual capability (list lights, fetch the page, ping the service)
  before reporting success.
- **No single point of failure.** Jason wants fallback ways to reach his
  machines. Desktop Commander (relayed remote control) and Tailscale (private
  direct network) are complementary paths; keep both working. As of
  2026-12-27 Tailscale was installed on the iMac pending Jason's approval to
  join the tailnet — check current status before assuming reachability, and
  never claim a machine is reachable until a request to it succeeds.
- **Passwordless sudo** is configured on all systems (Jason's choice).
- **Never repeat secrets** seen in process arguments, logs, or config (tunnel
  tokens, API keys). Redact in reports.
- Prefer reversible changes; verify outcomes before repeating a write.
- kiosk-2's CUPS is LAN-wide while other machines keep it local — flag, don't
  silently "fix," exposure differences like this.
