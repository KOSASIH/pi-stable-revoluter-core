import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  History,
  RotateCcw,
} from 'lucide-react';
import {
  compareReplayedWithActiveState,
  replayLedgerToStep,
  type StateReplaySnapshot,
} from '../lib/stateReplay';
import type { LedgerEntry } from '../lib/ledgerChain';
import {
  formatCurrencyFromUsdMicro,
  formatMicro,
  toBigIntSafe,
} from '../lib/microMath';
import { t } from '../lib/i18n';
import type { ProtocolState } from '../types/protocol';

interface StateReplayVerifierProps {
  state: ProtocolState;
  ledgerEntries: LedgerEntry[];
  auditorReadOnly: boolean;
}

export function StateReplayVerifier({
  state,
  ledgerEntries,
  auditorReadOnly,
}: StateReplayVerifierProps) {
  const { locale, currency, usdToIdrRate } = state.settings;
  const fxRate = toBigIntSafe(usdToIdrRate, 16_000n);
  const maxSeq = ledgerEntries.length;

  const [selectedSeq, setSelectedSeq] = useState<number>(maxSeq);
  const [replay, setReplay] = useState<StateReplaySnapshot | null>(null);

  useEffect(() => {
    setSelectedSeq((prev) => {
      if (prev === 0 && maxSeq > 0) return maxSeq;
      return Math.min(prev, maxSeq);
    });
  }, [maxSeq]);

  useEffect(() => {
    let cancelled = false;
    void replayLedgerToStep(ledgerEntries, selectedSeq).then((res) => {
      if (!cancelled) setReplay(res);
    });
    return () => {
      cancelled = true;
    };
  }, [ledgerEntries, selectedSeq]);

  const parity = replay ? compareReplayedWithActiveState(replay, state) : null;

  const fmtAmount = (micro: bigint, unit: 'USD' | 'Pi') =>
    unit === 'USD'
      ? formatCurrencyFromUsdMicro(micro, currency, fxRate, 0)
      : `${formatMicro(micro, 2)} Pi`;

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {t(locale, 'replayTitle')}
          </h1>
          <p className="max-w-2xl text-sm text-ink-muted">
            {t(locale, 'replaySubtitle')}
          </p>
        </div>
        <span className="text-xs font-semibold text-ink-muted">
          {auditorReadOnly
            ? 'AUDITOR READ-ONLY · In-memory replay enabled'
            : 'READ-ONLY REPLAY · Zero state mutations'}
        </span>
      </div>

      {/* Time-Travel Sequence Selector */}
      <section className="rounded-lg border border-line bg-surface p-5 space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-accent" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">
              Sequence Time-Travel Scrubber
            </h2>
          </div>
          <div className="flex items-center gap-3">
            <span className="font-mono text-xs font-semibold tabular-nums text-ink">
              Replaying 0 → {selectedSeq} / {maxSeq}
            </span>
            <button
              type="button"
              onClick={() => setSelectedSeq(maxSeq)}
              className="inline-flex items-center gap-1 rounded-lg border border-line px-2.5 py-1 text-xs font-medium text-ink-muted hover:bg-surface-subtle hover:text-ink whitespace-nowrap"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              Latest (#{maxSeq})
            </button>
          </div>
        </div>

        <input
          type="range"
          min={0}
          max={maxSeq}
          step={1}
          value={selectedSeq}
          aria-label="Replay up to ledger sequence step"
          onChange={(e) => setSelectedSeq(Number(e.target.value))}
          className="w-full accent-accent"
        />

        <div className="flex items-center justify-between font-mono text-[11px] text-ink-subtle">
          <span>seq 0 (empty genesis)</span>
          <span>
            {replay?.chainVerification.valid
              ? 'SHA-256 chain verified through selected step'
              : `Chain issue: ${replay?.chainVerification.reason ?? 'checking...'}`}
          </span>
          <span>seq {maxSeq} (head)</span>
        </div>
      </section>

      {/* Active UI State vs Replayed Ledger Parity Table */}
      <section className="rounded-lg border border-line bg-surface">
        <div className="flex flex-col gap-1 border-b border-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-sm font-semibold text-ink">
            Parity Check: Replayed Ledger vs Active UI State
          </h2>
          {parity && (
            <span
              className={`inline-flex items-center gap-1.5 font-mono text-xs font-bold ${
                parity.allMatched ? 'text-nominal' : 'text-warning'
              }`}
            >
              {parity.allMatched ? (
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
              )}
              {parity.allMatched
                ? 'EXACT PARITY (delta === 0n)'
                : selectedSeq < maxSeq
                  ? `TIME-TRAVEL DIFF (at seq #${selectedSeq})`
                  : 'STATE DRIFT DETECTED'}
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-line bg-surface-subtle text-ink-subtle">
              <tr>
                <th className="px-4 py-3 font-semibold">Domain</th>
                <th className="px-4 py-3 text-right font-semibold">Replayed (#{selectedSeq})</th>
                <th className="px-4 py-3 text-right font-semibold">Active UI State</th>
                <th className="px-4 py-3 text-right font-semibold">Delta (Active - Replay)</th>
                <th className="px-4 py-3 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(parity?.rows ?? []).map((row) => (
                <tr
                  key={row.key}
                  className={row.matched ? 'hover:bg-surface-subtle/50' : 'bg-warning-soft/50'}
                >
                  <td className="px-4 py-3 font-medium text-ink">{row.label}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-ink">
                    {fmtAmount(row.replayedMicro, row.unit)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-ink">
                    {fmtAmount(row.activeMicro, row.unit)}
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-mono tabular-nums ${
                      row.matched ? 'text-nominal' : 'font-semibold text-critical'
                    }`}
                  >
                    {row.deltaMicro.toString()}n micro
                  </td>
                  <td className="px-4 py-3 font-mono text-xs font-semibold">
                    {row.matched ? (
                      <span className="text-nominal">MATCH (0n)</span>
                    ) : (
                      <span className="text-critical">DRIFT</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Reconstructed Chart of Accounts */}
      <section className="rounded-lg border border-line bg-surface">
        <div className="border-b border-line px-5 py-4">
          <h2 className="text-sm font-semibold text-ink">
            Reconstructed Account Balances at Sequence #{selectedSeq}
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-line bg-surface-subtle text-ink-subtle">
              <tr>
                <th className="px-4 py-3 font-semibold">Account</th>
                <th className="px-4 py-3 font-semibold">Class</th>
                <th className="px-4 py-3 text-right font-semibold">Total DR</th>
                <th className="px-4 py-3 text-right font-semibold">Total CR</th>
                <th className="px-4 py-3 text-right font-semibold">Net Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(replay?.accounts ?? []).map((acct) => (
                <tr key={acct.account} className="hover:bg-surface-subtle/50">
                  <td className="px-4 py-3 font-mono text-ink">{acct.account}</td>
                  <td className="px-4 py-3 text-ink-muted">{acct.classification}</td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-ink-muted">
                    {formatCurrencyFromUsdMicro(acct.debitTotalUsdMicro, currency, fxRate, 0)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums text-ink-muted">
                    {formatCurrencyFromUsdMicro(acct.creditTotalUsdMicro, currency, fxRate, 0)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums text-ink">
                    {formatCurrencyFromUsdMicro(acct.netBalanceUsdMicro, currency, fxRate, 0)}
                  </td>
                </tr>
              ))}
              {(replay?.accounts.length ?? 0) === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-ink-subtle">
                    At sequence 0, no journal entries have been replayed yet. Move the scrubber right to reconstruct balances.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
