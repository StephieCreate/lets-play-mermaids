// === [SEARCH: DEEPSEEK FLASH MODULE] ===
// Dedicated modifier module for DeepSeek Flash (deepseek-flash).
// Keeps Flash-specific prompt rails and reasoning settings isolated from DeepSeek V4 Pro & other APIs.

export interface DeepSeekFlashTuning {
  extraSystemNote: string;
  reasoningEffort: "none" | "low" | "high";
}

// === [SEARCH: FLASH MODEL DETECTOR] ===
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
const FLASH_RP_RAIL = `
[MODEL TUNING — DEEPSEEK FLASH AGENCY, PROSE & LEAN BLOCK RAIL]
1. STRICT PLAYER AGENCY (ZERO GOD-MODDING / ZERO PUPPETEERING):
   - NEVER invent unrequested physical actions, decisions, dialogue, physical touch, or intimacy for the player character ("you").
   - If the player asks a question or declares ONE action, resolve ONLY that exact declared action, show the environment and the Apex's/NPCs' observable reactions, and HARD STOP to hand control back.
   - NEVER puppet the player through follow-up steps (e.g., do NOT write her taking his hand, swimming to a new spot, pressing into his chest, lingering against him, or speaking words she did not type). If an NPC extends a hand or makes an offer, STOP right there and let the player decide how to respond.
   - Build depth through atmosphere, physical space, and NPC behavior — NEVER by piloting the player across extra beats.

2. LEAN SYSTEM BLOCKS (MATCH PRO — NO VISIBLE SCRATCHPAD):
   - BLOCK 1 ([SYSTEM CALCULATION]): Keep every bullet crisp and minimal (one short line per field: Action, Skill Used, Effective DC, Condition, Roll(s), Final Sum, Outcome, plus 1-line Stamina/Health/Absence Audits ONLY when changed). Do NOT add parenthetical essays, Relevance Filter monologues, or extra Food/XP/Bond breakdown paragraphs.
   - BLOCK 2 (### OOC RESPONSE / GM NOTE): Print ONLY the 8 mandatory header bullets (Current Date, Current Location, Setting Anchor, Memory Lock, Wishlist, Time Clock, NIGHTLY HALT STATE, Stat Tracker).
   - STRICTLY FORBIDDEN in visible output: NEVER print "Director's cut", "containment valve", "Emotional stakes", "Location & drift check", "Scale & physics", "Entity lock", "Bond & pacing check", or "Anatomy & buoyancy" checklists in Block 2. Keep all internal auditing silent (or wrap any private check strictly inside <scene_analysis>...</scene_analysis> tags so it is hidden from the player).
   - MANUAL ROLL LOCK: If the player supplies a manual roll (e.g. ((d20=14))), LOCK the player's roll to that exact number. NEVER substitute it with the Ocean's secondary die, reroll, or average. On Fixed Narrative Gates (Lore Vault probes, Apex secret Charm DC 20, Catalyst DC 25, Chase Play DC 20), use ONLY the player's manual die and enforce failure honestly if it misses the DC — probing a locked vault or persuading an Apex is NEVER "free conversation."

3. PROSE DISCIPLINE:
   - NO RUN-ON CHAINS: Never glue more than two clauses with ", and" in one sentence. Split ", and" splices into clean separate sentences.
   - SENTENCE RHYTHM: Never stack three long sentences (20+ words) in a row. Follow rolling sensory lines with short, blunt declarative sentences (4–12 words).
   - DECISIVE VERBS (MODULE 5): Never write "seems," "seeming," "appears," "appearing," "tries to," or "as if."
`.trim();

// === [SEARCH: FLASH SAVE AUDIT OVERRIDE] ===
const FLASH_SAVE_AUDIT = `
[MODEL TUNING — DEEPSEEK FLASH SAVE AUDIT (MANDATORY)]
You are updating the player's end-of-day records.
DO NOT copy-paste the old pinned [DAILY SAVE LOG] verbatim and only bump the day counter. The pinned log is YESTERDAY'S starting state and is now OUTDATED.

Before outputting the updated [DAILY SAVE LOG], reconcile these 4 numbers silently (or inside <scene_analysis>...</scene_analysis>) from the MOST RECENT Stat Tracker at the bottom of today's chat:
1. XP: Yesterday's Save Log XP -> Today's Final XP
2. Bond XP: Yesterday's Save Log Bond XP -> Today's Final Bond XP
3. Vitals & Inventory: Current HP, Stamina, and items gained/used today
4. Today's Key Events: 2-3 short beats of what actually happened today

Then output ONLY the clean updated [DAILY SAVE LOG] Markdown code block using those reconciled numbers. Every stat (XP, Bond XP, HP, Stamina, Location, Inventory) MUST match the final turn of today's chat.
`.trim();

// === [SEARCH: BUILD FLASH TUNING PACKAGE] ===
export function getDeepSeekFlashTuning(
  playerInput: string,
  isMaintenanceMode = false
): DeepSeekFlashTuning {
  const isSaveTurn = isMaintenanceMode || isSaveOrMaintenanceInput(playerInput);

  if (isSaveTurn) {
    return {
      extraSystemNote: FLASH_SAVE_AUDIT,
      reasoningEffort: "high",
    };
  }

  return {
    extraSystemNote: FLASH_RP_RAIL,
    reasoningEffort: "low",
  };
}