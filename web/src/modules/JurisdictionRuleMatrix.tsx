import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Scale,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import {
  SETTLEMENT_ENV_SIM,
  evaluateJurisdictionRulepacks,
  type JurisdictionStatus,
} from '../lib/globalRoutingEngine';
import { t } from '../lib/i18n';
import type { ProtocolState } from '../types/protocol';

interface JurisdictionRuleMatrixProps {
  state: ProtocolState;
  auditorReadOnly: boolean;
}

const STATUS_STYLE: Record<JurisdictionStatus, string> = {
  ALIGNED_IN_SIMULATION: 'text-nominal',
  ACTION_REQUIRED: 'text-warning',
  BLOCKED: 'text-critical',
};

export function JurisdictionRuleMatrix({
  state,
  auditorReadOnly,
}: JurisdictionRuleMatrixProps) {
  const { locale } = state.settings;
  const [simulatedEnvTag, setSimulatedEnvTag] = useState<string>(SETTLEMENT_ENV_SIM);

  const evaluations = useMemo(
    () =>
      evaluateJurisdictionRulepacks({
        state,
        settlementEnv: simulatedEnvTag,
      }),
    [state, simulatedEnvTag],
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">
            {t(locale, 'jurisdictionsTitle')}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {t(locale, 'jurisdictionsSubtitle')}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="env-label-test" className="text-xs font-medium text-ink-muted whitespace-nowrap">
            Honesty Tag Check:
          </label>
          <select
            id="env-label-test"
            value={simulatedEnvTag}
            onChange={(e) => setSimulatedEnvTag(e.target.value)}
            className="rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
          >
            <option value="SIM-NON-LIVE">SIM-NON-LIVE (Honest)</option>
            <option value="LIVE-UNVERIFIED">LIVE-UNVERIFIED (Tamper Test)</option>
          </select>
        </div>
      </div>

      {/* Non-Advisory Disclaimer */}
      <div className="flex items-start gap-2.5 rounded-lg border border-warning/40 bg-warning-soft px-4 py-3 text-xs text-ink">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
        <p>
          <span className="font-semibold">settlementEnv: &ldquo;SIM-NON-LIVE&rdquo;</span>{' '}
          — Technical modeling matrix evaluated via declarative JSON rulepacks (zero{' '}
          <span className="font-mono">eval</span>, zero <span className="font-mono">new Function</span>).
          This is strictly for technical simulation review and is <span className="font-semibold">NOT</span>{' '}
          legal advice, regulatory authorization, or licensing certification.
          {auditorReadOnly && ' Active read-only in Auditor Mode.'}
        </p>
      </div>

      {/* Rulepack Cards */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {evaluations.map((evalItem) => (
          <div
            key={evalItem.jurisdictionId}
            className="overflow-hidden rounded-lg border border-line bg-surface"
          >
            <div className="border-b border-line px-6 py-4 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Scale className="h-4 w-4 text-accent" aria-hidden="true" />
                  <h2 className="font-mono text-sm font-semibold text-ink">
                    {evalItem.jurisdictionId}
                  </h2>
                </div>
                <span
                  className={`inline-flex items-center gap-1 font-mono text-xs font-semibold ${
                    STATUS_STYLE[evalItem.overallStatus]
                  }`}
                >
                  {evalItem.overallStatus === 'ALIGNED_IN_SIMULATION' ? (
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : evalItem.overallStatus === 'ACTION_REQUIRED' ? (
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {evalItem.overallStatus}
                </span>
              </div>
              <p className="text-xs text-ink-muted">{evalItem.disclaimer}</p>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-line bg-surface-subtle text-ink-subtle">
                  <tr>
                    <th className="px-6 py-2.5 font-medium">Rule ID</th>
                    <th className="px-4 py-2.5 font-medium">Threshold</th>
                    <th className="px-4 py-2.5 font-medium">Observed</th>
                    <th className="px-6 py-2.5 text-right font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line font-mono">
                  {evalItem.checks.map((rule) => (
                    <tr key={rule.ruleId}>
                      <td className="px-6 py-2.5 text-ink">{rule.ruleId.split('::')[1]}</td>
                      <td className="px-4 py-2.5 text-ink-muted">{rule.thresholdLabel}</td>
                      <td className="px-4 py-2.5 text-ink">{rule.observedLabel}</td>
                      <td
                        className={`px-6 py-2.5 text-right font-semibold ${
                          STATUS_STYLE[rule.status]
                        }`}
                      >
                        {rule.status}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
