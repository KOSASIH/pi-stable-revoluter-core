import type { ProtocolState } from '../types/protocol';
import {
  DEFAULT_USD_TO_IDR_RATE,
  MICRO_SCALE,
  PEG_USD_MICRO,
} from '../lib/microMath';
import { createInitialBridgeState } from '../lib/bridgeSim';
import { createDefaultPolicyRuleset } from '../lib/policyEngine';
import { createDefaultDualValueScenario } from '../lib/dualValue';
import { createInitialClearingState } from '../lib/clearingEngine';
import { createInitialGlobalRoutingState } from '../lib/globalRoutingEngine';

export const STORAGE_KEY_V1 = 'pistable_web_v1';
export const STORAGE_KEY_V2 = 'pistable_web_v2';
export const STORAGE_KEY_V3 = 'pistable_web_v3';
export const STORAGE_KEY_V4 = 'pistable_web_v4';
export const STORAGE_KEY_V5 = 'pistable_web_v5';
export const STORAGE_KEY_V6 = 'pistable_web_v6';
export const STORAGE_KEY_V7 = 'pistable_web_v7';
export const STORAGE_KEY_V8 = 'pistable_web_v8';
export const STORAGE_KEY_V9 = 'pistable_web_v9';
export const STORAGE_KEY_V10 = 'pistable_web_v10';
export const STORAGE_KEY_V11 = 'pistable_web_v11';
export const STORAGE_KEY_V12 = 'pistable_web_v12';
export const STORAGE_KEY_BACKUP_V2 = 'pistable_web_backup_v2';
export const STORAGE_KEY_BACKUP_V3 = 'pistable_web_backup_v3';
export const STORAGE_KEY_BACKUP_V4 = 'pistable_web_backup_v4';
export const STORAGE_KEY_BACKUP_V5 = 'pistable_web_backup_v5';
export const STORAGE_KEY_BACKUP_V6 = 'pistable_web_backup_v6';
export const STORAGE_KEY_BACKUP_V7 = 'pistable_web_backup_v7';
export const STORAGE_KEY_BACKUP_V8 = 'pistable_web_backup_v8';
export const STORAGE_KEY_BACKUP_V9 = 'pistable_web_backup_v9';
export const STORAGE_KEY_BACKUP_V10 = 'pistable_web_backup_v10';
export const STORAGE_KEY_BACKUP_V11 = 'pistable_web_backup_v11';
export const STORAGE_KEY_BACKUP_V12 = 'pistable_web_backup_v12';
export const STORAGE_KEY = 'pistable_web_v13';
export const SCHEMA_VERSION = '13.0';

