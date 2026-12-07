import { ANTI_DRIFT_REMINDER } from "./promptTemplates.ts";

// Cleanly beats Supabase Free-plan's 150s wall-clock kill (546) so the frontend
// receives a structured 504 timeout warning with peak-hours info and Resubmit.
const AI_TIMEOUT_MS = 135_000;

// Default reasoning effort for DeepSeek V4 Pro when no explicit override is passed.
// "low" cuts Pro's hidden thinking cost and latency; set to "none" for fastest/cheapest
// or undefined to fall back to DeepSeek's provider default.
const DEEPSEEK_PRO_DEFAULT_REASONING: "none" | "low" | "high" | "max" | undefined = "low";

// Maps the React dropdown ID to the actual API string.
// If the frontend fails to send an ID, it falls back to the default provider strings.
export const PROVIDER_MODELS: Record<string, string> = {
  // The Frontend Dropdown IDs
  "deepseek-flash": "deepseek-flash",
  "deepseek-v4-pro": "deepseek-v4-pro",
  "openai-gpt4o-mini": "gpt-4o-mini",
  "openai-gpt4o": "gpt-4o",
  "gemini-3.8-flash": "gemini-2.0-flash",
  "claude-haiku-5.5": "claude-3-5-haiku-20241022",
  "claude-sonnet-5.5": "Claude Sonnet 5.5",
  "local-ai": "local-model",

  // The Defaults (if no dropdown choice is sent)
  deepseek: "deepseek-v4-pro",
  openai: "gpt-4o",
  gemini: "gemini-2.0-flash",
  claude: "Claude Sonnet 5.5",
  custom: "gpt-4o",
};

export const PROVIDER_ENDPOINTS: Record<string, string> = {
  deepseek: "https://api.deepseek.com/chat/completions",
  openai: "https://api.openai.com/v1/chat/completions",
  claude: "https://api.anthropic.com/v1/messages",
};

function getProviderDisplayName(provider: string): string {
  if (provider === "deepseek") return "DeepSeek";
  if (provider === "openai") return "OpenAI";
  if (provider === "claude") return "Claude";
  if (provider === "gemini") return "Gemini";
  return "Custom provider";
}

/**
 * Runs fetch() with a 135s timeout while still respecting the caller's Stop button signal.
 * - If the player clicked Stop: re-throws AbortError so narrate/index.ts returns 499 cleanly.
 * - If the 135s guard fires: returns timedOut = true so callAI returns a clean 504.
 */
async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  callerSignal?: AbortSignal,
  timeoutMs = AI_TIMEOUT_MS,
): Promise<{ response: Response | null; timedOut: boolean; networkError: string | null }> {
  const controller = new AbortController();
  let timedOut = false;

  const onCallerAbort = () => controller.abort();
  if (callerSignal) {
    if (callerSignal.aborted) {
      controller.abort();
    } else {
      callerSignal.addEventListener("abort", onCallerAbort, { once: true });
    }
  }

  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    return { response, timedOut: false, networkError: null };
  } catch (err) {
    if (callerSignal?.aborted && !timedOut) {
      throw err;
    }
    if (timedOut) {
      return { response: null, timedOut: true, networkError: null };
    }
    return {
      response: null,
      timedOut: false,
      networkError: err instanceof Error ? err.message : "Network request to AI provider failed.",
    };
  } finally {
    clearTimeout(timeoutId);
    callerSignal?.removeEventListener("abort", onCallerAbort);
  }
}

/**
 * Routes the AI call to the correct provider endpoint and request format.
 * Includes the Envelope Architecture (Sandwich), Frequency Penalties, and a 135s timeout guard.
 */
