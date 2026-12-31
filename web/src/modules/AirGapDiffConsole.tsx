import { useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  GitCompare,
  ShieldAlert,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  diffAuditSnapshots,
  type AirGapDiffResult,
  type SnapshotDiffClassification,
} from '../lib/invariantProver';
import { canonicalizeForJson, computeSha256Hex } from '../lib/snapshot';
import { t } from '../lib/i18n';
import type { ProtocolState } from '../types/protocol';

interface AirGapDiffConsoleProps {
  state: ProtocolState;
  auditorReadOnly: boolean;
}

const CLASSIFICATION_STYLES: Record<
  SnapshotDiffClassification,
  { container: string; text: string }
> = {
  IDENTICAL: {
    container: 'border-nominal/30 bg-nominal-soft',
    text: 'text-nominal',
  },
  APPEND_ONLY_EPOCH: {
    container: 'border-accent/30 bg-accent-soft',
    text: 'text-accent',
  },
  PARAMETER_DRIFT: {
    container: 'border-warning/40 bg-warning-soft',
    text: 'text-warning',
  },
  HASH_MISMATCH: {
    container: 'border-critical/40 bg-critical-soft',
    text: 'text-critical',
  },
};

async function sealDemoObject(
  payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const bundleDigest = await computeSha256Hex(
    JSON.stringify(canonicalizeForJson(payload)),
  );
  return { ...payload, bundleDigest };
}

