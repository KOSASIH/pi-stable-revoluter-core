import { MICRO_SCALE, PEG_USD_MICRO, toBigIntSafe } from './microMath';
import { canonicalizeForJson, computeSha256Hex } from './snapshot';

export type LedgerEntryType =
  | 'genesis'
  | 'mint'
  | 'burn'
  | 'reserve_rebalance'
  | 'bridge_lock'
  | 'bridge_release';

export interface LedgerLine {
  account: string;
  debitMicro: string;
  creditMicro: string;
}

export interface LedgerEntry {
  seq: number;
  id: string;
  type: LedgerEntryType;
  memo: string;
  timestamp: string;
  pegUsdMicro: string;
  lines: LedgerLine[];
  prevHash: string;
  entryHash: string;
}

export interface LedgerChainBundle {
  format: 'pistable-audit-ledger/4.0';
  aiDirectSigning: false;
  pegUsdMicro: string;
  genesisHash: string;
  entryCount: number;
  totalDebitsMicro: string;
  totalCreditsMicro: string;
  trialBalanceDiffMicro: string;
  entries: LedgerEntry[];
  payloadSha256: string;
}

export interface LedgerVerificationResult {
  valid: boolean;
  balanced: boolean;
  totalDebitsMicro: bigint;
  totalCreditsMicro: bigint;
  diffMicro: bigint;
  brokenSeq: number | null;
  reason: string;
}

const GENESIS_SEED = `PISTABLE_LEDGER_GENESIS_V4:${PEG_USD_MICRO.toString()}`;

export async function getGenesisHash(): Promise<string> {
  return computeSha256Hex(GENESIS_SEED);
}

export function computeEntryTotals(entry: Pick<LedgerEntry, 'lines'>): {
  debits: bigint;
  credits: bigint;
  balanced: boolean;
} {
  let debits = 0n;
  let credits = 0n;
  for (const line of entry.lines) {
    debits += toBigIntSafe(line.debitMicro);
    credits += toBigIntSafe(line.creditMicro);
  }
  return { debits, credits, balanced: debits === credits };
}

async function computeEntryHash(
  prevHash: string,
  entryBody: {
    seq: number;
    id: string;
    type: LedgerEntryType;
    memo: string;
    timestamp: string;
    pegUsdMicro: string;
    lines: LedgerLine[];
  },
): Promise<string> {
  const canonical = JSON.stringify(canonicalizeForJson(entryBody));
  return computeSha256Hex(`${prevHash}:${canonical}`);
}

export async function appendBalancedLedgerEntry(
  entries: LedgerEntry[],
  input: {
    type: LedgerEntryType;
    memo: string;
    lines: LedgerLine[];
    timestamp?: string;
    id?: string;
  },
): Promise<LedgerEntry[]> {
  const totals = computeEntryTotals({ lines: input.lines });
  if (!totals.balanced) {
    throw new Error(
      `Unbalanced double-entry journal: debits (${totals.debits.toString()}) !== credits (${totals.credits.toString()}).`,
    );
  }

  const prevHash =
    entries.length === 0
      ? await getGenesisHash()
      : entries[entries.length - 1].entryHash;
  const seq = entries.length + 1;
  const body = {
    seq,
    id: input.id ?? `jnl-${String(seq).padStart(4, '0')}`,
    type: input.type,
    memo: input.memo,
    timestamp: input.timestamp ?? new Date().toISOString(),
    pegUsdMicro: PEG_USD_MICRO.toString(),
    lines: input.lines,
  };
  const entryHash = await computeEntryHash(prevHash, body);

  return [
    ...entries,
    {
      ...body,
      prevHash,
      entryHash,
    },
  ];
}

/**
 * Create a deterministic initial double-entry ledger matching the seeded PiStable sandbox state.
 */
export async function createSeedLedgerEntries(): Promise<LedgerEntry[]> {
  const initialLiabilityUsdMicro = (1_000n * PEG_USD_MICRO).toString(); // $314,159,000
  const initialReservesUsdMicro = (345_574_900n * MICRO_SCALE).toString();
  const equitySurplusMicro = (
    BigInt(initialReservesUsdMicro) - BigInt(initialLiabilityUsdMicro)
  ).toString();

  let chain: LedgerEntry[] = [];
  chain = await appendBalancedLedgerEntry(chain, {
    id: 'jnl-0001',
    type: 'genesis',
    memo: 'Opening reserve basket and initial circulating PiStable liability at $314,159/Pi',
    timestamp: '2026-12-30T00:00:00.000Z',
    lines: [
      {
        account: 'Assets:ReserveVault:USD',
        debitMicro: initialReservesUsdMicro,
        creditMicro: '0',
      },
      {
        account: 'Liabilities:PiStable:Circulating',
        debitMicro: '0',
        creditMicro: initialLiabilityUsdMicro,
      },
      {
        account: 'Equity:ReserveSurplusBuffer',
        debitMicro: '0',
        creditMicro: equitySurplusMicro,
      },
    ],
  });

  chain = await appendBalancedLedgerEntry(chain, {
    id: 'jnl-0002',
    type: 'bridge_lock',
    memo: 'Initial cross-chain escrow lock (100 Pi on Pi-Native-Sim -> wrapped lanes)',
    timestamp: '2026-12-30T11:30:00.000Z',
    lines: [
      {
        account: 'Assets:BridgeEscrow:PiNative',
        debitMicro: (100n * PEG_USD_MICRO).toString(),
        creditMicro: '0',
      },
      {
        account: 'Liabilities:BridgeWrapped:DestLanes',
        debitMicro: '0',
        creditMicro: (100n * PEG_USD_MICRO).toString(),
      },
    ],
  });

  return chain;
}

