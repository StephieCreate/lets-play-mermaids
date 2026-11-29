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