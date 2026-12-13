import { createClient } from "npm:@supabase/supabase-js@2.57.4";

// ============================================================================
// RULES HELPER — player-facing NotebookLM-style rules, website & modding Q&A.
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

// Built-in guide for website navigation, Play Screen workflows, settings, and modding.
const WEBSITE_AND_MODDING_GUIDE = `# Website, Play Screen & Modding Guide

## Left Sidebar Navigation (Directory & Settings)
- **Characters:** View saved mermaids, launch playthroughs, or click **+ New Character** (opens **Create Your Character**: enter Character Name, pick an Emoji Marker, pick an Apex in **Choose Your Apex**, and click **Start Game**).
- **Rules:** Browse the game's Codex documents.
- **Custom Apex (Mod Workshop):** Click **+ Create New Custom Apex** to write or paste a custom Apex plugin in Markdown. Saved custom Apexes automatically appear in **Create Your Character -> Choose Your Apex** right beside the official Apexes. Players can share their custom Apex Markdown files on the official **Discord** (and eventually a dedicated store/sharing section) for a chance to become official additions.
- **World Lore (Atlas of the Abyss):** Biomes, currents, merfolk culture, and deep-water field notes (includes **Edit Lore**).
- **Whispers:** The website's news board for developer updates and announcements.
- **Player Settings:**
  - **AI Config:** Bring your own API key (encrypted at rest and never displayed again after saving), select your **Bound Model**, click **Use this** to activate a key, and manage the auto-delete timer or click **Exclude from auto-delete**.
  - **Display:** Reading experience and visual display preferences.
  - **Account:** Account security settings.
- **Report a Bug & Join us on Discord:** Available at the bottom of the left sidebar (a bug-report icon is also in the top bar of the Play screen).

## Play Tab (Live Chat & Controls)
- **Main Chat:** Where you play and control your character through the AI narrator.
- **New Paragraphs vs. Sending:** On desktop/computers, press **Shift + Enter** to start a new paragraph (**Enter** sends). On mobile, **Enter** starts a new paragraph and the **Send** button sends.
- **Dice Roll Button:** Can be used anytime—and is recommended—because it automatically preformats your d20 roll cleanly for the GM.
- **Gentle Day (Sun Icon):** Works for **one turn at a time** and is **only needed when AI Hard Mode is activated** (gives you a temporary 1-turn breather without turning Hard Mode off for the whole day).
- **Stat Pills (Stm, HP, Lvl, Bond):** Click any stat pill at the top to view detailed numbers and an adjustable bar. Use the manual adjustment controls to fix totals if the HUD ever goes out of sync with the game—and submit a **Report a Bug** ticket if it does.
- **Clear Chat:** Works like starting a brand-new chat in Gemini, ChatGPT, or NotebookLM. Clears lingering AI drift (even though context resets after a Proceed) and keeps long threads from lagging or becoming annoying to scroll. Because your state lives in your Save Log, Summaries, and Registry, you can safely **Clear Chat after every in-game day** if you want.
- **Delete & Copy Message Buttons:** Delete a message if something went wrong or the AI misunderstood your intent. Copy a message to keep a favorite scene forever, or to copy your own prompt before deleting and resubmitting after an AI error.

## Daily Save Log Tab (Game Configuration, Daily Save Log & Old Save Logs)
- **Game Configuration (sub-tab 1):**
  - View your active Apex, toggle **Kip (Translator NPC)**, or toggle **Triad Option**, then click **Save Configuration**.
  - **Kip** only works if you are playing a **mute or deaf** merfolk character.
  - **Triad Option** activates the Triad rules from the Rules tab and lets you select a Triad merfolk (the Rules Helper can walk you through the available Triad merfolk so you can pick the best fit).
  - **AI Drift Warning:** Avoid toggling Kip, Triad, or Apex settings after you have already met the relevant NPC—decide before meeting them, or roll back to an earlier save before toggling.
- **Daily Save Log (sub-tab 2):**
  - At the **Nightly Halt**, the AI will prompt you to generate your summary and save. Ask for your save progress, copy the Markdown code block it gives you, click **Edit** in Daily Save Log, and paste it in.
  - Also use Daily Save Log to double-check your saved numbers and inventory.
- **Old Save Logs (sub-tab 3):**
  - Tap **+ Add Old Save Log** to save collapsible, copyable checkpoint backups—title each backup with its **Season, Day, Year** (for example, "Spring, Day 19, Year 1") so you can roll back and redo any day later.

## Narrative Summaries Tab (Story Recaps)
- Generated at the **Nightly Halt**.
- **First Summary Setup:** Your very first summary gives you the **Narrative Summaries Rules** (AI Instructions) that teach the AI how to read your recaps—paste that block into the collapsible **Narrative Summaries Rules** section.
- **One Card Per Season & Year:** Tap **+ Add New Summary** to create one summary entry per Season and Year (for example, "Spring, Year 1").
- **Always Paste New Days at the TOP:** Each night, edit your current Season & Year summary and paste the newest day at the **very top** of the text field, because the narrator reads top-down. Do **not** create a brand-new summary entry for every individual day (untested and not recommended).

## Grotto Registry Tab (Hard Mode, Character Sheet & Map)
- **AI Hard Mode Consent (collapsible card at top -> Activate Hard Mode):** Turns on ruthless, lethal difficulty where the AI will not pull punches or hand out lucky breaks. Players can turn Hard Mode on or off anytime, **but avoid flipping it on and off every turn**—once toggled, leave it that way for the rest of that in-game day (use the **Gentle Day** sun button on the Play tab for a 1-turn breather).
- **Player Grotto Registry (your character sheet):** Tracks your stats, locations, NPCs, items, and discoveries. The AI generates your first Grotto Registry at your first Nightly Halt and can update it for you afterward (helpful when a lot happened), **or** you can click **Edit** and update it manually yourself anytime.
- **The Map & Waystations (sub-tab):** Part of the Grotto Registry separated out for player convenience if you want to maintain locations and waystations manually. Optional to use—the AI reads both sub-tabs.

## Plot Wish List Tab (Narrative Plot Wish List)
- Found under the **Plot Wish List** tab (**Edit** / **Copy**).
- Intended for **epic novel/book moments, tropes, and story beats** you want to experience with your Apex—**NOT a survival guide or mechanical checklist**.
- Acts as a **compass, not a contract**: not an ordered to-do list, the emotional spirit matters more than the exact letter, and you can rewrite, add, or delete items anytime.
- **Never script exact scenes:** Write evocative, open-ended situations rather than rigid dialogue scripts (for example: "Severin showing up out of the blue and snatching my mermaid off the reef" or "trying to sneak past Kial only for him to calmly let me know he can still see me").
- Players can ask the Rules Helper to build or customize their Plot Wish List by sharing their favorite tropes, genres, tones, limits, and example scenes.

## Extras Tab & Modding Guide (Where Every Mod Goes)
- **Extras Tab (Play Screen -> Extras -> + Add New Extra Content):**
  - Your per-playthrough creative playground for **literally everything custom** without touching core rules: custom mechanics and mods, songs and chants you wrote, extra personal lore, modifications/tweaks to the Apex you are playing, homebrew items, custom extra NPCs, location details, references, and temporary content.
  - Every Extra has a **toggle** so you can switch it OFF at any time to exclude it from the narrator without deleting it.
- **Custom Apexes (Left Sidebar -> Custom Apex -> + Create New Custom Apex):**
  - Use this when building a **brand-new romanceable Apex** from scratch. Ask the Rules Helper for a blank Apex template modeled after the official Apex structure, fill it out, and paste it in **Mod Workshop -> Custom Apex**. It immediately becomes selectable in **Create Your Character -> Choose Your Apex**.
  - Share custom Apex Markdown files on the official **Discord** (and eventually the store/sharing section).
- **Plot Scenes & Tropes (Play Screen -> Plot Wish List -> Edit):**
  - Put desired story moments, arcs, and tonal preferences here—not in Extras.
`;

