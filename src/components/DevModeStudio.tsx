import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Files, Loader2, MessageSquare, ScanLine, Terminal } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import type { CartridgeSnapshot, DevFile } from '@/components/devMode/versionScanner';
import DevRuleToolsTab from '@/components/devMode/DevRuleToolsTab';
import DevScannerTab from '@/components/devMode/DevScannerTab';
import DevChatTab from '@/components/devMode/DevChatTab';

type StudioTab = 'tools' | 'scanner' | 'chat';

const BASELINE_KEY = 'dev_mode_rule_baseline_v1';

function loadBaseline(): Record<string, string> {
  try {
    const raw = localStorage.getItem(BASELINE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export default function DevModeStudio({
  onRuleSaved,
}: {
  onRuleSaved?: (slug: string, content: string) => void;
} = {}) {
  const { user, isAdmin } = useAuth();

  const [studioTab, setStudioTab] = useState<StudioTab>('tools');
  const [files, setFiles] = useState<DevFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [attachedIds, setAttachedIds] = useState<Set<string>>(new Set());
  const [cartridge, setCartridge] = useState<CartridgeSnapshot | null>(null);
  const [baseline] = useState<Record<string, string>>(() => loadBaseline());
  const [pendingAuditPrompt, setPendingAuditPrompt] = useState<string | null>(null);

  const userId = user?.id ?? null;

  useEffect(() => {
    if (!userId) {
      setFiles([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    Promise.all([
      supabase
        .from('rule_documents')
        .select('id, slug, title, content, updated_at')
        .eq('user_id', userId)
        .order('title', { ascending: true }),
      supabase
        .from('user_custom_apexes')
        .select('id, title, content, created_at')
        .order('created_at', { ascending: true }),
      supabase
        .from('store_cartridges')
        .select('version, payload, uploaded_at')
        .eq('is_active', true)
        .order('uploaded_at', { ascending: false })
        .limit(1),
    ]).then(([rulesRes, apexesRes, cartridgeRes]) => {
      if (cancelled) return;
      if (rulesRes.error || apexesRes.error) {
        console.error('Dev Mode load error', rulesRes.error ?? apexesRes.error);
        setLoadError('Dev Mode could not load your rule files. Please refresh to try again.');
      } else {
        const loaded: DevFile[] = [];
        for (const row of rulesRes.data ?? []) {
          loaded.push({
            id: `rule-${row.slug}`,
            kind: 'rule',
            dbId: row.id,
            slug: row.slug,
            title: row.title,
            category: 'Rule document',
            content: row.content ?? '',
            updatedAt: row.updated_at,
          });
        }
        for (const row of apexesRes.data ?? []) {
          loaded.push({
            id: `apex-${row.id}`,
            kind: 'apex',
            dbId: row.id,
            slug: row.title.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
            title: row.title,
            category: 'Custom apex',
            content: row.content ?? '',
            updatedAt: row.created_at,
          });
        }
        setFiles(loaded);
      }

      if (!cartridgeRes.error) {
        const row = (cartridgeRes.data ?? [])[0];
        if (row) {
          const contents: Record<string, string> = {};
          const rules = (row.payload as { rules?: Array<{ slug: string; content: string }> })?.rules ?? [];
          for (const rule of rules) {
            contents[rule.slug] = rule.content ?? '';
          }
          setCartridge({
            version: row.version,
            uploadedAt: row.uploaded_at,
            contents,
          });
        }
      }
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [userId]);

  const attachedFiles = useMemo(() => files.filter((f) => attachedIds.has(f.id)), [files, attachedIds]);

  const handleFilePatched = useCallback(
    (fileId: string, slug: string, kind: DevFile['kind'], content: string, updatedAt: string) => {
      setFiles((prev) => prev.map((f) => (f.id === fileId ? { ...f, content, updatedAt } : f)));
      if (kind === 'rule') {
        onRuleSaved?.(slug, content);
      }
    },
    [onRuleSaved],
  );

  const handleSendAudit = useCallback((auditPrompt: string) => {
    setPendingAuditPrompt(auditPrompt);
    setStudioTab('chat');
  }, []);

  const clearPendingAuditPrompt = useCallback(() => {
    setPendingAuditPrompt(null);
  }, []);

  if (!isAdmin || !user || !userId) return null;

  const studioTabBtn = (tab: StudioTab, icon: ReactNode, label: string) => (
    <button
      type="button"
      onClick={() => setStudioTab(tab)}
      className={`inline-flex min-h-9 flex-1 items-center justify-center gap-1.5 rounded-xl px-2 py-1.5 text-xs font-semibold leading-tight transition-all sm:min-h-10 sm:gap-2 sm:px-3 sm:text-sm ${
        studioTab === tab
          ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/40'
          : 'text-muted hover:bg-abyss-800/40 hover:text-pearl'
      }`}
    >
      {icon}
      <span className="truncate">{label}</span>
    </button>
  );

  return (
    <section className="flex h-full min-h-0 w-full flex-1 flex-col overflow-hidden">
      {/* PINNED COMPACT DEV MODE HEADER & SUB-TABS */}
      <div className="shrink-0 border-b border-amber-400/20 bg-abyss-950/85 px-3 py-2 backdrop-blur-xl sm:px-5 sm:py-3 lg:mb-3 lg:rounded-2xl lg:border lg:glass-panel">
        <div className="mb-2 flex items-center gap-2 sm:mb-3 sm:gap-3">
          <div className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-300 sm:flex">
            <Terminal className="h-5 w-5"/>
          </div>
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 sm:block">
            <h2 className="shrink-0 font-display text-base font-semibold leading-tight text-pearl sm:text-xl">
              Dev Mode Studio
            </h2>
            <p className="truncate text-[11px] leading-snug text-amber-200/75 sm:text-xs">
              Admin-only workspace — hidden from regular players.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 rounded-xl bg-abyss-950/50 p-1">
          {studioTabBtn('tools', <Files className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4"/>, 'Rule Tools')}
          {studioTabBtn('scanner', <ScanLine className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4"/>, 'Version Scanner')}
          {studioTabBtn('chat', <MessageSquare className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4"/>, 'Dev Chat')}
        </div>
      </div>

      {loading && (
        <div className="flex min-h-0 flex-1 items-center justify-center p-4">
          <div className="glass-panel flex items-center justify-center gap-2 rounded-2xl px-8 py-6 text-sm text-muted">
            <Loader2 className="h-5 w-5 animate-spin"/>
            Loading your rule files...
          </div>
        </div>
      )}

      {!loading && loadError && (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-5 lg:p-0">
          <div className="glass-panel rounded-2xl border-coral-500/30 p-5 text-sm text-coral-300">
            {loadError}
          </div>
        </div>
      )}

      {!loading && !loadError && studioTab === 'tools' && (
        <DevRuleToolsTab
          attachedIds={attachedIds}
          files={files}
          onOpenChat={() => setStudioTab('chat')}
          setAttachedIds={setAttachedIds}
          userId={userId}
          onFilePatched={handleFilePatched}
        />
      )}

      {!loading && !loadError && studioTab === 'scanner' && (
        <DevScannerTab
          baseline={baseline}
          cartridge={cartridge}
          files={files}
          onSendAudit={handleSendAudit}
        />
      )}

      {!loading && !loadError && studioTab === 'chat' && (
        <DevChatTab
          attachedFiles={attachedFiles}
          onOpenFiles={() => setStudioTab('tools')}
          userId={userId}
          pendingPrompt={pendingAuditPrompt}
          onConsumePendingPrompt={clearPendingAuditPrompt}
        />
      )}
    </section>
  );
}