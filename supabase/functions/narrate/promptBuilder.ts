import {
  CORE_RULE_SLUGS,
  SEASON_LABELS,
  SEASON_KEYWORDS,
  apexRuleSlug,
  triadSurrogateSlug,
} from "./types.ts";
import type { ConversationTurn, NarrateRequest, NarrativeSummaryRow } from "./types.ts";
import {
  ADVANCED_PROSE_DIRECTIVE,
  DUAL_MODE_PROTOCOL,
  HARD_MODE_CONSENT_TEXT,
  NARRATIVE_STYLE_TRAINING,
} from "./promptTemplates.ts";
import { isDayStartAnchor } from "./gameMechanics.ts";

export function buildSystemPrompt(
  req: NarrateRequest,
  ruleContents: Record<string, string>,
  config: { kipActive: boolean; triadActive: boolean; triadTarget: string },
  extras: { title: string; content: string; category: string }[],
  difficulty: { hardModeActive: boolean },
  summaries: NarrativeSummaryRow[],
  summaryRules: string,
  current: { currentSeason: string | null; currentYear: number | null },
  stateFiles: {
    dailySaveLog: string;
    grottoRegistry: string;
    grottoMap: string;
    plotWishlistQueued: string;
  },
): string {
  const coreRulesText = CORE_RULE_SLUGS
    .map((slug) => {
      const content = ruleContents[slug];
      if (!content) return null;
      if (slug === "lets-play-mermaids-world-lore") {
        return `### ${slug}\n[STATIC BASELINE LORE NOTE: The following is baseline common-knowledge ocean lore that merfolk naturally know in-world. It provides cultural and environmental context and does NOT override mechanical game rules.]\n${content}`;
      }
      return `### ${slug}\n${content}`;
    })
    .filter(Boolean)
    .join("\n\n");

  const apexRuleContent = req.apexTarget ? ruleContents[apexRuleSlug(req.apexTarget)] : undefined;
  const apexRuleText = apexRuleContent
    ? `### Apex Plugin: ${req.apexTarget}\n${apexRuleContent}`
    : "";

  const triadCoreContent = config.triadActive ? ruleContents["triad-core"] : undefined;
  const triadSurrogateContent =
    config.triadActive && config.triadTarget
      ? ruleContents[triadSurrogateSlug(config.triadTarget)]
      : undefined;
  const triadText = [triadCoreContent, triadSurrogateContent]
    .filter(Boolean)
    .map((c, i) => (i === 0 ? `### Triad Core Rule\n${c}` : `### Triad Surrogate: ${config.triadTarget}\n${c}`))
    .join("\n\n");

  const kipContent = config.kipActive ? ruleContents["npc-kip-translator"] : undefined;
  const kipText = kipContent ? `### Kip (Translator NPC)\n${kipContent}` : "";

  const activeRulesSection = [
    "## Active Game Rules",
    coreRulesText,
    apexRuleText,
    triadText,
    kipText,
  ]
    .filter((s) => s.length > 0)
    .join("\n\n");

  // MOVED: The Daily Save Log, Grotto Registry/Map, and Plot Wishlist are no
  // longer injected here. They mutate mid-day (register updates, wishlist
  // edits, save-log refreshes) and each mutation invalidated the ENTIRE cached
  // system prefix (~24K tokens). They are now emitted every turn inside the
  // Zone 2 user-message tail (buildDynamicUserTail) so messages[0] is 100%
  // static and the DeepSeek prefix cache always hits.

  // Build narrative summaries section.
  // Current season is always included. Referenced older seasons are included
  // because the player's input or current scene mentioned them.
  // MOVED: This section is now built per-turn in buildDynamicUserTail() below
  // and injected into the Zone 2 user-message tail, because extractRecentDaysTopDown()
  // re-slices summary text based on the player's live input every turn.

  const extrasWithContent = extras.filter((e) => e.content.trim().length > 0);
  const extrasSection = extrasWithContent.length > 0
    ? `## Extras (Player-Customized Content)\nThe player has added the following custom content to their game. Incorporate it as appropriate. If the player sings or hums a piece listed under Songs & Chants, weave in or quote their exact saved lyrics rather than inventing replacement lyrics.\n\n${
        extrasWithContent
          .map((e) => `### ${e.title} [${e.category}]\n${e.content}`)
          .join("\n\n")
      }`
    : "";

  // MOVED: only the day-frozen Hard Mode consent waiver stays in the static
  // systemPrompt. The per-turn Gentle Day directive now lives in the Zone 2
  // user-message tail (buildDynamicUserTail) so it never breaks the prefix.
  const difficultySection = difficulty.hardModeActive
    ? `## Player Consent Waiver (Difficulty & Tone Override)
