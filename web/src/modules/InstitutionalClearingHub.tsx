import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Download,
  Lock,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  CLEARING_PARTICIPANTS,
  JURISDICTION_TAGS,
  createDefaultClearingInstructions,
  executeAtomicDvpBatch,
  exportClearingBundleV10,
  generateIso20022Messages,
  verifyClearingBundleV10,
  type ClearingInstruction,
  type ClearingState,
  type Iso20022SimulatedMessage,
  type ParticipantId,
} from '../lib/clearingEngine';
import {
  DEFAULT_USD_TO_IDR_RATE,
  MICRO_SCALE,
  formatBps,
  formatCurrencyFromUsdMicro,
  formatMicro,
  toBigIntSafe,
} from '../lib/microMath';
import type { LedgerLine } from '../lib/ledgerChain';
import { triggerJsonDownload } from '../lib/snapshot';
import { t } from '../lib/i18n';
import type { ProtocolState } from '../types/protocol';

interface InstitutionalClearingHubProps {
  state: ProtocolState;
  auditorReadOnly: boolean;
  onCommitClearingBatch: (params: {
    nextClearing: ClearingState;
    journalLines: LedgerLine[];
    batchId: string;
  }) => boolean;
}

export function InstitutionalClearingHub({
  state,
  auditorReadOnly,
  onCommitClearingBatch,
}: InstitutionalClearingHubProps) {
  const { locale, currency } = state.settings;
  const usdToIdrRate = toBigIntSafe(
    state.settings.usdToIdrRate,
    DEFAULT_USD_TO_IDR_RATE,
  );
  const latestEpochSealHash =
    state.epochSeals.length > 0
      ? state.epochSeals[state.epochSeals.length - 1].sealHash
      : 'genesis';

  const [instructions, setInstructions] = useState<ClearingInstruction[]>(() =>
    createDefaultClearingInstructions(),
  );
  const [senderSpi, setSenderSpi] =
    useState<ParticipantId>('PARTICIPANT_ALPHA');
  const [receiverSpi, setReceiverSpi] =
    useState<ParticipantId>('PARTICIPANT_BETA');
  const [spiAmount, setSpiAmount] = useState('5');
  const [isoPreview, setIsoPreview] = useState<
    Iso20022SimulatedMessage[] | null
  >(null);
  const [activeMsgTab, setActiveMsgTab] = useState<
    'pacs.008' | 'pacs.009' | 'camt.053'
  >('pacs.008');
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(
    null,
  );

  const batchId = `CLR-BATCH-${String(state.clearing.nextBatchSeq).padStart(4, '0')}`;

  const previewDvp = useMemo(
    () =>
      executeAtomicDvpBatch({
        balances: state.clearing.balances,
        instructions,
        usdToIdrRate,
      }),
    [state.clearing.balances, instructions, usdToIdrRate],
  );

  const handleAddInstruction = () => {
    setNotice(null);
    const trimmed = spiAmount.trim();
    if (!/^\d+$/.test(trimmed) || BigInt(trimmed) <= 0n) {
      setNotice({
        ok: false,
        message: 'Enter a positive integer sPI amount to queue an instruction.',
      });
      return;
    }
    if (senderSpi === receiverSpi) {
      setNotice({
        ok: false,
        message: 'Sender and receiver participants must differ.',
      });
      return;
    }
    const nextId = `CLR-${String(instructions.length + 1).padStart(3, '0')}`;
    setInstructions((prev) => [
      ...prev,
      {
        id: nextId,
        senderSpi,
        receiverSpi,
        spiAmountMicro: (BigInt(trimmed) * MICRO_SCALE).toString(),
      },
    ]);
    setIsoPreview(null);
  };

  const handleRemoveInstruction = (id: string) => {
    setInstructions((prev) => prev.filter((item) => item.id !== id));
    setIsoPreview(null);
  };

  const handleLoadRollbackPreset = () => {
    setInstructions([
      ...createDefaultClearingInstructions(),
      {
        id: 'CLR-OVERDRAFT',
        senderSpi: 'PARTICIPANT_GAMMA',
        receiverSpi: 'RESERVE_DESK',
        spiAmountMicro: (500n * MICRO_SCALE).toString(),
      },
    ]);
    setIsoPreview(null);
    setNotice({
      ok: false,
      message:
        'Loaded underfunded DvP preset (500 sPI from PARTICIPANT_GAMMA) — preview shows atomic ROLLED_BACK with zero balance delta.',
    });
  };

  const handleResetInstructions = () => {
    setInstructions(createDefaultClearingInstructions());
    setIsoPreview(null);
    setNotice(null);
  };

  const handlePreviewIsoMessages = async () => {
    const msgs = await generateIso20022Messages({
      batchId,
      dvp: previewDvp,
      currency,
      usdToIdrRate,
      createdAt: new Date().toISOString(),
    });
    setIsoPreview(msgs);
  };

  const handleCommitBatch = async () => {
    setNotice(null);
    const bundle = await exportClearingBundleV10({
      batchId,
      dvp: previewDvp,
      currency,
      usdToIdrRate,
      latestEpochSealHash,
    });
    const nextBalances =
      previewDvp.status === 'SETTLED'
        ? previewDvp.nextBalances
        : state.clearing.balances;
    const nextClearing: ClearingState = {
      balances: nextBalances,
      batches: [
        {
          id: batchId,
          settledAt: bundle.generatedAt,
          status: previewDvp.status,
          reason: previewDvp.reason,
          instructionCount: instructions.length,
          grossVolumeUsdMicro: previewDvp.netting.grossVolumeUsdMicro.toString(),
          liquiditySavingsBps: previewDvp.netting.liquiditySavingsBps.toString(),
          bundleDigest: bundle.bundleDigest,
        },
        ...state.clearing.batches,
      ].slice(0, 20),
      nextBatchSeq: state.clearing.nextBatchSeq + 1,
    };

    const allowed = onCommitClearingBatch({
      nextClearing,
      journalLines:
        previewDvp.status === 'SETTLED' ? previewDvp.journalLines : [],
      batchId,
    });
    if (allowed) {
      setIsoPreview(bundle.iso20022Messages);
      setNotice({
        ok: previewDvp.status === 'SETTLED',
        message:
          previewDvp.status === 'SETTLED'
            ? `${batchId} committed atomically (SETTLED) with balanced double-entry journal postings.`
            : `${batchId} recorded as ROLLED_BACK — zero participant balances were modified.`,
      });
    } else {
      setNotice({
        ok: false,
        message:
          'Committing clearing batches is blocked in Auditor Read-Only mode. Netting previews and evidence exports remain available.',
      });
    }
  };

  const handleExportEvidencePack = async () => {
    const bundle = await exportClearingBundleV10({
      batchId,
      dvp: previewDvp,
      currency,
      usdToIdrRate,
      latestEpochSealHash,
    });
    const check = await verifyClearingBundleV10(bundle);
    setIsoPreview(bundle.iso20022Messages);
    setNotice({ ok: check.valid, message: check.reason });
    triggerJsonDownload(
      `pistable-clearing-bundle-v10-${batchId.toLowerCase()}.json`,
      JSON.stringify(bundle, null, 2),
    );
  };

  const activeMessage = isoPreview?.find((m) => m.msgType === activeMsgTab);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">
            {t(locale, 'clearingTitle')}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {t(locale, 'clearingSubtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handlePreviewIsoMessages()}
            className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap"
          >
            Preview ISO 20022
          </button>
          <button
            type="button"
            onClick={() => void handleCommitBatch()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover whitespace-nowrap"
          >
            {auditorReadOnly ? (
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            {t(locale, 'commitClearingBtn')}
          </button>
          <button
            type="button"
            onClick={() => void handleExportEvidencePack()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {t(locale, 'exportClearingBundle')}
          </button>
        </div>
      </div>

      {/* Explicit SIM-NON-LIVE Banner */}
      <div
        className={`flex flex-col gap-2 rounded-lg border px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between ${
          previewDvp.status === 'SETTLED'
            ? 'border-nominal/30 bg-nominal-soft'
            : 'border-warning/40 bg-warning-soft'
        }`}
      >
        <div className="flex items-start gap-2">
          {previewDvp.status === 'SETTLED' ? (
            <CheckCircle2
              className="mt-0.5 h-4 w-4 shrink-0 text-nominal"
              aria-hidden="true"
            />
          ) : (
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-warning"
              aria-hidden="true"
            />
          )}
          <div>
            <p className="font-semibold text-ink">
              Atomic DvP Preview: {previewDvp.status} · settlementEnv = SIM-NON-LIVE
            </p>
            <p className="mt-0.5 text-ink-muted">{previewDvp.reason}</p>
          </div>
        </div>
        <span className="font-mono text-xs text-ink-muted whitespace-nowrap">
          {JURISDICTION_TAGS.join(' · ')}
        </span>
      </div>

      {notice && (
        <div
          className={`flex items-start gap-2 rounded-lg border px-4 py-2.5 text-xs ${
            notice.ok
              ? 'border-nominal/30 bg-nominal-soft text-nominal'
              : 'border-warning/40 bg-warning-soft text-warning'
          }`}
        >
          {notice.ok ? (
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          ) : (
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          )}
          <span>{notice.message}</span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-lg border border-line bg-surface p-5">
          <p className="text-xs font-medium text-ink-subtle">
            Bilateral Gross Volume
          </p>
          <p className="mt-2 font-mono text-xl font-semibold text-ink tabular-nums">
            {formatCurrencyFromUsdMicro(
              previewDvp.netting.grossVolumeUsdMicro,
              currency,
              usdToIdrRate,
              0,
            )}
          </p>
          <p className="mt-1 font-mono text-xs text-ink-muted tabular-nums">
            {formatMicro(previewDvp.netting.grossVolumeSpiMicro, 2)} sPI ·{' '}
            {previewDvp.netting.grossInstructionCount} instr.
          </p>
        </div>
        <div className="rounded-lg border border-line bg-surface p-5">
          <p className="text-xs font-medium text-ink-subtle">
            Multilateral Net Liquidity Needed
          </p>
          <p className="mt-2 font-mono text-xl font-semibold text-ink tabular-nums">
            {formatCurrencyFromUsdMicro(
              previewDvp.netting.netLiquidityRequiredUsdMicro,
              currency,
              usdToIdrRate,
              0,
            )}
          </p>
          <p className="mt-1 font-mono text-xs text-ink-muted tabular-nums">
            {formatMicro(previewDvp.netting.netLiquidityRequiredSpiMicro, 2)} sPI net
          </p>
        </div>
        <div className="rounded-lg border border-line bg-surface p-5">
          <p className="text-xs font-medium text-ink-subtle">
            Liquidity Savings Ratio
          </p>
          <p className="mt-2 font-mono text-xl font-semibold text-nominal tabular-nums">
            {formatBps(previewDvp.netting.liquiditySavingsBps)}
          </p>
          <p className="mt-1 font-mono text-xs text-ink-muted tabular-nums">
            {previewDvp.netting.liquiditySavingsBps.toString()}n bps
          </p>
        </div>
        <div className="rounded-lg border border-line bg-surface p-5">
          <p className="text-xs font-medium text-ink-subtle">
            Zero-Sum Proof
          </p>
          <p
            className={`mt-2 font-mono text-xl font-semibold ${
              previewDvp.netting.zeroSumVerified
                ? 'text-nominal'
                : 'text-critical'
            }`}
          >
            {previewDvp.netting.zeroSumVerified ? 'SUM = 0n' : 'IMBALANCE'}
          </p>
          <p className="mt-1 font-mono text-xs text-ink-muted truncate">
            epoch: {latestEpochSealHash === 'genesis' ? 'genesis' : `${latestEpochSealHash.slice(0, 12)}…`}
          </p>
        </div>
      </div>

      {/* Queue & Net Positions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="space-y-4 rounded-lg border border-line bg-surface p-6 lg:col-span-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-ink">
              Clearing Instructions ({instructions.length})
            </h2>
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={handleLoadRollbackPreset}
                className="font-medium text-warning hover:underline"
              >
                Test Rollback
              </button>
              <button
                type="button"
                onClick={handleResetInstructions}
                className="font-medium text-ink-muted hover:text-ink"
              >
                Reset
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <select
              aria-label="Sender participant"
              value={senderSpi}
              onChange={(e) => setSenderSpi(e.target.value as ParticipantId)}
              className="rounded-lg border border-line bg-canvas px-2 py-2 font-mono text-[11px] text-ink"
            >
              {CLEARING_PARTICIPANTS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <select
              aria-label="Receiver participant"
              value={receiverSpi}
              onChange={(e) => setReceiverSpi(e.target.value as ParticipantId)}
              className="rounded-lg border border-line bg-canvas px-2 py-2 font-mono text-[11px] text-ink"
            >
              {CLEARING_PARTICIPANTS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
            <div className="flex gap-1.5">
              <input
                type="text"
                inputMode="numeric"
                aria-label="sPI amount"
                value={spiAmount}
                onChange={(e) => setSpiAmount(e.target.value)}
                className="w-full rounded-lg border border-line bg-canvas px-2.5 py-2 font-mono text-xs text-ink"
              />
              <button
                type="button"
                onClick={handleAddInstruction}
                aria-label="Add clearing instruction"
                className="rounded-lg bg-accent px-2.5 text-white hover:bg-accent-hover"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="divide-y divide-line rounded-lg border border-line">
            {instructions.map((inst) => (
              <div
                key={inst.id}
                className="flex items-center justify-between gap-2 px-3 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <p className="truncate font-mono text-[11px] text-ink">
                    {inst.senderSpi} → {inst.receiverSpi}
                  </p>
                  <p className="font-mono text-[11px] text-ink-subtle tabular-nums">
                    {inst.id} · {formatMicro(toBigIntSafe(inst.spiAmountMicro), 2)} sPI
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveInstruction(inst.id)}
                  aria-label={`Remove ${inst.id}`}
                  className="rounded p-1 text-ink-subtle hover:bg-critical-soft hover:text-critical"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Participant Net Positions & Balances */}
        <div className="overflow-hidden rounded-lg border border-line bg-surface lg:col-span-7">
          <div className="border-b border-line px-6 py-4">
            <h2 className="text-sm font-semibold text-ink">
              Multilateral Net Positions &amp; DvP Balances ({currency})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-surface-subtle text-ink-subtle">
                <tr>
                  <th className="px-5 py-3 font-medium">Participant</th>
                  <th className="px-5 py-3 text-right font-medium">
                    Avail sPI
                  </th>
                  <th className="px-5 py-3 text-right font-medium">
                    Avail Cash
                  </th>
                  <th className="px-5 py-3 text-right font-medium">Net sPI</th>
                  <th className="px-5 py-3 text-right font-medium">
                    Net Cash ({currency})
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line font-mono tabular-nums">
                {previewDvp.netting.positions.map((pos) => {
                  const bal = state.clearing.balances[pos.participant];
                  const netSpi = toBigIntSafe(pos.netSpiMicro);
                  const netCashUsd = toBigIntSafe(pos.netCashUsdMicro);
                  const isFailed =
                    previewDvp.failedParticipant === pos.participant;
                  return (
                    <tr
                      key={pos.participant}
                      className={isFailed ? 'bg-critical-soft' : undefined}
                    >
                      <td className="px-5 py-3 font-semibold text-ink">
                        {pos.participant}
                      </td>
                      <td className="px-5 py-3 text-right text-ink-muted">
                        {formatMicro(toBigIntSafe(bal.spiMicro), 2)}
                      </td>
                      <td className="px-5 py-3 text-right text-ink-muted">
                        {formatCurrencyFromUsdMicro(
                          toBigIntSafe(bal.cashUsdMicro),
                          currency,
                          usdToIdrRate,
                          0,
                        )}
                      </td>
                      <td
                        className={`px-5 py-3 text-right font-semibold ${
                          netSpi > 0n
                            ? 'text-nominal'
                            : netSpi < 0n
                              ? 'text-warning'
                              : 'text-ink-muted'
                        }`}
                      >
                        {formatMicro(netSpi, 2, { signed: true })}
                      </td>
                      <td
                        className={`px-5 py-3 text-right font-semibold ${
                          netCashUsd > 0n
                            ? 'text-nominal'
                            : netCashUsd < 0n
                              ? 'text-warning'
                              : 'text-ink-muted'
                        }`}
                      >
                        {netCashUsd >= 0n ? '+' : ''}
                        {formatCurrencyFromUsdMicro(
                          netCashUsd,
                          currency,
                          usdToIdrRate,
                          0,
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* ISO 20022 SIM-NON-LIVE Message Inspector */}
      {isoPreview && (
        <div className="overflow-hidden rounded-lg border border-line bg-surface">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-6 py-3">
            <div className="flex items-center gap-2">
              {(['pacs.008', 'pacs.009', 'camt.053'] as const).map((msgType) => (
                <button
                  key={msgType}
                  type="button"
                  onClick={() => setActiveMsgTab(msgType)}
                  className={`rounded-lg px-3 py-1.5 font-mono text-xs font-semibold ${
                    activeMsgTab === msgType
                      ? 'bg-accent-soft text-accent'
                      : 'text-ink-muted hover:bg-surface-subtle hover:text-ink'
                  }`}
                >
                  {msgType}
                </button>
              ))}
            </div>
            <span className="font-mono text-xs font-semibold text-warning">
              SIM-NON-LIVE · Not live SWIFT / BI-RTGS
            </span>
          </div>
          {activeMessage && (
            <div className="space-y-2 p-6">
              <p className="font-mono text-xs text-ink-subtle">
                msgId: {activeMessage.msgId} · sha256: {activeMessage.messageHash}
              </p>
              <pre className="max-h-72 overflow-auto rounded-lg border border-line bg-canvas p-4 font-mono text-xs text-ink">
                {JSON.stringify(activeMessage.payload, null, 2)}
              </pre>
            </div>
          )}
        </div>
      )}

      {/* Committed Batch History */}
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        <div className="border-b border-line px-6 py-3.5">
          <h2 className="text-sm font-semibold text-ink">
            Committed Clearing Batches ({state.clearing.batches.length})
          </h2>
        </div>
        {state.clearing.batches.length === 0 ? (
          <p className="px-6 py-5 text-xs text-ink-muted">
            No clearing batches committed yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-surface-subtle text-ink-subtle">
                <tr>
                  <th className="px-6 py-2.5 font-medium">Batch ID</th>
                  <th className="px-6 py-2.5 font-medium">Status</th>
                  <th className="px-6 py-2.5 text-right font-medium">
                    Gross Volume ({currency})
                  </th>
                  <th className="px-6 py-2.5 text-right font-medium">
                    Savings
                  </th>
                  <th className="px-6 py-2.5 font-medium">Bundle Digest</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line font-mono tabular-nums">
                {state.clearing.batches.map((b) => (
                  <tr key={b.id}>
                    <td className="px-6 py-2.5 font-semibold text-ink">
                      {b.id}
                    </td>
                    <td
                      className={`px-6 py-2.5 font-semibold ${
                        b.status === 'SETTLED' ? 'text-nominal' : 'text-warning'
                      }`}
                    >
                      {b.status}
                    </td>
                    <td className="px-6 py-2.5 text-right text-ink">
                      {formatCurrencyFromUsdMicro(
                        toBigIntSafe(b.grossVolumeUsdMicro),
                        currency,
                        usdToIdrRate,
                        0,
                      )}
                    </td>
                    <td className="px-6 py-2.5 text-right text-ink-muted">
                      {formatBps(toBigIntSafe(b.liquiditySavingsBps))}
                    </td>
                    <td className="px-6 py-2.5 text-ink-muted">
                      {b.bundleDigest.slice(0, 16)}…
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