export function createDefaultState(nowMs = Date.now()): ProtocolState {
  const isoNow = new Date(nowMs).toISOString();

  // Default circulating supply: 1,000 Pi => liability = $314,159,000
  const supplyPiMicro = 1_000n * MICRO_SCALE;
  // Slightly above peg initially (+0.38% within 0.50% deadband)
  const marketPriceUsdMicro = PEG_USD_MICRO + 1_193_804_200n;
  // Total reserves = $345,574,900 (~110.00% collateralization)
  const reserveUsdTotal = 345_574_900n * MICRO_SCALE;

  return {
    schemaVersion: SCHEMA_VERSION,
    updatedAt: isoNow,
    circulatingSupplyPiMicro: supplyPiMicro.toString(),
    marketPriceUsdMicro: marketPriceUsdMicro.toString(),
    lastAdjustmentPiMicro: '0',
    reserves: [
      {
        id: 'tbill-us',
        symbol: 'TBILL',
        name: 'Short-Term US Treasury Bills',
        category: 'treasury',
        valueUsdMicro: (138_229_960n * MICRO_SCALE).toString(), // 40%
        targetWeightBps: 4000,
        concentrationLimitBps: 4500,
        lastAttestedAt: isoNow,
        sourceLabel: 'Simulated custodian ledger',
      },
      {
        id: 'usdc-liq',
        symbol: 'USDC',
        name: 'USD Coin Liquidity Buffer',
        category: 'cash',
        valueUsdMicro: (86_393_725n * MICRO_SCALE).toString(), // 25%
        targetWeightBps: 2500,
        concentrationLimitBps: 3500,
        lastAttestedAt: isoNow,
        sourceLabel: 'Simulated settlement vault',
      },
      {
        id: 'xau-paxg',
        symbol: 'XAU',
        name: 'Tokenized Physical Gold Reserve',
        category: 'commodity',
        valueUsdMicro: (69_114_980n * MICRO_SCALE).toString(), // 20%
        targetWeightBps: 2000,
        concentrationLimitBps: 2500,
        lastAttestedAt: isoNow,
        sourceLabel: 'Simulated vault attestation',
      },
      {
        id: 'eth-col',
        symbol: 'ETH',
        name: 'Staked Ether Strategic Collateral',
        category: 'crypto',
        valueUsdMicro: (51_836_235n * MICRO_SCALE).toString(), // 15%
        targetWeightBps: 1500,
        concentrationLimitBps: 2000,
        lastAttestedAt: isoNow,
        sourceLabel: 'Simulated multi-sig escrow',
      },
    ],
    pegHistory: [
      {
        id: 'h-1',
        label: 'T-5',
        marketPriceUsdMicro: (PEG_USD_MICRO - 2_827_431_000n).toString(),
        supplyPiMicro: (990n * MICRO_SCALE).toString(),
        reserveUsdMicro: (342_000_000n * MICRO_SCALE).toString(),
        action: 'initial',
      },
      {
        id: 'h-2',
        label: 'T-4',
        marketPriceUsdMicro: (PEG_USD_MICRO - 1_570_795_000n).toString(),
        supplyPiMicro: (995n * MICRO_SCALE).toString(),
        reserveUsdMicro: (343_100_000n * MICRO_SCALE).toString(),
        action: 'burn',
      },
      {
        id: 'h-3',
        label: 'T-3',
        marketPriceUsdMicro: (PEG_USD_MICRO + 628_318_000n).toString(),
        supplyPiMicro: (998n * MICRO_SCALE).toString(),
        reserveUsdMicro: (344_250_000n * MICRO_SCALE).toString(),
        action: 'hold',
      },
      {
        id: 'h-4',
        label: 'T-2',
        marketPriceUsdMicro: (PEG_USD_MICRO + 2_199_113_000n).toString(),
        supplyPiMicro: (1_000n * MICRO_SCALE).toString(),
        reserveUsdMicro: reserveUsdTotal.toString(),
        action: 'mint',
      },
      {
        id: 'h-5',
        label: 'T-1',
        marketPriceUsdMicro: marketPriceUsdMicro.toString(),
        supplyPiMicro: supplyPiMicro.toString(),
        reserveUsdMicro: reserveUsdTotal.toString(),
        action: 'hold',
      },
    ],
    proposals: [
      {
        id: 1,
        title: 'Increase Treasury Bill Reserve Cap to 50%',
        description:
          'Raise the maximum concentration limit for short-term US Treasury Bills from 45% to 50% to strengthen yield-bearing liquidity coverage.',
        proposer: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F',
        votesForMicro: (185n * MICRO_SCALE).toString(),
        votesAgainstMicro: (32n * MICRO_SCALE).toString(),
        votingEndsAt: nowMs + 4 * 24 * 60 * 60 * 1000,
        timelockEndsAt: nowMs + 6 * 24 * 60 * 60 * 1000,
        status: 'Active',
        hasVoted: false,
        userSupport: null,
        createdAt: nowMs - 2 * 24 * 60 * 60 * 1000,
      },
      {
        id: 2,
        title: 'Tighten Peg Adjustment Deadband to 0.35%',
        description:
          'Reduce the supply-adjustment deadband threshold from 50 bps to 35 bps during periods of heightened macro volatility.',
        proposer: '0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc',
        votesForMicro: (210n * MICRO_SCALE).toString(),
        votesAgainstMicro: (14n * MICRO_SCALE).toString(),
        votingEndsAt: nowMs - 2 * 60 * 60 * 1000,
        timelockEndsAt: nowMs + 45 * 60 * 1000, // 45-min active timelock countdown
        status: 'Pending',
        hasVoted: true,
        userSupport: true,
        createdAt: nowMs - 7 * 24 * 60 * 60 * 1000,
      },
      {
        id: 3,
        title: 'Approve Multi-Asset Proof of Reserve Audit Schema',
        description:
          'Standardize canonical SHA-256 JSON export format for quarterly independent reserve attestations.',
        proposer: '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC',
        votesForMicro: (265n * MICRO_SCALE).toString(),
        votesAgainstMicro: (9n * MICRO_SCALE).toString(),
        votingEndsAt: nowMs - 5 * 24 * 60 * 60 * 1000,
        timelockEndsAt: nowMs - 3 * 24 * 60 * 60 * 1000,
        status: 'Executed',
        hasVoted: true,
        userSupport: true,
        createdAt: nowMs - 12 * 24 * 60 * 60 * 1000,
      },
    ],
    stressHistory: [],
    bridge: createInitialBridgeState(),
    porSnapshots: [],
    ledgerEntries: [],
    readinessReports: [],
    policy: createDefaultPolicyRuleset(),
    benchmarkHistory: [],
    dualValue: createDefaultDualValueScenario(),
    chaosHistory: [],
    epochSeals: [],
    clearing: createInitialClearingState(),
    zkSnapshots: [],
    invariantRuns: [],
    routing: createInitialGlobalRoutingState(),
    settings: {
      locale: 'en',
      currency: 'USD',
      usdToIdrRate: DEFAULT_USD_TO_IDR_RATE.toString(),
      quorumBps: 2000, // 20.00% matches repository Governance deployment quorum example
      deadbandBps: 50, // 0.50%
      adjustmentFactorBps: 5000, // 50.00%
    },
  };
}
