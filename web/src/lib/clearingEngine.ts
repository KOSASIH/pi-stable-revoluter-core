import {
  DEFAULT_USD_TO_IDR_RATE,
  MICRO_SCALE,
  PEG_USD_MICRO,
  BPS_SCALE,
  toBigIntSafe,
} from './microMath';
import { canonicalizeForJson, computeSha256Hex } from './snapshot';
import type { LedgerLine } from './ledgerChain';
import { validateBundleAgainstSchema } from '../schemas/bundleSchemas';

export type ParticipantId =
  | 'PARTICIPANT_ALPHA'
  | 'PARTICIPANT_BETA'
  | 'PARTICIPANT_GAMMA'
  | 'RESERVE_DESK';

export const CLEARING_PARTICIPANTS: readonly ParticipantId[] = [
  'PARTICIPANT_ALPHA',
  'PARTICIPANT_BETA',
  'PARTICIPANT_GAMMA',
  'RESERVE_DESK',
] as const;

export const JURISDICTION_TAGS = [
  'ID-SANDBOX-REVIEW',
  'GLOBAL-AUDIT-MODEL',
] as const;

export type DvpSettlementStatus = 'SETTLED' | 'ROLLED_BACK';

export interface ParticipantBalance {
  spiMicro: string;
  cashUsdMicro: string;
}

export interface ClearingInstruction {
  id: string;
  /** Participant delivering sPI (asset leg) */
  senderSpi: ParticipantId;
  /** Participant receiving sPI (and delivering USD reserve cash leg) */
  receiverSpi: ParticipantId;
  /** Amount in micro-sPI (10^6 scale) */
  spiAmountMicro: string;
  /** Optional custom cash leg override in USD micro-units; defaults to spiAmountMicro * PEG_USD_MICRO / 10^6 */
  cashUsdMicro?: string;
}

export interface NetParticipantPosition {
  participant: ParticipantId;
  /** Signed net sPI flow (+receive, -deliver) */
  netSpiMicro: string;
  /** Signed net USD reserve cash flow (+receive, -pay) */
  netCashUsdMicro: string;
  netCashIdrMicro: string;
}

export interface ClearingNettingResult {
  grossInstructionCount: number;
  grossVolumeSpiMicro: bigint;
  grossVolumeUsdMicro: bigint;
  grossVolumeIdrMicro: bigint;
  netLiquidityRequiredSpiMicro: bigint;
  netLiquidityRequiredUsdMicro: bigint;
  netLiquidityRequiredIdrMicro: bigint;
  liquiditySavingsBps: bigint;
  netSumSpiMicro: bigint;
  netSumUsdMicro: bigint;
  zeroSumVerified: boolean;
  positions: NetParticipantPosition[];
}

export interface Iso20022SimulatedMessage {
  msgType: 'pacs.008' | 'pacs.009' | 'camt.053';
  msgId: string;
  settlementEnv: 'SIM-NON-LIVE';
  currency: 'USD' | 'IDR';
  pegUsdMicro: string;
  createdAt: string;
  payload: Record<string, unknown>;
  messageHash: string;
}

export interface ClearingBatchRecord {
  id: string;
  settledAt: string;
  status: DvpSettlementStatus;
  reason: string;
  instructionCount: number;
  grossVolumeUsdMicro: string;
  liquiditySavingsBps: string;
  bundleDigest: string;
}

export interface ClearingState {
  balances: Record<ParticipantId, ParticipantBalance>;
  batches: ClearingBatchRecord[];
  nextBatchSeq: number;
}

export interface DvpExecutionResult {
  status: DvpSettlementStatus;
  reason: string;
  failedParticipant: ParticipantId | null;
  netting: ClearingNettingResult;
  nextBalances: Record<ParticipantId, ParticipantBalance>;
  journalLines: LedgerLine[];
}

export interface ClearingBundleV10 {
  format: 'pistable-clearing-bundle/10.0';
  aiDirectSigning: false;
  settlementEnv: 'SIM-NON-LIVE';
  pegUsdMicro: string;
  usdToIdrRate: string;
  batchId: string;
  jurisdictionTags: string[];
  latestEpochSealHash: string;
  dvpStatus: DvpSettlementStatus;
  dvpReason: string;
  nettingSummary: {
    grossInstructionCount: number;
    grossVolumeSpiMicro: string;
    grossVolumeUsdMicro: string;
    grossVolumeIdrMicro: string;
    netLiquidityRequiredSpiMicro: string;
    netLiquidityRequiredUsdMicro: string;
    liquiditySavingsBps: string;
    netSumSpiMicro: string;
    netSumUsdMicro: string;
    zeroSumVerified: boolean;
    positions: NetParticipantPosition[];
  };
  iso20022Messages: Iso20022SimulatedMessage[];
  generatedAt: string;
  bundleDigest: string;
}

