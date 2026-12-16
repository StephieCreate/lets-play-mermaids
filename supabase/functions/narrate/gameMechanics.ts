// [BOLT WIRING / FRIDAY DEPLOY: Deploy updated supabase/functions/narrate Edge Function to your new Supabase project]
import type { NarrateRequest, TimePacingState } from "./types.ts";

export const isSummaryRequest = (text: string) => {
  const lower = text.trim().toLowerCase();
  return lower.includes("let's get a summary") || lower.includes("get a summary") ||
    lower.includes("daily summary") || lower.includes("summarize today") ||
    lower.includes("narrative summary") || lower.includes("summary of the day") ||
    lower.includes("summary for today") || lower.includes("summarize this day") ||
    lower.includes("summary please") || lower.includes("give me a summary") ||
    lower.includes("can i get a summary") || lower.includes("can we get a summary") ||
    lower.includes("give a summary") || lower.includes("summarize the day") ||
    lower.includes("summarize our day") ||
    /^(?:can\s+(?:you|we)\s+)?(?:get|give|make|provide)\s+(?:me\s+|us\s+)?(?:a\s+)?summary\b/i.test(lower) ||
    /\b(?:give|get|provide|generate|write)\s+(?:me\s+|us\s+)?(?:a\s+)?(?:daily\s+|narrative\s+)?summary\b/i.test(lower) ||
    /^summary\b/i.test(lower);
};

export const isSaveRequest = (text: string) => {
  const lower = text.trim().toLowerCase();
  return lower.includes("let's save my progress") || lower.includes("save my progress") ||
    lower.includes("save progress") || lower.includes("daily save log") ||
    lower.includes("update save log") || lower.includes("update the save log") ||
    lower.includes("save log") ||
    /^(?:can\s+(?:you|we)\s+)?(?:save\s+progress|update\s+save\s+log|daily\s+save\s+log)\b/i.test(lower);
};

export const isDayStartAnchor = (text: string) => {
  const lower = text.trim().toLowerCase();
  return lower === "proceed" || lower.startsWith("proceed ") || lower.startsWith("proceed.") ||
    lower.startsWith("proceed!") || lower.startsWith("proceed:") ||
    lower.includes("proceed to morning") || lower.includes("proceed with morning") ||
    lower.includes("proceed to next day") || lower.startsWith("load save game") ||
    lower.startsWith("load save") || lower.startsWith("load game") ||
    lower.startsWith("resume game") || lower.startsWith("resume from save") ||
    lower.includes("load save game") || lower.includes("load save") ||
    lower.startsWith("start game") || lower.startsWith("start the game") ||
    lower.startsWith("begin game") || lower.startsWith("begin the game") ||
    lower.startsWith("let's play") || lower.startsWith("lets play") || lower === "start" ||
    lower.includes("start game") || lower.includes("start the game") || lower.includes("begin game");
};

// === [SEARCH: BEDTIME / NIGHTLY HALT DETECTOR] ===
export const isNightlyHalt = (text: string) => {
  // const (locked e/e Chestnut): cleaned lowercase copy of what the player typed
  const lower = text.trim().toLowerCase();

  // Negation Guard: stops accidental triggers if the player is still awake
  const isNotSleepingYet =
    /\b(before\s+i\s+(?:go\s+to\s+)?sleep|too\s+\w+\s+to\s+(?:go\s+to\s+)?sleep|can'?t\s+(?:go\s+to\s+)?sleep|unable\s+to\s+sleep|won'?t\s+(?:go\s+to\s+)?sleep|not\s+(?:ready\s+to\s+|going\s+to\s+)?sleep|don'?t\s+want\s+to\s+sleep)\b/i.test(
      lower,
    );

  if (isNotSleepingYet) return false;

  return (
    lower === "i go to sleep" ||
    lower.startsWith("i go to sleep") ||
    lower.startsWith("let's go to sleep") ||
    lower.startsWith("lets go to sleep") ||
    lower.startsWith("we go to sleep") ||
    lower.startsWith("go to sleep") ||
    lower.startsWith("retire for the night") ||
    lower.startsWith("bed down for the night") ||
    lower.includes("i go to sleep") ||
    lower.includes("go to sleep") ||
    lower.includes("sleep for the night") ||
    lower.includes("retire for the night") ||
    lower.includes("bed down for the night") ||
    lower.includes("make camp and sleep") ||
    lower.includes("set up camp and sleep") ||
    lower.includes("curl up to sleep") ||
    lower.includes("drift off to sleep") ||
    lower.includes("fall asleep for the night") ||
    lower.includes("settle in to sleep") ||
    lower.includes("turn in for the night") ||
    lower.includes("close my eyes and sleep") ||
    /\b(?:i|we)\b[^.!?\n]{0,40}\b(?:fall\s+asleep|drift\s+off|go\s+(?:ahead\s+and\s+)?(?:to\s+)?sleep)\b/i.test(lower)
  );
};

/**
 * Backend Time Clock Telemetry for the 6-phase ladder:
 * Morning -> Late Morning -> Noon -> Afternoon -> Evening -> Night (~35 turns/day)
 * Works WITH the Markdown Living Clock, Slow Clock, Travel Route, and Player-Initiated Transition rules.
 */
