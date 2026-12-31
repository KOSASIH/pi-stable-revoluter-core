import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  RotateCcw,
  Scale,
  Upload,
} from 'lucide-react';
import {
  computeEntryTotals,
  exportLedgerBundleV4,
  verifyLedgerBundleV4,
  verifyLedgerChain,
  type LedgerEntry,
  type LedgerEntryType,
  type LedgerLine,
  type LedgerVerificationResult,
} from '../lib/ledgerChain';
import {
  PEG_USD_MICRO,
  formatCurrencyFromUsdMicro,
  parseDecimalToMicro,
  toBigIntSafe,
} from '../lib/microMath';
import { triggerJsonDownload } from '../lib/snapshot';
import { t } from '../lib/i18n';
import type { ProtocolState } from '../types/protocol';

interface ReconciliationLedgerProps {
  state: ProtocolState;
  entries: LedgerEntry[];
  auditorReadOnly: boolean;
  onPostEntry: (input: {
    type: LedgerEntryType;
    memo: string;
    lines: LedgerLine[];
  }) => Promise<boolean>;
}

const ENTRY_TYPE_LABELS: Record<LedgerEntryType, string> = {
  genesis: 'GENESIS',
  mint: 'MINT',
  burn: 'BURN',
  reserve_rebalance: 'REBALANCE',
  bridge_lock: 'BRIDGE LOCK',
  bridge_release: 'BRIDGE RELEASE',
};

function shortHash(hash: string): string {
  if (hash.length <= 16) return hash;
  return `${hash.slice(0, 8)}...${hash.slice(-6)}`;
}