export function createInitialClearingState(): ClearingState {
  return {
    balances: {
      PARTICIPANT_ALPHA: {
        spiMicro: (120n * MICRO_SCALE).toString(),
        cashUsdMicro: (45_000_000n * MICRO_SCALE).toString(),
      },
      PARTICIPANT_BETA: {
        spiMicro: (100n * MICRO_SCALE).toString(),
        cashUsdMicro: (45_000_000n * MICRO_SCALE).toString(),
      },
      PARTICIPANT_GAMMA: {
        spiMicro: (90n * MICRO_SCALE).toString(),
        cashUsdMicro: (45_000_000n * MICRO_SCALE).toString(),
      },
      RESERVE_DESK: {
        spiMicro: (250n * MICRO_SCALE).toString(),
        cashUsdMicro: (120_000_000n * MICRO_SCALE).toString(),
      },
    },
    batches: [],
    nextBatchSeq: 1,
  };
}

export function createDefaultClearingInstructions(): ClearingInstruction[] {
  return [
    {
      id: 'CLR-001',
      senderSpi: 'PARTICIPANT_ALPHA',
      receiverSpi: 'PARTICIPANT_BETA',
      spiAmountMicro: (20n * MICRO_SCALE).toString(),
    },
    {
      id: 'CLR-002',
      senderSpi: 'PARTICIPANT_BETA',
      receiverSpi: 'PARTICIPANT_GAMMA',
      spiAmountMicro: (18n * MICRO_SCALE).toString(),
    },
    {
      id: 'CLR-003',
      senderSpi: 'PARTICIPANT_GAMMA',
      receiverSpi: 'PARTICIPANT_ALPHA',
      spiAmountMicro: (15n * MICRO_SCALE).toString(),
    },
    {
      id: 'CLR-004',
      senderSpi: 'RESERVE_DESK',
      receiverSpi: 'PARTICIPANT_ALPHA',
      spiAmountMicro: (10n * MICRO_SCALE).toString(),
    },
    {
      id: 'CLR-005',
      senderSpi: 'PARTICIPANT_BETA',
      receiverSpi: 'RESERVE_DESK',
      spiAmountMicro: (8n * MICRO_SCALE).toString(),
    },
  ];
}

function instructionCashMicro(inst: ClearingInstruction): bigint {
  if (inst.cashUsdMicro !== undefined) {
    return toBigIntSafe(inst.cashUsdMicro, 0n);
  }
  const spi = toBigIntSafe(inst.spiAmountMicro, 0n);
  return (spi * PEG_USD_MICRO) / MICRO_SCALE;
}

/**
 * Deterministic multilateral netting calculator using pure BigInt micro-unit arithmetic.
 * Guarantees exact zero-sum clearing: sum(netSpiMicro) === 0n and sum(netCashUsdMicro) === 0n.
 */
