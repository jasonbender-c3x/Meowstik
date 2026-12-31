/**
 * Server-Side Multi-Provider Model Router Service
 *
 * Persists user routing preferences to `.local/model-router.json`, inspects
 * available BYOK provider keys from process.env (never exposing raw secrets),
 * and streams completions from any OpenAI-compatible fallback provider
 * (OpenRouter, Together AI, Venice AI, Fireworks, Ollama/vLLM, or custom).
 */

import fs from "fs";
import path from "path";
import {
  classifyRoutingIntent,
  DEFAULT_MODEL_ROUTER_CONFIG,
  FALLBACK_PROVIDER_IDS,
  modelRouterConfigSchema,
  parseOpenAISseLine,
  PROVIDER_PRESETS,
  type FallbackProviderId,
  type ModelRouterConfig,
  type RoutingClassification,
} from "@shared/model-router";

const CONFIG_PATH = path.resolve(process.cwd(), ".local", "model-router.json");

export interface ProviderStatus {
  id: FallbackProviderId;
  name: string;
  baseUrl: string;
  envKey: string | null;
  configured: boolean;
  defaultModel: string;
  suggestedModels: string[];
  notes: string;
}

export interface ResolvedFallbackTarget {
  providerId: FallbackProviderId;
  providerName: string;
  baseUrl: string;
  model: string;
  apiKey: string | null;
  configured: boolean;
  envKey: string | null;
}

export interface OpenAIChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

function getProviderApiKey(providerId: FallbackProviderId): string | null {
  const preset = PROVIDER_PRESETS[providerId];
  if (!preset.envKey) return null;
  const val = process.env[preset.envKey]?.trim();
  return val ? val : null;
}

function getProviderBaseUrl(
  providerId: FallbackProviderId,
  config: ModelRouterConfig,
): string {
  if (providerId === "ollama") {
    return (process.env.OLLAMA_BASE_URL?.trim() || PROVIDER_PRESETS.ollama.baseUrl).replace(/\/+$/, "");
  }
  if (providerId === "custom") {
    return (
      config.customBaseUrl?.trim() ||
      process.env.CUSTOM_LLM_BASE_URL?.trim() ||
      PROVIDER_PRESETS.custom.baseUrl
    ).replace(/\/+$/, "");
  }
  return PROVIDER_PRESETS[providerId].baseUrl.replace(/\/+$/, "");
}

function isProviderConfigured(
  providerId: FallbackProviderId,
  config: ModelRouterConfig,
): boolean {
  if (providerId === "ollama") {
    // Ollama is considered configured when explicitly selected or OLLAMA_BASE_URL is set
    return (
      config.fallbackProvider === "ollama" || Boolean(process.env.OLLAMA_BASE_URL?.trim())
    );
  }
  if (providerId === "custom") {
    return Boolean(config.customBaseUrl?.trim() || process.env.CUSTOM_LLM_BASE_URL?.trim());
  }
  return Boolean(getProviderApiKey(providerId));
}

class ModelRouterService {
  private cachedConfig: ModelRouterConfig | null = null;

  getConfig(): ModelRouterConfig {
    if (this.cachedConfig) return this.cachedConfig;
    try {
      if (fs.existsSync(CONFIG_PATH)) {
        const raw = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf-8"));
        this.cachedConfig = modelRouterConfigSchema.parse(raw);
        return this.cachedConfig;
      }
    } catch (err) {
      console.warn("[ModelRouter] Failed to read config, using defaults:", err);
    }
    this.cachedConfig = { ...DEFAULT_MODEL_ROUTER_CONFIG };
    return this.cachedConfig;
  }

