/**
 * ============================================================================
 * FILE: supabase/functions/narrate/ruleTokenPruning.ts
 * PURPOSE: Model-Aware DeepSeek-Cache-Safe Rule Pruner.
 *
 *   MODE 1 — "full" (Flash / Haiku / GPT-4o-mini / Local AI)
 *     Full Two-Zone pruning to keep smaller models focused and bleed-free.
 *     - ZONE 1: Day-frozen prefix pruning (Season, Bond, Level, Offspring, Apex).
 *     - ZONE 2: Dynamic turn tail (Templates, Rivals, Algae, [SOMETIMES], GM Q&A).
 *
 *   MODE 2 — "lite" (DeepSeek V4 Pro / Claude Sonnet / GPT-4o)
 *     Ultra-light, maximum-cache-hit pruning focused strictly on anti-bleed
 *     and removing one-time Game Initiation bloat:
 *     - Strips [SECTION 4: GAME INITIATION SEQUENCE] once the game has started.
 *     - Scrubs inactive Apex names from Core Engine & Templates (static).
 *     - Strips off-screen Apex rivals/visitors in Zone 1 (and injects them via
 *       Zone 2 ONLY if they actually enter the scene).
 *     - Keeps all other Core Engine, Algae, World Lore, and Template rules
 *       frozen in Zone 1 so Pro hits ~90% DeepSeek prefix caching with zero
 *       Bond/Day/Template cache churn.
 * ============================================================================
 */

// Blueprint for a single message in the chat history
interface PruningTurnMessage {
  role: "player" | "narrator";
  content: string;
}

import { isSummaryRequest, isSaveRequest } from "./gameMechanics.ts";

export type PruningMode = "full" | "lite";

// Blueprint for all the game data passed in from index.ts
export interface PruningContext {
  playerInput: string;                        // What the player typed this turn
  currentScene?: string | null;               // Current scene label (if any)
  dailySaveLog?: string;                      // Text from Tab 2: Daily Save Log
  grottoRegistry?: string;                    // Text from Tab 4: Grotto Registry
  grottoMap?: string;                         // Text from Tab 5: The Map
  plotWishlistQueued?: string;                // Queued items from Plot Wishlist
  conversationHistory?: PruningTurnMessage[]; // Recent chat turns (Player + AI)
  storyState?: Record<string, unknown>;       // Database numbers (Level, Bond, Season, etc.)
  apexTarget?: string;                        // Which Apex is active (e.g., "kial", "severin")
  triadActive?: boolean;                      // Optional flag if Triad mode is enabled
  aiModel?: string;                           // Active model key/name (auto-selects "full" vs "lite")
  pruningMode?: PruningMode;                  // Optional explicit override ("full" | "lite")
}

// Internal snapshot of DAY-FROZEN state (used by Zone 1 so the prefix never shifts mid-day)
interface DayFrozenState {
  saveLog: string;
  registry: string;
  globalLevel: number;
  bondLevel: number;
  legacyMarks: number;
  season: "spring" | "summer" | "fall" | "winter";
  dayNumber: number;
  yearNumber: number;
  hasStartedGame: boolean;
  hasOffspringInSave: boolean;
  hasStarterPod: boolean;
  isTriadActive: boolean;
  isMedicCharacter: boolean;
  apexTarget: string;
}

/**
 * Resolves whether this turn should use "full" pruning (lighter/cheaper models)
 * or "lite" anti-bleed pruning (Pro / flagship models).
 */
export function resolvePruningMode(
  ctx: Pick<PruningContext, "aiModel" | "pruningMode">,
): PruningMode {
  if (ctx.pruningMode === "full" || ctx.pruningMode === "lite") {
    return ctx.pruningMode;
  }

  const model = (ctx.aiModel ?? "").trim().toLowerCase();
  if (!model) return "full";

  // Lighter/cheaper models keep the full Two-Zone pruner
  if (/\b(flash|mini|haiku|nano|lite|local)\b/i.test(model)) {
    return "full";
  }

  // Flagship / Pro models use Pro-Lite (anti-bleed + strip Game Initiation only)
  if (
    /\b(pro|sonnet|opus|reasoner|gpt-?4o|gpt-?5)\b/i.test(model) ||
    ["deepseek", "claude", "openai"].includes(model)
  ) {
    return "lite";
  }

  return "full";
}

/**
 * Helper that reads ONLY day-frozen state from the Save Log, Grotto Registry,
 * and coarse DB fields (Season, Bond Level, Global Level).
 * Notice: NEVER reads playerInput, conversationHistory, HP, or Stamina!
 */
function buildDayFrozenState(ctx: PruningContext): DayFrozenState {
  const saveLog = ctx.dailySaveLog ?? "";
  const registry = ctx.grottoRegistry ?? "";
  const state = ctx.storyState ?? {};

  const globalLevel = getNumberStat(state["level"], saveLog, /\*\*Global Level:\*\*\s*(\d+)/i, 1);
  const bondLevel = getNumberStat(state["bond_level"], saveLog, /\*\*Bond Level:\*\*\s*(\d+)/i, 1);
  const legacyMarks = getNumberStat(undefined, saveLog, /\*\*Legacy Marks:\*\*[^|\n]*\|\s*(\d+)\s*Marks/i, 0);

  const season = detectSeason(state["current_season"] as string, saveLog);
  const dayNumber = getNumberStat(undefined, saveLog, /\bDay\s+(\d+)/i, 1);
  const yearNumber = getNumberStat(state["current_year"], saveLog, /\bYear\s+(\d+)/i, 1);

  const hasStartedGame =
    saveLog.trim().length > 0 ||
    registry.trim().length > 0 ||
    state["files_initialized"] === true;

  const offspringFieldMatch = saveLog.match(/\*\*Offspring Fed:\*\*\s*([^\n|]+)/i);
  const offspringFieldText = offspringFieldMatch ? offspringFieldMatch[1].trim() : "N/A";
  const hasOffspringInSave =
    !/^(n\/a|none|no|0)$/i.test(offspringFieldText) ||
    /\b(gestation|pregnant|pregnancy|infant phase|juvenile phase|rescue phase)\b/i.test(saveLog);

  const hasStarterPod =
    /\b(starter pod|pod member|pod synergy)\b/i.test(`${saveLog}\n${registry}`) ||
    (!/shiver status:\s*(not present|none|n\/a)/i.test(saveLog) && /shiver status:/i.test(saveLog));

  const isTriadActive =
    Boolean(ctx.triadActive) ||
    /\btriad surrogate\b/i.test(saveLog);

  const isMedicCharacter = /\b(medic|healer|herbalist|apothecary|doctor)\b/i.test(
    `${registry}\n${saveLog}`,
  );

  return {
    saveLog,
    registry,
    globalLevel,
    bondLevel,
    legacyMarks,
    season,
    dayNumber,
    yearNumber,
    hasStartedGame,
    hasOffspringInSave,
    hasStarterPod,
    isTriadActive,
    isMedicCharacter,
    apexTarget: ctx.apexTarget ?? "",
  };
}

// ============================================================================
// PRO-LITE ZONE 1 PRUNER (Anti-Bleed + Game Initiation Strip Only)
// ============================================================================

