import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
const MAX_ARTICLE_LENGTH = 100_000;
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 4;

export interface ReadableContent {
  title: string;
  text: string;
  sourceType: "article" | "pdf" | "youtube";
  limitedAccess: boolean;
}

interface PublicAddress {
  address: string;
  family: number;
}

export function isPublicReadAddress(address: string, family: number): boolean {
  if (family === 4) {
    const octets = address.split(".").map(Number);
    const [first, second] = octets;
    return !(
      first === 0 ||
      first === 10 ||
      first === 127 ||
      first >= 224 ||
      (first === 169 && second === 254) ||
      (first === 172 && second >= 16 && second <= 31) ||
      (first === 192 && (second === 168 || second === 0 || second === 0 && octets[2] === 2)) ||
      (first === 198 && (second === 18 || second === 19 || second === 51)) ||
      (first === 203 && second === 0 && octets[2] === 113) ||
      (first === 100 && second >= 64 && second <= 127)
    );
  }

  const normalized = address.toLowerCase();
  const [first, second] = normalized.split(":");
  const firstGroup = Number.parseInt(first || "0", 16);
  const secondGroup = Number.parseInt(second || "0", 16);
  return (
    !normalized.startsWith("::ffff:") &&
    (firstGroup & 0xe000) === 0x2000 &&
    firstGroup !== 0x2002 &&
    !(firstGroup === 0x2001 && (secondGroup === 0 || secondGroup === 2)) &&
    !normalized.startsWith("2001:db8:")
  );
}

export function validateReadUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Enter a valid article URL.");
  }

  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    !url.hostname
  ) {
    throw new Error("Only public HTTP and HTTPS article links are supported.");
  }
  if (url.port && !["80", "443"].includes(url.port)) {
    throw new Error("Links on non-standard ports are not supported.");
  }
  return url;
}

async function resolvePublicAddress(hostname: string): Promise<PublicAddress> {
  const normalizedHostname = hostname.replace(/^\[|\]$/g, "");
  if (normalizedHostname.toLowerCase() === "localhost" || normalizedHostname.endsWith(".localhost")) {
    throw new Error("Links to private or local network addresses are not supported.");
  }

  const literalFamily = isIP(normalizedHostname);
  const addresses = literalFamily
    ? [{ address: normalizedHostname, family: literalFamily }]
    : await lookup(normalizedHostname, { all: true, verbatim: true });

  if (
    addresses.length === 0 ||
    addresses.some(({ address, family }) => !isPublicReadAddress(address, family))
  ) {
    throw new Error("Links to private or local network addresses are not supported.");
  }
  return addresses[0];
}

async function requestPublicUrl(url: URL, redirects = 0): Promise<{
  body: Buffer;
  contentType: string;
}> {
  const address = await resolvePublicAddress(url.hostname);
  const hostname = url.hostname.replace(/^\[|\]$/g, "");
  const requestOptions: import("node:https").RequestOptions = {
    protocol: url.protocol,
    hostname: address.address,
    port: url.port ? Number(url.port) : undefined,
    path: `${url.pathname}${url.search}`,
    method: "GET",
    headers: {
      Host: url.host,
      "User-Agent": "Meowstik Read-to-Me/1.0",
      Accept: "text/html,application/pdf,application/xml,text/xml;q=0.9,*/*;q=0.1",
    },
    servername: isIP(hostname) ? undefined : hostname,
  };

  const response = await new Promise<{
    statusCode: number;
    headers: import("node:http").IncomingHttpHeaders;
    body: Buffer;
  }>((resolve, reject) => {
    let settled = false;
    let size = 0;
    const chunks: Buffer[] = [];
    const finish = (error?: Error, result?: {
      statusCode: number;
      headers: import("node:http").IncomingHttpHeaders;
      body: Buffer;
    }) => {
      if (settled) return;
      settled = true;
      if (error) reject(error);
      else resolve(result!);
    };

    const handleResponse = (res: import("node:http").IncomingMessage) => {
      const statusCode = res.statusCode ?? 0;
      const contentLength = Number(res.headers["content-length"]);
      if (Number.isFinite(contentLength) && contentLength > MAX_RESPONSE_BYTES) {
        res.destroy();
        finish(new Error("This article is too large to read."));
        return;
      }

      res.on("data", (chunk: Buffer | string) => {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += buffer.length;
        if (size > MAX_RESPONSE_BYTES) {
          res.destroy();
          finish(new Error("This article is too large to read."));
          return;
        }
        chunks.push(buffer);
      });
      res.on("end", () => {
        finish(undefined, {
          statusCode,
          headers: res.headers,
          body: Buffer.concat(chunks),
        });
      });
      res.on("error", (error) => finish(error));
    };
    const req = url.protocol === "https:"
      ? httpsRequest(requestOptions, handleResponse)
      : httpRequest(requestOptions, handleResponse);

    req.setTimeout(REQUEST_TIMEOUT_MS, () => {
      req.destroy(new Error("The article site took too long to respond."));
    });
    req.on("error", (error) => finish(error));
    req.end();
  });

  if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
    const location = response.headers.location;
    if (!location || redirects >= MAX_REDIRECTS) {
      throw new Error("The article link redirects too many times.");
    }
    return requestPublicUrl(validateReadUrl(new URL(location, url).toString()), redirects + 1);
  }
  if (response.statusCode < 200 || response.statusCode >= 300) {
    throw new Error("This article could not be accessed. It may require a subscription or sign-in.");
  }

  return {
    body: response.body,
    contentType: String(response.headers["content-type"] ?? "").toLowerCase(),
  };
}

