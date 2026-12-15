# Project memory

## Product intent & audience

- RPG web application ("Let's Play Mermaids") with AI narration served via Supabase Edge Functions (`narrate` on a deepseek model, plus `rules-helper`), built as a structured AI pipeline with embedded prompt instructions (e.g., "RESPONSE BUDGET").
- Gameplay: players clear chat between "days"; narration state includes HP/Stamina/Bond stats, Day/Season/Time, turn counters, Gentle Day toggle, turn modes, and day-isolated conversation history.
- Player-editable state files drive narration: Daily Save Log, Grotto Registry + Map, Plot Wishlist.
- Apex system: official Apexes selectable at Character Creation, each with a rule document in Supabase `rule_documents` / `store_cartridges`; Custom Apexes also supported.

## Brand personality & voice

- `.bolt/prompt` contains authoritative global design/voice instructions; reference it rather than restating.

## Visual design & UX direction

- Stack: Vite + React + Tailwind CSS + lucide-react icons; `@/` path alias maps to `src/`.
- Key screens: Character Creation (Choose Your Apex), Play Screen, Daily Save Log (Game Configuration), Rules/Codex (`RulesPage.tsx` tabs with availability badges), Dev Mode Studio (Rule Tools).
- Official Apex roster and Codex tabs share availability metadata via `src/data/apexes.ts`; display config derives from this single source.

## Decisions, constraints & rationale

- Backend: Supabase; Edge Functions deployed directly. `narrate` at `supabase/functions/narrate/` with helpers `promptBuilder.ts`, `aiProviders.ts`, `types.ts`, `ruleTokenPruning.ts`; `rules-helper` at `supabase/functions/rules-helper/`.
- User preference: deploy code as-is; minimal edits only when blockers prevent deployment. Version History allows recovery.
- No hardcoded Apex whitelists in Edge Functions: `apexRuleSlug` builds slugs generically as `apex-<target>`; pruning and `rules-helper` match any `apex-*` slug by name. Edge Functions only need redeploy when these files change.
- Vanna fully unlocked (frontend-only flags were removed):
  - `src/data/apexes.ts`: `available: true` (drives Character Creation, Play Screen, character cards).
  - `src/components/RulesPage.tsx`: Codex tab `available: true, badge: 'available'`.
  - No Edge Function changes or redeployments required.
- Vanna identifiers: `apex_target` = `vanna`; rule document slug = `apex-vanna`. Display name "Vanna", species "Silky Shark" (Codex tab has pre-existing "Silkie Shark" spelling difference, left as-is pending user decision).
- Guardrails honored: Custom Apex functionality untouched; no writes to Vanna content in Supabase; core narration files (`promptBuilder.ts`, `gameMechanics.ts`, `narrate/index.ts`, `rules-helper` context logic) unmodified.
- DeepSeek prompt caching: `messages[0]` assembled in fixed order — static prefix (rulebooks, lore, profiles, formatting rules) then day-static block (Narrative Summaries, Grotto Registry + Map, Plot Wishlist, Daily Save Log) which only changes at day end (`Proceed`), avoiding per-turn cache-miss re-bills of ~28–32K chars.
- `buildDynamicUserTail` is ultra-lean (~1.1–1.7K chars): only `<turn_mode>`, `<current_story_state>`, optional Gentle Day directive; day-chunk slicing reads day-frozen Save Log.
- Conversation history is day-isolated and append-only; turns stay byte-identical on replay.
- Thinking payload hard-locked for deepseek: explicit `reasoning_effort` always sent (defaults `low`; `medium`/null normalize to `low`); `off` omits effort. Telemetry: `[deepseek-cache]` logs tokens, prompt chars, dynamic tail chars, thinking settings.
- Vanna rule document now saved and verified: slug `apex-vanna`, ~160,833 chars, owned by the user's account (chunmeiguiproduction@gmail.com), updated recently. Both `narrate` and `rules-helper` will pick it up with no further changes. Note: she is by far the largest plugin — worth remembering if cartridge exports ever hit size limits.
- Store distinction: `rule_documents` serve the owner's saves; `store_cartridges` make an Apex downloadable to all players. Next step per user: export/update the store cartridge to include Vanna.

## Open questions & assumptions

- Resolved: Vanna rule document previously missing is now saved in `rule_documents` under the user's account.
- Pending: store cartridge update so Vanna becomes downloadable to players without a save (user planned to do this).
- Unresolved: whether to align the "Silky"/"Silkie" Shark spelling across `apexes.ts` and `RulesPage.tsx`.
- Cache effectiveness unconfirmed: `[deepseek-cache]` logs should show high `cache_hit` and `dynamic_tail_chars` ~1,000–1,700; needs real-usage verification. Also unmeasured: accepted re-bills when the day-static block rewrites at day change.
- Full functional surface of `narrate` beyond narration not yet documented; whether other Edge Functions exist or are planned.
- Whether chunked-trim safeguard is needed if history ever stops being day-isolated.
- Whether Vanna's ~160K plugin causes any cartridge size/export limits — untested until store update.