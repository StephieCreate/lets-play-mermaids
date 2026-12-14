import { createClient } from "npm:@supabase/supabase-js@2.57.4";
import {
  pruneRulesByPlayerState,
  getDynamicTurnRules,
  resolvePruningMode,
} from "./ruleTokenPruning.ts";
import {
  corsHeaders,
  CORE_RULE_SLUGS,
  SEASON_KEYWORDS,
  apexRuleSlug,
  triadSurrogateSlug,
} from "./types.ts";
import type { NarrateRequest, NarrativeSummaryRow } from "./types.ts";
import {
  applyCommandInterceptors,
  buildDialogueIsolationDirective,
  buildLoreVaultGateDirective,
  buildMechanicsAuditSheet,
  buildTimePassageDirective,
  enforceNameLockOnNarration,
  isNightlyHalt,
  isSaveRequest,
  isSummaryRequest,
  parseRegistryLocks,
} from "./gameMechanics.ts";
import {
  isDeepSeekFlash,
  getDeepSeekFlashTuning,
} from "./deepseekFlash.ts";
import {
  buildConversationMessages,
  buildDynamicUserTail,
  buildSystemPrompt,
  buildUserPrompt,
  extractQueuedSection,
} from "./promptBuilder.ts";
import { callAI, extractNarration } from "./aiProviders.ts";
import { handleDevAssistant, isDevAssistantRequest } from "./devAssistant.ts";
import {
  SCENE_ANALYSIS_PATTERN,
  applyStatUpdatesFromNarration,
  enforceAquaticAnatomy,
  sanitizeMarkdownLayout,
} from "./postProcessing.ts";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      return new Response(
        JSON.stringify({ error: "Server is not configured. Please try again later." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const body: NarrateRequest = await req.json();

    // ---- DEV MODE SHORT-CIRCUIT ----
    // Admin-only AI Dev Assistant. Runs BEFORE any playthrough lookup, RPG
    // system prompt, command interceptors, rule token pruning, or
    // enforceAquaticAnatomy post-processing, so gameplay is untouched and no
    // RPG guardrails ever apply to Dev Mode.
    if (isDevAssistantRequest(body)) {
      return await handleDevAssistant(req, body);
    }

    if (!body.playthroughId || !body.characterName || !body.playerInput) {
      return new Response(
        JSON.stringify({ error: "Missing required fields: playthroughId, characterName, playerInput" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!body.storyState || typeof body.storyState !== "object") {
      body.storyState = {};
    }

    // ---- 2. Resolve the user's active AI key (BYOK, any provider) ----
    // The playthrough has an owner; we fetch their active encrypted key,
    // decrypt it via the SECURITY DEFINER function, and use it for this call.
    const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    let activeKey: { provider: string; api_key: string; base_url: string | null; label: string } | null = null;

    // Read the master encryption secret from app_secrets (service role only).
    const { data: secretRow } = await supabaseAdmin
      .from("app_secrets")
      .select("value")
      .eq("name", "user_key_encryption_secret")
      .maybeSingle();

    const secret = (secretRow?.value as string) ?? null;

    if (secret && !secret.startsWith("CHANGE_ME-")) {
      // Look up the playthrough owner.
      const { data: ptOwner } = await supabaseAdmin
        .from("playthroughs")
        .select("user_id")
        .eq("id", body.playthroughId)
        .maybeSingle();

      if (ptOwner?.user_id) {
        const { data: keyResult, error: keyErr } = await supabaseAdmin.rpc(
          "get_active_ai_key",
          { p_user: ptOwner.user_id, p_secret: secret },
        );

        if (keyErr) {
          console.error("get_active_ai_key error:", keyErr.message);
        } else if (keyResult && Array.isArray(keyResult) && keyResult.length > 0) {
          activeKey = keyResult[0] as { provider: string; api_key: string; base_url: string | null; label: string };
        }
      }
    }

    if (!activeKey) {
      return new Response(
        JSON.stringify({ error: "No AI API key found. Add a key in AI Configuration to start playing." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ---- 3. Fetch dynamic context from Supabase ----
    const ruleContents: Record<string, string> = {};
    let dailySaveLog = "";
    let configApexTarget = body.apexTarget;
    let kipActive = false;
    let triadActive = false;
    let triadTarget = "";
    let narrativeSummaries: NarrativeSummaryRow[] = [];
    let narrativeSummaryRules = "";
    let grottoRegistry = "";
    let grottoMap = "";
    let hardModeActive = false;
    let plotWishlist = "";
    let activeExtras: { title: string; content: string; category: string }[] = [];
    const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    // Gather all rule-document slugs we need for this turn.
    const slugs = new Set<string>(CORE_RULE_SLUGS);

    // Fetch the playthrough to get the authoritative config.
    const { data: ptRow } = await supabase
      .from("playthroughs")
      .select("apex_target, story_state, user_id")
      .eq("id", body.playthroughId)
      .maybeSingle();

    if (ptRow) {
      const ptState = (ptRow.story_state ?? {}) as Record<string, unknown>;
      configApexTarget = (ptRow.apex_target as string) ?? body.apexTarget;
      kipActive = Boolean(ptState.kip_active);
      triadActive = Boolean(ptState.triad_active);
      triadTarget = typeof ptState.triad_target === "string" ? ptState.triad_target : "";

      // Hydrate server-owned mode/calendar/weather from DB so stale frontend storyState
      // never drops WAITING COMMAND or the rolled-over date between Sleep and Save Progress.
      const serverOwnedKeys = [
        "game_mode",
        "current_season",
        "current_day",
        "current_year",
        "weather_roll",
        "weather_condition",
        "weather_effect",
        "last_weather",
        "weather_streak",
        "next_pressure_count",
        "offspring_sacrifice_pending",
        "encounter_bag",
      ];
      for (const key of serverOwnedKeys) {
        if (ptState[key] !== undefined && body.storyState[key] === undefined) {
          body.storyState[key] = ptState[key];
        }
      }
      if (ptState["game_mode"] === "WAITING COMMAND") {
        body.storyState["game_mode"] = "WAITING COMMAND";
        for (const key of [
          "current_season",
          "current_day",
          "current_year",
          "weather_roll",
          "weather_condition",
          "weather_effect",
          "next_pressure_count",
          "offspring_sacrifice_pending",
        ]) {
          if (ptState[key] !== undefined) body.storyState[key] = ptState[key];
        }
      }

      if (configApexTarget) slugs.add(apexRuleSlug(configApexTarget));
      if (triadActive && triadTarget) {
        slugs.add("triad-core");
        slugs.add(triadSurrogateSlug(triadTarget));
      }
      if (kipActive) {
        slugs.add("npc-kip-translator");
      }
    }

    // Fetch rule documents (scoped to the playthrough owner; service role bypasses RLS,
    // so without this filter rows from OTHER accounts with the same slug clobber this one!)
    let ruleRowsQuery = supabase
      .from("rule_documents")
      .select("slug, content")
      .in("slug", Array.from(slugs));
    if (ptRow?.user_id) {
      ruleRowsQuery = ruleRowsQuery.eq("user_id", ptRow.user_id as string);
    }
    const { data: ruleRows } = await ruleRowsQuery;

    if (ruleRows) {
      for (const row of ruleRows) {
        ruleContents[row.slug as string] = (row.content as string) ?? "";
      }
    }

    if (configApexTarget?.startsWith("custom:") && ptRow?.user_id) {
      const { data: customRow } = await supabase
        .from("user_custom_apexes")
        .select("content")
        .eq("id", configApexTarget.slice("custom:".length))
        .eq("user_id", ptRow.user_id as string)
        .maybeSingle();
      if (customRow) {
        ruleContents[apexRuleSlug(configApexTarget)] = (customRow.content as string) ?? "";
      }
    }

    // Fetch the daily save log, grotto registry, map, and plot wishlist notes.
    const { data: noteRows } = await supabase
      .from("playthrough_notes")
      .select("tab, content")
      .eq("playthrough_id", body.playthroughId)
      .in("tab", ["daily-save-log", "grotto-registry", "the-map", "plot-wishlist", "narrative-summaries-rules", "hard-mode-consent"]);

    if (noteRows) {
      for (const row of noteRows) {
        const content = (row.content as string) ?? "";
        if (row.tab === "daily-save-log") dailySaveLog = content;
        else if (row.tab === "grotto-registry") grottoRegistry = content;
        else if (row.tab === "the-map") grottoMap = content; // Reads your existing frontend tab
        else if (row.tab === "plot-wishlist") plotWishlist = content;
        else if (row.tab === "narrative-summaries-rules") narrativeSummaryRules = content;
        else if (row.tab === "hard-mode-consent") hardModeActive = content === "active";
      }
    }

    // Check raw player intent BEFORE interceptors append directives
    // (prevents "[DAILY SAVE LOG]" inside Proceed's stamina guard from tripping isSaveRequest)
    const rawPlayerInput = body.playerInput;
    const isNightlyHaltTurn = isNightlyHalt(rawPlayerInput);
    const isSaveTurn = isSaveRequest(rawPlayerInput);
    const isSummaryTurn = isSummaryRequest(rawPlayerInput);
    const isRegisterUpdateTurn =
      /\b(?:update|create|generate|make)\b[^\n]{0,25}\b(?:grotto\s+)?regist(?:er|ry)\b/i.test(
        rawPlayerInput,
      );

    // ---- COMMAND INTERCEPTORS & STATE MACHINE ----
    // Runs after dailySaveLog & grottoRegistry load so Proceed/Sleep can read Pressure & Offspring Quotas.
    const currentGameState = applyCommandInterceptors(body, dailySaveLog, grottoRegistry);
    body.storyState["game_mode"] = currentGameState;

    const isProceedTurn =
      body.playerInput.includes("The player has typed Proceed") && !isNightlyHaltTurn && !isSaveTurn;

    const saveLogWeatherMatch = dailySaveLog.match(/Ocean Condition:\s*([^\n|*]+)/i);
    const lockedSaveLogWeather =
      saveLogWeatherMatch && !/pending|none|tbd/i.test(saveLogWeatherMatch[1])
        ? saveLogWeatherMatch[1].trim()
        : null;

    // 2. Check if the Save Log explicitly noted that the -2 morning stamina cost is still pending
    const staminaPendingInSaveLog = /pending at Proceed/i.test(dailySaveLog);

    if (lockedSaveLogWeather && isProceedTurn) {
      body.playerInput += `\n\n[WEATHER LOCK — ENFORCE SAVE LOG]: Today's Ocean Condition is already locked in the [DAILY SAVE LOG] as: "${lockedSaveLogWeather}". You are STRICTLY FORBIDDEN from rolling or substituting a different weather condition (such as Plankton Bloom). Use "${lockedSaveLogWeather}" and its exact modifiers in your OOC block and narrative.`;
    }

    if (staminaPendingInSaveLog && body.playerInput.includes("The player has typed Proceed")) {
      body.playerInput += `\n\n[STAMINA PENDING — ENFORCE SAVE LOG]: The [DAILY SAVE LOG] notes the -2 Morning Wake-Up stamina cost is still "pending at Proceed". Deduct the -2 morning cost exactly once this turn per the [STAMINA GUARD] and do not deduct it again.`;
    }

    // Dialogue Isolation Gate: computed from RAW player input so appended backend tags never interfere.
    const dialogueGate =
      currentGameState === "ACTIVE" &&
      !body.playerInput.includes("[MANDATORY SYSTEM DIRECTIVE")
        ? buildDialogueIsolationDirective(rawPlayerInput)
        : "";

    // 3. Inject Time Clock Telemetry ONLY during active gameplay turns
    // (Completely skips Maintenance Window / WAITING COMMAND, Sleep, Save, Summary, and Proceed)
    if (
      currentGameState === "ACTIVE" &&
      !body.playerInput.includes("[MANDATORY SYSTEM DIRECTIVE")
    ) {
      const timePacing = buildTimePassageDirective(
        body.conversationHistory ?? [],
        dailySaveLog,
        rawPlayerInput,
      );
      body.playerInput += `\n\n${timePacing.directive}`;
    }

    // Fetch all narrative summaries for this playthrough.
    const { data: summaryRows } = await supabase
      .from("narrative_summaries")
      .select("id, season, year, content")
      .eq("playthrough_id", body.playthroughId)
      .order("year", { ascending: false })
      .order("season", { ascending: false });

    if (summaryRows) {
      narrativeSummaries = summaryRows as NarrativeSummaryRow[];
    }

    // Fetch active extras (only is_active = true entries are included in the prompt).
    const { data: extraRows } = await supabase
      .from("extra_contents")
      .select("title, content, category")
      .eq("playthrough_id", body.playthroughId)
      .eq("is_active", true)
      .order("created_at", { ascending: false });

    if (extraRows) {
      activeExtras = extraRows as { title: string; content: string; category: string }[];
    }

    // ---- 5. Determine which summaries to include in the prompt ----
    // The current season is always included. Older seasons are included only
    // when the player's raw input or current scene references that specific season/year.
    const currentSeason = (body.storyState["current_season"] as string) ?? null;
    const currentYear = (body.storyState["current_year"] as number) ?? null;

    const referenceText = `${rawPlayerInput} ${body.currentScene ?? ""}`.toLowerCase();

    const summariesToInclude: NarrativeSummaryRow[] = [];
    const referencedSummaries: NarrativeSummaryRow[] = [];

    for (const s of narrativeSummaries) {
      const isCurrent =
        currentSeason && currentYear
          ? s.season === currentSeason && s.year === currentYear
          : false;

      if (isCurrent) {
        summariesToInclude.push(s);
        continue;
      }

      // 1. Explicit mention check (Season + Year)
      const seasonWords = SEASON_KEYWORDS[s.season] ?? [s.season];
      const yearStr = String(s.year);
      const yearPattern = `year ${s.year}`;
      const mentionsSeason = seasonWords.some((w) => referenceText.includes(w));
      const mentionsYear = referenceText.includes(yearPattern) || referenceText.includes(yearStr);

      // 2. Thematic / Entity Context Check (Smart Search)
      const summaryContentLower = s.content.toLowerCase();

      const significantWords = referenceText
        .split(/\W+/)
        .filter((word) => word.length > 4);

      const matchingKeywordsCount = significantWords.filter((word) => summaryContentLower.includes(word)).length;

      if ((mentionsSeason && mentionsYear) || matchingKeywordsCount >= 3) {
        referencedSummaries.push(s);
      }
    }

    // Current season first, then referenced older seasons (most recent first).
    referencedSummaries.sort((a, b) => {
      if (b.year !== a.year) return b.year - a.year;
      const order: Record<string, number> = { spring: 0, summer: 1, fall: 2, winter: 3 };
      return (order[b.season] ?? 0) - (order[a.season] ?? 0);
    });
    summariesToInclude.push(...referencedSummaries);

    // Use the config-derived apex target if we successfully read it.
    const effectiveReq: NarrateRequest = { ...body, apexTarget: configApexTarget || body.apexTarget };

    // Extract only the Queued section from the plot wishlist; ignore Completed.
    const plotWishlistQueued = extractQueuedSection(plotWishlist);

    // ---- 6. DYNAMIC RULE TOKEN PRUNING ----
    const pruningCtx = {
      playerInput: body.playerInput,
      currentScene: effectiveReq.currentScene,
      dailySaveLog,
      grottoRegistry,
      grottoMap,
      plotWishlistQueued,
      conversationHistory: body.conversationHistory,
      storyState: effectiveReq.storyState,
      apexTarget: effectiveReq.apexTarget,
      triadActive,
      aiModel: effectiveReq.aiModel || activeKey.provider,
    };

    // Save an untouched copy of the raw rules so Zone 2 can pull on-demand templates/rivals
    const rawRuleContents: Record<string, string> = { ...ruleContents };

    // ZONE 1: Prune for the day-frozen System Prompt (100% cache-stable prefix)
    for (const [slug, content] of Object.entries(ruleContents)) {
      ruleContents[slug] = pruneRulesByPlayerState(slug, content, pruningCtx);
    }

    console.log(
      `pruningMode: ${resolvePruningMode(pruningCtx)} | model: ${pruningCtx.aiModel} | worldLoreChars: ${ruleContents["lets-play-mermaids-world-lore"]?.length ?? 0}`,
    );

    // ZONE 2: Build the Dynamic Turn Tail (empty "" on most normal turns;
    // only populated on Save/Summary/Register, Rival arrival, or GM Q&A!)
    const dynamicTurnTail = getDynamicTurnRules(rawRuleContents, pruningCtx);

    // ---- Section 7. Build prompts and call the AI ----
    // messages[0] = static top (rules/profiles/formatting) + day-static bottom
    // (Narrative Summaries, Grotto Registry/Map, Plot Wishlist, Daily Save Log —
    // fixed deterministic order). These four files only change at a day
    // boundary, so caching them in the system prompt avoids re-billing ~28K+
    // tokens per turn. Only the ultra-lean per-turn tail rides on the user
    // message (turn mode, Gentle Day, live stats).
    const systemPrompt = buildSystemPrompt(
      effectiveReq,
      ruleContents,
      { kipActive, triadActive, triadTarget },
      activeExtras,
      { hardModeActive },
      summariesToInclude,
      narrativeSummaryRules,
      { currentSeason, currentYear },
      {
        dailySaveLog,
        grottoRegistry,
        grottoMap,
        plotWishlistQueued,
      },
    );

    // Ultra-lean per-turn tail: turn mode, Gentle Day, live stats only.
    const perTurnTail = buildDynamicUserTail(
      effectiveReq,
      Boolean(body.gentleDay),
      isNightlyHaltTurn,
    );

    // === [SEARCH: DEEPSEEK FLASH TUNING HOOK] ===
    // Fires ONLY when deepseek-flash is active; appended to userPrompt (not systemPrompt)
    // so the frozen prefix cache stays 100% intact.
    const flashTuning = isDeepSeekFlash(effectiveReq.aiModel)
      ? getDeepSeekFlashTuning(rawPlayerInput, isSaveTurn || isSummaryTurn)
      : null;

    const registryLocks = parseRegistryLocks(grottoRegistry);
    const loreVaultGate =
      !isSaveTurn && !isSummaryTurn
        ? buildLoreVaultGateDirective(registryLocks)
        : "";

    // Batch 3 Authoritative Sheet: Pre-computed Glass Box Skill Modifiers,
    // Centralized Dated Timers (+3d/+5d/+14d/+84d), and Offspring Feeding Quota.
    const mechanicsAuditSheet = !isSummaryTurn
      ? buildMechanicsAuditSheet(
          grottoRegistry,
          dailySaveLog,
          effectiveReq.storyState,
          isSaveTurn,
        )
      : "";

    const userPrompt = `${buildUserPrompt(effectiveReq)}${dialogueGate ? `\n\n${dialogueGate}` : ""}${dynamicTurnTail}${perTurnTail}${loreVaultGate ? `\n\n${loreVaultGate}` : ""}${mechanicsAuditSheet ? `\n\n${mechanicsAuditSheet}` : ""}${flashTuning ? `\n\n${flashTuning.extraSystemNote}` : ""}`;
    const conversationMessages = buildConversationMessages(
      body.conversationHistory ?? [],
      userPrompt,
    );

    const { response: aiResponse, providerError, providerStatus, sentThinking, sentReasoningEffort } = await callAI(
      activeKey.provider,
      activeKey.api_key,
      activeKey.base_url,
      systemPrompt,
      conversationMessages,
      effectiveReq.aiModel,
      req.signal,
      flashTuning?.reasoningEffort ?? body.aiThinkingLevel,
    );

    if (providerError) {
      console.error("AI provider error:", providerError);
      const safeStatus =
        providerStatus && [401, 402, 403, 408, 429, 500, 502, 503, 504].includes(providerStatus)
          ? providerStatus
          : 502;
      return new Response(
        JSON.stringify({ error: providerError }),
        { status: safeStatus, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Client aborted mid-generation: stop here so no phantom DB mutations
    // (story_state, turn_count, chat persistence) happen for a discarded turn.
    if (req.signal.aborted) {
      return new Response(JSON.stringify({ aborted: true }), {
        status: 499,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // ---- Section 8. Post-process the narration ----
    const data = await aiResponse!.json();

    // DeepSeek prefix-cache telemetry: track hit/miss so prefix drift is visible
    // in the edge function logs immediately after deploy.
    if (activeKey.provider === "deepseek") {
      const usage = (data.usage ?? {}) as Record<string, unknown>;
      const details = (usage.completion_tokens_details ?? {}) as Record<string, unknown>;
      const promptTokens = typeof usage.prompt_tokens === "number" ? usage.prompt_tokens : 0;
      const cacheHit = typeof usage.prompt_cache_hit_tokens === "number" ? usage.prompt_cache_hit_tokens : null;
      const cacheMiss = typeof usage.prompt_cache_miss_tokens === "number" ? usage.prompt_cache_miss_tokens : null;
      const completionTokens = typeof usage.completion_tokens === "number" ? usage.completion_tokens : 0;
      const reasoningTokens = typeof details.reasoning_tokens === "number" ? details.reasoning_tokens : null;
      const systemChars = systemPrompt.length;
      const tailChars = perTurnTail.length;
      console.log(
        `[deepseek-cache] prompt=${promptTokens} | cache_hit=${cacheHit ?? "n/a"} | cache_miss=${cacheMiss ?? "n/a"} | completion=${completionTokens} | reasoning_tokens=${reasoningTokens ?? "n/a"} | system_prompt_chars=${systemChars} | dynamic_tail_chars=${tailChars} | thinking=${JSON.stringify(sentThinking ?? "(none)")} | reasoning_effort=${JSON.stringify(sentReasoningEffort ?? "(none)")}`,
      );
    }

    const rawNarration: string = extractNarration(activeKey.provider, data).replace(SCENE_ANALYSIS_PATTERN, "").trim();
    const isDocumentTurn = isSaveTurn || isSummaryTurn || isRegisterUpdateTurn;
    const anatomyClean = isDocumentTurn ? rawNarration : enforceAquaticAnatomy(rawNarration);

    const narration: string = sanitizeMarkdownLayout(
      enforceNameLockOnNarration(
        anatomyClean,
        registryLocks,
        isDocumentTurn,
      ),
    );

    if (!narration) {
      return new Response(
        JSON.stringify({ error: "The AI provider returned an empty response. Try again or check your key in AI Configuration." }),
        { status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ---- 9. Auto-update stats from the AI's OOC / GM NOTE, then persist ----
    applyStatUpdatesFromNarration(narration, body.storyState, dailySaveLog);

    await supabase
      .from("playthroughs")
      .update({
        story_state: body.storyState,
        turn_count: (body.storyState["turn_count"] as number ?? 0) + 1,
        updated_at: new Date().toISOString(),
      })
      .eq("id", body.playthroughId);

    return new Response(
      JSON.stringify({
        narration,
        turnCount: (body.storyState["turn_count"] as number ?? 0) + 1,
        storyState: body.storyState,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    if (req.signal.aborted || (err instanceof Error && err.name === "AbortError")) {
      console.log("Narrate request aborted by client; no state was persisted.");
      return new Response(JSON.stringify({ aborted: true }), {
        status: 499,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    console.error("Narrate function error:", err);
    return new Response(
      JSON.stringify({ error: (err as Error).message || "An unexpected error occurred" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});