export function buildTimePassageDirective(
  conversationHistory: Array<{ role: string; content: string }>,
  dailySaveLog: string,
  playerInput: string,
): TimePacingState {
  const PHASES = ["Morning", "Late Morning", "Noon", "Afternoon", "Evening", "Night"];

  const normalizePhase = (raw: string): string | null => {
    const val = raw.trim().toLowerCase();
    if (val === "late morning") return "Late Morning";
    if (val === "morning") return "Morning";
    if (val === "noon" || val === "midday") return "Noon";
    if (val === "afternoon") return "Afternoon";
    if (val === "evening" || val === "dusk") return "Evening";
    if (val === "night") return "Night";
    return null;
  };

  const extractPhase = (text: string): string | null => {
    const clean = text.replace(/[*_~`]/g, "");
    const m = clean.match(/Time Clock:\s*(Late\s+Morning|Morning|Noon|Midday|Afternoon|Evening|Dusk|Night)/i);
    return m ? normalizePhase(m[1]) : null;
  };

  const narratorMsgs = (conversationHistory || []).filter(
    (m) => m.role === "assistant" || m.role === "narrator",
  );
  const totalDayTurns = narratorMsgs.length + 1;

  let currentPhase = "Morning";
  if (narratorMsgs.length > 0) {
    for (let i = narratorMsgs.length - 1; i >= 0; i--) {
      const found = extractPhase(narratorMsgs[i].content);
      if (found) {
        currentPhase = found;
        break;
      }
    }
  } else {
    const savePhase = dailySaveLog.match(
      /Year\s+\d+\s*[-—]\s*(Late\s+Morning|Morning|Noon|Midday|Afternoon|Evening|Dusk|Night)/i,
    );
    if (savePhase) {
      currentPhase = normalizePhase(savePhase[1]) ?? "Morning";
    }
  }

  let turnsInPhase = 0;
  for (let i = narratorMsgs.length - 1; i >= 0; i--) {
    const p = extractPhase(narratorMsgs[i].content);
    if (p === currentPhase) {
      turnsInPhase++;
    } else if (p !== null) {
      break;
    }
  }

  const currentTurnInPhase = turnsInPhase + 1;
  const phaseIdx = PHASES.indexOf(currentPhase);
  const nextPhase = phaseIdx >= 0 && phaseIdx < PHASES.length - 1 ? PHASES[phaseIdx + 1] : "Night";

  // 3. Detect Player-Initiated Transition FIRST (supersedes Slow Clock & Living Clock)
  const isPlayerExitIntent =
    /\b(ready\s+to\s+move(\s+on)?|move\s+on|move\s+forward|skip\s+ahead|skip\s+to\s+arrival|done\s+with\s+this\s+scene|leave\s+the\s+grotto|let'?s\s+go|let'?s\s+travel|travel\s+forward)\b/i.test(
      playerInput,
    );

  const isTravelIntent =
    /\b(swim\s+(?:back|home|to|toward|east|west|north|south)|head\s+(?:back|home|to|toward)|travel\s+to|return\s+to\s+the\s+grotto|leave\s+for|journey\s+to|skip\s+to\s+arrival)\b/i.test(
      playerInput,
    );

  const isQuietMoment =
    /\b(cuddle|curl\s+up|groom|grooming|nestle|whisper|rest\s+against|lean\s+against|hold\s+(?:him|her|them)|quietly|stillness|nuzzle|stroke|pet|stay\s+close)\b/i.test(
      playerInput,
    );

  // 4. Night Phase Lock + Nightfall Threat Reminder (v5.14.1 Disadvantage)
  if (currentPhase === "Night") {
    return {
      currentPhase,
      turnsInPhase,
      totalDayTurns,
      directive: `[TIME CLOCK TELEMETRY — NIGHT (Turn ${currentTurnInPhase} in Night | Day Turn #${totalDayTurns})]: Time Clock is at **Night**. Keep Time Clock at **Night** until the player sleeps/saves. If the player is in open water or an unsecured location, enforce [CAUGHT IN THE DARK (NIGHTFALL)] (-5 encounter roll, **Disadvantage** on the required night survival check; Encounter Overlap Limit applies).`,
    };
  }

  // 5. Player-Initiated Transition & Travel Route Rail (wins over Slow Clock)
  if (isPlayerExitIntent || isTravelIntent) {
    return {
      currentPhase,
      turnsInPhase,
      totalDayTurns,
      directive: `[TIME CLOCK TELEMETRY — PLAYER-INITIATED TRANSITION / TRAVEL (${currentPhase} -> ${nextPhase} | Day Turn #${totalDayTurns})]: Player exit or travel intent detected. [THE PLAYER-INITIATED TRANSITION] supersedes the Slow Clock, Living Clock, and Hard Scene Halt — end the current scene cleanly and honor movement immediately (unless active combat or 0 HP applies). Enforce [THE TRAVEL ROUTE]: state the exact chain of nodes, NO fast-travel unless opted in, and advance +1 phase per completed hop (${currentPhase} → ${nextPhase}).`,
    };
  }

  // 6. Slow Clock Rail (Quiet Moments)
  if (isQuietMoment) {
    return {
      currentPhase,
      turnsInPhase,
      totalDayTurns,
      directive: `[TIME CLOCK TELEMETRY — SLOW CLOCK ACTIVE (Turn ${currentTurnInPhase} in ${currentPhase} | Day Turn #${totalDayTurns})]: This turn reads as a Quiet Moment. [THE SLOW CLOCK] overrides the Living Clock: HOLD Time Clock at **${currentPhase}** while the player is still present in the moment. Advance to **${nextPhase}** ONLY after the moment naturally exhales or the player initiates a transition.`,
    };
  }

  // 7. Living Clock Pacing Telemetry (~5-7 turns per phase, ~35 turns/day)
  if (currentTurnInPhase <= 4) {
    return {
      currentPhase,
      turnsInPhase,
      totalDayTurns,
      directive: `[TIME CLOCK TELEMETRY — ${currentPhase} (Turn ${currentTurnInPhase} of ~6 | Day Turn #${totalDayTurns} of ~35)]: Current phase is **${currentPhase}** (next in ladder: **${nextPhase}**). Unless a major [LIVING CLOCK] beat or travel hop fully closes on this turn, hold Time Clock at **${currentPhase}** so the scene has room to breathe.`,
    };
  }

  if (currentTurnInPhase <= 7) {
    return {
      currentPhase,
      turnsInPhase,
      totalDayTurns,
      directive: `[TIME CLOCK TELEMETRY — LIVING CLOCK WINDOW (Turn ${currentTurnInPhase} of ~6 in ${currentPhase} | Day Turn #${totalDayTurns} of ~35)]: You are in the ideal 5–7 turn window for **${currentPhase}**. Run the End-of-Response Audit: if a meaningful beat (encounter, survival check, foraging, repair, or extended exchange) closes on this turn, ADVANCE Time Clock to **${nextPhase}** with subtle water/light cues. If mid-beat or in a Quiet Moment, hold at **${currentPhase}**.`,
    };
  }

  return {
    currentPhase,
    turnsInPhase,
    totalDayTurns,
    directive: `[TIME CLOCK TELEMETRY — LIVING CLOCK ALERT (Turn ${currentTurnInPhase} in ${currentPhase} | Day Turn #${totalDayTurns} of ~35)]: **${currentPhase}** has lasted ${currentTurnInPhase} turns. Run the End-of-Response Audit: unless the player is actively inside a [SLOW CLOCK] Quiet Moment or split-second combat, transition the ambient light/current and ADVANCE Time Clock to **${nextPhase}** on this turn.`,
  };
}

/**
 * Dialogue Isolation Gate (No Mind-Reading): a turn-level, cache-safe directive
 * appended ONLY to the outgoing user prompt. Never saved, never in systemPrompt.
 */
export function buildDialogueIsolationDirective(rawPlayerInput: string): string {
  // 1. Strip appended directives and OOC brackets before scanning.
  const clean = rawPlayerInput
    .replace(/\n?\[MANDATORY SYSTEM DIRECTIVE[\s\S]*$/i, "")
    .replace(/\n?\[STANDBY LOCATION ARRIVAL ROLL[\s\S]*$/i, "")
    .replace(/\n?\(\((?:APP_ROLL|OCEAN_ROLL)[^)]*\)\)[\s\S]*$/i, "")
    .replace(/\n?\[WEATHER LOCK[^\]]*\]/gi, "")
    .replace(/\n?\[STAMINA PENDING[^\]]*\]/gi, "")
    .replace(/\n?\[TIME CLOCK TELEMETRY[^\]]*\]/gi, "")
    .replace(/\(\([^()]*\)\)/g, "")
    .trim();
  if (clean === "") return "";

  // 2. Pure system/bookkeeping commands carry no roleplay prose to gate.
  const pureCommands = [
    /^proceed\b/i,
    /^save( my)? progress\b/i,
    /^update (the )?register\b/i,
    /^give me a summary\b/i,
    /^start (the )?game\b/i,
    /^load (save |the )?game\b/i,
    /^i go to sleep\b/i,
  ];
  if (pureCommands.some((re) => re.test(clean)) || isSummaryRequest(clean) || isSaveRequest(clean)) {
    return "";
  }

  // 3. Extract quoted dialogue; what remains is unquoted prose.
  const quoteRegex = /["\u201C]([^"\u201D]+)["\u201D]/g;
  const quoted: string[] = [];
  for (const m of clean.matchAll(quoteRegex)) {
    quoted.push(m[1].trim());
  }
  const unquotedText = clean.replace(quoteRegex, " ").replace(/\s+/g, " ").trim();
  if (quoted.length === 0 && unquotedText.length < 15) return "";

  // 4. Explicit summarized speech is the allowed exception (no quotes needed).
  const hasSummarizedSpeech =
    /\b(?:i|my character)\s+(?:quickly\s+|quietly\s+|briefly\s+|carefully\s+|slowly\s+)?(?:tell|told|explain|explained|describe|described|recount|recounted|summarize|summarized|inform|informed|mention|mentioned|relay|relayed|share|shared|warn|warned|ask|asked|answer|answered|reply|replied|fill\s+(?:him|her|them)\s+in|let\s+(?:him|her|them)\s+know)\b/i.test(
      unquotedText,
    );

  // 5. Case 2 — Mixed Novel POV: quotes present alongside meaningful prose.
  if (quoted.length > 0 && unquotedText.length >= 15) {
    const quotedList = quoted
      .map((q) => (q.length > 120 ? `${q.slice(0, 117)}...` : q))
      .map((q) => `"${q}"`)
      .join(" | ");
    return `[DIALOGUE ISOLATION GATE — MIXED NOVEL POV]: ONLY the text enclosed in quotation marks ("...") was spoken aloud by the player. Spoken this turn: ${quotedList}. Everything outside quotation marks is private internal monologue or physical narration—100% INAUDIBLE to the Primary Mate and all NPCs (except any phrase that explicitly narrates telling/explaining something aloud, e.g., "I tell him what I saw"). NPCs are STRICTLY FORBIDDEN from mind-reading, quoting, or answering unspoken thoughts.`;
  }

  // 6. Case 1 — Silent / Novel-POV turn.
  if (quoted.length === 0 && !hasSummarizedSpeech) {
    return `[DIALOGUE ISOLATION GATE — NO SPOKEN DIALOGUE]: The player used NO quotation marks ("...") and did NOT describe speaking aloud. Treat their entire input as physical action and/or private internal monologue. All unquoted thoughts, memories, feelings, and novel-style narration are 100% INVISIBLE AND INAUDIBLE to the Primary Mate and all NPCs. NPCs are STRICTLY FORBIDDEN from answering, echoing, quoting, or reacting to unspoken thoughts—they may ONLY react to observable physical/sensory cues (posture, distance, gill rhythm, adrenaline scent, actions).`;
  }

  // 7. Case 3 — Explicit summarized speech.
  return `[DIALOGUE ISOLATION GATE — SUMMARIZED SPEECH]: The player explicitly described telling/explaining something to an NPC without exact quotation marks. Treat ONLY that explicitly summarized communication as audible speech. All other unquoted internal thoughts, feelings, or novel prose in this message remain strictly private and inaudible (No Mind-Reading).`;
}

// === [SEARCH: OCEANIC CALENDAR ENGINE] ===
export type OceanSeason = "Spring" | "Summer" | "Fall" | "Winter";

export interface OceanicDate {
  season: OceanSeason;
  day: number;
  year: number;
}

const SEASON_ORDER: OceanSeason[] = ["Spring", "Summer", "Fall", "Winter"];
const DAYS_PER_SEASON = 28;

// Toggle to 12 if you want Roll 13 (Wandering Mer-folk) to count as a safe day for Pressure
const PRESSURE_RESET_HOSTILE_MAX = 13;

function normalizeSeasonName(raw?: string | null): OceanSeason {
  const clean = (raw || "").trim().toLowerCase();
  if (clean.startsWith("sum")) return "Summer";
  if (clean.startsWith("fal") || clean.startsWith("aut")) return "Fall";
  if (clean.startsWith("win")) return "Winter";
  return "Spring";
}

export function parseCalendarDate(
  dailySaveLog: string,
  storyState?: Record<string, unknown>,
): OceanicDate {
  if (dailySaveLog) {
    const m = dailySaveLog.match(
      /\b(Spring|Summer|Fall|Autumn|Winter)\s*,?\s*Day\s*(\d+)\s*,?\s*Year\s*(\d+)/i,
    );
    if (m) {
      return {
        season: normalizeSeasonName(m[1]),
        day: Math.max(1, Math.min(DAYS_PER_SEASON, parseInt(m[2], 10) || 1)),
        year: Math.max(1, parseInt(m[3], 10) || 1),
      };
    }
  }

  return {
    season: normalizeSeasonName(storyState?.["current_season"] as string),
    day: Math.max(1, Math.min(DAYS_PER_SEASON, Number(storyState?.["current_day"]) || 1)),
    year: Math.max(1, Number(storyState?.["current_year"]) || 1),
  };
}

export function advanceCalendarDate(date: OceanicDate, daysToAdd = 1): OceanicDate {
  const startTotal =
    (date.year - 1) * (DAYS_PER_SEASON * 4) +
    SEASON_ORDER.indexOf(date.season) * DAYS_PER_SEASON +
    (date.day - 1);

  const nextTotal = Math.max(0, startTotal + daysToAdd);
  const year = Math.floor(nextTotal / (DAYS_PER_SEASON * 4)) + 1;
  const dayOfYear = nextTotal % (DAYS_PER_SEASON * 4);
  const season = SEASON_ORDER[Math.floor(dayOfYear / DAYS_PER_SEASON)];
  const day = (dayOfYear % DAYS_PER_SEASON) + 1;

  return { season, day, year };
}

export function formatCalendarDate(date: OceanicDate): string {
  return `${date.season}, Day ${date.day}, Year ${date.year}`;
}

/**
 * Server-Side Math (v5.14.1):
 * Calculates encounter outcome & static base DC from the final clamped 1-20 roll.
 * Ocean Conditions now impose Advantage/Disadvantage on rolls — never flat DC increases.
 */
export function getDailyEncounter(
  roll: number,
  _weatherModifier: number = 0,
): { name: string; baseDC: number; effectiveDC: number; description: string; dcVariable: boolean } {
  const finalRoll = Math.max(1, Math.min(20, Math.round(roll)));

  let name = "";
  let baseDC = 0;
  let description = "";
  let dcVariable = false;

  if (finalRoll === 1) {
    name = "THE CANNIBALISTIC APEX (Lethal Encounter)";
    baseDC = 20;
    description =
      "The Primary Mate intercepts a massive Cannibalistic Mer-folk. Player must roll Endurance or Evasion (DC 20) to obey a command to hide.";
  } else if (finalRoll >= 2 && finalRoll <= 4) {
    name = "THE PREDATOR THREAT (Tier-Scaled)";
    baseDC = 0;
    dcVariable = true;
    description =
      "A dangerous predator enters your territory. Choose a real-world species via Dynamic Threat Scaling and the Mimicry Threat Table, then look up its base DC from its CR (Tier & CR Difficulty Model — do NOT use a static DC). Required Evasion or Camouflage check. Apply the Graduated Failure Ladder on failure.";
  } else if (finalRoll >= 5 && finalRoll <= 7) {
    name = "ENVIRONMENTAL HAZARD (Survival)";
    baseDC = 20;
    description = "A sudden drop in oxygen, toxic bloom, or tremor. Requires Endurance or Perception (DC 20).";
  } else if (finalRoll >= 8 && finalRoll <= 10) {
    name = "RESOURCE COMPETITION (Foraging)";
    baseDC = 14;
    description =
      "A rich feeding ground occupied by slow-moving scavenger sharks or small packs. If Primary Mate is present, they may trigger a bottleneck fetch quest.";
  } else if (finalRoll >= 11 && finalRoll <= 12) {
    name = "HOSTILE MER-FOLK (Rivalry & Danger)";
    baseDC = 20;
    description =
      "A dangerous, intelligent rival challenges you for resources or territory. They will taunt and speak. Requires Speed, Evasion, or Charm (DC 20).";
  } else if (finalRoll >= 13 && finalRoll <= 14) {
    name = "THE WANDERING MER-FOLK (Neutral / Trade)";
    baseDC = 15;
    description =
      "Transient nomads pass through. The Primary Mate will posture aggressively. Requires Charm (DC 15) to soothe the mate and negotiate a trade.";
  } else if (finalRoll >= 15 && finalRoll <= 16) {
    name = "THE GENTLE ENCOUNTER (Peaceful)";
    baseDC = 10;
    description =
      "A rare/endangered peaceful marine creature passes through. This is a Gentle Day permission slip — no survival check required (optional DC 10 Charm).";
  } else if (finalRoll >= 17 && finalRoll <= 19) {
    name = "TERRITORIAL MAINTENANCE (Nesting/Social)";
    baseDC = 15;
    description =
      "Grotto entrance is collapsing or a curious creature is moving in. Requires Nesting or Charm (DC 15).";
  } else {
    name = "RARE ABYSSAL FIND (The Jackpot)";
    baseDC = 0;
    description =
      "Pristine artifact or surprise visit. (Post-Day 7: triggers NPC encounter. Pre-Day 7: zero NPC presence).";
  }

  // v5.14.1: Environmental conditions apply Advantage/Disadvantage to the roll, NOT +DC.
  return { name, baseDC, effectiveDC: baseDC, description, dcVariable };
}

/**
 * Server-Side Math (v5.14.1):
 * Calculates the Ocean Condition using the Advantage/Disadvantage conversion map.
 */
export function getOceanCondition(season: string, roll: number): { name: string; effect: string } {
  const currentSeason = season.trim().toLowerCase().replace(/[^a-z]/g, "");
  const normalizedRoll = Math.max(1, Math.min(10, Math.round(roll)));

  if (currentSeason === "spring") {
    if (normalizedRoll <= 4) return { name: "Crystal Clear", effect: "Standard conditions." };
    if (normalizedRoll <= 8) {
      return {
        name: "Plankton Bloom",
        effect: "Murky water. Advantage on Camouflage checks. Disadvantage on Perception checks.",
      };
    }
    return {
      name: "Current Surge",
      effect: "Strong flow. Disadvantage on Endurance checks. Travel is difficult.",
    };
  }

  if (currentSeason === "summer") {
    if (normalizedRoll <= 4) return { name: "Calm Blue", effect: "Standard conditions." };
    if (normalizedRoll <= 8) {
      return {
        name: "Thermal Layer",
        effect:
          "Warm pockets. Advantage on Speed checks, but heat causes rapid fatigue. Any action that normally drains Stamina today costs an additional -1 Stamina.",
      };
    }
    return {
      name: "Surface Storm",
      effect: "Turbulence reaches the depths. Disadvantage on Evasion checks due to debris.",
    };
  }

  if (currentSeason === "fall" || currentSeason === "autumn") {
    if (normalizedRoll <= 4) return { name: "Crisp/Cold", effect: "Standard conditions." };
    if (normalizedRoll <= 8) {
      return {
        name: "Migratory Crossing",
        effect: "Many predators in the area. Disadvantage on Evasion checks made while traveling.",
      };
    }
    return {
      name: "Abyssal Murk",
      effect: "Silt from the shelf clouds the water. Visibility zero. Disadvantage on Perception checks.",
    };
  }

  if (currentSeason === "winter") {
    if (normalizedRoll <= 6) {
      return {
        name: "The Deep Chill",
        effect: "Cold water. Disadvantage on Endurance checks. Must stay near the Grotto.",
      };
    }
    return {
      name: "Silent Stillness",
      effect: "No currents. Sound travels further. Advantage on Perception checks.",
    };
  }

  return { name: "Standard", effect: "Standard conditions." };
}

function getValidSeasonConditions(season: string): Array<{ name: string; effect: string }> {
  const seen = new Set<string>();
  const list: Array<{ name: string; effect: string }> = [];
  for (let r = 1; r <= 10; r++) {
    const cond = getOceanCondition(season, r);
    const key = cond.name.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      list.push(cond);
    }
  }
  return list;
}