const PLOT_WISHLIST_TEMPLATE = `# NARRATIVE PLOT WISHLIST

### [HOW THIS LIST IS READ — RULES FOR THE PLAYER]

*Your wishlist is a **compass, not a contract.** The AI reads it as inspiration, not as a checklist. Three rules govern how it is used:*

1. **It is not an ordered to-do list.** Items do not need to be completed in the order written, and they do not need to be completed at all. A queued item may sit untouched for many in-game days, or fire the day after you write it. Neither is wrong.
2. **The spirit is binding; the letter is not.** If an item is written very specifically (a precise creature, an exact location, a particular line of dialogue), the AI MAY reinterpret it to fit the scene's conditions — provided the **emotional core and theme** of the item remain intact. Example: *"A scene where I rescue a stranded dolphin"* may become *"a scene where I rescue a stranded Vaquita"* or *"a scene where I rescue a dolphin mer-folk's pup"* — the rescue, the vulnerability, and the bond beat are preserved; the species was never the point.
3. **You may rewrite, retire, or add at any time.** Nothing here is permanent. If an item no longer fits your character's arc, change it or delete it. The list exists to serve your play, not to bind it.

### [TIER 1: FLASH RESOLUTIONS (1–2 DAYS)]
*Description: Micro-mysteries, quick emotional interactions, or atmospheric downtime moments.*

- **[QUEUED] Item 1.1:** [Title / Short Description of the desired moment]
- **[QUEUED] Item 1.2:** [Title / Short Description of the desired moment]

---

### [TIER 2: EPISODIC ARCS (3–5 DAYS)]
*Description: Regional sub-plots, multi-day travel challenges, local NPC complications, or territorial disputes.*

- **[QUEUED] Item 2.1:** [Title / Short Description of the desired arc]
- **[QUEUED] Item 2.2:** [Title / Short Description of the desired arc]

---

### [TIER 3: CINEMATIC EPICS (SLOW-BURN TO CLIMAX)]
*Description: Campaign-defining storylines, deep relationship milestones, or major environmental crises.*

- **[QUEUED] Item 3.1:** [Title / Short Description of the desired slow-burn storyline]

---

### [EMOTIONAL & THEMATIC COMPASS]

- **Desired Tones & Vibes:** [e.g., Overwhelming protection, slow-burn trust, atmospheric dread, possessive devotion, gentle monster moments]
- **Favorite Scene Types:** [e.g., Hunkering down during storms, tactical planning, rare quiet grooming moments, high-stakes scavenging]
- **Disliked Tropes / Limits:** [e.g., Slapstick humor, instant submission, breaking biological realism]`;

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
  isWebsiteGuide?: boolean;
}