export async function callAI(
  provider: string,
  apiKey: string,
  baseUrl: string | null,
  systemPrompt: string,
  conversationMessages: Array<{ role: string; content: string }>,
  requestedModel?: string,
  signal?: AbortSignal,
  reasoningEffort?: "none" | "low" | "medium" | "high" | "max",
): Promise<{
  response: Response | null;
  providerError: string | null;
  providerStatus?: number;
  sentThinking?: { type: string };
  sentReasoningEffort?: string;
}> {
  // Use the specific model requested by the UI, or fallback to the provider's default
  const lookupKey = requestedModel || provider;
  const model = PROVIDER_MODELS[lookupKey] ?? "gpt-4o";
  const providerName = getProviderDisplayName(provider);
  const timeoutSecs = Math.round(AI_TIMEOUT_MS / 1000);

  // ---- GEMINI NATIVE API ----
  if (provider === "gemini") {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

    const contents = conversationMessages.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));

    const { response, timedOut, networkError } = await fetchWithTimeout(
      endpoint,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig: { temperature: 0.8, maxOutputTokens: 16192 },
        }),
      },
      signal,
    );

    if (timedOut) {
      return {
        response: null,
        providerError: `${providerName} timed out after ${timeoutSecs}s (status 504).`,
        providerStatus: 504,
      };
    }
    if (networkError || !response) {
      return {
        response: null,
        providerError: `${providerName} connection failed (status 502): ${networkError ?? "No response"}`,
        providerStatus: 502,
      };
    }

    if (!response.ok) {
      const errText = await response.text();
      return {
        response: null,
        providerError: `Gemini API returned status ${response.status}: ${errText.slice(0, 200)}`,
        providerStatus: response.status,
      };
    }
    return { response, providerError: null };
  }

  // ---- CLAUDE NATIVE API ----
  if (provider === "claude") {
    const endpoint = PROVIDER_ENDPOINTS["claude"];
    const { response, timedOut, networkError } = await fetchWithTimeout(
      endpoint,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          // Static system prefix wrapped as a cacheable block so Anthropic's
          // prompt cache discounts the entire frozen rule prefix every turn.
          system: [
            {
              type: "text",
              text: systemPrompt,
              cache_control: { type: "ephemeral" },
            },
          ],
          messages: conversationMessages,
          max_tokens: 16000,
          temperature: 0.8,
        }),
      },
      signal,
    );

    if (timedOut) {
      return {
        response: null,
        providerError: `${providerName} timed out after ${timeoutSecs}s (status 504).`,
        providerStatus: 504,
      };
    }
    if (networkError || !response) {
      return {
        response: null,
        providerError: `${providerName} connection failed (status 502): ${networkError ?? "No response"}`,
        providerStatus: 502,
      };
    }

    if (!response.ok) {
      const errText = await response.text();
      return {
        response: null,
        providerError: `Claude API returned status ${response.status}: ${errText.slice(0, 200)}`,
        providerStatus: response.status,
      };
    }
    return { response, providerError: null };
  }

  // ---- OPENAI COMPATIBLE (DeepSeek, OpenAI, Custom) ----
  let endpoint: string;
  if (provider === "custom" && baseUrl) {
    endpoint = baseUrl.endsWith("/chat/completions")
      ? baseUrl
      : `${baseUrl.replace(/\/$/, "")}/chat/completions`;
  } else {
    endpoint = PROVIDER_ENDPOINTS[provider] ?? PROVIDER_ENDPOINTS["openai"];
  }

  // 1. DeepSeek Language Lock
  let finalSystemPrompt = systemPrompt;
  if (provider === "deepseek") {
    finalSystemPrompt += `\n\n[CRITICAL DIRECTIVE FOR DEEPSEEK]: You MUST perform all internal reasoning, logic, and chain-of-thought strictly in English. You are FORBIDDEN from using Chinese characters in your thinking process or your final output.`;
  }

  // 2. Constructing the Envelope Sandwich
  // Copy the array (non-mutating) and pull the newest player input off the end
  const historyCopy = [...conversationMessages];
  const latestPlayerMessage = historyCopy.pop();

  const messages = [
    { role: "system", content: finalSystemPrompt }, // TOP: The God-Mode Rules
    ...historyCopy,                                 // MIDDLE: Day-Isolated Chat History
    { role: "system", content: ANTI_DRIFT_REMINDER }, // BOTTOM: The Anti-Drift Reminder
  ];

  // Add the newest player input back at the absolute end, right below the reminder
  if (latestPlayerMessage) {
    messages.push(latestPlayerMessage);
  }

  const payload: Record<string, unknown> = {
    model,
    messages,
    temperature: 0.8,
    frequency_penalty: 0.3, // <--- ASSASSINATES REPETITIVE CRUTCH PHRASES
    max_tokens: 16000,
  };

  // === [SEARCH: DEEPSEEK REASONING EFFORT] ===
  // Flash uses its explicit flashTuning effort; DeepSeek V4 Pro ALWAYS gets an
  // explicit effort (falling back to DEEPSEEK_PRO_DEFAULT_REASONING) because an
  // omitted reasoning_effort makes DeepSeek default to "high" (9K+ reasoning
  // token spikes). "medium" and null/undefined are normalized to "low":
  // DeepSeek silently upgrades "medium" to "high" server-side.
  const isProModel = model.toLowerCase().includes("pro");
  const requestedEffort = reasoningEffort === "medium" ? "low" : reasoningEffort;
  const effectiveReasoningEffort =
    provider === "deepseek"
      ? isProModel
        ? (requestedEffort ?? DEEPSEEK_PRO_DEFAULT_REASONING ?? "low")
        : requestedEffort
      : undefined;

  let sentThinking: { type: string } | undefined;
  let sentReasoningEffort: string | undefined;
  if (provider === "deepseek" && effectiveReasoningEffort) {
    if (effectiveReasoningEffort === "none") {
      payload.thinking = { type: "disabled" };
      sentThinking = { type: "disabled" };
      // reasoning_effort is intentionally omitted when thinking is disabled
    } else {
      payload.thinking = { type: "enabled" };
      payload.reasoning_effort = effectiveReasoningEffort;
      sentThinking = { type: "enabled" };
      sentReasoningEffort = effectiveReasoningEffort;
    }
  }

  const { response, timedOut, networkError } = await fetchWithTimeout(
    endpoint,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`,
      },
      body: JSON.stringify(payload),
    },
    signal,
  );

  if (timedOut) {
    return {
      response: null,
      providerError: `${providerName} timed out after ${timeoutSecs}s (status 504).`,
      providerStatus: 504,
    };
  }
  if (networkError || !response) {
    return {
      response: null,
      providerError: `${providerName} connection failed (status 502): ${networkError ?? "No response"}`,
      providerStatus: 502,
    };
  }

  if (!response.ok) {
    const errText = await response.text();
    return {
      response: null,
      providerError: `${providerName} API returned status ${response.status}: ${errText.slice(0, 200)}`,
      providerStatus: response.status,
    };
  }

  return { response, providerError: null, sentThinking, sentReasoningEffort };
}

/**
 * Extracts the narration text from the AI provider's response.
 * OpenAI-compatible responses use choices[0].message.content.
 * Gemini responses use candidates[0].content.parts[0].text.
 */
export function extractNarration(provider: string, data: Record<string, unknown>): string {
  if (provider === "gemini") {
    const candidates = data.candidates as Array<{
      content: { parts: Array<{ text: string }> };
    }> | undefined;
    return candidates?.[0]?.content?.parts?.[0]?.text ?? "";
  }

  if (provider === "claude") {
    const content = data.content as Array<{ text: string }> | undefined;
    return content?.[0]?.text ?? "";
  }

  // Fallback for OpenAI / DeepSeek
  const choices = data.choices as Array<{
    message: { content: string };
  }> | undefined;
  return choices?.[0]?.message?.content ?? "";
}