function pruneRulesProLiteZone1(
  ruleSlug: string,
  ruleText: string,
  frozen: DayFrozenState,
): string {
  // World Lore stays 100% static
  if (ruleSlug === "lets-play-mermaids-world-lore") {
    return ruleText;
  }

  // Core Engine: strip Game Initiation once started + scrub inactive Apex names
  if (ruleSlug === "universal-core-engine") {
    let pruned = ruleText;
    if (frozen.hasStartedGame) {
      pruned = stripMarkdownSection(pruned, "[SECTION 4: GAME INITIATION SEQUENCE]");
    }
    pruned = scrubInactiveApexNames(pruned, frozen.apexTarget);
    pruned = stripPrunerTagsKeepContent(pruned);
    return pruned.replace(/\n{3,}/g, "\n\n").trim();
  }

  // Templates: keep Modules A/B/C cached in Zone 1; only scrub inactive Apex names & Module D
  if (ruleSlug === "universal-game-templates") {
    let cleaned = scrubInactiveApexNames(ruleText, frozen.apexTarget);
    cleaned = stripMarkdownSection(cleaned, "MODULE D: NARRATIVE PLOT WISHLIST TEMPLATE");
    cleaned = stripPrunerTagsKeepContent(cleaned);
    return cleaned.replace(/\n{3,}/g, "\n\n").trim();
  }

  // Apex Plugins: hide off-screen secondary/rival NPCs so they cannot bleed onto Primary Apex
  if (ruleSlug.startsWith("apex-") || /\[APEX PLUGIN:/i.test(ruleText)) {
    let pluginText = pruneApexPluginZone1(ruleText, frozen);
    pluginText = stripPrunerTagsKeepContent(pluginText);
    return pluginText.replace(/\n{3,}/g, "\n\n").trim();
  }

  // All other docs (Medicinal Algae, Kip, Triad Core, etc.): keep intact & cached
  return stripPrunerTagsKeepContent(ruleText).replace(/\n{3,}/g, "\n\n").trim();
}

// ============================================================================
// ZONE 1: DAY-FROZEN PREFIX PRUNER (Goes inside the SYSTEM Prompt)
// ============================================================================

/**
 * MAIN ZONE 1 FUNCTION: pruneRulesByPlayerState
 * Called inside index.ts for each rule document right before buildSystemPrompt().
 * Automatically routes to Pro-Lite for Pro/flagship models and Full for Flash/mini/Haiku.
 */
export function pruneRulesByPlayerState(
  ruleSlug: string,
  ruleText: string,
  ctx: PruningContext,
): string {
  if (!ruleText || !ruleText.trim()) return ruleText;

  // Use ONLY day-frozen state so DeepSeek caches the entire system prompt + chat history
  const frozen = buildDayFrozenState(ctx);

  // Route Pro / flagship models to ultra-light anti-bleed + Game Initiation strip
  if (resolvePruningMode(ctx) === "lite") {
    return pruneRulesProLiteZone1(ruleSlug, ruleText, frozen);
  }

  // --------------------------------------------------------------------------
  // DOCUMENT 0: "lets-play-mermaids-world-lore" (Zone 1 — 100% STATIC)
  // --------------------------------------------------------------------------
  if (ruleSlug === "lets-play-mermaids-world-lore") {
    return ruleText;
  }

  // --------------------------------------------------------------------------
  // DOCUMENT A: "universal-game-templates" (Zone 1 — Full Mode)
  // --------------------------------------------------------------------------
  if (ruleSlug === "universal-game-templates") {
    return pruneGameTemplatesZone1(ruleText, frozen);
  }

  // --------------------------------------------------------------------------
  // DOCUMENT B: "medicinal-algae-quick-reference" (Zone 1 — Full Mode)
  // --------------------------------------------------------------------------
  if (ruleSlug === "medicinal-algae-quick-reference") {
    return pruneMedicinalAlgaeZone1(ruleText, frozen);
  }

  // --------------------------------------------------------------------------
  // DOCUMENT C: Apex Plugins & Any Other Custom Rule Files (Zone 1 — Full Mode)
  // --------------------------------------------------------------------------
  if (ruleSlug !== "universal-core-engine") {
    let pluginText = ruleText;

    if (ruleSlug.startsWith("apex-") || /\[APEX PLUGIN:/i.test(ruleText)) {
      pluginText = pruneApexPluginZone1(pluginText, frozen);
    }

    return processStaticGatesZone1(pluginText, frozen);
  }

  // --------------------------------------------------------------------------
  // DOCUMENT D: "universal-core-engine" (Zone 1 — Full Mode)
  // --------------------------------------------------------------------------
  let pruned = ruleText;

  // 1. Character Creation (# [SECTION 4: GAME INITIATION SEQUENCE])
  if (frozen.hasStartedGame) {
    pruned = stripMarkdownSection(pruned, "[SECTION 4: GAME INITIATION SEQUENCE]");
  }

  // 2. Reproduction & Raising Children (strictly gated by Bond >= 18 or Save Log)
  if (frozen.bondLevel < 18 && !frozen.hasOffspringInSave) {
    pruned = stripMarkdownSection(pruned, "[SYSTEM_MECHANIC: REPRODUCTION & RAISING CHILDREN]");
    pruned = pruned.replace(
      /\*\*The game is also a family\.\*\*[\s\S]*?(?=\n\n\*\*The ocean is the setting)/i,
      "",
    );
    pruned = pruned.replace(
      /\[\s*THE INFANT\/JUVENILE OVERRIDE\s*\]:[\s\S]*?(?=\n-\s*\*\*The Trigger)/i,
      "",
    );
    pruned = pruned.replace(
      /-\s*\*\*The Growing Void \(Offspring Metabolism\):\*\*[\s\S]*?(?=\n#|\n####|$)/i,
      "",
    );
  } else if (frozen.hasOffspringInSave) {
    const isInGestation = /\bgestation\b|\bpregnant\b/i.test(frozen.saveLog);
    const isInInfantPhase = /\binfant\b|\brescue phase\b/i.test(frozen.saveLog);
    const isInJuvenilePhase = /\bjuvenile\b/i.test(frozen.saveLog);
    const hasTwins = /\btwin\b/i.test(frozen.saveLog);

    if (!hasTwins && (isInGestation || isInInfantPhase || isInJuvenilePhase)) {
      pruned = stripMarkdownSection(pruned, "1.5.5 THE TWIN ANOMALY");
    }
    if (isInGestation) {
      pruned = stripMarkdownSection(pruned, "5. THE INFANT PHASE");
      pruned = stripMarkdownSection(pruned, "6. THE JUVENILE PHASE");
    } else if (isInInfantPhase) {
      pruned = stripMarkdownSection(pruned, "4. THE GESTATION PHASE");
      pruned = stripMarkdownSection(pruned, "4.5 THE BIRTH EVENT");
      pruned = stripMarkdownSection(pruned, "6. THE JUVENILE PHASE");
    } else if (isInJuvenilePhase) {
      pruned = stripMarkdownSection(pruned, "4. THE GESTATION PHASE");
      pruned = stripMarkdownSection(pruned, "4.5 THE BIRTH EVENT");
      pruned = stripMarkdownSection(pruned, "5. THE INFANT PHASE");
    }
  }

  // 3. Fertility Window & Offspring Checks
  if (frozen.bondLevel < 18 && !frozen.hasOffspringInSave) {
    pruned = stripMarkdownSection(
      pruned,
      "[SYSTEM_MECHANIC: FERTILITY WINDOW & OFFSPRING CHECKS]",
    );
  }

  // 4. Starter Pod Rules
  if (frozen.hasStartedGame && !frozen.hasStarterPod) {
    pruned = stripMarkdownSection(pruned, "[SYSTEM_OVERRIDE: THE NOMADIC POD START");
    pruned = stripMarkdownSection(pruned, "[SYSTEM_LORE: THE SUPPRESSED SEASON");
  }

  // 5. Late-Game Level 10+ & Seasonal Quest Blocks
  if (frozen.globalLevel < 10 || (frozen.season !== "fall" && frozen.season !== "winter")) {
    pruned = stripBulletBlock(pruned, "[LATE-GAME ROLE REVERSAL");
    pruned = stripBulletBlock(pruned, "[LATE-GAME CONFLICT");
  }
  if (frozen.globalLevel < 10 || frozen.season !== "winter") {
    pruned = stripBulletBlock(pruned, "[LATE-GAME MIGRATION");
    pruned = stripBulletBlock(pruned, "[LATE-GAME HAZARD");
  }
  if (frozen.globalLevel < 10) {
    pruned = stripBulletBlock(pruned, "[LATE-GAME EXPLORATION");
  }
  if (frozen.bondLevel < 13 || (frozen.season !== "winter" && frozen.season !== "summer")) {
    pruned = stripBulletBlock(pruned, "[LATE-GAME BIOLOGY");
  }
  if (frozen.season !== "fall" && frozen.season !== "winter") {
    pruned = stripBulletBlock(pruned, "[FALL & WINTER STAGNATION OVERRIDE]");
  }
  if (frozen.season !== "winter" || frozen.bondLevel < 13) {
    pruned = stripMarkdownSection(
      pruned,
      "[SYSTEM_OVERRIDE: THE LATE-WINTER PROVISIONING DRIVE",
    );
  }
  if (frozen.bondLevel < 15) {
    pruned = stripMarkdownSection(
      pruned,
      "[SYSTEM_OVERRIDE: THE WANDERING FAMILY",
    );
  }

  // 6. Bond-Stage Gating
  if (frozen.bondLevel >= 11) {
    pruned = stripMarkdownSection(
      pruned,
      "[SYSTEM_RULE]: EARLY-GAME INDIFFERENCE (The Nightclub Protocol)",
    );
  }
  if (frozen.bondLevel >= 1 && frozen.dayNumber >= 7) {
    pruned = stripMarkdownSection(
      pruned,
      "[SYSTEM_RULE]: THE SOLO SURVIVAL WEEK (The Organic Arrival)",
    );
  }
  if (frozen.bondLevel <= 1 && frozen.dayNumber < 7 && frozen.hasStartedGame) {
    pruned = stripMarkdownSection(
      pruned,
      "[SYSTEM_RULE]: THE APEX-PRESENT PROTECTION",
    );
    pruned = stripMarkdownSection(
      pruned,
      "[SYSTEM_MODULE]: 15.6 APEX ADVENTURE BEATS",
    );
    pruned = stripMarkdownSection(
      pruned,
      "[DIRECTIVE_MODULE]: 17. THE BOUNDED EPIC",
    );
  }
  if (frozen.bondLevel < 6) {
    pruned = stripMarkdownSection(
      pruned,
      "[SYSTEM_MODULE: THE HEARTH FRICTION (The Domestic Prompt Bank)]",
    );
  }

  // 7. Out-of-Season Weather Pruning
  pruned = pruneOutOfSeasonWeather(pruned, frozen.season);

  // 8. Legacy Loop
  if (frozen.globalLevel < 19 && frozen.legacyMarks === 0) {
    pruned = pruned.replace(
      /-\s*\*\*The Legacy Loop:\*\*[\s\S]*?(?=\n#|\n####|$)/i,
      "",
    );
  }

  // 9. Scrub non-active Apex names from core engine examples
  pruned = scrubInactiveApexNames(pruned, frozen.apexTarget);

  // 10. Process Day-Frozen [GATE: ...] / [ALWAYS] tags
  pruned = processStaticGatesZone1(pruned, frozen);

  return pruned.replace(/\n{3,}/g, "\n\n").trim();
}

// ============================================================================
// ZONE 2: DYNAMIC TURN TAIL (Appended ONLY to the Current User Message)
// ============================================================================

/**
 * MAIN ZONE 2 FUNCTION: getDynamicTurnRules
 * - In "lite" mode (Pro/flagship): ONLY unlocks off-screen Apex rivals/visitors
 *   when they actually enter the scene (empty "" on ~99% of turns).
 * - In "full" mode (Flash/mini/Haiku): full Two-Way Radar (Templates, GM Q&A,
 *   off-screen NPCs, [SOMETIMES], rare Algae, early-unlock Core rules).
 */
export function getDynamicTurnRules(
  rawRulesBySlug: Record<string, string>,
  ctx: PruningContext,
): string {
  const mode = resolvePruningMode(ctx);
  const frozen = buildDayFrozenState(ctx);
  const state = ctx.storyState ?? {};
  const wishlist = ctx.plotWishlistQueued ?? "";

  // Clean the player's current message
  const rawPlayerInput = ctx.playerInput ?? "";
  const cleanPlayerInput = rawPlayerInput
    .split("\n\n[MANDATORY SYSTEM DIRECTIVE")[0]
    .split("\n\n((APP_ROLL")[0]
    .toLowerCase();

  // Grab the AI's last 2 responses for the Two-Way Radar
  const recentAiTurns = (ctx.conversationHistory ?? [])
    .filter((turn) => turn.role === "narrator")
    .slice(-2)
    .map((turn) => turn.content)
    .join("\n")
    .toLowerCase();

  const twoWayRadar = `${cleanPlayerInput}\n${recentAiTurns}\n${(ctx.currentScene ?? "").toLowerCase()}`;

  const isSummaryCmd =
    isSummaryRequest(rawPlayerInput) ||
    isSummaryRequest(cleanPlayerInput) ||
    rawPlayerInput.includes("SYSTEM DIRECTIVE FOR NARRATIVE SUMMARY");
  const isSaveProgressCmd =
    isSaveRequest(rawPlayerInput) ||
    isSaveRequest(cleanPlayerInput) ||
    rawPlayerInput.includes("SYSTEM DIRECTIVE FOR DAILY SAVE LOG");
  const isUpdateRegisterCmd =
    /\b(update register|grotto register|update my register)\b/i.test(cleanPlayerInput) ||
    rawPlayerInput.includes("GROTTO REGISTER");
  const isSleepCmd =
    /\b(i go to sleep|go to sleep|i am ending the day|i fall asleep|sleep for the night|retire for the night|bed down)\b/i.test(
      cleanPlayerInput,
    );
  const isBookkeepingCmd = isSaveProgressCmd || isSummaryCmd || isUpdateRegisterCmd || isSleepCmd;

  // --------------------------------------------------------------------------
  // PRO-LITE ZONE 2: ONLY inject off-screen Apex rivals/visitors if triggered
  // --------------------------------------------------------------------------
  if (mode === "lite") {
    if (isBookkeepingCmd) return "";

    const liteSnippets: string[] = [];
    for (const [slug, rawText] of Object.entries(rawRulesBySlug)) {
      if (!rawText || slug === "lets-play-mermaids-world-lore") continue;
      if (slug.startsWith("apex-") || /\[APEX PLUGIN:/i.test(rawText)) {
        const triggeredNpcs = extractTriggeredOffscreenApexNpcsZone2(rawText, frozen, {
          rawPlayerInput,
          twoWayRadar,
          wishlist,
        });
        if (triggeredNpcs) {
          liteSnippets.push(stripPrunerTagsKeepContent(triggeredNpcs));
        }
      }
    }
    return wrapDynamicTurnTail(liteSnippets);
  }

  // --------------------------------------------------------------------------
  // FULL MODE ZONE 2 (Flash / Haiku / GPT-4o-mini / Local AI)
  // --------------------------------------------------------------------------
  const isProceedCmd = /\b(proceed|load save|load game|resume game)\b/i.test(cleanPlayerInput);
  const isDevAuditCmd = /\b(dev audit|pruner test)\b/i.test(cleanPlayerInput);
  const gameMode = (state["game_mode"] as string) ?? "ACTIVE";

  const isGmRulesQuestion =
    !isDevAuditCmd &&
    ((gameMode === "WAITING COMMAND" && !isBookkeepingCmd && !isProceedCmd) ||
      /\b(gm question|rules? question|explain the .* (rule|mechanic))\b/i.test(
        cleanPlayerInput,
      ));

  const dynamicSnippets: string[] = [];

  // 1. ON-DEMAND TEMPLATES (Save Progress / Summary / Update Register)
  const rawTemplates = rawRulesBySlug["universal-game-templates"] ?? "";
  if (rawTemplates && (isSaveProgressCmd || isSummaryCmd || isUpdateRegisterCmd)) {
    const requestedTemplate = extractRequestedTemplateZone2(rawTemplates, frozen, {
      isSaveProgressCmd,
      isSummaryCmd,
      isUpdateRegisterCmd,
    });
    if (requestedTemplate) {
      dynamicSnippets.push(requestedTemplate);
    }
  }

  // 2. GM OPEN RULEBOOK Q&A
  if (isGmRulesQuestion) {
    const qaBundle = buildGmQaMissingRulesBundle(rawRulesBySlug, frozen);
    if (qaBundle) {
      dynamicSnippets.push(qaBundle);
    }
    return wrapDynamicTurnTail(dynamicSnippets);
  }

  if (isBookkeepingCmd) {
    return wrapDynamicTurnTail(dynamicSnippets);
  }

  // 3. OFF-SCREEN APEX RIVALS & VISITING NPCS + [SOMETIMES] TAGS
  for (const [slug, rawText] of Object.entries(rawRulesBySlug)) {
    if (!rawText) continue;
    if (slug === "lets-play-mermaids-world-lore") continue;

    if (slug.startsWith("apex-") || /\[APEX PLUGIN:/i.test(rawText)) {
      const triggeredNpcs = extractTriggeredOffscreenApexNpcsZone2(rawText, frozen, {
        rawPlayerInput,
        twoWayRadar,
        wishlist,
      });
      if (triggeredNpcs) {
        dynamicSnippets.push(triggeredNpcs);
      }
    }

    const triggeredSometimes = extractTriggeredSometimesSectionsZone2(rawText, frozen, twoWayRadar);
    if (triggeredSometimes) {
      dynamicSnippets.push(triggeredSometimes);
    }
  }

  // 4. RARE PRUNED MEDICAL SECTIONS ON DEMAND
  const rawAlgae = rawRulesBySlug["medicinal-algae-quick-reference"] ?? "";
  if (rawAlgae && frozen.hasStartedGame) {
    if (
      !frozen.isMedicCharacter &&
      /\b(moderate injury|severe injury|infection|infected|rot|necrosis|necrotic|gangrene|concussion|head trauma|fracture|broken|puncture|venom|toxin|cultivate|cultivation|transplant|garden|nursery|holdfast|spore|wineglass|acetabularia|dead man's fingers|codium|oarweed|finger kelp|laminaria|bladderwrack|fucus|red feather|false coral|asparagopsis)\b/i.test(
        `${frozen.saveLog}\n${twoWayRadar}`,
      )
    ) {
      const cultivars = extractGraveyardCultivarsOnly(rawAlgae);
      if (cultivars) dynamicSnippets.push(cultivars);
    }

    if (
      frozen.bondLevel < 15 &&
      /\b(frenzy|mating season|three-day|3-day|hormone|pheromone|heat|brain fog|sedative|gorgonian|cave kelp|ecklonia|sargassum|mangrove|sanctuary steep)\b/i.test(
        `${frozen.saveLog}\n${twoWayRadar}`,
      )
    ) {
      const endocrine = extractMarkdownSection(
        rawAlgae,
        "Endocrine & Cognitive Support (Hormonal Regulation)",
      );
      if (endocrine) dynamicSnippets.push(endocrine);
    }
  }

  // 5. RARE EARLY-UNLOCK CORE RULES
  const rawCore = rawRulesBySlug["universal-core-engine"] ?? "";
  if (rawCore) {
    if (
      frozen.bondLevel < 18 &&
      !frozen.hasOffspringInSave &&
      /\b(conceive|conception|offspring check|fertility window|adopt a pup|adoption|catalyst quest|pregnant|pregnancy)\b/i.test(
        twoWayRadar,
      )
    ) {
      const repro = extractMarkdownSection(
        rawCore,
        "[SYSTEM_MECHANIC: REPRODUCTION & RAISING CHILDREN]",
      );
      if (repro) dynamicSnippets.push(scrubInactiveApexNames(repro, frozen.apexTarget));

      const fertility = extractMarkdownSection(
        rawCore,
        "[SYSTEM_MECHANIC: FERTILITY WINDOW & OFFSPRING CHECKS]",
      );
      if (fertility) dynamicSnippets.push(scrubInactiveApexNames(fertility, frozen.apexTarget));
    }
  }

  return wrapDynamicTurnTail(dynamicSnippets);
}

function wrapDynamicTurnTail(snippets: string[]): string {
  const cleaned = snippets.map((s) => s.trim()).filter(Boolean);
  if (cleaned.length === 0) return "";

  return `\n\n<dynamic_turn_rules>\n[SYSTEM NOTE: The following on-demand rules/profiles are unlocked for THIS turn. Follow them with the same authority as your core system prompt.]\n\n${cleaned.join("\n\n---\n\n")}\n</dynamic_turn_rules>`;
}

// ============================================================================
// DOCUMENT-SPECIFIC ZONE 1 & ZONE 2 HELPERS
// ============================================================================

function pruneGameTemplatesZone1(text: string, frozen: DayFrozenState): string {
  let cleaned = cleanTemplateConditionals(text, frozen);

  if (!frozen.hasStartedGame) {
    cleaned = stripMarkdownSection(cleaned, "MODULE A: THE NARRATIVE SUMMARY");
    return cleaned.replace(/\n{3,}/g, "\n\n").trim();
  }

  const skillTableMatch = cleaned.match(
    /###\s+II\.\s+BASE SURVIVAL SKILLS[\s\S]*?(?=\n###\s+III\.|$)/i,
  );
  return skillTableMatch ? skillTableMatch[0].trim() : "";
}

function extractRequestedTemplateZone2(
  text: string,
  frozen: DayFrozenState,
  cmds: {
    isSaveProgressCmd: boolean;
    isSummaryCmd: boolean;
    isUpdateRegisterCmd: boolean;
  },
): string {
  let cleaned = cleanTemplateConditionals(text, frozen);

  if (cmds.isSaveProgressCmd) {
    cleaned = stripMarkdownSection(cleaned, "MODULE A: THE NARRATIVE SUMMARY");
    cleaned = stripMarkdownSection(cleaned, "MODULE C: THE PLAYER GROTTO REGISTER");
    return cleaned.replace(/\n{3,}/g, "\n\n").trim();
  }

  if (cmds.isSummaryCmd) {
    cleaned = stripMarkdownSection(cleaned, "MODULE B: THE DAILY SAVE LOG");
    cleaned = stripMarkdownSection(cleaned, "MODULE C: THE PLAYER GROTTO REGISTER");

    const isFirstDayEver =
      frozen.season === "spring" && frozen.dayNumber <= 1 && frozen.yearNumber <= 1;
    if (!isFirstDayEver) {
      cleaned = cleaned.replace(
        /# \[SYSTEM_HEADER: NARRATIVE_ARCHIVE_ONLY\][\s\S]*?\[System_Instructions:[^\]]*\]\s*---/i,
        "",
      );
    }
    return cleaned.replace(/\n{3,}/g, "\n\n").trim();
  }

  if (cmds.isUpdateRegisterCmd) {
    cleaned = stripMarkdownSection(cleaned, "MODULE A: THE NARRATIVE SUMMARY");
    cleaned = stripMarkdownSection(cleaned, "MODULE B: THE DAILY SAVE LOG");
    return cleaned.replace(/\n{3,}/g, "\n\n").trim();
  }

  return "";
}

function cleanTemplateConditionals(text: string, frozen: DayFrozenState): string {
  let cleaned = scrubInactiveApexNames(text, frozen.apexTarget);

  if (frozen.bondLevel < 18 && !frozen.hasOffspringInSave) {
    cleaned = stripMarkdownSection(cleaned, "IV. OFFSPRING (THE LEGACY)");
    cleaned = cleaned.replace(/\n-\s*\*\*Offspring Fed:\*\*[^\n]*/i, "");
    cleaned = cleaned.replace(
      /,\s*Gestation Phase\s*\([^)]*\)\s*\|\s*Holding Infant\s*\([^)]*\)/i,
      "",
    );
  }

  if (!frozen.isTriadActive) {
    cleaned = cleaned.replace(/\n-\s*\*\*\[TRIAD SURROGATE\][^\n]*/i, "");
  }

  if (frozen.hasStartedGame && !frozen.hasStarterPod) {
    cleaned = cleaned.replace(
      /\n-\s*\*\*\[NPC Name\]:\*\*\s*\[e\.g\.,\s*Lea \(Nomadic Pod Mate\)\][\s\S]*?(?=\n###\s+IV\.|\n###\s+V\.|$)/i,
      "\n",
    );
  }

  cleaned = stripMarkdownSection(cleaned, "MODULE D: NARRATIVE PLOT WISHLIST TEMPLATE");
  return cleaned;
}

function pruneMedicinalAlgaeZone1(text: string, frozen: DayFrozenState): string {
  if (!frozen.hasStartedGame) {
    return "";
  }

  let medicalPart = text;

  if (frozen.bondLevel < 15) {
    medicalPart = stripMarkdownSection(
      medicalPart,
      "Endocrine & Cognitive Support (Hormonal Regulation)",
    );
  }

  if (!frozen.isMedicCharacter) {
    medicalPart = stripGraveyardCultivarsOnly(medicalPart);
  }

  return medicalPart.replace(/\n{3,}/g, "\n\n").trim();
}

const GRAVEYARD_CULTIVARS_REGEX =
  /(?:^|\n)(##\s+[^\n]*The Fallen Medics' Legacy: Rare Graveyard Cultivars[\s\S]*?)(?=\n#{2,3}\s+[^\n]*Endocrine & Cognitive Support|\n##\s+|$)/i;

function stripGraveyardCultivarsOnly(text: string): string {
  return text.replace(GRAVEYARD_CULTIVARS_REGEX, "\n");
}

function extractGraveyardCultivarsOnly(text: string): string {
  const match = text.match(GRAVEYARD_CULTIVARS_REGEX);
  return match ? match[1].trim() : "";
}

// ============================================================================
// APEX PLUGIN ZONE 1 (DAY-FROZEN) & ZONE 2 (DYNAMIC ARRIVAL) HELPERS
// ============================================================================

function splitApexPluginBlocks(text: string): string[] {
  const blockSplitRegex =
    /(?=(?:^|\n)#{0,4}[ \t]*(?:\[(?:APEX PLUGIN|NPC PROFILE|SYSTEM_OVERRIDES?|SYSTEM_MODULE|SYSTEM_MECHANIC|SYSTEM_TABLE|SYSTEM_LORE|SYSTEM_EVENT|BEHAVIORAL_CONSTRAINT)|THE 20 BOND LEVELS))/i;
  return text.split(blockSplitRegex);
}

function detectPrimaryApexName(text: string, apexTarget: string): string {
  const headerApexMatch = text.match(/\[APEX PLUGIN:\s*([A-Za-z]+)/i);
  return (
    headerApexMatch?.[1] ||
    apexTarget.replace(/^apex-/i, "").split(/[\s_-]+/)[0] ||
    ""
  ).toLowerCase();
}

function isNpcPresentInSaveLog(
  npcName: string,
  subtitle: string,
  activeSavePool: string,
): boolean {
  const cleanName = npcName.trim().toLowerCase();
  if (!activeSavePool) return false;

  if (cleanName && new RegExp(`\\b${escapeRegex(cleanName)}\\b`, "i").test(activeSavePool)) {
    return true;
  }

  if (["brea", "thane", "zrill"].includes(cleanName) && /\bshiver\b/i.test(activeSavePool)) {
    return true;
  }
  if (cleanName === "brea" && /\bthane\b/i.test(activeSavePool)) return true;
  if (cleanName === "thane" && /\bbrea\b/i.test(activeSavePool)) return true;

  if (subtitle) {
    const cleanedSubtitle = subtitle
      .toLowerCase()
      .replace(/\b(the|a|an|rival|rare|encounter|campaign|condensed|npc|pod|mate)\b/g, " ")
      .replace(/[^a-z\s-]/g, " ")
      .trim();
    if (
      cleanedSubtitle.length >= 4 &&
      new RegExp(`\\b${escapeRegex(cleanedSubtitle)}\\b`, "i").test(activeSavePool)
    ) {
      return true;
    }
  }

  return false;
}

function pruneApexPluginZone1(text: string, frozen: DayFrozenState): string {
  const primaryApexName = detectPrimaryApexName(text, frozen.apexTarget);
  const activeSavePool = extractActiveNpcStateLines(frozen.saveLog).toLowerCase();
  const blocks = splitApexPluginBlocks(text);
  const hiddenNpcNames = new Set<string>();

  const processedBlocks = blocks.map((block) => {
    const firstLine = block.trimStart().split("\n")[0] ?? "";

    // CHECK A: [NPC PROFILE: ...]
    const npcProfileMatch = firstLine.match(
      /\[NPC PROFILE:\s*([^\](:\-]+?)(?:\s*(?:\(([^)]+)\)|[-–—:]\s*([^\]]+)))?\s*\]/i,
    );
    if (npcProfileMatch) {
      const npcName = npcProfileMatch[1].trim().toLowerCase();
      const subtitle = (npcProfileMatch[2] ?? npcProfileMatch[3] ?? "").trim();

      if (primaryApexName && npcName === primaryApexName) return block;
      if (block.trim().length < 250 && !/visual|appearance|scar|hair|tail/i.test(block)) {
        return block;
      }
      if (isNpcPresentInSaveLog(npcName, subtitle, activeSavePool)) {
        return block;
      }

      hiddenNpcNames.add(npcName);
      return "";
    }

    // CHECK B: [SYSTEM_MODULE: <NAME>'S (CONDENSED) VOICE DIRECTIVE ...]
    const voiceMatch = firstLine.match(
      /\[SYSTEM_MODULE:\s*([A-Za-z]+)(?:['’]s)?\s+(?:CONDENSED\s+)?VOICE DIRECTIVE/i,
    );
    if (voiceMatch) {
      const npcName = voiceMatch[1].trim().toLowerCase();
      if (primaryApexName && npcName === primaryApexName) return block;
      if (isNpcPresentInSaveLog(npcName, "", activeSavePool)) return block;

      hiddenNpcNames.add(npcName);
      return "";
    }

    return block;
  });

  // Clean off-screen NPC bullets from "NPC VOCABULARY & SENSORY BANK"
  const finalBlocks = processedBlocks.map((block) => {
    if (!/\[SYSTEM_MODULE:\s*NPC VOCABULARY/i.test(block) || hiddenNpcNames.size === 0) {
      return block;
    }
    let cleanedVocab = block;
    for (const hiddenName of hiddenNpcNames) {
      const vocabBulletRegex = new RegExp(
        `\\n?-[ \\t]+\\*\\*${escapeRegex(hiddenName)}\\b[^\\n]*(?:\\n[ \\t]+-[^\\n]*)*`,
        "gi",
      );
      cleanedVocab = cleanedVocab.replace(vocabBulletRegex, "");
    }
    return cleanedVocab;
  });

  return finalBlocks.join("").replace(/\n{3,}/g, "\n\n").trim();
}

function extractTriggeredOffscreenApexNpcsZone2(
  rawText: string,
  frozen: DayFrozenState,
  turn: {
    rawPlayerInput: string;
    twoWayRadar: string;
    wishlist: string;
  },
): string {
  const primaryApexName = detectPrimaryApexName(rawText, frozen.apexTarget);
  const activeSavePool = extractActiveNpcStateLines(frozen.saveLog).toLowerCase();
  const dynamicPool = `${turn.twoWayRadar}\n${turn.wishlist}`.toLowerCase();

  const justRolled20 =
    /\(\(d20\s*=\s*20\)\)/i.test(turn.rawPlayerInput) ||
    /APP_ROLL:Daily Encounter[^\n]*\b20\b/i.test(turn.rawPlayerInput) ||
    /\brolled a (?:modified )?20\b/i.test(turn.rawPlayerInput);

  const isGenericRivalActive =
    (justRolled20 && frozen.bondLevel >= 10) ||
    /\b(rival|rivalry|intruder|usurper|territory threat|sparring match|other apex|another apex|challenger|phantom's counsel)\b/i.test(
      dynamicPool,
    );

  const isTriggeredDynamically = (
    npcName: string,
    subtitle: string,
    isRivalBlock: boolean,
  ): boolean => {
    const cleanName = npcName.trim().toLowerCase();

    if (cleanName && new RegExp(`\\b${escapeRegex(cleanName)}\\b`, "i").test(dynamicPool)) {
      return true;
    }
    if (["brea", "thane", "zrill"].includes(cleanName) && (/\bshiver\b/i.test(dynamicPool) || justRolled20)) {
      return true;
    }
    if (cleanName === "brea" && /\bthane\b/i.test(dynamicPool)) return true;
    if (cleanName === "thane" && /\bbrea\b/i.test(dynamicPool)) return true;

    if (subtitle) {
      const cleanedSubtitle = subtitle
        .toLowerCase()
        .replace(/\b(the|a|an|rival|rare|encounter|campaign|condensed|npc|pod|mate)\b/g, " ")
        .replace(/[^a-z\s-]/g, " ")
        .trim();
      if (
        cleanedSubtitle.length >= 4 &&
        new RegExp(`\\b${escapeRegex(cleanedSubtitle)}\\b`, "i").test(dynamicPool)
      ) {
        return true;
      }
    }

    if (isRivalBlock && (isGenericRivalActive || frozen.bondLevel === 19)) {
      return true;
    }

    return false;
  };

  const blocks = splitApexPluginBlocks(rawText);
  const unlockedBlocks: string[] = [];
  const unlockedNames = new Set<string>();

  for (const block of blocks) {
    const firstLine = block.trimStart().split("\n")[0] ?? "";

    const npcProfileMatch = firstLine.match(
      /\[NPC PROFILE:\s*([^\](:\-]+?)(?:\s*(?:\(([^)]+)\)|[-–—:]\s*([^\]]+)))?\s*\]/i,
    );
    if (npcProfileMatch) {
      const npcName = npcProfileMatch[1].trim().toLowerCase();
      const subtitle = (npcProfileMatch[2] ?? npcProfileMatch[3] ?? "").trim();

      if (primaryApexName && npcName === primaryApexName) continue;
      if (block.trim().length < 250 && !/visual|appearance|scar|hair|tail/i.test(block)) continue;
      if (isNpcPresentInSaveLog(npcName, subtitle, activeSavePool)) continue;

      const isRivalBlock =
        /\brival\b/i.test(subtitle) || /\bthe rival\b/i.test(block.slice(0, 300));

      if (isTriggeredDynamically(npcName, subtitle, isRivalBlock)) {
        unlockedBlocks.push(block.trim());
        unlockedNames.add(npcName);
      }
      continue;
    }

    const voiceMatch = firstLine.match(
      /\[SYSTEM_MODULE:\s*([A-Za-z]+)(?:['’]s)?\s+(?:CONDENSED\s+)?VOICE DIRECTIVE/i,
    );
    if (voiceMatch) {
      const npcName = voiceMatch[1].trim().toLowerCase();
      if (primaryApexName && npcName === primaryApexName) continue;
      if (isNpcPresentInSaveLog(npcName, "", activeSavePool)) continue;

      const isRivalVoice =
        /\bcondensed\b|\bcampaign\b|\brival\b/i.test(firstLine) ||
        /\bthe rival\b/i.test(block.slice(0, 350));

      if (isTriggeredDynamically(npcName, "", isRivalVoice)) {
        unlockedBlocks.push(block.trim());
        unlockedNames.add(npcName);
      }
    }
  }

  if (unlockedNames.size > 0) {
    for (const block of blocks) {
      if (!/\[SYSTEM_MODULE:\s*NPC VOCABULARY/i.test(block)) continue;
      for (const name of unlockedNames) {
        const vocabMatch = block.match(
          new RegExp(
            `(?:^|\\n)(-[ \\t]+\\*\\*${escapeRegex(name)}\\b[^\\n]*(?:\\n[ \\t]+-[^\\n]*)*)`,
            "i",
          ),
        );
        if (vocabMatch) {
          unlockedBlocks.push(`[VOCABULARY BANK ADDENDUM]\n${vocabMatch[1].trim()}`);
        }
      }
    }
  }

  return unlockedBlocks.join("\n\n");
}

// ============================================================================
// GM Q&A OPEN-RULEBOOK HELPER (Full Mode Zone 2 Only)
// ============================================================================

function buildGmQaMissingRulesBundle(
  rawRulesBySlug: Record<string, string>,
  frozen: DayFrozenState,
): string {
  const missing: string[] = [];
  const rawCore = rawRulesBySlug["universal-core-engine"] ?? "";
  const rawAlgae = rawRulesBySlug["medicinal-algae-quick-reference"] ?? "";

  if (rawCore) {
    if (frozen.bondLevel < 18 && !frozen.hasOffspringInSave) {
      const repro = extractMarkdownSection(rawCore, "[SYSTEM_MECHANIC: REPRODUCTION & RAISING CHILDREN]");
      if (repro) missing.push(repro);
    }
    if (frozen.bondLevel < 18 && !frozen.hasOffspringInSave) {
      const fertility = extractMarkdownSection(
        rawCore,
        "[SYSTEM_MECHANIC: FERTILITY WINDOW & OFFSPRING CHECKS]",
      );
      if (fertility) missing.push(fertility);
    }
    const allSeasons = [
      { key: "spring", header: "\\[SPRING:\\s*THE BLOOM\\]" },
      { key: "summer", header: "\\[SUMMER:\\s*THE SURFACE GALES\\]" },
      { key: "fall", header: "\\[FALL:\\s*THE DEEP SHIFT\\]" },
      { key: "winter", header: "\\[WINTER:\\s*THE STILLNESS\\]" },
    ];
    for (const s of allSeasons) {
      if (s.key !== frozen.season) {
        const match = rawCore.match(
          new RegExp(
            `(-\\s*\\*\\*${s.header}\\*\\*[\\s\\S]*?)(?=\\n-\\s*\\*\\*\\[(?:SPRING|SUMMER|FALL|WINTER):|\\n#{1,4}\\s+|$)`,
            "i",
          ),
        );
        if (match) missing.push(match[1].trim());
      }
    }
  }

  if (rawAlgae) {
    if (frozen.bondLevel < 15) {
      const endo = extractMarkdownSection(rawAlgae, "Endocrine & Cognitive Support (Hormonal Regulation)");
      if (endo) missing.push(endo);
    }
    if (!frozen.isMedicCharacter) {
      const cult = extractGraveyardCultivarsOnly(rawAlgae);
      if (cult) missing.push(cult);
    }
  }

  return missing.join("\n\n");
}

// ============================================================================
// SMART MARKDOWN TAG SCANNER (Full Mode + Pro-Lite Tag Cleaner)
// ============================================================================

/**
 * Strips internal pruner tags ([ALWAYS], [SOMETIMES], [GATE: ...]) in Pro-Lite
 * mode while keeping 100% of the rule text intact.
 */
function stripPrunerTagsKeepContent(text: string): string {
  return text
    .replace(/<!--\s*\[\/?GATE(?::[^\]]*)?\]\s*-->/gi, "")
    .replace(/[ \t]*\[\s*(?:ALWAYS|SOMETIMES(?::\s*[^\]]+)?|GATE:\s*[^\]]+)\s*\]/gi, "");
}

function processStaticGatesZone1(text: string, frozen: DayFrozenState): string {
  const gateRegex = /<!--\s*\[GATE:\s*([^\]]+)\]\s*-->([\s\S]*?)<!--\s*\[\/GATE\]\s*-->/gi;
  let result = text.replace(
    gateRegex,
    (_fullMatch, conditionRaw: string, innerContent: string) => {
      const evalResult = evaluateStaticGateCondition(conditionRaw, frozen);
      return evalResult === true ? innerContent : "";
    },
  );

  const headingSectionRegex = /(?:^|\n)(#{1,4}\s+[^\n]+)([\s\S]*?)(?=\n#{1,4}\s+|$)/g;

  result = result.replace(
    headingSectionRegex,
    (fullSection, headingLine: string, bodyText: string) => {
      if (/\[\s*ALWAYS\s*\]/i.test(headingLine)) {
        const cleanHeading = headingLine.replace(/\s*\[\s*ALWAYS\s*\]/gi, "");
        return `\n${cleanHeading}${bodyText}`;
      }

      if (/\[\s*SOMETIMES(?::\s*[^\]]+)?\s*\]/i.test(headingLine)) {
        return "\n";
      }

      const headingGateMatch = headingLine.match(/\[\s*GATE:\s*([^\]]+)\]/i);
      if (headingGateMatch) {
        const evalResult = evaluateStaticGateCondition(headingGateMatch[1], frozen);
        if (evalResult !== true) return "\n";
        const cleanHeading = headingLine.replace(/\s*\[\s*GATE:\s*[^\]]+\]/gi, "");
        return `\n${cleanHeading}${bodyText}`;
      }

      const triggerLineMatch = bodyText.match(
        /-\s*\*\*(?:The\s+)?Trigger[^*]*\*\*([^\n]+)/i,
      );
      if (triggerLineMatch) {
        const triggerLine = triggerLineMatch[1];
        const bondReqMatch = triggerLine.match(
          /\bBond(?:\s+is|\s+reaches)?\s+Level\s+(\d+)\s*(?:\+|or\s+higher)/i,
        );
        if (bondReqMatch && frozen.bondLevel < parseInt(bondReqMatch[1], 10)) {
          return "\n";
        }
        const levelReqMatch = triggerLine.match(
          /\bGlobal\s+Level\s+(\d+)\s*(?:\+|or\s+higher)/i,
        );
        if (levelReqMatch && frozen.globalLevel < parseInt(levelReqMatch[1], 10)) {
          return "\n";
        }
      }

      return fullSection;
    },
  );

  return result;
}

function extractTriggeredSometimesSectionsZone2(
  rawText: string,
  frozen: DayFrozenState,
  twoWayRadar: string,
): string {
  const radarAndSave = `${twoWayRadar}\n${frozen.saveLog}`.toLowerCase();
  const matches: string[] = [];

  const gateRegex = /<!--\s*\[GATE:\s*([^\]]+)\]\s*-->([\s\S]*?)<!--\s*\[\/GATE\]\s*-->/gi;
  let gateMatch: RegExpExecArray | null;
  while ((gateMatch = gateRegex.exec(rawText)) !== null) {
    const cond = gateMatch[1].trim();
    if (evaluateStaticGateCondition(cond, frozen) === null) {
      if (radarAndSave.includes(cond.toLowerCase())) {
        matches.push(gateMatch[2].trim());
      }
    }
  }

  const headingSectionRegex = /(?:^|\n)(#{1,4}\s+[^\n]+)([\s\S]*?)(?=\n#{1,4}\s+|$)/g;
  let secMatch: RegExpExecArray | null;
  while ((secMatch = headingSectionRegex.exec(rawText)) !== null) {
    const headingLine = secMatch[1];
    const bodyText = secMatch[2];

    const sometimesMatch = headingLine.match(/\[\s*SOMETIMES(?::\s*([^\]]+))?\s*\]/i);
    if (sometimesMatch) {
      const rawKeywords = sometimesMatch[1];
      const cleanHeading = headingLine.replace(/\s*\[\s*SOMETIMES(?::\s*[^\]]+)?\s*\]/gi, "");
      const keywords = rawKeywords
        ? rawKeywords.split(",").map((k) => k.trim().toLowerCase()).filter(Boolean)
        : extractKeywordsFromHeading(cleanHeading);

      if (keywords.some((kw) => radarAndSave.includes(kw))) {
        matches.push(`${cleanHeading}${bodyText}`.trim());
      }
      continue;
    }

    const headingGateMatch = headingLine.match(/\[\s*GATE:\s*([^\]]+)\]/i);
    if (headingGateMatch) {
      const cond = headingGateMatch[1].trim();
      if (evaluateStaticGateCondition(cond, frozen) === null && radarAndSave.includes(cond.toLowerCase())) {
        const cleanHeading = headingLine.replace(/\s*\[\s*GATE:\s*[^\]]+\]/gi, "");
        matches.push(`${cleanHeading}${bodyText}`.trim());
      }
    }
  }

  return matches.join("\n\n");
}

function evaluateStaticGateCondition(
  conditionRaw: string,
  frozen: DayFrozenState,
): boolean | null {
  const cond = conditionRaw.trim().toUpperCase();

  const bondMatch = cond.match(/^BOND\s*>=\s*(\d+)$/);
  if (bondMatch) return frozen.bondLevel >= parseInt(bondMatch[1], 10);

  const levelMatch = cond.match(/^LEVEL\s*>=\s*(\d+)$/);
  if (levelMatch) return frozen.globalLevel >= parseInt(levelMatch[1], 10);

  if (["SPRING", "SUMMER", "FALL", "WINTER"].includes(cond)) {
    return frozen.season.toUpperCase() === cond;
  }

  if (cond === "OFFSPRING") return frozen.hasOffspringInSave;

  return null;
}

// ============================================================================
// GENERAL HELPER FUNCTIONS
// ============================================================================

function stripMarkdownSection(text: string, headingTitleSnippet: string): string {
  const escapedTitle = escapeRegex(headingTitleSnippet);
  const headingMatch = text.match(
    new RegExp(`^(#{1,4})\\s+[^\\n]*${escapedTitle}[^\\n]*`, "im"),
  );
  if (!headingMatch) return text;

  const hashCount = headingMatch[1].length;
  const jsSafeSectionRegex = new RegExp(
    `(?:^|\\n)#{${hashCount}}\\s+[^\\n]*${escapedTitle}[^\\n]*[\\s\\S]*?(?=\\n#{1,${hashCount}}\\s+|$)`,
    "i",
  );
  return text.replace(jsSafeSectionRegex, "\n");
}

function extractMarkdownSection(text: string, headingTitleSnippet: string): string {
  const escapedTitle = escapeRegex(headingTitleSnippet);
  const headingMatch = text.match(
    new RegExp(`^(#{1,4})\\s+[^\\n]*${escapedTitle}[^\\n]*`, "im"),
  );
  if (!headingMatch) return "";

  const hashCount = headingMatch[1].length;
  const sectionRegex = new RegExp(
    `(?:^|\\n)(#{${hashCount}}\\s+[^\\n]*${escapedTitle}[^\\n]*[\\s\\S]*?)(?=\\n#{1,${hashCount}}\\s+|$)`,
    "i",
  );
  const match = text.match(sectionRegex);
  return match ? match[1].trim() : "";
}

function stripBulletBlock(text: string, bracketSnippet: string): string {
  const escaped = escapeRegex(bracketSnippet);
  const regex = new RegExp(
    `\\n?[ \\t]*-[ \\t]*\\**${escaped}[\\s\\S]*?(?=\\n[ \\t]*-[ \\t]*(?:\\[LATE-GAME|\\*\\*\\[)|\\n#{1,4}\\s+|$)`,
    "i",
  );
  return text.replace(regex, "\n");
}

function pruneOutOfSeasonWeather(text: string, currentSeason: string): string {
  const allSeasons = [
    { key: "spring", header: "\\[SPRING:\\s*THE BLOOM\\]" },
    { key: "summer", header: "\\[SUMMER:\\s*THE SURFACE GALES\\]" },
    { key: "fall", header: "\\[FALL:\\s*THE DEEP SHIFT\\]" },
    { key: "winter", header: "\\[WINTER:\\s*THE STILLNESS\\]" },
  ];

  let result = text;
  for (const s of allSeasons) {
    if (s.key !== currentSeason) {
      const regex = new RegExp(
        `\\n?-\\s*\\*\\*${s.header}\\*\\*[\\s\\S]*?(?=\\n-\\s*\\*\\*\\[(?:SPRING|SUMMER|FALL|WINTER):|\\n#{1,4}\\s+|$)`,
        "i",
      );
      result = result.replace(regex, "");
    }
  }
  return result;
}

function scrubInactiveApexNames(text: string, activeApexTarget: string): string {
  const target = activeApexTarget.toLowerCase();
  const apexNames = ["Kial", "Malibu", "Ricsa", "Severin", "Ezra", "Idris", "Pilan", "Antuk", "Van"];

  let result = text;
  for (const name of apexNames) {
    if (!target.includes(name.toLowerCase())) {
      const possessiveRegex = new RegExp(`\\b${name}'s\\b`, "g");
      const nameRegex = new RegExp(`\\b${name}\\b`, "g");
      result = result
        .replace(possessiveRegex, "the Primary Mate's")
        .replace(nameRegex, "the Primary Mate");
    }
  }
  return result;
}

function getNumberStat(
  stateValue: unknown,
  saveLog: string,
  saveRegex: RegExp,
  defaultValue: number,
): number {
  if (typeof stateValue === "number" && !Number.isNaN(stateValue)) {
    return stateValue;
  }
  const match = saveLog.match(saveRegex);
  if (match && match[1]) {
    const parsed = parseInt(match[1], 10);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return defaultValue;
}

function detectSeason(
  stateSeason: string | undefined,
  saveLog: string,
): "spring" | "summer" | "fall" | "winter" {
  const combined = `${stateSeason ?? ""} ${saveLog}`.toLowerCase();
  const dateMatch = combined.match(/\b(spring|summer|fall|autumn|winter)\s*,\s*day\s*\d+/i);
  const word = dateMatch ? dateMatch[1].toLowerCase() : combined;

  if (word.includes("winter")) return "winter";
  if (word.includes("fall") || word.includes("autumn")) return "fall";
  if (word.includes("summer")) return "summer";
  return "spring";
}

function extractActiveNpcStateLines(saveLog: string): string {
  if (!saveLog) return "";
  const lines = saveLog.split("\n");
  const activeLines: string[] = [];

  for (const line of lines) {
    if (
      /\*\*(?:Current Location|Current NPC Location|Secondary NPCs|Active Quests|Shiver Status|Triad Surrogate|Companions?|Pod Members?)[^*]*\*\*/i.test(
        line,
      )
    ) {
      if (!/:\s*(?:not present|absent|none|n\/a)\b/i.test(line)) {
        activeLines.push(line);
      }
    }
  }
  return activeLines.join("\n");
}

function extractKeywordsFromHeading(headingLine: string): string[] {
  const stopWords = new Set([
    "system", "mechanic", "module", "override", "rule", "lore", "directive",
    "protocol", "table", "event", "section", "with", "from", "that", "this",
  ]);
  return headingLine
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length >= 4 && !stopWords.has(word));
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}