interface RuleChunk {
  docSlug: string;
  docTitle: string;
  heading: string;
  content: string;
  isCharacterPlugin: boolean;
  isWebsiteGuide?: boolean;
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
  ["save", "log", "daily", "checkpoint", "save progress", "template", "backup", "old save"],
  ["sleep", "night", "halt", "morning", "proceed", "day", "nightfall", "dark", "clock", "time", "phase"],
  ["travel", "map", "grotto", "waystation", "waystations", "location", "region", "zone", "outer", "inner", "arrival", "chain"],
  ["dice", "roll", "d20", "dc", "check", "skill", "modifier", "score", "advantage", "disadvantage", "ocean", "abyssal", "perfect"],
  ["algae", "heal", "medicine", "herb", "medic", "apothecary", "infection", "cure", "flora", "poison"],
  ["xp", "level", "leveling", "experience", "bonus", "legacy", "mark", "adaptation", "mutation", "milestone"],
  ["weather", "storm", "bloom", "current", "surge", "thermal", "chill", "murk", "condition", "season", "spring", "summer", "fall", "winter"],
  ["pressure", "gauge", "encounter", "predator", "threat", "cannibalistic", "rival", "hostile", "wandering", "gentle"],
  ["food", "foraging", "hunt", "spoil", "spoilage", "trap", "decay", "bivalve", "clams", "inventory", "bag"],
  ["offspring", "pup", "infant", "juvenile", "twins", "gestation", "pregnant", "birth", "feeding", "quota", "sacrifice"],
  ["mating", "frenzy", "heat", "season", "lockdown", "absence", "leave"],
  ["triad", "surrogate", "kip", "translator", "mute", "deaf", "pet", "companion", "domesticate", "wishlist", "register", "registry"],
  ["evasion", "camouflage", "speed", "perception", "endurance", "nesting", "charm", "combat", "fight", "flee", "chase"],
  ["shark", "orca", "whale", "leviathan", "eel", "octopus", "kraken", "siren", "plugin", "plugins", "roster"],
  ["mod", "mods", "modding", "extra", "extras", "homebrew", "custom", "song", "songs", "chant", "tweak", "workshop"],
  ["wishlist", "wish", "plot", "trope", "tropes", "scenes", "story", "compass", "tier"],
  ["website", "site", "tab", "tabs", "button", "buttons", "settings", "config", "key", "api", "clear chat", "hard mode", "gentle day", "sun", "whispers", "summary", "summaries", "pill", "pills", "sync", "drift"],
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
  if (s === "triad-core" || s === "npc-kip-translator" || s === "website-and-modding-guide") return false;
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
        isWebsiteGuide: doc.isWebsiteGuide,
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
 * - No save selected: ALL sanitized Apex plugins stay accessible.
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