export function ReconciliationLedger({
  state,
  entries,
  auditorReadOnly,
  onPostEntry,
}: ReconciliationLedgerProps) {
  const { locale, currency, usdToIdrRate } = state.settings;
  const fxRate = toBigIntSafe(usdToIdrRate, 16_000n);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [verification, setVerification] =
    useState<LedgerVerificationResult | null>(null);
  const [tamperedPreview, setTamperedPreview] = useState<{
    entries: LedgerEntry[];
    result: LedgerVerificationResult;
  } | null>(null);
  const [bundleNotice, setBundleNotice] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  // Manual balanced entry form state
  const [entryType, setEntryType] = useState<LedgerEntryType>('reserve_rebalance');
  const [debitAccount, setDebitAccount] = useState('Assets:ReserveVault:USD');
  const [creditAccount, setCreditAccount] = useState('Equity:ReserveSurplusBuffer');
  const [amountPiInput, setAmountPiInput] = useState('1');
  const [memo, setMemo] = useState('Routine reserve reconciliation adjustment');
  const [formNotice, setFormNotice] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void verifyLedgerChain(entries).then((res) => {
      if (!cancelled) setVerification(res);
    });
    return () => {
      cancelled = true;
    };
  }, [entries]);

  const activeEntries = tamperedPreview ? tamperedPreview.entries : entries;
  const activeVerification = tamperedPreview ? tamperedPreview.result : verification;

  const formatUsdOrIdr = (microUsd: bigint | string): string => {
    return formatCurrencyFromUsdMicro(
      typeof microUsd === 'bigint' ? microUsd : toBigIntSafe(microUsd),
      currency,
      fxRate,
      0,
    );
  };

  const handleRunTamperTest = async () => {
    if (entries.length === 0) return;
    const targetIdx = entries.length >= 2 ? 1 : 0;
    const copied = entries.map((entry, idx) =>
      idx === targetIdx
        ? {
            ...entry,
            memo: `${entry.memo} [tampered-copy]`,
          }
        : entry,
    );
    const result = await verifyLedgerChain(copied);
    setTamperedPreview({ entries: copied, result });
    setBundleNotice({
      ok: false,
      message: `Non-destructive tamper simulation: ${result.reason} Live ledger state was NOT modified.`,
    });
  };

  const handleClearTamperTest = () => {
    setTamperedPreview(null);
    setBundleNotice(null);
  };

  const handleExportBundle = async () => {
    const bundle = await exportLedgerBundleV4(entries);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerJsonDownload(
      `pistable-audit-ledger-v4-${stamp}.json`,
      JSON.stringify(bundle, null, 2),
    );
    setBundleNotice({
      ok: true,
      message: `Exported pistable-audit-ledger/4.0 (${bundle.entryCount} entries, SHA-256 ${shortHash(bundle.payloadSha256)}).`,
    });
  };

  const handleVerifyBundleFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed: unknown = JSON.parse(text);
      const check = await verifyLedgerBundleV4(parsed);
      setBundleNotice({
        ok: check.valid,
        message: check.valid
          ? `Bundle verified: ${check.reason}`
          : `Bundle verification failed: ${check.reason}`,
      });
    } catch {
      setBundleNotice({
        ok: false,
        message: 'Could not parse uploaded ledger JSON bundle.',
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleSubmitEntry = async (e: FormEvent) => {
    e.preventDefault();
    setFormNotice(null);
    let piMicro: bigint;
    try {
      piMicro = parseDecimalToMicro(amountPiInput);
    } catch {
      setFormNotice({ ok: false, message: 'Enter a valid Pi amount (up to 6 decimals).' });
      return;
    }
    if (piMicro <= 0n) {
      setFormNotice({ ok: false, message: 'Amount must be greater than zero.' });
      return;
    }
    const usdMicro = (piMicro * PEG_USD_MICRO) / 1_000_000n;
    const trimmedMemo = memo.trim();
    if (!trimmedMemo) {
      setFormNotice({ ok: false, message: 'Entry memo is required.' });
      return;
    }
    const lines: LedgerLine[] = [
      {
        account: debitAccount.trim() || 'Assets:ReserveVault:USD',
        debitMicro: usdMicro.toString(),
        creditMicro: '0',
      },
      {
        account: creditAccount.trim() || 'Equity:ReserveSurplusBuffer',
        debitMicro: '0',
        creditMicro: usdMicro.toString(),
      },
    ];

    const accepted = await onPostEntry({
      type: entryType,
      memo: trimmedMemo,
      lines,
    });
    if (accepted) {
      setTamperedPreview(null);
      setFormNotice({
        ok: true,
        message: `Balanced entry posted (${formatUsdOrIdr(usdMicro)} DR = CR) and appended to SHA-256 chain.`,
      });
    } else {
      setFormNotice({
        ok: false,
        message: 'Entry blocked by Auditor Read-Only handler guard.',
      });
    }
  };

  const chainOk = activeVerification?.valid ?? false;
  const diffMicro = activeVerification?.diffMicro ?? 0n;

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {t(locale, 'ledgerTitle')}
          </h1>
          <p className="max-w-2xl text-sm text-ink-muted">
            {t(locale, 'ledgerSubtitle')}
          </p>
        </div>
        <span className="text-xs font-semibold text-ink-muted">
          {auditorReadOnly
            ? 'AUDITOR READ-ONLY · Exports & verification enabled'
            : 'SIMULATION / SANDBOX · Web Crypto SHA-256'}
        </span>
      </div>

      {/* Trial-Balance & Hash-Chain Strip */}
      <div className="grid grid-cols-1 divide-y divide-line rounded-lg border border-line bg-surface sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
        <div className="p-5">
          <p className="text-xs font-medium text-ink-subtle">Total Debits (DR)</p>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-ink">
            {formatUsdOrIdr(activeVerification?.totalDebitsMicro ?? 0n)}
          </p>
          <p className="mt-1 font-mono text-xs tabular-nums text-ink-subtle">
            {(activeVerification?.totalDebitsMicro ?? 0n).toString()} micro-USD
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-ink-subtle">Total Credits (CR)</p>
          <p className="mt-1.5 font-mono text-xl font-bold tabular-nums text-ink">
            {formatUsdOrIdr(activeVerification?.totalCreditsMicro ?? 0n)}
          </p>
          <p className="mt-1 font-mono text-xs tabular-nums text-ink-subtle">
            {(activeVerification?.totalCreditsMicro ?? 0n).toString()} micro-USD
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-ink-subtle">Trial Balance Diff (DR - CR)</p>
          <p
            className={`mt-1.5 font-mono text-xl font-bold tabular-nums ${
              diffMicro === 0n ? 'text-nominal' : 'text-critical'
            }`}
          >
            {diffMicro.toString()} micro-USD
          </p>
          <p className="mt-1 text-xs text-ink-subtle">
            {diffMicro === 0n ? 'Zero-drift balanced' : 'Out of balance'}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-ink-subtle">SHA-256 Hash Chain</p>
          <p
            className={`mt-1.5 flex items-center gap-1.5 font-mono text-lg font-bold ${
              chainOk ? 'text-nominal' : 'text-critical'
            }`}
          >
            {chainOk ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>
              {activeVerification === null
                ? 'CHECKING'
                : chainOk
                  ? 'VERIFIED'
                  : `BROKEN #${activeVerification.brokenSeq ?? '?'}`}
            </span>
          </p>
          <p className="mt-1 text-xs text-ink-subtle">
            {activeEntries.length} chained journal entries
          </p>
        </div>
      </div>

      {/* Audit Actions Bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-line bg-surface p-4">
        <button
          type="button"
          onClick={() => void handleExportBundle()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-white hover:bg-accent-hover whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5" aria-hidden="true" />
          {t(locale, 'exportLedgerBundle')}
        </button>

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap"
        >
          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
          {t(locale, 'verifyLedgerBundle')}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json"
          className="hidden"
          onChange={(e) => void handleVerifyBundleFile(e)}
        />

        {tamperedPreview ? (
          <button
            type="button"
            onClick={handleClearTamperTest}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Clear Tamper Preview
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void handleRunTamperTest()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-warning/40 bg-warning-soft px-3.5 py-2 text-xs font-semibold text-warning hover:bg-warning/15 whitespace-nowrap"
          >
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            {t(locale, 'runLedgerTamperTest')}
          </button>
        )}
      </div>

      {bundleNotice && (
        <div
          className={`rounded-lg border px-4 py-3 text-xs ${
            bundleNotice.ok
              ? 'border-nominal/30 bg-nominal-soft text-ink'
              : 'border-critical/30 bg-critical-soft text-ink'
          }`}
        >
          {bundleNotice.message}
        </div>
      )}

      {/* Journal Entries Table */}
      <section className="rounded-lg border border-line bg-surface">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-accent" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">
              Hash-Chained Journal Entries
            </h2>
          </div>
          {tamperedPreview && (
            <span className="text-xs font-semibold text-critical">
              Tamper simulation active (copy only)
            </span>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-line bg-surface-subtle text-ink-subtle">
              <tr>
                <th className="px-4 py-3 font-semibold">#</th>
                <th className="px-4 py-3 font-semibold">Type</th>
                <th className="px-4 py-3 font-semibold">Memo & Lines</th>
                <th className="px-4 py-3 text-right font-semibold">Debit (DR)</th>
                <th className="px-4 py-3 text-right font-semibold">Credit (CR)</th>
                <th className="px-4 py-3 font-semibold">Hash Link</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {activeEntries.map((entry) => {
                const totals = computeEntryTotals(entry);
                const isBroken = activeVerification?.brokenSeq === entry.seq;
                return (
                  <tr
                    key={entry.id}
                    className={isBroken ? 'bg-critical-soft/70' : 'hover:bg-surface-subtle/50'}
                  >
                    <td className="px-4 py-3 align-top font-mono font-semibold tabular-nums text-ink">
                      {entry.seq}
                    </td>
                    <td className="px-4 py-3 align-top whitespace-nowrap">
                      <span
                        className={`font-mono text-[11px] font-semibold ${
                          isBroken ? 'text-critical' : 'text-accent'
                        }`}
                      >
                        {ENTRY_TYPE_LABELS[entry.type]}
                      </span>
                      <div className="mt-1 font-mono text-[11px] text-ink-subtle">
                        {entry.timestamp.slice(0, 19).replace('T', ' ')}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-top">
                      <p className="font-medium text-ink">
                        {entry.memo}
                        {isBroken && (
                          <span className="ml-2 font-semibold text-critical">
                            [CHAIN BROKEN HERE]
                          </span>
                        )}
                      </p>
                      <div className="mt-1.5 space-y-0.5 font-mono text-[11px] text-ink-muted">
                        {entry.lines.map((line, idx) => {
                          const dr = toBigIntSafe(line.debitMicro);
                          const cr = toBigIntSafe(line.creditMicro);
                          return (
                            <div key={`${entry.id}-${idx}`} className="flex flex-wrap gap-x-2">
                              <span>{line.account}</span>
                              <span className="text-ink-subtle tabular-nums">
                                {dr > 0n
                                  ? `DR ${formatUsdOrIdr(dr)}`
                                  : `CR ${formatUsdOrIdr(cr)}`}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right align-top font-mono tabular-nums text-ink whitespace-nowrap">
                      {formatUsdOrIdr(totals.debits)}
                    </td>
                    <td className="px-4 py-3 text-right align-top font-mono tabular-nums text-ink whitespace-nowrap">
                      {formatUsdOrIdr(totals.credits)}
                    </td>
                    <td className="px-4 py-3 align-top font-mono text-[11px] text-ink-subtle whitespace-nowrap">
                      <div>prev: {shortHash(entry.prevHash)}</div>
                      <div className={isBroken ? 'font-semibold text-critical' : 'text-ink-muted'}>
                        curr: {shortHash(entry.entryHash)}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {activeEntries.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-ink-subtle">
                    Initializing deterministic genesis ledger entries...
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Manual Balanced Entry Form */}
      <section className="rounded-lg border border-line bg-surface p-5">
        <div className="mb-4 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-sm font-semibold text-ink">
            {t(locale, 'postManualEntry')}
          </h2>
          <span className="text-xs text-ink-subtle">
            1 Pi = $314,159.000000 USD · Enforces DR === CR &amp; Auditor Guard
          </span>
        </div>

        <form onSubmit={(e) => void handleSubmitEntry(e)} className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <label className="block space-y-1 text-xs">
            <span className="font-medium text-ink-muted">Entry Type</span>
            <select
              value={entryType}
              onChange={(e) => setEntryType(e.target.value as LedgerEntryType)}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink"
            >
              <option value="reserve_rebalance">Reserve Rebalance</option>
              <option value="mint">Mint</option>
              <option value="burn">Burn</option>
              <option value="bridge_lock">Bridge Lock</option>
              <option value="bridge_release">Bridge Release</option>
            </select>
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-medium text-ink-muted">Amount (Pi units)</span>
            <input
              type="text"
              value={amountPiInput}
              onChange={(e) => setAmountPiInput(e.target.value)}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs tabular-nums text-ink"
              placeholder="1.0"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-medium text-ink-muted">Debit Account (DR)</span>
            <input
              type="text"
              value={debitAccount}
              onChange={(e) => setDebitAccount(e.target.value)}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs text-ink"
            />
          </label>

          <label className="block space-y-1 text-xs">
            <span className="font-medium text-ink-muted">Credit Account (CR)</span>
            <input
              type="text"
              value={creditAccount}
              onChange={(e) => setCreditAccount(e.target.value)}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs text-ink"
            />
          </label>

          <label className="block space-y-1 text-xs sm:col-span-2 lg:col-span-3">
            <span className="font-medium text-ink-muted">Memo</span>
            <input
              type="text"
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink"
            />
          </label>

          <div className="flex items-end">
            <button
              type="submit"
              className="w-full rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover whitespace-nowrap"
            >
              {t(locale, 'postManualEntry')}
            </button>
          </div>
        </form>

        {formNotice && (
          <p
            className={`mt-3 text-xs font-medium ${
              formNotice.ok ? 'text-nominal' : 'text-critical'
            }`}
          >
            {formNotice.message}
          </p>
        )}
      </section>
    </div>
  );
}
