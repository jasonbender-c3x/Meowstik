import { domainToASCII } from "node:url";

const GODADDY_API = "https://api.godaddy.com";
const REQUEST_TIMEOUT_MS = 8_000;
const MAX_RESPONSE_SIZE = 512_000;

type ProviderStatus = "checked" | "not_found" | "unconfigured" | "error";

interface Money {
  currencyCode: string;
  value: number;
}

interface DomainSuggestion {
  domain: string;
  available: true;
  price: Money | null;
  renewalPrice: Money | null;
}

export interface DomainSearchResult {
  domain: string;
  rdap: {
    status: "found" | "not_found" | "error";
    registrar: string | null;
    expirationDate: string | null;
  };
  availability: {
    status: ProviderStatus;
    available: boolean | null;
    definitive: boolean | null;
    price: Money | null;
  };
  valuation: {
    status: ProviderStatus;
    estimatedValue: Money | null;
    suggestedListPrice: Money | null;
  };
  suggestions: {
    status: ProviderStatus;
    items: DomainSuggestion[];
  };
}

export function normalizeDomain(value: string): string | null {
  const ascii = domainToASCII(value.trim().replace(/\.$/, "").toLowerCase());
  if (!ascii || ascii.length > 253 || !ascii.includes(".")) return null;

  const labels = ascii.split(".");
  if (labels.some((label) =>
    label.length === 0 ||
    label.length > 63 ||
    !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)
  )) {
    return null;
  }

  return ascii;
}

async function requestJson(
  fetcher: typeof fetch,
  url: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; data: unknown }> {
  const response = await fetcher(url, {
    headers,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) return { status: response.status, data: null };

  const body = await response.text();
  if (body.length > MAX_RESPONSE_SIZE) throw new Error("Provider response was too large");
  return { status: response.status, data: JSON.parse(body) as unknown };
}

function readMoney(value: unknown): Money | null {
  if (!value || typeof value !== "object") return null;
  const money = value as Record<string, unknown>;
  if (typeof money.currencyCode !== "string" || typeof money.value !== "number" || !Number.isFinite(money.value)) {
    return null;
  }
  return { currencyCode: money.currencyCode, value: money.value };
}

function extractRegistrar(entities: unknown): string | null {
  if (!Array.isArray(entities)) return null;

  for (const entity of entities) {
    if (!entity || typeof entity !== "object") continue;
    const record = entity as Record<string, unknown>;
    const roles = Array.isArray(record.roles) ? record.roles : [];
    const card = Array.isArray(record.vcardArray) ? record.vcardArray[1] : null;
    const formattedName = Array.isArray(card)
      ? card.find((entry) => Array.isArray(entry) && entry[0] === "fn")?.[3]
      : null;
    const name = typeof formattedName === "string" ? formattedName : null;

    if (roles.includes("registrar") && (name || typeof record.handle === "string")) {
      return name || (record.handle as string);
    }

    const nested = extractRegistrar(record.entities);
    if (nested) return nested;
  }

  return null;
}

async function lookupRdap(domain: string, fetcher: typeof fetch): Promise<DomainSearchResult["rdap"]> {
  try {
    const response = await requestJson(
      fetcher,
      `https://rdap.org/domain/${encodeURIComponent(domain)}`,
      { Accept: "application/rdap+json, application/json" },
    );
    if (response.status === 404) return { status: "not_found", registrar: null, expirationDate: null };
    if (response.status < 200 || response.status >= 300 || !response.data || typeof response.data !== "object") {
      return { status: "error", registrar: null, expirationDate: null };
    }

    const data = response.data as Record<string, unknown>;
    const events = Array.isArray(data.events) ? data.events : [];
    const expiration = events.find((event) => {
      if (!event || typeof event !== "object") return false;
      const action = (event as Record<string, unknown>).eventAction;
      return typeof action === "string" && action.toLowerCase().includes("expiration");
    }) as Record<string, unknown> | undefined;

    return {
      status: "found",
      registrar: extractRegistrar(data.entities),
      expirationDate: typeof expiration?.eventDate === "string" ? expiration.eventDate : null,
    };
  } catch {
    return { status: "error", registrar: null, expirationDate: null };
  }
}

function godaddyHeaders(token: string): Record<string, string> {
  return { Accept: "application/json", Authorization: "Bearer " + token };
}

async function lookupAvailability(
  domain: string,
  token: string,
  fetcher: typeof fetch,
): Promise<DomainSearchResult["availability"]> {
  try {
    const url = new URL("/v3/domains/check-availability", GODADDY_API);
    url.searchParams.set("domain", domain);
    const response = await requestJson(fetcher, url.toString(), godaddyHeaders(token));
    if (response.status < 200 || response.status >= 300 || !response.data || typeof response.data !== "object") {
      return { status: "error", available: null, definitive: null, price: null };
    }

    const data = response.data as Record<string, unknown>;
    if (typeof data.available !== "boolean") {
      return { status: "error", available: null, definitive: null, price: null };
    }
    return {
      status: "checked",
      available: data.available,
      definitive: typeof data.definitive === "boolean" ? data.definitive : null,
      price: readMoney(data.price),
    };
  } catch {
    return { status: "error", available: null, definitive: null, price: null };
  }
}

async function lookupValuation(
  domain: string,
  token: string,
  fetcher: typeof fetch,
): Promise<DomainSearchResult["valuation"]> {
  try {
    const url = new URL("/v1/domains/govalues", GODADDY_API);
    url.searchParams.set("domainName", domain);
    const response = await requestJson(fetcher, url.toString(), godaddyHeaders(token));
    if (response.status < 200 || response.status >= 300 || !response.data || typeof response.data !== "object") {
      return { status: "error", estimatedValue: null, suggestedListPrice: null };
    }

    const data = response.data as Record<string, unknown>;
    return {
      status: "checked",
      estimatedValue: readMoney(data.goValue),
      suggestedListPrice: readMoney(data.listPrice),
    };
  } catch {
    return { status: "error", estimatedValue: null, suggestedListPrice: null };
  }
}

function normalizeSuggestions(data: unknown): DomainSuggestion[] {
  if (!data || typeof data !== "object") return [];
  const items = (data as Record<string, unknown>).items;
  if (!Array.isArray(items)) return [];

  const suggestions = new Map<string, DomainSuggestion>();
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const domain = typeof record.domain === "string" ? normalizeDomain(record.domain) : null;
    if (!domain) continue;

    const prices = Array.isArray(record.prices) ? record.prices : [];
    const firstPrice = prices.find((price) =>
      price && typeof price === "object" && (price as Record<string, unknown>).period === 1
    ) as Record<string, unknown> | undefined;
    suggestions.set(domain, {
      domain,
      available: true,
      price: readMoney(firstPrice?.price),
      renewalPrice: readMoney(firstPrice?.renewalPrice),
    });
    if (suggestions.size === 6) break;
  }
  return [...suggestions.values()];
}

