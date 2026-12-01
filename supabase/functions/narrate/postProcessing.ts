export const SCENE_ANALYSIS_PATTERN = /<scene_analysis>[\s\S]*?<\/scene_analysis>\s*/gi;

/**
 * Non-Destructive Markdown Sanitizer: repairs ONLY syntax that breaks rendering.
 * - Unwraps accidental bold around headings: **### Title** -> ### Title
 * - Ensures a space after heading hashes: ###Title -> ### Title
 * - Guarantees clean blank-line separation around headings
 * NEVER touches heading levels, bold field labels, nested bullets, dividers,
 * or fenced code blocks (their contents pass through untouched).
 */
export function sanitizeMarkdownLayout(text: string): string {
  const fenceRegex = /```[\s\S]*?```|~~~[\s\S]*?~~~/g;
  const fences: string[] = [];
  let working = text.replace(fenceRegex, (fence) => {
    fences.push(fence);
    return `\u0000FENCE${fences.length - 1}\u0000`;
  });

  working = working.replace(/\*\*\s*(#{1,6}\s+[^\n*]+?)\s*\*\*/g, "$1");
  working = working.replace(/^(#{1,6})([^#\s\n])/gm, "$1 $2");
  working = working.replace(/([^\n\u0000])\n(#{1,6}\s)/g, "$1\n\n$2");
  working = working.replace(/(^#{1,6}[^\n]*\n)(?=[^\n\u0000])/gm, "$1\n");

  return working.replace(/\u0000FENCE(\d+)\u0000/g, (_, i: string) => fences[parseInt(i, 10)]);
}

/**
 * Backend Anatomy & Buoyancy Gate: Scrubs accidental human/bipedal nouns and
 * standing/walking verbs out of the AI's response and replaces them with
 * merfolk/aquatic equivalents (floating, treading, drifting, hovering, tail/fluke).
 */
export function enforceAquaticAnatomy(text: string): string {
  return text
    // 1. Multi-word idioms & posture phrases first
    .replace(/\b(drop|drops|dropped|dropping|fall|falls|fell|falling|sink|sinks|sank|sinking)\s+to\s+(your|his|her|their)\s+knees\b/gi, "$1 to the silt, tail coiling beneath")
    .replace(/\b(get|gets|got|getting|rise|rises|rose|rising|scramble|scrambles|scrambled|scrambling)\s+to\s+(your|his|her|their)\s+feet\b/gi, "$1 upward, treading water")
    .replace(/\bto\s+(your|his|her|their)\s+feet\b/gi, "into a steady hover")
    .replace(/\bon\s+(your|his|her|their)\s+feet\b/gi, "treading water")
    .replace(/\bon\s+(your|his|her|their)\s+knees\b/gi, "coiled low against the silt")
    .replace(/\bbetween\s+(your|his|her|their)\s+(legs|thighs)\b/gi, "against the base of $1 tail")
    .replace(/\b(wrap|wraps|wrapped|wrapping)\s+(your|his|her|their)\s+legs\b/gi, "$1 $2 tail")
    .replace(/\b(part|parts|parted|parting)\s+(your|his|her|their)\s+(legs|thighs)\b/gi, "shift $2 tail")

    // 2. "Standing / Stand / Stood" -> floating, treading, drifting, hovering
    .replace(/\bstanding\s+(still|frozen|rigid|motionless|quietly|silently)\b/gi, "floating $1")
    .replace(/\bstanding\s+(guard|watch)\b/gi, "treading $1")
    .replace(/\bstanding\s+(over|above|before|beside|near|by|in|at|against)\b/gi, "hovering $1")
    .replace(/\bstanding\s+(there|here|tall|up|upright)\b/gi, "treading water $1")
    .replace(/\bstanding\b(?!\s+water)/gi, "floating")
    .replace(/\bstood\s+(still|frozen|rigid|motionless)\b/gi, "floated $1")
    .replace(/\bstood\s+(over|above|before|beside|near|by|in|at|against)\b/gi, "hovered $1")
    .replace(/\bstood\s+(up|tall|upright|there|here)\b/gi, "drifted $1")
    .replace(/\bstands\s+(over|above|before|beside|near|by|in|at|against|tall|up|still)\b/gi, "hovers $1")
    .replace(/\bstand\s+(up|tall|still|over|before|beside|near|by)\b/gi, "tread water $1")

    // 3. Walking / Stepping / Kneeling -> drifting, gliding, coiling
    .replace(/\bwalking\b/gi, "drifting")
    .replace(/\bwalked\b/gi, "drifted")
    .replace(/\bwalks\b/gi, "drifts")
    .replace(/\bstepping\s+(back|forward|closer|away|into|toward|towards)\b/gi, "drifting $1")
    .replace(/\bstepped\s+(back|forward|closer|away|into|toward|towards)\b/gi, "drifted $1")
    .replace(/\bsteps\s+(back|forward|closer|away|into|toward|towards)\b/gi, "drifts $1")
    .replace(/\bkneeling\b/gi, "coiling low")
    .replace(/\bknelt\b/gi, "coiled low")
    .replace(/\bbarefoot\b/gi, "bare-finned")
    .replace(/\bfootsteps\b/gi, "tail-strokes")

    // 4. Anatomical nouns (when preceded by possessive pronouns so measurement words like "10 feet" aren't touched)
    .replace(/\b(your|his|her|their)\s+knees\b/gi, "the bend of $1 tail")
    .replace(/\b(your|his|her|their)\s+feet\b/gi, "$1 tail fluke")
    .replace(/\b(your|his|her|their)\s+foot\b/gi, "$1 fluke")
    .replace(/\b(your|his|her|their)\s+ankles\b/gi, "$1 narrow tail-stock")
    .replace(/\b(your|his|her|their)\s+ankle\b/gi, "$1 tail-stock")
    .replace(/\b(your|his|her|their)\s+toes\b/gi, "$1 fin-tips")
    .replace(/\b(your|his|her|their)\s+shins\b/gi, "$1 lower scales")
    .replace(/\b(your|his|her|their)\s+calves\b/gi, "$1 tail muscle")
    .replace(/\b(your|his|her|their)\s+thighs\b/gi, "$1 upper tail")
    .replace(/\b(your|his|her|their)\s+legs\b/gi, "$1 tail")
    .replace(/\b(your|his|her|their)\s+leg\b/gi, "$1 tail");
}

// === [SEARCH: STAT TRACKER-ONLY STATE ENGINE] ===
const ADAPTATION_MILESTONE_LEVELS = new Set([4, 8, 12, 16, 20]);

/**
 * v5.14.1 Level Bonus: +0 at Level 1, +1 every two levels gained, capped at +5.
 * (Lvl 1-2: +0 | Lvl 3-4: +1 | Lvl 5-6: +2 | Lvl 7-8: +3 | Lvl 9-10: +4 | Lvl 11-20: +5)
 */
export function computeLevelBonus(level: number): number {
  const clamped = Math.max(1, Math.min(20, Math.floor(level)));
  return Math.min(5, Math.floor((clamped - 1) / 2));
}

function stripFormatting(text: string): string {
  return text.replace(/[*_~`]/g, "").split("[").join("").split("]").join("");
}

/**
 * Safely isolates Block 1 + Block 2 above the NARRATIVE heading using a plain line scan.
 * Never depends on bracket-escaped regexes and can never false-match a blank line.
 */
function extractMetaBeforeNarrative(narration: string): {
  meta: string;
  hasNarrativeHeading: boolean;
} {
  const lines = narration.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (trimmed.length > 0 && trimmed.length <= 40) {
      const lettersOnly = trimmed.replace(/[^A-Za-z]/g, "").toUpperCase();
      if (lettersOnly === "NARRATIVE") {
        return { meta: lines.slice(0, i).join("\n"), hasNarrativeHeading: true };
      }
    }
  }
  return { meta: narration, hasNarrativeHeading: false };
}

/**
 * Authoritative Stat Tracker-Only Engine:
 * - Seeds once from Daily Save Log if storyState is uninitialized.
 * - On live turns, pulls Stm, HP, Lvl, XP, Bond, and Bond XP EXCLUSIVELY from the
 *   Block 2 `Stat Tracker:` line so natural-language prose can never hijack stats.
 * - Enforces Level 20 cap, Level Bonus (+5 cap), Biological Adaptation milestones,
 *   Legacy Marks, Bond Level 20 hard lock, and the Heart Event QUEUED -> FIRED queue.
 */
export function applyStatUpdatesFromNarration(
  narration: string,
  storyState: Record<string, unknown>,
  dailySaveLog: string,
): void {
  // 1. Seed once from Daily Save Log if storyState hasn't been initialized yet
  if (storyState["hp"] === undefined && dailySaveLog) {
    const cleanSave = stripFormatting(dailySaveLog);
    const sMatch = cleanSave.match(/\bStamina:\s*(\d+)\s*\/\s*(\d+)/i);
    if (sMatch) {
      storyState["stamina"] = parseInt(sMatch[1], 10);
      storyState["max_stamina"] = parseInt(sMatch[2], 10);
    }
    const hMatch = cleanSave.match(/\bHealth:\s*(\d+)\s*\/\s*(\d+)/i);
    if (hMatch) {
      storyState["hp"] = parseInt(hMatch[1], 10);
      storyState["max_hp"] = parseInt(hMatch[2], 10);
    }
    const lMatch = cleanSave.match(/\bGlobal\s+Level:\s*(?:Level\s*)?(\d+)/i);
    if (lMatch) storyState["level"] = Math.max(1, Math.min(20, parseInt(lMatch[1], 10)));
    const xMatch = cleanSave.match(/\bCurrent\s+XP:\s*(\d+)\s*\/\s*(\d+)/i);
    if (xMatch) storyState["xp"] = Math.max(0, parseInt(xMatch[1], 10));
    const bLvl = cleanSave.match(/\bBond\s+Level:\s*(?:Level\s*)?(\d+)/i);
    if (bLvl) storyState["bond_level"] = Math.max(1, Math.min(20, parseInt(bLvl[1], 10)));
    const bXp = cleanSave.match(/\bBond\s+XP:\s*(\d+)\s*\/\s*(\d+)/i);
    if (bXp) storyState["bond_xp"] = Math.max(0, parseInt(bXp[1], 10));
    const legMatch = cleanSave.match(/Legacy\s+Marks?\s*:\s*(?:[^|\n]*\|\s*(?:Marks?\s*)?)?(\d+)/i);
    if (legMatch) storyState["legacy_marks"] = Math.max(0, parseInt(legMatch[1], 10));
  }

  const prevLvl = Math.max(1, Math.min(20, (storyState["level"] as number) ?? 1));
  const prevBondLvl = Math.max(1, Math.min(20, (storyState["bond_level"] as number) ?? 1));

  // Isolate Block 1 + Block 2 cleanly
  const { meta, hasNarrativeHeading } = extractMetaBeforeNarrative(narration);

  // Skip fenced Save Log / Summary / Register output turns
  const isFencedDocumentTurn =
    !hasNarrativeHeading &&
    /^\s*```(?:markdown)?\s*\n[\s\S]*?(?:DAILY SAVE LOG|NARRATIVE SUMMARY|GROTTO REGISTER)/i.test(
      narration.trim(),
    );
  if (isFencedDocumentTurn) {
    storyState["level_bonus"] = computeLevelBonus(prevLvl);
    return;
  }

  const cleanMeta = stripFormatting(meta);
  const trackerLine = cleanMeta.match(/Stat\s+Tracker:\s*([^\n]+)/i)?.[1];

  // If this turn has no Stat Tracker line (e.g., Maintenance Window chat or OOC Q&A),
  // keep existing stats untouched.
  if (!trackerLine) {
    storyState["level_bonus"] = computeLevelBonus(prevLvl);
    return;
  }

  // --- 2. PULL DIRECTLY FROM STAT TRACKER LINE ---
  const stm = trackerLine.match(/\bStm\s*(\d+)\s*\/\s*(\d+)/i);
  if (stm) {
    const maxStm = Math.max(1, parseInt(stm[2], 10));
    storyState["max_stamina"] = maxStm;
    storyState["stamina"] = Math.max(0, Math.min(maxStm, parseInt(stm[1], 10)));
  }

  const hp = trackerLine.match(/\bHP\s*(\d+)\s*\/\s*(\d+)/i);
  if (hp) {
    const maxHp = Math.max(1, parseInt(hp[2], 10));
    storyState["max_hp"] = maxHp;
    storyState["hp"] = Math.max(0, Math.min(maxHp, parseInt(hp[1], 10)));
  }
  storyState["game_over_triggered"] = ((storyState["hp"] as number) ?? 10) <= 0;

  let curLvl = prevLvl;
  let curXp = Math.max(0, (storyState["xp"] as number) ?? 0);
  let legacyMarks = Math.max(0, (storyState["legacy_marks"] as number) ?? 0);

  const lvlMatch = trackerLine.match(/\bLvl\s*(\d+)\s*\(\s*XP\s*(\d+)\s*\/\s*(\d+)/i);
  if (lvlMatch) {
    curLvl = Math.max(1, Math.min(20, parseInt(lvlMatch[1], 10)));
    curXp = Math.max(0, parseInt(lvlMatch[2], 10));
  }

  // Enforce Level 20 cap & rollover
  if (curLvl < 20) {
    if (curXp >= curLvl * 100) {
      curLvl = Math.min(20, curLvl + 1);
      curXp = 0;
    }
  } else {
    while (curXp >= 500) {
      curXp -= 500;
      legacyMarks += 1;
    }
  }

  const explicitMarks = cleanMeta.match(
    /Legacy\s+Marks?\s*:\s*(?:[^|\n]*\|\s*(?:Marks?\s*)?)?(\d+)/i,
  );
  if (explicitMarks) {
    legacyMarks = Math.max(0, parseInt(explicitMarks[1], 10));
  } else if (/-\s*1\s*Legacy\s+Mark|Legacy\s+Mark\s+(?:spent|deducted|used)/i.test(cleanMeta)) {
    legacyMarks = Math.max(0, legacyMarks - 1);
  }

  // Biological Adaptation Milestones (Levels 4, 8, 12, 16, 20)
  if (curLvl > prevLvl) {
    for (let lv = prevLvl + 1; lv <= curLvl; lv++) {
      if (ADAPTATION_MILESTONE_LEVELS.has(lv)) {
        storyState["adaptation_milestone_pending"] = lv;
      }
    }
  } else if (/ADAPTATION\s+(?:COMPLETE|APPLIED|RESOLVED)/i.test(cleanMeta)) {
    storyState["adaptation_milestone_pending"] = null;
  }

  storyState["level"] = curLvl;
  storyState["xp"] = curXp;
  storyState["level_bonus"] = computeLevelBonus(curLvl);
  storyState["legacy_marks"] = legacyMarks;

  // --- 3. BOND LEVEL, HARD LOCK AT 20 & HEART EVENT QUEUE ---
  let curBondLvl = prevBondLvl;
  let curBondXp = Math.max(0, (storyState["bond_xp"] as number) ?? 0);

  const bondMatch = trackerLine.match(/\bBond\s*(\d+)\s*\(\s*(?:Bond\s*)?XP\s*(\d+)\s*\/\s*(\d+)/i);
  if (bondMatch) {
    curBondLvl = Math.max(1, Math.min(20, parseInt(bondMatch[1], 10)));
    curBondXp = Math.max(0, parseInt(bondMatch[2], 10));
  }

  if (curBondLvl >= 20) {
    curBondLvl = 20;
    curBondXp = 0;
  } else if (curBondXp >= curBondLvl * 10) {
    curBondLvl = Math.min(20, curBondLvl + 1);
    curBondXp = 0;
  }

  storyState["bond_level"] = curBondLvl;
  storyState["bond_xp"] = curBondXp;

  const existingQueue = Array.isArray(storyState["queued_heart_events"])
    ? (storyState["queued_heart_events"] as number[]).filter((n) => typeof n === "number")
    : [];

  const firedMatch = cleanMeta.match(
    /HEART\s+EVENT\s+FIRED(?:\s*:\s*(?:Level\s*)?(\d+))?|Heart\s+Event\s*\(?(?:Level\s*)?(\d+)\)?\s*[:—-]\s*(?:FIRED|RESOLVED|TRIGGERED)/i,
  );
  if (firedMatch && existingQueue.length > 0) {
    const specificLevel = parseInt(firedMatch[1] || firedMatch[2] || "", 10);
    if (Number.isFinite(specificLevel)) {
      const idx = existingQueue.indexOf(specificLevel);
      if (idx >= 0) existingQueue.splice(idx, 1);
    } else {
      existingQueue.shift();
    }
    storyState["heart_event_status"] = existingQueue.length > 0 ? "QUEUED" : "FIRED";
  }

  if (curBondLvl > prevBondLvl) {
    for (let lv = prevBondLvl + 1; lv <= curBondLvl; lv++) {
      if (lv % 2 === 0 && !existingQueue.includes(lv)) {
        existingQueue.push(lv);
      }
    }
  }

  storyState["queued_heart_events"] = existingQueue;
  if (existingQueue.length > 0) {
    storyState["heart_event_status"] = "QUEUED";
  } else if (storyState["heart_event_status"] !== "FIRED") {
    storyState["heart_event_status"] = "NONE";
  }
}