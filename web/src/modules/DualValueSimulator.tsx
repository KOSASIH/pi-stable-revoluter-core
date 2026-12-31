import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Lock,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  computeDualValueMetrics,
  createDefaultDualValueScenario,
  exportDualValueBundleV8,
  verifyDualValueBundleV8,
  type DualValueScenario,
  type RedemptionThrottleStatus,
} from '../lib/dualValue';
import {
  DEFAULT_USD_TO_IDR_RATE,
  MICRO_SCALE,
  computeTotalReserveUsdMicro,
  formatBps,
  formatCurrencyFromUsdMicro,
  formatMicro,
  parseDecimalToMicro,
  toBigIntSafe,
} from '../lib/microMath';
import { triggerJsonDownload } from '../lib/snapshot';
import { t } from '../lib/i18n';
import type { ProtocolState } from '../types/protocol';

interface DualValueSimulatorProps {
  state: ProtocolState;
  auditorReadOnly: boolean;
  onUpdateScenario: (scenario: DualValueScenario) => boolean;
}

function formatSpreadMultiple(spreadMicro: bigint | null): string {
  if (spreadMicro === null) return 'N/A — mPI = 0';
  return `${formatMicro(spreadMicro, 2)}x`;
}

function statusStyles(status: RedemptionThrottleStatus): {
  text: string;
  bg: string;
  border: string;
} {
  if (status === 'OPEN') {
    return {
      text: 'text-nominal',
      bg: 'bg-nominal-soft',
      border: 'border-nominal/30',
    };
  }
  if (status === 'THROTTLED') {
    return {
      text: 'text-warning',
      bg: 'bg-warning-soft',
      border: 'border-warning/30',
    };
  }
  return {
    text: 'text-critical',
    bg: 'bg-critical-soft',
    border: 'border-critical/30',
  };
}

