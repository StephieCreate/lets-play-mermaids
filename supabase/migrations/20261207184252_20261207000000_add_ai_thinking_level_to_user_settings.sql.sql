/*
# Add AI thinking level to user_settings

1. Modified Tables
- `user_settings`: new nullable text column `ai_thinking_level`
  - Stores the player's chosen DeepSeek V4 Pro thinking/reasoning effort:
    'none' | 'low' | 'high' | 'max'.
  - Nullable: when unset, the backend already defaults DeepSeek V4 Pro to 'low'.
  - The legacy value 'medium' is normalized to 'low' in the app because the
    DeepSeek API silently upgrades 'medium' to 'high'.

2. Security
- No changes: the table already has owner-scoped RLS (select/insert/update
  own row via auth.uid()) and grants for the exposed roles, which cover the
  new column automatically.
*/

ALTER TABLE user_settings ADD COLUMN IF NOT EXISTS ai_thinking_level text;
