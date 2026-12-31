import { useState } from 'react';
import { Download, Gauge, Lock, Play, Save } from 'lucide-react';
import {
  runBenchmarkSuite,
  type BenchmarkReportV7,
} from '../lib/benchmarkEngine';
import type { LedgerEntry } from '../lib/ledgerChain';
import { triggerJsonDownload } from '../lib/snapshot';
import { t } from '../lib/i18n';
import type { BenchmarkHistoryEntry, ProtocolState } from '../types/protocol';

interface BenchmarkSuiteProps {
  state: ProtocolState;
  ledgerEntries: LedgerEntry[];
  auditorReadOnly: boolean;
  onSaveBenchmark: (entry: BenchmarkHistoryEntry) => boolean;
}

export function BenchmarkSuite({
  state,
  ledgerEntries,
  auditorReadOnly,
  onSaveBenchmark,
}: BenchmarkSuiteProps) {
  const { locale } = state.settings;
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<BenchmarkReportV7 | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(
    null,
  );

  const handleRunSuite = async () => {
    setRunning(true);
    setNotice(null);
    try {
      const next = await runBenchmarkSuite({ state, ledgerEntries });
      setReport(next);
    } finally {
      setRunning(false);
    }
  };

  const handleSaveToHistory = () => {
    if (!report) return;
    const entry: BenchmarkHistoryEntry = {
      id: `bench-${Date.now()}`,
      runAt: report.runAt,
      totalDurationMs: report.totalDurationMs,
      suiteCount: report.benchmarks.length,
    };
    const allowed = onSaveBenchmark(entry);
    if (allowed) {
      setNotice({
        ok: true,
        message: 'Benchmark summary recorded in local history (pistable_web_v12).',
      });
    } else {
      setNotice({
        ok: false,
        message:
          'Saving benchmark history is blocked in Auditor Read-Only mode. Exports remain usable.',
      });
    }
  };

  const handleExportReport = () => {
    if (!report) return;
    const stamp = report.runAt.slice(0, 10);
    triggerJsonDownload(
      `pistable-benchmark-report-v7-${stamp}.json`,
      JSON.stringify(report, null, 2),
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">
            {t(locale, 'benchmarksTitle')}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {t(locale, 'benchmarksSubtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={running}
            onClick={() => void handleRunSuite()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-60 whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5" aria-hidden="true" />
            {running ? 'Running...' : t(locale, 'runBenchmarksBtn')}
          </button>
          <button
            type="button"
            disabled={!report}
            onClick={handleSaveToHistory}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle disabled:opacity-50 whitespace-nowrap"
          >
            {auditorReadOnly ? (
              <Lock className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
            ) : (
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Save to History
          </button>
          <button
            type="button"
            disabled={!report}
            onClick={handleExportReport}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {t(locale, 'exportBenchmarkReport')}
          </button>
        </div>
      </div>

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

      {/* Results Table */}
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div className="flex items-center gap-2">
            <Gauge className="h-4 w-4 text-accent" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">
              In-Browser Benchmark Results
            </h2>
          </div>
          {report && (
            <span className="font-mono text-xs text-ink-muted tabular-nums">
              Total: {report.totalDurationMs.toFixed(2)} ms
            </span>
          )}
        </div>

        {!report ? (
          <div className="px-6 py-10 text-center text-xs text-ink-muted">
            Click &ldquo;{t(locale, 'runBenchmarksBtn')}&rdquo; to measure BigInt peg math, dual-value liquidity-gap math, schema validation (8.0–12.0), SHA-256 ledger verification, V9.0 Chaos Fault Lab drills, V10.0 multilateral netting, V11.0 ZK commitment batch verification, V12.0 property-based invariant trials, and air-gapped snapshot diffing.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-surface-subtle text-ink-subtle">
                <tr>
                  <th className="px-6 py-3 font-medium">Suite</th>
                  <th className="px-6 py-3 text-right font-medium">
                    Iterations
                  </th>
                  <th className="px-6 py-3 text-right font-medium">
                    Duration (ms)
                  </th>
                  <th className="px-6 py-3 text-right font-medium">Ops / Sec</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line font-mono tabular-nums">
                {report.benchmarks.map((b) => (
                  <tr key={b.id}>
                    <td className="px-6 py-3 font-sans font-medium text-ink">
                      {b.label}
                    </td>
                    <td className="px-6 py-3 text-right text-ink-muted">
                      {b.iterations.toLocaleString()}
                    </td>
                    <td className="px-6 py-3 text-right text-ink">
                      {b.durationMs.toFixed(2)}
                    </td>
                    <td className="px-6 py-3 text-right font-semibold text-accent">
                      {b.opsPerSec.toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Saved History */}
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        <div className="border-b border-line px-6 py-4">
          <h2 className="text-sm font-semibold text-ink">
            Saved Benchmark History ({state.benchmarkHistory.length})
          </h2>
        </div>
        {state.benchmarkHistory.length === 0 ? (
          <p className="px-6 py-6 text-xs text-ink-muted">
            No saved benchmark runs yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-surface-subtle text-ink-subtle">
                <tr>
                  <th className="px-6 py-3 font-medium">Run Timestamp</th>
                  <th className="px-6 py-3 text-right font-medium">Suites</th>
                  <th className="px-6 py-3 text-right font-medium">
                    Total Duration (ms)
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line font-mono tabular-nums">
                {state.benchmarkHistory.map((item) => (
                  <tr key={item.id}>
                    <td className="px-6 py-3 text-ink">{item.runAt}</td>
                    <td className="px-6 py-3 text-right text-ink-muted">
                      {item.suiteCount}
                    </td>
                    <td className="px-6 py-3 text-right text-ink">
                      {item.totalDurationMs.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