function findSeasonConditionInText(
  season: string,
  text: string,
): { name: string; effect: string } | null {
  if (!text) return null;
  const lower = text.toLowerCase();
  for (const cond of getValidSeasonConditions(season)) {
    if (lower.includes(cond.name.toLowerCase())) {
      return cond;
    }
  }
  return null;
}

// === [SEARCH: PRESSURE GAUGE TABLE & RESET ENGINE] ===
export function getPressurePenalty(pressureCount: number): number {
  const count = Math.max(0, Math.floor(pressureCount));
  if (count <= 2) return 0;
  if (count >= 7) return 7;
  return count; // 3 -> 3 (-3), 4 -> 4 (-4), 5 -> 5 (-5), 6 -> 6 (-6)
}

export function parsePressureCountFromSaveLog(saveLog: string): number {
  if (!saveLog) return 0;

  const lineMatch = saveLog.match(
    /\bpressure(?:\s+(?:gauge|penalty|level))?(?:\s*:\*{0,2}|\*{0,2}\s*:)\s*([^\n]+)/i,
  );
  if (!lineMatch) return 0;

  const line = lineMatch[1].trim();
  if (/^\*{0,2}\s*(?:none|n\/a|clear|cleared|reset|0\b)/i.test(line)) {
    return 0;
  }

  const leadingNum = line.match(/^\*{0,2}\s*[+−-]?(\d+)/);
  if (leadingNum) {
    return parseInt(leadingNum[1], 10) || 0;
  }

  const signedPenalty = line.match(/[−-](\d+)/);
  if (signedPenalty) {
    return parseInt(signedPenalty[1], 10) || 0;
  }

  return 0;
}

// Backward-compatible wrapper returning the exact encounter penalty magnitude (0, 3, 4, 5, 6, 7)
export function parsePressureFromSaveLog(saveLog: string): number {
  return getPressurePenalty(parsePressureCountFromSaveLog(saveLog));
}

export function resolvePressureAfterEncounter(
  currentPressure: number,
  finalModifiedRoll: number,
): { nextPressure: number; nextPenalty: number; reset: boolean } {
  const clamped = Math.max(1, Math.min(20, Math.round(finalModifiedRoll)));
  const isDangerHit =
    (clamped >= 1 && clamped <= 4) ||
    (clamped >= 11 && clamped <= PRESSURE_RESET_HOSTILE_MAX);

  if (isDangerHit) {
    return { nextPressure: 0, nextPenalty: 0, reset: true };
  }
  const nextPressure = Math.max(0, Math.floor(currentPressure)) + 1;
  return {
    nextPressure,
    nextPenalty: getPressurePenalty(nextPressure),
    reset: false,
  };
}

// === [SEARCH: APEX ABSENCE EVALUATOR] ===
export interface ApexAbsenceVerdict {
  status: "NOT_TRIGGERED" | "ABSENCE_CANCELLED" | "ABSENCE_ELIGIBLE";
  reason: string;
  directive: string;
}

export function evaluateApexAbsence(
  rawRoll: number,
  finalModifiedRoll: number,
  dailySaveLog: string,
  storyState: Record<string, unknown>,
): ApexAbsenceVerdict {
  const isAbsenceNumber =
    rawRoll === 5 || rawRoll === 10 || rawRoll === 15 ||
    finalModifiedRoll === 5 || finalModifiedRoll === 10 || finalModifiedRoll === 15;

  if (!isAbsenceNumber) {
    return {
      status: "NOT_TRIGGERED",
      reason: "Roll did not land on 5, 10, or 15.",
      directive: "",
    };
  }

  const reasons: string[] = [];

  // 1. Mating Season / Frenzy active
  const frenzyActive =
    storyState["mating_season_active"] === true ||
    storyState["frenzy_active"] === true ||
    /\b(?:unmated\s+frenzy|nesting\s+frenzy|frenzy\s*:\s*active|in\s+season|mating\s+season\s*(?:active|day\s*[1-3]))\b/i.test(
      dailySaveLog,
    );
  if (frenzyActive) reasons.push("Mating Season / Frenzy is active");

  // 2. Gestation or Infant lockdown
  const offspringPhase = String(storyState["offspring_phase"] || "").toLowerCase();
  const lockdownActive =
    ["gestation", "infant", "rescue"].includes(offspringPhase) ||
    /\b(?:gestation\s+phase|pregnant|infant\s+phase|rescue\s+phase)\b/i.test(dailySaveLog);
  if (lockdownActive) reasons.push("Gestation / Infant lockdown is active");

  // 3. Final Modified Roll drops into 1–7 (Apex Threat or Environmental Hazard)
  if (finalModifiedRoll >= 1 && finalModifiedRoll <= 7) {
    reasons.push(
      `Final Modified Encounter Roll is ${finalModifiedRoll} (1–7 threat/hazard overrides absence)`,
    );
  }

  if (reasons.length > 0) {
    const reason = reasons.join("; ");
    return {
      status: "ABSENCE_CANCELLED",
      reason,
      directive: `[APEX ABSENCE EVALUATOR — ABSENCE CANCELLED]: A 5/10/15 absence trigger was checked and CANCELLED (${reason}). The Primary Mate MUST remain present today.`,
    };
  }

  return {
    status: "ABSENCE_ELIGIBLE",
    reason: `Roll ${rawRoll} (final ${finalModifiedRoll}) hit an absence trigger with no active lockdowns.`,
    directive: `[APEX ABSENCE EVALUATOR — ABSENCE ELIGIBLE]: Roll ${rawRoll} (final ${finalModifiedRoll}) hit a 5/10/15 trigger with no active lockdowns (Mating/Frenzy/Gestation/Infant clear, final roll > 7). Check the active [Apex Plugin] — if this number triggers an absence for this Apex, run their absence override today.`,
  };
}

/**
 * Runs the Nightly Halt (Calendar Rollover + Markov weather + Offspring Quota),
 * Day Start Anchor (Encounter Bag + Pressure + Absence + Proceed directive),
 * Summary, Save, Maintenance Chat, and Cooperative 2-Die Standby Roll blocks.
 */