export function DualValueSimulator({
  state,
  auditorReadOnly,
  onUpdateScenario,
}: DualValueSimulatorProps) {
  const { locale, currency } = state.settings;
  const usdToIdrRate = toBigIntSafe(
    state.settings.usdToIdrRate,
    DEFAULT_USD_TO_IDR_RATE,
  );
  const circulatingSpiMicro = toBigIntSafe(state.circulatingSupplyPiMicro, 0n);
  const verifiedReserveUsdMicro = useMemo(
    () => computeTotalReserveUsdMicro(state.reserves),
    [state.reserves],
  );

  const [mpiInput, setMpiInput] = useState(
    formatMicro(toBigIntSafe(state.dualValue.marketMpiUsdMicro), 6).replace(
      /,/g,
      '',
    ),
  );
  const [demandSpiInput, setDemandSpiInput] = useState(
    formatMicro(
      toBigIntSafe(state.dualValue.redemptionDemandSpiMicro),
      2,
    ).replace(/,/g, ''),
  );
  const [liquidShareBps, setLiquidShareBps] = useState(
    state.dualValue.liquidReserveShareBps,
  );
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(
    null,
  );
  const [verifyMessage, setVerifyMessage] = useState<{
    valid: boolean;
    reason: string;
  } | null>(null);

  useEffect(() => {
    setMpiInput(
      formatMicro(toBigIntSafe(state.dualValue.marketMpiUsdMicro), 6).replace(
        /,/g,
        '',
      ),
    );
    setDemandSpiInput(
      formatMicro(
        toBigIntSafe(state.dualValue.redemptionDemandSpiMicro),
        2,
      ).replace(/,/g, ''),
    );
    setLiquidShareBps(state.dualValue.liquidReserveShareBps);
  }, [state.dualValue]);

  const metrics = useMemo(
    () =>
      computeDualValueMetrics({
        circulatingSpiMicro,
        verifiedReserveUsdMicro,
        usdToIdrRate,
        scenario: state.dualValue,
      }),
    [circulatingSpiMicro, verifiedReserveUsdMicro, usdToIdrRate, state.dualValue],
  );

  const previewScenario = useMemo<DualValueScenario | null>(() => {
    try {
      const marketMpiUsdMicro = parseDecimalToMicro(mpiInput);
      const redemptionDemandSpiMicro = parseDecimalToMicro(demandSpiInput);
      if (marketMpiUsdMicro < 0n || redemptionDemandSpiMicro < 0n) return null;
      return {
        marketMpiUsdMicro: marketMpiUsdMicro.toString(),
        redemptionDemandSpiMicro: redemptionDemandSpiMicro.toString(),
        liquidReserveShareBps: Math.max(
          0,
          Math.min(10_000, Math.round(liquidShareBps)),
        ),
      };
    } catch {
      return null;
    }
  }, [mpiInput, demandSpiInput, liquidShareBps]);

  const activeMetrics = useMemo(() => {
    if (!previewScenario) return metrics;
    return computeDualValueMetrics({
      circulatingSpiMicro,
      verifiedReserveUsdMicro,
      usdToIdrRate,
      scenario: previewScenario,
    });
  }, [
    previewScenario,
    metrics,
    circulatingSpiMicro,
    verifiedReserveUsdMicro,
    usdToIdrRate,
  ]);

  const style = statusStyles(activeMetrics.throttleStatus);

  const handleSaveScenario = (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (!previewScenario) {
      setNotice({
        ok: false,
        message: 'Enter valid non-negative decimal values for mPI price and sPI redemption queue.',
      });
      return;
    }
    const allowed = onUpdateScenario(previewScenario);
    if (allowed) {
      setNotice({
        ok: true,
        message: 'Dual-value scenario saved to local sandbox (pistable_web_v8).',
      });
    } else {
      setNotice({
        ok: false,
        message:
          'Scenario update blocked by Auditor Read-Only mode. Live preview and export remain available.',
      });
    }
  };

  const handleApplyZeroMpiPreset = () => {
    setMpiInput('0.000000');
  };

  const handleResetScenario = () => {
    const def = createDefaultDualValueScenario();
    setMpiInput(
      formatMicro(toBigIntSafe(def.marketMpiUsdMicro), 6).replace(/,/g, ''),
    );
    setDemandSpiInput(
      formatMicro(toBigIntSafe(def.redemptionDemandSpiMicro), 2).replace(
        /,/g,
        '',
      ),
    );
    setLiquidShareBps(def.liquidReserveShareBps);
    setNotice(null);
  };

  const handleExportBundle = async () => {
    const bundle = await exportDualValueBundleV8({ metrics: activeMetrics });
    const verification = await verifyDualValueBundleV8(bundle);
    setVerifyMessage(verification);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerJsonDownload(
      `pistable-dual-value-v8-${stamp}.json`,
      JSON.stringify(bundle, null, 2),
    );
  };

  const handleSelfVerify = async () => {
    const bundle = await exportDualValueBundleV8({ metrics: activeMetrics });
    const verification = await verifyDualValueBundleV8(bundle);
    setVerifyMessage(verification);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">
            {t(locale, 'dualTitle')}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {t(locale, 'dualSubtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleSelfVerify()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap"
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            Verify Digest
          </button>
          <button
            type="button"
            onClick={() => void handleExportBundle()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-white hover:bg-accent-hover whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {t(locale, 'exportDualValueBundle')}
          </button>
        </div>
      </div>

      {/* Throttle Status Banner */}
      <div
        className={`flex flex-col gap-2 rounded-lg border px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between ${style.border} ${style.bg}`}
      >
        <div className="flex items-start gap-2.5">
          {activeMetrics.throttleStatus === 'OPEN' ? (
            <CheckCircle2
              className={`mt-0.5 h-4 w-4 shrink-0 ${style.text}`}
              aria-hidden="true"
            />
          ) : activeMetrics.throttleStatus === 'THROTTLED' ? (
            <AlertTriangle
              className={`mt-0.5 h-4 w-4 shrink-0 ${style.text}`}
              aria-hidden="true"
            />
          ) : (
            <ShieldAlert
              className={`mt-0.5 h-4 w-4 shrink-0 ${style.text}`}
              aria-hidden="true"
            />
          )}
          <div>
            <p className={`font-semibold ${style.text}`}>
              Redemption Gate: {activeMetrics.throttleStatus}
            </p>
            <p className="mt-0.5 text-ink-muted">
              {activeMetrics.throttleReason}
            </p>
          </div>
        </div>
        <span className="font-mono text-xs font-semibold text-ink whitespace-nowrap">
          Coverage: {formatBps(activeMetrics.coverageRatioBps)}
        </span>
      </div>

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg border border-line bg-surface p-5">
          <p className="text-xs font-medium text-ink-subtle">
            Closed-Loop sPI Peg (1 sPI)
          </p>
          <p className="mt-2 font-mono text-xl font-semibold text-ink tabular-nums">
            {formatCurrencyFromUsdMicro(
              activeMetrics.spiPegUsdMicro,
              currency,
              usdToIdrRate,
              currency === 'IDR' ? 0 : 2,
            )}
          </p>
          <p className="mt-1 font-mono text-xs text-ink-muted tabular-nums">
            {currency === 'USD'
              ? `Rp ${formatMicro(activeMetrics.spiPegIdrMicro, 0, { thousandsSep: '.', decimalSep: ',' })}`
              : `$${formatMicro(activeMetrics.spiPegUsdMicro, 6)}`}
          </p>
        </div>

        <div className="rounded-lg border border-line bg-surface p-5">
          <p className="text-xs font-medium text-ink-subtle">
            Open-Market mPI Reference
          </p>
          <p className="mt-2 font-mono text-xl font-semibold text-ink tabular-nums">
            {formatCurrencyFromUsdMicro(
              activeMetrics.marketMpiUsdMicro,
              currency,
              usdToIdrRate,
              currency === 'IDR' ? 0 : 4,
            )}
          </p>
          <p className="mt-1 font-mono text-xs text-ink-muted tabular-nums">
            Spread: {formatSpreadMultiple(activeMetrics.spreadMultipleMicro)}
          </p>
        </div>

        <div className="rounded-lg border border-line bg-surface p-5">
          <p className="text-xs font-medium text-ink-subtle">
            sPI Liability at Peg
          </p>
          <p className="mt-2 font-mono text-xl font-semibold text-ink tabular-nums">
            {formatCurrencyFromUsdMicro(
              activeMetrics.liabilityUsdMicro,
              currency,
              usdToIdrRate,
              0,
            )}
          </p>
          <p className="mt-1 font-mono text-xs text-ink-muted tabular-nums">
            {formatMicro(activeMetrics.circulatingSpiMicro, 2)} sPI circulating
          </p>
        </div>

        <div className="rounded-lg border border-line bg-surface p-5">
          <p className="text-xs font-medium text-ink-subtle">
            Unbacked Liquidity Gap
          </p>
          <p
            className={`mt-2 font-mono text-xl font-semibold tabular-nums ${
              activeMetrics.liquidityGapUsdMicro > 0n
                ? 'text-critical'
                : 'text-nominal'
            }`}
          >
            {formatCurrencyFromUsdMicro(
              activeMetrics.liquidityGapUsdMicro,
              currency,
              usdToIdrRate,
              0,
            )}
          </p>
          <p className="mt-1 font-mono text-xs text-ink-muted tabular-nums">
            {currency === 'USD'
              ? `Rp ${formatMicro(activeMetrics.liquidityGapIdrMicro, 0, { thousandsSep: '.', decimalSep: ',' })}`
              : `$${formatMicro(activeMetrics.liquidityGapUsdMicro, 2)}`}
          </p>
        </div>
      </div>

      {/* Scenario Editor & Comparison Table */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleSaveScenario}
          className="space-y-4 rounded-lg border border-line bg-surface p-6 lg:col-span-5"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-ink">
              Arbitrage Isolation Scenario
            </h2>
            {auditorReadOnly && (
              <span className="inline-flex items-center gap-1 font-mono text-xs font-medium text-warning">
                <Lock className="h-3 w-3" aria-hidden="true" />
                Read-only
              </span>
            )}
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="dual-mpi-price"
                className="text-xs font-medium text-ink-muted"
              >
                Simulated mPI Market Price (USD)
              </label>
              <button
                type="button"
                onClick={handleApplyZeroMpiPreset}
                className="font-mono text-xs font-medium text-accent hover:underline"
              >
                Test mPI = 0
              </button>
            </div>
            <input
              id="dual-mpi-price"
              type="text"
              inputMode="decimal"
              value={mpiInput}
              onChange={(e) => setMpiInput(e.target.value)}
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-sm text-ink focus:border-accent focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="dual-demand-spi"
              className="text-xs font-medium text-ink-muted"
            >
              Redemption Queue Demand (sPI)
            </label>
            <input
              id="dual-demand-spi"
              type="text"
              inputMode="decimal"
              value={demandSpiInput}
              onChange={(e) => setDemandSpiInput(e.target.value)}
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-sm text-ink focus:border-accent focus:outline-none"
            />
            <p className="font-mono text-xs text-ink-subtle tabular-nums">
              Queue Value:{' '}
              {formatCurrencyFromUsdMicro(
                activeMetrics.redemptionDemandUsdMicro,
                currency,
                usdToIdrRate,
                0,
              )}
            </p>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="dual-liquid-bps"
                className="text-xs font-medium text-ink-muted"
              >
                Liquid Reserve Share
              </label>
              <span className="font-mono text-xs font-semibold text-ink tabular-nums">
                {formatBps(BigInt(liquidShareBps))}
              </span>
            </div>
            <input
              id="dual-liquid-bps"
              type="range"
              min={0}
              max={10000}
              step={100}
              value={liquidShareBps}
              onChange={(e) => setLiquidShareBps(Number(e.target.value))}
              className="w-full accent-accent"
            />
            <p className="font-mono text-xs text-ink-subtle tabular-nums">
              Liquid Pool:{' '}
              {formatCurrencyFromUsdMicro(
                activeMetrics.liquidReserveUsdMicro,
                currency,
                usdToIdrRate,
                0,
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="submit"
              className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover"
            >
              {t(locale, 'saveDualScenario')}
            </button>
            <button
              type="button"
              onClick={handleResetScenario}
              className="rounded-lg border border-line px-3 py-2 text-xs font-medium text-ink-muted hover:bg-surface-subtle hover:text-ink"
            >
              Reset Inputs
            </button>
          </div>

          {notice && (
            <p
              className={`rounded-lg border px-3 py-2 text-xs ${
                notice.ok
                  ? 'border-nominal/30 bg-nominal-soft text-nominal'
                  : 'border-warning/40 bg-warning-soft text-warning'
              }`}
            >
              {notice.message}
            </p>
          )}

          {verifyMessage && (
            <p
              className={`rounded-lg border px-3 py-2 text-xs ${
                verifyMessage.valid
                  ? 'border-nominal/30 bg-nominal-soft text-ink'
                  : 'border-critical/40 bg-critical-soft text-critical'
              }`}
            >
              {verifyMessage.reason}
            </p>
          )}
        </form>

        {/* Isolation Breakdown Table */}
        <div className="overflow-hidden rounded-lg border border-line bg-surface lg:col-span-7">
          <div className="border-b border-line px-6 py-4">
            <h2 className="text-sm font-semibold text-ink">
              sPI vs mPI Strict Accounting Separation
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Integer micro-unit math (10^6 scale) ensures zero float drift and safe zero-division guards.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-surface-subtle text-ink-subtle">
                <tr>
                  <th className="px-6 py-3 font-medium">Metric</th>
                  <th className="px-6 py-3 text-right font-medium">
                    Raw BigInt (micro)
                  </th>
                  <th className="px-6 py-3 text-right font-medium">
                    Display ({currency})
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line font-mono tabular-nums">
                <tr>
                  <td className="px-6 py-3 font-sans text-ink">
                    sPI Closed-Loop Peg
                  </td>
                  <td className="px-6 py-3 text-right text-ink-muted">
                    {activeMetrics.spiPegUsdMicro.toString()}n
                  </td>
                  <td className="px-6 py-3 text-right text-ink">
                    {formatCurrencyFromUsdMicro(
                      activeMetrics.spiPegUsdMicro,
                      currency,
                      usdToIdrRate,
                      currency === 'IDR' ? 0 : 2,
                    )}
                  </td>
                </tr>
                <tr>
                  <td className="px-6 py-3 font-sans text-ink">
                    mPI Open-Market Ref
                  </td>
                  <td className="px-6 py-3 text-right text-ink-muted">
                    {activeMetrics.marketMpiUsdMicro.toString()}n
                  </td>
                  <td className="px-6 py-3 text-right text-ink">
                    {formatCurrencyFromUsdMicro(
                      activeMetrics.marketMpiUsdMicro,
                      currency,
                      usdToIdrRate,
                      currency === 'IDR' ? 0 : 4,
                    )}
                  </td>
                </tr>
                <tr>
                  <td className="px-6 py-3 font-sans text-ink">
                    Verified Reserves
                  </td>
                  <td className="px-6 py-3 text-right text-ink-muted">
                    {activeMetrics.verifiedReserveUsdMicro.toString()}n
                  </td>
                  <td className="px-6 py-3 text-right text-ink">
                    {formatCurrencyFromUsdMicro(
                      activeMetrics.verifiedReserveUsdMicro,
                      currency,
                      usdToIdrRate,
                      0,
                    )}
                  </td>
                </tr>
                <tr>
                  <td className="px-6 py-3 font-sans text-ink">
                    Liquid Reserves (Queue Buffer)
                  </td>
                  <td className="px-6 py-3 text-right text-ink-muted">
                    {activeMetrics.liquidReserveUsdMicro.toString()}n
                  </td>
                  <td className="px-6 py-3 text-right text-ink">
                    {formatCurrencyFromUsdMicro(
                      activeMetrics.liquidReserveUsdMicro,
                      currency,
                      usdToIdrRate,
                      0,
                    )}
                  </td>
                </tr>
                <tr>
                  <td className="px-6 py-3 font-sans text-ink">
                    Redemption Queue Liability
                  </td>
                  <td className="px-6 py-3 text-right text-ink-muted">
                    {activeMetrics.redemptionDemandUsdMicro.toString()}n
                  </td>
                  <td className="px-6 py-3 text-right text-ink">
                    {formatCurrencyFromUsdMicro(
                      activeMetrics.redemptionDemandUsdMicro,
                      currency,
                      usdToIdrRate,
                      0,
                    )}
                  </td>
                </tr>
                <tr>
                  <td className="px-6 py-3 font-sans text-ink">
                    Total sPI Liability
                  </td>
                  <td className="px-6 py-3 text-right text-ink-muted">
                    {activeMetrics.liabilityUsdMicro.toString()}n
                  </td>
                  <td className="px-6 py-3 text-right text-ink">
                    {formatCurrencyFromUsdMicro(
                      activeMetrics.liabilityUsdMicro,
                      currency,
                      usdToIdrRate,
                      0,
                    )}
                  </td>
                </tr>
                <tr>
                  <td className="px-6 py-3 font-sans text-ink">
                    Unbacked Liquidity Gap
                  </td>
                  <td className="px-6 py-3 text-right text-ink-muted">
                    {activeMetrics.liquidityGapUsdMicro.toString()}n
                  </td>
                  <td
                    className={`px-6 py-3 text-right font-semibold ${
                      activeMetrics.liquidityGapUsdMicro > 0n
                        ? 'text-critical'
                        : 'text-nominal'
                    }`}
                  >
                    {formatCurrencyFromUsdMicro(
                      activeMetrics.liquidityGapUsdMicro,
                      currency,
                      usdToIdrRate,
                      0,
                    )}
                  </td>
                </tr>
                <tr>
                  <td className="px-6 py-3 font-sans text-ink">
                    FX Anchor (1 USD)
                  </td>
                  <td className="px-6 py-3 text-right text-ink-muted">
                    {activeMetrics.usdToIdrRate.toString()}n (×{MICRO_SCALE.toString()})
                  </td>
                  <td className="px-6 py-3 text-right text-ink">
                    Rp {activeMetrics.usdToIdrRate.toLocaleString('id-ID')}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
