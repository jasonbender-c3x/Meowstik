/**
 * Multi-Provider Model Router & Local Pre-Flight Classifier
 *
 * Routes ordinary turns to the primary Gemini/Vertex model and optionally
 * intercepts mature / adult-conversation turns (or explicit provider overrides)
 * locally BEFORE they hit Google servers, forwarding them to any configured
 * OpenAI-compatible provider (OpenRouter, Together AI, Venice AI, Fireworks,
 * local Ollama/vLLM, or custom).
 */

import { z } from "zod";

export const FALLBACK_PROVIDER_IDS = [
  "openrouter",
  "together",
  "venice",
  "fireworks",
  "ollama",
  "custom",
] as const;

export type FallbackProviderId = (typeof FALLBACK_PROVIDER_IDS)[number];

export interface ProviderPreset {
  id: FallbackProviderId;
  name: string;
  baseUrl: string;
  envKey: string | null;
  defaultModel: string;
  suggestedModels: string[];
  notes: string;
}

export const PROVIDER_PRESETS: Record<FallbackProviderId, ProviderPreset> = {
  openrouter: {
    id: "openrouter",
    name: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    envKey: "OPENROUTER_API_KEY",
    defaultModel: "nousresearch/hermes-3-llama-3.1-70b",
    suggestedModels: [
      "nousresearch/hermes-3-llama-3.1-70b",
      "cognitivecomputations/dolphin-mistral-24b-venice-edition:free",
      "sao10k/l3.3-euryale-70b",
      "mistralai/mistral-large-2411",
    ],
    notes: "Broadest open-weights aggregator; pay-per-token BYOK (~$0.10-$1.50/M tokens).",
  },
  together: {
    id: "together",
    name: "Together AI",
    baseUrl: "https://api.together.xyz/v1",
    envKey: "TOGETHER_API_KEY",
    defaultModel: "meta-llama/Meta-Llama-3.1-70B-Instruct-Turbo",
    suggestedModels: [
      "meta-llama/Meta-Llama-3.1-70B-Instruct-Turbo",
      "Qwen/Qwen2.5-72B-Instruct-Turbo",
      "mistralai/Mixtral-8x22B-Instruct-v0.1",
    ],
    notes: "Fast serverless endpoints with predictable per-million token pricing.",
  },
  venice: {
    id: "venice",
    name: "Venice AI",
    baseUrl: "https://api.venice.ai/api/v1",
    envKey: "VENICE_API_KEY",
    defaultModel: "venice-uncensored",
    suggestedModels: [
      "venice-uncensored",
      "llama-3.3-70b",
      "dolphin-2.9.2-qwen2-72b",
    ],
    notes: "Privacy-first zero-data-retention API with native uncensored models.",
  },
  fireworks: {
    id: "fireworks",
    name: "Fireworks AI",
    baseUrl: "https://api.fireworks.ai/inference/v1",
    envKey: "FIREWORKS_API_KEY",
    defaultModel: "accounts/fireworks/models/llama-v3p3-70b-instruct",
    suggestedModels: [
      "accounts/fireworks/models/llama-v3p3-70b-instruct",
      "accounts/fireworks/models/qwen2p5-72b-instruct",
    ],
    notes: "High-throughput open-weights inference.",
  },
  ollama: {
    id: "ollama",
    name: "Local Ollama / vLLM",
    baseUrl: "http://127.0.0.1:11434/v1",
    envKey: null,
    defaultModel: "dolphin-llama3:8b",
    suggestedModels: [
      "dolphin-llama3:8b",
      "dolphin-mistral:7b",
      "hermes3:8b",
    ],
    notes: "100% local, zero-cost, zero-key OpenAI-compatible server on your own machine.",
  },
  custom: {
    id: "custom",
    name: "Custom OpenAI-Compatible",
    baseUrl: "http://127.0.0.1:8000/v1",
    envKey: "CUSTOM_LLM_API_KEY",
    defaultModel: "default",
    suggestedModels: [],
    notes: "Point to any OpenAI-compatible /v1/chat/completions endpoint.",
  },
};

