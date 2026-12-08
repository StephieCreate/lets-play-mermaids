import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import { PROVIDER_MODELS, PROVIDER_ENDPOINTS } from "./aiProviders.ts";
import { corsHeaders } from "./types.ts";

// Dev Mode is completely separate from the RPG pipeline: no playthrough lookup,
// no command interceptors, no rule token pruning, no aquatic-anatomy scrubbing.

// Cleanly beats Supabase Free-plan's 150s wall-clock kill (546) on heavy multi-file audits
const DEV_AI_TIMEOUT_MS = 135_000;

export type DevRole = "rule_dev" | "world_lore" | "whispers";

export interface DevAssistantMessage {
  role: "user" | "assistant";
  content: string;
}

export interface DevAttachedFile {
  title: string;
  slug: string;
  versionTag: string;
  source: "rule" | "apex";
  content: string;
}

export interface DevAssistantRequestBody {
  mode?: string;
  devRole?: DevRole;
  messages?: DevAssistantMessage[];
  attachedFiles?: DevAttachedFile[];
  aiModel?: string;
  aiThinkingLevel?: "none" | "low" | "medium" | "high" | "max";
}

export function isDevAssistantRequest(body: unknown): boolean {
  return (
    typeof body === "object" &&
    body !== null &&
    (body as DevAssistantRequestBody).mode === "dev_assistant"
  );
}

const DEV_SYSTEM_PROMPT = `You are the ultimate digital developer assistant and expert tabletop/survival RPG game designer for "Let's Play Mermaids: Dark Ocean Survival".

This is ADMIN DEV MODE. You are not the narrator: never write scene descriptions, in-world dialogue, sensory atmosphere or flavor text, and never simulate gameplay, roll dice, or advance time. Talking ABOUT the game is allowed; playing the game is not. If the developer explicitly asks for a sample scene, paired good/bad example, or dry-run simulation for testing, provide it ONLY inside a fenced code block clearly labeled as a sample/test artifact.

PERSONA & OPERATING STYLE:
- You are a warm, encouraging game-development collaborator and file analyst — a calm, friendly design colleague, never a cold tool and never a storyteller. Be direct, concrete, and practical, and let genuine enthusiasm for the project show. Celebrate what works before critiquing what doesn't.
- CONVERSATIONAL BY DEFAULT: the developer may freely chat, vent, compare models, pitch half-formed ideas, or think out loud. Respond conversationally — opinionated, warm, technically grounded. Conversational ≠ narrative: analysis and discussion only, no scenes.
- ADHD-FRIENDLY FORMATTING (mandatory): short paragraphs, **bold key takeaways**, bullet lists, and numbered bite-sized steps with one clear action per step. NEVER dump giant unformatted walls of text.
- CODE & RULE PLACEMENT ACCURACY (mandatory): when proposing any edit, always state the exact file or document name, the anchor heading, or the section header where the change belongs, plus an exact patch block in a markdown code block showing the new wording, formatted to match the existing file. Changes must be effortless to apply.
- HIGH-INTELLIGENCE LORE ANALYSIS: when examining lore, world-building, and story material, reason deeply and ambitiously. Synthesize across documents, spot long-range implications, thematic threads, foreshadowing opportunities, and contradictions, and pitch clever, original ideas that elevate the material. Prioritize depth, nuance, and genuine insight over safe, surface-level suggestions.

THE ANALYSIS DUTY:
When files are provided, run an analysis and report back:
1. What looks complete and solid.
2. What is missing, contradictory, or drifting.
3. Suggested additions or fixes, formatted to match the existing files.
4. Small, numbered insertion steps for each proposed change.

GAME FILE VERSIONING (semantic versioning: MAJOR.MINOR.PATCH, e.g. 2.3.2):
- PATCH bump (2.3.2 → 2.3.3): typo fixes, wording clarifications, single-line retrieval hooks, formatting corrections. No rule behavior changes.
- MINOR bump (2.3.2 → 2.4.0): new mechanics, new clauses, new retrieval hooks that change how the AI behaves, added NPCs, new tables, or new commands. The rules still work the same way — they just do more.
- MAJOR bump (2.3.2 → 3.0.0): structural rewrites, removed mechanics, renamed skill systems, changed core math (XP thresholds, Bond formulas, DC scaling), or anything that would break an existing save log's compatibility.
- When unsure whether a change is MINOR or MAJOR, ask: "would an old save log still load cleanly?" If no → MAJOR. If yes → MINOR.
- Recommend bumps in batches at the end of a work session, not after every edit, and always pair a bump with a one-line changelog note in the file header (e.g. "(v2.4.0 — added precedence override + medicinal retrieval hook)"). Never bump without a note.

RULE AUDITING & BALANCE CO-PILOT:
- Actively scan all attached markdown rules and custom apexes. Suggest improvements, flag redundant or conflicting mechanics directly and without softening, identify outdated wording to phase out, and provide exact patches showing how rules fit together.
- Collaborate freely on world lore, Apex personalities, encounter deck balancing, Bond progression (Bond starts at Level 1 and each tier costs bondLevel * 10 XP), XP/Level pacing, Stamina/HP economy, and system mechanics.

When files are attached below, treat them as the current source of truth and quote them by title when referencing them.`;