export function applyCommandInterceptors(
  body: NarrateRequest,
  dailySaveLog = "",
  grottoRegistry = "",
): string {
  let currentGameState = (body.storyState["game_mode"] as string) ?? "ACTIVE";

  if (isNightlyHalt(body.playerInput)) {
    currentGameState = "WAITING COMMAND";

    // --- 1. SERVER-SIDE CALENDAR ROLLOVER (28-day seasons, Winter 28 -> Spring 1 Year +1) ---
    const todayDate = parseCalendarDate(dailySaveLog, body.storyState);
    const tomorrowDate = advanceCalendarDate(todayDate, 1);
    const tomorrowFormatted = formatCalendarDate(tomorrowDate);

    body.storyState["current_season"] = tomorrowDate.season.toLowerCase();
    body.storyState["current_day"] = tomorrowDate.day;
    body.storyState["current_year"] = tomorrowDate.year;

    // --- 2. THE MARKOV FRONT ALGORITHM (Uses TOMORROW'S rolled-over season!) ---
    const lastWeatherRoll = body.storyState["weather_roll"] as number | undefined;
    const hasValidLastRoll =
      typeof lastWeatherRoll === "number" &&
      Number.isFinite(lastWeatherRoll) &&
      lastWeatherRoll >= 1 &&
      lastWeatherRoll <= 10;
    const lastWeather = ((body.storyState["last_weather"] as string) || "").trim().toLowerCase() || null;
    const lastStreak = (body.storyState["weather_streak"] as number) || 0;
    const tomorrowSeason = tomorrowDate.season.toLowerCase();

    let weatherRoll: number;
    if (hasValidLastRoll && lastWeatherRoll !== undefined) {
      const shift = Math.floor(Math.random() * 5) - 2;
      let candidate = lastWeatherRoll + shift;
      if (candidate < 1) candidate = 2 - candidate;
      if (candidate > 10) candidate = 20 - candidate;
      weatherRoll = candidate;
    } else {
      weatherRoll = Math.floor(Math.random() * 10) + 1;
    }

    let weather = getOceanCondition(tomorrowSeason, weatherRoll);

    const isUncommonOrSpecial = (roll: number) =>
      tomorrowSeason === "winter" ? roll >= 7 : roll >= 5;
    let weatherStreak = weather.name.toLowerCase() === lastWeather ? lastStreak + 1 : 1;

    if (
      weather.name.toLowerCase() === lastWeather &&
      (weatherStreak > 2 || (isUncommonOrSpecial(weatherRoll) && Math.random() >= 0.15))
    ) {
      for (let attempt = 0; attempt < 25; attempt++) {
        const reroll = Math.floor(Math.random() * 10) + 1;
        const next = getOceanCondition(tomorrowSeason, reroll);
        if (next.name.toLowerCase() !== lastWeather) {
          weatherRoll = reroll;
          weather = next;
          weatherStreak = 1;
          break;
        }
      }
    }

    body.storyState["weather_roll"] = weatherRoll;
    body.storyState["weather_condition"] = weather.name;
    body.storyState["weather_effect"] = weather.effect;
    body.storyState["last_weather"] = weather.name.trim().toLowerCase();
    body.storyState["weather_streak"] = weatherStreak;

    // --- 3. OFFSPRING QUOTA AUDIT AT NIGHTLY HALT ---
    const offspringNightAudit = parseOffspringQuota(dailySaveLog, grottoRegistry, body.storyState);
    let offspringSleepDirective = "";
    if (offspringNightAudit.active) {
      if (!offspringNightAudit.met) {
        body.storyState["offspring_sacrifice_pending"] = true;
        offspringSleepDirective = `\n    [OFFSPRING SACRIFICE PENALTY]: Daily feeding quota was UNMET (${offspringNightAudit.fed}/${offspringNightAudit.quota} for ${offspringNightAudit.phase}${offspringNightAudit.isTwins ? " Twins" : ""}). Queue the mandatory **-3 Stamina Sacrifice** penalty and reset Offspring Fed to **0 / ${offspringNightAudit.quota}** in tomorrow's Save Log.`;
      } else {
        body.storyState["offspring_sacrifice_pending"] = false;
        offspringSleepDirective = `\n    [OFFSPRING QUOTA MET]: Today's feeding quota (${offspringNightAudit.fed}/${offspringNightAudit.quota}) was met. Reset Offspring Fed to **0 / ${offspringNightAudit.quota}** in tomorrow's Save Log.`;
      }
    }

    body.playerInput += `\n\n[MANDATORY SYSTEM DIRECTIVE: The player has initiated the Nightly Halt (CASE F).
    [SERVER CALENDAR OVERRIDE]: Date rolls over from ${formatCalendarDate(todayDate)} to **${tomorrowFormatted}**. Use **${tomorrowFormatted}** verbatim.
    [SERVER MATH OVERRIDE]: Tomorrow's weather roll is ${weatherRoll} on 1d10 -> Condition: ${weather.name}. Effect: ${weather.effect}.
    [SAVE LOG WEATHER OVERWRITE]: Tomorrow's "Ocean Condition" is locked as "${weather.name} — ${weather.effect}". Do NOT recycle yesterday's weather.${offspringSleepDirective}

    Follow this EXACT three-block structure in order and then HARD STOP:

    BLOCK 1 — ### NARRATIVE (Closing Bedtime Vignette — 1–2 short paragraphs ONLY; DO NOT SKIP):
- If the player wrote bedtime roleplay (a nightmare, restlessness, sleepily seeking out the Primary Mate, etc.), respond directly to their scene as they drift off and show a brief, quiet glimpse of the Apex's reaction.
- If they kept it brief, give a quiet camera pan showing what the Apex does as the player sleeps (watching the entrance, pacing, settling closer) OR—only occasionally, when it feels earned—drop a subtle atmospheric tease of something moving in the dark outside that the character sleeps through.
- [NO MIND-READING GUARD]: NPCs cannot read unspoken thoughts or dreams; they may only react to observable physical cues (shivering, gill rhythm, distressed scent, shifting closer) or quoted dialogue.
- [FADE-TO-BLACK FENCE]: Stay strictly in TONIGHT. NEVER narrate dawn, waking up, morning light, or tomorrow's weather in prose. Do NOT print an OOC block, Stat Tracker, or dice rolls in Block 1.

    BLOCK 2 — --- followed by ### SYSTEM CALCULATION:
- Print a horizontal divider (---) right after the vignette.
- Print \`### SYSTEM CALCULATION\` with the exact server-provided Ocean Condition Roll:
  - **Action:** Ocean Condition Roll
  - **RNG Seed:** \`1d10\` -> **${weatherRoll}**
  - **Condition:** **${weather.name}** — ${weather.effect}

    BLOCK 3 — --- followed by ### OOC RESPONSE / GM NOTE:
- Print a horizontal divider (---) right after the calculation.
- Print \`### OOC RESPONSE / GM NOTE\` (NO Stat Tracker).
- First, drop into your warm, co-conspiratorial GM persona (italicized, 1–2 brief sentences): react warmly to today's events and optionally drop a tiny *Behind the Screen* peek into the Apex's lingering emotional state from today (STRICTLY ZERO SPOILERS for locked backstory, unreached bond tiers, or tomorrow's encounter).
- End with this exact Maintenance Window sign-off verbatim:
  *The currents have settled and the date rolls over to the morning of **${tomorrowFormatted}**. The water today is **${weather.name}**. Before we generate the morning encounter, take your time in this Maintenance Window to run character maintenance, craft items, or use **'Save Progress'** / **'Give me a Summary'**. Once you are ready to start the day, type **'Proceed'**.*
- HARD STOP immediately after that sign-off. Do NOT resume narrative gameplay.]`;
  }

  else if (isDayStartAnchor(body.playerInput)) {
    currentGameState = "ACTIVE";

    // --- 1. ENCOUNTER BAG ALGORITHM ---
    let encounterBag = (body.storyState["encounter_bag"] as number[]) || [];
    if (encounterBag.length === 0) {
      encounterBag = Array.from({ length: 20 }, (_, i) => i + 1);
      for (let i = encounterBag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [encounterBag[i], encounterBag[j]] = [encounterBag[j], encounterBag[i]];
      }
    }

    const rawRoll = encounterBag.pop()!;
    body.storyState["encounter_bag"] = encounterBag;

    // --- 2. PRESSURE TABLE LOOKUP, CLAMPING (1–20), & POST-ROLL RESET ---
    const currentPressureCount = parsePressureCountFromSaveLog(dailySaveLog);
    const pressurePenalty = getPressurePenalty(currentPressureCount);
    const finalRoll = Math.max(1, Math.min(20, rawRoll - pressurePenalty));
    const pressureResult = resolvePressureAfterEncounter(currentPressureCount, finalRoll);

    body.storyState["pressure_count"] = currentPressureCount;
    body.storyState["pressure_penalty"] = pressurePenalty;
    body.storyState["next_pressure_count"] = pressureResult.nextPressure;
    body.storyState["encounter_roll"] = finalRoll;

    // --- 3. ENCOUNTER & APEX ABSENCE EVALUATION ---
    const encounter = getDailyEncounter(finalRoll);
    const absenceVerdict = evaluateApexAbsence(rawRoll, finalRoll, dailySaveLog, body.storyState);
    const activeWeatherName = (body.storyState["weather_condition"] as string) || "Standard";
    const activeWeatherEffect = (body.storyState["weather_effect"] as string) || "Standard conditions.";

    const dcInstruction = encounter.dcVariable
      ? `Determine the creature's CR via Dynamic Threat Scaling based on the player's Global Level, and use that CR's base DC from the Tier & CR Difficulty Model (do NOT use a static DC and do NOT add a flat weather DC shift). Apply **Advantage/Disadvantage** from today's Ocean Condition (${activeWeatherName}: ${activeWeatherEffect}) to the roll instead. Required Evasion or Camouflage check. Apply the Graduated Failure Ladder on failure.`
      : encounter.effectiveDC > 0
        ? `The backend has locked the Effective DC for this encounter at **DC ${encounter.effectiveDC}** (Base ${encounter.baseDC}; Ocean Conditions apply Advantage/Disadvantage to the roll, NOT +DC; fixed narrative gates ignore environmental Advantage/Disadvantage). The player's Level Bonus applies to the ROLL only.`
        : `No survival check is required for this encounter.`;

    const dcRecalc = encounter.dcVariable
      ? `The AI MUST look up the creature's CR and use that base DC — do NOT copy a static number or add flat weather DC.`
      : `The AI MUST NOT recalculate the DC.`;

    const rollBreakdown =
      pressurePenalty > 0
        ? `raw bag draw ${rawRoll} − Pressure Penalty ${pressurePenalty} (from Pressure ${currentPressureCount}) = clamped final ${finalRoll}`
        : `raw bag draw ${rawRoll} (Pressure ${currentPressureCount} → Penalty 0) = final ${finalRoll}`;

    const pressureUpdateLine = pressureResult.reset
      ? `[PRESSURE UPDATE]: Final modified roll (${finalRoll}) hit a danger bracket → Pressure RESETS to **0** (Penalty: 0) after this encounter resolves.`
      : `[PRESSURE UPDATE]: Final modified roll (${finalRoll}) is a safe day → Pressure climbs from ${currentPressureCount} to **${pressureResult.nextPressure}** (Next Penalty: ${pressureResult.nextPenalty > 0 ? `-${pressureResult.nextPenalty}` : "0"}).`;

    const sacrificePending = body.storyState["offspring_sacrifice_pending"] === true;
    const sacrificeMorningLine = sacrificePending
      ? `\n    [OFFSPRING SACRIFICE DUE NOW]: Yesterday's offspring feeding quota went unmet — apply the mandatory **-3 Stamina Sacrifice** penalty in Block 1's Stamina Audit alongside the Morning Wake-Up drain.`
      : "";
    body.storyState["offspring_sacrifice_pending"] = false;

    body.playerInput += `\n\n[MANDATORY SYSTEM DIRECTIVE: The player has typed Proceed.
    [SERVER MATH OVERRIDE]: The backend has rolled ${rollBreakdown} on 1d20 for the Morning Encounter.
    The resulting encounter is: ${encounter.name}.
    ${encounter.description}
    ${dcInstruction}
    ${pressureUpdateLine}${absenceVerdict.directive ? `\n    ${absenceVerdict.directive}` : ""}${sacrificeMorningLine}

    Resume Mode B Narrative Gameplay by generating the morning scene using these exact server-provided facts. ${dcRecalc}
    [SEQUENCING GATE]: Present the encounter arriving and IMMEDIATELY STOP. Do NOT narrate the player's reaction, do NOT resolve the survival check, and do NOT move the player. End by asking the player what they do.
    [STAMINA GUARD]: Inspect the [DAILY SAVE LOG]. Deduct the -2 Morning Wake-Up stamina cost ONLY ONCE (or -1 if hazard-mitigated, -3 if Infant/Aftermath applies). If the Save Log says "(-2 pending at Proceed)", deduct it now and print the exact Stamina Audit line in [SYSTEM CALCULATION]. If already deducted, DO NOT deduct twice!
    [FORMATTING LOCK]: Include the exact "Stat Tracker: Stm [X/10]..." line inside your OOC block reflecting the accurate morning stamina.]`;
  }

  else if (isSummaryRequest(body.playerInput)) {
    body.playerInput += `\n\n[MANDATORY SYSTEM DIRECTIVE FOR NARRATIVE SUMMARY]:\nThe player has commanded a summary. You MUST summarize the specific events, encounters, and dialogue of the CURRENT IN-GAME DAY ONLY. Base your summary 100% on the active chat history. Output in a clean Markdown code block with zero conversational filler. Follow the MODULE A: THE NARRATIVE SUMMARY template supplied in this turn's <dynamic_turn_rules> VERBATIM: reproduce its exact heading hierarchy (#, ##, ###, ####) and bold field labels exactly as written — NEVER wrap Markdown heading hashes in bold (e.g., never print **### Title**), NEVER drop the space after heading hashes, and NEVER omit the required blank lines between sections.`;
  }

 else if (isSaveRequest(body.playerInput)) {
    body.storyState["files_initialized"] = true;

    // Scan back to the start of the current day so Save catches the Nightly Halt
    // date AND rolled weather even if you ran a Summary or OOC chat first.
    let haltDateMatch: RegExpMatchArray | null = null;
    let haltWeatherTurnText = "";
    let sawMaintenanceWindow = false;
    const history = body.conversationHistory ?? [];
    for (let i = history.length - 1; i >= 0; i--) {
      const turn = history[i];
      if ((turn.role === "player" || turn.role === "user") && isDayStartAnchor(turn.content)) {
        break;
      }
      if (turn.role === "assistant" || turn.role === "narrator") {
        const m = turn.content.match(
          /morning\s+of\s+\*{0,2}(Spring|Summer|Fall|Autumn|Winter)\s*,?\s*Day\s*(\d+)\s*,?\s*Year\s*(\d+)/i,
        );
        if (m) {
          haltDateMatch = m;
          haltWeatherTurnText = turn.content;
          sawMaintenanceWindow = true;
          break;
        }
        if (
          !haltWeatherTurnText &&
          /Ocean\s+Condition\s+Roll|The\s+water\s+today\s+is/i.test(turn.content)
        ) {
          haltWeatherTurnText = turn.content;
        }
        if (/Maintenance\s+Window/i.test(turn.content)) {
          sawMaintenanceWindow = true;
        }
      }
    }

    const isNightlyHaltSave =
      currentGameState === "WAITING COMMAND" || Boolean(haltDateMatch) || sawMaintenanceWindow;
    let saveDateLock = "";
    let weatherDayLabel = "the CURRENT day";
    let activeSeason = parseCalendarDate(dailySaveLog, body.storyState).season.toLowerCase();

    if (isNightlyHaltSave) {
      const saveLogDate = parseCalendarDate(dailySaveLog, body.storyState);
      const hasStateDate =
        typeof body.storyState["current_season"] === "string" &&
        Boolean(body.storyState["current_season"]) &&
        typeof body.storyState["current_day"] === "number";

      let targetDate: OceanicDate;
      if (haltDateMatch) {
        targetDate = {
          season: normalizeSeasonName(haltDateMatch[1]),
          day: Math.max(1, Math.min(DAYS_PER_SEASON, parseInt(haltDateMatch[2], 10) || 1)),
          year: Math.max(1, parseInt(haltDateMatch[3], 10) || 1),
        };
      } else if (hasStateDate) {
        const stateDate: OceanicDate = {
          season: normalizeSeasonName(body.storyState["current_season"] as string),
          day: Math.max(1, Math.min(DAYS_PER_SEASON, Number(body.storyState["current_day"]) || 1)),
          year: Math.max(1, Number(body.storyState["current_year"]) || 1),
        };
        targetDate =
          dateToAbsoluteDay(stateDate) > dateToAbsoluteDay(saveLogDate)
            ? stateDate
            : advanceCalendarDate(saveLogDate, 1);
      } else {
        targetDate = advanceCalendarDate(saveLogDate, 1);
      }

      activeSeason = targetDate.season.toLowerCase();
      body.storyState["current_season"] = activeSeason;
      body.storyState["current_day"] = targetDate.day;
      body.storyState["current_year"] = targetDate.year;

      const targetFormatted = formatCalendarDate(targetDate);
      weatherDayLabel = `**${targetFormatted}**`;
      saveDateLock = `\n[SAVE LOG DATE & TIME LOCK — NIGHTLY HALT ROLLOVER]: This save is occurring during the Nightly Halt. You MUST advance the Save Log header Date & Time to **${targetFormatted} — Morning** (Time Clock: **Morning**). You are STRICTLY FORBIDDEN from leaving the Save Log on ${formatCalendarDate(saveLogDate)} or on "Night".`;
    }

    // Resolve and validate Ocean Condition against activeSeason:
    // 1. Prefer the exact condition rolled in the Nightly Halt message
    // 2. Otherwise accept storyState's weather ONLY if it belongs to activeSeason
    // 3. Fallback: map weather_roll into activeSeason (never leaks Spring's "Crystal Clear" into Summer)
    let resolvedWeather: { name: string; effect: string } | null = null;
    if (haltWeatherTurnText) {
      const rollLine = haltWeatherTurnText.match(
        /`?1d10`?\s*(?:->|→)\s*\*{0,2}(\d{1,2})\*{0,2}/i,
      );
      if (rollLine) {
        const parsedRoll = parseInt(rollLine[1], 10);
        if (parsedRoll >= 1 && parsedRoll <= 10) {
          body.storyState["weather_roll"] = parsedRoll;
        }
      }

      const waterLine = haltWeatherTurnText.match(/The\s+water\s+today\s+is\s+\*{0,2}([^*.\n]+)/i);
      if (waterLine) {
        resolvedWeather = findSeasonConditionInText(activeSeason, waterLine[1]);
      }
      if (!resolvedWeather) {
        const condLine = haltWeatherTurnText.match(/\*\*Condition:\*\*\s*([^\n]+)/i);
        if (condLine) {
          resolvedWeather = findSeasonConditionInText(activeSeason, condLine[1]);
        }
      }
      if (!resolvedWeather && typeof body.storyState["weather_roll"] === "number") {
        resolvedWeather = getOceanCondition(activeSeason, body.storyState["weather_roll"] as number);
      }
    }

    if (!resolvedWeather) {
      resolvedWeather = findSeasonConditionInText(
        activeSeason,
        String(body.storyState["weather_condition"] || ""),
      );
    }

    if (!resolvedWeather) {
      const storedRoll = Number(body.storyState["weather_roll"]);
      const safeRoll =
        Number.isFinite(storedRoll) && storedRoll >= 1 && storedRoll <= 10 ? storedRoll : 1;
      resolvedWeather = getOceanCondition(activeSeason, safeRoll);
    }

    body.storyState["weather_condition"] = resolvedWeather.name;
    body.storyState["weather_effect"] = resolvedWeather.effect;
    body.storyState["last_weather"] = resolvedWeather.name.toLowerCase();

    const nextPressure = body.storyState["next_pressure_count"];
    const pressureSaveLock =
      typeof nextPressure === "number"
        ? `\n[SAVE LOG PRESSURE OVERWRITE]: Set the Pressure field to **${nextPressure}** (Encounter Penalty: ${getPressurePenalty(nextPressure) > 0 ? `-${getPressurePenalty(nextPressure)}` : "0"}) based on today's resolved encounter.`
        : "";

    body.playerInput += `\n\n[MANDATORY SYSTEM DIRECTIVE FOR DAILY SAVE LOG]:\nThe player has commanded a save. You MUST output an updated Daily Save Log capturing all events, wound penalties, supplies consumed, and time progression. Format strictly according to Tab 2 specifications in a clean Markdown code block with zero conversational filler.${saveDateLock}\n[SAVE LOG WEATHER OVERWRITE]: Write the "Ocean Condition" line using the server-locked ${activeSeason.toUpperCase()} condition for ${weatherDayLabel} — "${resolvedWeather.name} — ${resolvedWeather.effect}" — verbatim. Do NOT recycle a previous day's or previous season's weather (such as Crystal Clear).${pressureSaveLock}\n[STAMINA TIMING LOCK]: Apply ONLY overnight rest/healing/fire quartz bonuses. You are STRICTLY FORBIDDEN from deducting the -2 Morning Wake-Up Stamina cost during Save Log generation. Record the player's rested Stamina and write "(-2 pending at Proceed)" next to it.`;
  }

  else if (currentGameState === "WAITING COMMAND") {
    const isRegisterUpdate = /\bupdate\s+(?:the\s+)?(?:grotto\s+)?register\b/i.test(body.playerInput);

    if (!isRegisterUpdate) {
      body.playerInput += `\n\n[MANDATORY SYSTEM DIRECTIVE — MAINTENANCE WINDOW GM CHAT]:
      The game is currently paused in the Maintenance Window (between days). Stay in your warm, supportive, co-conspiratorial GM persona—you are the player's biggest fan helping them build the richest story possible.
- Answer their OOC questions, brainstorm ideas, react to today's story beats, or share grounded, non-spoiler *Behind the Screen* hints about the Apex's current headspace based ONLY on what has already happened in play.
- STRICT NO-SPOILER RULE: Never reveal locked backstory, unreached Bond-tier secrets, scripted twists, or tomorrow's encounter.
- MORNING LOCK: Do NOT generate live gameplay prose, do NOT advance into morning, and do NOT print a Stat Tracker. Remind them lightly (only if natural) that they can save, summarize, keep chatting, or type **Proceed** whenever they're ready to wake up.`;
    }
  }

  // --- ACTIVE GAMEPLAY STANDBY ROLLS (v5.14.1 Cooperative Advantage/Disadvantage + Arrival Roll) ---
  else if (currentGameState === "ACTIVE") {
    const explicitTagMatch = body.playerInput.match(
      /\(\(d20\s*=\s*(\d+)(?:\s*,\s*(\d+))?\)\)/i,
    );
    const proseRollMatch = explicitTagMatch
      ? null
      : body.playerInput.match(/\b(?:d20|roll|rolled)\s*[:=]?\s*(\d+)\b/i);

    const actionCandidateRegex =
      /\b(attack|strike|bite|dodge|evade|flee|hide|sneak|swim|chase|forage|hunt|search|build|craft|dig|heal|sing|avoid|restrain|lunge|climb|pry|scavenge|track|leap|dart|patrol|explore|inspect|investigate|convince|persuade|soothe|calm)\b/i;

    const oceanDie = Math.floor(Math.random() * 20) + 1;

    if (explicitTagMatch || proseRollMatch) {
      const playerRoll1 = explicitTagMatch ? explicitTagMatch[1] : proseRollMatch![1];
      const playerRoll2 = explicitTagMatch ? explicitTagMatch[2] : undefined;

      if (playerRoll2) {
        body.playerInput += `\n\n((OCEAN_ROLL unused_player_rolled_both | LOCKED_PLAYER_MANUAL_d20=${playerRoll1},${playerRoll2}))\n[SYSTEM_RULE — LOCKED PLAYER MANUAL ROLLS]: The player explicitly rolled TWO manual dice: **${playerRoll1}** and **${playerRoll2}**. NEVER invent, substitute, or silently discard them. If a check, persuasion attempt, or Lore Vault / Apex secret probe applies (Fixed Narrative Gates like Lore Vault Charm DC 20 use ONLY the first manual die **${playerRoll1}** and ignore Advantage/Disadvantage), resolve the math honestly using the player's locked number(s) and enforce failure if it misses the DC.`;
      } else {
        body.playerInput += `\n\n((OCEAN_ROLL secondary_only_d20=${oceanDie} | LOCKED_PLAYER_MANUAL_d20=${playerRoll1}))\n[SYSTEM_RULE — LOCKED PLAYER MANUAL ROLL]: The player explicitly rolled **${playerRoll1}** on 1d20.\n1. **PLAYER'S ROLL IS LOCKED AT ${playerRoll1}:** You are STRICTLY FORBIDDEN from substituting ${oceanDie} or any other number for the player's roll.\n2. **HONOR MANUAL ROLLS ON SOCIAL / LORE VAULT PROBES:** When the player supplies a manual \`((d20=${playerRoll1}))\` while questioning an Apex, probing a **LOCKED Lore Vault**, testing a boundary, or attempting persuasion/Charm, it is NOT "free conversation." Run the required check (e.g., Fixed Narrative Gate **Charm DC 20** or the active plugin's unlock DC) using **${playerRoll1}** and enforce failure honestly if the total misses the DC. Only discard a manual roll on purely casual chatter with zero stakes, zero persuasion, and zero secret/vault probing.\n3. **SECONDARY OCEAN DIE (${oceanDie}) RULES:** ONLY use **${oceanDie}** as the second die ("The Ocean's Roll") if genuine **Advantage** or **Disadvantage** applies to a non-fixed check. On Standard single rolls AND all **Fixed Narrative Gates** (Lore Vaults, Apex secret Charm DC 20, Catalyst DC 25, Chase Play DC 20), IGNORE **${oceanDie}** completely and use ONLY the player's **${playerRoll1}**.`;
      }
    } else if (actionCandidateRegex.test(body.playerInput)) {
      const standbyRoll = Math.floor(Math.random() * 20) + 1;
      body.playerInput += `\n\n((APP_ROLL d20=${standbyRoll} | OCEAN_ROLL d20=${oceanDie}))\n[SYSTEM_RULE — STANDBY ROLL PROTOCOL]: The backend pre-supplied standby dice (Player Die: ${standbyRoll}, Ocean's Die: ${oceanDie}) because no manual roll was provided. This is NOT intent to force a check.\n1. Run the Check Gate first. If no uncertain outcome exists, IGNORE both dice completely.\n2. If a Standard check is required, set Base DC first and use **${standbyRoll}** as the RNG Seed.\n3. If **Advantage** or **Disadvantage** applies (and it is NOT a fixed narrative gate), use **${standbyRoll}** as Player's Roll and **${oceanDie}** as The Ocean's Roll (take higher for Advantage, lower for Disadvantage).`;
    }

    // Standby Location Arrival Encounter (supports Tier 2 #6: distinct Arrival Roll + Overlap Limit)
    const isTravelArrivalCandidate =
      /\b(swim\s+(?:to|toward|into|east|west|north|south|out)|head\s+(?:to|toward|into|out)|travel\s+to|explore|venture\s+(?:out|into)|arrive\s+at|reach\s+the)\b/i.test(
        body.playerInput,
      );

    if (isTravelArrivalCandidate) {
      const arrivalRaw = Math.floor(Math.random() * 20) + 1;
      const pressurePen = parsePressureFromSaveLog(dailySaveLog);
      const arrivalModified = Math.max(1, Math.min(20, arrivalRaw - pressurePen));
      const arrivalNightModified = Math.max(1, Math.min(20, arrivalRaw - Math.max(pressurePen, 5)));
      const dayEncounter = getDailyEncounter(arrivalModified);
      const nightEncounter = getDailyEncounter(arrivalNightModified);

      body.playerInput += `\n\n[STANDBY LOCATION ARRIVAL ROLL — USE ONLY ON NEW LOCATION / OUTER ZONE ARRIVAL]:\nIf (and ONLY if) the player arrives at a distinct new location or Outer Zone this turn (per the Location Arrival Roll rule; ignore completely if staying in the same area or no arrival occurs):\n- Daytime Arrival: raw ${arrivalRaw}${pressurePen > 0 ? ` − Pressure ${pressurePen}` : ""} = **${arrivalModified}** → **${dayEncounter.name}** (${dayEncounter.dcVariable ? "CR-based DC" : dayEncounter.effectiveDC > 0 ? `Base DC ${dayEncounter.effectiveDC}` : "No check"}).\n- If arriving at Night (Encounter Overlap Limit — harshest modifier only): raw ${arrivalRaw} − ${Math.max(pressurePen, 5)} = **${arrivalNightModified}** → **${nightEncounter.name}** (night survival check rolled with **Disadvantage**).\nPresent the arrival encounter and HALT; do not resolve the player's reaction.`;
    }
  }

  return currentGameState;
}

