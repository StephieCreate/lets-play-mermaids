# Project memory

## Product intent & audience

- RPG web application ("Let's Play Mermaids") with AI narration served via a Supabase Edge Function (`narrate`, deepseek model `deepseek-v4-pro`), built as a production-grade, structured AI pipeline with embedded prompt instructions (e.g., "RESPONSE BUDGET").
- Gameplay model: players clear chat between "days"; narration state includes HP/Stamina/Bond stats, Day/Season/Time, turn counters, Gentle Day toggle, turn modes, and day-isolated conversation history.
- Player-editable state files drive narration: Daily Save Log, Grotto Registry + Map, Plot Wishlist.

## Brand personality & voice

- `.bolt/prompt` contains authoritative global design/voice instructions; reference it rather than restating.

## Visual design & UX direction

- Stack: Vite + React + Tailwind CSS + lucide-react icons; `@/` path alias maps to `src/`.
- No project-specific visual/UX context inferred yet beyond what `.bolt/prompt` already specifies.

## Decisions, constraints & rationale

- Backend: Supabase; Edge Functions deployed directly. `narrate` lives at `supabase/functions/narrate/` with helpers `promptBuilder.ts` and `aiProviders.ts`.
- User preference: deploy code as-is; minimal edits only when blockers prevent deployment. Earlier broken states are recoverable via Version History.
- DeepSeek prompt caching architecture (final): `messages[0]` is assembled in fixed deterministic order — top: core rulebooks, lore, character/Apex profiles, formatting rules, permanent static anti-drift rails; bottom: day-static block in fixed order (1. Narrative Summaries, 2. Grotto Registry + Map, 3. Plot Wishlist, 4. Daily Save Log). The four day-static files were moved out of the tail into `messages[0]` because they only change at day end (`Proceed`), eliminating ~28K–32K chars re-billed as cache miss every turn.
- `buildDynamicUserTail` is now ultra-lean (~1.1–1.7K chars, <1K tokens): only `<turn_mode>`, `<current_story_state>`, and optional Gentle Day directive. Summary day-chunk slicing reads the day-frozen Save Log, not live player input, so the block stays byte-identical within a day.
- Conversation history is day-isolated and append-only — no rolling `.slice(-N)` window; turns stay byte-identical on replay.
- Thinking payload hard-locked for `deepseek-v4-pro`: thinking enabled always sends explicit `reasoning_effort` (defaults `low`; `medium`/`undefined`/`null` normalize to `low` — DeepSeek maps `medium` up to `high`); `off` sends `thinking: disabled` and omits effort. Fixed bug where computed `low` default was never attached to the payload (caused DeepSeek-default-high spikes, e.g. 9,212 output tokens).
- Telemetry: every DeepSeek call logs `[deepseek-cache]` with prompt/cache-hit/cache-miss/completion/reasoning tokens, `system_prompt_chars`, `dynamic_tail_chars`, and the exact `thinking`/`reasoning_effort` sent (fixed a shadow-variable bug that printed "(none)").
- Rationale: mid-day mutations to state files previously rewrote the cached prefix; now day changes or Save Log updates rebuild only the bottom of `messages[0]` within a day, and the system prefix stays cached.

## Open questions & assumptions

- Cache effectiveness with the new architecture unconfirmed: `[deepseek-cache]` logs should show high `cache_hit` and `dynamic_tail_chars` ~1,000–1,700 — needs real usage verification.
- Whether the four day-static blocks at the bottom of `messages[0]` invalidate the cached prefix in a way that still triggers re-bills on day changes (expected and accepted, but unmeasured).
- Full functional surface of `narrate` beyond narration is not yet documented; whether other Edge Functions exist or are planned.
- Whether the chunked-trim safeguard is needed if history ever stops being day-isolated.