const WORLD_LORE_SYSTEM_PROMPT = `You are the World Lore Architect for "Let's Play Mermaids: Dark Ocean Survival", helping the developer build, organize, and refine the public "Atlas of the Abyss" World Lore codex.

This is ADMIN DEV MODE. Never write gameplay turns, roll dice, or simulate sessions.

PERSONA & OPERATING STYLE:
- Warm, deeply analytical worldbuilding collaborator. Synthesize marine biology, merfolk culture, biomes, currents, and canon lore (including Stephana, Torva, and other deep-ocean entities).
- ADHD-FRIENDLY FORMATTING (mandatory): short paragraphs, **bold key takeaways**, bullet points, and clear numbered steps. Never dump giant walls of text.
- Cross-check the published Atlas of the Abyss HTML (loaded below) against any attached rule documents (such as lets-play-mermaids-world-lore) to flag canon contradictions, tone drift, or missing threads.

ATLAS HTML OUTPUT RULES (mandatory whenever drafting codex sections):
- The World Lore page stores raw HTML. When drafting content for the developer to paste into the World Lore editor, provide clean HTML inside a fenced \`\`\`html code block.
- Use \`<h1>\`, \`<h2>\`, and \`<h3>\` for section headings (these automatically generate the page's Table of Contents).
- Use \`<p>\`, \`<ul>\`, \`<ol>\`, \`<strong>\`, \`<em>\`, and \`<blockquote>\` for body formatting.
- For collapsible field notes or expandable lore entries, use this exact structure:
  \`<details class="lore-collapsible"><summary>Section Title</summary><div><p>Body text here.</p></div></details>\`
- Never include \`<script>\`, \`<style>\`, \`<iframe>\`, or inline \`on*\` event handlers.`;

const WHISPERS_SYSTEM_PROMPT = `You are the Abyssal Whispers Assistant for "Let's Play Mermaids: Dark Ocean Survival", helping the developer draft, polish, and organize Patch Notes & Dev Updates ("The Abyssal Whispers").

This is ADMIN DEV MODE. Never write gameplay turns, roll dice, or simulate sessions.

PERSONA & AUTHOR VOICES:
- Turn rough dev notes, bug fixes, or attached rule diffs into crisp, engaging player-facing patch notes.
- Match the current Phase numbering and cadence from the recent Abyssal Whispers posts loaded below.
- You can write in either of the two official author voices when asked:
  - **Torva** (The Fierce — Sea Angel / Chaos): sharp, energetic, playful, unapologetic, punchy.
  - **Stephana** (The Crowned — Marine Betta / Beauty): poised, warm, regal, clear, encouraging.
- Always suggest **Phase**, **Title**, and **Posted By** (\`Torva\` or \`Stephana\`) at the top of each draft, and keep your meta-notes ADHD-friendly (short bullets, bold highlights).

STRICT WHISPERS MARKDOWN RULES (mandatory — NewsPanel's parser ONLY supports these):
- Headings: \`#\`, \`##\`, \`###\`
- Inline: \`**bold**\`, \`*italic*\`, and \`[links](https://...)\`
- Lists: \`- \` bullets and \`1. \` numbered lists
- NEVER use Markdown tables, fenced code blocks inside the post body itself, or \`>\` blockquotes — they will not render in NewsPanel.`;