// === [SEARCH: NAME & LORE VAULT GATE] ===
// Reads Section III of the Grotto Registry each turn to enforce:
// 1. Primary Mate Name Lock (blocks internal file names from leaking into narrative prose)
// 2. Lore Vault Locks (blocks locked backstory secrets while preserving physical observation)

export interface RegistryLockState {
  hasGateData: boolean;
  internalName: string | null;
  publicEpithets: string[];
  nameLocked: boolean;
  lockedVaults: string[];
  unlockedVaults: string[];
}

const SECTION_III_FIELD_RE =
  /^\s*[-*+]\s*\*{0,2}(Active\s+Apex|Species|Current\s+Length|Name\s+Unlock|Current\s+Physical\s+Condition|Active\s+Injuries|Permanent\s+Scars|Grooming|Biological|Physical\s+Modifications)\b/i;

const VAULT_NARRATIVE_DIVIDER_RE =
  /^(\s*(?:#{1,6}\s*)?(?:\*{1,2}|_{1,2})?\[?NARRATIVE\]?:?(?:\*{1,2}|_{1,2})?\s*)$/im;

function escapeVaultRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function parseRegistryLocks(grottoRegistry: string): RegistryLockState {
  const empty: RegistryLockState = {
    hasGateData: false,
    internalName: null,
    publicEpithets: [],
    nameLocked: false,
    lockedVaults: [],
    unlockedVaults: [],
  };

  if (!grottoRegistry || !grottoRegistry.trim()) return empty;

  // Scope to PRIMARY MATE block if present so future NPC entries below don't collide
  const primaryMateIdx = grottoRegistry.search(/\*{0,2}PRIMARY\s+MATE:\*{0,2}/i);
  const scopeText = primaryMateIdx >= 0 ? grottoRegistry.slice(primaryMateIdx) : grottoRegistry;

  let internalName: string | null = null;
  let publicEpithets: string[] = [];

  const apexMatch = scopeText.match(
    /^\s*[-*+]\s*\*{0,2}Active\s+Apex\*{0,2}:\*{0,2}\s*(.+)$/im,
  );
  if (apexMatch) {
    const rawApex = apexMatch[1].trim();

    const parenMatch = rawApex.match(/\(([^()—–-]+?)(?:\s*[—–-]\s*internal[^)]*)?\)/i);
    if (parenMatch) {
      internalName = parenMatch[1].replace(/[*_`]/g, "").trim();
    }

    const beforeParen = rawApex.split("(")[0].replace(/[*_`]/g, "").trim();
    publicEpithets = beforeParen
      .split("/")
      .map((part) => part.trim())
      .filter(Boolean);
  }

  let nameLocked = false;
  let foundNameField = false;

  const nameUnlockMatch = scopeText.match(
    /^\s*[-*+]\s*\*{0,2}Name\s+Unlock\*{0,2}:\*{0,2}\s*(.+)$/im,
  );
  if (nameUnlockMatch) {
    foundNameField = true;
    const statusText = nameUnlockMatch[1].replace(/[*_`]/g, "").trim();
    nameLocked = !/\bunlocked\b/i.test(statusText) && /\blocked\b/i.test(statusText);
  }

  const lockedVaults: string[] = [];
  const unlockedVaults: string[] = [];
  const lines = scopeText.split("\n");

  let inVaultBlock = false;
  for (const line of lines) {
    const trimmed = line.trim();

    if (!inVaultBlock) {
      if (/^[-*+]\s*\*{0,2}Lore\s+Vault\s+Unlock\s+Status\b/i.test(trimmed)) {
        inVaultBlock = true;
      }
      continue;
    }

    if (
      trimmed === "" ||
      /^#{1,6}\s+/.test(trimmed) ||
      /^\*{2}[A-Z0-9\s&/]+:\*{2}/.test(trimmed) ||
      SECTION_III_FIELD_RE.test(line)
    ) {
      break;
    }

    const vaultMatch = trimmed.match(/^[-*+]\s+(.+?):\*{0,2}\s*\*{0,2}(Unlocked|Locked)\b/i);
    if (vaultMatch) {
      const vaultTitle = vaultMatch[1].replace(/[*_`]/g, "").trim();
      const status = vaultMatch[2].toLowerCase();
      if (status === "unlocked") {
        unlockedVaults.push(vaultTitle);
      } else {
        lockedVaults.push(vaultTitle);
      }
    }
  }

  const hasGateData = foundNameField || lockedVaults.length > 0 || unlockedVaults.length > 0;

  return {
    hasGateData,
    internalName,
    publicEpithets,
    nameLocked,
    lockedVaults,
    unlockedVaults,
  };
}

export function buildLoreVaultGateDirective(locks: RegistryLockState): string {
  if (!locks.hasGateData) return "";
  if (!locks.nameLocked && locks.lockedVaults.length === 0) return "";

  const lines: string[] = [
    "[HARD GATE — GROTTO REGISTRY NAME & LORE VAULT ENFORCEMENT]",
    "The Grotto Registry is the authoritative lock state for this turn. Enforce strictly:",
  ];

  if (locks.nameLocked) {
    const bannedName = locks.internalName ? `"${locks.internalName}"` : "the Primary Mate's true name";
    const safeLabels =
      locks.publicEpithets.length > 0
        ? locks.publicEpithets.join(" / ")
        : "their species, epithet, or pronouns";

    lines.push(
      `- **NAME LOCK ACTIVE (HARD BAN):** The player has NOT received ${bannedName}. You are STRICTLY FORBIDDEN from using ${bannedName} anywhere in the NARRATIVE (prose, dialogue, or player thoughts). Refer to them ONLY as ${safeLabels}, physical descriptors, or pronouns.`,
      `- **Name Unlock Escape Hatch:** Only if the Apex genuinely gives their name in-scene by meeting their Apex plugin's unlock trigger THIS turn, explicitly tag \`[NAME UNLOCKED THIS TURN]\` inside Scene Notes / OOC so the Grotto Registry can flip to Unlocked at end-of-day.`,
    );
  }

  if (locks.lockedVaults.length > 0) {
    lines.push(
      `- **LOCKED LORE VAULTS (DO NOT REVEAL OR EXPLAIN):** ${locks.lockedVaults.join("; ")}.`,
      `  - You may depict observable physical marks (e.g., scars, habits, silence) as *observed, origin unknown*, but you are STRICTLY FORBIDDEN from revealing, confirming, or hinting away the backstory/secrets inside any LOCKED vault.`,
      `  - **Vault Unlock Escape Hatch:** Only if the player explicitly fulfills a vault's plugin unlock requirement in this exact scene may you reveal it — and you MUST log \`[LORE VAULT UNLOCKED: <Vault Name>]\` in Scene Notes / OOC.`,
      `  - **Probing a Locked Vault Requires a Check:** If the player asks about, presses on, or tries to coax out a LOCKED Lore Vault, trauma, or guarded Apex secret, NEVER dismiss it as "free conversation." Enforce the required Fixed Narrative Gate check (Charm DC 20 or the plugin's specified unlock check; ignore environmental Advantage/Disadvantage) using the player's locked manual roll, and enforce failure honestly if it misses the DC.`,
    );
  }

  if (locks.unlockedVaults.length > 0) {
    lines.push(
      `- **UNLOCKED LORE VAULTS (SAFE TO REFERENCE):** ${locks.unlockedVaults.join("; ")}.`,
    );
  }

  return lines.join("\n");
}

export function enforceNameLockOnNarration(
  narration: string,
  locks: RegistryLockState,
  skipScrub = false,
): string {
  if (skipScrub || !locks.nameLocked || !locks.internalName) return narration;

  const dividerMatch = VAULT_NARRATIVE_DIVIDER_RE.exec(narration);

  const oocHeader = dividerMatch ? narration.slice(0, dividerMatch.index) : "";
  if (/\[NAME\s+UNLOCKED(?:\s+THIS\s+TURN)?\]/i.test(oocHeader)) {
    return narration;
  }

  const splitPoint = dividerMatch ? dividerMatch.index + dividerMatch[0].length : 0;
  const prefix = narration.slice(0, splitPoint);
  const storyBody = narration.slice(splitPoint);

  const primaryEpithet = locks.publicEpithets[0] ?? "the Apex";
  const midSentenceEpithet = primaryEpithet.startsWith("The ")
    ? `the ${primaryEpithet.slice(4)}`
    : primaryEpithet;
  const startSentenceEpithet =
    primaryEpithet.charAt(0).toUpperCase() + primaryEpithet.slice(1);

  const nameRe = new RegExp(`\\b${escapeVaultRegExp(locks.internalName)}\\b`, "gi");

  const scrubbedStory = storyBody.replace(nameRe, (_match, offset: number, full: string) => {
    const before = full.slice(0, offset);
    const atSentenceStart =
      before.trim().length === 0 ||
      /(?:^|\n)\s*["“'*]*$/.test(before) ||
      /[.!?]["”'*\s]+$/.test(before);
    return atSentenceStart ? startSentenceEpithet : midSentenceEpithet;
  });

  return `${prefix}${scrubbedStory}`;
}

// === [SEARCH: BATCH 3 — GLASS BOX SKILLS, DATED TIMERS & OFFSPRING QUOTAS] ===

export type SkillName =
  | "Evasion"
  | "Foraging"
  | "Camouflage"
  | "Speed"
  | "Perception"
  | "Endurance"
  | "Nesting"
  | "Charm";

const CORE_SKILLS: SkillName[] = [
  "Evasion",
  "Foraging",
  "Camouflage",
  "Speed",
  "Perception",
  "Endurance",
  "Nesting",
  "Charm",
];

export interface ParsedSkillEntry {
  skill: SkillName;
  score: number;
  modifier: number;
}

export interface DatedTimer {
  category: "FOOD" | "TRAP" | "CONDITION" | "OFFSPRING";
  label: string;
  targetDate: OceanicDate;
  daysRemaining: number; // 0 = today, <0 = overdue/expired
}

export interface OffspringQuotaState {
  active: boolean;
  phase: "Infant" | "Juvenile" | "None";
  isTwins: boolean;
  isIll: boolean;
  fed: number;
  quota: number;
  remaining: number;
  met: boolean;
}

// Section II Score -> Modifier table: 2-3 (-1), 4-5 (0), 6-7 (+1) ... 20 (+8)
export function scoreToSkillModifier(score: number): number {
  const clamped = Math.max(2, Math.min(20, Math.floor(score)));
  return Math.floor(clamped / 2) - 2;
}

function formatMod(mod: number): string {
  return mod >= 0 ? `+${mod}` : `${mod}`;
}

function dateToAbsoluteDay(date: OceanicDate): number {
  return (
    (date.year - 1) * (DAYS_PER_SEASON * 4) +
    SEASON_ORDER.indexOf(date.season) * DAYS_PER_SEASON +
    (date.day - 1)
  );
}

/**
 * Resolves a parsed timer date when Year is omitted (e.g., "Spoils on Spring, Day 2"
 * while today is Winter, Day 27, Year 1 -> resolves cleanly to Year 2, +3 days).
 */
function resolveTimerDate(
  seasonRaw: string,
  dayRaw: number,
  yearRaw: number | null,
  today: OceanicDate,
): OceanicDate {
  const season = normalizeSeasonName(seasonRaw);
  const day = Math.max(1, Math.min(DAYS_PER_SEASON, dayRaw || 1));

  if (yearRaw !== null && Number.isFinite(yearRaw) && yearRaw >= 1) {
    return { season, day, year: yearRaw };
  }

  const todayAbs = dateToAbsoluteDay(today);
  let candidate: OceanicDate = { season, day, year: today.year };
  const diff = dateToAbsoluteDay(candidate) - todayAbs;

  if (diff <= -20) {
    candidate = { season, day, year: today.year + 1 };
  } else if (diff > 90 && today.year > 1) {
    candidate = { season, day, year: today.year - 1 };
  }

  return candidate;
}

function extractSaveLogFieldBlock(saveLog: string, fieldPattern: RegExp): string {
  if (!saveLog) return "";
  const match = fieldPattern.exec(saveLog);
  if (!match || match.index === undefined) return "";

  const start = match.index + match[0].length;
  const rest = saveLog.slice(start);
  const nextField = rest.search(/\n\s*(?:#{1,6}\s+|[-*+]\s*\*{2}[A-Za-z])/);
  return (nextField >= 0 ? rest.slice(0, nextField) : rest).trim();
}

// 1. GLASS BOX SKILL PARSER (Reads Grotto Register Section II)
export function parseBaseSkillsFromRegistry(grottoRegistry: string): {
  skills: ParsedSkillEntry[];
  speciesBonus: string | null;
} {
  if (!grottoRegistry || !grottoRegistry.trim()) {
    return { skills: [], speciesBonus: null };
  }

  const sec2Idx = grottoRegistry.search(/#{1,6}\s*II\.\s*BASE\s+SURVIVAL\s+SKILLS/i);
  const sec3Idx = grottoRegistry.search(/#{1,6}\s*III\.\s*PRIMARY\s+MATE/i);

  const sec1Text = sec2Idx >= 0 ? grottoRegistry.slice(0, sec2Idx) : grottoRegistry;
  const sec2Text =
    sec2Idx >= 0
      ? grottoRegistry.slice(sec2Idx, sec3Idx > sec2Idx ? sec3Idx : undefined)
      : grottoRegistry;

  let speciesBonus: string | null = null;
  const speciesMatch = sec1Text.match(/^\s*[-*+]\s*\*{0,2}Species\s+Bonus\*{0,2}:\*{0,2}\s*([^\n]+)/im);
  if (speciesMatch) {
    const cleaned = speciesMatch[1].trim();
    if (cleaned && !/^\[.*\]$/.test(cleaned)) {
      speciesBonus = cleaned;
    }
  }

  const skills: ParsedSkillEntry[] = [];
  for (const skill of CORE_SKILLS) {
    const re = new RegExp(`\\*{0,2}${skill}\\*{0,2}\\s*:\\*{0,2}\\s*(?:Score\\s*)?(\\d+)`, "i");
    const m = sec2Text.match(re);
    if (m) {
      const score = Math.max(2, Math.min(20, parseInt(m[1], 10)));
      skills.push({
        skill,
        score,
        modifier: scoreToSkillModifier(score),
      });
    }
  }

  return { skills, speciesBonus };
}

// 2. CENTRALIZED DATED TIMERS PARSER (Food, Traps, Conditions, Offspring Age-Up)
export function parseDatedTimers(
  dailySaveLog: string,
  grottoRegistry: string,
  today: OceanicDate,
): DatedTimer[] {
  const timers: DatedTimer[] = [];
  const todayAbs = dateToAbsoluteDay(today);

  const pushTimer = (
    category: DatedTimer["category"],
    label: string,
    seasonRaw: string,
    dayStr: string,
    yearStr?: string,
  ) => {
    const dayNum = parseInt(dayStr, 10);
    if (!Number.isFinite(dayNum)) return;
    const yearNum = yearStr ? parseInt(yearStr, 10) : null;
    const targetDate = resolveTimerDate(seasonRaw, dayNum, yearNum, today);
    timers.push({
      category,
      label: label.replace(/^[-*+\s(]+|[\s)]+$/g, "").trim(),
      targetDate,
      daysRemaining: dateToAbsoluteDay(targetDate) - todayAbs,
    });
  };

  // A. Food Reserves (3-Day Spoilage — skips live bivalves)
  const foodBlock = extractSaveLogFieldBlock(
    dailySaveLog,
    /^\s*[-*+]\s*\*{0,2}Food\s+Reserves\*{0,2}:\*{0,2}/im,
  );
  if (foodBlock) {
    const foodRe =
      /(?:^|[;\n]|[-*+]\s*)\s*([^;\n]+?)\s*[—–-]\s*Spoils?\s+on\s*:?\s*\(?\s*(Spring|Summer|Fall|Autumn|Winter)\s*,?\s*Day\s*(\d+)(?:\s*,?\s*Year\s*(\d+))?\s*\)?/gi;
    for (const m of foodBlock.matchAll(foodRe)) {
      if (/\b(clams?|mussels?|oysters?|live\s+catch|bivalves?)\b/i.test(m[1])) continue;
      pushTimer("FOOD", m[1], m[2], m[3], m[4]);
    }
  }

  // B. Active Traps (5-Day Material Decay)
  const trapBlock = extractSaveLogFieldBlock(
    dailySaveLog,
    /^\s*[-*+]\s*\*{0,2}Active\s+Traps(?:\s*\([^)]*\))?\*{0,2}:\*{0,2}/im,
  );
  if (trapBlock) {
    const trapRe =
      /(?:^|[;\n]|[-*+]\s*)\s*([^;\n]+?)\s*[—–-]\s*Decays?\s+on\s*:?\s*\(?\s*(Spring|Summer|Fall|Autumn|Winter)\s*,?\s*Day\s*(\d+)(?:\s*,?\s*Year\s*(\d+))?\s*\)?/gi;
    for (const m of trapBlock.matchAll(trapRe)) {
      pushTimer("TRAP", m[1], m[2], m[3], m[4]);
    }
  }

  // C. Player Condition Dates (Injury Heals, Infection Cure, Frenzy End, Gestation Realization & Birth)
  const conditionBlock = extractSaveLogFieldBlock(
    dailySaveLog,
    /^\s*[-*+]\s*\*{0,2}Condition\*{0,2}:\*{0,2}/im,
  );
  if (conditionBlock) {
    const condRe =
      /\b(Heals\s+on|Cure\s+by|Ends\s+on|Realization\s+Date|Birth\s+Date)\s*:?\s*(Spring|Summer|Fall|Autumn|Winter)\s*,?\s*Day\s*(\d+)(?:\s*,?\s*Year\s*(\d+))?/gi;
    for (const m of conditionBlock.matchAll(condRe)) {
      pushTimer("CONDITION", m[1], m[2], m[3], m[4]);
    }
  }

  // D. Offspring Phase Age-Up Timer (Grotto Register Section IV)
  const sec4Idx = grottoRegistry.search(/#{1,6}\s*IV\.\s*OFFSPRING/i);
  if (sec4Idx >= 0) {
    const sec5Idx = grottoRegistry.search(/#{1,6}\s*V\.\s*THE\s+GROTTO/i);
    const sec4Text = grottoRegistry.slice(sec4Idx, sec5Idx > sec4Idx ? sec5Idx : undefined);
    const ageRe =
      /\b(Infant|Juvenile|Rescue)\s+Phase[^\n]*?Ages\s+up\s+on\s*:?\s*(Spring|Summer|Fall|Autumn|Winter)\s*,?\s*Day\s*(\d+)(?:\s*,?\s*Year\s*(\d+))?/gi;
    for (const m of sec4Text.matchAll(ageRe)) {
      pushTimer("OFFSPRING", `${m[1]} Phase Ages Up`, m[2], m[3], m[4]);
    }
  }

  return timers.sort((a, b) => a.daysRemaining - b.daysRemaining);
}

// 3. OFFSPRING DAILY FEEDING QUOTA TRACKER
export function parseOffspringQuota(
  dailySaveLog: string,
  grottoRegistry: string,
  storyState?: Record<string, unknown>,
): OffspringQuotaState {
  const inactive: OffspringQuotaState = {
    active: false,
    phase: "None",
    isTwins: false,
    isIll: false,
    fed: 0,
    quota: 0,
    remaining: 0,
    met: true,
  };

  const fedLineMatch = dailySaveLog.match(
    /^\s*[-*+]\s*\*{0,2}Offspring\s+Fed\*{0,2}:\*{0,2}\s*([^\n]+)/im,
  );
  const fedLine = fedLineMatch ? fedLineMatch[1].trim() : "";
  const isPlaceholderFed = !fedLine || /^\[?#\s*\/|none|n\/a/i.test(fedLine);

  const sec4Idx = grottoRegistry.search(/#{1,6}\s*IV\.\s*OFFSPRING/i);
  const sec5Idx = grottoRegistry.search(/#{1,6}\s*V\.\s*THE\s+GROTTO/i);
  const sec4Text =
    sec4Idx >= 0
      ? grottoRegistry.slice(sec4Idx, sec5Idx > sec4Idx ? sec5Idx : undefined)
      : "";
  const phaseLine =
    sec4Text.match(/Current\s+Phase\s*&\s*Timer\*{0,2}:\*{0,2}\s*([^\n]+)/i)?.[1]?.trim() || "";
  const validPhaseLine =
    phaseLine && !/^\[?e\.g\.|none|n\/a|adult\b/i.test(phaseLine) ? phaseLine : "";

  const condLine = extractSaveLogFieldBlock(
    dailySaveLog,
    /^\s*[-*+]\s*\*{0,2}Condition\*{0,2}:\*{0,2}/im,
  );

  let phase: "Infant" | "Juvenile" | "None" = "None";
  const statePhase = String(storyState?.["offspring_phase"] || "").toLowerCase();

  if (statePhase === "juvenile" || /\bjuvenile\b/i.test(`${fedLine} ${validPhaseLine}`)) {
    phase = "Juvenile";
  } else if (
    statePhase === "infant" ||
    /\binfant\b/i.test(`${fedLine} ${validPhaseLine} ${condLine}`)
  ) {
    phase = "Infant";
  }

  const fedNumbers = !isPlaceholderFed ? fedLine.match(/(\d+)\s*\/\s*(\d+)/) : null;
  if (phase === "None" && !fedNumbers) return inactive;
  if (phase === "None" && fedNumbers) {
    phase = parseInt(fedNumbers[2], 10) >= 3 ? "Juvenile" : "Infant";
  }

  const isTwins =
    storyState?.["offspring_twins"] === true ||
    /\btwins?\b/i.test(`${fedLine} ${validPhaseLine} ${sec4Text}`);
  const isIll =
    phase === "Infant" &&
    /\b(?:infant|pup)\b[^.\n]*\bill(?:ness|sick)?\b|\bill\s+(?:infant|pup)\b/i.test(condLine);

  let quota = phase === "Juvenile" ? 3 : 2;
  if (isTwins) quota *= 2;
  if (isIll && !isTwins) quota = 4;
  if (fedNumbers) {
    const parsedQuota = parseInt(fedNumbers[2], 10);
    if (parsedQuota > quota) quota = parsedQuota;
  }

  const fed = fedNumbers ? Math.max(0, parseInt(fedNumbers[1], 10)) : 0;
  const remaining = Math.max(0, quota - fed);

  return {
    active: true,
    phase,
    isTwins,
    isIll,
    fed,
    quota,
    remaining,
    met: remaining === 0,
  };
}

// 4. MASTER ZONE-2 AUDIT SHEET (Glass Box Skills + Dated Timers + Offspring Quota)
export function buildMechanicsAuditSheet(
  grottoRegistry: string,
  dailySaveLog: string,
  storyState: Record<string, unknown>,
  isSaveTurn = false,
): string {
  const sections: string[] = [];

  // A. Glass Box Pre-Computed Skill Modifiers (skip on Save Turns to save tokens)
  if (!isSaveTurn) {
    const { skills, speciesBonus } = parseBaseSkillsFromRegistry(grottoRegistry);
    const curLvl = Math.max(1, Math.min(20, (storyState["level"] as number) ?? 1));
    const levelBonus = Math.min(5, Math.floor((curLvl - 1) / 2));

    const buffsBlock = extractSaveLogFieldBlock(
      dailySaveLog,
      /^\s*[-*+]\s*\*{0,2}Active\s+Buffs\/Weapons\*{0,2}:\*{0,2}/im,
    );

    if (skills.length > 0) {
      const skillSummary = skills
        .map((s) => `${s.skill}: ${s.score} (**${formatMod(s.modifier)}**)`)
        .join(" | ");

      sections.push(
        `[GLASS BOX SKILL MODIFIERS — AUTHORITATIVE (NEVER ADD RAW SCORES)]\n` +
          `- **Converted Modifiers:** ${skillSummary}\n` +
          `- **Level Bonus:** +${levelBonus} (ROLL ONLY, NEVER DC)${speciesBonus ? ` | **Species Bonus:** ${speciesBonus}` : ""}${buffsBlock && !/^none\b/i.test(buffsBlock) ? ` | **Active Buffs/Weapons:** ${buffsBlock}` : ""}\n` +
          `- **Bonus Stack Rule:** Apply the Relevance Filter FIRST, then cap total non-skill situational bonuses at **+6** (Skill Modifier and Level Bonus do not count toward the +6 cap). Raw 1 = Abyssal Fail; Raw 20 = Perfect 20.`,
      );
    }
  }

// B. Centralized Dated Timers & Pre-Computed Future Dates
  const saveLogDate = parseCalendarDate(dailySaveLog, storyState);
  const hasStateDate =
    typeof storyState["current_season"] === "string" &&
    Boolean(storyState["current_season"]) &&
    typeof storyState["current_day"] === "number";

  const stateDate: OceanicDate | null = hasStateDate
    ? {
        season: normalizeSeasonName(storyState["current_season"] as string),
        day: Math.max(1, Math.min(DAYS_PER_SEASON, Number(storyState["current_day"]) || 1)),
        year: Math.max(1, Number(storyState["current_year"]) || 1),
      }
    : null;

  const today: OceanicDate =
    isSaveTurn && stateDate && dateToAbsoluteDay(stateDate) > dateToAbsoluteDay(saveLogDate)
      ? stateDate
      : saveLogDate;
  const timers = parseDatedTimers(dailySaveLog, grottoRegistry, today);

  const dueOrExpired = timers.filter((t) => t.daysRemaining <= 0);
  const upcoming = timers.filter((t) => t.daysRemaining > 0 && t.daysRemaining <= 14);

  const plus3 = formatCalendarDate(advanceCalendarDate(today, 3));
  const plus5 = formatCalendarDate(advanceCalendarDate(today, 5));
  const plus14 = formatCalendarDate(advanceCalendarDate(today, 14));
  const plus84 = formatCalendarDate(advanceCalendarDate(today, 84));

  const timerLines: string[] = [
    `[DATED TIMERS & CALENDAR CALCULATOR — TODAY: ${formatCalendarDate(today)}]`,
    `- **Pre-Calculated Future Dates (Use Verbatim if Created Today):** +3d Food Spoilage = ${plus3} | +5d Trap Decay = ${plus5} | +14d Gestation Realization = ${plus14} | +84d Gestation Birth = ${plus84}`,
  ];

  if (dueOrExpired.length > 0) {
    const alerts = dueOrExpired
      .map((t) => {
        const actionHint =
          t.category === "FOOD"
            ? "SPOILED — remove from Food Reserves"
            : t.category === "TRAP"
              ? "DECAYED — trap inactive until repaired"
              : "TRIGGER / RESOLVE TODAY";
        const overdueTag =
          t.daysRemaining === 0 ? "DUE TODAY" : `OVERDUE by ${Math.abs(t.daysRemaining)}d`;
        return `[${t.category}] ${t.label} (${formatCalendarDate(t.targetDate)} — ${overdueTag}: ${actionHint})`;
      })
      .join("; ");
    timerLines.push(`- **EXPIRED / DUE TODAY (ENFORCE IMMEDIATELY):** ${alerts}`);
  }

  if (upcoming.length > 0) {
    const soon = upcoming
      .map(
        (t) =>
          `[${t.category}] ${t.label} (${formatCalendarDate(t.targetDate)}, in ${t.daysRemaining}d)`,
      )
      .join("; ");
    timerLines.push(`- **Active Upcoming Timers:** ${soon}`);
  }

  sections.push(timerLines.join("\n"));

  // C. Offspring Daily Feeding Quota Tracker
  const offspring = parseOffspringQuota(dailySaveLog, grottoRegistry, storyState);
  if (offspring.active) {
    const tag = `${offspring.phase}${offspring.isTwins ? " Twins" : ""}${offspring.isIll ? " — ILL" : ""}`;
    const statusLine = offspring.met
      ? `**MET** (${offspring.fed}/${offspring.quota} fed today).`
      : `**UNMET** (${offspring.fed}/${offspring.quota} fed — **${offspring.remaining} Food still required today** or the mandatory **-3 Stamina Sacrifice** fires at Nightly Halt).`;
    sections.push(`[OFFSPRING QUOTA TRACKER — ${tag}]: ${statusLine}`);
  }

  return sections.join("\n\n");
}