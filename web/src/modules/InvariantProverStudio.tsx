import { useState } from 'react';
import {
  CheckCircle2,
  Download,
  FlaskConical,
  Lock,
  Play,
  Save,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_PROVER_TRIALS,
  INVARIANT_BUNDLE_FORMAT,
  exportInvariantBundleV12,
  runInvariantProverSuite,
  type InvariantPropertyId,
  type InvariantProverReport,
} from '../lib/invariantProver';
import { triggerJsonDownload } from '../lib/snapshot';
import { t } from '../lib/i18n';
import type { InvariantRunMeta, ProtocolState } from '../types/protocol';

interface InvariantProverStudioProps {
  state: ProtocolState;
  auditorReadOnly: boolean;
  onSaveInvariantRun: (meta: InvariantRunMeta) => boolean;
}

const PROPERTY_OPTIONS: Array<{ value: '' | InvariantPropertyId; label: string }> = [
  { value: '', label: 'None (Normal Verification)' },
  { value: 'PEG_CONVERSION_ROUNDTRIP', label: 'Inject fault: PEG_CONVERSION_ROUNDTRIP' },
  { value: 'BRIDGE_GLOBAL_CONSERVATION', label: 'Inject fault: BRIDGE_GLOBAL_CONSERVATION' },
  { value: 'LEDGER_ZERO_DRIFT_BALANCE', label: 'Inject fault: LEDGER_ZERO_DRIFT_BALANCE' },
  { value: 'NETTING_ZERO_SUM_CLOSURE', label: 'Inject fault: NETTING_ZERO_SUM_CLOSURE' },
  { value: 'DUAL_VALUE_RINGFENCE_SAFETY', label: 'Inject fault: DUAL_VALUE_RINGFENCE_SAFETY' },
  { value: 'CORRIDOR_WATERFALL_CONSERVATION', label: 'Inject fault: CORRIDOR_WATERFALL_CONSERVATION' },
];