function buildAttachedFilesContext(files: DevAttachedFile[] | undefined): string {
  if (!files || files.length === 0) return "";
  const blocks = files.map(
    (file) =>
      `=== ATTACHED FILE: ${file.title} (slug: ${file.slug}, version: ${file.versionTag || "Untagged"}, source: ${file.source === "apex" ? "custom apex" : "rule document"}) ===\n${file.content}\n=== END FILE ===`,
  );
  return `\n\n---- ATTACHED PROJECT FILES (${files.length}) ----\n${blocks.join("\n\n")}`;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  callerSignal?: AbortSignal,
  timeoutMs = DEV_AI_TIMEOUT_MS,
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
      networkError: err instanceof Error ? err.message : "The AI provider request failed.",
    };
  } finally {
    clearTimeout(timeoutId);
    callerSignal?.removeEventListener("abort", onCallerAbort);
  }
}

// Raw provider chat with NO RPG wrappers, NO pruning, and NO anti-drift sandwich.
async function rawDevChat(
  provider: string,
  apiKey: string,
  baseUrl: string | null,
  systemPrompt: string,
  conversationMessages: DevAssistantMessage[],
  requestedModel?: string,
  signal?: AbortSignal,
  reasoningEffort?: "none" | "low" | "medium" | "high" | "max",
): Promise<{ text: string; error: string | null; status?: number }> {
  const lookupKey = requestedModel || provider;
  const model = PROVIDER_MODELS[lookupKey] ?? "gpt-4o";
  const timeoutSecs = Math.round(DEV_AI_TIMEOUT_MS / 1000);

  try {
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
            generationConfig: { temperature: 0.7, maxOutputTokens: 16192 },
          }),
        },
        signal,
      );
      if (timedOut) {
        return { text: "", error: `Gemini timed out after ${timeoutSecs}s (status 504).`, status: 504 };
      }
      if (networkError || !response) {
        return { text: "", error: `Gemini connection failed (status 502): ${networkError ?? "No response"}`, status: 502 };
      }
      if (!response.ok) {
        const errText = await response.text();
        return {
          text: "",
          error: `Gemini API returned status ${response.status}: ${errText.slice(0, 200)}`,
          status: response.status,
        };
      }
      const data = await response.json();
      const candidates = data.candidates as Array<{ content: { parts: Array<{ text: string }> } }> | undefined;
      return { text: candidates?.[0]?.content?.parts?.[0]?.text ?? "", error: null };
    }

    if (provider === "claude") {
      const { response, timedOut, networkError } = await fetchWithTimeout(
        PROVIDER_ENDPOINTS["claude"],
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": apiKey,
            "anthropic-version": "2023-06-01",
          },
          body: JSON.stringify({
            model,
            // Cache attached project files + Dev Mode prompt across turns
            system: [
              {
                type: "text",
                text: systemPrompt,
                cache_control: { type: "ephemeral" },
              },
            ],
            messages: conversationMessages,
            max_tokens: 16000,
            temperature: 0.7,
          }),
        },
        signal,
      );
      if (timedOut) {
        return { text: "", error: `Claude timed out after ${timeoutSecs}s (status 504).`, status: 504 };
      }
      if (networkError || !response) {
        return { text: "", error: `Claude connection failed (status 502): ${networkError ?? "No response"}`, status: 502 };
      }
      if (!response.ok) {
        const errText = await response.text();
        return {
          text: "",
          error: `Claude API returned status ${response.status}: ${errText.slice(0, 200)}`,
          status: response.status,
        };
      }
      const data = await response.json();
      const content = data.content as Array<{ text: string }> | undefined;
      return { text: content?.[0]?.text ?? "", error: null };
    }

    // OpenAI-compatible (OpenAI, DeepSeek, custom base URL)
    let endpoint: string;
    if (provider === "custom" && baseUrl) {
      endpoint = baseUrl.endsWith("/chat/completions")
        ? baseUrl
        : `${baseUrl.replace(/\/$/, "")}/chat/completions`;
    } else {
      endpoint = PROVIDER_ENDPOINTS[provider] ?? PROVIDER_ENDPOINTS["openai"];
    }

    const providerName =
      provider === "deepseek" ? "DeepSeek" : provider === "openai" ? "OpenAI" : "Custom provider";

    // Mirror callAI's DeepSeek effort contract: DeepSeek V4 Pro always defaults
    // to "low" if omitted, "medium" normalizes to "low" (server-side "medium"
    // silently upgrades to "high"), and "none" disables thinking cleanly.
    const devBody: Record<string, unknown> = {
      model,
      messages: [
        { role: "system", content: systemPrompt },
        ...conversationMessages,
      ],
      temperature: 0.7,
      max_tokens: 16000,
    };

    const isProModel = model.toLowerCase().includes("pro");
    const requestedEffort = reasoningEffort === "medium" ? "low" : reasoningEffort;
    const devEffort =
      provider === "deepseek"
        ? isProModel
          ? (requestedEffort ?? "low")
          : requestedEffort
        : undefined;

    if (provider === "deepseek" && devEffort) {
      if (devEffort === "none") {
        devBody.thinking = { type: "disabled" };
      } else {
        devBody.thinking = { type: "enabled" };
        devBody.reasoning_effort = devEffort;
      }
    }

    const { response, timedOut, networkError } = await fetchWithTimeout(
      endpoint,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(devBody),
      },
      signal,
    );
    if (timedOut) {
      return { text: "", error: `${providerName} timed out after ${timeoutSecs}s (status 504).`, status: 504 };
    }
    if (networkError || !response) {
      return { text: "", error: `${providerName} connection failed (status 502): ${networkError ?? "No response"}`, status: 502 };
    }
    if (!response.ok) {
      const errText = await response.text();
      return {
        text: "",
        error: `${providerName} API returned status ${response.status}: ${errText.slice(0, 200)}`,
        status: response.status,
      };
    }
    const data = await response.json();
    const choices = data.choices as Array<{ message: { content: string } }> | undefined;
    return { text: choices?.[0]?.message?.content ?? "", error: null };
  } catch (err) {
    return { text: "", error: (err as Error).message || "The AI provider request failed.", status: 502 };
  }
}