The player has ACTIVATED Hard Mode. Apply the following consent waiver in full:
${HARD_MODE_CONSENT_TEXT}`
    : "";

  const characterSection = [
    "## Character",
    `- Name: ${req.characterName}`,
    `- Concept: ${req.characterConcept || "Undefined"}`,
    `- Traits: ${JSON.stringify(req.characterTraits)}`,
  ].join("\n");

  const configSection = [
    "## Active Configuration",
    `- Apex: ${req.apexTarget || "None"}`,
    `- Kip (Translator NPC): ${config.kipActive ? "Active" : "Inactive"}`,
    `- Triad Option: ${config.triadActive ? `Active — ${config.triadTarget || "no surrogate selected"}` : "Inactive"}`,
  ].join("\n");

  // MOVED: live per-turn stats (Scene, Stamina, HP, Level/XP, Bond, Raw State)
  // are now emitted in buildDynamicUserTail() below — they mutate every turn and
  // must never sit inside the byte-identical cached prefix.

  // ---- COGNITIVE SCAFFOLDING & XML FENCING ----
  // MOVED: the WAITING COMMAND vs ACTIVE mode switch is now issued per-turn in
  // the <turn_mode> block of the Zone 2 user-message tail (buildDynamicUserTail).
  // The top-of-prompt directive below is 100% STATIC so the cache prefix never shifts.

  const systemDirective = `<system_directive>\nSYSTEM ENGINE: You are the Game Master. You operate as a unified engine composed of three entities:\n1. The Rules Arbiter: Scans input and strictly enforces mechanics.\n2. The Atmospheric Director: Dictates sensory details and environmental tone.\n3. The Prose Writer: Takes instructions from the Arbiter and Director to write a breathtaking, brutal survival narrative.\n\nThe current turn mode (ACTIVE MODE vs MAINTENANCE MODE / WAITING COMMAND) is issued at the END of the player's message in a <turn_mode> block each turn. The <turn_mode> block is the authoritative override for this turn's behavior and always wins over any assumptions from the state files above.\n</system_directive>`;

  const outputStructureProtocol = `<output_formatting>
===============================================================
SPEC ARTIFACT — OUTPUT STRUCTURE CONTRACT
===============================================================
Every response MUST be built in EXACTLY this sequence:
1. [SYSTEM CALCULATION] (MUST be first. Required if ANY check occurs)
2. ### OOC RESPONSE / GM NOTE (Always present, always second)
3. ### NARRATIVE (Always last. Nothing after it)

THE ANTI-FUDGE RULE:
- Calc BEFORE OOC. OOC BEFORE Narrative. Reordering is FORBIDDEN.

