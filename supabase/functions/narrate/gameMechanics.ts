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
  return lower === 'proceed' || lower.startsWith('proceed ') || lower.startsWith('proceed.') ||
    lower.startsWith('proceed!') || lower.startsWith('proceed:') ||
    lower.includes('proceed to morning') || lower.includes('proceed with morning') ||
    lower.includes('proceed to next day') || lower.startsWith('load save game') ||
    lower.startsWith('load save') || lower.startsWith('load game') ||
    lower.startsWith('resume game') || lower.startsWith('resume from save') ||
    lower.includes('load save game') || lower.includes('load save') ||
    lower.startsWith('start game') || lower.startsWith('start the game') ||
    lower.startsWith('begin game') || lower.startsWith('begin the game') ||
    lower.startsWith("let's play") || lower.startsWith('lets play') || lower === 'start' ||
    lower.includes('start game') || lower.includes('start the game') || lower.includes('begin game');
};

// === [SEARCH: BEDTIME / NIGHTLY HALT DETECTOR] ===
export const isNightlyHalt = (text: string) => {
  // const (locked e/e Chestnut): cleaned lowercase copy of what the player typed
  const lower = text.trim().toLowerCase();

  // Negation Guard: stops accidental triggers if the player is still awake
  // (e.g., "I'm too shaken to go to sleep yet" or "Before I go to sleep, I check the cave")
  const isNotSleepingYet =
    /\b(before\s+i\s+(?:go\s+to\s+)?sleep|too\s+\w+\s+to\s+(?:go\s+to\s+)?sleep|can'?t\s+(?:go\s+to\s+)?sleep|unable\s+to\s+sleep|won'?t\s+(?:go\s+to\s+)?sleep|not\s+(?:ready\s+to\s+|going\s+to\s+)?sleep|don'?t\s+want\s+to\s+sleep)\b/i.test(
      lower
    );

  // If the player explicitly says they aren't sleeping yet, stop here and return false
  if (isNotSleepingYet) return false;

  // || (Dominant Agouti "OR" gate): if ANY single phrase below shows up, trigger Nightly Halt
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
    lower.includes("close my eyes and sleep")
  );
};

/**
 * Backend Time Clock Telemetry for the 6-phase ladder:
 * Morning -> Late Morning -> Noon -> Afternoon -> Evening -> Night (~35 turns/day)
 * Works WITH the Markdown Living Clock, Slow Clock, and Travel Route rules.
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
    (m) => m.role === "assistant" || m.role === "narrator"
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
      /Year\s+\d+\s*[-—]\s*(Late\s+Morning|Morning|Noon|Midday|Afternoon|Evening|Dusk|Night)/i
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
      playerInput
    );

  const isTravelIntent =
    /\b(swim\s+(?:back|home|to|toward|east|west|north|south)|head\s+(?:back|home|to|toward)|travel\s+to|return\s+to\s+the\s+grotto|leave\s+for|journey\s+to|skip\s+to\s+arrival)\b/i.test(
      playerInput
    );

  const isQuietMoment =
    /\b(cuddle|curl\s+up|groom|grooming|nestle|whisper|rest\s+against|lean\s+against|hold\s+(?:him|her|them)|quietly|stillness|nuzzle|stroke|pet|stay\s+close)\b/i.test(
      playerInput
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
  let clean = rawPlayerInput
    .replace(/\n?\[MANDATORY SYSTEM DIRECTIVE[\s\S]*$/i, "")
    .replace(/\n?\(\(APP_ROLL[^)]*\)\)/gi, "")
    .replace(/\n?\[WEATHER LOCK[^\]]*\]/gi, "")
    .replace(/\n?\[STAMINA PENDING[^\]]*\]/gi, "")
    .replace(/\n?\[TIME CLOCK TELEMETRY[^\]]*\]/gi, "")
    .replace(/\(\([^()]*\)\)/g, "")
    .trim();
  if (clean === "") return "";

  // 2. Pure system/bookkeeping commands carry no roleplay prose to gate.
  const lower = clean.toLowerCase();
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

/**
 * Server-Side Math: Calculates the encounter outcome and Effective DC based on the final modified d20 roll.

 * The Tier & CR Difficulty Model (Static DCs):
 * CR 1 (Tier 1) = DC 12 | CR 3 = DC 14 | CR 5 (Tier 2) = DC 18
 * CR 10 = DC 22 | CR 15 (Tier 3) = DC 26 | CR 20 = DC 30
 */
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
 * Runs the Nightly Halt (Calendar Rollover + Markov weather), Day Start Anchor
 * (Encounter Bag + Pressure + Absence + Proceed directive), Summary, Save,
 * Maintenance Chat, and Cooperative 2-Die Standby Roll blocks.
 */