export function InvariantProverStudio({
  state,
  auditorReadOnly,
  onSaveInvariantRun,
}: InvariantProverStudioProps) {
  const { locale } = state.settings;
  const [seedInput, setSeedInput] = useState('314159');
  const [trialsInput, setTrialsInput] = useState(String(DEFAULT_PROVER_TRIALS));
  const [injectFault, setInjectFault] = useState<'' | InvariantPropertyId>('');
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<InvariantProverReport | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);

  const parseInputs = (): { seed: number; trials: number } | null => {
    const seed = Number.parseInt(seedInput.trim(), 10);
    const trials = Number.parseInt(trialsInput.trim(), 10);
    if (!Number.isInteger(seed) || seed < 0) {
      setNotice({ ok: false, message: 'Enter a valid non-negative integer seed.' });
      return null;
    }
    if (!Number.isInteger(trials) || trials < 10 || trials > 2000) {
      setNotice({
        ok: false,
        message: 'Trials per property must be an integer between 10 and 2,000.',
      });
      return null;
    }
    return { seed, trials };
  };

  const handleRunSuite = async () => {
    setNotice(null);
    const parsed = parseInputs();
    if (!parsed) return;
    setRunning(true);
    try {
      const next = await runInvariantProverSuite({
        seed: parsed.seed,
        trialsPerProperty: parsed.trials,
        injectFaultProperty: injectFault === '' ? null : injectFault,
      });
      setReport(next);
    } finally {
      setRunning(false);
    }
  };

  const handleSaveRun = () => {
    if (!report) return;
    const meta: InvariantRunMeta = {
      id: `inv-${Date.now()}`,
      runAt: new Date().toISOString(),
      seed: report.seed,
      trialsPerProperty: report.trialsPerProperty,
      passedCount: report.passedCount,
      failedCount: report.failedCount,
      overallStatus: report.overallStatus,
      reportDigest: report.reportDigest,
      verificationMode: 'SIM-NON-LIVE',
    };
    const allowed = onSaveInvariantRun(meta);
    if (allowed) {
      setNotice({
        ok: true,
        message: `Invariant prover run (seed ${report.seed}, ${report.overallStatus}) saved under pistable_web_v13.`,
      });
    } else {
      setNotice({
        ok: false,
        message:
          'Saving invariant prover runs is blocked in Auditor Read-Only mode. Execution and JSON export remain active.',
      });
    }
  };

  const handleExportBundle = async () => {
    setNotice(null);
    const parsed = parseInputs();
    if (!parsed) return;
    const bundle = await exportInvariantBundleV12({
      seed: parsed.seed,
      trialsPerProperty: parsed.trials,
      injectFaultProperty: injectFault === '' ? null : injectFault,
      latestEpochSealHash:
        state.epochSeals[state.epochSeals.length - 1]?.sealHash ?? 'genesis',
    });
    const stamp = bundle.generatedAt.slice(0, 10);
    triggerJsonDownload(
      `pistable-invariant-bundle-v12-${stamp}.json`,
      JSON.stringify(bundle, null, 2),
    );
  };

  const failedProperties = report
    ? report.properties.filter((p) => p.status === 'FAIL' && p.counterexample)
    : [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">
            {t(locale, 'proverTitle')}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {t(locale, 'proverSubtitle')}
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
            {running ? 'Checking...' : t(locale, 'runProverBtn')}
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
            onClick={() => void handleExportBundle()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {t(locale, 'exportInvariantBundle')}
          </button>
        </div>
      </div>

      {/* Simulation Notice */}
      <div className="flex items-start gap-2.5 rounded-lg border border-warning/40 bg-warning-soft px-4 py-3 text-xs text-ink">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
        <p>
          <span className="font-semibold">verificationMode: &ldquo;SIM-NON-LIVE&rdquo;</span>{' '}
          — Deterministic Mulberry32 property-based invariant checks in browser memory using pure{' '}
          <span className="font-mono">BigInt</span> micro-units (<span className="font-mono">10^6</span> scale, zero{' '}
          <span className="font-mono">Math.random()</span>, zero <span className="font-mono">eval</span>).
          This is not Coq/Lean/TLA+ formal certification or live mainnet attestation.
        </p>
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

      {/* Controls */}
      <div className="grid grid-cols-1 gap-4 rounded-lg border border-line bg-surface p-6 sm:grid-cols-3">
        <div className="space-y-1.5">
          <label htmlFor="prover-seed" className="text-xs font-medium text-ink-muted">
            Deterministic Seed (Mulberry32)
          </label>
          <input
            id="prover-seed"
            type="text"
            inputMode="numeric"
            value={seedInput}
            onChange={(e) => setSeedInput(e.target.value)}
            className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="prover-trials" className="text-xs font-medium text-ink-muted">
            Trials per Property (10–2,000)
          </label>
          <input
            id="prover-trials"
            type="text"
            inputMode="numeric"
            value={trialsInput}
            onChange={(e) => setTrialsInput(e.target.value)}
            className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="prover-fault" className="text-xs font-medium text-ink-muted">
            Optional Fault Injection (Shrink Test)
          </label>
          <select
            id="prover-fault"
            value={injectFault}
            onChange={(e) => setInjectFault(e.target.value as '' | InvariantPropertyId)}
            className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
          >
            {PROPERTY_OPTIONS.map((opt) => (
              <option key={opt.value || 'none'} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Summary Cards */}
      {report && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-lg border border-line bg-surface p-5">
            <p className="text-xs font-medium text-ink-subtle">Overall Verdict</p>
            <p
              className={`mt-2 flex items-center gap-2 font-mono text-xl font-semibold ${
                report.overallStatus === 'PASS' ? 'text-nominal' : 'text-critical'
              }`}
            >
              {report.overallStatus === 'PASS' ? (
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              ) : (
                <XCircle className="h-5 w-5" aria-hidden="true" />
              )}
              {report.overallStatus}
            </p>
            <p className="mt-1 font-mono text-xs text-ink-muted">
              {report.passedCount}/{report.totalProperties} properties passed
            </p>
          </div>
          <div className="rounded-lg border border-line bg-surface p-5">
            <p className="text-xs font-medium text-ink-subtle">Trials Executed</p>
            <p className="mt-2 font-mono text-xl font-semibold text-ink tabular-nums">
              {report.properties.reduce((sum, p) => sum + p.trialsExecuted, 0).toLocaleString()}
            </p>
            <p className="mt-1 font-mono text-xs text-ink-muted">
              seed: {report.seed} · target: {report.trialsPerProperty}/prop
            </p>
          </div>
          <div className="rounded-lg border border-line bg-surface p-5">
            <p className="text-xs font-medium text-ink-subtle">Canonical Report Digest</p>
            <p className="mt-2 truncate font-mono text-sm font-semibold text-ink">
              {report.reportDigest.slice(0, 22)}…
            </p>
            <p className="mt-1 font-mono text-xs text-ink-muted">
              {INVARIANT_BUNDLE_FORMAT}
            </p>
          </div>
        </div>
      )}

      {/* Property Table */}
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div className="flex items-center gap-2">
            <FlaskConical className="h-4 w-4 text-accent" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">
              Property-Based Invariant Checks (6 Properties)
            </h2>
          </div>
          <span className="font-mono text-xs text-ink-muted">SIM-NON-LIVE</span>
        </div>

        {!report ? (
          <div className="px-6 py-10 text-center text-xs text-ink-muted">
            Click &ldquo;{t(locale, 'runProverBtn')}&rdquo; to test all 6 BigInt invariants across{' '}
            {trialsInput} seeded trials each.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-surface-subtle text-ink-subtle">
                <tr>
                  <th className="px-6 py-3 font-medium">Property ID</th>
                  <th className="px-6 py-3 font-medium">Specification</th>
                  <th className="px-6 py-3 text-right font-medium">Trials</th>
                  <th className="px-6 py-3 text-right font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {report.properties.map((prop) => (
                  <tr
                    key={prop.id}
                    className={prop.status === 'FAIL' ? 'bg-critical-soft' : undefined}
                  >
                    <td className="px-6 py-3 font-mono font-semibold text-ink">
                      {prop.id}
                    </td>
                    <td className="px-6 py-3 text-ink-muted">{prop.label}</td>
                    <td className="px-6 py-3 text-right font-mono tabular-nums text-ink">
                      {prop.trialsExecuted.toLocaleString()}
                    </td>
                    <td className="px-6 py-3 text-right font-mono font-semibold">
                      <span
                        className={
                          prop.status === 'PASS' ? 'text-nominal' : 'text-critical'
                        }
                      >
                        {prop.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Shrunk Counterexample Witnesses */}
      {failedProperties.length > 0 && (
        <div className="overflow-hidden rounded-lg border border-critical/40 bg-surface">
          <div className="border-b border-critical/30 bg-critical-soft px-6 py-4">
            <h2 className="text-sm font-semibold text-critical">
              Minimal Shrunk Counterexample Witness ({failedProperties.length})
            </h2>
          </div>
          <div className="divide-y divide-line p-6 space-y-4">
            {failedProperties.map((prop) => {
              const cx = prop.counterexample!;
              return (
                <div key={cx.propertyId} className="space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-ink">
                      {cx.propertyId} (trial #{cx.failingTrialIndex})
                    </span>
                    <span className="font-mono text-ink-muted">
                      shrink steps: {cx.shrinkSteps}
                    </span>
                  </div>
                  <p className="text-ink-muted">{cx.reason}</p>
                  <div className="grid grid-cols-1 gap-2 rounded-lg border border-line bg-canvas p-3 font-mono sm:grid-cols-2">
                    <div>
                      <span className="text-ink-subtle">Original: </span>
                      <span className="text-ink">{cx.originalValue}</span>
                    </div>
                    <div>
                      <span className="text-ink-subtle">Shrunk: </span>
                      <span className="font-semibold text-critical">{cx.shrunkValue}</span>
                    </div>
                    <div className="sm:col-span-2 truncate">
                      <span className="text-ink-subtle">witnessHash: </span>
                      <span className="text-ink">{cx.witnessHash}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Saved Run History */}
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        <div className="border-b border-line px-6 py-4">
          <h2 className="text-sm font-semibold text-ink">
            Saved Invariant Runs ({state.invariantRuns.length})
          </h2>
        </div>
        {state.invariantRuns.length === 0 ? (
          <p className="px-6 py-6 text-xs text-ink-muted">
            No saved invariant prover runs yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-surface-subtle text-ink-subtle">
                <tr>
                  <th className="px-6 py-3 font-medium">Run Timestamp</th>
                  <th className="px-6 py-3 text-right font-medium">Seed</th>
                  <th className="px-6 py-3 text-right font-medium">Trials</th>
                  <th className="px-6 py-3 text-right font-medium">Result</th>
                  <th className="px-6 py-3 font-medium">Report Digest</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line font-mono tabular-nums">
                {state.invariantRuns.map((item) => (
                  <tr key={item.id}>
                    <td className="px-6 py-3 text-ink">{item.runAt}</td>
                    <td className="px-6 py-3 text-right text-ink-muted">{item.seed}</td>
                    <td className="px-6 py-3 text-right text-ink-muted">
                      {item.trialsPerProperty}
                    </td>
                    <td className="px-6 py-3 text-right font-semibold">
                      <span
                        className={
                          item.overallStatus === 'PASS' ? 'text-nominal' : 'text-critical'
                        }
                      >
                        {item.overallStatus} ({item.passedCount}/{item.passedCount + item.failedCount})
                      </span>
                    </td>
                    <td className="px-6 py-3 text-ink-muted">
                      {item.reportDigest.slice(0, 18)}…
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
