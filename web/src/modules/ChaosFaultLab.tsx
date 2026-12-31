import { useState } from 'react';
import {
  CheckCircle2,
  Download,
  Lock,
  Play,
  Save,
  ShieldAlert,
  Zap,
} from 'lucide-react';
import {
  ALL_CHAOS_SCENARIOS,
  CHAOS_SCENARIO_META,
  runChaosFaultLab,
  type ChaosDrillReportV9,
  type ChaosScenarioId,
} from '../lib/chaosEngine';
import type { LedgerEntry } from '../lib/ledgerChain';
import { triggerJsonDownload } from '../lib/snapshot';
import { t } from '../lib/i18n';
import type { ChaosHistoryEntry, ProtocolState } from '../types/protocol';

interface ChaosFaultLabProps {
  state: ProtocolState;
  ledgerEntries: LedgerEntry[];
  auditorReadOnly: boolean;
  onSaveChaosRun: (entry: ChaosHistoryEntry) => boolean;
}

export function ChaosFaultLab({
  state,
  ledgerEntries,
  auditorReadOnly,
  onSaveChaosRun,
}: ChaosFaultLabProps) {
  const { locale } = state.settings;
  const [seedInput, setSeedInput] = useState('314159');
  const [selected, setSelected] = useState<ChaosScenarioId[]>([
    ...ALL_CHAOS_SCENARIOS,
  ]);
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<ChaosDrillReportV9 | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(
    null,
  );

  const toggleScenario = (id: ChaosScenarioId) => {
    setSelected((prev) =>
      prev.includes(id)
        ? prev.length > 1
          ? prev.filter((item) => item !== id)
          : prev
        : [...prev, id],
    );
  };

  const handleRunDrill = async () => {
    setNotice(null);
    const parsedSeed = Number.parseInt(seedInput.trim(), 10);
    if (!Number.isInteger(parsedSeed) || parsedSeed < 0) {
      setNotice({
        ok: false,
        message: 'Enter a valid non-negative integer seed for Mulberry32.',
      });
      return;
    }
    setRunning(true);
    try {
      const next = await runChaosFaultLab({
        state,
        ledgerEntries,
        seed: parsedSeed,
        enabledScenarios: selected,
      });
      setReport(next);
    } finally {
      setRunning(false);
    }
  };

  const handleSaveRun = () => {
    if (!report) return;
    const entry: ChaosHistoryEntry = {
      id: `chaos-${Date.now()}`,
      runAt: new Date().toISOString(),
      seed: report.seed,
      scenarioCount: report.scenarioCount,
      containedCount: report.containedCount,
      breachedCount: report.breachedCount,
      reportDigest: report.reportDigest,
    };
    const allowed = onSaveChaosRun(entry);
    if (allowed) {
      setNotice({
        ok: true,
        message: `Chaos drill (seed ${report.seed}) saved to local history (pistable_web_v9).`,
      });
    } else {
      setNotice({
        ok: false,
        message:
          'Saving chaos drill history is blocked in Auditor Read-Only mode. Dry-runs and exports remain available.',
      });
    }
  };

  const handleExport = () => {
    if (!report) return;
    triggerJsonDownload(
      `pistable-chaos-report-v9-seed-${report.seed}.json`,
      JSON.stringify(report, null, 2),
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">
            {t(locale, 'chaosTitle')}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {t(locale, 'chaosSubtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={running}
            onClick={() => void handleRunDrill()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-60 whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            {running ? 'Running...' : t(locale, 'runChaosBtn')}
          </button>
          <button
            type="button"
            disabled={!report}
            onClick={handleSaveRun}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle disabled:opacity-50 whitespace-nowrap"
          >
            {auditorReadOnly ? (
              <Lock className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
            ) : (
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Save Run
          </button>
          <button
            type="button"
            disabled={!report}
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {t(locale, 'exportChaosReport')}
          </button>
        </div>
      </div>

      {/* Controls */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 rounded-lg border border-line bg-surface p-6 lg:col-span-4">
          <div className="space-y-1.5">
            <label
              htmlFor="chaos-seed-input"
              className="text-xs font-medium text-ink-muted"
            >
              Deterministic PRNG Seed (Mulberry32)
            </label>
            <input
              id="chaos-seed-input"
              type="text"
              inputMode="numeric"
              value={seedInput}
              onChange={(e) => setSeedInput(e.target.value)}
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-sm text-ink focus:border-accent focus:outline-none"
            />
            <p className="text-xs text-ink-subtle">
              Identical integer seeds produce bit-for-bit identical fault traces and SHA-256 digests. Isolated deep clones protect live state.
            </p>
          </div>

          <div className="space-y-2 pt-2">
            <p className="text-xs font-medium text-ink-muted">
              Active Fault Scenarios ({selected.length}/5)
            </p>
            <div className="space-y-2">
              {ALL_CHAOS_SCENARIOS.map((id) => {
                const checked = selected.includes(id);
                return (
                  <label
                    key={id}
                    className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-line bg-canvas p-3 text-xs hover:bg-surface-subtle"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleScenario(id)}
                      className="mt-0.5 accent-accent"
                    />
                    <span className="space-y-0.5">
                      <span className="block font-mono text-[11px] font-semibold text-ink">
                        {id}
                      </span>
                      <span className="block text-ink-muted">
                        {CHAOS_SCENARIO_META[id].title}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>

        {/* Drill Results */}
        <div className="space-y-4 lg:col-span-8">
          {notice && (
            <p
              className={`rounded-lg border px-4 py-2.5 text-xs ${
                notice.ok
                  ? 'border-nominal/30 bg-nominal-soft text-nominal'
                  : 'border-warning/40 bg-warning-soft text-warning'
              }`}
            >
              {notice.message}
            </p>
          )}

          {!report ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-line bg-surface px-6 py-16 text-center">
              <Zap className="h-6 w-6 text-accent" aria-hidden="true" />
              <p className="mt-3 text-sm font-semibold text-ink">
                Isolated Adversarial Sandbox Ready
              </p>
              <p className="mt-1 max-w-md text-xs text-ink-muted">
                All five drills execute strictly on deep-cloned snapshots in browser memory using pure BigInt math (PEG_USD_MICRO = 314,159,000,000n).
              </p>
            </div>
          ) : (
            <div className="overflow-hidden rounded-lg border border-line bg-surface">
              <div
                className={`flex flex-col gap-2 border-b border-line px-6 py-4 sm:flex-row sm:items-center sm:justify-between ${
                  report.breachedCount === 0
                    ? 'bg-nominal-soft'
                    : 'bg-critical-soft'
                }`}
              >
                <div className="flex items-center gap-2">
                  {report.breachedCount === 0 ? (
                    <CheckCircle2
                      className="h-4 w-4 text-nominal"
                      aria-hidden="true"
                    />
                  ) : (
                    <ShieldAlert
                      className="h-4 w-4 text-critical"
                      aria-hidden="true"
                    />
                  )}
                  <span className="text-sm font-semibold text-ink">
                    {report.containedCount}/{report.scenarioCount} Contained ·{' '}
                    {report.breachedCount} Breached
                  </span>
                </div>
                <span className="font-mono text-xs text-ink-muted">
                  Seed #{report.seed} · Digest {report.reportDigest.slice(0, 12)}…
                </span>
              </div>

              <div className="divide-y divide-line">
                {report.results.map((res) => (
                  <div key={res.id} className="space-y-2 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-ink">
                        {res.id}
                      </span>
                      <span
                        className={`font-mono text-xs font-semibold ${
                          res.verdict === 'CONTAINED'
                            ? 'text-nominal'
                            : 'text-critical'
                        }`}
                      >
                        {res.verdict}
                      </span>
                    </div>
                    <p className="text-xs text-ink-muted">{res.detail}</p>
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 font-mono text-[11px] text-ink-subtle">
                      <span>Invariant: {res.invariantTriggered}</span>
                      <span>Trace: {res.traceHash.slice(0, 16)}…</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Saved History */}
          <div className="overflow-hidden rounded-lg border border-line bg-surface">
            <div className="border-b border-line px-6 py-3.5">
              <h2 className="text-sm font-semibold text-ink">
                Saved Fault Drill History ({state.chaosHistory.length})
              </h2>
            </div>
            {state.chaosHistory.length === 0 ? (
              <p className="px-6 py-5 text-xs text-ink-muted">
                No saved chaos drill runs yet.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-line bg-surface-subtle text-ink-subtle">
                    <tr>
                      <th className="px-6 py-2.5 font-medium">Run Time</th>
                      <th className="px-6 py-2.5 text-right font-medium">
                        Seed
                      </th>
                      <th className="px-6 py-2.5 text-right font-medium">
                        Verdict
                      </th>
                      <th className="px-6 py-2.5 font-medium">Digest</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line font-mono tabular-nums">
                    {state.chaosHistory.map((item) => (
                      <tr key={item.id}>
                        <td className="px-6 py-2.5 text-ink">{item.runAt}</td>
                        <td className="px-6 py-2.5 text-right text-ink-muted">
                          {item.seed}
                        </td>
                        <td className="px-6 py-2.5 text-right text-ink">
                          {item.containedCount}/{item.scenarioCount}
                        </td>
                        <td className="px-6 py-2.5 text-ink-muted">
                          {item.reportDigest.slice(0, 16)}…
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