async function lookupSuggestions(
  domain: string,
  token: string,
  fetcher: typeof fetch,
): Promise<DomainSearchResult["suggestions"]> {
  try {
    const url = new URL("/v3/domains/suggestions", GODADDY_API);
    url.searchParams.set("query", domain);
    url.searchParams.set("pageSize", "6");
    const response = await requestJson(fetcher, url.toString(), godaddyHeaders(token));
    if (response.status < 200 || response.status >= 300) return { status: "error", items: [] };
    return { status: "checked", items: normalizeSuggestions(response.data) };
  } catch {
    return { status: "error", items: [] };
  }
}

export async function searchDomain(
  domain: string,
  options: { token?: string; fetcher?: typeof fetch } = {},
): Promise<DomainSearchResult> {
  const normalizedDomain = normalizeDomain(domain);
  if (!normalizedDomain) throw new Error("Enter a valid domain name.");

  const fetcher = options.fetcher ?? fetch;
  const token = options.token === undefined
    ? process.env.GODADDY_API_TOKEN?.trim()
    : options.token.trim();
  const [rdap, availability, valuation, suggestions] = await Promise.all([
    lookupRdap(normalizedDomain, fetcher),
    token
      ? lookupAvailability(normalizedDomain, token, fetcher)
      : Promise.resolve({ status: "unconfigured" as const, available: null, definitive: null, price: null }),
    token
      ? lookupValuation(normalizedDomain, token, fetcher)
      : Promise.resolve({ status: "unconfigured" as const, estimatedValue: null, suggestedListPrice: null }),
    token
      ? lookupSuggestions(normalizedDomain, token, fetcher)
      : Promise.resolve({ status: "unconfigured" as const, items: [] }),
  ]);

  return { domain: normalizedDomain, rdap, availability, valuation, suggestions };
}
