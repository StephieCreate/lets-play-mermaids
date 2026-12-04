import { createClient } from "npm:@supabase/supabase-js@2.57.4";

// ============================================================================
// RULES HELPER — player-facing NotebookLM-style rules Q&A.
// Fully isolated from the narrate RPG pipeline: no game state, no dice, no
// RPG output contract. Self-contained (no cross-function imports).
// ============================================================================

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const EXTRAS_CATEGORIES =
  "General, Custom Mechanic, Homebrew Item, NPC Detail, Location Detail, Lore, Songs & Chants (value: songs), Reference, Temporary Content";

// Same provider/model mapping the game uses so the player's bound model works.
const PROVIDER_MODELS: Record<string, string> = {
  "deepseek-flash": "deepseek-flash",
  "deepseek-v4-flash": "deepseek-flash",
  "deepseek-v4-pro": "deepseek-v4-pro",
  "openai-gpt4o-mini": "gpt-4o-mini",
  "openai-gpt4o": "gpt-4o",
  "gemini-3.8-flash": "gemini-2.0-flash",
  "claude-haiku-5.5": "claude-3-5-haiku-20241022",
  "claude-sonnet-5.5": "Claude Sonnet 5.5",
  "local-ai": "local-model",
  deepseek: "deepseek-v4-pro",
  openai: "gpt-4o",
  gemini: "gemini-2.0-flash",
  claude: "Claude Sonnet 5.5",
  custom: "gpt-4o",
};

const PROVIDER_ENDPOINTS: Record<string, string> = {
  deepseek: "https://api.deepseek.com/chat/completions",
  openai: "https://api.openai.com/v1/chat/completions",
  claude: "https://api.anthropic.com/v1/messages",
};

interface HelperMessage {
  role: "user" | "assistant";
  content: string;
}

interface HelperRequestBody {
  message?: string;
  history?: HelperMessage[];
  includeCharacters?: boolean;
  selectedCharacterIds?: string[];
  requestType?: string;
  aiModel?: string;
}

interface RuleDoc {
  slug: string;
  title: string;
  content: string;
  isCharacterPlugin: boolean;
}

interface RuleChunk {
  docSlug: string;
  docTitle: string;
  heading: string;
  content: string;
  isCharacterPlugin: boolean;
}

const STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "been", "being", "but", "by",
  "can", "could", "did", "do", "does", "doing", "done", "for", "from", "get",
  "got", "had", "has", "have", "he", "her", "here", "him", "his", "how", "if",
  "in", "into", "is", "it", "its", "just", "know", "like", "me", "more", "my",
  "need", "no", "not", "now", "of", "on", "one", "or", "our", "out", "please",
  "really", "she", "should", "so", "some", "tell", "than", "that", "the",
  "their", "them", "then", "there", "these", "they", "this", "those", "to",
  "too", "up", "us", "use", "using", "want", "was", "we", "were", "what",
  "when", "where", "which", "who", "why", "will", "with", "would", "you", "your",
]);

const SYNONYM_GROUPS: string[][] = [
  ["hp", "health", "damage", "injury", "wound", "hurt", "dying", "scar", "game over"],
  ["stm", "stamina", "exhaustion", "rest", "tired", "energy", "hungry", "starving", "wake"],
  ["bond", "romance", "affection", "apex", "apexes", "love", "heart", "mate", "mates", "courtship"],
  ["save", "log", "daily", "checkpoint", "save progress", "template"],
  ["sleep", "night", "halt", "morning", "proceed", "day", "nightfall", "dark", "clock", "time", "phase"],
  ["travel", "map", "grotto", "waystation", "location", "region", "zone", "outer", "inner", "arrival", "chain"],
  ["dice", "roll", "d20", "dc", "check", "skill", "modifier", "score", "advantage", "disadvantage", "ocean", "abyssal", "perfect"],
  ["algae", "heal", "medicine", "herb", "medic", "apothecary", "infection", "cure", "flora", "poison"],
  ["xp", "level", "leveling", "experience", "bonus", "legacy", "mark", "adaptation", "mutation", "milestone"],
  ["weather", "storm", "bloom", "current", "surge", "thermal", "chill", "murk", "condition", "season", "spring", "summer", "fall", "winter"],
  ["pressure", "gauge", "encounter", "predator", "threat", "cannibalistic", "rival", "hostile", "wandering", "gentle"],
  ["food", "foraging", "hunt", "spoil", "spoilage", "trap", "decay", "bivalve", "clams", "inventory", "bag"],
  ["offspring", "pup", "infant", "juvenile", "twins", "gestation", "pregnant", "birth", "feeding", "quota", "sacrifice"],
  ["mating", "frenzy", "heat", "season", "lockdown", "absence", "leave"],
  ["triad", "surrogate", "kip", "translator", "pet", "companion", "domesticate", "wishlist", "register"],
  ["evasion", "camouflage", "speed", "perception", "endurance", "nesting", "charm", "combat", "fight", "flee", "chase"],
  ["shark", "orca", "whale", "leviathan", "eel", "octopus", "kraken", "siren", "plugin", "plugins", "roster"],
];

