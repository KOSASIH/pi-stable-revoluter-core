import { MICRO_SCALE } from './microMath';

export type BridgeLaneId =
  | 'Pi-Native-Sim'
  | 'Ethereum-Sim'
  | 'Stellar-Soroban-Sim'
  | 'Arbitrum-Sim';

export type BridgeFinalityStage =
  | 'QUEUED'
  | 'ATTESTED'
  | 'FINALIZED'
  | 'REJECTED';

export type BridgeDirection = 'lock_and_mint' | 'burn_and_release';

export interface BridgeLaneConfig {
  id: BridgeLaneId;
  label: string;
  outflowCapPiMicro: string;
  estimatedFinalitySec: number;
}

export const BRIDGE_LANES: BridgeLaneConfig[] = [
  {
    id: 'Pi-Native-Sim',
    label: 'Pi-Native-Sim',
    outflowCapPiMicro: (500n * MICRO_SCALE).toString(),
    estimatedFinalitySec: 10,
  },
  {
    id: 'Ethereum-Sim',
    label: 'Ethereum-Sim',
    outflowCapPiMicro: (300n * MICRO_SCALE).toString(),
    estimatedFinalitySec: 24,
  },
  {
    id: 'Stellar-Soroban-Sim',
    label: 'Stellar-Soroban-Sim',
    outflowCapPiMicro: (250n * MICRO_SCALE).toString(),
    estimatedFinalitySec: 6,
  },
  {
    id: 'Arbitrum-Sim',
    label: 'Arbitrum-Sim',
    outflowCapPiMicro: (400n * MICRO_SCALE).toString(),
    estimatedFinalitySec: 12,
  },
];

export interface BridgeMessage {
  id: string;
  nonce: string;
  direction: BridgeDirection;
  sourceLane: BridgeLaneId;
  destLane: BridgeLaneId;
  amountPiMicro: string;
  stage: BridgeFinalityStage;
  rejectionReason?: string;
  createdAt: string;
}

export interface BridgeState {
  sourceLockedPiMicro: string;
  destMintedPiMicro: string;
  /** Maintained strictly equal to sourceLockedPiMicro + destMintedPiMicro */
  totalBridgedSupplyPiMicro: string;
  /** Outflow tracked per lane in micro-Pi */
  laneOutflowPiMicro: Record<BridgeLaneId, string>;
  /** Wrapped balance currently held on each lane */
  laneBalancesPiMicro: Record<BridgeLaneId, string>;
  /** Nonces already accepted (replay protection) */
  processedNonces: string[];
  messages: BridgeMessage[];
  nextNonce: number;
}

export function createInitialBridgeState(): BridgeState {
  const initialLocked = 100n * MICRO_SCALE;
  const initialMinted = 100n * MICRO_SCALE;
  return {
    sourceLockedPiMicro: initialLocked.toString(),
    destMintedPiMicro: initialMinted.toString(),
    totalBridgedSupplyPiMicro: (initialLocked + initialMinted).toString(),
    laneOutflowPiMicro: {
      'Pi-Native-Sim': (100n * MICRO_SCALE).toString(),
      'Ethereum-Sim': '0',
      'Stellar-Soroban-Sim': '0',
      'Arbitrum-Sim': '0',
    },
    laneBalancesPiMicro: {
      'Pi-Native-Sim': (900n * MICRO_SCALE).toString(),
      'Ethereum-Sim': (50n * MICRO_SCALE).toString(),
      'Stellar-Soroban-Sim': (25n * MICRO_SCALE).toString(),
      'Arbitrum-Sim': (25n * MICRO_SCALE).toString(),
    },
    processedNonces: ['PI-SIM-0001', 'PI-SIM-0002'],
    messages: [
      {
        id: 'msg-seed-1',
        nonce: 'PI-SIM-0001',
        direction: 'lock_and_mint',
        sourceLane: 'Pi-Native-Sim',
        destLane: 'Ethereum-Sim',
        amountPiMicro: (50n * MICRO_SCALE).toString(),
        stage: 'FINALIZED',
        createdAt: '2026-12-30T10:00:00.000Z',
      },
      {
        id: 'msg-seed-2',
        nonce: 'PI-SIM-0002',
        direction: 'lock_and_mint',
        sourceLane: 'Pi-Native-Sim',
        destLane: 'Stellar-Soroban-Sim',
        amountPiMicro: (25n * MICRO_SCALE).toString(),
        stage: 'FINALIZED',
        createdAt: '2026-12-30T11:30:00.000Z',
      },
    ],
    nextNonce: 3,
  };
}

export function formatBridgeNonce(index: number): string {
  return `PI-SIM-${String(index).padStart(4, '0')}`;
}

export function checkBridgeConservation(state: BridgeState): {
  valid: boolean;
  sourceLocked: bigint;
  destMinted: bigint;
  totalBridgedSupply: bigint;
  delta: bigint;
} {
  const sourceLocked = BigInt(state.sourceLockedPiMicro);
  const destMinted = BigInt(state.destMintedPiMicro);
  const totalBridgedSupply = BigInt(state.totalBridgedSupplyPiMicro);
  const computedSum = sourceLocked + destMinted;
  return {
    valid: computedSum === totalBridgedSupply && sourceLocked === destMinted,
    sourceLocked,
    destMinted,
    totalBridgedSupply,
    delta: totalBridgedSupply - computedSum,
  };
}

export interface BridgeTransferRequest {
  direction: BridgeDirection;
  sourceLane: BridgeLaneId;
  destLane: BridgeLaneId;
  amountPiMicro: bigint;
  nonce?: string;
}

