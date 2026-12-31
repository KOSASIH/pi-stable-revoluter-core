import { useState, type FormEvent } from 'react';
import { ArrowLeftRight, ShieldAlert, CheckCircle2, ArrowRight } from 'lucide-react';
import {
  BRIDGE_LANES,
  advanceMessageStage,
  checkBridgeConservation,
  executeSimulatedBridgeTransfer,
  type BridgeDirection,
  type BridgeLaneId,
  type BridgeState,
} from '../lib/bridgeSim';
import { formatMicro, parseDecimalToMicro } from '../lib/microMath';
import { t } from '../lib/i18n';
import type { Locale } from '../types/protocol';

interface BridgeSimulatorProps {
  locale: Locale;
  bridge: BridgeState;
  onUpdateBridge: (next: BridgeState) => void;
}

export function BridgeSimulator({
  locale,
  bridge,
  onUpdateBridge,
}: BridgeSimulatorProps) {
  const [direction, setDirection] = useState<BridgeDirection>('lock_and_mint');
  const [sourceLane, setSourceLane] = useState<BridgeLaneId>('Pi-Native-Sim');
  const [destLane, setDestLane] = useState<BridgeLaneId>('Ethereum-Sim');
  const [amountInput, setAmountInput] = useState('15');
  const [feedback, setFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  const conservation = checkBridgeConservation(bridge);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    let amountPiMicro: bigint;
    try {
      amountPiMicro = parseDecimalToMicro(amountInput);
    } catch {
      setFeedback({ ok: false, message: 'Enter a valid Pi amount (up to 6 decimals).' });
      return;
    }

    const res = executeSimulatedBridgeTransfer(bridge, {
      direction,
      sourceLane,
      destLane,
      amountPiMicro,
    });
    onUpdateBridge(res.nextState);
    if (res.accepted) {
      setFeedback({
        ok: true,
        message: `Message ${res.message.nonce} queued (${direction.replaceAll('_', ' ')}) — conservation invariant verified.`,
      });
    } else {
      setFeedback({
        ok: false,
        message: res.error || 'Transfer rejected.',
      });
    }
  };

  const handleReplayAttack = () => {
    const lastProcessed =
      bridge.processedNonces[bridge.processedNonces.length - 1] ?? 'PI-SIM-0001';
    const res = executeSimulatedBridgeTransfer(bridge, {
      direction: 'lock_and_mint',
      sourceLane: 'Pi-Native-Sim',
      destLane: 'Ethereum-Sim',
      amountPiMicro: 10_000_000n,
      nonce: lastProcessed,
    });
    onUpdateBridge(res.nextState);
    setFeedback({
      ok: false,
      message: res.error || 'Replay attack blocked.',
    });
  };

  const stageClass = (stage: string) => {
    if (stage === 'FINALIZED') return 'text-nominal';
    if (stage === 'ATTESTED') return 'text-accent';
    if (stage === 'REJECTED') return 'text-critical';
    return 'text-warning';
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {t(locale, 'bridgeTitle')}
          </h1>
          <p className="max-w-2xl text-sm text-ink-muted">
            {t(locale, 'bridgeSubtitle')}
          </p>
        </div>
        <span className="text-xs font-semibold text-warning">
          SIMULATION / SANDBOX · No live CCIP
        </span>
      </div>

      {/* Supply Conservation Invariant Strip */}
      <div className="grid grid-cols-1 divide-y divide-line rounded-lg border border-line bg-surface sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
        <div className="p-5">
          <p className="text-xs text-ink-subtle">Source Locked (Origin Vault)</p>
          <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-ink">
            {formatMicro(conservation.sourceLocked, 4)} Pi
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-ink-subtle">Dest Minted (Wrapped Supply)</p>
          <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-ink">
            {formatMicro(conservation.destMinted, 4)} Pi
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-ink-subtle">Total Bridged Supply (L + M)</p>
          <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-ink">
            {formatMicro(conservation.totalBridgedSupply, 4)} Pi
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-ink-subtle">Conservation Invariant</p>
          <p
            className={`mt-1.5 inline-flex items-center gap-1.5 text-sm font-semibold ${
              conservation.valid ? 'text-nominal' : 'text-critical'
            }`}
          >
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            {conservation.valid ? 'BALANCED (Δ = 0)' : `VIOLATION (${conservation.delta.toString()})`}
          </p>
          <p className="mt-0.5 font-mono text-xs text-ink-subtle">
            sourceLocked + destMinted === total
          </p>
        </div>
      </div>

      {/* Lane Balances & Outflow Caps */}
      <div className="overflow-x-auto rounded-lg border border-line bg-surface">
        <table className="w-full min-w-[600px] border-collapse text-left text-sm">
          <thead className="border-b border-line bg-surface-subtle text-xs font-semibold text-ink-muted">
            <tr>
              <th className="px-4 py-3">Sandbox Lane</th>
              <th className="px-4 py-3 text-right">Lane Balance</th>
              <th className="px-4 py-3 text-right">Cumulative Outflow</th>
              <th className="px-4 py-3 text-right">Outflow Cap</th>
              <th className="px-4 py-3 text-right">Est. Finality</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line font-mono text-xs tabular-nums">
            {BRIDGE_LANES.map((lane) => {
              const bal = BigInt(bridge.laneBalancesPiMicro[lane.id] ?? '0');
              const outflow = BigInt(bridge.laneOutflowPiMicro[lane.id] ?? '0');
              const cap = BigInt(lane.outflowCapPiMicro);
              return (
                <tr key={lane.id} className="hover:bg-surface-subtle/50">
                  <td className="px-4 py-3 font-sans text-sm font-semibold text-ink">
                    {lane.label}
                  </td>
                  <td className="px-4 py-3 text-right text-ink">
                    {formatMicro(bal, 4)} Pi
                  </td>
                  <td className="px-4 py-3 text-right text-ink-muted">
                    {formatMicro(outflow, 4)} Pi
                  </td>
                  <td className="px-4 py-3 text-right text-ink-muted">
                    {formatMicro(cap, 2)} Pi
                  </td>
                  <td className="px-4 py-3 text-right text-ink-subtle">
                    ~{lane.estimatedFinalitySec}s
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Transfer Form + Replay Attack Test */}
      <form
        onSubmit={handleSubmit}
        className="rounded-lg border border-line bg-surface p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold text-ink">
            {t(locale, 'bridgeSubmitHeading')}
          </h2>
          <button
            type="button"
            onClick={handleReplayAttack}
            className="inline-flex items-center gap-1.5 rounded-lg border border-critical/30 px-3 py-1.5 text-xs font-semibold text-critical hover:bg-critical-soft whitespace-nowrap"
          >
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
            {t(locale, 'replayTestBtn')}
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label htmlFor="br-dir" className="block text-xs font-medium text-ink-muted">
              Operation
            </label>
            <select
              id="br-dir"
              value={direction}
              onChange={(e) => setDirection(e.target.value as BridgeDirection)}
              className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink"
            >
              <option value="lock_and_mint">Lock &amp; Mint</option>
              <option value="burn_and_release">Burn &amp; Release</option>
            </select>
          </div>
          <div>
            <label htmlFor="br-src" className="block text-xs font-medium text-ink-muted">
              Source Lane
            </label>
            <select
              id="br-src"
              value={sourceLane}
              onChange={(e) => setSourceLane(e.target.value as BridgeLaneId)}
              className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink"
            >
              {BRIDGE_LANES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="br-dst" className="block text-xs font-medium text-ink-muted">
              Destination Lane
            </label>
            <select
              id="br-dst"
              value={destLane}
              onChange={(e) => setDestLane(e.target.value as BridgeLaneId)}
              className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink"
            >
              {BRIDGE_LANES.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="br-amt" className="block text-xs font-medium text-ink-muted">
              Amount (Pi)
            </label>
            <input
              id="br-amt"
              type="text"
              inputMode="decimal"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 font-mono text-sm tabular-nums text-ink"
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover whitespace-nowrap"
            >
              <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
              Simulate
            </button>
          </div>
        </div>

        {feedback && (
          <p
            className={`mt-3 rounded-md border px-3 py-2 text-xs font-medium ${
              feedback.ok
                ? 'border-nominal/30 bg-nominal-soft text-nominal'
                : 'border-critical/30 bg-critical-soft text-critical'
            }`}
          >
            {feedback.message}
          </p>
        )}
      </form>

      {/* Message Finality Queue */}
      <div className="overflow-x-auto rounded-lg border border-line bg-surface">
        <table className="w-full min-w-[700px] border-collapse text-left text-sm">
          <thead className="border-b border-line bg-surface-subtle text-xs font-semibold text-ink-muted">
            <tr>
              <th className="px-4 py-3">Nonce</th>
              <th className="px-4 py-3">Route</th>
              <th className="px-4 py-3 text-right">Amount</th>
              <th className="px-4 py-3">Finality Stage</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {bridge.messages.map((msg) => (
              <tr key={msg.id} className="hover:bg-surface-subtle/50">
                <td className="px-4 py-3 font-mono text-xs font-semibold text-ink">
                  {msg.nonce}
                </td>
                <td className="px-4 py-3 text-xs text-ink">
                  <span>{msg.sourceLane}</span>
                  <ArrowRight className="mx-1.5 inline h-3 w-3 text-ink-subtle" aria-hidden="true" />
                  <span>{msg.destLane}</span>
                  <p className="text-[11px] text-ink-subtle">
                    {msg.direction === 'lock_and_mint'
                      ? 'Lock & Mint'
                      : 'Burn & Release'}
                    {msg.rejectionReason ? ` · ${msg.rejectionReason}` : ''}
                  </p>
                </td>
                <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-ink">
                  {formatMicro(BigInt(msg.amountPiMicro), 4)} Pi
                </td>
                <td className={`px-4 py-3 font-mono text-xs font-semibold ${stageClass(msg.stage)}`}>
                  {msg.stage}
                </td>
                <td className="px-4 py-3 text-right">
                  {msg.stage === 'QUEUED' || msg.stage === 'ATTESTED' ? (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateBridge(advanceMessageStage(bridge, msg.id))
                      }
                      className="rounded border border-line px-2.5 py-1 text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap"
                    >
                      {msg.stage === 'QUEUED' ? 'Attest' : 'Finalize'}
                    </button>
                  ) : (
                    <span className="text-xs text-ink-subtle">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