function decodeEntities(value: string): string {
  return value.replace(
    /&(?:nbsp|#160|amp|quot|#39|apos|lt|gt|#\d+|#x[0-9a-f]+);/gi,
    (entity) => {
      const namedEntities: Record<string, string> = {
        "&nbsp;": " ",
        "&#160;": " ",
        "&amp;": "&",
        "&quot;": '"',
        "&#39;": "'",
        "&apos;": "'",
        "&lt;": "<",
        "&gt;": ">",
      };
      const named = namedEntities[entity.toLowerCase()];
      if (named !== undefined) return named;
      const numeric = entity.match(/^&#(x[0-9a-f]+|\d+);$/i)?.[1];
      const codePoint = numeric?.[0].toLowerCase() === "x"
        ? Number.parseInt(numeric.slice(1), 16)
        : Number(numeric);
      return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : " ";
    },
  );
}

export function extractArticleHtml(html: string): { title: string; text: string } {
  const title = decodeEntities(
    html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]?.replace(/<[^>]+>/g, " ") ?? "",
  ).replace(/\s+/g, " ").trim();
  const mainContent =
    html.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1] ??
    html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ??
    html;
  const text = decodeEntities(
    mainContent
      .replace(/<(script|style|nav|header|footer|aside|form|noscript|svg|iframe|button)\b[^>]*>[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|section|article)>/gi, "\n")
      .replace(/<[^>]*>/g, " "),
  )
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/\n\s*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { title, text };
}

export function parseYouTubePlayerResponse(html: string): Record<string, any> | undefined {
  const marker = /ytInitialPlayerResponse\s*=\s*/.exec(html);
  if (!marker) return undefined;
  const start = html.indexOf("{", marker.index + marker[0].length);
  if (start < 0) return undefined;

  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < html.length; index++) {
    const char = html[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "{") depth++;
    else if (char === "}" && --depth === 0) {
      try {
        return JSON.parse(html.slice(start, index + 1));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

function extractYouTubeId(url: URL): string | undefined {
  if (url.hostname === "youtu.be") return url.pathname.slice(1).split("/")[0];
  if (url.hostname === "youtube.com" || url.hostname.endsWith(".youtube.com")) {
    if (url.pathname === "/watch") return url.searchParams.get("v") ?? undefined;
    return url.pathname.match(/^\/(?:embed|shorts)\/([^/]+)/)?.[1];
  }
  return undefined;
}

export function parseYouTubeCaptions(xml: string): string {
  return Array.from(xml.matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/gi), (match) =>
    decodeEntities(match[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()),
  )
    .filter(Boolean)
    .join(" ");
}

function trimText(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, MAX_ARTICLE_LENGTH);
}

function isLimitedAccess(text: string): boolean {
  return /subscribe to continue|subscribe for full access|sign in to read|subscriber-only|paywall/i.test(text);
}

async function extractYouTubeContent(url: URL): Promise<ReadableContent> {
  const page = await requestPublicUrl(url);
  const player = parseYouTubePlayerResponse(page.body.toString("utf8"));
  const tracks = player?.captions?.playerCaptionsTracklistRenderer?.captionTracks ?? [];
  const track = tracks.find((candidate: any) => candidate.kind !== "asr") ?? tracks[0];
  if (!track?.baseUrl) {
    throw new Error("No public captions are available for this YouTube video.");
  }

  const transcriptUrl = validateReadUrl(track.baseUrl);
  if (!["youtube.com", "www.youtube.com"].includes(transcriptUrl.hostname)) {
    throw new Error("A safe YouTube transcript could not be retrieved.");
  }
  const transcript = await requestPublicUrl(transcriptUrl);
  const text = trimText(parseYouTubeCaptions(transcript.body.toString("utf8")));
  if (!text) throw new Error("The YouTube transcript is empty.");
  return {
    title: String(player?.videoDetails?.title ?? "YouTube video"),
    text,
    sourceType: "youtube",
    limitedAccess: false,
  };
}

export async function extractReadableContent(value: string): Promise<ReadableContent> {
  const url = validateReadUrl(value);
  const youtubeId = extractYouTubeId(url);
  if (youtubeId) return extractYouTubeContent(url);

  const response = await requestPublicUrl(url);
  if (response.contentType.includes("application/pdf") || url.pathname.toLowerCase().endsWith(".pdf")) {
    const { PDFParse } = await import("pdf-parse");
    const parser = new PDFParse({ data: response.body });
    try {
      const result = await parser.getText();
      const text = trimText(result.text ?? "");
      if (!text) throw new Error("No readable text was found in this PDF.");
      return {
        title: url.pathname.split("/").pop()?.replace(/\.pdf$/i, "") || "PDF document",
        text,
        sourceType: "pdf",
        limitedAccess: false,
      };
    } finally {
      await parser.destroy();
    }
  }

  if (!response.contentType.includes("text/html") && !response.contentType.includes("application/xhtml")) {
    throw new Error("This link is not an HTML article or PDF.");
  }
  const article = extractArticleHtml(response.body.toString("utf8"));
  const text = trimText(article.text);
  const limitedAccess = isLimitedAccess(text);
  if (text.length < 80 && !limitedAccess) {
    throw new Error("I couldn’t find enough readable article text. The page may be paywalled or require sign-in.");
  }
  return {
    title: article.title || url.hostname,
    text,
    sourceType: "article",
    limitedAccess,
  };
}

export const readToMeLimits = {
  maxArticleLength: MAX_ARTICLE_LENGTH,
  maxResponseBytes: MAX_RESPONSE_BYTES,
};
