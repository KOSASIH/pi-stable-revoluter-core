import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardCheck,
  RefreshCw,
  XCircle,
} from 'lucide-react';
import {
  evaluateReadinessGate,
  type GateStatus,
  type ReadinessGateReport,
} from '../lib/readinessGate';
import type { LedgerEntry } from '../lib/ledgerChain';
import { t } from '../lib/i18n';
import type { LiveRpcConfig, ProtocolState } from '../types/protocol';

interface ReadinessGateProps {
  state: ProtocolState;
  ledgerEntries: LedgerEntry[];
  rpcConfig: LiveRpcConfig;
  auditorReadOnly: boolean;
}

function statusColor(status: GateStatus): string {
  if (status === 'PASS') return 'text-nominal';
  if (status === 'WARN') return 'text-warning';
  return 'text-critical';
}

function statusRowClass(status: GateStatus): string {
  if (status === 'FAIL') return 'bg-critical-soft/50';
  if (status === 'WARN') return 'bg-warning-soft/40';
  return 'hover:bg-surface-subtle/50';
}

function StatusIcon({ status }: { status: GateStatus }) {
  if (status === 'PASS') {
    return <CheckCircle2 className="h-4 w-4 shrink-0 text-nominal" aria-hidden="true" />;
  }
  if (status === 'WARN') {
    return <AlertTriangle className="h-4 w-4 shrink-0 text-warning" aria-hidden="true" />;
  }
  return <XCircle className="h-4 w-4 shrink-0 text-critical" aria-hidden="true" />;
}

export function ReadinessGate({
  state,
  ledgerEntries,
  rpcConfig,
  auditorReadOnly,
}: ReadinessGateProps) {
  const { locale } = state.settings;
  const [report, setReport] = useState<ReadinessGateReport | null>(null);
  const [running, setRunning] = useState(false);

  const runChecks = async () => {
    setRunning(true);
    try {
      const next = await evaluateReadinessGate({
        state,
        ledgerEntries,
        rpcConfig,
      });
      setReport(next);
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    void evaluateReadinessGate({
      state,
      ledgerEntries,
      rpcConfig,
    }).then((next) => {
      if (!cancelled) setReport(next);
    });
    return () => {
      cancelled = true;
    };
  }, [state, ledgerEntries, rpcConfig]);

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {t(locale, 'readinessTitle')}
          </h1>
          <p className="max-w-2xl text-sm text-ink-muted">
            {t(locale, 'readinessSubtitle')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void runChecks()}
          disabled={running}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle disabled:opacity-60 whitespace-nowrap"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${running ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          {t(locale, 'rerunReadiness')}
        </button>
      </div>

      {/* Overall Status Summary Strip */}
      <div className="grid grid-cols-1 divide-y divide-line rounded-lg border border-line bg-surface sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
        <div className="p-5">
          <p className="text-xs font-medium text-ink-subtle">Overall Gate Status</p>
          <p
            className={`mt-1.5 flex items-center gap-2 font-mono text-2xl font-bold ${
              report ? statusColor(report.overallStatus) : 'text-ink-subtle'
            }`}
          >
            {report ? <StatusIcon status={report.overallStatus} /> : null}
            <span>{report ? report.overallStatus : 'EVALUATING'}</span>
          </p>
          <p className="mt-1 text-xs text-ink-subtle">
            {auditorReadOnly
              ? 'Non-mutating · Auditor Read-Only'
              : 'Non-mutating live evaluation'}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-ink-subtle">Passed Checks</p>
          <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-nominal">
            {report ? `${report.passCount} / 8` : '—'}
          </p>
          <p className="mt-1 text-xs text-ink-subtle">Deterministic invariants</p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-ink-subtle">Warnings</p>
          <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-warning">
            {report ? report.warnCount : '—'}
          </p>
          <p className="mt-1 text-xs text-ink-subtle">
            Flags SIMULATED_MANIFEST explicitly
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-ink-subtle">Failures</p>
          <p className="mt-1.5 font-mono text-2xl font-bold tabular-nums text-critical">
            {report ? report.failCount : '—'}
          </p>
          <p className="mt-1 text-xs text-ink-subtle">Blocks production release</p>
        </div>
      </div>

      {/* 8-Check Release Matrix */}
      <section className="rounded-lg border border-line bg-surface">
        <div className="flex flex-col gap-1 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <ClipboardCheck className="h-4 w-4 text-accent" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">
              Deterministic 8-Check Release Report
            </h2>
          </div>
          {report && (
            <span className="font-mono text-[11px] text-ink-subtle">
              Evaluated {report.evaluatedAt.slice(0, 19).replace('T', ' ')} UTC
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-line bg-surface-subtle text-ink-subtle">
              <tr>
                <th className="px-4 py-3 font-semibold">#</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold">Check</th>
                <th className="px-4 py-3 font-semibold">BigInt / Cryptographic Evidence</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(report?.checks ?? []).map((check) => (
                <tr key={check.id} className={statusRowClass(check.status)}>
                  <td className="px-4 py-3 align-top font-mono font-semibold tabular-nums text-ink">
                    {check.order}
                  </td>
                  <td className="px-4 py-3 align-top whitespace-nowrap">
                    <span
                      className={`inline-flex items-center gap-1.5 font-mono text-xs font-bold ${statusColor(
                        check.status,
                      )}`}
                    >
                      <StatusIcon status={check.status} />
                      {check.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 align-top">
                    <p className="font-semibold text-ink">{check.title}</p>
                    <p className="mt-1 text-ink-muted">{check.detail}</p>
                  </td>
                  <td className="px-4 py-3 align-top font-mono text-[11px] text-ink-muted break-all">
                    {check.evidence}
                  </td>
                </tr>
              ))}
              {!report && (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-ink-subtle">
                    Running deterministic 8-check readiness evaluation...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {report && (
        <div className="grid grid-cols-1 gap-4 rounded-lg border border-line bg-surface p-5 md:grid-cols-3">
          <div className="space-y-1">
            <p className="text-[11px] font-medium uppercase tracking-wide text-ink-subtle">
              ABI Manifest SHA-256
            </p>
            <p className="font-mono text-xs text-ink break-all">
              {report.abiManifestSha256}
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-[11px] font-medium uppercase tracking-wide text-ink-subtle">
              Latest PoR Merkle Root
            </p>
            <p className="font-mono text-xs text-ink break-all">
              {report.porMerkleRoot}
            </p>
          </div>
          <div className="space-y-1">
            <p className="text-[11px] font-medium uppercase tracking-wide text-ink-subtle">
              Ledger Head Hash
            </p>
            <p className="font-mono text-xs text-ink break-all">
              {report.ledgerHeadHash}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