export async function verifyLedgerChain(
  entries: LedgerEntry[],
): Promise<LedgerVerificationResult> {
  const genesisHash = await getGenesisHash();
  let expectedPrev = genesisHash;
  let totalDebits = 0n;
  let totalCredits = 0n;

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const totals = computeEntryTotals(entry);
    totalDebits += totals.debits;
    totalCredits += totals.credits;

    if (!totals.balanced) {
      return {
        valid: false,
        balanced: false,
        totalDebitsMicro: totalDebits,
        totalCreditsMicro: totalCredits,
        diffMicro: totalDebits - totalCredits,
        brokenSeq: entry.seq,
        reason: `Entry #${entry.seq} is unbalanced (DR ${totals.debits.toString()} !== CR ${totals.credits.toString()}).`,
      };
    }

    if (entry.prevHash !== expectedPrev) {
      return {
        valid: false,
        balanced: totalDebits === totalCredits,
        totalDebitsMicro: totalDebits,
        totalCreditsMicro: totalCredits,
        diffMicro: totalDebits - totalCredits,
        brokenSeq: entry.seq,
        reason: `Hash-chain link broken at entry #${entry.seq} (prevHash mismatch).`,
      };
    }

    const recomputed = await computeEntryHash(entry.prevHash, {
      seq: entry.seq,
      id: entry.id,
      type: entry.type,
      memo: entry.memo,
      timestamp: entry.timestamp,
      pegUsdMicro: entry.pegUsdMicro,
      lines: entry.lines,
    });
    if (recomputed !== entry.entryHash) {
      return {
        valid: false,
        balanced: totalDebits === totalCredits,
        totalDebitsMicro: totalDebits,
        totalCreditsMicro: totalCredits,
        diffMicro: totalDebits - totalCredits,
        brokenSeq: entry.seq,
        reason: `SHA-256 content tamper detected at entry #${entry.seq}.`,
      };
    }

    expectedPrev = entry.entryHash;
  }

  const diff = totalDebits - totalCredits;
  return {
    valid: diff === 0n,
    balanced: diff === 0n,
    totalDebitsMicro: totalDebits,
    totalCreditsMicro: totalCredits,
    diffMicro: diff,
    brokenSeq: diff === 0n ? null : entries.length,
    reason:
      diff === 0n
        ? `All ${entries.length} entries verified: trial balance DR - CR = 0 and SHA-256 chain intact.`
        : `Trial balance mismatch: DR - CR = ${diff.toString()} micro-USD.`,
  };
}

export async function exportLedgerBundleV4(
  entries: LedgerEntry[],
): Promise<LedgerChainBundle> {
  const verification = await verifyLedgerChain(entries);
  const genesisHash = await getGenesisHash();
  const core = canonicalizeForJson({
    format: 'pistable-audit-ledger/4.0',
    pegUsdMicro: PEG_USD_MICRO.toString(),
    genesisHash,
    entryCount: entries.length,
    totalDebitsMicro: verification.totalDebitsMicro.toString(),
    totalCreditsMicro: verification.totalCreditsMicro.toString(),
    trialBalanceDiffMicro: verification.diffMicro.toString(),
    entries,
  });
  const payloadSha256 = await computeSha256Hex(JSON.stringify(core));

  return {
    format: 'pistable-audit-ledger/4.0',
    aiDirectSigning: false,
    pegUsdMicro: PEG_USD_MICRO.toString(),
    genesisHash,
    entryCount: entries.length,
    totalDebitsMicro: verification.totalDebitsMicro.toString(),
    totalCreditsMicro: verification.totalCreditsMicro.toString(),
    trialBalanceDiffMicro: verification.diffMicro.toString(),
    entries,
    payloadSha256,
  };
}

export async function verifyLedgerBundleV4(
  raw: unknown,
): Promise<{ valid: boolean; reason: string; brokenSeq: number | null }> {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, reason: 'Invalid JSON object.', brokenSeq: null };
  }
  const bundle = raw as LedgerChainBundle;
  if (bundle.format !== 'pistable-audit-ledger/4.0') {
    return {
      valid: false,
      reason: `Unsupported format "${String(bundle.format)}".`,
      brokenSeq: null,
    };
  }
  if (!Array.isArray(bundle.entries)) {
    return { valid: false, reason: 'Missing entries array.', brokenSeq: null };
  }

  const core = canonicalizeForJson({
    format: bundle.format,
    pegUsdMicro: bundle.pegUsdMicro,
    genesisHash: bundle.genesisHash,
    entryCount: bundle.entryCount,
    totalDebitsMicro: bundle.totalDebitsMicro,
    totalCreditsMicro: bundle.totalCreditsMicro,
    trialBalanceDiffMicro: bundle.trialBalanceDiffMicro,
    entries: bundle.entries,
  });
  const recomputedDigest = await computeSha256Hex(JSON.stringify(core));
  if (recomputedDigest !== bundle.payloadSha256) {
    const chainCheck = await verifyLedgerChain(bundle.entries);
    return {
      valid: false,
      reason:
        chainCheck.brokenSeq !== null
          ? `Digest mismatch and ${chainCheck.reason}`
          : 'Bundle payload SHA-256 digest mismatch.',
      brokenSeq: chainCheck.brokenSeq,
    };
  }

  const chainCheck = await verifyLedgerChain(bundle.entries);
  return {
    valid: chainCheck.valid,
    reason: chainCheck.reason,
    brokenSeq: chainCheck.brokenSeq,
  };
}
