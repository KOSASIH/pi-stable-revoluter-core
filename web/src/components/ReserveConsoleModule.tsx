import { useState, type FormEvent } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
} from 'recharts';
import { Plus, Trash2 } from 'lucide-react';
import {
  computeReserveSummary,
  formatBps,
  formatCurrencyFromUsdMicro,
  parseDecimalToMicro,
  parseIntegerToBigInt,
} from '../lib/microMath';
import { t } from '../lib/i18n';
import type { ProtocolState, ReserveAsset } from '../types/protocol';

interface ReserveConsoleModuleProps {
  state: ProtocolState;
  onAddReserve: (asset: ReserveAsset) => void;
  onRemoveReserve: (id: string) => void;
  onUpdateLimit: (id: string, limitBps: number) => void;
}

export function ReserveConsoleModule({
  state,
  onAddReserve,
  onRemoveReserve,
  onUpdateLimit,
}: ReserveConsoleModuleProps) {
  const { locale, currency } = state.settings;
  const fxRate = parseIntegerToBigInt(state.settings.usdToIdrRate, 16_000n);
  const summary = computeReserveSummary(state.reserves);

  const [symbol, setSymbol] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<ReserveAsset['category']>('treasury');
  const [valueUsd, setValueUsd] = useState('');
  const [targetPct, setTargetPct] = useState('10');
  const [limitPct, setLimitPct] = useState('25');
  const [formError, setFormError] = useState<string | null>(null);

  const chartData = summary.assets.map((a) => ({
    symbol: a.symbol,
    weightPct: Number(a.weightBps) / 100,
    limitPct: a.concentrationLimitBps / 100,
    overLimit: a.overLimit,
  }));

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const cleanSymbol = symbol.trim().toUpperCase();
    const cleanName = name.trim();
    if (!cleanSymbol || !cleanName) {
      setFormError('Symbol and asset name are required.');
      return;
    }
    try {
      const valueUsdMicro = parseDecimalToMicro(valueUsd);
      if (valueUsdMicro <= 0n) {
        setFormError('Valuation must be greater than zero.');
        return;
      }
      const targetWeightBps = Math.max(0, Math.min(10000, Math.round(Number(targetPct) * 100)));
      const concentrationLimitBps = Math.max(
        100,
        Math.min(10000, Math.round(Number(limitPct) * 100)),
      );
      onAddReserve({
        id: `${cleanSymbol.toLowerCase()}-${Date.now()}`,
        symbol: cleanSymbol,
        name: cleanName,
        category,
        valueUsdMicro: valueUsdMicro.toString(),
        targetWeightBps,
        concentrationLimitBps,
        lastAttestedAt: new Date().toISOString(),
        sourceLabel: 'Simulated manual entry',
      });
      setSymbol('');
      setName('');
      setValueUsd('');
    } catch {
      setFormError('Enter a valid USD valuation (digits and optional decimal).');
    }
  };

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
          {t(locale, 'reserveTitle')}
        </h1>
        <p className="max-w-2xl text-sm text-ink-muted">
          {t(locale, 'reserveSubtitle')}
        </p>
      </div>

      {/* Proof-of-Reserve Status Strip */}
      <div className="grid grid-cols-1 divide-y divide-line rounded-lg border border-line bg-surface md:grid-cols-3 md:divide-x md:divide-y-0">
        <div className="p-5">
          <p className="text-xs font-medium text-ink-subtle">
            {t(locale, 'totalReserves')}
          </p>
          <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-ink">
            {formatCurrencyFromUsdMicro(
              summary.totalReserveUsdMicro,
              currency,
              fxRate,
              0,
            )}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-ink-subtle">
            {t(locale, 'proofOfReserveLabel')}
          </p>
          <p className="mt-1.5 text-sm font-semibold text-warning">
            Simulated Attestation
          </p>
          <p className="mt-0.5 text-xs text-ink-muted">
            {t(locale, 'porSimulatedNotice')}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-ink-subtle">
            Concentration Checks
          </p>
          <p
            className={`mt-1.5 text-sm font-semibold ${
              summary.breachCount > 0 ? 'text-critical' : 'text-nominal'
            }`}
          >
            {summary.breachCount > 0
              ? `${summary.breachCount} ${t(locale, 'overLimitLabel')}`
              : t(locale, 'withinLimitLabel')}
          </p>
          <p className="mt-0.5 font-mono text-xs tabular-nums text-ink-subtle">
            Target sum: {formatBps(BigInt(summary.totalTargetWeightBps))}
          </p>
        </div>
      </div>

      {/* Basket Allocation Table + Chart */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="overflow-x-auto rounded-lg border border-line bg-surface lg:col-span-8">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead className="border-b border-line bg-surface-subtle text-xs font-semibold text-ink-muted">
              <tr>
                <th className="px-4 py-3">Asset</th>
                <th className="px-4 py-3 text-right">{t(locale, 'assetValueUsd')}</th>
                <th className="px-4 py-3 text-right">Weight</th>
                <th className="px-4 py-3 text-right">{t(locale, 'concentrationLimit')}</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {summary.assets.map((asset) => (
                <tr key={asset.id} className="hover:bg-surface-subtle/50">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-ink">{asset.symbol}</p>
                    <p className="text-xs text-ink-subtle">
                      {asset.name} · {asset.sourceLabel}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-ink">
                    {formatCurrencyFromUsdMicro(asset.valueBigInt, currency, fxRate, 0)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums text-ink">
                    {formatBps(asset.weightBps)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <input
                      type="number"
                      min={1}
                      max={100}
                      aria-label={`${asset.symbol} max weight percentage`}
                      value={Math.round(asset.concentrationLimitBps / 100)}
                      onChange={(e) => {
                        const pct = Number(e.target.value);
                        if (Number.isFinite(pct) && pct >= 1 && pct <= 100) {
                          onUpdateLimit(asset.id, Math.round(pct * 100));
                        }
                      }}
                      className="w-16 rounded border border-line bg-surface px-2 py-1 text-right font-mono text-xs tabular-nums text-ink"
                    />
                    <span className="ml-1 font-mono text-xs text-ink-subtle">%</span>
                  </td>
                  <td className="px-4 py-3 text-xs font-semibold">
                    <span
                      className={asset.overLimit ? 'text-critical' : 'text-nominal'}
                    >
                      {asset.overLimit
                        ? t(locale, 'overLimitLabel')
                        : t(locale, 'withinLimitLabel')}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => onRemoveReserve(asset.id)}
                      className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-ink-subtle hover:bg-critical-soft hover:text-critical"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      {t(locale, 'removeAsset')}
                    </button>
                  </td>
                </tr>
              ))}
              {summary.assets.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-8 text-center text-sm text-ink-subtle"
                  >
                    No reserve assets configured. Add an asset using the form.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="rounded-lg border border-line bg-surface p-5 lg:col-span-4">
          <h2 className="text-base font-semibold text-ink">Allocation (%)</h2>
          <p className="text-xs text-ink-subtle">
            Red bar indicates concentration limit breach
          </p>
          <div className="mt-4 h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                margin={{ top: 8, right: 8, left: -12, bottom: 0 }}
              >
                <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                <XAxis
                  dataKey="symbol"
                  tick={{ fill: '#475569', fontSize: 12 }}
                  axisLine={{ stroke: '#e2e8f0' }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v: number) => `${v}%`}
                />
                <Tooltip
                  formatter={(v: number) => [`${v.toFixed(2)}%`, 'Weight']}
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #e2e8f0',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="weightPct" radius={[4, 4, 0, 0]}>
                  {chartData.map((entry) => (
                    <Cell
                      key={entry.symbol}
                      fill={entry.overLimit ? '#b91c1c' : '#1d4ed8'}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Add Reserve Asset Form */}
      <form
        onSubmit={handleSubmit}
        className="rounded-lg border border-line bg-surface p-5"
      >
        <h2 className="text-base font-semibold text-ink">
          {t(locale, 'addReserveAsset')}
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
          <div>
            <label htmlFor="res-symbol" className="block text-xs font-medium text-ink-muted">
              {t(locale, 'assetSymbol')}
            </label>
            <input
              id="res-symbol"
              type="text"
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              placeholder="DAI"
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm text-ink"
            />
          </div>
          <div className="lg:col-span-2">
            <label htmlFor="res-name" className="block text-xs font-medium text-ink-muted">
              {t(locale, 'assetName')}
            </label>
            <input
              id="res-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Dai Stablecoin Liquidity"
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm text-ink"
            />
          </div>
          <div>
            <label htmlFor="res-cat" className="block text-xs font-medium text-ink-muted">
              {t(locale, 'assetCategory')}
            </label>
            <select
              id="res-cat"
              value={category}
              onChange={(e) =>
                setCategory(e.target.value as ReserveAsset['category'])
              }
              className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink"
            >
              <option value="treasury">Treasury</option>
              <option value="cash">Cash</option>
              <option value="commodity">Commodity</option>
              <option value="crypto">Crypto</option>
            </select>
          </div>
          <div>
            <label htmlFor="res-value" className="block text-xs font-medium text-ink-muted">
              {t(locale, 'assetValueUsd')}
            </label>
            <input
              id="res-value"
              type="text"
              inputMode="decimal"
              value={valueUsd}
              onChange={(e) => setValueUsd(e.target.value)}
              placeholder="25000000"
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 font-mono text-sm tabular-nums text-ink"
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label htmlFor="res-target" className="block text-xs font-medium text-ink-muted">
                {t(locale, 'targetWeight')}
              </label>
              <input
                id="res-target"
                type="number"
                min={0}
                max={100}
                value={targetPct}
                onChange={(e) => setTargetPct(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line px-2 py-2 font-mono text-sm tabular-nums text-ink"
              />
            </div>
            <div>
              <label htmlFor="res-limit" className="block text-xs font-medium text-ink-muted">
                {t(locale, 'concentrationLimit')}
              </label>
              <input
                id="res-limit"
                type="number"
                min={1}
                max={100}
                value={limitPct}
                onChange={(e) => setLimitPct(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line px-2 py-2 font-mono text-sm tabular-nums text-ink"
              />
            </div>
          </div>
        </div>
        {formError && <p className="mt-2 text-xs text-critical">{formError}</p>}
        <div className="mt-4">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-accent-hover"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {t(locale, 'addReserveAsset')}
          </button>
        </div>
      </form>
    </div>
  );
}
