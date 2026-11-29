// === [SEARCH: DEEPSEEK FLASH MODULE] ===
// Dedicated modifier module for DeepSeek Flash (deepseek-flash).
// Keeps Flash-specific prompt rails and reasoning settings isolated from DeepSeek V4 Pro & other APIs.

// Type alias (breed standard): defines the shape of the tuning package returned to index.ts
export interface DeepSeekFlashTuning {
  extraSystemNote: string;
  reasoningEffort: "none" | "low" | "high";
}

// === [SEARCH: FLASH MODEL DETECTOR] ===
// Pure function (DNA test): returns true ONLY when the player is running deepseek-flash (or legacy Flash aliases)
export function isDeepSeekFlash(model?: string | null): boolean {
  if (!model) return false;
  const normalized = model.trim().toLowerCase();
  return (
    normalized === "deepseek-flash" ||
    normalized === "deepseek-v4-flash" ||
    normalized === "deepseek-v4-flash-vision-exp"
  );
}

// === [SEARCH: SAVE TURN DETECTOR] ===
export function isSaveOrMaintenanceInput(playerInput?: string | null): boolean {
  if (!playerInput) return false;
  return /\b(save|daily save log|grotto register|narrative summary|end of day|close the day|wrap up the day)\b/i.test(
    playerInput
  );
}

// === [SEARCH: FLASH NORMAL RP RAIL] ===
// Constant (const — locked allele): stops Flash from over-policing, inventing hoops, or chaining run-on sentences
const FLASH_RP_RAIL = `
[MODEL TUNING — DEEPSEEK FLASH PACING & PROSE RAIL]
- Follow the active rules cleanly without over-explaining, over-auditing, or inventing extra mechanical hoops.
- Never argue with or stall explicit player agency. Honor declared actions, travel, and scene exits directly.
- Keep rolls, difficulty, and consequences strictly proportional to the scene — do not overcompensate or pad mechanics.
- NO RUN-ON CHAINS: Never glue more than two clauses together with ", and" in a single sentence. Split ", and" splices into clean, separate sentences.
- SENTENCE RHYTHM: Never stack three long sentences (20+ words) in a row. After a rolling sensory sentence, drop into one or two short, blunt declarative sentences (4–12 words) to give the scene impact and breath.
- DECISIVE VERBS (MODULE 5): Strictly ban filter words — never write "seems," "seeming," "appears," "appearing," "tries to," or "as if." State the physical action directly.
`.trim();

// === [SEARCH: FLASH SAVE AUDIT OVERRIDE] ===
// Constant (const — locked allele): breaks Flash's copy-paste autopilot so Bond XP & XP actually update on save
const FLASH_SAVE_AUDIT = `
[MODEL TUNING — DEEPSEEK FLASH SAVE AUDIT (MANDATORY)]
You are updating the player's end-of-day records.
DO NOT copy-paste the old pinned [DAILY SAVE LOG] verbatim and only bump the day counter. The pinned log is YESTERDAY'S starting state and is now OUTDATED.

Before outputting the updated [DAILY SAVE LOG], you MUST first write a brief 4-line [END-OF-DAY LEDGER] pulling the FINAL numbers from the MOST RECENT [SYSTEM CALCULATION] and Stat Tracker at the bottom of today's chat:
1. XP: [Yesterday's Save Log XP] -> [Today's Final XP from last turn] (list sources earned today)
2. Bond XP: [Yesterday's Save Log Bond XP] -> [Today's Final Bond XP from last turn] (list beats earned today)
3. Vitals & Inventory: [Current HP, Stamina, and items gained/used today]
4. Today's Key Events: [2-3 short bullets of what actually happened today]

Then generate the updated [DAILY SAVE LOG] using ONLY the reconciled numbers and events from your ledger above. Every stat (XP, Bond XP, HP, Stamina, Location, Inventory) MUST match the final turn of today's chat.
`.trim();

// === [SEARCH: BUILD FLASH TUNING PACKAGE] ===
// Main helper called by index.ts before sending the request to DeepSeek
export function getDeepSeekFlashTuning(
  playerInput: string,
  isMaintenanceMode = false
): DeepSeekFlashTuning {
  const isSaveTurn = isMaintenanceMode || isSaveOrMaintenanceInput(playerInput);

  if (isSaveTurn) {
    // High reasoning strictly for math, ledger reconciliation, and save logs
    return {
      extraSystemNote: FLASH_SAVE_AUDIT,
      reasoningEffort: "high",
    };
  }

  // Lighter reasoning for regular RP scenes so Flash stays natural instead of overthinking
  // TIP: If "low" still feels too stiff during normal scenes, swap "low" to "none" right here!
  return {
    extraSystemNote: FLASH_RP_RAIL,
    reasoningEffort: "low",
  };
}