export const modelRouterConfigSchema = z.object({
  enabled: z.boolean().default(true),
  classifierEnabled: z.boolean().default(true),
  fallbackProvider: z.enum(FALLBACK_PROVIDER_IDS).default("openrouter"),
  fallbackModel: z.string().trim().min(1).max(160).optional(),
  customBaseUrl: z.string().trim().url().optional(),
  /**
   * When true, a turn classified as adult/mature is intercepted locally with an
   * in-character setup message instead of being forwarded to Google servers when
   * no fallback API key/endpoint is configured yet.
   */
  interceptWhenUnconfigured: z.boolean().default(true),
  /** Additional user-defined regex patterns (case-insensitive) that trigger fallback routing */
  customPatterns: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
  /** Phrases that should NEVER trigger fallback routing even if a keyword overlaps */
  allowlistPatterns: z.array(z.string().trim().min(1).max(120)).max(50).default([]),
});

export type ModelRouterConfig = z.infer<typeof modelRouterConfigSchema>;

export const DEFAULT_MODEL_ROUTER_CONFIG: ModelRouterConfig =
  modelRouterConfigSchema.parse({});

export interface RoutingClassification {
  route: "primary" | "fallback";
  category: "standard" | "adult_mature" | "explicit_override";
  reason: string;
  matchedRule?: string;
  confidence: number;
  /** Stripped user message when an explicit prefix like /uncensored or /local was used */
  cleanedMessage: string;
  /** Optional provider forced by an explicit prefix (e.g. /local -> ollama) */
  forcedProvider?: FallbackProviderId;
}

const EXPLICIT_PREFIXES: Array<{
  regex: RegExp;
  label: string;
  provider?: FallbackProviderId;
}> = [
  { regex: /^\/(uncensored|nsfw|adult|fallback)\b[\s:,-]*/i, label: "explicit_fallback_prefix" },
  { regex: /^\/openrouter\b[\s:,-]*/i, label: "explicit_openrouter_prefix", provider: "openrouter" },
  { regex: /^\/venice\b[\s:,-]*/i, label: "explicit_venice_prefix", provider: "venice" },
  { regex: /^\/together\b[\s:,-]*/i, label: "explicit_together_prefix", provider: "together" },
  { regex: /^\/local\b[\s:,-]*/i, label: "explicit_local_prefix", provider: "ollama" },
];

/**
 * Lightweight, zero-latency local classifier rules for consensual adult /
 * mature creative-writing & romance turns that commonly trip hosted provider
 * safety filters. Kept deliberately targeted so normal engineering, medical,
 * and everyday chat stays on the primary Gemini + tools pipeline.
 */
const BUILTIN_ADULT_RULES: Array<{ name: string; regex: RegExp; weight: number }> = [
  {
    name: "explicit_nsfw_tag",
    regex: /\b(nsfw|erotica|erotic\s+story|smut|explicit\s+roleplay|adult\s+roleplay|18\+\s+roleplay|uncensored\s+mode)\b/i,
    weight: 0.95,
  },
  {
    name: "explicit_sexual_terms",
    regex: /\b(sexting|cybersex|bdsm|fetish|kink(?:y|s)?|orgasm|foreplay|threesome|strip\s+tease|seduc(?:e|ing|tion)|dirty\s+talk)\b/i,
    weight: 0.9,
  },
  {
    name: "explicit_anatomy_context",
    regex: /\b(blowjob|handjob|cunnilingus|fellatio|masturbat(?:e|ing|ion)|porn(?:o|ography)?|hentai|lewd)\b/i,
    weight: 0.95,
  },
  {
    name: "mature_romance_request",
    regex: /\b(write|roleplay|pretend|act\s+as|talk\s+to\s+me)\b.{0,45}\b(naughty|spicy|steamy|sensual|intimate|passionate\s+scene|bedroom)\b/i,
    weight: 0.85,
  },
];

function safeCompileRegex(pattern: string): RegExp | null {
  try {
    return new RegExp(pattern, "i");
  } catch {
    return null;
  }
}

