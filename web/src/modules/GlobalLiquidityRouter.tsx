import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  Globe2,
  Lock,
  Save,
  ShieldAlert,
} from 'lucide-react';
import {
  GLOBAL_ROUTING_BUNDLE_FORMAT,
  SUPPORTED_CORRIDOR_CURRENCIES,
  computeCorridorWaterfallRoute,
  createDefaultLiquidityTiers,
  createSimulatedQuoteLock,
  evaluateQuoteLockStatus,
  exportGlobalRoutingBundleV13,
  formatCorridorAmount,
  type CorridorCurrency,
  type FxRateOverrides,
  type SimulatedQuoteLock,
} from '../lib/globalRoutingEngine';
import { MICRO_SCALE, PEG_USD_MICRO, toBigIntSafe } from '../lib/microMath';
import { triggerJsonDownload } from '../lib/snapshot';
import { t } from '../lib/i18n';
import type { ProtocolState } from '../types/protocol';

interface GlobalLiquidityRouterProps {
  state: ProtocolState;
  auditorReadOnly: boolean;
  onSaveQuoteLock: (lock: SimulatedQuoteLock) => boolean;
  onSaveFxOverrides: (nextRates: FxRateOverrides) => boolean;
}

export function GlobalLiquidityRouter({
  state,
  auditorReadOnly,
  onSaveQuoteLock,
  onSaveFxOverrides,
}: GlobalLiquidityRouterProps) {
  const { locale } = state.settings;
  const [targetCurrency, setTargetCurrency] = useState<CorridorCurrency>('IDR');
  const [requestedSpiInput, setRequestedSpiInput] = useState('500');
  const [ttlInput, setTtlInput] = useState('60');
  const [fxDraft, setFxDraft] = useState<FxRateOverrides>(
    state.routing.fxRatesPerUsdMicro,
  );
  const [activeQuote, setActiveQuote] = useState<SimulatedQuoteLock | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const tiers = useMemo(() => createDefaultLiquidityTiers(), []);

  const requestedUsdMicro = useMemo(() => {
    const parsed = Number.parseFloat(requestedSpiInput.trim());
    if (!Number.isFinite(parsed) || parsed <= 0) return 0n;
    const microSpi = BigInt(Math.round(parsed * 1_000_000));
    return (microSpi * PEG_USD_MICRO) / MICRO_SCALE;
  }, [requestedSpiInput]);

  const route = useMemo(
    () =>
      computeCorridorWaterfallRoute({
        requestedUsdMicro,
        targetCurrency,
        fxRatesPerUsdMicro: state.routing.fxRatesPerUsdMicro,
        tiers,
      }),
    [requestedUsdMicro, targetCurrency, state.routing.fxRatesPerUsdMicro, tiers],
  );

  const oneSpiTarget = useMemo(() => {
    const rate = toBigIntSafe(state.routing.fxRatesPerUsdMicro[targetCurrency], MICRO_SCALE);
    return (PEG_USD_MICRO * rate) / MICRO_SCALE;
  }, [state.routing.fxRatesPerUsdMicro, targetCurrency]);

  const handlePreviewQuoteLock = async () => {
    setNotice(null);
    const ttl = Number.parseInt(ttlInput.trim(), 10);
    if (!Number.isInteger(ttl) || ttl < 5 || ttl > 3600) {
      setNotice({ ok: false, message: 'TTL must be between 5 and 3,600 seconds.' });
      return;
    }
    const lock = await createSimulatedQuoteLock({
      route,
      ttlSeconds: ttl,
    });
    setActiveQuote(lock);
    setNowMs(Date.now());
  };

  const handlePersistQuoteLock = () => {
    if (!activeQuote) return;
    const allowed = onSaveQuoteLock(activeQuote);
    if (allowed) {
      setNotice({
        ok: true,
        message: `Quote lock ${activeQuote.quoteId} saved under pistable_web_v13 (SIM-NON-LIVE).`,
      });
    } else {
      setNotice({
        ok: false,
        message:
          'Persisting quote locks is blocked in Auditor Read-Only mode. Route previews and JSON export stay active.',
      });
    }
  };

  const handleApplyFxOverrides = () => {
    setNotice(null);
    for (const c of SUPPORTED_CORRIDOR_CURRENCIES) {
      const val = toBigIntSafe(fxDraft[c]);
      if (val <= 0n) {
        setNotice({
          ok: false,
          message: `Invalid micro FX rate for ${c}. Enter a positive integer scaled by 10^6.`,
        });
        return;
      }
    }
    const allowed = onSaveFxOverrides(fxDraft);
    if (allowed) {
      setNotice({
        ok: true,
        message: 'Simulated FX rate overrides saved under pistable_web_v13.',
      });
    } else {
      setNotice({
        ok: false,
        message:
          'Saving FX rate overrides is blocked in Auditor Read-Only mode. Dry-run previews stay active.',
      });
    }
  };

  const handleExportBundle = async () => {
    const bundle = await exportGlobalRoutingBundleV13({
      state,
      requestedUsdMicro,
      targetCurrency,
      ttlSeconds: Number.parseInt(ttlInput.trim(), 10) || 120,
      latestEpochSealHash:
        state.epochSeals[state.epochSeals.length - 1]?.sealHash ?? 'genesis',
    });
    const stamp = bundle.generatedAt.slice(0, 10);
    triggerJsonDownload(
      `pistable-global-routing-bundle-v13-${stamp}.json`,
      JSON.stringify(bundle, null, 2),
    );
  };

  const activeStatus = activeQuote
    ? evaluateQuoteLockStatus(activeQuote, nowMs)
    : null;
  const activeRemainingSec = activeQuote
    ? Math.max(0, Math.ceil((activeQuote.expiresAtMs - nowMs) / 1000))
    : 0;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">
            {t(locale, 'routingTitle')}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {t(locale, 'routingSubtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handlePreviewQuoteLock()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover whitespace-nowrap"
          >
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            Generate Quote Lock
          </button>
          <button
            type="button"
            disabled={!activeQuote}
            onClick={handlePersistQuoteLock}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle disabled:opacity-50 whitespace-nowrap"
          >
            {auditorReadOnly ? (
              <Lock className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
            ) : (
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Save Quote
          </button>
          <button
            type="button"
            onClick={() => void handleExportBundle()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {t(locale, 'exportRoutingBundle')}
          </button>
        </div>
      </div>

      {/* Honest Simulation Notice */}
      <div className="flex items-start gap-2.5 rounded-lg border border-warning/40 bg-warning-soft px-4 py-3 text-xs text-ink">
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
        <p>
          <span className="font-semibold">settlementEnv: &ldquo;SIM-NON-LIVE&rdquo;</span>{' '}
          — All FX corridor routes, waterfall tier allocations, and quote locks are pure{' '}
          <span className="font-mono">BigInt</span> simulations inside browser memory. Not live
          interbank FX execution, regulatory licensing, or settlement.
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

      {/* Corridor Controls */}
      <div className="grid grid-cols-1 gap-4 rounded-lg border border-line bg-surface p-6 sm:grid-cols-3">
        <div className="space-y-1.5">
          <label htmlFor="route-currency" className="text-xs font-medium text-ink-muted">
            Target Corridor Currency
          </label>
          <select
            id="route-currency"
            value={targetCurrency}
            onChange={(e) => setTargetCurrency(e.target.value as CorridorCurrency)}
            className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
          >
            {SUPPORTED_CORRIDOR_CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="route-amount-spi" className="text-xs font-medium text-ink-muted">
            Requested Amount (sPI @ $314,159)
          </label>
          <input
            id="route-amount-spi"
            type="text"
            inputMode="decimal"
            value={requestedSpiInput}
            onChange={(e) => setRequestedSpiInput(e.target.value)}
            className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="route-ttl" className="text-xs font-medium text-ink-muted">
            Quote Lock TTL (seconds, 5–3,600)
          </label>
          <input
            id="route-ttl"
            type="text"
            inputMode="numeric"
            value={ttlInput}
            onChange={(e) => setTtlInput(e.target.value)}
            className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
          />
        </div>
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-line bg-surface p-5">
          <p className="text-xs font-medium text-ink-subtle">1 sPI Reference Value ({targetCurrency})</p>
          <p className="mt-2 font-mono text-lg font-semibold text-ink tabular-nums">
            {formatCorridorAmount(targetCurrency, oneSpiTarget)}
          </p>
          <p className="mt-1 font-mono text-xs text-ink-muted">
            rate micro: {state.routing.fxRatesPerUsdMicro[targetCurrency]}
          </p>
        </div>
        <div className="rounded-lg border border-line bg-surface p-5">
          <p className="text-xs font-medium text-ink-subtle">Waterfall Allocated ({targetCurrency})</p>
          <p className="mt-2 font-mono text-lg font-semibold text-ink tabular-nums">
            {formatCorridorAmount(targetCurrency, toBigIntSafe(route.totalAllocatedTargetMicro))}
          </p>
          <p className="mt-1 font-mono text-xs text-ink-muted">
            blended fee: {route.blendedFeeBps} bps
          </p>
        </div>
        <div className="rounded-lg border border-line bg-surface p-5">
          <p className="text-xs font-medium text-ink-subtle">Unallocated Depth Gap</p>
          <p
            className={`mt-2 font-mono text-lg font-semibold tabular-nums ${
              toBigIntSafe(route.unallocatedGapUsdMicro) > 0n ? 'text-critical' : 'text-nominal'
            }`}
          >
            {formatCorridorAmount(targetCurrency, toBigIntSafe(route.unallocatedGapTargetMicro))}
          </p>
          <p className="mt-1 flex items-center gap-1 font-mono text-xs text-ink-muted">
            <CheckCircle2 className="h-3.5 w-3.5 text-nominal" aria-hidden="true" />
            conservation: {String(route.conservationVerified)}
          </p>
        </div>
      </div>

      {/* Tier Waterfall Table */}
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <div className="flex items-center gap-2">
            <Globe2 className="h-4 w-4 text-accent" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">
              Shortest-Cost Liquidity Waterfall Tiers
            </h2>
          </div>
          <span className="font-mono text-xs text-ink-muted">{GLOBAL_ROUTING_BUNDLE_FORMAT}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-line bg-surface-subtle text-ink-subtle">
              <tr>
                <th className="px-6 py-3 font-medium">Tier</th>
                <th className="px-6 py-3 text-right font-medium">Spread (bps)</th>
                <th className="px-6 py-3 text-right font-medium">Available (USD)</th>
                <th className="px-6 py-3 text-right font-medium">Allocated (USD)</th>
                <th className="px-6 py-3 text-right font-medium">Allocated ({targetCurrency})</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line font-mono tabular-nums">
              {route.allocations.map((a) => (
                <tr key={a.tierId}>
                  <td className="px-6 py-3 font-sans font-medium text-ink">
                    {a.label}
                  </td>
                  <td className="px-6 py-3 text-right text-ink-muted">{a.feeBps}</td>
                  <td className="px-6 py-3 text-right text-ink-muted">
                    {formatCorridorAmount('USD', toBigIntSafe(a.availableUsdMicro))}
                  </td>
                  <td className="px-6 py-3 text-right font-semibold text-ink">
                    {formatCorridorAmount('USD', toBigIntSafe(a.allocatedUsdMicro))}
                  </td>
                  <td className="px-6 py-3 text-right font-semibold text-accent">
                    {formatCorridorAmount(targetCurrency, toBigIntSafe(a.allocatedTargetMicro))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Active Quote Lock Banner */}
      {activeQuote && (
        <div
          className={`rounded-lg border px-5 py-4 text-xs space-y-1.5 ${
            activeStatus === 'LOCKED'
              ? 'border-nominal/30 bg-nominal-soft'
              : activeStatus === 'EXPIRED'
                ? 'border-warning/40 bg-warning-soft'
                : 'border-critical/40 bg-critical-soft'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono font-semibold text-ink">
              {activeQuote.quoteId} · {activeStatus}
            </span>
            <span className="font-mono text-ink-muted">
              {activeStatus === 'LOCKED'
                ? `TTL remaining: ${activeRemainingSec}s`
                : `TTL: ${activeQuote.ttlSeconds}s`}
            </span>
          </div>
          <p className="font-mono text-ink-muted truncate">
            quoteDigest: {activeQuote.quoteDigest}
          </p>
        </div>
      )}

      {/* FX Rate Overrides */}
      <div className="rounded-lg border border-line bg-surface p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-ink">
              Simulated FX Rate Overrides (Micro-Units per 1 USD)
            </h2>
            <p className="text-xs text-ink-muted">
              Default IDR = 16,000,000,000 (1 USD = 16,000 IDR). Persisting overrides is blocked in Auditor Read-Only mode.
            </p>
          </div>
          <button
            type="button"
            onClick={handleApplyFxOverrides}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap"
          >
            {auditorReadOnly && <Lock className="h-3.5 w-3.5 text-warning" aria-hidden="true" />}
            Apply FX Overrides
          </button>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
          {SUPPORTED_CORRIDOR_CURRENCIES.map((c) => (
            <div key={c} className="space-y-1">
              <label htmlFor={`fx-${c}`} className="font-mono text-xs text-ink-muted">
                {c} per 1 USD (10^6)
              </label>
              <input
                id={`fx-${c}`}
                type="text"
                inputMode="numeric"
                value={fxDraft[c]}
                onChange={(e) =>
                  setFxDraft((prev) => ({ ...prev, [c]: e.target.value }))
                }
                className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
              />
            </div>
          ))}
        </div>
      </div>

      {/* Saved Quote Locks */}
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        <div className="border-b border-line px-6 py-4">
          <h2 className="text-sm font-semibold text-ink">
            Saved Simulated Quote Locks ({state.routing.quoteLocks.length})
          </h2>
        </div>
        {state.routing.quoteLocks.length === 0 ? (
          <p className="px-6 py-6 text-xs text-ink-muted">No saved quote locks yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-surface-subtle text-ink-subtle">
                <tr>
                  <th className="px-6 py-3 font-medium">Quote ID</th>
                  <th className="px-6 py-3 font-medium">Corridor</th>
                  <th className="px-6 py-3 text-right font-medium">Target Value</th>
                  <th className="px-6 py-3 text-right font-medium">Live Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line font-mono tabular-nums">
                {state.routing.quoteLocks.map((q) => {
                  const st = evaluateQuoteLockStatus(q, nowMs);
                  return (
                    <tr key={q.quoteId}>
                      <td className="px-6 py-3 font-semibold text-ink">{q.quoteId}</td>
                      <td className="px-6 py-3 text-ink-muted">{q.targetCurrency}</td>
                      <td className="px-6 py-3 text-right text-ink">
                        {formatCorridorAmount(q.targetCurrency, toBigIntSafe(q.expectedTargetMicro))}
                      </td>
                      <td className="px-6 py-3 text-right font-semibold">
                        <span
                          className={
                            st === 'LOCKED'
                              ? 'text-nominal'
                              : st === 'EXPIRED'
                                ? 'text-warning'
                                : 'text-critical'
                          }
                        >
                          {st}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
