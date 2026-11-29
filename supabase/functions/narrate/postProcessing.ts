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
  // Protect fenced code blocks from all rewrites
  const fenceRegex = /```[\s\S]*?```|~~~[\s\S]*?~~~/g;
  const fences: string[] = [];
  let working = text.replace(fenceRegex, (fence) => {
    fences.push(fence);
    return `\u0000FENCE${fences.length - 1}\u0000`;
  });

  // 1. Unwrap bold around headings: **### Title** / **## Title** etc.
  working = working.replace(/\*\*\s*(#{1,6}\s+[^\n*]+?)\s*\*\*/g, "$1");

  // 2. Ensure a space after heading hashes (but keep fences protected)
  working = working.replace(/^(#{1,6})([^#\s\n])/gm, "$1 $2");

  // 3. Blank line above headings (except at start / after another heading)
  working = working.replace(/([^\n\u0000])\n(#{1,6}\s)/g, "$1\n\n$2");

  // 4. Blank line below headings (heading line followed by non-blank text)
  working = working.replace(/(^#{1,6}[^\n]*\n)(?=[^\n\u0000])/gm, "$1\n");

  // Restore fenced code blocks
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

// === [SEARCH: AUTHORITATIVE STAT, LEVEL, BOND & HEART EVENT ENGINE] ===
const POST_NARRATIVE_DIVIDER_RE =
  /^(\s*(?:#{1,6}\s*)?(?:\*{1,2}|_{1,2})?[?NARRATIVE]?:?(?:\*{1,2}|_{1,2})?\s*)$/im;

const COMBAT_DRAIN_REASON_RE =
  /\b(combat|fight|fighting|brawl|spar|sparring|chase|apex\s+threat|hostile\s+mer-?folk|predator\s+clash|clash)\b/i;

const ADAPTATION_MILESTONE_LEVELS = new Set([4, 8, 12, 16, 20]);

const LEGACY_MARKS_RE =
  /Legacy\s+Marks?\s*:\*{0,2}\s*(?:[^|\n]*\|\s*\[?\s*(?:Marks?\s*)?)?\[?\s*(\d+)/i;

/**
 * v5.14.1 Level Bonus: +0 at Level 1, +1 every two levels gained, capped at +5.
 * (Lvl 1-2: +0 | Lvl 3-4: +1 | Lvl 5-6: +2 | Lvl 7-8: +3 | Lvl 9-10: +4 | Lvl 11-20: +5)
 */
export function computeLevelBonus(level: number): number {
  const clamped = Math.max(1, Math.min(20, Math.floor(level)));
  return Math.min(5, Math.floor((clamped - 1) / 2));
}

function parseSignedInt(raw: string): number {
  const normalized = raw.replace(/[−–]/g, "-").replace(/[^\d+-]/g, "");
  return parseInt(normalized, 10) || 0;
}

/**
 * Authoritative post-turn state engine:
 * - Reads Block 1 Audit lines FIRST (Stamina Audit / Health Audit) with Combat Double-Dip Guard
 *   and Starvation Overflow (-1 HP when taking negative Stamina at 0).
 * - Enforces Global Level 20 cap, Level Bonus (+5 cap), Biological Adaptation milestones,
 *   and the 500-XP Legacy Mark loop.
 * - Enforces Bond Level 20 hard lock and the even-level Heart Event QUEUED -> FIRED queue.
 * - Restricts parsing to Block 1 & Block 2 (never lets story prose hijack stats).
 */
export function applyStatUpdatesFromNarration(
  narration: string,
  storyState: Record<string, unknown>,
  dailySaveLog: string,
): void {
  // 1. Seed from Daily Save Log first if storyState hasn't been initialized yet
  if (storyState["hp"] === undefined && dailySaveLog) {
    const sMatch = dailySaveLog.match(/\*\*Stamina:\*\*\s*(\d+)\s*\/\s*(\d+)/i);
    if (sMatch) {
      storyState["stamina"] = parseInt(sMatch[1], 10);
      storyState["max_stamina"] = parseInt(sMatch[2], 10);
    }
    const hMatch = dailySaveLog.match(/\*\*Health:\*\*\s*(\d+)\s*\/\s*(\d+)/i);
    if (hMatch) {
      storyState["hp"] = parseInt(hMatch[1], 10);
      storyState["max_hp"] = parseInt(hMatch[2], 10);
    }
    const lMatch = dailySaveLog.match(/\*\*Global Level:\*\*\s*(\d+)/i);
    if (lMatch) storyState["level"] = Math.max(1, Math.min(20, parseInt(lMatch[1], 10)));
    const xMatch = dailySaveLog.match(/\*\*Current XP:\*\*\s*(\d+)\s*\/\s*(\d+)/i);
    if (xMatch) storyState["xp"] = Math.max(0, parseInt(xMatch[1], 10));
    const bLvl = dailySaveLog.match(/\*\*Bond Level:\*\*\s*(\d+)/i);
    if (bLvl) storyState["bond_level"] = Math.max(1, Math.min(20, parseInt(bLvl[1], 10)));
    const bXp = dailySaveLog.match(/\*\*Bond XP:\*\*\s*(\d+)\s*\/\s*(\d+)/i);
    if (bXp) storyState["bond_xp"] = Math.max(0, parseInt(bXp[1], 10));
    const legMatch = dailySaveLog.match(LEGACY_MARKS_RE);
    if (legMatch) storyState["legacy_marks"] = Math.max(0, parseInt(legMatch[1], 10));
  }

  const maxStm = (storyState["max_stamina"] as number) ?? 10;
  const maxHp = (storyState["max_hp"] as number) ?? 10;
  const startStm = Math.max(0, Math.min(maxStm, (storyState["stamina"] as number) ?? maxStm));
  const startHp = Math.max(0, Math.min(maxHp, (storyState["hp"] as number) ?? maxHp));
  const prevLvl = Math.max(1, Math.min(20, (storyState["level"] as number) ?? 1));
  const prevBondLvl = Math.max(1, Math.min(20, (storyState["bond_level"] as number) ?? 1));

  // Isolate mechanical blocks (Block 1 CALC + Block 2 OOC) — ignore story prose below NARRATIVE
  const dividerMatch = POST_NARRATIVE_DIVIDER_RE.exec(narration);
  const metaSection = dividerMatch ? narration.slice(0, dividerMatch.index) : narration;

  // Skip live delta parsing if this turn is just printing a fenced Save Log or Summary code block
  const isFencedDocumentTurn =
    !dividerMatch &&
    /^\s*```(?:markdown)?\s*\n[\s\S]*?(?:DAILY SAVE LOG|NARRATIVE SUMMARY|GROTTO REGISTER)/i.test(
      narration.trim(),
    );
  if (isFencedDocumentTurn) {
    storyState["level_bonus"] = computeLevelBonus(prevLvl);
    return;
  }

  // Extract structured Stat Tracker line (fallback authority when audit lines aren't present)
  const trackerLine =
    metaSection.match(/\*\*Stat Tracker:\*\*([^\n]+)/i)?.[1] ??
    metaSection.match(/Stat Tracker:([^\n]+)/i)?.[1];

  // --- 2. STAMINA ENGINE (Block 1 Stamina Audit > Stat Tracker > Natural OOC) ---
  const staminaAuditRe =
    /Stamina\s+Audit\*{0,2}:\*{0,2}\s*\[?\s*(\d+)\s*\]?\s*(?:->|→|=>)\s*\[?\s*([+−–-]?\d+)\s*\]?\s*(?:->|→|=>)\s*\[?\s*(\d+)\s*\]?(?:\s*\(([^)\n]*)\))?/gi;
  const staminaAudits = [...metaSection.matchAll(staminaAuditRe)];

  let starvationOverflowTriggered = false;

  if (staminaAudits.length > 0) {
    let runningStm = startStm;
    let combatDrainAppliedThisTurn = false;

    for (const match of staminaAudits) {
      const delta = parseSignedInt(match[2]);
      const reason = (match[4] || "").trim();

      // Combat Double-Dip Guard: one fight = -1 Stamina, once per turn
      if (delta < 0 && COMBAT_DRAIN_REASON_RE.test(reason)) {
        if (combatDrainAppliedThisTurn) continue;
        combatDrainAppliedThisTurn = true;
      }

      // Starvation Overflow: negative drain while already at 0 Stamina overflows into -1 HP
      if (runningStm === 0 && delta < 0) {
        starvationOverflowTriggered = true;
      }

      runningStm = Math.max(0, Math.min(maxStm, runningStm + delta));
    }

    storyState["stamina"] = runningStm;
  } else if (trackerLine) {
    const stm = trackerLine.match(/Stm\s*\[?\s*(\d+)\s*\/\s*(\d+)\s*\]?/i);
    if (stm) {
      storyState["stamina"] = Math.max(0, Math.min(maxStm, parseInt(stm[1], 10)));
    }
  } else {
    const natStm = metaSection.match(/\bStamina:\s*(\d+)\s*\/\s*(\d+)/i);
    if (natStm) {
      storyState["stamina"] = Math.max(0, Math.min(maxStm, parseInt(natStm[1], 10)));
    } else {
      const stmDelta = metaSection.match(/([+−-]\d+)\s*Stamina/i);
      if (stmDelta) {
        const delta = parseSignedInt(stmDelta[1]);
        if (startStm === 0 && delta < 0) starvationOverflowTriggered = true;
        storyState["stamina"] = Math.max(0, Math.min(maxStm, startStm + delta));
      }
    }
  }

  // --- 3. HEALTH ENGINE (Block 1 Health Audit > Stat Tracker > Natural OOC) ---
  const healthAuditRe =
    /Health\s+Audit\*{0,2}:\*{0,2}\s*\[?\s*(\d+)\s*\]?\s*(?:->|→|=>)\s*\[?\s*([+−–-]?\d+)\s*\]?\s*(?:->|→|=>)\s*\[?\s*(\d+)\s*\]?(?:\s*\(([^)\n]*)\))?/gi;
  const healthAudits = [...metaSection.matchAll(healthAuditRe)];

  let starvationDamageAlreadyLogged = false;

  if (healthAudits.length > 0) {
    let runningHp = startHp;
    for (const match of healthAudits) {
      const delta = parseSignedInt(match[2]);
      const reason = (match[4] || "").trim();
      if (delta < 0 && /starv/i.test(reason)) {
        starvationDamageAlreadyLogged = true;
      }
      runningHp = Math.max(0, Math.min(maxHp, runningHp + delta));
    }
    if (starvationOverflowTriggered && !starvationDamageAlreadyLogged) {
      runningHp = Math.max(0, runningHp - 1);
    }
    storyState["hp"] = runningHp;
  } else if (trackerLine) {
    const hp = trackerLine.match(/HP\s*\[?\s*(\d+)\s*\/\s*(\d+)\s*\]?/i);
    if (hp) {
      let nextHp = Math.max(0, Math.min(maxHp, parseInt(hp[1], 10)));
      if (starvationOverflowTriggered && nextHp === startHp) {
        nextHp = Math.max(0, nextHp - 1);
      }
      storyState["hp"] = nextHp;
    }
  } else {
    const natHp = metaSection.match(/\b(?:Health|HP):\s*(\d+)\s*\/\s*(\d+)/i);
    if (natHp) {
      storyState["hp"] = Math.max(0, Math.min(maxHp, parseInt(natHp[1], 10)));
    } else {
      const hpDelta = metaSection.match(/([+−-]\d+)\s*(?:Health|HP)\b/i);
      let nextHp = startHp;
      if (hpDelta) nextHp = Math.max(0, Math.min(maxHp, nextHp + parseSignedInt(hpDelta[1])));
      if (starvationOverflowTriggered && !hpDelta) nextHp = Math.max(0, nextHp - 1);
      storyState["hp"] = nextHp;
    }
  }

  storyState["game_over_triggered"] = ((storyState["hp"] as number) ?? maxHp) <= 0;

  // --- 4. GLOBAL XP, LEVEL 20 CAP, ADAPTATION MILESTONES & LEGACY MARKS ---
  let curLvl = prevLvl;
  let curXp = Math.max(0, (storyState["xp"] as number) ?? 0);
  let legacyMarks = Math.max(0, (storyState["legacy_marks"] as number) ?? 0);

  let parsedLvlFromTracker = false;
  if (trackerLine) {
    const lvlMatch = trackerLine.match(
      /Lvl\s*\[?\s*(\d+)\s*\]?\s*\(\s*XP\s*\[?\s*(\d+)\s*\/\s*(\d+)/i,
    );
    if (lvlMatch) {
      curLvl = Math.max(1, Math.min(20, parseInt(lvlMatch[1], 10)));
      curXp = Math.max(0, parseInt(lvlMatch[2], 10));
      parsedLvlFromTracker = true;
    }
  }

  if (!parsedLvlFromTracker) {
    const naturalXpTot = metaSection.match(/Current XP:\s*(\d+)\s*\/\s*(\d+)/i);
    if (naturalXpTot) {
      curXp = Math.max(0, parseInt(naturalXpTot[1], 10));
    } else {
      const xpDelta = metaSection.match(/(?<!Bond\s)([+−-]\d+)\s*(?:Character\s+|Global\s+|Survival\s+)?XP(?!\s*to)/i);
      if (xpDelta && !/Bond/i.test(xpDelta[0])) {
        curXp = Math.max(0, curXp + parseSignedInt(xpDelta[1]));
      }
    }
  }

  // Enforce [Level] x 100 rollover (reset to 0 on level-up per v5.14.1)
  if (curLvl < 20) {
    const xpNeeded = curLvl * 100;
    if (curXp >= xpNeeded) {
      curLvl = Math.min(20, curLvl + 1);
      curXp = 0;
    }
  } else {
    // Level 20 Legacy Loop: every 500 XP awards +1 Legacy Mark
    while (curXp >= 500) {
      curXp -= 500;
      legacyMarks += 1;
    }
  }

  // Track Legacy Mark spending / explicit updates
  const explicitMarks = metaSection.match(LEGACY_MARKS_RE);
  if (explicitMarks) {
    legacyMarks = Math.max(0, parseInt(explicitMarks[1], 10));
  } else if (/-\s*1\s*Legacy\s+Mark|Legacy\s+Mark\s+(?:spent|deducted|used)/i.test(metaSection)) {
    legacyMarks = Math.max(0, legacyMarks - 1);
  }

  // Track Biological Adaptation milestones (Levels 4, 8, 12, 16, 20)
  if (curLvl > prevLvl) {
    for (let lv = prevLvl + 1; lv <= curLvl; lv++) {
      if (ADAPTATION_MILESTONE_LEVELS.has(lv)) {
        storyState["adaptation_milestone_pending"] = lv;
      }
    }
  } else if (/\[ADAPTATION\s+(?:COMPLETE|APPLIED|RESOLVED)\]/i.test(metaSection)) {
    storyState["adaptation_milestone_pending"] = null;
  }

  storyState["level"] = curLvl;
  storyState["xp"] = curXp;
  storyState["level_bonus"] = computeLevelBonus(curLvl);
  storyState["legacy_marks"] = legacyMarks;

  // --- 5. BOND XP, LEVEL 20 HARD LOCK & HEART EVENT QUEUE (QUEUED -> FIRED) ---
  let curBondLvl = prevBondLvl;
  let curBondXp = Math.max(0, (storyState["bond_xp"] as number) ?? 0);

  let parsedBond = false;
  if (trackerLine) {
    const bondMatch = trackerLine.match(
      /Bond\s*\[?\s*(\d+)\s*\]?\s*\(\s*(?:Bond\s*)?XP\s*\[?\s*(\d+)\s*\/\s*(\d+)/i,
    );
    if (bondMatch) {
      curBondLvl = Math.max(1, Math.min(20, parseInt(bondMatch[1], 10)));
      curBondXp = Math.max(0, parseInt(bondMatch[2], 10));
      parsedBond = true;
    }
  }

  if (!parsedBond) {
    const naturalBondTot =
      metaSection.match(/Current Bond:\s*(?:Level\s*)?(\d+)\s*\(\s*(\d+)\s*\/\s*(\d+)/i) ??
      metaSection.match(/Bond Level:\s*(\d+)[^\n]*?\(\s*(\d+)\s*\/\s*(\d+)/i);
    if (naturalBondTot) {
      curBondLvl = Math.max(1, Math.min(20, parseInt(naturalBondTot[1], 10)));
      curBondXp = Math.max(0, parseInt(naturalBondTot[2], 10));
    } else {
      const bondDelta = metaSection.match(/([+−-]\d+)\s*Bond\s*XP/i);
      if (bondDelta && curBondLvl < 20) {
        curBondXp = Math.max(0, curBondXp + parseSignedInt(bondDelta[1]));
      }
    }
  }

  // Enforce [Current Bond Level] x 10 rollover (reset to 0 on level-up) + Level 20 hard lock
  if (curBondLvl >= 20) {
    curBondLvl = 20;
    curBondXp = 0;
  } else {
    const bondNeeded = curBondLvl * 10;
    if (curBondXp >= bondNeeded) {
      curBondLvl = Math.min(20, curBondLvl + 1);
      curBondXp = 0;
    }
  }

  storyState["bond_level"] = curBondLvl;
  storyState["bond_xp"] = curBondXp;

  // Heart Event Queue state machine (even Bond levels: 2, 4, 6, ..., 20)
  const existingQueue = Array.isArray(storyState["queued_heart_events"])
    ? (storyState["queued_heart_events"] as number[]).filter((n) => typeof n === "number")
    : [];

  // Mark a queued Heart Event as FIRED if the AI flagged it in Block 1/2
  const firedMatch = metaSection.match(
    /\[HEART\s+EVENT\s+FIRED(?:\s*:\s*(?:Level\s*)?(\d+))?\]|Heart\s+Event\s*\(?(?:Level\s*)?(\d+)\)?\s*[:—-]\s*(?:FIRED|RESOLVED|TRIGGERED)/i,
  );
  if (firedMatch && existingQueue.length > 0) {
    const specificLevel = parseInt(firedMatch[1] || firedMatch[2] || "", 10);
    if (Number.isFinite(specificLevel)) {
      const idx = existingQueue.indexOf(specificLevel);
      if (idx >= 0) existingQueue.splice(idx, 1);
    } else {
      existingQueue.shift(); // Clear the oldest queued Heart Event
    }
    storyState["heart_event_status"] = existingQueue.length > 0 ? "QUEUED" : "FIRED";
  }

  // Queue any newly crossed even Bond level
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