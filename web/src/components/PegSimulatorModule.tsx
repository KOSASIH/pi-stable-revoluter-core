import { useMemo, useState } from 'react';
import {
  PEG_USD_MICRO,
  computeTotalReserveUsdMicro,
  formatBps,
  formatCurrencyFromUsdMicro,
  formatMicro,
  parseDecimalToMicro,
  parseIntegerToBigInt,
  simulatePegAdjustment,
  toBigIntSafe,
} from '../lib/microMath';
import { t } from '../lib/i18n';
import type { ProtocolState } from '../types/protocol';

interface PegSimulatorModuleProps {
  state: ProtocolState;
  onApplySimulation: (params: {
    newSupplyPiMicro: bigint;
    newMarketPriceUsdMicro: bigint;
    supplyDeltaPiMicro: bigint;
    reserveDeltaUsdMicro: bigint;
    action: 'mint' | 'burn' | 'hold';
  }) => void;
}

export function PegSimulatorModule({
  state,
  onApplySimulation,
}: PegSimulatorModuleProps) {
  const { locale, currency } = state.settings;
  const fxRate = parseIntegerToBigInt(state.settings.usdToIdrRate, 16_000n);

  const [demandShockBpsInput, setDemandShockBpsInput] = useState(350);
  const [reserveShockUsdInput, setReserveShockUsdInput] = useState('0');
  const [deadbandBpsInput, setDeadbandBpsInput] = useState(state.settings.deadbandBps);
  const [adjustmentFactorBpsInput, setAdjustmentFactorBpsInput] = useState(
    state.settings.adjustmentFactorBps,
  );
  const [appliedMessage, setAppliedMessage] = useState<string | null>(null);

  const currentSupplyPiMicro = toBigIntSafe(state.circulatingSupplyPiMicro);
  const currentMarketPriceUsdMicro = toBigIntSafe(state.marketPriceUsdMicro);
  const currentReserveUsdMicro = computeTotalReserveUsdMicro(state.reserves);

  const parsedReserveShock = useMemo(() => {
    try {
      return { value: parseDecimalToMicro(reserveShockUsdInput || '0'), error: null };
    } catch {
      return { value: 0n, error: 'Enter a valid numeric USD amount (e.g. 5000000 or -2500000).' };
    }
  }, [reserveShockUsdInput]);

  const simulation = useMemo(
    () =>
      simulatePegAdjustment({
        currentSupplyPiMicro,
        currentReserveUsdMicro,
        currentMarketPriceUsdMicro,
        demandShockBps: BigInt(demandShockBpsInput),
        reserveShockUsdMicro: parsedReserveShock.value,
        deadbandBps: BigInt(deadbandBpsInput),
        adjustmentFactorBps: BigInt(adjustmentFactorBpsInput),
        targetPegUsdMicro: PEG_USD_MICRO,
      }),
    [
      currentSupplyPiMicro,
      currentReserveUsdMicro,
      currentMarketPriceUsdMicro,
      demandShockBpsInput,
      parsedReserveShock.value,
      deadbandBpsInput,
      adjustmentFactorBpsInput,
    ],
  );

  const handleApply = () => {
    if (parsedReserveShock.error) return;
    onApplySimulation({
      newSupplyPiMicro: simulation.projectedSupplyPiMicro,
      newMarketPriceUsdMicro: simulation.postAdjustmentPriceUsdMicro,
      supplyDeltaPiMicro: simulation.supplyDeltaPiMicro,
      reserveDeltaUsdMicro: parsedReserveShock.value,
      action: simulation.action,
    });
    setAppliedMessage(t(locale, 'appliedNotice'));
    setTimeout(() => setAppliedMessage(null), 4000);
  };

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
          {t(locale, 'simulatorTitle')}
        </h1>
        <p className="max-w-2xl text-sm text-ink-muted">
          {t(locale, 'simulatorSubtitle')}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Controls */}
        <section className="space-y-5 rounded-lg border border-line bg-surface p-5 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between text-sm">
              <label htmlFor="demand-shock" className="font-medium text-ink">
                {t(locale, 'demandShockLabel')}
              </label>
              <span className="font-mono font-semibold tabular-nums text-accent">
                {formatBps(BigInt(demandShockBpsInput), true)}
              </span>
            </div>
            <input
              id="demand-shock"
              type="range"
              min={-2500}
              max={2500}
              step={25}
              value={demandShockBpsInput}
              onChange={(e) => setDemandShockBpsInput(Number(e.target.value))}
              className="mt-2 w-full"
            />
            <div className="mt-1 flex justify-between font-mono text-xs text-ink-subtle">
              <span>-25.00%</span>
              <span>0.00%</span>
              <span>+25.00%</span>
            </div>
          </div>

          <div>
            <label
              htmlFor="reserve-shock"
              className="block text-sm font-medium text-ink"
            >
              {t(locale, 'reserveShockLabel')} (USD)
            </label>
            <input
              id="reserve-shock"
              type="text"
              inputMode="decimal"
              value={reserveShockUsdInput}
              onChange={(e) => setReserveShockUsdInput(e.target.value)}
              placeholder="e.g. 5000000 or -2000000"
              className="mt-1.5 w-full rounded-lg border border-line bg-surface px-3 py-2 font-mono text-sm tabular-nums text-ink focus:border-accent"
            />
            {parsedReserveShock.error ? (
              <p className="mt-1 text-xs text-critical">{parsedReserveShock.error}</p>
            ) : (
              <p className="mt-1 text-xs text-ink-subtle">
                Applied proportionally to the first reserve basket asset when saved.
              </p>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between text-sm">
              <label htmlFor="deadband-slider" className="font-medium text-ink">
                {t(locale, 'deadbandLabel')}
              </label>
              <span className="font-mono font-medium tabular-nums text-ink">
                ±{formatBps(BigInt(deadbandBpsInput))}
              </span>
            </div>
            <input
              id="deadband-slider"
              type="range"
              min={0}
              max={500}
              step={10}
              value={deadbandBpsInput}
              onChange={(e) => setDeadbandBpsInput(Number(e.target.value))}
              className="mt-2 w-full"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-sm">
              <label htmlFor="factor-slider" className="font-medium text-ink">
                {t(locale, 'adjFactorLabel')}
              </label>
              <span className="font-mono font-medium tabular-nums text-ink">
                {formatBps(BigInt(adjustmentFactorBpsInput))}
              </span>
            </div>
            <input
              id="factor-slider"
              type="range"
              min={500}
              max={10000}
              step={250}
              value={adjustmentFactorBpsInput}
              onChange={(e) => setAdjustmentFactorBpsInput(Number(e.target.value))}
              className="mt-2 w-full"
            />
          </div>

          <div className="pt-2">
            <button
              type="button"
              disabled={Boolean(parsedReserveShock.error)}
              onClick={handleApply}
              className="w-full rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {t(locale, 'applySimulation')}
            </button>
            {appliedMessage && (
              <p className="mt-2 text-xs font-medium text-nominal">
                {appliedMessage}
              </p>
            )}
          </div>
        </section>

        {/* Deterministic Projection & Execution Steps */}
        <section className="space-y-6 lg:col-span-7">
          <div className="overflow-x-auto rounded-lg border border-line bg-surface">
            <table className="w-full min-w-[520px] border-collapse text-left text-sm">
              <thead className="border-b border-line bg-surface-subtle text-xs font-semibold text-ink-muted">
                <tr>
                  <th className="px-4 py-3">{t(locale, 'metricLabel')}</th>
                  <th className="px-4 py-3 text-right">{t(locale, 'beforeLabel')}</th>
                  <th className="px-4 py-3 text-right">{t(locale, 'afterLabel')}</th>
                  <th className="px-4 py-3 text-right">{t(locale, 'deltaLabel')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line font-mono text-xs tabular-nums">
                <tr>
                  <td className="px-4 py-3 font-sans text-sm font-medium text-ink">
                    Oracle Market Price
                  </td>
                  <td className="px-4 py-3 text-right text-ink-muted">
                    {formatCurrencyFromUsdMicro(
                      currentMarketPriceUsdMicro,
                      currency,
                      fxRate,
                      currency === 'IDR' ? 0 : 2,
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-ink">
                    {formatCurrencyFromUsdMicro(
                      simulation.postAdjustmentPriceUsdMicro,
                      currency,
                      fxRate,
                      currency === 'IDR' ? 0 : 2,
                    )}
                  </td>
                  <td className="px-4 py-3 text-right text-accent">
                    {formatBps(simulation.pegDeltaBps, true)} (shocked)
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-sans text-sm font-medium text-ink">
                    Circulating Supply
                  </td>
                  <td className="px-4 py-3 text-right text-ink-muted">
                    {formatMicro(currentSupplyPiMicro, 4)} Pi
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-ink">
                    {formatMicro(simulation.projectedSupplyPiMicro, 4)} Pi
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-semibold ${
                      simulation.action === 'mint'
                        ? 'text-accent'
                        : simulation.action === 'burn'
                          ? 'text-warning'
                          : 'text-ink-subtle'
                    }`}
                  >
                    {formatMicro(simulation.supplyDeltaPiMicro, 4, { signed: true })} Pi
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-sans text-sm font-medium text-ink">
                    Total Reserves
                  </td>
                  <td className="px-4 py-3 text-right text-ink-muted">
                    {formatCurrencyFromUsdMicro(
                      currentReserveUsdMicro,
                      currency,
                      fxRate,
                      0,
                    )}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold text-ink">
                    {formatCurrencyFromUsdMicro(
                      simulation.projectedReserveUsdMicro,
                      currency,
                      fxRate,
                      0,
                    )}
                  </td>
                  <td className="px-4 py-3 text-right text-ink-muted">
                    {parsedReserveShock.value >= 0n ? '+' : ''}
                    {formatCurrencyFromUsdMicro(
                      parsedReserveShock.value,
                      currency,
                      fxRate,
                      0,
                    )}
                  </td>
                </tr>
                <tr>
                  <td className="px-4 py-3 font-sans text-sm font-medium text-ink">
                    Collateralization Ratio
                  </td>
                  <td className="px-4 py-3 text-right text-ink-muted">
                    {formatBps(simulation.preCollateralRatioBps)}
                  </td>
                  <td
                    className={`px-4 py-3 text-right font-semibold ${
                      simulation.postCollateralRatioBps < 10_000n
                        ? 'text-critical'
                        : 'text-nominal'
                    }`}
                  >
                    {formatBps(simulation.postCollateralRatioBps)}
                  </td>
                  <td className="px-4 py-3 text-right text-ink-muted">
                    {formatBps(
                      simulation.postCollateralRatioBps -
                        simulation.preCollateralRatioBps,
                      true,
                    )}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="rounded-lg border border-line bg-surface p-5">
            <h2 className="text-base font-semibold text-ink">
              {t(locale, 'deterministicSteps')}
            </h2>
            <ol className="mt-3 divide-y divide-line">
              {simulation.steps.map((step) => (
                <li
                  key={step.key}
                  className="flex flex-col gap-1 py-2.5 text-sm sm:flex-row sm:items-center sm:justify-between"
                >
                  <span className="text-ink">
                    <span className="mr-2 font-mono text-xs text-ink-subtle">
                      0{step.stepNumber}.
                    </span>
                    {step.summary}
                  </span>
                  <span className="font-mono text-xs font-semibold tabular-nums text-ink">
                    {step.valueDisplay}
                  </span>
                </li>
              ))}
            </ol>
            {simulation.reserveShortfallUsdMicro > 0n && (
              <p className="mt-3 rounded-md border border-critical/25 bg-critical-soft px-3 py-2 text-xs font-medium text-critical">
                Collateral shortfall to restore 100.00% floor:{' '}
                {formatCurrencyFromUsdMicro(
                  simulation.reserveShortfallUsdMicro,
                  currency,
                  fxRate,
                  0,
                )}
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