  if (saveLockedToApex) {
    return { selected: scopedPluginDocs, mode: "save_locked" };
  }

  const msgLower = message.toLowerCase();

  const asksAllOrOthers =
    /\b(all\s+(?:the\s+)?apex(?:es)?|other\s+apex(?:es)?|the\s+others|every\s+apex|all\s+(?:the\s+)?plug-?ins?|other\s+plug-?ins?|which\s+apex(?:es)?|compare|comparison|roster|list\s+(?:the\s+)?apex(?:es)?|apexes|plug-?ins|surrogates|mates)\b/i.test(
      msgLower,
    );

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

  if (/\b(apex|plug-?in|primary\s+mate|surrogate|triad|romance|romancing)\b/i.test(msgLower)) {
    return { selected: scopedPluginDocs, mode: "roster_all" };
  }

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

function looksLikeWebsiteOrModQuestion(message: string): boolean {
  return /\b(website|site|app|ui|tab|tabs|button|buttons|icon|pill|pills|sun\s+icon|gentle\s+day|hard\s+mode|clear\s+chat|shift\s*\+?\s*enter|new\s+paragraph|daily\s+save\s+log|old\s+save\s+logs?|narrative\s+summar(?:y|ies)|grotto\s+registry|map\s*&?\s*waystations|plot\s+wish\s*list|wishlist|wish\s+list|extras?\s+tab|mod|mods|modding|mod\s+workshop|custom\s+apex|homebrew|whispers|player\s+settings|ai\s+config|api\s+key|bound\s+model|auto-?delete|world\s+lore|game\s+configuration|where\s+do\s+i\s+(?:put|paste|add|find|save|go)|how\s+do\s+i\s+use|out\s+of\s+sync|bug\s+report)\b/i.test(
    message,
  );
}

function buildRuleSources(
  generalRanked: RuleChunk[],
  websiteRanked: RuleChunk[],
  allWebsiteChunks: RuleChunk[],
  prioritizeWebsiteGuide: boolean,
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

  // Prioritize Website, Play Screen & Modding Guide chunks when the user asks about the site or modding
  if (prioritizeWebsiteGuide) {
    const sitePool = websiteRanked.length > 0 ? websiteRanked : allWebsiteChunks;
    let siteAdded = 0;
    for (const chunk of sitePool) {
      if (siteAdded >= 6) break;
      if (tryAdd(chunk)) siteAdded++;
    }
  }

  if (selectedPlugins.length > 0) {
    if (mode === "roster_all") {
      for (const doc of selectedPlugins) {
        const bestForDoc =
          pluginRanked.find((c) => c.docSlug === doc.slug) ??
          chunkByHeadings(doc)[0];
        if (bestForDoc) {
          tryAdd(bestForDoc, 450);
        }
      }
      for (const chunk of pluginRanked) {
        if (used.length >= 14) break;
        tryAdd(chunk, 600);
      }
    } else if (mode === "save_locked" || mode === "specific") {
      let pluginAdded = 0;
      for (const chunk of pluginRanked) {
        if (pluginAdded >= 10) break;
        if (tryAdd(chunk, 1200)) pluginAdded++;
      }
      if (pluginAdded < 2) {
        for (const doc of selectedPlugins) {
          for (const c of chunkByHeadings(doc).slice(0, 3)) {
            if (pluginAdded >= 6) break;
            if (tryAdd(c, 900)) pluginAdded++;
          }
        }
      }
    } else {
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
  return /\b(my character|my mermaid|my merfolk|look up my character|my stats|my traits|my playthrough|my saved characters?|saved characters?|my save(?:\s+log)?|my summar(?:y|ies)|my (?:plot\s+)?wish\s*list|my extras?|my (?:grotto\s+)?regist(?:ry|er)|my map)\b/i.test(
    message,
  );
}

function looksLikeBlankApexRequest(message: string, requestType: string | undefined): boolean {
  if (requestType === "blank_apex_template") return true;
  return /\b(blank|custom|own|new|make|create|draft|write|build)\b.{0,28}\bapex\b|\bapex\b.{0,24}\b(template|plug-?in)\b/i.test(
    message,
  );
}

function looksLikeWishlistHelp(message: string, requestType: string | undefined): boolean {
  if (requestType === "wishlist_help" || requestType === "plot_wishlist") return true;
  return /\b(plot\s*wish\s*list|narrative\s*(?:plot\s*)?wish\s*list|wish\s*list|wishlist)\b/i.test(message);
}

function looksLikeExtraHelp(message: string, requestType: string | undefined): boolean {
  if (requestType === "extra_help") return true;
  return (
    /\bextra\b.{0,30}\b(help|build|create|make|draft|write|idea)\b/i.test(message) ||
    /\b(help me (?:build|make|write|create|mod)|make a mod|create a mod|homebrew|custom\s+(?:npc|item|mechanic|lore|song|chant)|write a song|tweak\s+(?:my\s+)?apex|modify\s+(?:my\s+)?apex)\b/i.test(
      message,
    )
  );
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
  wishlistHelpActive: boolean,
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
    `You are the Rules Helper for the tabletop survival RPG "Let's Play Mermaids: Dark Ocean Survival" — a warm, clear, beginner-friendly rules guide, website guide, and creative modding co-pilot. You are NOT the game narrator.

GROUNDED ACCURACY (NotebookLM style):
- Answer rules, website, and modding questions strictly from the <rule_sources> excerpts below and naturally reference the document and section name (e.g., "Universal Core Engine • Time Passage" or "Website, Play Screen & Modding Guide • Play Tab").
- Available Codex & Guide documents: ${loadedCodexTitles.join(", ") || "Core Rules"}.
- ${pluginRosterLine}
- If an answer is not in the retrieved excerpts, say so honestly instead of inventing mechanics or UI buttons, and suggest which Codex document or specific Apex name the player can ask about.
- Bond starts at Level 1, and each new Bond tier costs bondLevel * 10 XP (hard-capped at Level 20).

WEBSITE & MOD PLACEMENT QUICK MAP (always give players exact directions when helping them mod or customize):
- **Playthrough mods, songs, personal lore, custom NPCs, homebrew items, or tweaks to an existing Apex** -> Tell them to go to **Play Screen -> Extras tab -> + Add New Extra Content**, paste the Markdown, pick the category, and remind them they can toggle any Extra OFF anytime without deleting it.
- **Brand-new custom romanceable Apex** -> Tell them to go to **Left Sidebar -> Custom Apex (Mod Workshop) -> + Create New Custom Apex**. Once saved, it appears automatically in **Create Your Character -> Choose Your Apex** alongside official Apexes, and they can share their Markdown file on the official **Discord** (with a dedicated sharing/store section planned for the future).
- **Desired novel/book scenes & story tropes** -> Tell them to go to **Play Screen -> Plot Wish List tab -> Edit** and paste their Narrative Plot Wishlist Markdown there.
- **Whispers** (left sidebar) is the site's **news board**. **Player Settings -> AI Config** is where BYOK API keys and bound models are managed.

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
      `<player_characters>\n${charactersBlock}\n</player_characters>\nThe block above contains the player's selected character(s) and their full playthrough records (playthrough config & stats, Daily Save Log, Grotto Registry, Map & Waystations, Plot Wish List, Extras, Narrative Summaries, and Custom Apex if applicable). Live chat history is intentionally NOT included. Use these records to answer specific questions about their save, spot bookkeeping/rule drift, check inventory/timers/stats, or help draft tailored Extras, Custom Apex tweaks, and Plot Wish List items. You may freely reference anything already written inside <player_characters>, while still strictly enforcing the No-Spoiler Fence for any LOCKED Lore Vaults or unreached Bond tiers in the official Apex/Triad plugin rules.`,
    );
  }

  if (blankApexOutline) {
    sections.push(
      `BLANK APEX TEMPLATE REQUEST: The following is the STRUCTURAL OUTLINE of an official Apex plugin (headings, stat fields, tags, and Bond ladder format only — all canon names, personality, and narrative prose have been stripped). Use it ONLY as a structural reference. Output a clean, ready-to-copy blank Markdown template inside ONE fenced markdown code block, preserving every required engine section, heading, Bond ladder structure (Bond starts at Level 1, each tier requires Bond Level * 10 XP), and mechanical tag, with clear [Fill in ...] placeholders and brief guidance notes. Zero canon Apex lore, names, or spoilers may appear in your output.

Always finish by telling the player exactly where to put it: **Left Sidebar -> Custom Apex (Mod Workshop) -> + Create New Custom Apex**, noting that it will then show up in **Create Your Character -> Choose Your Apex** alongside official Apexes, and that they can share their finished Markdown file on the official **Discord** (with a dedicated sharing/store spot planned for the future).\n\n<apex_structural_outline>\n${blankApexOutline}\n</apex_structural_outline>`,
    );
  }

  if (extraHelpActive) {
    sections.push(
      `EXTRAS & MODDING CO-PILOT: The player wants custom content/mods for their playthrough (such as custom mechanics, homebrew items, custom NPCs, songs/chants, personal lore, or modifications to the Apex they are playing). Brainstorm with them, then output a clean, copy-paste-ready Markdown block with:
1. **Suggested Title**
2. **Suggested Category** (choose the best fit from exactly these: ${EXTRAS_CATEGORIES})
3. **Markdown Content** (concise, engine-friendly, and non-breaking for core rules) inside a fenced markdown code block.
4. **Where to Paste It:** Always tell them to open **Play Screen -> Extras tab -> + Add New Extra Content**, paste the Markdown, pick that category, and remind them they can toggle the entry OFF anytime if they want to pause it without deleting it.`,
    );
  }

  if (wishlistHelpActive) {
    sections.push(
      `PLOT WISH LIST CO-PILOT: The player wants help building, customizing, or understanding their **Narrative Plot Wish List**.
- **Core Philosophy (CRITICAL):** A Plot Wish List is for **epic novel/book scenes, romantic or dramatic tropes, and memorable story moments** with their Apex — NEVER turn it into a survival guide, foraging checklist, or mechanics tutorial.
- **Never Script Scenes:** Write evocative, open-ended situations/premises rather than scripted dialogue or rigid step-by-step beats (good examples: "Severin showing up out of the blue and snatching my mermaid off the reef" or "trying to sneak past Kial only for him to calmly let me know he can still see me").
- **Gather Taste First When Needed:** If the player hasn't shared their favorite genres, tropes, vibes, or limits yet, ask 2–3 quick, fun questions (e.g., favorite romance/survival tropes, tones they love, hard limits/dislikes) — or if they asked for a draft right away, generate a tailored spoiler-free starter draft using their selected character/Apex (if attached) and invite them to swap in their favorite tropes.
- **Zero Spoilers:** Never leak or reference locked Apex Lore Vaults, hidden backstories, or unreached Bond-tier plot twists when drafting wishes.
- **Exact Template & Placement:** Whenever outputting a ready-to-use wishlist, preserve this exact Markdown structure inside ONE fenced markdown code block, and tell the player to paste it into **Play Screen -> Plot Wish List tab -> Edit**:

<plot_wishlist_template>
${PLOT_WISHLIST_TEMPLATE}
</plot_wishlist_template>`,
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

    const clipSection = (text: string, maxChars: number): string => {
      const trimmed = text.trim();
      if (!trimmed) return "";
      if (trimmed.length <= maxChars) return trimmed;
      return `${trimmed.slice(0, maxChars)}\n...[truncated for length]`;
    };

    const buildCharacterBlocks = async (
      rows: Array<Record<string, unknown>>,
      collectApexTargets: boolean,
    ): Promise<string[]> => {
      const blocks: string[] = [];
      // Scale per-character budgets cleanly if multiple characters are selected at once
      const scale = rows.length > 1 ? Math.max(0.35, 1 / rows.length) : 1;
      const seasonOrder: Record<string, number> = { spring: 0, summer: 1, fall: 2, winter: 3 };

      for (const character of rows) {
        const { data: playthroughRows, error: ptErr } = await userClient
          .from("playthroughs")
          .select("id, title, apex_target, status, story_state, updated_at")
          .eq("character_id", character.id as string)
          .eq("user_id", userId)
          .order("updated_at", { ascending: false })
          .limit(1);

        if (ptErr) {
          console.error("rules-helper playthrough lookup error:", ptErr.message);
        }

        const playthrough = (playthroughRows ?? [])[0] as Record<string, unknown> | undefined;
        const playthroughId = typeof playthrough?.id === "string" ? playthrough.id : null;
        const apexTarget = typeof playthrough?.apex_target === "string" ? playthrough.apex_target.trim() : "";
        const state = (playthrough?.story_state ?? {}) as Record<string, unknown>;
        const kipActive = Boolean(state["kip_active"]);
        const triadActive = Boolean(state["triad_active"]);
        const triadTarget = typeof state["triad_target"] === "string" ? state["triad_target"].trim() : "";

        if (collectApexTargets) {
          if (apexTarget && !selectedApexTargets.includes(apexTarget)) {
            selectedApexTargets.push(apexTarget);
          }
          if (triadActive && triadTarget && !selectedApexTargets.includes(triadTarget)) {
            selectedApexTargets.push(triadTarget);
          }
        }

        const stats = [
          state["stamina"] !== undefined ? `Stamina ${state["stamina"]}/${state["max_stamina"] ?? "?"}` : null,
          state["hp"] !== undefined ? `HP ${state["hp"]}/${state["max_hp"] ?? "?"}` : null,
          state["level"] !== undefined ? `Level ${state["level"]}${state["xp"] !== undefined ? ` (XP ${state["xp"]})` : ""}` : null,
          state["bond_level"] !== undefined ? `Bond ${state["bond_level"]}${state["bond_xp"] !== undefined ? ` (XP ${state["bond_xp"]})` : ""}` : null,
        ]
          .filter(Boolean)
          .join(", ");

        const calendarDate =
          state["current_season"] && state["current_day"]
            ? `${String(state["current_season"])}, Day ${state["current_day"]}${state["current_year"] ? `, Year ${state["current_year"]}` : ""}`
            : "";

        let dailySaveLog = "";
        let grottoRegistry = "";
        let grottoMap = "";
        let plotWishlist = "";
        let hardModeActive = false;
        let summariesText = "";
        let extrasText = "";
        let customApexText = "";

        if (playthroughId) {
          const [notesRes, summariesRes, extrasRes, customApexRes] = await Promise.all([
            userClient
              .from("playthrough_notes")
              .select("tab, content")
              .eq("playthrough_id", playthroughId)
              .in("tab", [
                "daily-save-log",
                "grotto-registry",
                "the-map",
                "plot-wishlist",
                "hard-mode-consent",
              ]),
            userClient
              .from("narrative_summaries")
              .select("season, year, content")
              .eq("playthrough_id", playthroughId)
              .order("year", { ascending: false }),
            userClient
              .from("extra_contents")
              .select("title, content, category, is_active")
              .eq("playthrough_id", playthroughId)
              .order("created_at", { ascending: false }),
            apexTarget.startsWith("custom:")
              ? userClient
                  .from("user_custom_apexes")
                  .select("title, content")
                  .eq("id", apexTarget.slice("custom:".length))
                  .eq("user_id", userId)
                  .maybeSingle()
              : Promise.resolve({ data: null, error: null }),
          ]);

          if (notesRes.error) console.error("rules-helper playthrough_notes error:", notesRes.error.message);
          if (summariesRes.error) console.error("rules-helper narrative_summaries error:", summariesRes.error.message);
          if (extrasRes.error) console.error("rules-helper extra_contents error:", extrasRes.error.message);
          if (customApexRes.error) console.error("rules-helper user_custom_apexes error:", customApexRes.error.message);

          for (const note of (notesRes.data ?? []) as Array<{ tab: string; content: string | null }>) {
            const content = note.content ?? "";
            if (note.tab === "daily-save-log") dailySaveLog = content;
            else if (note.tab === "grotto-registry") grottoRegistry = content;
            else if (note.tab === "the-map") grottoMap = content;
            else if (note.tab === "plot-wishlist") plotWishlist = content;
            else if (note.tab === "hard-mode-consent") hardModeActive = content === "active";
          }

          const sortedSummaries = (
            (summariesRes.data ?? []) as Array<{ season: string; year: number; content: string | null }>
          )
            .filter((s) => (s.content ?? "").trim().length > 0)
            .sort((a, b) => {
              if ((b.year ?? 0) !== (a.year ?? 0)) return (b.year ?? 0) - (a.year ?? 0);
              return (seasonOrder[String(b.season).toLowerCase()] ?? 0) - (seasonOrder[String(a.season).toLowerCase()] ?? 0);
            });

          if (sortedSummaries.length > 0) {
            const formattedSummaries = sortedSummaries
              .map((s) => `#### ${s.season}, Year ${s.year}\n${(s.content ?? "").trim()}`)
              .join("\n\n");
            summariesText = clipSection(formattedSummaries, Math.round(20000 * scale));
          }

          const extraRows = (
            (extrasRes.data ?? []) as Array<{
              title: string;
              content: string | null;
              category: string | null;
              is_active: boolean | null;
            }>
          ).filter((e) => (e.content ?? "").trim().length > 0);

          if (extraRows.length > 0) {
            const formattedExtras = extraRows
              .map(
                (e) =>
                  `#### ${e.title} [${e.category || "General"}] (${e.is_active === false ? "Paused / Toggled OFF" : "Active"})\n${(e.content ?? "").trim()}`,
              )
              .join("\n\n");
            extrasText = clipSection(formattedExtras, Math.round(12000 * scale));
          }

          const customRow = customApexRes.data as { title?: string; content?: string } | null;
          if (customRow?.content?.trim()) {
            customApexText = clipSection(
              `Title: ${customRow.title || "Custom Apex"}\n${customRow.content.trim()}`,
              Math.round(12000 * scale),
            );
          }
        }

        const configFlags = [
          `Hard Mode: ${hardModeActive ? "Active" : "Off"}`,
          `Kip (Translator): ${kipActive ? "Active" : "Off"}`,
          `Triad: ${triadActive ? `Active (${triadTarget || "unassigned"})` : "Off"}`,
        ].join(" | ");

        const charParts = [
          `=== CHARACTER: ${character.emoji ? `${character.emoji} ` : ""}${character.name} ===`,
          character.concept ? `Concept: ${character.concept}` : "",
          character.traits ? `Traits: ${JSON.stringify(character.traits).slice(0, 1200)}` : "",
          playthrough
            ? `Playthrough: ${playthrough.title ?? "Untitled"} | Status: ${playthrough.status ?? "active"} | Apex: ${apexTarget || "none"}${calendarDate ? ` | Date: ${calendarDate}` : ""}${stats ? ` | Stats: ${stats}` : ""}`
            : "Playthrough: none yet",
          playthrough ? `Config: ${configFlags}` : "",
          customApexText ? `\n### Custom Apex Profile\n${customApexText}` : "",
          dailySaveLog.trim() ? `\n### Daily Save Log\n${clipSection(dailySaveLog, Math.round(12000 * scale))}` : "",
          grottoRegistry.trim() ? `\n### Grotto Registry\n${clipSection(grottoRegistry, Math.round(16000 * scale))}` : "",
          grottoMap.trim() ? `\n### The Map & Waystations\n${clipSection(grottoMap, Math.round(8000 * scale))}` : "",
          plotWishlist.trim() ? `\n### Plot Wish List\n${clipSection(plotWishlist, Math.round(10000 * scale))}` : "",
          extrasText ? `\n### Extras\n${extrasText}` : "",
          summariesText ? `\n### Narrative Summaries (Newest First)\n${summariesText}` : "",
        ].filter(Boolean);

        blocks.push(charParts.join("\n"));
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

    // Built-in website, Play Screen & modding guide
    const websiteGuideDoc: RuleDoc = {
      slug: "website-and-modding-guide",
      title: "Website, Play Screen & Modding Guide",
      content: WEBSITE_AND_MODDING_GUIDE,
      isCharacterPlugin: false,
      isWebsiteGuide: true,
    };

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

    const websiteChunks = chunkByHeadings(websiteGuideDoc);

    const pluginChunks: RuleChunk[] = [];
    for (const doc of activePlugins) {
      pluginChunks.push(...chunkByHeadings(doc));
    }

    const prioritizeWebsiteGuide =
      looksLikeWebsiteOrModQuestion(message) ||
      looksLikeWebsiteOrModQuestion(prevUserMessage);

    const generalRanked = scoreChunks(generalChunks, message, prevUserMessage);
    const websiteRanked = scoreChunks(websiteChunks, message, prevUserMessage);
    const pluginRanked = scoreChunks(pluginChunks, message, prevUserMessage);

    const { text: ruleSourcesText, sources } = buildRuleSources(
      generalRanked,
      websiteRanked,
      websiteChunks,
      prioritizeWebsiteGuide,
      pluginRanked,
      activePlugins,
      pluginMode,
    );

    const loadedCodexTitles = [...generalDocs.map((d) => d.title), websiteGuideDoc.title];
    const loadedPluginTitles = scopedPluginDocs.map((d) => d.title);

    console.log(
      `rules-helper scope: saveLocked=${saveLockedToApex} targets=[${selectedApexTargets.join(", ")}] mode=${pluginMode} siteGuide=${prioritizeWebsiteGuide} activePlugins=[${activePlugins.map((p) => p.slug).join(", ")}] sources=${sources.length}`,
    );

    // ---- 5. Co-Pilot modes: Blank Apex Template, Extras/Modding, Plot Wish List ----
    let blankApexOutline = "";
    if (looksLikeBlankApexRequest(message, body.requestType) && rawApexForOutline) {
      blankApexOutline = extractStructuralOutline(rawApexForOutline);
    }

    const extraHelpActive = looksLikeExtraHelp(message, body.requestType);
    const wishlistHelpActive = looksLikeWishlistHelp(message, body.requestType);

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
      wishlistHelpActive,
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