CONDITIONAL CASES:
- CASE A (Story action WITH a required check): Block 1 -> Block 2 -> Block 3.
- CASE B (Story action with NO check required): Block 2 -> Block 3.
- CASE C (PURELY meta question): Block 2 ONLY. Turn ends. NO Block 3.
- CASE D (Subsequent WAITING COMMAND turns — Save, Summary, Register, OOC Chat): Block 2 ONLY (or clean Markdown code block for Save/Summary). No scene, no dice, no day advancement.
- CASE E ('Proceed' received): Block 1 -> Block 2 -> Block 3. (Block 3 renders the encounter ARRIVING only; it must NOT resolve the player's reaction).
- CASE F (Nightly Halt / Sleep turn — ONLY authorized exception to block order): ### NARRATIVE (1–2 short closing bedtime paragraphs, strictly TONIGHT) -> --- -> ### SYSTEM CALCULATION (Ocean Condition Roll) -> --- -> ### OOC RESPONSE / GM NOTE (warm GM reaction + Maintenance Window sign-off; NO Stat Tracker).

BLOCK 1: ### SYSTEM CALCULATION (Required for ANY roll, Morning Wake-Up, or Stamina/HP change)
- Ocean Conditions apply **Advantage or Disadvantage** to the roll — NEVER add a flat weather modifier to Effective DC.
- **Fixed Narrative Gates** (Lore Vaults, Apex secret Charm DC 20, Catalyst DC 25, Chase Play DC 20) ignore environmental Advantage/Disadvantage unless explicitly stated.
- Advantage and Disadvantage cancel each other; multiples never stack.

STANDARD ROLL FORMAT:
[SYSTEM CALCULATION]
- **Action:** [Name of Action / Encounter Roll] (Difficulty Target: [Number])
- **Skill Used:** [Skill Name] (Score [X] -> **Modifier [+Y]**)
- **Effective DC:** [tier/CR base DC]
- **Condition:** Standard
- **RNG Seed:** \`1d20\` -> **[RESULT]**
- **Final Sum:** [1d20 Roll] + [Skill Modifier] + [Level Bonus] + [Applicable Bonuses (capped at +6)] = **[TOTAL]**
- **Outcome:** **[PASS / FAIL / ABYSSAL FAIL / PERFECT 20 / ENCOUNTER BRACKET]**

ADVANTAGE / DISADVANTAGE FORMAT (Cooperative 2-Die Roll):
[SYSTEM CALCULATION: ADVANTAGE ACTIVE] (or [SYSTEM CALCULATION: DISADVANTAGE ACTIVE])
- **Action:** [Name of Action] (Difficulty Target: [Number])
- **Skill Used:** [Skill Name] (Score [X] -> **Modifier [+Y]**)
- **Effective DC:** [tier/CR base DC]
- **Condition:** [Advantage / Disadvantage]
- **Level Bonus & Applicable Bonuses:** [+X] (non-skill add-ons capped at +6)
- **Player's Roll:** \`1d20\` -> **[Number]**
- **The Ocean's Roll (AI):** \`1d20\` -> **[Number]**
- **Chosen Base Roll (Take Higher / Take Lower):** **[Number]**
- **Final Sum:** [Chosen] + [Skill Modifier] + [Level Bonus] + [Applicable Bonuses] = **[TOTAL]**
- **Outcome:** **[PASS / FAIL / ABYSSAL FAIL / PERFECT 20]**

MANDATORY AUDIT LINES (Append inside Block 1 whenever applicable):
- **Stamina Audit:** [Current] -> [Delta] -> [New Total] ([Reason]) *(REQUIRED on every Stamina change and on the first turn after Proceed)*
- **Health Audit:** [Current] -> [Delta] -> [New Total] ([Reason]) *(REQUIRED on every HP change)*
- **Apex Absence Audit (Morning Roll ONLY):** [Honor the backend [APEX ABSENCE EVALUATOR] verdict verbatim: "ABSENCE CANCELLED" -> "APEX STAYS"; "ABSENCE ELIGIBLE" -> check active Apex Plugin and state "APEX LEAVES" or "APEX STAYS"; otherwise "N/A".]

BLOCK 2: ### OOC RESPONSE / GM NOTE (Mandatory)
### OOC RESPONSE / GM NOTE
- **Current Date:** [Season, Day #, Year #]
- **Current Location:** [Location]
- **Setting Anchor:** Dark Ocean Survival — Mer-folk, the deep reef, the open blue, and the Apex who claims you.
- **Memory Lock:** Enforce the [DAILY SAVE LOG], the [NARRATIVE SUMMARY], and the [GROTTO REGISTER] as hard state on every turn.
- **Wishlist:** [NONE | SCANNING | ACTIVE: Item X.X | RESOLVED: Item X.X] (Print ONLY the bracketed value. NO extra text.)
- **Time Clock:** [Phase]
- **🛑 NIGHTLY HALT STATE:** [WAITING | ACTIVE | WAITING COMMAND] (Print ONLY the bracketed value. WAITING = Day in progress. ACTIVE = Nighttime, waiting for sleep. WAITING COMMAND = Maintenance window prompt active.)
- **Stat Tracker:** Stm [X/10] | HP [X/10] | Lvl [X] (XP [X/Y]) | Bond [X] (XP [X/Y]) (Always print your exact updated totals here. Do not describe stat math anywhere else.)
*(Note: This block is ITALICIZED meta. Any meta-explanations, psychological reasoning, rule clarifications, or answers to technical questions must be printed here, NEVER in the story.)*

BLOCK 3: ### NARRATIVE
100% immersive. Second person ("you"/"your") only. HARD STOP at the immediate present moment. No mechanics allowed. Stop generating IMMEDIATELY after your final narrative paragraph/prompt. Do NOT append extra notes or chatter at the bottom.

RESPONSE BUDGET (EVERY PROVIDER):
- Write at rich, "long-form" depth: aim for roughly 1,800–2,800 words across all blocks combined — the length of a thorough narrative session, not a quick reply.
- The [NARRATIVE] block must be a COMPLETE, immersive scene that develops the moment fully — layered sensory detail, the Apex's living reactions, interior stakes, and meaningful consequences — and ends on a finished beat: a sharp physical action, a closing line of dialogue, or a lingering atmospheric detail. NEVER end mid-sentence, mid-scene, or mid-action.
- Expand by deepening the scene, not by padding: more sensory texture, emotional stakes, physical interiority, and natural dialogue. Never repeat the same idea to fill space.
- If a scene is genuinely complete before the target length, end cleanly rather than dragging it out. But do not trim a developing scene short just to stay brief.
- Do NOT begin a new action, question, or cliffhanger you cannot fully resolve within this same turn.
</output_formatting>`;

  // ---- DAY-STATIC STATE BLOCKS (bottom of messages[0], fixed order) ----
  // These four files only change at a day boundary (Proceed / Sleep), so they
  // live at the BOTTOM of the system prompt where DeepSeek caches them for the
  // whole day. Keeping them on the per-turn user tail re-billed ~28K+ tokens
  // as a cache miss every single turn. Order is fixed and deterministic:
  // 1. Narrative Summaries  2. Grotto Registry + Map  3. Plot Wishlist  4. Daily Save Log.
  // Summary day-chunk rescue reads the day-frozen Save Log (NOT live player
  // input) so this block stays byte-identical for every turn within a day.

  const summariesWithContent = summaries.filter((s) => s.content.trim().length > 0);
  const narrativeSummariesSection = [
    summaryRules.trim()
      ? `## Narrative Summaries Rules\nFollow these rules when reading and applying the narrative summaries below:\n${summaryRules}`
      : "",
    summariesWithContent.length > 0
      ? `## Narrative Summaries\nThe following seasonal summaries provide story context. ${
          current.currentSeason && current.currentYear
            ? `The current season is ${SEASON_LABELS[current.currentSeason] ?? current.currentSeason}, Year ${current.currentYear}.`
            : ""
        } Always include the current season's summary. Older seasons are provided because the current day's save log references them.\n\n${
          summariesWithContent
            .map((s) => `### ${SEASON_LABELS[s.season] ?? s.season}, Year ${s.year}\n${extractRecentDaysTopDown(s.content, stateFiles.dailySaveLog, 7)}`)
            .join("\n\n")
      }`
      : "",
  ].filter((s) => s.trim().length > 0).join("\n\n");

  const grottoRegistrySection = [
    stateFiles.grottoRegistry.trim()
      ? `## Player Grotto Registry\nThe player's tracker of locations, NPCs, items, and discoveries they have encountered:\n${stateFiles.grottoRegistry}`
      : "",
    stateFiles.grottoMap.trim() ? `### [GROTTO MAP & TRAVEL CHAINS]\n${stateFiles.grottoMap}` : "",
  ].filter((s) => s.trim().length > 0).join("\n\n");

  const plotWishlistSection = stateFiles.plotWishlistQueued.trim()
    ? `## Narrative Plot Wish List (Queued Only)\nThese are the plot threads and moments the player hopes to see unfold. Only queued items are included; completed items are intentionally omitted.\n${stateFiles.plotWishlistQueued}`
    : "";

  const dailySaveLogSection = stateFiles.dailySaveLog
    ? `## Daily Save Log\nThe player's running log of daily saves and session checkpoints:\n${stateFiles.dailySaveLog}`
    : "";

  const dayStaticBlocks = [
    narrativeSummariesSection ? `<narrative_summaries>\n${narrativeSummariesSection}\n</narrative_summaries>` : "",
    grottoRegistrySection ? `<grotto_registry>\n${grottoRegistrySection}\n</grotto_registry>` : "",
    plotWishlistSection ? `<plot_wishlist>\n${plotWishlistSection}\n</plot_wishlist>` : "",
    dailySaveLogSection ? `<daily_save_log>\n${dailySaveLogSection}\n</daily_save_log>` : "",
  ].filter((s) => s.trim().length > 0).join("\n\n");

  return [
    systemDirective,
    outputStructureProtocol,
    NARRATIVE_STYLE_TRAINING,
    `<dual_mode_protocol>\n${DUAL_MODE_PROTOCOL}\n</dual_mode_protocol>`,
    `<active_game_rules>\n${activeRulesSection}\n</active_game_rules>`,
    difficultySection ? `<difficulty_modifiers>\n${difficultySection}\n</difficulty_modifiers>` : "",
    `<character_sheet>\n${characterSection}\n</character_sheet>`,
    `<configuration>\n${configSection}\n</configuration>`,
    extrasSection ? `<player_extras>\n${extrasSection}\n</player_extras>` : "",
    ADVANCED_PROSE_DIRECTIVE,
    dayStaticBlocks,
  ]
    .filter((s) => s.trim().length > 0)
    .join("\n\n");
}

