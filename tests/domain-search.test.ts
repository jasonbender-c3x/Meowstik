import { describe, expect, it, vi } from "vitest";
import { normalizeDomain, searchDomain } from "../server/integrations/domain-search";

describe("domain search integration", () => {
  it("normalizes valid domain names and rejects URL-shaped input", () => {
    expect(normalizeDomain(" WWW.Example.com. ")).toBe("www.example.com");
    expect(normalizeDomain("münich.de")).toBe("xn--mnich-kva.de");
    expect(normalizeDomain("https://example.com/path")).toBeNull();
    expect(normalizeDomain("not a domain")).toBeNull();
  });

  it("combines RDAP, GoDaddy availability, valuation, and available alternatives", async () => {
    const calls: Array<{ url: URL; init?: RequestInit }> = [];
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      calls.push({ url, init });

      if (url.hostname === "rdap.org") {
        return Response.json({
          entities: [{
            handle: "registrar-1",
            roles: ["registrar"],
            vcardArray: ["vcard", [["fn", {}, "text", "Example Registrar"]]],
          }],
          events: [{ eventAction: "expiration", eventDate: "2030-01-02T00:00:00Z" }],
        });
      }
      if (url.pathname.endsWith("/check-availability")) {
        return Response.json({ available: false, definitive: true });
      }
      if (url.pathname.endsWith("/govalues")) {
        return Response.json({
          goValue: { currencyCode: "USD", value: 1200 },
          listPrice: { currencyCode: "USD", value: 1400 },
        });
      }
      return Response.json({
        items: [{
          domain: "example.net",
          prices: [{
            period: 1,
            price: { currencyCode: "USD", value: 1299 },
            renewalPrice: { currencyCode: "USD", value: 1999 },
          }],
        }],
      });
    }) as unknown as typeof fetch;

    const result = await searchDomain("Example.com", { token: "not-a-real-token", fetcher });

    expect(result).toMatchObject({
      domain: "example.com",
      rdap: {
        status: "found",
        registrar: "Example Registrar",
        expirationDate: "2030-01-02T00:00:00Z",
      },
      availability: { status: "checked", available: false, definitive: true },
      valuation: {
        status: "checked",
        estimatedValue: { currencyCode: "USD", value: 1200 },
        suggestedListPrice: { currencyCode: "USD", value: 1400 },
      },
      suggestions: {
        status: "checked",
        items: [{ domain: "example.net", available: true }],
      },
    });
    expect(result.rdap).not.toHaveProperty("entities");
    expect(calls).toHaveLength(4);
    const godaddyCalls = calls.filter(({ url }) => url.hostname === "api.godaddy.com");
    expect(godaddyCalls).toHaveLength(3);
    expect(godaddyCalls.every(({ init }) =>
      (init?.headers as Record<string, string>).Authorization === ["Bearer", "not-a-real-token"].join(" ")
    )).toBe(true);
  });

  it("returns public RDAP data when the GoDaddy token is not configured", async () => {
    const fetcher = vi.fn(async () => Response.json({ events: [] })) as unknown as typeof fetch;
    const result = await searchDomain("example.com", { token: "", fetcher });

    expect(result.rdap.status).toBe("found");
    expect(result.availability.status).toBe("unconfigured");
    expect(result.valuation.status).toBe("unconfigured");
    expect(result.suggestions).toEqual({ status: "unconfigured", items: [] });
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("does not make network requests for invalid domains", async () => {
    const fetcher = vi.fn() as unknown as typeof fetch;
    await expect(searchDomain("http://127.0.0.1/", { fetcher })).rejects.toThrow("Enter a valid domain name.");
    expect(fetcher).not.toHaveBeenCalled();
  });
});