export function AirGapDiffConsole({
  state,
  auditorReadOnly,
}: AirGapDiffConsoleProps) {
  const { locale } = state.settings;
  const [bundleAText, setBundleAText] = useState('');
  const [bundleBText, setBundleBText] = useState('');
  const [diffResult, setDiffResult] = useState<AirGapDiffResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  const handleLoadAppendOnlyDemo = async () => {
    setParseError(null);
    const baseA = {
      format: 'pistable-invariant-bundle/12.0',
      schemaVersion: '12.0',
      verificationMode: 'SIM-NON-LIVE',
      pegUsdMicro: '314159000000',
      deadbandBps: state.settings.deadbandBps,
      epochSeals: [{ epochIndex: 0, sealHash: 'a'.repeat(64) }],
    };
    const baseB = {
      ...baseA,
      epochSeals: [
        ...baseA.epochSeals,
        { epochIndex: 1, sealHash: 'b'.repeat(64) },
      ],
    };
    const a = await sealDemoObject(baseA);
    const b = await sealDemoObject(baseB);
    setBundleAText(JSON.stringify(a, null, 2));
    setBundleBText(JSON.stringify(b, null, 2));
    setDiffResult(await diffAuditSnapshots(a, b));
  };

  const handleLoadHistoryRewriteDemo = async () => {
    setParseError(null);
    const baseA = {
      format: 'pistable-invariant-bundle/12.0',
      schemaVersion: '12.0',
      verificationMode: 'SIM-NON-LIVE',
      pegUsdMicro: '314159000000',
      epochSeals: [
        { epochIndex: 0, sealHash: 'a'.repeat(64) },
        { epochIndex: 1, sealHash: 'b'.repeat(64) },
      ],
    };
    const tamperedB = {
      ...baseA,
      epochSeals: [
        { epochIndex: 0, sealHash: 'f'.repeat(64) },
        { epochIndex: 1, sealHash: 'b'.repeat(64) },
      ],
    };
    const a = await sealDemoObject(baseA);
    const b = await sealDemoObject(tamperedB);
    setBundleAText(JSON.stringify(a, null, 2));
    setBundleBText(JSON.stringify(b, null, 2));
    setDiffResult(await diffAuditSnapshots(a, b));
  };

  const handleRunDiff = async () => {
    setParseError(null);
    if (!bundleAText.trim() || !bundleBText.trim()) {
      setDiffResult(null);
      setParseError('Provide both Bundle A and Bundle B JSON payloads before running the diff.');
      return;
    }
    let parsedA: unknown;
    let parsedB: unknown;
    try {
      parsedA = JSON.parse(bundleAText);
    } catch {
      setDiffResult(null);
      setParseError('Bundle A contains malformed JSON syntax.');
      return;
    }
    try {
      parsedB = JSON.parse(bundleBText);
    } catch {
      setDiffResult(null);
      setParseError('Bundle B contains malformed JSON syntax.');
      return;
    }
    const result = await diffAuditSnapshots(parsedA, parsedB);
    setDiffResult(result);
  };

  const handleFileUpload =
    (target: 'A' | 'B') => async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      setParseError(null);
      const text = await file.text();
      if (target === 'A') {
        setBundleAText(text);
      } else {
        setBundleBText(text);
      }
      e.target.value = '';
    };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">
            {t(locale, 'airGapTitle')}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {t(locale, 'airGapSubtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleLoadAppendOnlyDemo()}
            className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap"
          >
            Load Append-Only Demo
          </button>
          <button
            type="button"
            onClick={() => void handleLoadHistoryRewriteDemo()}
            className="rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-xs font-semibold text-warning hover:bg-warning/15 whitespace-nowrap"
          >
            Load History Rewrite Demo
          </button>
          <button
            type="button"
            onClick={() => void handleRunDiff()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover whitespace-nowrap"
          >
            <GitCompare className="h-3.5 w-3.5" aria-hidden="true" />
            Run Air-Gap Diff
          </button>
        </div>
      </div>

      {/* Offline Notice */}
      <div className="flex items-start gap-2.5 rounded-lg border border-accent/25 bg-accent-soft px-4 py-3 text-xs text-ink">
        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
        <p>
          <span className="font-semibold">verificationMode: &ldquo;SIM-NON-LIVE&rdquo;</span>{' '}
          — Compares snapshots strictly offline in browser memory with zero network calls.
          {auditorReadOnly && ' Active in Auditor Read-Only mode.'}
        </p>
      </div>

      {parseError && (
        <div className="flex items-center gap-2 rounded-lg border border-critical/40 bg-critical-soft px-4 py-3 text-xs text-critical">
          <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
          {parseError}
        </div>
      )}

      {/* Dual Snapshot Inputs */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="rounded-lg border border-line bg-surface p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="airgap-bundle-a" className="text-xs font-semibold text-ink">
              Bundle A (Baseline Snapshot)
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Upload A
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleFileUpload('A')(e)}
                className="sr-only"
              />
            </label>
          </div>
          <textarea
            id="airgap-bundle-a"
            rows={10}
            value={bundleAText}
            onChange={(e) => setBundleAText(e.target.value)}
            placeholder="Paste baseline audit bundle JSON (formats 2.0–12.0)..."
            className="w-full rounded-lg border border-line bg-canvas p-3 font-mono text-xs text-ink focus:border-accent focus:outline-none"
          />
        </div>

        <div className="rounded-lg border border-line bg-surface p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="airgap-bundle-b" className="text-xs font-semibold text-ink">
              Bundle B (Comparison Snapshot)
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Upload B
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleFileUpload('B')(e)}
                className="sr-only"
              />
            </label>
          </div>
          <textarea
            id="airgap-bundle-b"
            rows={10}
            value={bundleBText}
            onChange={(e) => setBundleBText(e.target.value)}
            placeholder="Paste comparison audit bundle JSON (formats 2.0–12.0)..."
            className="w-full rounded-lg border border-line bg-canvas p-3 font-mono text-xs text-ink focus:border-accent focus:outline-none"
          />
        </div>
      </div>

      {/* Diff Verdict & Details */}
      {diffResult && (
        <div className="space-y-4">
          <div
            className={`rounded-lg border px-5 py-4 ${
              CLASSIFICATION_STYLES[diffResult.classification].container
            }`}
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                {diffResult.classification === 'HASH_MISMATCH' ? (
                  <ShieldAlert className="h-5 w-5 text-critical" aria-hidden="true" />
                ) : diffResult.classification === 'PARAMETER_DRIFT' ? (
                  <AlertTriangle className="h-5 w-5 text-warning" aria-hidden="true" />
                ) : (
                  <CheckCircle2
                    className={`h-5 w-5 ${
                      CLASSIFICATION_STYLES[diffResult.classification].text
                    }`}
                    aria-hidden="true"
                  />
                )}
                <span
                  className={`font-mono text-sm font-semibold ${
                    CLASSIFICATION_STYLES[diffResult.classification].text
                  }`}
                >
                  {diffResult.classification}
                </span>
              </div>
              <span className="font-mono text-xs text-ink-muted">
                {diffResult.diffCount} structural diff(s)
              </span>
            </div>
            <p className="mt-1.5 text-xs text-ink">{diffResult.summary}</p>
            {diffResult.silentHistoryRewrite && (
              <p className="mt-2 font-mono text-xs font-semibold text-critical">
                WARNING: Silent rewrite detected in an earlier epoch/ledger history entry.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-lg border border-line bg-surface p-4 text-xs space-y-1">
              <p className="font-semibold text-ink">Bundle A Integrity</p>
              <p className="font-mono text-ink-muted">
                Schema: {diffResult.schemaVersionA ?? 'unspecified'}
              </p>
              <p className="font-mono text-ink-muted">
                Digest ({diffResult.digestCheckA.field ?? 'none'}):{' '}
                <span
                  className={
                    diffResult.digestCheckA.valid ? 'text-nominal font-semibold' : 'text-critical font-semibold'
                  }
                >
                  {diffResult.digestCheckA.present
                    ? diffResult.digestCheckA.valid
                      ? 'VALID'
                      : 'INVALID'
                    : 'ABSENT'}
                </span>
              </p>
            </div>
            <div className="rounded-lg border border-line bg-surface p-4 text-xs space-y-1">
              <p className="font-semibold text-ink">Bundle B Integrity</p>
              <p className="font-mono text-ink-muted">
                Schema: {diffResult.schemaVersionB ?? 'unspecified'}
              </p>
              <p className="font-mono text-ink-muted">
                Digest ({diffResult.digestCheckB.field ?? 'none'}):{' '}
                <span
                  className={
                    diffResult.digestCheckB.valid ? 'text-nominal font-semibold' : 'text-critical font-semibold'
                  }
                >
                  {diffResult.digestCheckB.present
                    ? diffResult.digestCheckB.valid
                      ? 'VALID'
                      : 'INVALID'
                    : 'ABSENT'}
                </span>
              </p>
            </div>
          </div>

          {/* Pointer Diff Table */}
          {diffResult.diffs.length > 0 && (
            <div className="overflow-hidden rounded-lg border border-line bg-surface">
              <div className="border-b border-line px-6 py-4">
                <h2 className="text-sm font-semibold text-ink">
                  RFC 6901 JSON Pointer Diffs
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-line bg-surface-subtle text-ink-subtle">
                    <tr>
                      <th className="px-6 py-3 font-medium">JSON Pointer</th>
                      <th className="px-6 py-3 font-medium">Kind</th>
                      <th className="px-6 py-3 font-medium">Bundle A</th>
                      <th className="px-6 py-3 font-medium">Bundle B</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line font-mono">
                    {diffResult.diffs.map((entry, idx) => (
                      <tr
                        key={`${entry.path}-${idx}`}
                        className={entry.historicalRewrite ? 'bg-critical-soft' : undefined}
                      >
                        <td className="px-6 py-3 font-semibold text-ink">
                          {entry.path}
                          {entry.historicalRewrite && (
                            <span className="ml-2 text-critical">[REWRITE]</span>
                          )}
                        </td>
                        <td className="px-6 py-3 text-ink-muted">{entry.kind}</td>
                        <td className="px-6 py-3 text-ink-muted">{entry.valueA ?? '—'}</td>
                        <td className="px-6 py-3 text-ink">{entry.valueB ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
