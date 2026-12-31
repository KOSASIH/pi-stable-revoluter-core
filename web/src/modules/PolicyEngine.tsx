import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Download,
  FileJson,
  Lock,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import {
  evaluatePolicyRuleset,
  exportPolicyReportV6,
  type PolicyRuleset,
} from '../lib/policyEngine';
import { MICRO_SCALE, formatMicro, toBigIntSafe } from '../lib/microMath';
import { triggerJsonDownload } from '../lib/snapshot';
import { t } from '../lib/i18n';
import type { ProtocolState } from '../types/protocol';

interface PolicyEngineProps {
  state: ProtocolState;
  simulationMode: boolean;
  aiDirectSigning: boolean;
  auditorReadOnly: boolean;
  onUpdatePolicy: (nextPolicy: PolicyRuleset) => boolean;
}

export function PolicyEngine({
  state,
  simulationMode,
  aiDirectSigning,
  auditorReadOnly,
  onUpdatePolicy,
}: PolicyEngineProps) {
  const { locale } = state.settings;
  const { policy } = state;

  const [concentrationBps, setConcentrationBps] = useState(
    String(policy.maxSingleAssetConcentrationBps),
  );
  const [collateralFloorBps, setCollateralFloorBps] = useState(
    policy.minCollateralRatioBps,
  );
  const [maxOutflowPi, setMaxOutflowPi] = useState(
    formatMicro(toBigIntSafe(policy.maxBridgeOutflowPerLanePiMicro), 0).replace(/,/g, ''),
  );
  const [minQuorumBps, setMinQuorumBps] = useState(
    String(policy.minGovernanceQuorumBps),
  );
  const [minTimelockSec, setMinTimelockSec] = useState(
    String(policy.minTimelockSeconds),
  );
  const [requireSandbox, setRequireSandbox] = useState(
    policy.requireSandboxWhenSigningDisabled,
  );
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(
    null,
  );

  useEffect(() => {
    setConcentrationBps(String(policy.maxSingleAssetConcentrationBps));
    setCollateralFloorBps(policy.minCollateralRatioBps);
    setMaxOutflowPi(
      (toBigIntSafe(policy.maxBridgeOutflowPerLanePiMicro) / MICRO_SCALE).toString(),
    );
    setMinQuorumBps(String(policy.minGovernanceQuorumBps));
    setMinTimelockSec(String(policy.minTimelockSeconds));
    setRequireSandbox(policy.requireSandboxWhenSigningDisabled);
  }, [policy]);

  const evaluation = evaluatePolicyRuleset({
    policy,
    state,
    simulationMode,
    aiDirectSigning,
  });

  const handleSavePolicy = (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    const conc = Number(concentrationBps);
    const quorum = Number(minQuorumBps);
    const timelock = Number(minTimelockSec);
    if (!Number.isFinite(conc) || conc <= 0 || conc > 10_000) {
      setNotice({ ok: false, message: 'Concentration ceiling must be 1–10000 bps.' });
      return;
    }
    if (!/^\d+$/.test(collateralFloorBps.trim())) {
      setNotice({ ok: false, message: 'Collateralization floor must be an integer bps value.' });
      return;
    }
    if (!/^\d+$/.test(maxOutflowPi.trim())) {
      setNotice({ ok: false, message: 'Per-lane outflow cap must be an integer Pi value.' });
      return;
    }
    if (!Number.isFinite(quorum) || quorum <= 0 || quorum > 10_000) {
      setNotice({ ok: false, message: 'Governance quorum floor must be 1–10000 bps.' });
      return;
    }
    if (!Number.isFinite(timelock) || timelock < 0) {
      setNotice({ ok: false, message: 'Timelock floor must be >= 0 seconds.' });
      return;
    }

    const nextPolicy: PolicyRuleset = {
      format: 'pistable-policy/6.0',
      maxSingleAssetConcentrationBps: Math.round(conc),
      minCollateralRatioBps: collateralFloorBps.trim(),
      maxBridgeOutflowPerLanePiMicro: (
        BigInt(maxOutflowPi.trim()) * MICRO_SCALE
      ).toString(),
      minGovernanceQuorumBps: Math.round(quorum),
      minTimelockSeconds: Math.round(timelock),
      requireSandboxWhenSigningDisabled: requireSandbox,
    };

    const allowed = onUpdatePolicy(nextPolicy);
    if (allowed) {
      setNotice({
        ok: true,
        message: 'Saved pistable-policy/6.0 thresholds and re-evaluated ruleset.',
      });
    } else {
      setNotice({
        ok: false,
        message: 'Policy threshold update blocked by Auditor Read-Only handler guard.',
      });
    }
  };

  const handleExportReport = async () => {
    const bundle = await exportPolicyReportV6({
      policy,
      state,
      simulationMode,
      aiDirectSigning,
    });
    const stamp = new Date().toISOString().slice(0, 10);
    triggerJsonDownload(
      `pistable-policy-report-v6-${stamp}.json`,
      JSON.stringify(bundle, null, 2),
    );
    setNotice({
      ok: true,
      message: `Exported pistable-policy-report/6.0 (SHA-256 ${bundle.reportDigest.slice(0, 12)}..., overall: ${bundle.evaluation.overallStatus}).`,
    });
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {t(locale, 'policyTitle')}
          </h1>
          <p className="max-w-2xl text-sm text-ink-muted">
            {t(locale, 'policySubtitle')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleExportReport()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-white hover:bg-accent-hover whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          {t(locale, 'exportPolicyReport')}
        </button>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 divide-y divide-line rounded-lg border border-line bg-surface sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <div className="p-5">
          <p className="text-xs font-medium text-ink-subtle">Policy Verdict</p>
          <p
            className={`mt-1.5 flex items-center gap-2 font-mono text-2xl font-bold ${
              evaluation.overallStatus === 'PASS' ? 'text-nominal' : 'text-critical'
            }`}
          >
            {evaluation.overallStatus === 'PASS' ? (
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            ) : (
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            )}
            <span>{evaluation.overallStatus}</span>
          </p>
          <p className="mt-1 text-xs text-ink-subtle">
            pistable-policy/6.0 · zero eval/Function
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-ink-subtle">Passed Rules</p>
          <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-nominal">
            {evaluation.passedCount} / {evaluation.rules.length}
          </p>
          <p className="mt-1 text-xs text-ink-subtle">Declarative checks</p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-ink-subtle">Breached Rules</p>
          <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-critical">
            {evaluation.failedCount}
          </p>
          <p className="mt-1 text-xs text-ink-subtle">
            {auditorReadOnly
              ? 'Threshold edits guarded (Read-Only)'
              : 'Threshold edits enabled'}
          </p>
        </div>
      </div>

      {/* Rules Evaluation Table */}
      <section className="rounded-lg border border-line bg-surface">
        <div className="flex items-center gap-2 border-b border-line px-5 py-4">
          <FileJson className="h-4 w-4 text-accent" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-ink">
            Declarative Policy Evaluation Results
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-line bg-surface-subtle text-ink-subtle">
              <tr>
                <th className="px-4 py-3 font-semibold">#</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Rule</th>
                <th className="px-4 py-3 font-semibold">Observed</th>
                <th className="px-4 py-3 font-semibold">Threshold</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {evaluation.rules.map((rule) => (
                <tr
                  key={rule.id}
                  className={
                    rule.status === 'FAIL'
                      ? 'bg-critical-soft/50'
                      : 'hover:bg-surface-subtle/50'
                  }
                >
                  <td className="px-4 py-3 align-top font-mono font-semibold tabular-nums text-ink">
                    {rule.order}
                  </td>
                  <td className="px-4 py-3 align-top whitespace-nowrap">
                    <span
                      className={`inline-flex items-center gap-1.5 font-mono text-xs font-bold ${
                        rule.status === 'PASS' ? 'text-nominal' : 'text-critical'
                      }`}
                    >
                      {rule.status === 'PASS' ? (
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {rule.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 align-top">
                    <p className="font-semibold text-ink">{rule.title}</p>
                    <p className="mt-0.5 text-ink-muted">{rule.detail}</p>
                  </td>
                  <td className="px-4 py-3 align-top font-mono text-[11px] text-ink">
                    {rule.observed}
                  </td>
                  <td className="px-4 py-3 align-top font-mono text-[11px] text-ink-muted">
                    {rule.threshold}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Policy Threshold Editor (enforced by auditorGuard inside App.tsx) */}
      <section className="rounded-lg border border-line bg-surface p-5 space-y-4">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-sm font-semibold text-ink">
            Policy Thresholds (`pistable-policy/6.0`)
          </h2>
          {auditorReadOnly && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold text-warning">
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              Guarded by Auditor Read-Only mode
            </span>
          )}
        </div>

        <form onSubmit={handleSavePolicy} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <label className="block space-y-1 text-xs">
            <span className="font-medium text-ink-muted">
              Max Single-Asset Concentration (bps)
            </span>
            <input
              type="number"
              value={concentrationBps}
              onChange={(e) => setConcentrationBps(e.target.value)}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs tabular-nums text-ink"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-medium text-ink-muted">
              Min Collateralization Floor (bps)
            </span>
            <input
              type="text"
              value={collateralFloorBps}
              onChange={(e) => setCollateralFloorBps(e.target.value)}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs tabular-nums text-ink"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-medium text-ink-muted">
              Per-Lane Bridge Outflow Cap (Pi)
            </span>
            <input
              type="text"
              value={maxOutflowPi}
              onChange={(e) => setMaxOutflowPi(e.target.value)}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs tabular-nums text-ink"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-medium text-ink-muted">
              Min Governance Quorum (bps)
            </span>
            <input
              type="number"
              value={minQuorumBps}
              onChange={(e) => setMinQuorumBps(e.target.value)}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs tabular-nums text-ink"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-medium text-ink-muted">
              Min Governance Timelock (seconds)
            </span>
            <input
              type="number"
              value={minTimelockSec}
              onChange={(e) => setMinTimelockSec(e.target.value)}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs tabular-nums text-ink"
            />
          </label>

          <label className="flex items-center gap-2 pt-5 text-xs text-ink">
            <input
              type="checkbox"
              checked={requireSandbox}
              onChange={(e) => setRequireSandbox(e.target.checked)}
              className="h-4 w-4 accent-accent"
            />
            <span>Require Sandbox while AI_DIRECT_SIGNING = FALSE</span>
          </label>

          <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center gap-3">
            <button
              type="submit"
              className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover whitespace-nowrap"
            >
              {t(locale, 'savePolicyBtn')}
            </button>
            {notice && (
              <span
                className={`text-xs font-medium ${
                  notice.ok ? 'text-nominal' : 'text-critical'
                }`}
              >
                {notice.message}
              </span>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}