export function applyCommandInterceptors(body: NarrateRequest, dailySaveLog = ""): string {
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

    body.playerInput += `\n\n[MANDATORY SYSTEM DIRECTIVE: The player has initiated the Nightly Halt.
    [SERVER CALENDAR OVERRIDE]: Date rolls over from ${formatCalendarDate(todayDate)} to **${tomorrowFormatted}**. Use **${tomorrowFormatted}** verbatim.
    [SERVER MATH OVERRIDE]: Tomorrow's weather roll is ${weatherRoll} on 1d10 -> Condition: ${weather.name}. Effect: ${weather.effect}.
    [SAVE LOG WEATHER OVERWRITE]: Tomorrow's "Ocean Condition" is locked as "${weather.name} — ${weather.effect}". Do NOT recycle yesterday's weather.

    Follow this EXACT two-part structure and then STOP:

    PART 1 — CLOSING BEDTIME VIGNETTE (1–2 short paragraphs ONLY):
- If the player wrote bedtime roleplay (a nightmare, restlessness, sleepily seeking out the Primary Mate, etc.), respond directly to their scene as they drift off and show a brief, quiet glimpse of the Apex's reaction.
- If they kept it brief, give a quiet camera pan showing what the Apex does as the player sleeps (watching the entrance, pacing, settling closer) OR—only occasionally, when it feels earned—drop a subtle atmospheric tease of something moving in the dark outside that the character sleeps through.
- [NO MIND-READING GUARD]: NPCs cannot read unspoken thoughts or dreams; they may only react to observable physical cues (shivering, gill rhythm, distressed scent, shifting closer) or quoted dialogue.
- [FADE-TO-BLACK FENCE]: Stay strictly in TONIGHT. NEVER narrate dawn, waking up, morning light, or tomorrow's weather in prose. Do NOT print an OOC block, Stat Tracker, or dice rolls in Part 1.

    PART 2 — HARD SYSTEM WALL & FRIENDLY MAINTENANCE WINDOW:
- Print a horizontal divider (---) right after the vignette.
- Print the Weather Calculation block using the exact server-provided values (${weatherRoll}, ${weather.name}, ${weather.effect}).
- Drop into your warm, co-conspiratorial GM persona (the player's biggest fan and story partner): react warmly in 1–2 brief sentences to today's events, optionally drop a tiny *Behind the Screen* peek into the Apex's lingering emotional state from today (STRICTLY ZERO SPOILERS for locked backstory, unreached bond tiers, or tomorrow's encounter), state tomorrow's rolled-over date (**${tomorrowFormatted}**), and invite the player to request their **Narrative Summary**, update their **Daily Save Log** / **Grotto Register**, chat OOC, or type **Proceed** whenever they are ready for morning.
- HARD STOP immediately after the Maintenance Window sign-off. Do NOT resume narrative gameplay.]`;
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

    body.playerInput += `\n\n[MANDATORY SYSTEM DIRECTIVE: The player has typed Proceed.
    [SERVER MATH OVERRIDE]: The backend has rolled ${rollBreakdown} on 1d20 for the Morning Encounter.
    The resulting encounter is: ${encounter.name}.
    ${encounter.description}
    ${dcInstruction}
    ${pressureUpdateLine}
    ${absenceVerdict.directive ? `\n    ${absenceVerdict.directive}` : ""}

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

    const nextPressure = body.storyState["next_pressure_count"];
    const pressureSaveLock =
      typeof nextPressure === "number"
        ? `\n[SAVE LOG PRESSURE OVERWRITE]: Set the Pressure field to **${nextPressure}** (Encounter Penalty: ${getPressurePenalty(nextPressure) > 0 ? `-${getPressurePenalty(nextPressure)}` : "0"}) based on today's resolved encounter.`
        : "";

    body.playerInput += `\n\n[MANDATORY SYSTEM DIRECTIVE FOR DAILY SAVE LOG]:\nThe player has commanded a save. You MUST output an updated Daily Save Log capturing all events, wound penalties, supplies consumed, and time progression. Format strictly according to Tab 2 specifications in a clean Markdown code block with zero conversational filler.\n[SAVE LOG WEATHER OVERWRITE]: Write the "Ocean Condition" line using the server-locked condition for the CURRENT day — "${(body.storyState["weather_condition"] as string) || "Standard"} — ${(body.storyState["weather_effect"] as string) || "Standard conditions."}" — exactly as provided in story state. Do NOT recycle a previous day's weather.${pressureSaveLock}\n[STAMINA TIMING LOCK]: Apply ONLY overnight rest/healing/fire quartz bonuses. You are STRICTLY FORBIDDEN from deducting the -2 Morning Wake-Up Stamina cost during Save Log generation. Record the player's rested Stamina and write "(-2 pending at Proceed)" next to it.`;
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
    const hasManualRoll = /\b(d20|roll|rolled)\s*[:=]?\s*\d+|\(\(d20\s*=\s*\d+\)\)/i.test(body.playerInput);
    const actionCandidateRegex =
      /\b(attack|strike|bite|dodge|evade|flee|hide|sneak|swim|chase|forage|hunt|search|build|craft|dig|heal|sing|avoid|restrain|lunge|climb|pry|scavenge|track|leap|dart|patrol|explore|inspect|investigate|convince|persuade|soothe|calm)\b/i;

    const oceanDie = Math.floor(Math.random() * 20) + 1;

    if (hasManualRoll) {
      // Player supplied their own d20; supply only the server-rolled Ocean's Die for Advantage/Disadvantage
      body.playerInput += `\n\n((OCEAN_ROLL d20=${oceanDie}))\n[SYSTEM_RULE — COOPERATIVE OCEAN DIE]: The player supplied a manual d20. Run the Check Gate first. If the check has **Advantage** or **Disadvantage** (and is NOT a fixed narrative gate), use **${oceanDie}** as The Ocean's Roll alongside the player's die (take higher for Advantage, lower for Disadvantage). If it is a Standard single roll or no check is needed, ignore ((OCEAN_ROLL d20=${oceanDie})).`;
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