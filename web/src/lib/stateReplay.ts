import {
  verifyLedgerChain,
  type LedgerEntry,
  type LedgerVerificationResult,
} from './ledgerChain';
import {
  MICRO_SCALE,
  PEG_USD_MICRO,
  computeTotalReserveUsdMicro,
  toBigIntSafe,
} from './microMath';
import type { ProtocolState } from '../types/protocol';

export interface ReplayedAccountBalance {
  account: string;
  classification: 'Asset' | 'Liability' | 'Equity' | 'Other';
  debitTotalUsdMicro: bigint;
  creditTotalUsdMicro: bigint;
  /** Natural signed balance: DR - CR for Assets, CR - DR for Liabilities/Equity */
  netBalanceUsdMicro: bigint;
}

export interface StateReplaySnapshot {
  upToSeq: number;
  maxAvailableSeq: number;
  replayedEntryCount: number;
  chainVerification: LedgerVerificationResult;
  accounts: ReplayedAccountBalance[];
  reserveBalancesUsdMicro: bigint;
  bridgeLockedUsdMicro: bigint;
  bridgeWrappedUsdMicro: bigint;
  bridgeLockedPiMicro: bigint;
  bridgeWrappedPiMicro: bigint;
  circulatingLiabilityUsdMicro: bigint;
  circulatingSupplyPiMicro: bigint;
  surplusEquityUsdMicro: bigint;
}

export interface StateParityRow {
  key: 'reserveBalances' | 'bridgeLanes' | 'circulatingSupply';
  label: string;
  unit: 'USD' | 'Pi';
  replayedMicro: bigint;
  activeMicro: bigint;
  deltaMicro: bigint;
  matched: boolean;
}

export interface StateParityReport {
  allMatched: boolean;
  rows: StateParityRow[];
}

function classifyAccount(
  account: string,
): 'Asset' | 'Liability' | 'Equity' | 'Other' {
  if (account.startsWith('Assets:')) return 'Asset';
  if (account.startsWith('Liabilities:')) return 'Liability';
  if (account.startsWith('Equity:')) return 'Equity';
  return 'Other';
}

/**
 * Pure, strictly non-mutating replay engine reconstructing account balances
 * from genesis solely by replaying SHA-256 hash-chained ledger entries up to seq N.
 */
