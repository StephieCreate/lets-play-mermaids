import { createElement, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Eraser, Loader2, Send, Square, Trash2, X } from 'lucide-react';
import { useAiPreferences } from '@/context/AiPreferencesContext';
import { useChatScrollBottom } from '@/hooks/useChatScrollBottom';
import { useFontSettings } from '@/context/FontSettingsContext';
import { supabase } from '@/lib/supabase';
import { handleChatKeyDown } from '@/lib/deviceInput';
import MarkdownChat from '@/components/devMode/MarkdownChat';
import { estimateTokens, type DevFile } from '@/components/devMode/versionScanner';

export type DevChatRole = 'rule_dev' | 'world_lore' | 'whispers';

const DEV_ROLE_CONFIG: Record<
  DevChatRole,
  {
    label: string;
    assistantName: string;
    chatType: string;
    placeholder: string;
    emptyHint: string;
    starterChats: string[];
  }
> = {
  rule_dev: {
    label: 'Rule Dev',
    assistantName: 'Rule Dev',
    chatType: 'dev_assistant',
    placeholder: 'Ask Rule Dev about mechanics, balance, or rule patches...',
    emptyHint:
      'Chat freely about rules, balance, and edits. Check the files you want in Rule Tools first so the assistant can read them.',
    starterChats: [
      'Audit attached rules for conflicts',
      'Review Bond & XP balance',
      'Tighten wording & flag redundant rules',
      'Recommend version bumps for modified files',
    ],
  },
  world_lore: {
    label: 'World Lore Architect',
    assistantName: 'World Lore Architect',
    chatType: 'dev_world_lore',
    placeholder: 'Draft Atlas of the Abyss lore, biomes, or canon checks...',
    emptyHint:
      'Your published World Lore codex is loaded automatically. Attach rule files in Rule Tools if you want to cross-check against in-game lore.',
    starterChats: [
      'Audit published World Lore for gaps or contradictions',
      'Draft a new collapsible field-note section in HTML',
      'Cross-check Atlas of the Abyss against attached rules',
      'Brainstorm biome ecology & merfolk culture details',
    ],
  },
  whispers: {
    label: 'Whispers Assistant',
    assistantName: 'Whispers Assistant',
    chatType: 'dev_whispers',
    placeholder: 'Draft a new Abyssal Whisper patch note as Torva or Stephana...',
    emptyHint:
      'Your latest Abyssal Whispers posts are loaded automatically. Paste rough dev notes or attach rules to draft your next update.',
    starterChats: [
      'Draft a Phase update in Torva’s voice',
      'Draft a Phase update in Stephana’s voice',
      'Turn my recent rule changes into player-facing patch notes',
      'Review our last 3 Whispers for tone & continuity',
    ],
  },
};

interface ChatMessage {
  id: string | null;
  role: 'user' | 'assistant';
  content: string;
  deleting?: boolean;
}

interface SavedChatRow {
  id: string;
  role: 'user' | 'assistant';
  content: string;
}

type NullableAbortController = AbortController | null;

const MAX_CHAT_FILES_BYTES = 8_000_000;
const MAX_SAVED_MESSAGES = 200;

async function fetchSavedMessages(userId: string, chatType: string): Promise<ChatMessage[]> {
  const { data, error } = await supabase
    .from('assistant_chat_messages')
    .select('id, role, content')
    .eq('user_id', userId)
    .eq('chat_type', chatType)
    .order('created_at', { ascending: true })
    .limit(MAX_SAVED_MESSAGES);
  if (error) {
    console.error('Could not load saved dev chat', error);
    return [];
  }
  return ((data ?? []) as SavedChatRow[]).map((row) => ({
    id: row.id,
    role: row.role,
    content: row.content,
  }));
}

async function insertChatMessage(
  userId: string,
  chatType: string,
  role: 'user' | 'assistant',
  content: string,
): Promise<string | null> {
  const { data, error } = await supabase
    .from('assistant_chat_messages')
    .insert({ user_id: userId, chat_type: chatType, role, content })
    .select('id')
    .single();
  if (error || !data) {
    console.error('Could not save dev chat message', error);
    return null;
  }
  return (data as { id: string }).id;
}

