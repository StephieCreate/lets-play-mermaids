import { useMemo, useState, type Dispatch, type SetStateAction } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  Edit3,
  Eraser,
  Eye,
  Loader2,
  MessageSquare,
  Save,
  Search,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { estimateTokens, type DevFile } from '@/components/devMode/versionScanner';

interface MarkdownSection {
  index: number;
  heading: string;
  start: number;
  end: number;
  text: string;
}

interface SectionSearchHit {
  key: string;
  file: DevFile;
  section: MarkdownSection;
  matchCount: number;
  snippet: string;
}

interface SavedSectionBanner {
  fileId: string;
  title: string;
  heading: string;
  fullContent: string;
}

type NullableDevFile = DevFile | null;
type NullableSavedBanner = SavedSectionBanner | null;

const CORE_SLUGS = new Set([
  'universal-core-engine',
  'universal-game-templates',
  'medicinal-algae-quick-reference',
  'lets-play-mermaids-world-lore',
]);

function parseMarkdownSections(content: string): MarkdownSection[] {
  if (!content) return [];
  const sections: MarkdownSection[] = [];
  const lineRegex = /[^\n]*\n|[^\n]+$/g;
  let inCodeFence = false;
  let currentStart = 0;
  let currentHeading = 'Document Header / Intro';
  let hasStarted = false;
  let match: RegExpExecArray | null;

  while ((match = lineRegex.exec(content)) !== null) {
    const rawLine = match[0];
    const lineStart = match.index;
    const trimmed = rawLine.trim();

    if (trimmed.startsWith('```')) {
      inCodeFence = !inCodeFence;
    }

    const headingMatch = !inCodeFence ? rawLine.match(/^(#{1,6})\s+(.+?)\r?\n?$/) : null;

    if (headingMatch) {
      if (hasStarted && lineStart > currentStart) {
        sections.push({
          index: sections.length,
          heading: currentHeading,
          start: currentStart,
          end: lineStart,
          text: content.slice(currentStart, lineStart),
        });
      }
      currentStart = lineStart;
      currentHeading = headingMatch[2].trim();
      hasStarted = true;
    } else if (!hasStarted) {
      hasStarted = true;
    }
  }

  if (hasStarted && currentStart < content.length) {
    sections.push({
      index: sections.length,
      heading: currentHeading,
      start: currentStart,
      end: content.length,
      text: content.slice(currentStart),
    });
  }

  return sections;
}

function buildSnippet(text: string, queryLower: string): string {
  const lower = text.toLowerCase();
  const idx = lower.indexOf(queryLower);
  if (idx === -1) return text.slice(0, 140).replace(/\s+/g, ' ').trim();
  const start = Math.max(0, idx - 55);
  const end = Math.min(text.length, idx + queryLower.length + 105);
  const slice = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return `${start > 0 ? '…' : ''}${slice}${end < text.length ? '…' : ''}`;
}

interface DevRuleToolsTabProps {
  userId: string;
  files: DevFile[];
  attachedIds: Set<string>;
  setAttachedIds: Dispatch<SetStateAction<Set<string>>>;
  onOpenChat: () => void;
  onFilePatched: (
    fileId: string,
    slug: string,
    kind: DevFile['kind'],
    content: string,
    updatedAt: string,
  ) => void;
}

export default function DevRuleToolsTab({
  userId,
  files,
  attachedIds,
  setAttachedIds,
  onOpenChat,
  onFilePatched,
}: DevRuleToolsTabProps) {
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [peekFile, setPeekFile] = useState<NullableDevFile>(null);
  const [peekCopied, setPeekCopied] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [searchAttachedOnly, setSearchAttachedOnly] = useState(false);
  const [editingHitKey, setEditingHitKey] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [savingSection, setSavingSection] = useState(false);
  const [sectionError, setSectionError] = useState<string | null>(null);
  const [copiedHitKey, setCopiedHitKey] = useState<string | null>(null);
  const [savedBanner, setSavedBanner] = useState<NullableSavedBanner>(null);
  const [copiedBanner, setCopiedBanner] = useState(false);

  const attachedFiles = useMemo(() => files.filter((f) => attachedIds.has(f.id)), [files, attachedIds]);
  const attachedTokens = useMemo(
    () => estimateTokens(attachedFiles.map((f) => f.content).join('\n')),
    [attachedFiles],
  );
  const attachedChars = useMemo(
    () => attachedFiles.reduce((sum, f) => sum + f.content.length, 0),
    [attachedFiles],
  );

  const fileGroups = useMemo(() => {
    const core: DevFile[] = [];
    const apex: DevFile[] = [];
    const triad: DevFile[] = [];
    const npc: DevFile[] = [];
    const customApex: DevFile[] = [];
    const other: DevFile[] = [];

    for (const file of files) {
      if (file.kind === 'apex') {
        customApex.push(file);
      } else if (CORE_SLUGS.has(file.slug)) {
        core.push(file);
      } else if (file.slug.startsWith('apex-')) {
        apex.push(file);
      } else if (file.slug.startsWith('triad-')) {
        triad.push(file);
      } else if (file.slug.startsWith('npc-')) {
        npc.push(file);
      } else {
        other.push(file);
      }
    }

    return [
      { key: 'core', label: 'Core Rules', items: core },
      { key: 'apex', label: 'Apex Plugins', items: apex },
      { key: 'triad', label: 'Triad Rules', items: triad },
      { key: 'npc', label: 'NPCs', items: npc },
      { key: 'custom-apex', label: 'Custom Apexes', items: customApex },
      { key: 'other', label: 'Other Rules', items: other },
    ].filter((g) => g.items.length > 0);
  }, [files]);

  const coreFiles = useMemo(
    () => files.filter((f) => f.kind === 'rule' && CORE_SLUGS.has(f.slug)),
    [files],
  );

  const searchHits = useMemo<SectionSearchHit[]>(() => {
    const q = searchQuery.trim().toLowerCase();
    if (q.length < 2) return [];

    const pool = searchAttachedOnly ? attachedFiles : files;
    const hits: SectionSearchHit[] = [];

    for (const file of pool) {
      if (!file.content) continue;
      const sections = parseMarkdownSections(file.content);
      for (const section of sections) {
        const lower = section.text.toLowerCase();
        let count = 0;
        let pos = lower.indexOf(q);
        while (pos !== -1) {
          count += 1;
          pos = lower.indexOf(q, pos + q.length);
        }
        if (count > 0) {
          hits.push({
            key: `${file.id}::${section.index}`,
            file,
            section,
            matchCount: count,
            snippet: buildSnippet(section.text, q),
          });
        }
      }
    }

    return hits;
  }, [searchQuery, searchAttachedOnly, attachedFiles, files]);

  const toggleAttached = (id: string) => {
    setAttachedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleGroupSelection = (items: DevFile[]) => {
    setAttachedIds((prev) => {
      const next = new Set(prev);
      const allSelected = items.every((item) => next.has(item.id));
      for (const item of items) {
        if (allSelected) next.delete(item.id);
        else next.add(item.id);
      }
      return next;
    });
  };

  const selectCoreOnly = () => setAttachedIds(new Set(coreFiles.map((f) => f.id)));
  const selectAllRules = () => setAttachedIds(new Set(files.filter((f) => f.kind === 'rule').map((f) => f.id)));
  const clearAll = () => setAttachedIds(new Set());

  const startPatchSection = (hit: SectionSearchHit) => {
    setEditingHitKey(hit.key);
    setEditDraft(hit.section.text);
    setSectionError(null);
  };

  const cancelPatchSection = () => {
    setEditingHitKey(null);
    setEditDraft('');
    setSectionError(null);
  };

  const handleSaveSection = async (hit: SectionSearchHit) => {
    setSavingSection(true);
    setSectionError(null);

    const { file, section } = hit;
    let replacement = editDraft;
    if (section.end < file.content.length && replacement.length > 0 && !replacement.endsWith('\n')) {
      replacement += '\n';
    }

    const updatedFullContent =
      file.content.slice(0, section.start) + replacement + file.content.slice(section.end);
    const nowIso = new Date().toISOString();

    const { data: savedRows, error: updateError } =
      file.kind === 'rule'
        ? await supabase
            .from('rule_documents')
            .update({ content: updatedFullContent, updated_at: nowIso })
            .eq('id', file.dbId)
            .eq('user_id', userId)
            .select('id, content')
        : await supabase
            .from('user_custom_apexes')
            .update({ content: updatedFullContent })
            .eq('id', file.dbId)
            .select('id, content');

    if (updateError || !savedRows || savedRows.length === 0) {
      console.error('Could not save patched section', updateError);
      setSectionError(
        updateError?.message
          ? `Could not save that section: ${updateError.message}`
          : 'Supabase did not update any row (check rule_documents RLS update policy or row ownership).',
      );
      setSavingSection(false);
      return;
    }

    const persistedContent = (savedRows[0] as { content?: string }).content ?? updatedFullContent;
    onFilePatched(file.id, file.slug, file.kind, persistedContent, nowIso);
    setEditingHitKey(null);
    setEditDraft('');
    setSavedBanner({
      fileId: file.id,
      title: file.title,
      heading: section.heading,
      fullContent: persistedContent,
    });
    setCopiedBanner(false);
    setSavingSection(false);
  };

  const copySectionText = (hit: SectionSearchHit) => {
    void navigator.clipboard.writeText(hit.section.text);
    setCopiedHitKey(hit.key);
    window.setTimeout(() => setCopiedHitKey(null), 1800);
  };

  return (
    <>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-3 py-3 sm:px-5 sm:py-4 lg:px-0 lg:py-0">
        {/* 1. DEV CHAT CONTEXT PICKER */}
        <div className="glass-panel rounded-2xl p-3.5 sm:p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-abyss-300/75">
                Dev Chat Context Files
              </p>
              <p className="mt-0.5 text-xs text-muted">
                <strong className="text-pearl">{attachedFiles.length}</strong> attached ·{' '}
                {(attachedChars / 1000).toFixed(1)}k chars (full text) · ~
                {attachedTokens.toLocaleString()} tokens
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenChat}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25"
            >
              <MessageSquare className="h-3.5 w-3.5"/>
              Open Dev Chat
            </button>
          </div>

          <div className="mb-3 flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={selectCoreOnly}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-foam-400/40 bg-foam-900/20 px-3 py-1.5 text-xs font-medium text-foam-200 transition-colors hover:bg-foam-900/40"
            >
              <Check className="h-3.5 w-3.5"/>
              Select Core ({coreFiles.length})
            </button>
            <button
              type="button"
              onClick={selectAllRules}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-abyss-400/35 bg-abyss-800/45 px-3 py-1.5 text-xs font-medium text-pearl transition-colors hover:bg-abyss-700/50"
            >
              Select All Rules
            </button>
            <button
              type="button"
              onClick={clearAll}
              disabled={attachedIds.size === 0}
              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-abyss-500/35 bg-abyss-900/40 px-3 py-1.5 text-xs font-medium text-muted transition-colors hover:text-pearl disabled:opacity-40"
            >
              <Eraser className="h-3.5 w-3.5"/>
              Clear
            </button>
          </div>

          <div className="space-y-1.5">
            {fileGroups.map((group) => {
              const isOpen = Boolean(openGroups[group.key]);
              const selectedInGroup = group.items.filter((item) => attachedIds.has(item.id)).length;
              const allInGroupSelected = selectedInGroup === group.items.length && group.items.length > 0;

              return (
                <div
                  key={group.key}
                  className="overflow-hidden rounded-xl border border-abyss-700/35 bg-abyss-950/35"
                >
                  <div className="flex items-center justify-between gap-2 px-3 py-2">
                    <button
                      type="button"
                      onClick={() =>
                        setOpenGroups((prev) => ({ ...prev, [group.key]: !prev[group.key] }))
                      }
                      className="flex min-h-9 min-w-0 flex-1 items-center gap-2 text-left"
                      aria-expanded={isOpen}
                    >
                      <span
                        className={`inline-flex shrink-0 text-abyss-300/80 transition-transform duration-200 ${
                          isOpen ? '' : '-rotate-90'
                        }`}
                      >
                        <ChevronDown className="h-4 w-4"/>
                      </span>
                      <span className="truncate text-xs font-semibold uppercase tracking-[0.14em] text-pearl">
                        {group.label}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          selectedInGroup > 0
                            ? 'border border-amber-400/35 bg-amber-500/15 text-amber-200'
                            : 'border border-abyss-600/40 bg-abyss-900/60 text-muted'
                        }`}
                      >
                        {selectedInGroup}/{group.items.length}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleGroupSelection(group.items)}
                      className="shrink-0 rounded-lg border border-abyss-600/40 bg-abyss-900/50 px-2.5 py-1 text-[11px] font-medium text-muted transition-colors hover:text-pearl"
                    >
                      {allInGroupSelected ? 'Uncheck all' : 'Check all'}
                    </button>
                  </div>

                  {isOpen && (
                    <div className="divide-y divide-abyss-800/40 border-t border-abyss-700/30 px-2 py-1">
                      {group.items.map((file) => {
                        const checked = attachedIds.has(file.id);
                        return (
                          <div
                            key={file.id}
                            className="flex items-center justify-between gap-2 rounded-lg px-2 py-2 transition-colors hover:bg-abyss-800/30"
                          >
                            <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleAttached(file.id)}
                                className="h-4 w-4 shrink-0 rounded border-abyss-500/60 bg-abyss-950 text-amber-400 focus:ring-amber-400/40"
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-medium text-pearl">
                                  {file.title}
                                </span>
                                <span className="block text-[11px] text-muted">
                                  {(file.content.length / 1000).toFixed(1)}k chars
                                  {file.content.length === 0 ? ' · empty' : ''}
                                </span>
                              </span>
                            </label>
                            <button
                              type="button"
                              onClick={() => {
                                setPeekFile(file);
                                setPeekCopied(false);
                              }}
                              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-abyss-600/35 bg-abyss-900/50 text-muted transition-colors hover:border-abyss-400/50 hover:text-pearl"
                              title={`Peek ${file.title}`}
                              aria-label={`Peek ${file.title}`}
                            >
                              <Eye className="h-3.5 w-3.5"/>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* 2. SEARCH ACROSS ALL RULES + SECTION PATCHER */}
        <div className="glass-panel rounded-2xl p-3.5 sm:p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-abyss-300/75">
                Find &amp; Patch Sections Across Rules
              </p>
              <p className="mt-0.5 text-xs text-muted">
                Search a mechanic, term, or heading to inspect or patch just that Markdown section.
              </p>
            </div>
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted">
              <input
                type="checkbox"
                checked={searchAttachedOnly}
                onChange={(e) => setSearchAttachedOnly(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-abyss-500/60 bg-abyss-950 text-amber-400"
              />
              <span>Attached only</span>
            </label>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted/70"/>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSectionError(null);
              }}
              placeholder="Search e.g. Fortified Claim, Grotto Safety, Legacy Marks..."
              className="min-h-11 w-full rounded-xl border border-abyss-600/45 bg-abyss-950/70 py-2 pl-9 pr-9 text-sm text-pearl outline-none placeholder:text-muted/50 focus:border-amber-400/60"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  cancelPatchSection();
                }}
                className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:text-pearl"
                aria-label="Clear search"
              >
                <X className="h-4 w-4"/>
              </button>
            )}
          </div>

          {savedBanner && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-400/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
              <div className="min-w-0">
                <p className="font-semibold">Saved section in {savedBanner.title}</p>
                <p className="truncate text-emerald-200/80">{savedBanner.heading}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(savedBanner.fullContent);
                    setCopiedBanner(true);
                    window.setTimeout(() => setCopiedBanner(false), 2000);
                  }}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-1 text-xs font-semibold text-emerald-100 transition-colors hover:bg-emerald-500/30"
                >
                  {copiedBanner ? <Check className="h-3.5 w-3.5"/> : <Copy className="h-3.5 w-3.5"/>}
                  {copiedBanner ? 'Copied Full Rule!' : 'Copy Full Rule for Docs'}
                </button>
                <button
                  type="button"
                  onClick={() => setSavedBanner(null)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-emerald-200/70 hover:text-emerald-100"
                  aria-label="Dismiss saved notice"
                >
                  <X className="h-3.5 w-3.5"/>
                </button>
              </div>
            </div>
          )}

          {sectionError && (
            <div className="mt-3 flex items-start gap-2 rounded-xl border border-coral-500/30 bg-coral-900/20 px-3 py-2 text-xs text-coral-200">
              <X className="mt-0.5 h-4 w-4 shrink-0"/>
              <span>{sectionError}</span>
            </div>
          )}

          {searchQuery.trim().length >= 2 && (
            <div className="mt-3 space-y-2.5">
              <p className="text-xs text-muted">
                {searchHits.length === 0
                  ? `No matching sections found${searchAttachedOnly ? ' in attached files' : ''}.`
                  : `${searchHits.length} matching section${searchHits.length === 1 ? '' : 's'} across ${
                      new Set(searchHits.map((h) => h.file.id)).size
                    } file${new Set(searchHits.map((h) => h.file.id)).size === 1 ? '' : 's'}`}
              </p>

              {searchHits.map((hit) => {
                const isEditingThis = editingHitKey === hit.key;
                const isAttached = attachedIds.has(hit.file.id);
                const charDelta = isEditingThis ? editDraft.length - hit.section.text.length : 0;

                return (
                  <div
                    key={hit.key}
                    className="rounded-xl border border-abyss-700/40 bg-abyss-950/50 p-3 sm:p-3.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-xs font-semibold text-amber-200">{hit.file.title}</span>
                          <span className="rounded-full border border-abyss-600/40 bg-abyss-900/70 px-2 py-0.5 text-[10px] font-medium text-abyss-200">
                            {hit.matchCount} match{hit.matchCount === 1 ? '' : 'es'}
                          </span>
                        </div>
                        <p className="mt-0.5 break-words text-sm font-semibold text-pearl">
                          {hit.section.heading}
                        </p>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                        {!isAttached && (
                          <button
                            type="button"
                            onClick={() => toggleAttached(hit.file.id)}
                            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-abyss-500/40 bg-abyss-900/60 px-2.5 py-1 text-[11px] font-medium text-abyss-200 hover:text-pearl"
                            title="Attach this file to Dev Chat"
                          >
                            + Attach
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => copySectionText(hit)}
                          className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-abyss-500/40 bg-abyss-900/60 px-2.5 py-1 text-[11px] font-medium text-muted hover:text-pearl"
                          title="Copy just this Markdown section"
                        >
                          {copiedHitKey === hit.key ? (
                            <Check className="h-3.5 w-3.5 text-emerald-400"/>
                          ) : (
                            <Copy className="h-3.5 w-3.5"/>
                          )}
                          <span>{copiedHitKey === hit.key ? 'Copied' : 'Copy'}</span>
                        </button>
                        {!isEditingThis && (
                          <button
                            type="button"
                            onClick={() => startPatchSection(hit)}
                            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/25"
                          >
                            <Edit3 className="h-3.5 w-3.5"/>
                            <span>Patch Section</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {!isEditingThis ? (
                      <p className="mt-2 break-words rounded-lg bg-abyss-900/50 px-2.5 py-2 font-mono text-xs leading-relaxed text-muted">
                        {hit.snippet}
                      </p>
                    ) : (
                      <div className="mt-3 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
                          <span>
                            Editing only this section ({hit.section.text.length.toLocaleString()} chars original)
                          </span>
                          <span
                            className={`font-mono font-semibold ${
                              charDelta > 0
                                ? 'text-emerald-300'
                                : charDelta < 0
                                  ? 'text-amber-300'
                                  : 'text-muted'
                            }`}
                          >
                            {charDelta > 0 ? `+${charDelta}` : charDelta} chars
                          </span>
                        </div>

                        <textarea
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                          rows={10}
                          spellCheck={false}
                          className="min-h-[12rem] w-full resize-y rounded-xl border border-amber-400/40 bg-abyss-950/85 p-3 font-mono text-xs leading-6 text-pearl outline-none focus:border-amber-300/70 sm:text-sm"
                        />

                        <div className="flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={cancelPatchSection}
                            disabled={savingSection}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-abyss-500/40 px-3 py-1.5 text-xs font-medium text-muted hover:text-pearl disabled:opacity-40"
                          >
                            <X className="h-3.5 w-3.5"/>
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSaveSection(hit)}
                            disabled={savingSection}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-500/90 to-amber-400/90 px-3.5 py-1.5 text-xs font-semibold text-abyss-950 transition-opacity hover:opacity-95 disabled:opacity-50"
                          >
                            {savingSection ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin"/>
                            ) : (
                              <Save className="h-3.5 w-3.5"/>
                            )}
                            <span>{savingSection ? 'Saving...' : 'Save Section'}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* READ-ONLY QUICK PEEK MODAL */}
      {peekFile && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-abyss-950/80 p-3 backdrop-blur-sm sm:p-6"
          onClick={() => setPeekFile(null)}
        >
          <div
            className="glass-panel flex max-h-[85dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-abyss-600/50"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-abyss-700/40 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate font-display text-lg font-semibold text-pearl">{peekFile.title}</p>
                <p className="text-xs text-muted">
                  {peekFile.category} · {(peekFile.content.length / 1000).toFixed(1)}k chars
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard.writeText(peekFile.content);
                    setPeekCopied(true);
                    window.setTimeout(() => setPeekCopied(false), 1800);
                  }}
                  className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-abyss-500/40 px-2.5 py-1 text-xs font-medium text-muted hover:text-pearl"
                >
                  {peekCopied ? <Check className="h-3.5 w-3.5 text-emerald-400"/> : <Copy className="h-3.5 w-3.5"/>}
                  {peekCopied ? 'Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={() => setPeekFile(null)}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-abyss-500/40 text-muted hover:text-pearl"
                  aria-label="Close preview"
                >
                  <X className="h-4 w-4"/>
                </button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
              <pre className="whitespace-pre-wrap break-words font-mono text-xs leading-6 text-muted sm:text-sm">
                {peekFile.content || 'This file is currently empty.'}
              </pre>
            </div>
          </div>
        </div>
      )}
    </>
  );
}