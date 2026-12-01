import { describe, expect, it } from "vitest";
import {
  buildNetworkingWebhookUrls,
  extractTunnelPublicUrl,
  normalizePublicBaseUrl,
  resolvePreferredPublicBaseUrl,
} from "../server/services/networking-manager";

describe("networking-manager helpers", () => {
  it("normalizes public base URLs and strips trailing slashes", () => {
    expect(normalizePublicBaseUrl("example.ngrok-free.app/")).toBe("https://example.ngrok-free.app");
    expect(normalizePublicBaseUrl("https://demo.trycloudflare.com/path?x=1")).toBe("https://demo.trycloudflare.com/path");
  });

  it("prefers configured base URLs before tunnel and fallback hosts", () => {
    expect(
      resolvePreferredPublicBaseUrl({
        configuredBaseUrl: "https://configured.example",
        tunnelBaseUrl: "https://tunnel.example",
        replitDomain: "replit.example",
        requestHost: "localhost:5000",
      })
    ).toEqual({
      baseUrl: "https://configured.example",
      source: "environment",
    });
  });

  it("builds webhook URLs from a public base URL", () => {
    expect(buildNetworkingWebhookUrls("https://demo.trycloudflare.com")).toEqual({
      twilioVoice: "https://demo.trycloudflare.com/api/twilio/voice",
      twilioSms: "https://demo.trycloudflare.com/api/twilio/sms",
      twilioStatus: "https://demo.trycloudflare.com/api/twilio/status",
      twilioRecording: "https://demo.trycloudflare.com/api/twilio/recording",
      orchestrationTemplate: "https://demo.trycloudflare.com/api/orchestration/webhook/:triggerId",
    });
  });

  it("extracts public URLs from cloudflared and ngrok output", () => {
    expect(
      extractTunnelPublicUrl("cloudflared", "INF Your quick Tunnel has been created! Visit it at https://demo.trycloudflare.com")
    ).toBe("https://demo.trycloudflare.com");

    expect(
      extractTunnelPublicUrl(
        "ngrok",
        JSON.stringify({
          lvl: "info",
          msg: "started tunnel",
          url: "https://demo.ngrok-free.app",
        })
      )
    ).toBe("https://demo.ngrok-free.app");
  });
});