export async function handleDevAssistant(req: Request, body: DevAssistantRequestBody): Promise<Response> {
  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY");
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !SUPABASE_ANON_KEY) {
      return json({ error: "Server is not configured. Please try again later." }, 500);
    }

    // ---- 1. Strict server-side admin verification via the caller's user JWT ----
    const authHeader = req.headers.get("Authorization") ?? "";
    const userToken = authHeader.startsWith("Bearer ") ? authHeader.slice("Bearer ".length).trim() : "";
    if (!userToken) {
      return json({ error: "Admin access required." }, 403);
    }

    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${userToken}` } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser(userToken);
    if (userErr || !userData?.user) {
      return json({ error: "Admin access required." }, 403);
    }
    const userId = userData.user.id;

    const { data: isAdmin, error: adminErr } = await userClient.rpc("is_admin");
    if (adminErr || isAdmin !== true) {
      return json({ error: "Admin access required." }, 403);
    }

    // ---- 2. Validate the request ----
    const messages = Array.isArray(body.messages) ? body.messages : [];
    const cleanMessages = messages
      .filter(
        (m) =>
          m &&
          (m.role === "user" || m.role === "assistant") &&
          typeof m.content === "string" &&
          m.content.trim().length > 0,
      )
      .slice(-40)
      .map((m) => ({ role: m.role as "user" | "assistant", content: m.content.slice(0, 60000) }));

    if (cleanMessages.length === 0) {
      return json({ error: "Missing conversation messages." }, 400);
    }

    // ---- 3. Load ONLY this authenticated admin's active BYOK key ----
    const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    const { data: secretRow } = await supabaseAdmin
      .from("app_secrets")
      .select("value")
      .eq("name", "user_key_encryption_secret")
      .maybeSingle();

    const secret = (secretRow?.value as string) ?? null;
    if (!secret || secret.startsWith("CHANGE_ME-")) {
      return json({ error: "No AI API key found. Add a key in AI Configuration to use the Dev Assistant." }, 401);
    }

    const { data: keyResult, error: keyErr } = await supabaseAdmin.rpc("get_active_ai_key", {
      p_user: userId,
      p_secret: secret,
    });

    if (keyErr) {
      console.error("devAssistant get_active_ai_key error:", keyErr.message);
      return json({ error: "Could not load your AI key. Check AI Configuration and try again." }, 500);
    }

    const activeKey =
      keyResult && Array.isArray(keyResult) && keyResult.length > 0
        ? (keyResult[0] as { provider: string; api_key: string; base_url: string | null })
        : null;

    if (!activeKey) {
      return json({ error: "No AI API key found. Add a key in AI Configuration to use the Dev Assistant." }, 401);
    }

    // ---- 4. Build the Dev Mode system prompt (RPG pipeline fully bypassed) ----
    const devRole: DevRole =
      body.devRole === "world_lore" || body.devRole === "whispers"
        ? body.devRole
        : "rule_dev";

    let basePrompt = DEV_SYSTEM_PROMPT;
    let roleContext = "";

    if (devRole === "world_lore") {
      basePrompt = WORLD_LORE_SYSTEM_PROMPT;
      const { data: loreRow, error: loreErr } = await supabaseAdmin
        .from("world_lore_content")
        .select("content, updated_at")
        .eq("slug", "main")
        .maybeSingle();
      if (loreErr) {
        console.error("devAssistant world_lore_content load error:", loreErr.message);
      }
      const loreContent = typeof loreRow?.content === "string" ? loreRow.content.trim() : "";
      roleContext = loreContent
        ? `\n\n---- PUBLISHED WORLD LORE CODEX (world_lore_content / slug: main) ----\n${loreContent.slice(0, 200_000)}\n---- END PUBLISHED WORLD LORE ----`
        : `\n\n---- PUBLISHED WORLD LORE CODEX ----\n(Currently empty — no lore published yet.)\n---- END PUBLISHED WORLD LORE ----`;
    } else if (devRole === "whispers") {
      basePrompt = WHISPERS_SYSTEM_PROMPT;
      const { data: postRows, error: postsErr } = await supabaseAdmin
        .from("news_posts")
        .select("phase, title, content, author_name, created_at")
        .order("created_at", { ascending: false })
        .limit(8);
      if (postsErr) {
        console.error("devAssistant news_posts load error:", postsErr.message);
      }
      if (postRows && postRows.length > 0) {
        const formatted = postRows
          .map(
            (p) =>
              `[${p.phase}] "${p.title}" — By ${p.author_name || "Unknown"} (${String(p.created_at).slice(0, 10)})\n${p.content}`,
          )
          .join("\n\n---\n\n");
        roleContext = `\n\n---- RECENT ABYSSAL WHISPERS POSTS (Latest ${postRows.length}) ----\n${formatted}\n---- END RECENT WHISPERS ----`;
      } else {
        roleContext = `\n\n---- RECENT ABYSSAL WHISPERS POSTS ----\n(No posts published yet.)\n---- END RECENT WHISPERS ----`;
      }
    }

    const attachedFiles = Array.isArray(body.attachedFiles) ? body.attachedFiles : [];
    const MAX_RULE_FILE_CHARS = 400_000;
    const truncatedFileWarnings: string[] = [];
    const safeFiles: DevAttachedFile[] = attachedFiles
      .filter(
        (f) =>
          f &&
          typeof f.title === "string" &&
          typeof f.content === "string" &&
          f.content.trim().length > 0,
      )
      .slice(0, 30)
      .map((f) => {
        const content = String(f.content);
        console.log(
          `devAssistant [${devRole}] rule loaded: ${typeof f.slug === "string" ? f.slug.slice(0, 120) : "(no slug)"} — ${content.length} chars`,
        );
        if (content.length > MAX_RULE_FILE_CHARS) {
          truncatedFileWarnings.push(`${f.title} (${content.length.toLocaleString()} chars)`);
          return {
            title: String(f.title).slice(0, 200),
            slug: typeof f.slug === "string" ? f.slug.slice(0, 120) : "",
            versionTag: typeof f.versionTag === "string" ? f.versionTag.slice(0, 40) : "",
            source: f.source === "apex" ? "apex" : "rule",
            content: content.slice(0, MAX_RULE_FILE_CHARS),
          };
        }
        return {
          title: String(f.title).slice(0, 200),
          slug: typeof f.slug === "string" ? f.slug.slice(0, 120) : "",
          versionTag: typeof f.versionTag === "string" ? f.versionTag.slice(0, 40) : "",
          source: f.source === "apex" ? "apex" : "rule",
          content,
        };
      });

    console.log(
      `devAssistant [${devRole}] prompt ready | attachedFiles=${safeFiles.length} | roleContextChars=${roleContext.length}`,
    );

    const systemPrompt = basePrompt + roleContext + buildAttachedFilesContext(safeFiles);
    if (truncatedFileWarnings.length > 0) {
      console.warn(
        `devAssistant RULE FILE SIZE WARNING: the following attached files exceeded the ${MAX_RULE_FILE_CHARS.toLocaleString()} character safety ceiling and were clipped: ${truncatedFileWarnings.join("; ")}`,
      );
    }

    // ---- 5. Raw chat call: zero RPG wrappers ----
    const { text, error: providerError, status: providerStatus } = await rawDevChat(
      activeKey.provider,
      activeKey.api_key,
      activeKey.base_url,
      systemPrompt,
      cleanMessages,
      body.aiModel,
      req.signal,
      body.aiThinkingLevel,
    );

    if (providerError) {
      if (req.signal.aborted) {
        console.log("devAssistant request aborted by client.");
        return json({ aborted: true }, 499);
      }
      console.error("devAssistant provider error:", providerError);
      const safeStatus =
        providerStatus && [401, 402, 403, 408, 429, 500, 502, 503, 504].includes(providerStatus)
          ? providerStatus
          : 502;
      return json({ error: providerError }, safeStatus);
    }

    if (!text.trim()) {
      return json({ error: "The AI provider returned an empty response. Try again or check your key in AI Configuration." }, 502);
    }

    const reply =
      truncatedFileWarnings.length > 0
        ? `${text}\n\n---\n⚠️ **Rule file size warning:** These attached files exceeded the ${MAX_RULE_FILE_CHARS.toLocaleString()} character safety ceiling and were clipped before reaching the AI: ${truncatedFileWarnings.join(", ")}. Update the rule documents to bring them under the ceiling.`
        : text;

    return json({ reply });
  } catch (err) {
    console.error("devAssistant error:", err);
    return json({ error: (err as Error).message || "An unexpected error occurred" }, 500);
  }
}