export interface BridgeTransferResult {
  accepted: boolean;
  nextState: BridgeState;
  message: BridgeMessage;
  error?: string;
}

/**
 * Pure BigInt deterministic cross-chain bridge transition engine.
 * Enforces:
 * 1. Nonce replay protection
 * 2. Distinct source/destination lanes & positive amount
 * 3. Per-lane outflow cap enforcement
 * 4. Strict global supply conservation: sourceLocked + destMinted === totalBridgedSupply
 */
export function executeSimulatedBridgeTransfer(
  current: BridgeState,
  req: BridgeTransferRequest,
  nowIso = new Date().toISOString(),
): BridgeTransferResult {
  const nonce = (req.nonce ?? formatBridgeNonce(current.nextNonce)).trim();
  const baseMsg: BridgeMessage = {
    id: `msg-${nonce}-${Date.now()}`,
    nonce,
    direction: req.direction,
    sourceLane: req.sourceLane,
    destLane: req.destLane,
    amountPiMicro: req.amountPiMicro.toString(),
    stage: 'REJECTED',
    createdAt: nowIso,
  };

  const reject = (reason: string): BridgeTransferResult => {
    const rejectedMessage: BridgeMessage = {
      ...baseMsg,
      stage: 'REJECTED',
      rejectionReason: reason,
    };
    return {
      accepted: false,
      error: reason,
      message: rejectedMessage,
      nextState: {
        ...current,
        messages: [rejectedMessage, ...current.messages].slice(0, 25),
      },
    };
  };

  if (!nonce) return reject('Message nonce cannot be empty.');
  if (current.processedNonces.includes(nonce)) {
    return reject(`Replay rejected: nonce "${nonce}" was already processed.`);
  }
  if (req.sourceLane === req.destLane) {
    return reject('Source and destination lanes must differ.');
  }
  if (req.amountPiMicro <= 0n) {
    return reject('Transfer amount must be greater than zero micro-Pi.');
  }

  const laneCfg = BRIDGE_LANES.find((l) => l.id === req.sourceLane);
  if (!laneCfg) {
    return reject(`Unknown source lane "${req.sourceLane}".`);
  }

  const currentOutflow = BigInt(current.laneOutflowPiMicro[req.sourceLane] ?? '0');
  const laneCap = BigInt(laneCfg.outflowCapPiMicro);
  if (currentOutflow + req.amountPiMicro > laneCap) {
    return reject(
      `Outflow cap exceeded on ${req.sourceLane} (limit ${laneCap.toString()} micro-Pi).`,
    );
  }

  const sourceBalance = BigInt(current.laneBalancesPiMicro[req.sourceLane] ?? '0');
  if (req.amountPiMicro > sourceBalance) {
    return reject(
      `Insufficient simulated balance on ${req.sourceLane} (${sourceBalance.toString()} micro-Pi available).`,
    );
  }

  const sourceLocked = BigInt(current.sourceLockedPiMicro);
  const destMinted = BigInt(current.destMintedPiMicro);

  let nextSourceLocked = sourceLocked;
  let nextDestMinted = destMinted;

  if (req.direction === 'lock_and_mint') {
    nextSourceLocked = sourceLocked + req.amountPiMicro;
    nextDestMinted = destMinted + req.amountPiMicro;
  } else {
    if (req.amountPiMicro > destMinted || req.amountPiMicro > sourceLocked) {
      return reject(
        'Burn-and-release exceeds currently locked/minted bridged supply.',
      );
    }
    nextSourceLocked = sourceLocked - req.amountPiMicro;
    nextDestMinted = destMinted - req.amountPiMicro;
  }

  const nextTotalBridged = nextSourceLocked + nextDestMinted;
  if (nextSourceLocked !== nextDestMinted) {
    return reject('Conservation invariant violation: sourceLocked !== destMinted.');
  }

  const queuedMsg: BridgeMessage = {
    ...baseMsg,
    stage: 'QUEUED',
  };

  const nextState: BridgeState = {
    sourceLockedPiMicro: nextSourceLocked.toString(),
    destMintedPiMicro: nextDestMinted.toString(),
    totalBridgedSupplyPiMicro: nextTotalBridged.toString(),
    laneOutflowPiMicro: {
      ...current.laneOutflowPiMicro,
      [req.sourceLane]: (currentOutflow + req.amountPiMicro).toString(),
    },
    laneBalancesPiMicro: {
      ...current.laneBalancesPiMicro,
      [req.sourceLane]: (sourceBalance - req.amountPiMicro).toString(),
      [req.destLane]: (
        BigInt(current.laneBalancesPiMicro[req.destLane] ?? '0') + req.amountPiMicro
      ).toString(),
    },
    processedNonces: [...current.processedNonces, nonce],
    messages: [queuedMsg, ...current.messages].slice(0, 25),
    nextNonce: req.nonce ? current.nextNonce : current.nextNonce + 1,
  };

  return {
    accepted: true,
    nextState,
    message: queuedMsg,
  };
}

export function advanceMessageStage(
  state: BridgeState,
  messageId: string,
): BridgeState {
  return {
    ...state,
    messages: state.messages.map((msg) => {
      if (msg.id !== messageId) return msg;
      if (msg.stage === 'QUEUED') return { ...msg, stage: 'ATTESTED' };
      if (msg.stage === 'ATTESTED') return { ...msg, stage: 'FINALIZED' };
      return msg;
    }),
  };
}
