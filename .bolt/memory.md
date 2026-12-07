# Project memory

## Product intent & audience

- RPG web application ("Let's Play Mermaids") with AI narration served via a Supabase Edge Function (`narrate`, deepseek model with `deepseek-v4-pro`), built as a production-grade, structured AI pipeline with embedded prompt instructions (e.g., "RESPONSE BUDGET").
- Gameplay model: players clear chat between "days"; narration state includes HP/Stamina/Bond stats, Day/Season/Time, turn counters, Gentle Day toggle, turn modes, and day-isolated conversation history.
- Player-editable state files drive narration: Daily Save Log, Grotto Registry + Map, Plot Wishlist.

## Brand personality & voice

- `.bolt/prompt` contains authoritative global design/voice instructions; reference it rather than restating.

## Visual design & UX direction

- Stack: Vite + React + Tailwind CSS + lucide-react icons; `@/` path alias maps to `src/`.
- No project-specific visual/UX context inferred yet beyond what `.bolt/prompt` already specifies.

## Decisions, constraints & rationale

- Backend: Supabase; Edge Functions deployed directly. `narrate` lives at `supabase/functions/narrate/` with a helper `promptBuilder.ts`.
- User preference: deploy code as-is; minimal edits only when blockers prevent deployment. Earlier broken states are recoverable via Version History.
- DeepSeek prompt caching architecture (Zone 1/Zone 2): `messages[0]` (system prompt) must stay 100% static and byte-identical across turns — only static rules, lore, character/Apex profiles, formatting rules, and static anti-drift rails, with deterministic rule ordering. All per-turn dynamic content (stats, Save Log, Registry/Map, Wishlist, summaries, Gentle Day, live drift reminders) is appended after chat history on the final user message via `buildDynamicUserTail` (blocks: `<daily_save_log>`, `<grotto_registry>`, `<plot_wishlist>`).
- Conversation history is day-isolated and append-only — no rolling `.slice(-N)` window, deliberately kept so the history prefix never shifts.
- Cache telemetry added: every DeepSeek call logs `[deepseek-cache]` with `cache_hit`, `cache_miss`, `completion` tokens and prompt lengths, so hit rate is observable in function logs.
- Rationale: mid-day mutations to state files previously rewrote the system prompt, invalidating the entire cached prefix (~24K recurring miss). Day changes or Save Log updates rebuild only the tail; the static system prefix stays cached.

## Open questions & assumptions

- Full functional surface of `narrate` beyond narration is not yet documented; whether other Edge Functions exist or are planned.
- Whether the chunked-trim safeguard (work order item 4) is needed if history ever stops being day-isolated.
- Effectiveness of the cache fix (observed hit rates in `[deepseek-cache]` logs) not yet confirmed by real usage data.