export function computeMultilateralNetting(
  instructions: ClearingInstruction[],
  usdToIdrRate: bigint = DEFAULT_USD_TO_IDR_RATE,
): ClearingNettingResult {
  const netSpi = new Map<ParticipantId, bigint>();
  const netCash = new Map<ParticipantId, bigint>();
  for (const p of CLEARING_PARTICIPANTS) {
    netSpi.set(p, 0n);
    netCash.set(p, 0n);
  }

  let grossVolumeSpiMicro = 0n;
  let grossVolumeUsdMicro = 0n;

  for (const inst of instructions) {
    const spi = toBigIntSafe(inst.spiAmountMicro, 0n);
    const cash = instructionCashMicro(inst);
    if (spi <= 0n || cash <= 0n || inst.senderSpi === inst.receiverSpi) {
      continue;
    }

    grossVolumeSpiMicro += spi;
    grossVolumeUsdMicro += cash;

    // Asset leg: sender delivers (-sPI), receiver receives (+sPI)
    netSpi.set(inst.senderSpi, (netSpi.get(inst.senderSpi) ?? 0n) - spi);
    netSpi.set(inst.receiverSpi, (netSpi.get(inst.receiverSpi) ?? 0n) + spi);

    // Cash leg (DvP): sender receives (+USD), receiver pays (-USD)
    netCash.set(inst.senderSpi, (netCash.get(inst.senderSpi) ?? 0n) + cash);
    netCash.set(inst.receiverSpi, (netCash.get(inst.receiverSpi) ?? 0n) - cash);
  }

  let netSumSpiMicro = 0n;
  let netSumUsdMicro = 0n;
  let netLiquidityRequiredSpiMicro = 0n;
  let netLiquidityRequiredUsdMicro = 0n;

  const positions: NetParticipantPosition[] = CLEARING_PARTICIPANTS.map((p) => {
    const spiPos = netSpi.get(p) ?? 0n;
    const cashPos = netCash.get(p) ?? 0n;
    netSumSpiMicro += spiPos;
    netSumUsdMicro += cashPos;
    if (spiPos > 0n) netLiquidityRequiredSpiMicro += spiPos;
    if (cashPos < 0n) netLiquidityRequiredUsdMicro += -cashPos;
    return {
      participant: p,
      netSpiMicro: spiPos.toString(),
      netCashUsdMicro: cashPos.toString(),
      netCashIdrMicro: (cashPos * usdToIdrRate).toString(),
    };
  });

  const liquiditySavingsBps =
    grossVolumeUsdMicro > 0n
      ? ((grossVolumeUsdMicro - netLiquidityRequiredUsdMicro) * BPS_SCALE) /
        grossVolumeUsdMicro
      : 0n;

  return {
    grossInstructionCount: instructions.length,
    grossVolumeSpiMicro,
    grossVolumeUsdMicro,
    grossVolumeIdrMicro: grossVolumeUsdMicro * usdToIdrRate,
    netLiquidityRequiredSpiMicro,
    netLiquidityRequiredUsdMicro,
    netLiquidityRequiredIdrMicro: netLiquidityRequiredUsdMicro * usdToIdrRate,
    liquiditySavingsBps,
    netSumSpiMicro,
    netSumUsdMicro,
    zeroSumVerified: netSumSpiMicro === 0n && netSumUsdMicro === 0n,
    positions,
  };
}

/**
 * Atomic Delivery-versus-Payment (DvP Model 1) settlement engine.
 * Either ALL asset (sPI) and reserve cash (USD) net obligations settle together
 * with balanced double-entry journal lines, OR the entire batch rolls back cleanly
 * (ROLLED_BACK) with zero partial mutation to any participant balance.
 */