async function deleteChatMessage(rowId: string, chatType: string): Promise<boolean> {
  const { error } = await supabase
    .from('assistant_chat_messages')
    .delete()
    .eq('id', rowId)
    .eq('chat_type', chatType);
  if (error) {
    console.error('Could not delete dev chat message', error);
    return false;
  }
  return true;
}

async function clearChatMessages(userId: string, chatType: string): Promise<boolean> {
  const { error } = await supabase
    .from('assistant_chat_messages')
    .delete()
    .eq('user_id', userId)
    .eq('chat_type', chatType);
  if (error) {
    console.error('Could not clear dev chat', error);
    return false;
  }
  return true;
}

interface DevChatTabProps {
  userId: string;
  attachedFiles: DevFile[];
  onOpenFiles: () => void;
  pendingPrompt: string | null;
  onConsumePendingPrompt: () => void;
}

export default function DevChatTab({
  userId,
  attachedFiles,
  onOpenFiles,
  pendingPrompt,
  onConsumePendingPrompt,
}: DevChatTabProps) {
  const { activePreference } = useAiPreferences();
  const { fontFamilyClass, fontPx } = useFontSettings();

  const [devRole, setDevRole] = useState<DevChatRole>('rule_dev');
  const activeRoleConfig = DEV_ROLE_CONFIG[devRole];

  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatHistoryLoading, setChatHistoryLoading] = useState(true);
  const [confirmClear, setConfirmClear] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [chatSending, setChatSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [activeModelLabel, setActiveModelLabel] = useState<string>('');

  const { containerRef: feedRef } = useChatScrollBottom<HTMLDivElement>(chatMessages.length, {
    resnapSignal: devRole,
    disabled: chatHistoryLoading,
  });
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const abortControllerRef = useRef<NullableAbortController>(null);

  const attachedTokens = useMemo(
    () => estimateTokens(attachedFiles.map((f) => f.content).join('\n')),
    [attachedFiles],
  );

  const autoGrowInput = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, []);

  // Load active model label
  useEffect(() => {
    let cancelled = false;
    supabase
      .from('user_ai_keys_safe')
      .select('id, provider, label')
      .eq('user_id', userId)
      .eq('is_active', true)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled || !data) return;
        const modelPref = localStorage.getItem(`model_pref_${data.id}`);
        setActiveModelLabel(modelPref || data.label || data.provider || 'Active key');
      });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  // Load saved history whenever mode changes
  useEffect(() => {
    let cancelled = false;
    setChatHistoryLoading(true);
    setConfirmClear(false);
    setChatError(null);
    fetchSavedMessages(userId, activeRoleConfig.chatType).then((saved) => {
      if (!cancelled) setChatMessages(saved);
      setChatHistoryLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, activeRoleConfig.chatType]);

  // Receive version audit prompt from Scanner tab
  useEffect(() => {
    if (!pendingPrompt) return;
    setDevRole('rule_dev');
    setChatInput(pendingPrompt);
    onConsumePendingPrompt();
    window.setTimeout(() => {
      autoGrowInput();
      inputRef.current?.focus();
    }, 0);
  }, [pendingPrompt, onConsumePendingPrompt, autoGrowInput]);

  const sendChat = useCallback(
    async (history: ChatMessage[]): Promise<boolean> => {
      setChatSending(true);
      setChatError(null);
      const controller = new AbortController();
      abortControllerRef.current = controller;
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        const token = sessionData.session?.access_token;
        if (!token) throw new Error('Your session expired. Sign in again and retry.');

        let chosenModel: string | undefined;
        const { data: activeKeyRow } = await supabase
          .from('user_ai_keys_safe')
          .select('id')
          .eq('user_id', userId)
          .eq('is_active', true)
          .maybeSingle();
        if (activeKeyRow?.id) {
          chosenModel =
            (activePreference?.provider && activePreference.model
              ? activePreference.model
              : localStorage.getItem(`model_pref_${activeKeyRow.id}`)) ?? undefined;
        }

        let payloadBytes = 0;
        const attachedPayload = attachedFiles
          .map((f) => ({ title: f.title, slug: f.slug, versionTag: '', source: f.kind, content: f.content }))
          .filter((f) => {
            payloadBytes += f.content.length;
            return payloadBytes <= MAX_CHAT_FILES_BYTES;
          });

        const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/narrate`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            mode: 'dev_assistant',
            devRole,
            messages: history,
            attachedFiles: attachedPayload,
            aiModel: chosenModel,
            aiThinkingLevel:
              chosenModel === 'deepseek-v4-pro'
                ? (activePreference?.thinkingLevel ?? 'low')
                : undefined,
          }),
          signal: controller.signal,
        });

        const data = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(data?.error || `The Dev Assistant could not respond (${response.status}).`);
        }
        if (!data?.reply) {
          throw new Error('The Dev Assistant returned an empty response. Try again.');
        }
        const savedId = await insertChatMessage(userId, activeRoleConfig.chatType, 'assistant', data.reply);
        setChatMessages([...history, { id: savedId, role: 'assistant', content: data.reply }]);
      } catch (err) {
        if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          return true;
        }
        setChatError(err instanceof Error ? err.message : 'The Dev Assistant could not respond. Please try again.');
      } finally {
        setChatSending(false);
        abortControllerRef.current = null;
      }
      return false;
    },
    [attachedFiles, userId, activePreference, devRole, activeRoleConfig.chatType],
  );

  const handleSend = () => {
    const text = chatInput.trim();
    if (!text || chatSending) return;
    const currentChatType = activeRoleConfig.chatType;
    const optimistic: ChatMessage = { id: null, role: 'user', content: text };
    const nextHistory = [...chatMessages, optimistic];
    setChatMessages(nextHistory);
    setChatInput('');
    if (inputRef.current) inputRef.current.style.height = 'auto';
    void (async () => {
      const savedId = await insertChatMessage(userId, currentChatType, 'user', text);
      if (savedId) {
        setChatMessages((prev) => prev.map((m) => (m === optimistic ? { ...m, id: savedId } : m)));
      }
      const aborted = await sendChat(nextHistory);
      if (aborted) {
        setChatInput(text);
        if (inputRef.current) inputRef.current.style.height = 'auto';
        setChatMessages((prev) => {
          for (let i = prev.length - 1; i >= 0; i--) {
            if (prev[i].role === 'user' && prev[i].content === text) {
              const next = prev.slice();
              next.splice(i, 1);
              return next;
            }
          }
          return prev;
        });
        if (savedId) await deleteChatMessage(savedId, currentChatType);
        window.setTimeout(() => autoGrowInput(), 0);
      }
    })();
  };

  const clearChat = async () => {
    setChatMessages([]);
    setConfirmClear(false);
    setChatError(null);
    setChatInput('');
    if (inputRef.current) inputRef.current.style.height = 'auto';
    await clearChatMessages(userId, activeRoleConfig.chatType);
  };

  const deleteMessage = async (idx: number) => {
    const target = chatMessages[idx];
    if (!target?.id) {
      setChatMessages((prev) => prev.filter((_, i) => i !== idx));
      return;
    }
    setChatMessages((prev) => prev.map((m, i) => (i === idx ? { ...m, deleting: true } : m)));
    const ok = await deleteChatMessage(target.id, activeRoleConfig.chatType);
    if (ok) {
      setChatMessages((prev) => prev.filter((_, i) => i !== idx));
    } else {
      setChatMessages((prev) => prev.map((m, i) => (i === idx ? { ...m, deleting: false } : m)));
      setChatError('That message could not be deleted. Please try again.');
    }
  };

  const copyMessage = (content: string, idx: number) => {
    void navigator.clipboard.writeText(content);
    setCopiedIndex(idx);
    window.setTimeout(() => setCopiedIndex(null), 1800);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:glass-panel lg:rounded-2xl">
      {/* PINNED TOP MODE BAR (3-MODE SELECTOR + CLEAR) */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-abyss-700/35 bg-abyss-950/60 px-3 py-2 sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
          <label
            htmlFor="dev-chat-role-select"
            className="hidden text-[11px] font-semibold uppercase tracking-[0.14em] text-muted sm:inline"
          >
            Mode
          </label>
          <select
            id="dev-chat-role-select"
            value={devRole}
            onChange={(e) => setDevRole(e.target.value as DevChatRole)}
            disabled={chatSending}
            aria-label="Dev Chat Mode"
            className="min-h-8 rounded-lg border border-amber-400/35 bg-abyss-900/90 px-2.5 py-1 text-xs font-semibold text-amber-200 outline-none focus:border-amber-300/70 disabled:opacity-50"
          >
            <option value="rule_dev" className="bg-abyss-900 text-pearl">
              Rule Dev
            </option>
            <option value="world_lore" className="bg-abyss-900 text-pearl">
              World Lore Architect
            </option>
            <option value="whispers" className="bg-abyss-900 text-pearl">
              Whispers Assistant
            </option>
          </select>
        </div>

        {confirmClear ? (
          <div className="flex shrink-0 items-center gap-1.5">
            <span className="text-xs text-coral-300">Clear {activeRoleConfig.label}?</span>
            <button
              type="button"
              onClick={clearChat}
              className="rounded-lg bg-coral-500/25 px-2 py-1 text-xs font-semibold text-coral-200 transition-colors hover:bg-coral-500/40"
            >
              Yes
            </button>
            <button
              type="button"
              onClick={() => setConfirmClear(false)}
              className="rounded-lg border border-abyss-400/30 px-2 py-1 text-xs font-medium text-muted transition-colors hover:text-pearl"
            >
              No
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setConfirmClear(true)}
            disabled={chatMessages.length === 0}
            className="inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-lg border border-abyss-500/35 bg-abyss-800/40 px-2.5 py-1 text-xs font-medium text-muted transition-colors hover:text-pearl disabled:opacity-40"
            title={`Clear ${activeRoleConfig.label} chat`}
          >
            <Eraser className="h-3.5 w-3.5"/>
            <span>Clear</span>
          </button>
        )}
      </div>

      {/* SCROLLABLE CHAT FEED */}
      <div
        ref={feedRef}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 py-3 sm:px-5 sm:py-4"
      >
        {chatHistoryLoading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted">
            <Loader2 className="h-4 w-4 animate-spin"/>
            Loading your saved conversation...
          </div>
        ) : (
          <>
            {chatMessages.length === 0 && !chatSending && (
              <div className="rounded-xl border border-dashed border-abyss-600/40 bg-abyss-950/30 p-4 text-center sm:p-5">
                <p className="mb-3 text-sm text-muted">{activeRoleConfig.emptyHint}</p>
                <div className="flex flex-wrap justify-center gap-2">
                  {activeRoleConfig.starterChats.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => {
                        setChatInput(chip);
                        window.setTimeout(() => {
                          autoGrowInput();
                          inputRef.current?.focus();
                        }, 0);
                      }}
                      className="rounded-full border border-foam-400/30 bg-foam-900/20 px-3 py-1.5 text-xs font-medium text-foam-200 transition-colors hover:bg-foam-900/40"
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {chatMessages.map((message, idx) => (
              <div
                key={message.id ?? `local-${idx}`}
                className={`group relative min-w-0 rounded-2xl border p-3.5 sm:p-5 ${
                  message.role === 'user'
                    ? 'border-abyss-400/30 bg-abyss-600/20'
                    : 'border-abyss-600/30 bg-abyss-950/40'
                } ${message.deleting ? 'pointer-events-none opacity-40' : ''}`}
              >
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p
                    className={`text-xs font-semibold uppercase tracking-[0.16em] ${
                      message.role === 'user' ? 'text-abyss-200/70' : 'text-amber-200/70'
                    }`}
                  >
                    {message.role === 'user' ? 'You' : activeRoleConfig.assistantName}
                  </p>
                  <div className="flex shrink-0 items-center gap-0.5 opacity-75 transition-opacity sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100">
                    <button
                      type="button"
                      onClick={() => copyMessage(message.content, idx)}
                      className="flex h-6 w-6 items-center justify-center rounded-md text-muted hover:bg-abyss-700/50 hover:text-pearl"
                      title="Copy message"
                      aria-label="Copy message"
                    >
                      {copiedIndex === idx ? (
                        <Check className="h-4 w-4 text-emerald-400"/>
                      ) : (
                        <Copy className="h-4 w-4"/>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteMessage(idx)}
                      disabled={message.deleting}
                      className="flex h-6 w-6 items-center justify-center rounded-md text-muted hover:bg-coral-900/30 hover:text-coral-300 disabled:opacity-40"
                      title="Delete message"
                      aria-label="Delete message"
                    >
                      {message.deleting ? (
                        <Loader2 className="h-4 w-4 animate-spin"/>
                      ) : (
                        <Trash2 className="h-4 w-4"/>
                      )}
                    </button>
                  </div>
                </div>
                {message.role === 'user' ? (
                  <p
                    className={`whitespace-pre-wrap break-words leading-relaxed text-pearl/90 ${fontFamilyClass}`}
                    style={{ fontSize: fontPx }}
                  >
                    {message.content}
                  </p>
                ) : (
                  <div className={`min-w-0 break-words ${fontFamilyClass}`} style={{ fontSize: fontPx }}>
                    {createElement(MarkdownChat, { content: message.content })}
                  </div>
                )}
              </div>
            ))}

            {chatSending && (
              <div className="rounded-2xl border border-abyss-600/30 bg-abyss-950/40 p-4 sm:p-5">
                <div className="flex items-center gap-2 text-sm text-muted">
                  <Loader2 className="h-4 w-4 animate-spin"/>
                  {activeRoleConfig.assistantName} is thinking...
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* PINNED BOTTOM COMPOSER */}
      <div className="shrink-0 border-t border-abyss-700/35 bg-abyss-950/90 px-3 py-2 backdrop-blur-xl sm:px-5 sm:py-3 lg:bg-abyss-950/40 lg:backdrop-blur-none">
        {chatError && (
          <div className="mb-2 flex items-start gap-2 rounded-xl border border-coral-500/30 bg-coral-900/20 px-3 py-2 text-xs text-coral-200 sm:text-sm">
            <X className="mt-0.5 h-4 w-4 shrink-0"/>
            <span>{chatError}</span>
          </div>
        )}

        <div className="mb-1.5 flex items-center gap-2 text-[11px] text-muted">
          <span className="shrink-0">
            <strong className="text-pearl">{attachedFiles.length}</strong> file
            {attachedFiles.length === 1 ? '' : 's'} · ~{attachedTokens.toLocaleString()} tok
          </span>
          <button
            type="button"
            onClick={onOpenFiles}
            className="shrink-0 rounded-full border border-abyss-500/40 px-2 py-0.5 font-medium text-abyss-200 transition-colors hover:text-pearl"
          >
            Files
          </button>
          {activeModelLabel && (
            <span className="ml-auto truncate text-muted/80">{activeModelLabel}</span>
          )}
        </div>

        <div className="relative min-w-0">
          <textarea
            ref={inputRef}
            value={chatInput}
            onChange={(e) => {
              setChatInput(e.target.value);
              autoGrowInput();
            }}
            onKeyDown={(e) => handleChatKeyDown(e, handleSend)}
            placeholder={activeRoleConfig.placeholder}
            rows={1}
            className="min-h-11 max-h-28 w-full resize-none overflow-y-auto rounded-xl border border-abyss-600/40 bg-abyss-900/70 py-2.5 pl-3.5 pr-12 text-sm leading-relaxed text-pearl outline-none placeholder:text-muted/50 focus:border-abyss-400/60"
          />
          <button
            type="button"
            onClick={chatSending ? () => abortControllerRef.current?.abort() : handleSend}
            disabled={!chatSending && !chatInput.trim()}
            className="absolute bottom-2 right-2 z-10 inline-flex h-8 w-8 items-center justify-center rounded-lg text-pearl/75 transition-colors hover:bg-abyss-700/50 hover:text-pearl disabled:cursor-not-allowed disabled:opacity-40"
            aria-label={chatSending ? 'Stop response' : 'Send message'}
            title={chatSending ? 'Stop generating' : 'Send (Enter)'}
          >
            {chatSending ? (
              <Square className="h-[18px] w-[18px] fill-current"/>
            ) : (
              <Send className="h-[18px] w-[18px]"/>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}