  saveConfig(patch: Partial<ModelRouterConfig>): ModelRouterConfig {
    const next = modelRouterConfigSchema.parse({
      ...this.getConfig(),
      ...patch,
    });
    fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2), "utf-8");
    this.cachedConfig = next;
    return next;
  }

  listProviders(): ProviderStatus[] {
    const config = this.getConfig();
    return FALLBACK_PROVIDER_IDS.map((id) => {
      const preset = PROVIDER_PRESETS[id];
      return {
        id,
        name: preset.name,
        baseUrl: getProviderBaseUrl(id, config),
        envKey: preset.envKey,
        configured: isProviderConfigured(id, config),
        defaultModel: preset.defaultModel,
        suggestedModels: preset.suggestedModels,
        notes: preset.notes,
      };
    });
  }

  resolveFallbackTarget(
    forcedProvider?: FallbackProviderId,
    forcedModel?: string,
  ): ResolvedFallbackTarget {
    const config = this.getConfig();
    const providerId = forcedProvider ?? config.fallbackProvider;
    const preset = PROVIDER_PRESETS[providerId];
    const apiKey = getProviderApiKey(providerId);
    const baseUrl = getProviderBaseUrl(providerId, config);
    const model =
      forcedModel?.trim() ||
      (!forcedProvider && config.fallbackModel?.trim()) ||
      preset.defaultModel;

    return {
      providerId,
      providerName: preset.name,
      baseUrl,
      model,
      apiKey,
      configured: isProviderConfigured(providerId, config),
      envKey: preset.envKey,
    };
  }

  classifyTurn(
    message: string,
    options?: { providerOverride?: FallbackProviderId },
  ): {
    classification: RoutingClassification;
    target: ResolvedFallbackTarget | null;
    config: ModelRouterConfig;
  } {
    const config = this.getConfig();
    if (options?.providerOverride) {
      const target = this.resolveFallbackTarget(options.providerOverride);
      return {
        classification: {
          route: "fallback",
          category: "explicit_override",
          reason: `Explicit request provider override (${options.providerOverride}).`,
          matchedRule: `override:${options.providerOverride}`,
          confidence: 1,
          cleanedMessage: message.trim(),
          forcedProvider: options.providerOverride,
        },
        target,
        config,
      };
    }

    const classification = classifyRoutingIntent(message, config);
    if (classification.route === "primary") {
      return { classification, target: null, config };
    }
    const target = this.resolveFallbackTarget(classification.forcedProvider);
    return { classification, target, config };
  }

  buildUnconfiguredGuidance(target: ResolvedFallbackTarget): string {
    const keyHint = target.envKey
      ? `Add \`${target.envKey}\` to your \`.env\` file`
      : `Start Ollama locally at \`${target.baseUrl}\``;
    return (
      `I intercepted that message locally before sending it to Google so your session stays private and uninterrupted. ` +
      `Your fallback route is set to **${target.providerName}** (\`${target.model}\`), which isn't connected yet.\n\n` +
      `To enable uncensored/mature fallback routing:\n` +
      `1. ${keyHint} (or switch providers via \`PUT /api/model-router\`: OpenRouter, Venice AI, Together AI, Fireworks, or local Ollama).\n` +
      `2. Restart Meowstik—any future turns flagged by the local classifier (or prefixed with \`/uncensored\` or \`/local\`) will route straight there automatically.`
    );
  }

  /**
   * Streams tokens from an OpenAI-compatible `/chat/completions` endpoint.
   */
  async streamOpenAICompatible(params: {
    target: ResolvedFallbackTarget;
    messages: OpenAIChatMessage[];
    onToken: (delta: string) => void;
    signal?: AbortSignal;
  }): Promise<{ fullText: string; provider: string; model: string }> {
    const { target, messages, onToken, signal } = params;
    const endpoint = `${target.baseUrl}/chat/completions`;

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (target.apiKey) {
      headers.Authorization = `Bearer ${target.apiKey}`;
    }
    if (target.providerId === "openrouter") {
      headers["HTTP-Referer"] = "https://meowstik.local";
      headers["X-Title"] = "Meowstik";
    }

    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      signal,
      body: JSON.stringify({
        model: target.model,
        messages,
        stream: true,
        temperature: 0.85,
      }),
    });

    if (!response.ok || !response.body) {
      const errorText = await response.text().catch(() => response.statusText);
      throw new Error(
        `${target.providerName} returned HTTP ${response.status}: ${errorText.slice(0, 300)}`,
      );
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let fullText = "";

    let reading = true;
    while (reading) {
      const { value, done } = await reader.read();
      if (done) {
        reading = false;
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";

      for (const line of lines) {
        const parsed = parseOpenAISseLine(line);
        if (parsed.deltaText) {
          fullText += parsed.deltaText;
          onToken(parsed.deltaText);
        }
        if (parsed.done) {
          return { fullText, provider: target.providerId, model: target.model };
        }
      }
    }

    if (buffer.trim()) {
      const parsed = parseOpenAISseLine(buffer);
      if (parsed.deltaText) {
        fullText += parsed.deltaText;
        onToken(parsed.deltaText);
      }
    }

    return { fullText, provider: target.providerId, model: target.model };
  }
}

export const modelRouterService = new ModelRouterService();