export function executeAtomicDvpBatch(input: {
  balances: Record<ParticipantId, ParticipantBalance>;
  instructions: ClearingInstruction[];
  usdToIdrRate?: bigint;
}): DvpExecutionResult {
  const usdToIdrRate = input.usdToIdrRate ?? DEFAULT_USD_TO_IDR_RATE;
  const netting = computeMultilateralNetting(input.instructions, usdToIdrRate);

  const originalCopy: Record<ParticipantId, ParticipantBalance> = JSON.parse(
    JSON.stringify(input.balances),
  ) as Record<ParticipantId, ParticipantBalance>;

  if (!netting.zeroSumVerified) {
    return {
      status: 'ROLLED_BACK',
      reason: 'Zero-sum clearing invariant failed — batch rolled back atomically.',
      failedParticipant: null,
      netting,
      nextBalances: originalCopy,
      journalLines: [],
    };
  }

  if (netting.grossVolumeUsdMicro === 0n) {
    return {
      status: 'ROLLED_BACK',
      reason: 'No valid clearing instructions in batch.',
      failedParticipant: null,
      netting,
      nextBalances: originalCopy,
      journalLines: [],
    };
  }

  const candidateBalances: Record<ParticipantId, ParticipantBalance> = JSON.parse(
    JSON.stringify(input.balances),
  ) as Record<ParticipantId, ParticipantBalance>;
  const journalLines: LedgerLine[] = [];

  for (const pos of netting.positions) {
    const curSpi = toBigIntSafe(candidateBalances[pos.participant].spiMicro);
    const curCash = toBigIntSafe(candidateBalances[pos.participant].cashUsdMicro);
    const deltaSpi = toBigIntSafe(pos.netSpiMicro);
    const deltaCash = toBigIntSafe(pos.netCashUsdMicro);

    const nextSpi = curSpi + deltaSpi;
    const nextCash = curCash + deltaCash;

    if (nextSpi < 0n) {
      return {
        status: 'ROLLED_BACK',
        reason: `Atomic DvP rollback: ${pos.participant} has insufficient sPI (${curSpi.toString()}n micro available, delta ${deltaSpi.toString()}n). Zero balances modified.`,
        failedParticipant: pos.participant,
        netting,
        nextBalances: originalCopy,
        journalLines: [],
      };
    }

    if (nextCash < 0n) {
      return {
        status: 'ROLLED_BACK',
        reason: `Atomic DvP rollback: ${pos.participant} has insufficient USD cash (${curCash.toString()}n micro available, delta ${deltaCash.toString()}n). Zero balances modified.`,
        failedParticipant: pos.participant,
        netting,
        nextBalances: originalCopy,
        journalLines: [],
      };
    }

    candidateBalances[pos.participant] = {
      spiMicro: nextSpi.toString(),
      cashUsdMicro: nextCash.toString(),
    };

    if (deltaCash > 0n) {
      journalLines.push({
        account: `Assets:ClearingCash:${pos.participant}`,
        debitMicro: deltaCash.toString(),
        creditMicro: '0',
      });
    } else if (deltaCash < 0n) {
      journalLines.push({
        account: `Assets:ClearingCash:${pos.participant}`,
        debitMicro: '0',
        creditMicro: (-deltaCash).toString(),
      });
    }
  }

  return {
    status: 'SETTLED',
    reason: `Atomic DvP settled cleanly: ${netting.grossInstructionCount} instructions netted to ${netting.netLiquidityRequiredUsdMicro.toString()}n micro-USD (${netting.liquiditySavingsBps.toString()}n bps liquidity saved).`,
    failedParticipant: null,
    netting,
    nextBalances: candidateBalances,
    journalLines,
  };
}

/**
 * Generates deterministic, schema-checked JSON representations modeled after
 * ISO 20022 pacs.008, pacs.009, and camt.053 tagged explicitly with SIM-NON-LIVE.
 */
export async function generateIso20022Messages(input: {
  batchId: string;
  dvp: DvpExecutionResult;
  currency: 'USD' | 'IDR';
  usdToIdrRate: bigint;
  createdAt: string;
}): Promise<Iso20022SimulatedMessage[]> {
  const { batchId, dvp, currency, usdToIdrRate, createdAt } = input;
  const totalAmountMicro =
    currency === 'IDR'
      ? dvp.netting.netLiquidityRequiredIdrMicro.toString()
      : dvp.netting.netLiquidityRequiredUsdMicro.toString();

  const specs: Array<{
    msgType: 'pacs.008' | 'pacs.009' | 'camt.053';
    payload: Record<string, unknown>;
  }> = [
    {
      msgType: 'pacs.008',
      payload: {
        GrpHdr: {
          MsgId: `${batchId}-PACS008`,
          CreDtTm: createdAt,
          NbOfTxs: String(dvp.netting.grossInstructionCount),
          SttlmInf: { SttlmMtd: 'CLRG', ClrSys: 'PISTABLE-SIM-NET' },
        },
        settlementEnv: 'SIM-NON-LIVE',
        status: dvp.status,
        ttlIntrBkSttlmAmtMicro: totalAmountMicro,
        currency,
      },
    },
    {
      msgType: 'pacs.009',
      payload: {
        GrpHdr: {
          MsgId: `${batchId}-PACS009`,
          CreDtTm: createdAt,
          SttlmMtd: 'INGA',
        },
        FICdtTrf: {
          Cdtr: 'RESERVE_DESK',
          Dbtr: 'CLEARING_POOL',
          IntrBkSttlmAmtMicro: totalAmountMicro,
          currency,
        },
        settlementEnv: 'SIM-NON-LIVE',
        status: dvp.status,
        zeroSumVerified: dvp.netting.zeroSumVerified,
      },
    },
    {
      msgType: 'camt.053',
      payload: {
        GrpHdr: {
          MsgId: `${batchId}-CAMT053`,
          CreDtTm: createdAt,
        },
        Stmt: {
          Id: batchId,
          ElctrncSeqNb: batchId.replace(/\D/g, '') || '1',
          NtryCount: dvp.netting.positions.length,
          positions: dvp.netting.positions,
        },
        settlementEnv: 'SIM-NON-LIVE',
        liquiditySavingsBps: dvp.netting.liquiditySavingsBps.toString(),
        usdToIdrRate: usdToIdrRate.toString(),
      },
    },
  ];

  const messages: Iso20022SimulatedMessage[] = [];
  for (const spec of specs) {
    const messageHash = await computeSha256Hex(
      JSON.stringify(canonicalizeForJson(spec.payload)),
    );
    messages.push({
      msgType: spec.msgType,
      msgId: `${batchId}-${spec.msgType.toUpperCase().replace('.', '')}`,
      settlementEnv: 'SIM-NON-LIVE',
      currency,
      pegUsdMicro: PEG_USD_MICRO.toString(),
      createdAt,
      payload: spec.payload,
      messageHash,
    });
  }
  return messages;
}

