import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import {
  PEG_USD_MICRO,
  computeTotalReserveUsdMicro,
  formatBps,
  formatCompactCurrencyFromUsdMicro,
  formatMicro,
  parseIntegerToBigInt,
  toBigIntSafe,
} from '../lib/microMath';
import {
  STRESS_HAIRCUT_TIERS_BPS,
  runStressTestMatrix,
  type CircuitBreakerStatus,
} from '../lib/stressMath';
import {
  buildPistableReportV2,
  triggerJsonDownload,
} from '../lib/snapshot';
import { t } from '../lib/i18n';
import type { ProtocolState } from '../types/protocol';

interface StressMatrixProps {
  state: ProtocolState;
}

export function StressMatrix({ state }: StressMatrixProps) {
  const { locale, currency } = state.settings;
  const fxRate = parseIntegerToBigInt(state.settings.usdToIdrRate, 16_000n);
  const supplyPiMicro = toBigIntSafe(state.circulatingSupplyPiMicro);
  const marketPriceUsdMicro = toBigIntSafe(state.marketPriceUsdMicro);
  const totalReserveUsdMicro = computeTotalReserveUsdMicro(state.reserves);

  const [haircutFilter, setHaircutFilter] = useState<string>('all');
  const [lastDigest, setLastDigest] = useState<string | null>(null);

  const summary = useMemo(
    () =>
      runStressTestMatrix({
        circulatingSupplyPiMicro: supplyPiMicro,
        totalReserveUsdMicro,
        marketPriceUsdMicro,
        deadbandBps: BigInt(state.settings.deadbandBps),
        adjustmentFactorBps: BigInt(state.settings.adjustmentFactorBps),
        targetPegUsdMicro: PEG_USD_MICRO,
      }),
    [
      supplyPiMicro,
      totalReserveUsdMicro,
      marketPriceUsdMicro,
      state.settings.deadbandBps,
      state.settings.adjustmentFactorBps,
    ],
  );

  const visibleRows =
    haircutFilter === 'all'
      ? summary.rows
      : summary.rows.filter((r) => r.haircutBps.toString() === haircutFilter);

  const handleExportReport = async () => {
    const serializedRows = summary.rows.map((row) => ({
      id: row.id,
      demandShockBps: row.demandShockBps.toString(),
      haircutBps: row.haircutBps.toString(),
      shockedMarketPriceUsdMicro: row.shockedMarketPriceUsdMicro.toString(),
      haircutReserveUsdMicro: row.haircutReserveUsdMicro.toString(),
      action: row.action,
      supplyDeltaPiMicro: row.supplyDeltaPiMicro.toString(),
      projectedSupplyPiMicro: row.projectedSupplyPiMicro.toString(),
      preCollateralRatioBps: row.preCollateralRatioBps.toString(),
      postCollateralRatioBps: row.postCollateralRatioBps.toString(),
      circuitBreaker: row.circuitBreaker,
      breakerReason: row.breakerReason,
    }));

    const { json, sha256 } = await buildPistableReportV2('stress-matrix', {
      inputs: {
        circulatingSupplyPiMicro: supplyPiMicro.toString(),
        totalReserveUsdMicro: totalReserveUsdMicro.toString(),
        marketPriceUsdMicro: marketPriceUsdMicro.toString(),
        deadbandBps: state.settings.deadbandBps,
        adjustmentFactorBps: state.settings.adjustmentFactorBps,
      },
      summary: {
        totalScenarios: summary.totalScenarios,
        normalCount: summary.normalCount,
        warningCount: summary.warningCount,
        breakerCount: summary.breakerCount,
        worstRatioBps: summary.worstRatioBps.toString(),
      },
      scenarios: serializedRows,
    });
    setLastDigest(sha256);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerJsonDownload(`pistable-report-2.0-stress-${stamp}.json`, json);
  };

  const breakerClass = (status: CircuitBreakerStatus) => {
    if (status === 'CIRCUIT_BREAKER') return 'text-critical';
    if (status === 'WARNING') return 'text-warning';
    return 'text-nominal';
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {t(locale, 'stressTitle')}
          </h1>
          <p className="max-w-2xl text-sm text-ink-muted">
            {t(locale, 'stressSubtitle')}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void handleExportReport()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover whitespace-nowrap shrink-0"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          {t(locale, 'exportStressReport')}
        </button>
      </div>

      {lastDigest && (
        <div className="rounded-lg border border-nominal/30 bg-nominal-soft px-4 py-2.5 text-xs text-ink">
          Exported <span className="font-mono font-semibold">pistable-report/2.0</span> ·
          SHA-256:{' '}
          <span className="break-all font-mono font-medium">{lastDigest}</span>
        </div>
      )}

      {/* Summary Strip */}
      <div className="grid grid-cols-2 divide-x divide-y divide-line rounded-lg border border-line bg-surface lg:grid-cols-4 lg:divide-y-0">
        <div className="p-4">
          <p className="text-xs text-ink-subtle">Total Scenarios</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-ink">
            {summary.totalScenarios}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-ink-subtle">Normal</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-nominal">
            {summary.normalCount}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-ink-subtle">Warning (&lt; 105%)</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-warning">
            {summary.warningCount}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-ink-subtle">Circuit Breaker Triggered</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-critical">
            {summary.breakerCount}
          </p>
          <p className="mt-0.5 font-mono text-xs tabular-nums text-ink-subtle">
            Worst: {formatBps(summary.worstRatioBps)}
          </p>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-surface-subtle p-1 w-fit">
        <button
          type="button"
          onClick={() => setHaircutFilter('all')}
          className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
            haircutFilter === 'all'
              ? 'bg-surface text-ink shadow-sm'
              : 'text-ink-muted hover:text-ink'
          }`}
        >
          All Haircuts
        </button>
        {STRESS_HAIRCUT_TIERS_BPS.map((tier) => {
          const val = tier.toString();
          return (
            <button
              key={val}
              type="button"
              onClick={() => setHaircutFilter(val)}
              className={`rounded-md px-3 py-1.5 font-mono text-xs font-semibold transition-colors whitespace-nowrap ${
                haircutFilter === val
                  ? 'bg-surface text-ink shadow-sm'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              -{Number(tier) / 100}% Haircut
            </button>
          );
        })}
      </div>

      {/* Stress Matrix Table */}
      <div className="overflow-x-auto rounded-lg border border-line bg-surface">
        <table className="w-full min-w-[780px] border-collapse text-left text-sm">
          <thead className="border-b border-line bg-surface-subtle text-xs font-semibold text-ink-muted">
            <tr>
              <th className="px-4 py-3">Haircut</th>
              <th className="px-4 py-3">Demand Shock</th>
              <th className="px-4 py-3 text-right">Post-Haircut Reserve</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3 text-right">Supply Delta</th>
              <th className="px-4 py-3 text-right">Post-Shock Ratio</th>
              <th className="px-4 py-3">Circuit Breaker</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line font-mono text-xs tabular-nums">
            {visibleRows.map((row) => (
              <tr key={row.id} className="hover:bg-surface-subtle/50">
                <td className="px-4 py-3 text-ink-muted">
                  -{formatBps(row.haircutBps)}
                </td>
                <td className="px-4 py-3 font-semibold text-ink">
                  {formatBps(row.demandShockBps, true)}
                </td>
                <td className="px-4 py-3 text-right text-ink-muted">
                  {formatCompactCurrencyFromUsdMicro(
                    row.haircutReserveUsdMicro,
                    currency,
                    fxRate,
                  )}
                </td>
                <td className="px-4 py-3 font-sans text-xs font-semibold uppercase text-ink">
                  {row.action}
                </td>
                <td
                  className={`px-4 py-3 text-right font-semibold ${
                    row.action === 'mint'
                      ? 'text-accent'
                      : row.action === 'burn'
                        ? 'text-warning'
                        : 'text-ink-subtle'
                  }`}
                >
                  {formatMicro(row.supplyDeltaPiMicro, 4, { signed: true })} Pi
                </td>
                <td className="px-4 py-3 text-right font-semibold text-ink">
                  {formatBps(row.postCollateralRatioBps)}
                </td>
                <td className="px-4 py-3 font-sans">
                  <span
                    className={`text-xs font-semibold ${breakerClass(row.circuitBreaker)}`}
                  >
                    {row.circuitBreaker.replace('_', ' ')}
                  </span>
                  <p className="text-xs text-ink-subtle">{row.breakerReason}</p>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