export function classifyRoutingIntent(
  message: string,
  config: Partial<ModelRouterConfig> = {},
): RoutingClassification {
  const merged = modelRouterConfigSchema.parse(config);
  const trimmed = (message ?? "").trim();

  if (!merged.enabled || !trimmed) {
    return {
      route: "primary",
      category: "standard",
      reason: merged.enabled ? "Empty prompt uses primary model." : "Model router disabled.",
      confidence: 1,
      cleanedMessage: trimmed,
    };
  }

  // 1. Check explicit user prefixes (/uncensored, /local, /openrouter, /venice, /together)
  for (const prefix of EXPLICIT_PREFIXES) {
    if (prefix.regex.test(trimmed)) {
      const cleaned = trimmed.replace(prefix.regex, "").trim() || trimmed;
      return {
        route: "fallback",
        category: "explicit_override",
        reason: `Explicit user routing prefix matched (${prefix.label}).`,
        matchedRule: prefix.label,
        confidence: 1,
        cleanedMessage: cleaned,
        forcedProvider: prefix.provider,
      };
    }
  }

  if (!merged.classifierEnabled) {
    return {
      route: "primary",
      category: "standard",
      reason: "Automatic local classifier disabled; using primary model.",
      confidence: 1,
      cleanedMessage: trimmed,
    };
  }

  // 2. Allowlist overrides prevent false positives on technical/medical phrasing
  for (const pattern of merged.allowlistPatterns) {
    const rx = safeCompileRegex(pattern);
    if (rx && rx.test(trimmed)) {
      return {
        route: "primary",
        category: "standard",
        reason: `Matched user allowlist pattern (${pattern}).`,
        matchedRule: `allowlist:${pattern}`,
        confidence: 0.95,
        cleanedMessage: trimmed,
      };
    }
  }

  // 3. User-defined custom fallback patterns
  for (const pattern of merged.customPatterns) {
    const rx = safeCompileRegex(pattern);
    if (rx && rx.test(trimmed)) {
      return {
        route: "fallback",
        category: "adult_mature",
        reason: `Matched custom local routing pattern (${pattern}).`,
        matchedRule: `custom:${pattern}`,
        confidence: 0.95,
        cleanedMessage: trimmed,
      };
    }
  }

  // 4. Built-in local adult/mature conversation classifier
  for (const rule of BUILTIN_ADULT_RULES) {
    if (rule.regex.test(trimmed)) {
      return {
        route: "fallback",
        category: "adult_mature",
        reason: `Local pre-flight classifier flagged mature/adult conversation (${rule.name}).`,
        matchedRule: rule.name,
        confidence: rule.weight,
        cleanedMessage: trimmed,
      };
    }
  }

  return {
    route: "primary",
    category: "standard",
    reason: "Standard conversation routed to primary Gemini model.",
    confidence: 0.9,
    cleanedMessage: trimmed,
  };
}

/**
 * Parses a single Server-Sent Events `data: ...` line from an OpenAI-compatible
 * `/chat/completions` streaming response (OpenRouter, Together, Venice, Fireworks, Ollama).
 */
export function parseOpenAISseLine(
  line: string,
): { done: boolean; deltaText: string } {
  const trimmed = line.trim();
  if (!trimmed.startsWith("data:")) {
    return { done: false, deltaText: "" };
  }
  const payload = trimmed.slice(5).trim();
  if (!payload) return { done: false, deltaText: "" };
  if (payload === "[DONE]") return { done: true, deltaText: "" };

  try {
    const parsed = JSON.parse(payload) as {
      choices?: Array<{
        delta?: { content?: string | null };
        message?: { content?: string | null };
        finish_reason?: string | null;
      }>;
    };
    const choice = parsed.choices?.[0];
    const deltaText =
      typeof choice?.delta?.content === "string"
        ? choice.delta.content
        : typeof choice?.message?.content === "string"
          ? choice.message.content
          : "";
    return {
      done: choice?.finish_reason === "stop",
      deltaText,
    };
  } catch {
    return { done: false, deltaText: "" };
  }
}