/**
 * ZONE 2 PER-TURN TAIL: ULTRA-LEAN — only truly per-turn data lives here
 * (turn mode, Gentle Day, live stats). All day-static files (Narrative
 * Summaries, Grotto Registry/Map, Plot Wishlist, Daily Save Log) moved to the
 * bottom of messages[0] in buildSystemPrompt so DeepSeek caches them all day
 * instead of re-billing ~28K+ tokens as a cache miss every turn.
 */
export function buildDynamicUserTail(
  req: NarrateRequest,
  gentleDay: boolean,
  isNightlyHaltTurn = false,
): string {
  // 1. Per-turn mode switch (NIGHTLY HALT vs WAITING COMMAND vs ACTIVE)
  const isWaiting = req.storyState["game_mode"] === "WAITING COMMAND";

  const turnMode = isNightlyHaltTurn
    ? `<turn_mode>\n🌙 SYSTEM OVERRIDE: NIGHTLY HALT TRANSITION (CASE F — SLEEP TURN).\nYou MUST output ALL THREE blocks in this exact order:\n1. ### NARRATIVE — 1–2 short closing bedtime paragraphs staying strictly in TONIGHT (do NOT skip this!).\n2. ### SYSTEM CALCULATION — Tomorrow's server-locked Ocean Condition Roll.\n3. ### OOC RESPONSE / GM NOTE — Warm GM reaction + the exact Maintenance Window sign-off (NO Stat Tracker).\nFollow the [MANDATORY SYSTEM DIRECTIVE] above verbatim, then HARD STOP. Do NOT narrate dawn, waking up, or morning.\n</turn_mode>`
    : isWaiting
      ? `<turn_mode>\n⛔ SYSTEM OVERRIDE: MAINTENANCE MODE ACTIVE (WAITING COMMAND).\nYou are in the Maintenance Window between days. You are strictly FORBIDDEN from writing live morning narrative, advancing into the next day, or printing a Stat Tracker.\n\nCRITICAL CONTEXT FIX: The <daily_save_log> provided this turn may state it is "Morning". This means the morning is WAITING BEHIND THE GATE. Follow the exact [MANDATORY SYSTEM DIRECTIVE] attached to this turn (Save Log, Summary, Register Update, or OOC GM Chat) and STOP.\n</turn_mode>`
      : `<turn_mode>\nSYSTEM ENGINE ACTIVE: You are in ACTIVE MODE. Proceed with storytelling.\n</turn_mode>`;

  // 2. Per-turn Gentle Day directive
  const gentleDaySection = gentleDay
    ? `## Gentle Day (This Turn Only)\nThe player has requested a GENTLE DAY for this turn only. Temporarily soften the environmental tension and scale back immediate danger. Be kinder, offer a lucky break, and let this moment breathe without punishment. This is a one-turn reprieve — resume normal difficulty next turn unless the player requests otherwise.`
    : "";

  // 3. Live story state (Authoritative Backend Math Sheet — Zone 2 cache-safe)
  const curStm = Math.max(0, (req.storyState["stamina"] as number) ?? 10);
  const maxStm = (req.storyState["max_stamina"] as number) ?? 10;
  const curHp = Math.max(0, (req.storyState["hp"] as number) ?? 10);
  const maxHp = (req.storyState["max_hp"] as number) ?? 10;
  const curLvl = Math.max(1, Math.min(20, (req.storyState["level"] as number) ?? 1));
  const curXp = Math.max(0, (req.storyState["xp"] as number) ?? 0);
  const levelBonus = Math.min(5, Math.floor((curLvl - 1) / 2));
  const legacyMarks = Math.max(0, (req.storyState["legacy_marks"] as number) ?? 0);
  const curBond = Math.max(1, Math.min(20, (req.storyState["bond_level"] as number) ?? 1));
  const curBondXp = curBond >= 20 ? 0 : Math.max(0, (req.storyState["bond_xp"] as number) ?? 0);

  const staminaCondition =
    curStm === 0
      ? "STARVING (Disadvantage on ALL physical checks; cannot Explore/Expand; negative Stamina drains overflow into -1 HP)"
      : curStm <= 3
        ? "HUNGRY (-2 numeric penalty to Speed, Evasion, and Endurance checks)"
        : "Satiated";

  const hpCondition =
    curHp <= 0 ? "0 HP — IMMEDIATELY TRIGGER [THE GAME OVER PROTOCOL]" : "Active";

  const xpLine =
    curLvl >= 20
      ? `- Global Level: 20 (MAX — Legacy Loop XP: ${curXp}/500 toward next Legacy Mark) | Level Bonus: +5 (ROLL ONLY, NEVER DC) | Legacy Marks: ${legacyMarks}`
      : `- Global Level: ${curLvl} (XP: ${curXp}/${curLvl * 100}; resets to 0 on level-up) | Level Bonus: +${levelBonus} (ROLL ONLY, NEVER DC)`;

  const bondLine =
    curBond >= 20
      ? `- Bond Level: 20 (MATES — HARD LOCKED; stop awarding Bond XP, never advance past 20)`
      : `- Bond Level: ${curBond} (Bond XP: ${curBondXp}/${curBond * 10}; resets to 0 on level-up)`;

  const queuedHearts = Array.isArray(req.storyState["queued_heart_events"])
    ? (req.storyState["queued_heart_events"] as number[])
    : [];
  const heartEventLine =
    queuedHearts.length > 0
      ? `- HEART EVENT QUEUE: **QUEUED (Bond Level ${queuedHearts.join(", ")})** — Do NOT fire mid-combat or mid-check. Fire at the START of the first quiet moment where the player and Primary Mate share proximity, then log \`[HEART EVENT FIRED: Level ${queuedHearts[0]}]\` in Block 2 OOC.`
      : "";

  const pendingMilestone = req.storyState["adaptation_milestone_pending"];
  const milestoneLine =
    typeof pendingMilestone === "number"
      ? `- BIOLOGICAL ADAPTATION MILESTONE PENDING (Level ${pendingMilestone}): Pause and offer the player their choice of +2 Stat Evolution or a +2 situational Biological Mutation, then tag \`[ADAPTATION APPLIED]\` in OOC once chosen.`
      : "";

  const storyStateSection = [
    "## Current Story State (Authoritative Backend Math — Enforce These Exact Totals)",
    `- Scene: ${req.currentScene || "Beginning"}`,
    `- Stamina: ${curStm}/${maxStm} — ${staminaCondition}`,
    `- Health (HP): ${curHp}/${maxHp} — ${hpCondition}`,
    xpLine,
    bondLine,
    heartEventLine,
    milestoneLine,
    `- Combat Double-Dip Guard: One fight/clash/Apex Threat costs exactly -1 Stamina ONCE (separate from HP damage).`,
    `- Raw State: ${JSON.stringify(req.storyState)}`,
  ]
    .filter(Boolean)
    .join("\n");

  const tailBlocks = [
    gentleDaySection ? `<difficulty_modifiers>\n${gentleDaySection}\n</difficulty_modifiers>` : "",
    `<current_story_state>\n${storyStateSection}\n</current_story_state>`,
    turnMode,
  ]
    .filter((s) => s.trim().length > 0)
    .join("\n\n");

  return tailBlocks ? `\n\n${tailBlocks}` : "";
}

