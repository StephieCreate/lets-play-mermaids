import { useMemo } from 'react';
import { ClipboardList } from 'lucide-react';
import {
  nextCartridgeVersion,
  scanFiles,
  type CartridgeSnapshot,
  type DevFile,
} from '@/components/devMode/versionScanner';

interface DevScannerTabProps {
  files: DevFile[];
  cartridge: CartridgeSnapshot | null;
  baseline: Record<string, string>;
  onSendAudit: (auditPrompt: string) => void;
}

export default function DevScannerTab({
  files,
  cartridge,
  baseline,
  onSendAudit,
}: DevScannerTabProps) {
  const scanRows = useMemo(() => scanFiles(files, cartridge, baseline), [files, cartridge, baseline]);
  const recommendedCartridgeVersion = useMemo(
    () => nextCartridgeVersion(cartridge, files),
    [cartridge, files],
  );

  const handleSendVersionAudit = () => {
    const modified = scanRows.filter((r) => r.status !== 'unchanged');
    const auditPrompt = [
      'Please audit my rule files for the next cartridge export. Modified or new files:',
      ...modified.map(
        (r) =>
          `- ${r.file.title} (${r.file.slug}): detected v${r.versionTag || 'Untagged'}, status ${
            r.status === 'modified' ? 'Modified since last cartridge' : 'New / Not in cartridge'
          }`,
      ),
      modified.length === 0
        ? 'No files have changed since the last cartridge — please review the attached rules anyway for conflicts.'
        : 'Review each modified file, flag conflicts or redundancies, and confirm the recommended version bumps.',
    ].join('\n');
    onSendAudit(auditPrompt);
  };

  return (
    <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-3 py-3 sm:px-5 sm:py-4 lg:px-0 lg:py-0">
      <div className="glass-panel flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-abyss-300/70">
            File Version Scanner
          </p>
          <p className="mt-1 text-sm text-muted">
            Latest active cartridge:{' '}
            {cartridge ? (
              <strong className="text-pearl">{cartridge.version}</strong>
            ) : (
              'none exported yet'
            )}{' '}
            · Recommended next export:{' '}
            <strong className="text-foam-300">{recommendedCartridgeVersion}</strong>
          </p>
        </div>
        <button
          type="button"
          onClick={handleSendVersionAudit}
          disabled={files.length === 0}
          className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-abyss-500/80 px-4 py-2 text-sm font-semibold text-pearl transition-colors hover:bg-abyss-400 disabled:opacity-50"
        >
          <ClipboardList className="h-4 w-4"/>
          Send Version Audit to Dev Chat
        </button>
      </div>

      <div className="glass-panel overflow-hidden rounded-2xl">
        {scanRows.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted">No rule files to scan yet.</p>
        ) : (
          <>
            {/* MOBILE STACKED CARDS */}
            <div className="divide-y divide-abyss-800/40 md:hidden">
              {scanRows.map((row) => (
                <div key={row.file.id} className="space-y-1.5 px-3.5 py-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-pearl">{row.file.title}</p>
                      <p className="text-[11px] text-muted">{row.file.category}</p>
                    </div>
                    {row.status === 'unchanged' ? (
                      <span className="shrink-0 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                        Unchanged
                      </span>
                    ) : row.status === 'modified' ? (
                      <span className="shrink-0 rounded-full border border-amber-400/30 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                        Modified
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-full border border-coral-400/30 bg-coral-500/15 px-2 py-0.5 text-[10px] font-semibold text-coral-300">
                        New
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono text-pearl">
                      {row.versionTag ? `v${row.versionTag}` : 'Untagged'}
                    </span>
                    <span className="truncate font-mono text-foam-300">{row.recommendation}</span>
                  </div>
                </div>
              ))}
            </div>

            {/* TABLET & DESKTOP FULL TABLE */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-abyss-700/30 text-[11px] uppercase tracking-[0.14em] text-abyss-300/70">
                    <th className="px-4 py-3 font-semibold">Document</th>
                    <th className="px-4 py-3 font-semibold">Version</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold">Recommended bump</th>
                  </tr>
                </thead>
                <tbody>
                  {scanRows.map((row) => (
                    <tr key={row.file.id} className="border-b border-abyss-800/30 last:border-0">
                      <td className="px-4 py-3">
                        <p className="font-medium text-pearl">{row.file.title}</p>
                        <p className="text-xs text-muted">{row.file.category}</p>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-pearl">
                        {row.versionTag ? `v${row.versionTag}` : 'Untagged'}
                      </td>
                      <td className="px-4 py-3">
                        {row.status === 'unchanged' ? (
                          <span className="rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                            Unchanged
                          </span>
                        ) : row.status === 'modified' ? (
                          <span className="rounded-full border border-amber-400/30 bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-300">
                            Modified since last cartridge
                          </span>
                        ) : (
                          <span className="rounded-full border border-coral-400/30 bg-coral-500/15 px-2 py-0.5 text-[11px] font-semibold text-coral-300">
                            New / Not in cartridge
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-foam-300">{row.recommendation}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}