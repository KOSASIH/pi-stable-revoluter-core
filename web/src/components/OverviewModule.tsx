import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  ReferenceLine,
  Tooltip,
} from 'recharts';
import { ArrowRight } from 'lucide-react';
import {
  PEG_USD_MICRO,
  computeCollateralRatioBps,
  computeLiabilityUsdMicro,
  computePegDeltaBps,
  computeReserveSummary,
  formatBps,
  formatCompactCurrencyFromUsdMicro,
  formatCurrencyFromUsdMicro,
  formatMicro,
  parseIntegerToBigInt,
  toBigIntSafe,
} from '../lib/microMath';
import { t } from '../lib/i18n';
import type { ModuleId, ProtocolState } from '../types/protocol';

interface OverviewModuleProps {
  state: ProtocolState;
  onNavigate: (module: ModuleId) => void;
}

export function OverviewModule({ state, onNavigate }: OverviewModuleProps) {
  const { locale, currency } = state.settings;
  const fxRate = parseIntegerToBigInt(state.settings.usdToIdrRate, 16_000n);

  const supplyPiMicro = toBigIntSafe(state.circulatingSupplyPiMicro);
  const marketPriceUsdMicro = toBigIntSafe(state.marketPriceUsdMicro);
  const pegDeltaBps = computePegDeltaBps(marketPriceUsdMicro, PEG_USD_MICRO);
  const absDeltaBps = pegDeltaBps < 0n ? -pegDeltaBps : pegDeltaBps;
  const deadbandBps = BigInt(state.settings.deadbandBps);

  const reserveSummary = computeReserveSummary(state.reserves);
  const liabilityUsdMicro = computeLiabilityUsdMicro(supplyPiMicro, PEG_USD_MICRO);
  const collateralRatioBps = computeCollateralRatioBps(
    reserveSummary.totalReserveUsdMicro,
    liabilityUsdMicro,
  );

  let supplyStatusLabel = t(locale, 'statusNeutral');
  let supplyStatusClass = 'text-nominal';
  if (absDeltaBps > deadbandBps) {
    if (pegDeltaBps > 0n) {
      supplyStatusLabel = t(locale, 'statusExpansion');
      supplyStatusClass = 'text-accent';
    } else {
      supplyStatusLabel = t(locale, 'statusContraction');
      supplyStatusClass = 'text-warning';
    }
  }

  let healthLabel = t(locale, 'healthNominal');
  let healthClass = 'text-nominal';
  if (collateralRatioBps < 10_000n) {
    healthLabel = t(locale, 'healthCritical');
    healthClass = 'text-critical';
  } else if (reserveSummary.breachCount > 0 || collateralRatioBps < 10_500n) {
    healthLabel = t(locale, 'healthWarning');
    healthClass = 'text-warning';
  }

  // Convert BigInt micro values to bounded chart coordinates for Recharts rendering only
  const chartData = state.pegHistory.map((pt) => {
    const priceUsd = Number(toBigIntSafe(pt.marketPriceUsdMicro)) / 1_000_000;
    return {
      label: pt.label,
      priceUsd,
      deltaBps: Number(computePegDeltaBps(toBigIntSafe(pt.marketPriceUsdMicro))) / 100,
    };
  });
  const targetPegNumber = Number(PEG_USD_MICRO) / 1_000_000;

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {t(locale, 'overviewTitle')}
          </h1>
          <p className="max-w-2xl text-sm text-ink-muted">
            {t(locale, 'overviewSubtitle')}
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-ink-subtle">
          <span>{t(locale, 'simulatedTag')}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            1 USD = {fxRate.toString()} IDR
          </span>
        </div>
      </div>

      {/* Primary KPI Grid — flat hairline surface, zero nested cards */}
      <div className="grid grid-cols-1 divide-y divide-line rounded-lg border border-line bg-surface sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
        <div className="p-5">
          <p className="text-xs font-medium text-ink-subtle">
            {t(locale, 'targetPeg')}
          </p>
          <p className="mt-2 font-mono text-xl font-semibold tabular-nums text-ink">
            {formatCurrencyFromUsdMicro(PEG_USD_MICRO, currency, fxRate, currency === 'IDR' ? 0 : 2)}
          </p>
          <p className="mt-1 font-mono text-xs tabular-nums text-ink-subtle">
            {PEG_USD_MICRO.toString()} micro-USD
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-ink-subtle">
            {t(locale, 'marketPrice')}
          </p>
          <p className="mt-2 font-mono text-xl font-semibold tabular-nums text-ink">
            {formatCurrencyFromUsdMicro(marketPriceUsdMicro, currency, fxRate, currency === 'IDR' ? 0 : 2)}
          </p>
          <p
            className={`mt-1 font-mono text-xs font-medium tabular-nums ${
              absDeltaBps <= deadbandBps
                ? 'text-nominal'
                : pegDeltaBps > 0n
                  ? 'text-accent'
                  : 'text-warning'
            }`}
          >
            {t(locale, 'pegDelta')}: {formatBps(pegDeltaBps, true)}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-ink-subtle">
            {t(locale, 'collateralRatio')}
          </p>
          <p className="mt-2 font-mono text-xl font-semibold tabular-nums text-ink">
            {formatBps(collateralRatioBps)}
          </p>
          <p className={`mt-1 text-xs font-medium ${healthClass}`}>
            {healthLabel}
            {reserveSummary.breachCount > 0
              ? ` · ${reserveSummary.breachCount} limit breach`
              : ''}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-ink-subtle">
            {t(locale, 'circulatingSupply')}
          </p>
          <p className="mt-2 font-mono text-xl font-semibold tabular-nums text-ink">
            {formatMicro(supplyPiMicro, 2)} Pi
          </p>
          <p className={`mt-1 text-xs font-medium ${supplyStatusClass}`}>
            {supplyStatusLabel}
          </p>
        </div>
      </div>

      {/* Main Split: Peg Chart + Protocol Parameter Summary */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <section className="rounded-lg border border-line bg-surface p-5 lg:col-span-2">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-ink">
                {t(locale, 'pegHistoryHeading')}
              </h2>
              <p className="text-xs text-ink-subtle">
                USD reference scale · Dashed rule marks $314,159 target peg
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('simulator')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:text-accent-hover whitespace-nowrap shrink-0"
            >
              {t(locale, 'navSimulator')}
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={chartData}
                margin={{ top: 10, right: 16, left: 8, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="pegFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#1d4ed8" stopOpacity={0.14} />
                    <stop offset="95%" stopColor="#1d4ed8" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: '#64748b', fontSize: 12 }}
                  axisLine={{ stroke: '#e2e8f0' }}
                  tickLine={false}
                />
                <YAxis
                  domain={['auto', 'auto']}
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v: number) => `$${Math.round(v).toLocaleString('en-US')}`}
                  width={82}
                />
                <Tooltip
                  formatter={(value: number) => [
                    `$${value.toLocaleString('en-US', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}`,
                    'Simulated Price',
                  ]}
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12px',
                  }}
                />
                <ReferenceLine
                  y={targetPegNumber}
                  stroke="#0f172a"
                  strokeDasharray="4 4"
                  strokeWidth={1.25}
                />
                <Area
                  type="monotone"
                  dataKey="priceUsd"
                  stroke="#1d4ed8"
                  strokeWidth={2}
                  fill="url(#pegFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="flex flex-col justify-between rounded-lg border border-line bg-surface p-5">
          <div>
            <h2 className="text-base font-semibold text-ink">
              {t(locale, 'protocolParamsHeading')}
            </h2>
            <dl className="mt-4 divide-y divide-line text-sm">
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-ink-muted">{t(locale, 'totalReserves')}</dt>
                <dd className="font-mono font-medium tabular-nums text-ink">
                  {formatCompactCurrencyFromUsdMicro(
                    reserveSummary.totalReserveUsdMicro,
                    currency,
                    fxRate,
                  )}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-ink-muted">Liabilities at Peg</dt>
                <dd className="font-mono font-medium tabular-nums text-ink">
                  {formatCompactCurrencyFromUsdMicro(
                    liabilityUsdMicro,
                    currency,
                    fxRate,
                  )}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-ink-muted">{t(locale, 'deadbandLabel')}</dt>
                <dd className="font-mono font-medium tabular-nums text-ink">
                  ±{formatBps(deadbandBps)}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-ink-muted">{t(locale, 'adjFactorLabel')}</dt>
                <dd className="font-mono font-medium tabular-nums text-ink">
                  {formatBps(BigInt(state.settings.adjustmentFactorBps))}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-ink-muted">{t(locale, 'quorumLabel')}</dt>
                <dd className="font-mono font-medium tabular-nums text-ink">
                  {formatBps(BigInt(state.settings.quorumBps))}
                </dd>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-ink-muted">Reserve Basket Assets</dt>
                <dd className="font-mono font-medium tabular-nums text-ink">
                  {state.reserves.length}
                </dd>
              </div>
            </dl>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('reserves')}
            className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-line px-4 py-2 text-xs font-semibold text-ink transition-colors hover:bg-surface-subtle whitespace-nowrap"
          >
            {t(locale, 'navReserves')}
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </section>
      </div>
    </div>
  );
}