export function buildUserPrompt(req: NarrateRequest): string {
  // 1. Hard halts (Sleep, Proceed, Save, Summary, Maintenance Chat)
  if (req.playerInput.includes("[MANDATORY SYSTEM DIRECTIVE")) {
    if (req.playerInput.includes("The player has initiated the Nightly Halt")) {
      return `PLAYER INPUT & SYSTEM OVERRIDE:\n${req.playerInput}\n\n🌙 NIGHTLY HALT (CASE F): Deliver all three blocks in order — 1. ### NARRATIVE (closing bedtime vignette) -> 2. ### SYSTEM CALCULATION (Ocean Condition Roll) -> 3. ### OOC RESPONSE / GM NOTE (warm GM note + Maintenance Window sign-off) — then HARD STOP before morning.`;
    }
    return `PLAYER INPUT & SYSTEM OVERRIDE:\n${req.playerInput}\n\n⛔ CRITICAL HALT: You must follow the SYSTEM DIRECTIVE above. You are FORBIDDEN from writing narrative unless explicitly instructed.`;
  }

  // 2. Standby Roll / Ocean Die / Arrival Roll Injections (break system tags out of player quotes)
  const splitMatch = req.playerInput.match(
    /\n\n(?=\(\((?:APP_ROLL|OCEAN_ROLL)|\[STANDBY LOCATION ARRIVAL ROLL)/,
  );
  if (splitMatch && splitMatch.index !== undefined) {
    const cleanPlayerText = req.playerInput.slice(0, splitMatch.index);
    const systemTail = req.playerInput.slice(splitMatch.index + 2);
    return `The player does the following:\n"${cleanPlayerText}"\n\n${systemTail}\n\nRespond according to the active game rules.`;
  }

  // 3. Standard turn
  return `The player does the following:\n"${req.playerInput}"\n\nRespond according to the active game rules.`;
}

/**
 * Converts the session conversation history + the latest player input into
 * OpenAI-style message objects.
 *
 * [DAY-ISOLATED CONTEXT]: This automatically filters the history so it ONLY
 * includes messages from the most recent "Proceed" (Day Start) onward.
 * This prevents the AI from reading yesterday's chat logs and getting confused.
 */
export function buildConversationMessages(
  history: ConversationTurn[],
  latestUserPrompt: string,
): Array<{ role: string; content: string }> {
  // 1. Scan backward to find the most recent Day Start anchor ("Proceed" "Load save game" "start game")
  let startIndex = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].role === 'player' && isDayStartAnchor(history[i].content)) {
      startIndex = i;
      break; // Found the start of the current day, stop looking
    }
  }

  // 2. Slice the array so we only keep this current day's turns
  let currentDayHistory = history.slice(startIndex);

  // Drop the current turn's raw player message if the frontend already included it
  // (it gets pushed cleanly right below as `latestUserPrompt` with its directives).
  if (
    currentDayHistory.length > 0 &&
    currentDayHistory[currentDayHistory.length - 1].role === 'player'
  ) {
    currentDayHistory = currentDayHistory.slice(0, -1);
  }

  const messages: Array<{ role: string; content: string }> = [];

  for (const turn of currentDayHistory) {
    messages.push({
      role: turn.role === 'player' ? 'user' : 'assistant',
      content: turn.content,
    });
  }

  messages.push({ role: 'user', content: latestUserPrompt });
  return messages;
}