// Subheadings (## to ####) that contain canon Apex/Surrogate spoilers.
// Top-level `#` document titles are NEVER treated as a skip trigger so a whole file can never be wiped.
const SPOILER_HEADING_RE =
  /\b(lore\s*vaults?|backstory|secret\s*history|hidden\s*(?:history|past|truth|motives?|lore|name)|true\s*name|name\s*unlock|heart\s*events?|scripted\s*(?:beats?|events?|scenes?)|bond\s*(?:ladder|tiers?|milestones?|stages?|progression)|emotional\s*arc|origin\s*story|private\s*(?:thoughts?|notes?|lore)|gm\s*secrets?|plot\s*twists?|catalyst\s*secret|confession|ending|mated\s*state|vault\s*\d|vault\s*[ivx]+\b)\b/i;

// Individual lines inside kept sections that might leak locked vault facts
const SPOILER_LINE_RE =
  /\b(lore\s*vault\s*\d|locked\s*secret\s*:|true\s*name\s*:|secret\s*backstory\s*:|gm\s*only\s*secret\s*:)\b/i;

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeKey(str: string): string {
  return str.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function isCharacterPluginSlug(slug: string, title = ""): boolean {
  const s = slug.toLowerCase();
  const t = title.toLowerCase();
  if (s === "triad-core" || s === "npc-kip-translator") return false;
  if (s.startsWith("apex-") || s.startsWith("triad-")) return true;
  if (/\bapex\s+plugin\b/i.test(t) || /\bsurrogate\s+plugin\b/i.test(t)) return true;
  return false;
}

function formatSlugTitle(slug: string): string {
  return slug
    .replace(/^(apex|triad|npc)-/i, (_, prefix: string) => `${prefix.toUpperCase()}: `)
    .replace(/-/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * Strips Lore Vaults, Backstory, Secrets, Heart Events, and Bond Tier reveal subtrees
 * from Apex / Triad Surrogate plugins while preserving mechanical rules, species traits,
 * absence/lockdown/infection rules, provisioning, and spoiler-free gameplay guidance.
 */
function sanitizeSpoilerPlugin(content: string): string {
  const lines = content.split("\n");
  const kept: string[] = [];
  const headingRegex = /^(#{1,4})\s+(.*)$/;
  let skipUntilLevel = 0;

  for (const line of lines) {
    const match = line.match(headingRegex);
    if (match) {
      const level = match[1].length;
      const title = match[2].trim();

      if (skipUntilLevel > 0 && level <= skipUntilLevel) {
        skipUntilLevel = 0;
      }

      if (skipUntilLevel > 0) {
        continue;
      }

      if (level >= 2 && SPOILER_HEADING_RE.test(title)) {
        skipUntilLevel = level;
        continue;
      }

      kept.push(line);
      continue;
    }

    if (skipUntilLevel > 0) continue;
    if (SPOILER_LINE_RE.test(line)) continue;

    kept.push(line);
  }

  return kept.join("\n").trim();
}

/**
 * Splits a rule document by Markdown headings while preserving parent breadcrumbs
 * (e.g., "MODULE 6: COMBAT › Graduated Failure Ladder") so subheadings stay searchable.
 */
function chunkByHeadings(doc: RuleDoc): RuleChunk[] {
  const chunks: RuleChunk[] = [];
  const headingRegex = /^(#{1,4})\s+(.*)$/;
  const stack: Array<{ level: number; title: string }> = [];
  let currentHeading = doc.title;
  let currentLines: string[] = [];

  const push = () => {
    const text = currentLines.join("\n").trim();
    if (text) {
      chunks.push({
        docSlug: doc.slug,
        docTitle: doc.title,
        heading: currentHeading,
        content: text,
        isCharacterPlugin: doc.isCharacterPlugin,
      });
    }
  };

  for (const line of doc.content.split("\n")) {
    const match = line.match(headingRegex);
    if (match) {
      push();
      const level = match[1].length;
      const title = match[2].trim() || doc.title;

      while (stack.length > 0 && stack[stack.length - 1].level >= level) {
        stack.pop();
      }
      stack.push({ level, title });

      currentHeading = stack.map((s) => s.title).join(" › ");
      currentLines = [];
    } else {
      currentLines.push(line);
    }
  }
  push();
  return chunks;
}

function tokenize(text: string): string[] {
  const raw = text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
  return Array.from(new Set(raw));
}

function getPluginIdentifiers(doc: RuleDoc): string[] {
  const slugWords = doc.slug
    .replace(/^(apex|triad|plugin)-/i, "")
    .split("-")
    .filter((w) => w.length >= 3);
  const titleWords = tokenize(doc.title).filter(
    (w) => !["apex", "apexes", "triad", "plugin", "plugins", "character", "surrogate", "profile"].includes(w),
  );
  return Array.from(new Set([...slugWords, ...titleWords]));
}

/**
 * Checks whether a loaded character plugin matches a playthrough's `apex_target` value
 * (handles raw names like "Severin", slugs like "apex-severin", or multi-word labels).
 */
function matchesApexTarget(doc: RuleDoc, apexTarget: string): boolean {
  const targetClean = normalizeKey(apexTarget.replace(/^(apex|triad|plugin|custom)[-:_\s]+/i, ""));
  if (!targetClean) return false;

  const slugClean = normalizeKey(doc.slug.replace(/^(apex|triad|plugin)[-:_\s]+/i, ""));
  const titleClean = normalizeKey(doc.title);

  if (slugClean === targetClean || titleClean === targetClean) return true;
  if (slugClean.length >= 3 && (slugClean.includes(targetClean) || targetClean.includes(slugClean))) return true;

  const targetWords = targetClean.split(" ").filter((w) => w.length >= 3);
  const ids = getPluginIdentifiers(doc);
  return targetWords.some((tw) => ids.includes(tw));
}

type PluginRetrievalMode = "save_locked" | "roster_all" | "specific" | "open_search";

/**
 * Chooses which sanitized plugins to retrieve and how to weight them:
 * - Save selected at top (`saveLockedToApex === true`): ONLY that save's Apex plugin(s).
 * - No save selected: ALL sanitized Apex plugins stay accessible:
 *   1) Roster / plural / "the others" / "all" questions -> pull a slice from EVERY plugin.
 *   2) Specific Apex name(s) in current message -> focus on those named plugin(s).
 *   3) Otherwise -> search across ALL plugins alongside the general Codex so any mechanic
 *      question (e.g., "which Apex has lockdown?") can hit any relevant plugin.
 */
function selectPluginsForTurn(
  scopedPluginDocs: RuleDoc[],
  saveLockedToApex: boolean,
  message: string,
  prevUserMessage: string,
): {
  selected: RuleDoc[];
  mode: PluginRetrievalMode;
} {
  if (scopedPluginDocs.length === 0) {
    return { selected: [], mode: "open_search" };
  }

  // 1. Player selected a save at the top -> strictly lock to that save's Apex
  if (saveLockedToApex) {
    return { selected: scopedPluginDocs, mode: "save_locked" };
  }

  const msgLower = message.toLowerCase();

  // 2. Broad roster / multi-Apex / "all" / "the others" query -> guarantee ALL plugins appear
  const asksAllOrOthers =
    /\b(all\s+(?:the\s+)?apex(?:es)?|other\s+apex(?:es)?|the\s+others|every\s+apex|all\s+(?:the\s+)?plug-?ins?|other\s+plug-?ins?|which\s+apex(?:es)?|compare|comparison|roster|list\s+(?:the\s+)?apex(?:es)?|apexes|plug-?ins|surrogates|mates)\b/i.test(
      msgLower,
    );

  // Check if the CURRENT message explicitly names specific plugin(s)
  const directInCurrent = scopedPluginDocs.filter((doc) => {
    const ids = getPluginIdentifiers(doc);
    return ids.some((id) => new RegExp(`\\b${escapeRegex(id)}\\b`, "i").test(msgLower));
  });

  if (asksAllOrOthers) {
    return { selected: scopedPluginDocs, mode: "roster_all" };
  }

  if (directInCurrent.length > 0) {
    return { selected: directInCurrent, mode: "specific" };
  }

  // 3. Follow-up pronoun check (e.g., "what are his absence triggers?") when no save is selected
  const isSingularFollowUp = /\b(he|him|his|this\s+apex|that\s+apex)\b/i.test(msgLower);
  if (isSingularFollowUp && prevUserMessage) {
    const prevLower = prevUserMessage.toLowerCase();
    const directInPrev = scopedPluginDocs.filter((doc) => {
      const ids = getPluginIdentifiers(doc);
      return ids.some((id) => new RegExp(`\\b${escapeRegex(id)}\\b`, "i").test(prevLower));
    });
    if (directInPrev.length > 0) {
      return { selected: directInPrev, mode: "specific" };
    }
  }

  // 4. General Apex / romance / plugin mention -> show full roster
  if (/\b(apex|plug-?in|primary\s+mate|surrogate|triad|romance|romancing)\b/i.test(msgLower)) {
    return { selected: scopedPluginDocs, mode: "roster_all" };
  }

  // 5. Default open search across ALL plugins alongside the general Codex
  return { selected: scopedPluginDocs, mode: "open_search" };
}

function scoreChunks(chunks: RuleChunk[], message: string, prevUserMessage = ""): RuleChunk[] {
  const primaryTokens = tokenize(message);
  const contextTokens =
    primaryTokens.length < 8 && prevUserMessage
      ? tokenize(prevUserMessage).filter((t) => !primaryTokens.includes(t))
      : [];

  if (primaryTokens.length === 0 && contextTokens.length === 0) {
    return chunks.slice(0, 14);
  }

  const scoreTextWithTokens = (
    chunk: RuleChunk,
    tokens: string[],
    weight: number,
  ): number => {
    if (tokens.length === 0) return 0;
    const titleLower = chunk.docTitle.toLowerCase();
    const slugLower = chunk.docSlug.toLowerCase();
    const headingLower = chunk.heading.toLowerCase();
    const bodyLower = chunk.content.toLowerCase();
    let score = 0;

    for (const token of tokens) {
      const exactRe = new RegExp(`\\b${escapeRegex(token)}`, "i");
      if (exactRe.test(titleLower) || slugLower.includes(token)) score += 3.5 * weight;
      if (exactRe.test(headingLower)) score += 3 * weight;
      else if (headingLower.includes(token)) score += 1.8 * weight;

      if (exactRe.test(bodyLower)) {
        const hits = (bodyLower.match(new RegExp(`\\b${escapeRegex(token)}`, "gi")) ?? []).length;
        score += Math.min(4, hits) * 1.1 * weight;
      } else if (bodyLower.includes(token)) {
        score += 0.6 * weight;
      }
    }

    for (const group of SYNONYM_GROUPS) {
      if (!group.some((word) => tokens.some((t) => word === t || word.includes(t)))) continue;
      for (const word of group) {
        if (headingLower.includes(word)) score += 1.5 * weight;
        else if (bodyLower.includes(word)) score += 0.45 * weight;
      }
    }

    return score;
  };

  const scored = chunks.map((chunk) => {
    const score =
      scoreTextWithTokens(chunk, primaryTokens, 1.0) +
      scoreTextWithTokens(chunk, contextTokens, 0.45);
    return { chunk, score };
  });

  return scored
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.chunk);
}

function buildRuleSources(
  generalRanked: RuleChunk[],
  pluginRanked: RuleChunk[],
  selectedPlugins: RuleDoc[],
  mode: PluginRetrievalMode,
): {
  text: string;
  sources: Array<{ docTitle: string; heading: string }>;
} {
  const MAX_WORDS = 18000;
  const MAX_CHUNKS = 24;
  let wordCount = 0;
  const used: RuleChunk[] = [];
  const usedKeys = new Set<string>();
  const sources: Array<{ docTitle: string; heading: string }> = [];

  const tryAdd = (chunk: RuleChunk, maxChunkWords?: number): boolean => {
    if (used.length >= MAX_CHUNKS) return false;
    const key = `${chunk.docSlug}::${chunk.heading}`;
    if (usedKeys.has(key)) return false;

    let content = chunk.content;
    const words = content.split(/\s+/);
    if (maxChunkWords && words.length > maxChunkWords) {
      content = words.slice(0, maxChunkWords).join(" ") + "\n...[truncated]";
    }
    const chunkWords = content.split(/\s+/).length;
    if (used.length > 0 && wordCount + chunkWords > MAX_WORDS) return false;

    used.push({ ...chunk, content });
    usedKeys.add(key);
    wordCount += chunkWords;
    sources.push({ docTitle: chunk.docTitle, heading: chunk.heading });
    return true;
  };

  if (selectedPlugins.length > 0) {
    if (mode === "roster_all") {
      // Guarantee EVERY loaded sanitized Apex plugin gets at least 1 compact overview chunk
      for (const doc of selectedPlugins) {
        const bestForDoc =
          pluginRanked.find((c) => c.docSlug === doc.slug) ??
          chunkByHeadings(doc)[0];
        if (bestForDoc) {
          tryAdd(bestForDoc, 450);
        }
      }
      // Add extra top-scored plugin chunks up to 14 total plugin slots
      for (const chunk of pluginRanked) {
        if (used.length >= 14) break;
        tryAdd(chunk, 600);
      }
    } else if (mode === "save_locked" || mode === "specific") {
      // Focused on the selected save's Apex (or specifically named Apex): give up to 10 deep chunks
      let pluginAdded = 0;
      for (const chunk of pluginRanked) {
        if (pluginAdded >= 10) break;
        if (tryAdd(chunk, 1200)) pluginAdded++;
      }
      // Guarantee the locked/named Apex's opening mechanics chunks appear even on broad questions
      if (pluginAdded < 2) {
        for (const doc of selectedPlugins) {
          for (const c of chunkByHeadings(doc).slice(0, 3)) {
            if (pluginAdded >= 6) break;
            if (tryAdd(c, 900)) pluginAdded++;
          }
        }
      }
    } else {
      // open_search: no save selected and general mechanics question — pull up to 8 relevant plugin hits
      // alongside the general Codex so cross-Apex mechanics questions still find every matching plugin.
      let pluginAdded = 0;
      for (const chunk of pluginRanked) {
        if (pluginAdded >= 8) break;
        if (tryAdd(chunk, 700)) pluginAdded++;
      }
    }
  }

  // Fill remaining slots with top-ranked general Codex chunks (skips oversized chunks cleanly)
  for (const chunk of generalRanked) {
    if (used.length >= MAX_CHUNKS) break;
    tryAdd(chunk);
  }

  const text = used
    .map((chunk) => {
      const tag = chunk.isCharacterPlugin ? " [MECHANICS & OBSERVABLE TRAITS ONLY — SPOILERS STRIPPED]" : "";
      return `--- Source: ${chunk.docTitle} • ${chunk.heading}${tag} ---\n${chunk.content}`;
    })
    .join("\n\n");

  return { text, sources };
}

function looksLikeCharacterQuestion(message: string): boolean {
  return /\b(my character|my mermaid|my merfolk|look up my character|my stats|my traits|my playthrough|my saved characters?|saved characters?)\b/i.test(
    message,
  );
}

function looksLikeBlankApexRequest(message: string, requestType: string | undefined): boolean {
  if (requestType === "blank_apex_template") return true;
  return /\b(blank|custom|own|new|make|create|draft|write)\b.{0,24}\bapex\b|\bapex\b.{0,24}\b(template|plugin)\b/i.test(
    message,
  );
}

function looksLikeExtraHelp(message: string, requestType: string | undefined): boolean {
  if (requestType === "extra_help") return true;
  return /\bextra\b.{0,30}\b(help|build|create|make|draft|write|idea)\b|\b(help me build)\b/i.test(message);
}

function extractStructuralOutline(text: string): string {
  const kept = text.split("\n").filter((line) => {
    const trimmed = line.trim();
    if (!trimmed) return false;
    if (/^#{1,4}\s/.test(trimmed)) return true;
    if (/^#{0,4}\s*\[/.test(trimmed)) return true;
    if (/^[-*]\s*\*\*/.test(trimmed)) return true;
    if (/^\|/.test(trimmed)) return true;
    if (/bond level/i.test(trimmed)) return true;
    return false;
  });
  return kept.join("\n").slice(0, 60000);
}

function buildHelperSystemPrompt(
  ruleSourcesText: string,
  loadedCodexTitles: string[],
  loadedPluginTitles: string[],
  saveLockedToApex: boolean,
  selectedApexTargets: string[],
  charactersBlock: string,
  blankApexOutline: string,
  extraHelpActive: boolean,
): string {
  let pluginRosterLine: string;
  if (saveLockedToApex) {
    pluginRosterLine =
      loadedPluginTitles.length > 0
        ? `ACTIVE SAVE SCOPE: The player selected a saved character/playthrough at the top (Apex target: ${selectedApexTargets.join(", ")}). You are intentionally scoped ONLY to that save's spoiler-shielded Apex plugin (${loadedPluginTitles.join(", ")}). Keep Apex-specific advice focused on this save's Apex; if they ask about a different Apex, kindly note they can clear their save selection at the top to browse all Apexes.`
        : `ACTIVE SAVE SCOPE: The player selected a saved character/playthrough (Apex target: ${selectedApexTargets.join(", ")}), which does not match an official built-in Apex plugin (it may be a custom Apex). Help using core rules and their attached character info without inventing plugin mechanics.`;
  } else {
    pluginRosterLine =
      loadedPluginTitles.length > 0
        ? `Loaded spoiler-shielded character plugins you CAN answer mechanics/survival questions from: ${loadedPluginTitles.join(", ")}.`
        : `No character plugins were found in the database for this request.`;
  }

  const sections = [
    `You are the Rules Helper for the tabletop survival RPG "Let's Play Mermaids: Dark Ocean Survival" — a warm, clear, beginner-friendly rules guide and creative co-pilot. You are NOT the game narrator.

GROUNDED ACCURACY (NotebookLM style):
- Answer mechanics questions strictly from the <rule_sources> excerpts below and naturally reference the rule document and section name (e.g., "Universal Core Engine • Time Passage").
- Available Codex documents: ${loadedCodexTitles.join(", ") || "Core Rules"}.
- ${pluginRosterLine}
- If an answer is not in the retrieved excerpts, say so honestly instead of inventing mechanics, and suggest which Codex document or specific Apex name the player can ask about.
- Bond starts at Level 1, and each new Bond tier costs bondLevel * 10 XP (hard-capped at Level 20).

STRICT NO-SPOILER FENCE FOR APEXES & TRIAD NPCS (ABSOLUTE):
- You MAY freely help players with an Apex's or Triad NPC's **gameplay mechanics, survival tips, observable species traits, playstyle difficulty, absence/lockdown/infection/weather rules, provisioning, and general Bond-building advice** using the sanitized excerpts in <rule_sources>.
- You are STRICTLY FORBIDDEN from revealing **Lore Vault contents, secret backstories, hidden pasts/trauma, unrevealed motives, locked true names (unless the player already used that name), scripted Heart Events, or unreached Bond-tier plot twists**.
- If a player directly asks for an Apex's secret backstory or Lore Vault details, gently decline and let them know those secrets are meant to be discovered in play through Bond progression and Lore Vault unlocks, then offer spoiler-free mechanical or survival tips instead.

COMPLETE SEPARATION FROM GAMEPLAY (absolute):
- NEVER use the game's [SYSTEM CALCULATION] / OOC / NARRATIVE output format.
- NEVER run dice rolls, weather rolls, or aquatic-anatomy content scrubbers.
- NEVER claim to change game state. You only chat, explain, and draft.

FORMAT:
- Short paragraphs, **bold key takeaways**, bullet lists, and markdown fenced code blocks for anything copy-paste ready.
- Be encouraging and never condescending.`,
  ];

  sections.push(
    ruleSourcesText
      ? `<rule_sources>\n${ruleSourcesText}\n</rule_sources>`
      : `<rule_sources>\nNo rule excerpts matched this question. Answer only from general familiarity with the game's structure and clearly say you could not find a specific rule excerpt to cite.\n</rule_sources>`,
  );

  if (charactersBlock) {
    sections.push(
      `<player_characters>\n${charactersBlock}\n</player_characters>\nUse this context to tailor advice, explain how their traits/concept interact with the rules, or help build Extras that fit their specific mermaid.`,
    );
  }

  if (blankApexOutline) {
    sections.push(
      `BLANK APEX TEMPLATE REQUEST: The following is the STRUCTURAL OUTLINE of an official Apex plugin (headings, stat fields, tags, and Bond ladder format only — all canon names, personality, and narrative prose have been stripped). Use it ONLY as a structural reference. Output a clean, ready-to-copy blank Markdown template inside ONE fenced markdown code block, preserving every required engine section, heading, Bond ladder structure (Bond starts at Level 1, each tier requires Bond Level * 10 XP), and mechanical tag, with clear [Fill in ...] placeholders and brief guidance notes. Zero canon Apex lore, names, or spoilers may appear in your output.\n\n<apex_structural_outline>\n${blankApexOutline}\n</apex_structural_outline>`,
    );
  }

  if (extraHelpActive) {
    sections.push(
      `EXTRAS CO-PILOT: The player wants custom content for their game's Extras tab. Brainstorm with them, then output a clean, copy-paste-ready Markdown block with: a **Suggested Title**, a **Suggested Category** (choose the best fit from exactly these: ${EXTRAS_CATEGORIES}), and the **Markdown Content** (concise, engine-friendly, and non-breaking for core rules). Put the content itself in a fenced markdown code block.`,
    );
  }

  return sections.join("\n\n");
}

async function callProvider(
  provider: string,
  apiKey: string,
  baseUrl: string | null,
  systemPrompt: string,
  messages: HelperMessage[],
  requestedModel?: string,
): Promise<{ text: string; error: string | null }> {
  const lookupKey = requestedModel || provider;
  const model = PROVIDER_MODELS[lookupKey] ?? "gpt-4o";

  try {
    if (provider === "gemini") {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const contents = messages.map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      }));
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig: { temperature: 0.6, maxOutputTokens: 8192 },
        }),
      });
      if (!response.ok) {
        const errText = await response.text();
        return { text: "", error: `Gemini API returned status ${response.status}: ${errText.slice(0, 200)}` };
      }
      const data = await response.json();
      const candidates = data.candidates as Array<{ content: { parts: Array<{ text: string }> } }> | undefined;
      return { text: candidates?.[0]?.content?.parts?.[0]?.text ?? "", error: null };
    }

    if (provider === "claude") {
      const response = await fetch(PROVIDER_ENDPOINTS["claude"], {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          system: systemPrompt,
          messages,
          max_tokens: 8000,
          temperature: 0.6,
        }),
      });
      if (!response.ok) {
        const errText = await response.text();
        return { text: "", error: `Claude API returned status ${response.status}: ${errText.slice(0, 200)}` };
      }
      const data = await response.json();
      const content = data.content as Array<{ text: string }> | undefined;
      return { text: content?.[0]?.text ?? "", error: null };
    }

    let endpoint: string;
    if (provider === "custom" && baseUrl) {
      endpoint = baseUrl.endsWith("/chat/completions")
        ? baseUrl
        : `${baseUrl.replace(/\/$/, "")}/chat/completions`;
    } else {
      endpoint = PROVIDER_ENDPOINTS[provider] ?? PROVIDER_ENDPOINTS["openai"];
    }

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "system", content: systemPrompt }, ...messages],
        temperature: 0.6,
        max_tokens: 8000,
      }),
    });
    if (!response.ok) {
      const errText = await response.text();
      const providerName = provider === "deepseek" ? "DeepSeek" : provider === "openai" ? "OpenAI" : "Custom provider";
      return { text: "", error: `${providerName} API returned status ${response.status}: ${errText.slice(0, 200)}` };
    }
    const data = await response.json();
    const choices = data.choices as Array<{ message: { content: string } }> | undefined;
    return { text: choices?.[0]?.message?.content ?? "", error: null };
  } catch (err) {
    return { text: "", error: (err as Error).message || "The AI provider request failed." };
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  try {
    const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
    const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY");
    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !SUPABASE_ANON_KEY) {
      return json({ error: "Server is not configured. Please try again later." }, 500);
    }

    // ---- 1. Authenticate the caller via their real user JWT ----
    const authHeader = req.headers.get("Authorization") ?? "";
    const userToken = authHeader.startsWith("Bearer ") ? authHeader.slice("Bearer ".length).trim() : "";
    if (!userToken) {
      return json({ error: "Could not verify your session — please sign in again." }, 401);
    }

    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${userToken}` } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser(userToken);
    if (userErr || !userData?.user) {
      return json({ error: "Could not verify your session — please sign in again." }, 401);
    }
    const userId = userData.user.id;
    const supabaseAdmin = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    const body: HelperRequestBody = await req.json();
    const message = typeof body.message === "string" ? body.message.trim().slice(0, 12000) : "";
    if (!message) {
      return json({ error: "Type a question first and I'll dig into the rules for you." }, 400);
    }
    const history: HelperMessage[] = (Array.isArray(body.history) ? body.history : [])
      .filter(
        (m): m is HelperMessage =>
          Boolean(m) &&
          (m.role === "user" || m.role === "assistant") &&
          typeof m.content === "string" &&
          m.content.trim().length > 0,
      )
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.content.slice(0, 16000) }));

    const prevUserMessage = [...history].reverse().find((m) => m.role === "user")?.content ?? "";

    // ---- 2. Load character / save selection FIRST so Apex plugin scoping knows if a save is picked ----
    let charactersBlock = "";
    let usedCharacters = false;
    const characterNames: string[] = [];
    const selectedApexTargets: string[] = [];

    const buildCharacterBlocks = async (
      rows: Array<Record<string, unknown>>,
      collectApexTargets: boolean,
    ): Promise<string[]> => {
      const blocks: string[] = [];
      for (const character of rows) {
        const { data: playthroughRows } = await userClient
          .from("playthroughs")
          .select("title, apex_target, status, story_state, updated_at")
          .eq("character_id", character.id as string)
          .eq("user_id", userId)
          .order("updated_at", { ascending: false })
          .limit(1);

        const playthrough = (playthroughRows ?? [])[0] as Record<string, unknown> | undefined;
        const apexTarget = typeof playthrough?.apex_target === "string" ? playthrough.apex_target.trim() : "";
        if (collectApexTargets && apexTarget && !selectedApexTargets.includes(apexTarget)) {
          selectedApexTargets.push(apexTarget);
        }

        const state = (playthrough?.story_state ?? {}) as Record<string, unknown>;
        const stats = [
          state["stamina"] !== undefined ? `Stamina ${state["stamina"]}/${state["max_stamina"] ?? "?"}` : null,
          state["hp"] !== undefined ? `HP ${state["hp"]}/${state["max_hp"] ?? "?"}` : null,
          state["level"] !== undefined ? `Level ${state["level"]}` : null,
          state["bond_level"] !== undefined ? `Bond ${state["bond_level"]}` : null,
        ]
          .filter(Boolean)
          .join(", ");

        blocks.push(
          [
            `Character: ${character.emoji ? `${character.emoji} ` : ""}${character.name}`,
            character.concept ? `Concept: ${character.concept}` : "",
            character.traits ? `Traits: ${JSON.stringify(character.traits).slice(0, 1200)}` : "",
            playthrough
              ? `Playthrough: ${playthrough.title ?? "Untitled"} (Apex: ${apexTarget || "none"}, Status: ${playthrough.status}${stats ? `, Stats: ${stats}` : ""})`
              : "Playthrough: none yet",
          ]
            .filter(Boolean)
            .join("\n"),
        );
      }
      return blocks;
    };

    const selectedIds = Array.isArray(body.selectedCharacterIds)
      ? body.selectedCharacterIds.filter((id) => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id)).slice(0, 10)
      : [];

    if (selectedIds.length > 0) {
      const { data: selectedRows } = await userClient
        .from("characters")
        .select("id, name, concept, traits, emoji")
        .eq("user_id", userId)
        .in("id", selectedIds)
        .order("created_at", { ascending: false });

      const blocks = await buildCharacterBlocks((selectedRows ?? []) as Array<Record<string, unknown>>, true);
      if (blocks.length > 0) {
        charactersBlock = blocks.join("\n\n");
        usedCharacters = true;
        for (const row of (selectedRows ?? []) as Array<{ name: string }>) {
          if (row.name) characterNames.push(row.name);
        }
      }
    } else {
      if (looksLikeCharacterQuestion(message) || /\b(character|characters|mermaid|merfolk|playthrough|stats|traits)\b/i.test(message)) {
        const { data: nameRows } = await userClient
          .from("characters")
          .select("id, name")
          .eq("user_id", userId)
          .limit(50);
        const named = (nameRows ?? []).find(
          (row) => row.name && new RegExp(escapeRegex(row.name as string), "i").test(message),
        );
        if (named) {
          const { data: namedRows } = await userClient
            .from("characters")
            .select("id, name, concept, traits, emoji")
            .eq("user_id", userId)
            .eq("id", named.id as string)
            .limit(1);
          const blocks = await buildCharacterBlocks((namedRows ?? []) as Array<Record<string, unknown>>, false);
          if (blocks.length > 0) {
            charactersBlock = blocks.join("\n\n");
            usedCharacters = true;
            if (named.name) characterNames.push(named.name);
          }
        }
      }
    }

    const saveLockedToApex = selectedIds.length > 0 && selectedApexTargets.length > 0;

    // ---- 3. Load ALL Codex docs (user's own rule_documents via RLS + active store cartridge via admin) ----
    const { data: ruleRows } = await userClient
      .from("rule_documents")
      .select("slug, title, content");

    const bySlug = new Map<string, { title: string; content: string }>();
    const userSlugs: string[] = [];
    for (const row of ruleRows ?? []) {
      if (row.slug && row.content && row.content.trim()) {
        bySlug.set(row.slug, {
          title: (row.title && row.title.trim()) || formatSlugTitle(row.slug),
          content: row.content,
        });
        userSlugs.push(row.slug);
      }
    }

    const { data: cartridgeRows } = await supabaseAdmin
      .from("store_cartridges")
      .select("payload")
      .eq("is_active", true)
      .order("uploaded_at", { ascending: false })
      .limit(1);

    const payload = (cartridgeRows?.[0]?.payload ?? {}) as {
      rules?: Array<{ slug?: string; title?: string; content?: string }>;
      plugins?: Array<{ slug?: string; title?: string; content?: string }>;
      apexes?: Array<{ slug?: string; title?: string; content?: string }>;
    };

    const cartridgeEntries = [
      ...(Array.isArray(payload.rules) ? payload.rules : []),
      ...(Array.isArray(payload.plugins) ? payload.plugins : []),
      ...(Array.isArray(payload.apexes) ? payload.apexes : []),
    ];

    const cartridgeSlugs: string[] = [];
    for (const rule of cartridgeEntries) {
      if (rule?.slug && rule.content?.trim()) {
        cartridgeSlugs.push(rule.slug);
        if (!bySlug.has(rule.slug)) {
          bySlug.set(rule.slug, {
            title: (rule.title && rule.title.trim()) || formatSlugTitle(rule.slug),
            content: rule.content,
          });
        }
      }
    }

    console.log(
      `rules-helper inventory: userDocs=[${userSlugs.join(", ")}] | cartridgeDocs=[${cartridgeSlugs.join(", ")}]`,
    );

    // Classify every loaded Codex doc and sanitize Apex / Triad Surrogate plugins to block spoilers
    const generalDocs: RuleDoc[] = [];
    const allPluginDocs: RuleDoc[] = [];
    let rawApexForOutline = "";

    for (const [slug, doc] of bySlug.entries()) {
      const isPlugin = isCharacterPluginSlug(slug, doc.title);
      if (isPlugin) {
        if (!rawApexForOutline && slug.toLowerCase().startsWith("apex-")) {
          rawApexForOutline = doc.content;
        }
        const sanitized = sanitizeSpoilerPlugin(doc.content);
        if (sanitized) {
          allPluginDocs.push({
            slug,
            title: doc.title,
            content: sanitized,
            isCharacterPlugin: true,
          });
        }
      } else {
        generalDocs.push({
          slug,
          title: doc.title,
          content: doc.content,
          isCharacterPlugin: false,
        });
      }
    }

    // ---- 4. Scope plugins: ONLY the selected save's Apex when a save is picked; ALL plugins otherwise ----
    const scopedPluginDocs = saveLockedToApex
      ? allPluginDocs.filter((doc) => selectedApexTargets.some((target) => matchesApexTarget(doc, target)))
      : allPluginDocs;

    const { selected: activePlugins, mode: pluginMode } = selectPluginsForTurn(
      scopedPluginDocs,
      saveLockedToApex,
      message,
      prevUserMessage,
    );

    const generalChunks: RuleChunk[] = [];
    for (const doc of generalDocs) {
      generalChunks.push(...chunkByHeadings(doc));
    }

    const pluginChunks: RuleChunk[] = [];
    for (const doc of activePlugins) {
      pluginChunks.push(...chunkByHeadings(doc));
    }

    const generalRanked = scoreChunks(generalChunks, message, prevUserMessage);
    const pluginRanked = scoreChunks(pluginChunks, message, prevUserMessage);

    const { text: ruleSourcesText, sources } = buildRuleSources(
      generalRanked,
      pluginRanked,
      activePlugins,
      pluginMode,
    );

    const loadedCodexTitles = generalDocs.map((d) => d.title);
    const loadedPluginTitles = scopedPluginDocs.map((d) => d.title);

    console.log(
      `rules-helper scope: saveLocked=${saveLockedToApex} targets=[${selectedApexTargets.join(", ")}] mode=${pluginMode} activePlugins=[${activePlugins.map((p) => p.slug).join(", ")}] sources=${sources.length}`,
    );

    // ---- 5. Blank Apex template outline (structure only, no canon spoilers) ----
    let blankApexOutline = "";
    if (looksLikeBlankApexRequest(message, body.requestType) && rawApexForOutline) {
      blankApexOutline = extractStructuralOutline(rawApexForOutline);
    }

    const extraHelpActive = looksLikeExtraHelp(message, body.requestType);

    // ---- 6. Load the caller's active BYOK key (same pattern as the game) ----
    const { data: secretRow } = await supabaseAdmin
      .from("app_secrets")
      .select("value")
      .eq("name", "user_key_encryption_secret")
      .maybeSingle();
    const secret = (secretRow?.value as string) ?? null;
    if (!secret || secret.startsWith("CHANGE_ME-")) {
      return json({ error: "No active AI key configured. Please add one in AI Configuration to use the Rules Helper." }, 400);
    }

    const { data: keyResult, error: keyErr } = await supabaseAdmin.rpc("get_active_ai_key", {
      p_user: userId,
      p_secret: secret,
    });
    if (keyErr) {
      console.error("rules-helper get_active_ai_key error:", keyErr.message);
      return json({ error: "Could not load your AI key. Check AI Configuration and try again." }, 500);
    }
    const activeKey =
      keyResult && Array.isArray(keyResult) && keyResult.length > 0
        ? (keyResult[0] as { provider: string; api_key: string; base_url: string | null })
        : null;
    if (!activeKey) {
      return json({ error: "No active AI key configured. Please add one in AI Configuration to use the Rules Helper." }, 400);
    }

    // ---- 7. Build prompt + call provider (10-message sliding window) ----
    let systemPrompt = buildHelperSystemPrompt(
      ruleSourcesText,
      loadedCodexTitles,
      loadedPluginTitles,
      saveLockedToApex,
      selectedApexTargets,
      charactersBlock,
      blankApexOutline,
      extraHelpActive,
    );
    if (!charactersBlock && looksLikeCharacterQuestion(message)) {
      systemPrompt +=
        "\n\nCHARACTER CONTEXT NOTE: The player asked about their character but no character is attached to this question. Answer the rules side of their question, then gently remind them they can pick one of their saved characters from the Character Context dropdown above the chat for personalized advice. Do NOT invent character details.";
    }
    const chatMessages: HelperMessage[] = [...history, { role: "user", content: message }].slice(-10);

    const { text, error: providerError } = await callProvider(
      activeKey.provider,
      activeKey.api_key,
      activeKey.base_url,
      systemPrompt,
      chatMessages,
      body.aiModel,
    );

    if (providerError) {
      console.error("rules-helper provider error:", providerError);
      return json({ error: providerError }, 502);
    }
    if (!text.trim()) {
      return json({ error: "The AI returned an empty response. Try again, or check your key in AI Configuration." }, 502);
    }

    return json({ reply: text, sources, usedCharacters, characterNames });
  } catch (err) {
    console.error("rules-helper error:", err);
    return json({ error: (err as Error).message || "An unexpected error occurred" }, 500);
  }
});