export async function exportClearingBundleV10(input: {
  batchId: string;
  dvp: DvpExecutionResult;
  currency: 'USD' | 'IDR';
  usdToIdrRate?: bigint;
  latestEpochSealHash: string;
  generatedAt?: string;
}): Promise<ClearingBundleV10> {
  const usdToIdrRate = input.usdToIdrRate ?? DEFAULT_USD_TO_IDR_RATE;
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const iso20022Messages = await generateIso20022Messages({
    batchId: input.batchId,
    dvp: input.dvp,
    currency: input.currency,
    usdToIdrRate,
    createdAt: generatedAt,
  });

  const body: Omit<ClearingBundleV10, 'bundleDigest'> = {
    format: 'pistable-clearing-bundle/10.0',
    aiDirectSigning: false,
    settlementEnv: 'SIM-NON-LIVE',
    pegUsdMicro: PEG_USD_MICRO.toString(),
    usdToIdrRate: usdToIdrRate.toString(),
    batchId: input.batchId,
    jurisdictionTags: [...JURISDICTION_TAGS],
    latestEpochSealHash: input.latestEpochSealHash || 'genesis',
    dvpStatus: input.dvp.status,
    dvpReason: input.dvp.reason,
    nettingSummary: {
      grossInstructionCount: input.dvp.netting.grossInstructionCount,
      grossVolumeSpiMicro: input.dvp.netting.grossVolumeSpiMicro.toString(),
      grossVolumeUsdMicro: input.dvp.netting.grossVolumeUsdMicro.toString(),
      grossVolumeIdrMicro: input.dvp.netting.grossVolumeIdrMicro.toString(),
      netLiquidityRequiredSpiMicro:
        input.dvp.netting.netLiquidityRequiredSpiMicro.toString(),
      netLiquidityRequiredUsdMicro:
        input.dvp.netting.netLiquidityRequiredUsdMicro.toString(),
      liquiditySavingsBps: input.dvp.netting.liquiditySavingsBps.toString(),
      netSumSpiMicro: input.dvp.netting.netSumSpiMicro.toString(),
      netSumUsdMicro: input.dvp.netting.netSumUsdMicro.toString(),
      zeroSumVerified: input.dvp.netting.zeroSumVerified,
      positions: input.dvp.netting.positions,
    },
    iso20022Messages,
    generatedAt,
  };

  const bundleDigest = await computeSha256Hex(
    JSON.stringify(canonicalizeForJson(body)),
  );
  return {
    ...body,
    bundleDigest,
  };
}

export async function verifyClearingBundleV10(
  raw: unknown,
): Promise<{ valid: boolean; reason: string }> {
  const schemaCheck = validateBundleAgainstSchema(
    raw,
    'pistable-clearing-bundle/10.0',
  );
  if (!schemaCheck.valid) {
    const first = schemaCheck.errors[0];
    return {
      valid: false,
      reason: `Schema error at ${first.path}: ${first.message}`,
    };
  }
  const bundle = raw as ClearingBundleV10;
  const { bundleDigest, ...body } = bundle;
  const recomputed = await computeSha256Hex(
    JSON.stringify(canonicalizeForJson(body)),
  );
  if (recomputed !== bundleDigest) {
    return {
      valid: false,
      reason: 'SHA-256 bundleDigest mismatch — clearing evidence pack altered.',
    };
  }
  return {
    valid: true,
    reason: `pistable-clearing-bundle/10.0 verified (${bundle.dvpStatus}, ${bundle.iso20022Messages.length} SIM-NON-LIVE messages).`,
  };
}