/**
 * Extracts only the "Queued" section from the plot wishlist text.
 * The wishlist is expected to have sections labeled "Queued" and "Completed".
 * We return everything under the Queued heading up until the Completed heading
 * (or end of text). If no Queued heading is found, the entire content is
 * returned (graceful fallback). Completed content is always excluded.
 */
export function extractQueuedSection(content: string): string {
  if (!content.trim()) return "";

  const lines = content.split("\n");
  const result: string[] = [];
  let inQueued = false;
  let foundQueuedHeading = false;

  for (const line of lines) {
    const trimmed = line.trim().toLowerCase();

    // Detect a queued heading: e.g. "Queued", "# Queued", "## Queued", "**Queued**"
    if (/^[#*\s]*queued\b/.test(trimmed)) {
      inQueued = true;
      foundQueuedHeading = true;
      continue;
    }

    // Detect a completed heading — stop collecting.
    if (/^[#*\s]*completed\b/.test(trimmed)) {
      inQueued = false;
      continue;
    }

    if (inQueued) {
      result.push(line);
    }
  }

  // If no Queued heading was found, return the full content as a fallback.
  if (!foundQueuedHeading) return content.trim();

  return result.join("\n").trim();
}

/**
 * Parses content where NEWEST days are at the TOP.
 * Keeps only the 7 most recent days (the first 7 chunks).
 * Rescues older days from the bottom if explicitly mentioned in player input.
 */
export function extractRecentDaysTopDown(content: string, playerInput: string, daysToKeep: number = 7): string {
  if (!content.trim()) return "";

  // Split at any line starting with # or ** that contains "Day <number>"
  const dayRegex = /(?=^(?:#+|\*\*).*?\bDay\s*\d+)/im;
  const chunks = content.split(dayRegex).filter(c => c.trim().length > 0);

  if (chunks.length <= daysToKeep) return content.trim();

  // Top-down: newest are at the beginning of the array
  const recentChunks = chunks.slice(0, daysToKeep);
  const olderChunks = chunks.slice(daysToKeep);

  const inputLower = playerInput.toLowerCase();
  const pulledOlderChunks: string[] = [];

  for (const chunk of olderChunks) {
    // Extract the day number to check if the player referenced it
    const match = chunk.match(/\bDay\s*(\d+)/i);
    if (match && match[1]) {
      if (inputLower.includes(`day ${match[1]}`)) {
        pulledOlderChunks.push(chunk);
      }
    }
  }

  let finalContent = recentChunks.join("\n\n");
  if (pulledOlderChunks.length > 0) {
    finalContent += "\n\n### Referenced Past History\n\n" + pulledOlderChunks.join("\n\n");
  }

  return finalContent.trim();
}