export async function replayLedgerToStep(
  entries: LedgerEntry[],
  upToSeq: number,
): Promise<StateReplaySnapshot> {
  const maxAvailableSeq = entries.length;
  const clampedSeq = Math.max(0, Math.min(upToSeq, maxAvailableSeq));
  const slice = entries.slice(0, clampedSeq);
  const chainVerification = await verifyLedgerChain(slice);

  const accountMap = new Map<
    string,
    { debit: bigint; credit: bigint }
  >();

  for (const entry of slice) {
    for (const line of entry.lines) {
      const current = accountMap.get(line.account) ?? { debit: 0n, credit: 0n };
      current.debit += toBigIntSafe(line.debitMicro);
      current.credit += toBigIntSafe(line.creditMicro);
      accountMap.set(line.account, current);
    }
  }

  const accounts: ReplayedAccountBalance[] = [];
  let reserveBalancesUsdMicro = 0n;
  let bridgeLockedUsdMicro = 0n;
  let bridgeWrappedUsdMicro = 0n;
  let circulatingLiabilityUsdMicro = 0n;
  let surplusEquityUsdMicro = 0n;

  for (const [account, totals] of Array.from(accountMap.entries()).sort((a, b) =>
    a[0].localeCompare(b[0]),
  )) {
    const classification = classifyAccount(account);
    const netBalanceUsdMicro =
      classification === 'Asset'
        ? totals.debit - totals.credit
        : totals.credit - totals.debit;

    accounts.push({
      account,
      classification,
      debitTotalUsdMicro: totals.debit,
      creditTotalUsdMicro: totals.credit,
      netBalanceUsdMicro,
    });

    if (account.startsWith('Assets:ReserveVault:')) {
      reserveBalancesUsdMicro += netBalanceUsdMicro;
    } else if (account.startsWith('Assets:BridgeEscrow:')) {
      bridgeLockedUsdMicro += netBalanceUsdMicro;
    } else if (account.startsWith('Liabilities:BridgeWrapped:')) {
      bridgeWrappedUsdMicro += netBalanceUsdMicro;
    } else if (account === 'Liabilities:PiStable:Circulating') {
      circulatingLiabilityUsdMicro += netBalanceUsdMicro;
    } else if (account === 'Equity:ReserveSurplusBuffer') {
      surplusEquityUsdMicro += netBalanceUsdMicro;
    }
  }

  const bridgeLockedPiMicro = (bridgeLockedUsdMicro * MICRO_SCALE) / PEG_USD_MICRO;
  const bridgeWrappedPiMicro = (bridgeWrappedUsdMicro * MICRO_SCALE) / PEG_USD_MICRO;
  const circulatingSupplyPiMicro =
    (circulatingLiabilityUsdMicro * MICRO_SCALE) / PEG_USD_MICRO;

  return {
    upToSeq: clampedSeq,
    maxAvailableSeq,
    replayedEntryCount: slice.length,
    chainVerification,
    accounts,
    reserveBalancesUsdMicro,
    bridgeLockedUsdMicro,
    bridgeWrappedUsdMicro,
    bridgeLockedPiMicro,
    bridgeWrappedPiMicro,
    circulatingLiabilityUsdMicro,
    circulatingSupplyPiMicro,
    surplusEquityUsdMicro,
  };
}

/**
 * Compare replayed ledger rollups against active UI ProtocolState.
 * Exact parity holds iff deltaMicro === 0n for every domain.
 */
export function compareReplayedWithActiveState(
  replay: StateReplaySnapshot,
  state: ProtocolState,
): StateParityReport {
  const activeReservesUsdMicro = computeTotalReserveUsdMicro(state.reserves);
  const replayedBridgeTotalPiMicro =
    replay.bridgeLockedPiMicro + replay.bridgeWrappedPiMicro;
  const activeBridgeTotalPiMicro =
    toBigIntSafe(state.bridge.sourceLockedPiMicro) +
    toBigIntSafe(state.bridge.destMintedPiMicro);
  const activeSupplyPiMicro = toBigIntSafe(state.circulatingSupplyPiMicro);

  const rows: StateParityRow[] = [
    {
      key: 'reserveBalances',
      label: 'Reserve Vault Balances (USD)',
      unit: 'USD',
      replayedMicro: replay.reserveBalancesUsdMicro,
      activeMicro: activeReservesUsdMicro,
      deltaMicro: activeReservesUsdMicro - replay.reserveBalancesUsdMicro,
      matched: activeReservesUsdMicro === replay.reserveBalancesUsdMicro,
    },
    {
      key: 'bridgeLanes',
      label: 'Bridge Lanes (Locked + Wrapped Pi)',
      unit: 'Pi',
      replayedMicro: replayedBridgeTotalPiMicro,
      activeMicro: activeBridgeTotalPiMicro,
      deltaMicro: activeBridgeTotalPiMicro - replayedBridgeTotalPiMicro,
      matched: activeBridgeTotalPiMicro === replayedBridgeTotalPiMicro,
    },
    {
      key: 'circulatingSupply',
      label: 'Circulating Supply (Pi)',
      unit: 'Pi',
      replayedMicro: replay.circulatingSupplyPiMicro,
      activeMicro: activeSupplyPiMicro,
      deltaMicro: activeSupplyPiMicro - replay.circulatingSupplyPiMicro,
      matched: activeSupplyPiMicro === replay.circulatingSupplyPiMicro,
    },
  ];

  return {
    allMatched: rows.every((r) => r.matched),
    rows,
  };
}
