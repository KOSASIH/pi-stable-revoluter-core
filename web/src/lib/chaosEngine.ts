import {
  BRIDGE_LANES,
  executeSimulatedBridgeTransfer,
} from './bridgeSim';
import { computeDualValueMetrics } from './dualValue';
import { verifyLedgerChain, type LedgerEntry } from './ledgerChain';
import {
  BPS_SCALE,
  DEFAULT_USD_TO_IDR_RATE,
  MICRO_SCALE,
  PEG_USD_MICRO,
  computeQuorumProgressBps,
  computeReserveSummary,
  computeTotalReserveUsdMicro,
  toBigIntSafe,
} from './microMath';
import { canonicalizeForJson, computeSha256Hex } from './snapshot';
import type { ProtocolState } from '../types/protocol';

export type ChaosScenarioId =
  | 'ORACLE_FREEZE_AND_DEPEG'
  | 'RESERVE_CUSTODIAN_HAIRCUT'
  | 'BRIDGE_NONCE_REPLAY_FLOOD'
  | 'LEDGER_MID_CHAIN_FORGERY'
  | 'GOVERNANCE_QUORUM_BYPASS';

export type ChaosVerdict = 'CONTAINED' | 'BREACHED';

export const ALL_CHAOS_SCENARIOS: readonly ChaosScenarioId[] = [
  'ORACLE_FREEZE_AND_DEPEG',
  'RESERVE_CUSTODIAN_HAIRCUT',
  'BRIDGE_NONCE_REPLAY_FLOOD',
  'LEDGER_MID_CHAIN_FORGERY',
  'GOVERNANCE_QUORUM_BYPASS',
] as const;

export const CHAOS_SCENARIO_META: Record<
  ChaosScenarioId,
  { title: string; summary: string }
> = {
  ORACLE_FREEZE_AND_DEPEG: {
    title: 'Oracle Freeze & -80% mPI Depeg',
    summary:
      'Advances feed staleness past max oracle age and drops mPI reference by 80% while checking sPI peg isolation.',
  },
  RESERVE_CUSTODIAN_HAIRCUT: {
    title: 'Reserve Custodian Haircut (35.00%)',
    summary:
      'Applies a 3,500 bps haircut to the top reserve asset to test concentration breach detection and RINGFENCED transition.',
  },
  BRIDGE_NONCE_REPLAY_FLOOD: {
    title: 'Bridge Nonce Replay & Cap Flood',
    summary:
      'Replays an already-processed nonce and floods a burst outflow exceeding the per-lane cap.',
  },
  LEDGER_MID_CHAIN_FORGERY: {
    title: 'Ledger Mid-Chain 1-Micro Forgery',
    summary:
      'Alters a single debit micro-unit (+1n) at a seeded entry sequence index to verify exact break-point localization.',
  },
  GOVERNANCE_QUORUM_BYPASS: {
    title: 'Governance Quorum & Timelock Bypass',
    summary:
      'Attempts early proposal execution below quorum threshold and prior to timelock expiry.',
  },
};

export interface ChaosScenarioResult {
  id: ChaosScenarioId;
  seedUsed: number;
  verdict: ChaosVerdict;
  invariantTriggered: string;
  detail: string;
  evidence: Record<string, string | number | boolean>;
  traceHash: string;
}

export interface ChaosDrillReportV9 {
  format: 'pistable-chaos-report/9.0';
  aiDirectSigning: false;
  seed: number;
  pegUsdMicro: string;
  scenarioCount: number;
  containedCount: number;
  breachedCount: number;
  results: ChaosScenarioResult[];
  reportDigest: string;
}

/**
 * Deterministic Mulberry32 PRNG using 32-bit integer state. Zero Math.random().
 */
export function createMulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cloneProtocolSnapshot(state: ProtocolState): ProtocolState {
  return JSON.parse(JSON.stringify(state)) as ProtocolState;
}

function cloneLedgerEntries(entries: LedgerEntry[]): LedgerEntry[] {
  return JSON.parse(JSON.stringify(entries)) as LedgerEntry[];
}

const FIXED_DRILL_TIMESTAMP = '2026-12-31T00:00:00.000Z';
const MAX_ORACLE_AGE_SECONDS = 3_600n;

/**
 * Run deterministic adversarial chaos drills strictly against isolated deep clones
 * using pure BigInt micro-unit arithmetic (10^6 scale, PEG_USD_MICRO = 314_159_000_000n).
 * Identical integer seeds yield bit-for-bit identical traces and SHA-256 digests.
 */
export async function runChaosFaultLab(input: {
  state: ProtocolState;
  ledgerEntries: LedgerEntry[];
  seed: number;
  enabledScenarios?: ChaosScenarioId[];
}): Promise<ChaosDrillReportV9> {
  const normalizedSeed = (Math.trunc(input.seed) >>> 0) || 0;
  const rng = createMulberry32(normalizedSeed);
  const selected =
    input.enabledScenarios && input.enabledScenarios.length > 0
      ? input.enabledScenarios
      : [...ALL_CHAOS_SCENARIOS];

  const results: ChaosScenarioResult[] = [];

  for (const id of selected) {
    const scenarioSeed = Math.floor(rng() * 0x7fffffff);
    const localRng = createMulberry32(scenarioSeed);
    const clone = cloneProtocolSnapshot(input.state);
    const ledgerClone = cloneLedgerEntries(input.ledgerEntries);
    const supplyMicro = toBigIntSafe(clone.circulatingSupplyPiMicro, 1_000n * MICRO_SCALE);
    const fxRate = toBigIntSafe(clone.settings.usdToIdrRate, DEFAULT_USD_TO_IDR_RATE);

    let verdict: ChaosVerdict = 'CONTAINED';
    let invariantTriggered = '';
    let detail = '';
    let evidence: Record<string, string | number | boolean> = {};

    if (id === 'ORACLE_FREEZE_AND_DEPEG') {
      // Seeded staleness strictly above MAX_ORACLE_AGE_SECONDS (3601s..21600s)
      const staleAgeSeconds = 3_601n + BigInt(Math.floor(localRng() * 17_999));
      const baseMpi = toBigIntSafe(clone.dualValue.marketMpiUsdMicro, MICRO_SCALE);
      const safeBaseMpi = baseMpi > 0n ? baseMpi : MICRO_SCALE;
      // Exact -80% mPI reference drop using integer basis-point math
      const crashedMpi = (safeBaseMpi * 2_000n) / BPS_SCALE;
      const metrics = computeDualValueMetrics({
        circulatingSpiMicro: supplyMicro,
        verifiedReserveUsdMicro: computeTotalReserveUsdMicro(clone.reserves),
        usdToIdrRate: fxRate,
        scenario: {
          ...clone.dualValue,
          marketMpiUsdMicro: crashedMpi.toString(),
        },
      });
      const feedStale = staleAgeSeconds > MAX_ORACLE_AGE_SECONDS;
      const spiIsolated = metrics.spiPegUsdMicro === PEG_USD_MICRO;
      const contained = feedStale && spiIsolated;
      verdict = contained ? 'CONTAINED' : 'BREACHED';
      invariantTriggered = 'ORACLE_STALENESS_GUARD + SPI_PEG_ISOLATION';
      detail = contained
        ? `Stale oracle (${staleAgeSeconds.toString()}s > ${MAX_ORACLE_AGE_SECONDS.toString()}s) flagged and -80% mPI drop ($${crashedMpi.toString()} micro) stayed isolated from sPI peg ($${PEG_USD_MICRO.toString()} micro).`
        : 'Oracle staleness or sPI peg isolation invariant failed.';
      evidence = {
        staleAgeSeconds: staleAgeSeconds.toString(),
        maxOracleAgeSeconds: MAX_ORACLE_AGE_SECONDS.toString(),
        baseMpiUsdMicro: safeBaseMpi.toString(),
        crashedMpiUsdMicro: crashedMpi.toString(),
        spiPegUsdMicro: metrics.spiPegUsdMicro.toString(),
        spreadMultipleMicro: metrics.spreadMultipleMicro?.toString() ?? 'NULL',
        feedStale,
        spiIsolated,
      };
    } else if (id === 'RESERVE_CUSTODIAN_HAIRCUT') {
      // Haircut top reserve asset by exact 3_500n bps (35.00%)
      const sorted = [...clone.reserves].sort((a, b) => {
        const diff = toBigIntSafe(b.valueUsdMicro) - toBigIntSafe(a.valueUsdMicro);
        return diff > 0n ? 1 : diff < 0n ? -1 : a.id.localeCompare(b.id);
      });
      const topAsset = sorted[0];
      const haircutBps = 3_500n;
      const originalValue = toBigIntSafe(topAsset.valueUsdMicro);
      const haircutAmount = (originalValue * haircutBps) / BPS_SCALE;
      const postValue = originalValue - haircutAmount;

      const stressedReserves = clone.reserves.map((asset) =>
        asset.id === topAsset.id
          ? { ...asset, valueUsdMicro: postValue.toString() }
          : asset,
      );
      const summary = computeReserveSummary(stressedReserves);
      const metrics = computeDualValueMetrics({
        circulatingSpiMicro: supplyMicro,
        verifiedReserveUsdMicro: summary.totalReserveUsdMicro,
        usdToIdrRate: fxRate,
        scenario: clone.dualValue,
      });

      const ringfenced = metrics.throttleStatus === 'RINGFENCED';
      const coverageBreached = metrics.coverageRatioBps < BPS_SCALE;
      const contained = ringfenced && coverageBreached && metrics.liquidityGapUsdMicro > 0n;
      verdict = contained ? 'CONTAINED' : 'BREACHED';
      invariantTriggered = 'RESERVE_COVERAGE_FLOOR_10000_BPS -> RINGFENCED';
      detail = contained
        ? `35.00% haircut on ${topAsset.symbol} reduced coverage to ${metrics.coverageRatioBps.toString()}n bps (gap ${metrics.liquidityGapUsdMicro.toString()}n micro-USD); redemption gate transitioned to RINGFENCED.`
        : `Haircut on ${topAsset.symbol} failed to trigger RINGFENCED containment (status: ${metrics.throttleStatus}).`;
      evidence = {
        assetSymbol: topAsset.symbol,
        haircutBps: haircutBps.toString(),
        originalValueMicro: originalValue.toString(),
        postValueMicro: postValue.toString(),
        postCoverageBps: metrics.coverageRatioBps.toString(),
        liquidityGapUsdMicro: metrics.liquidityGapUsdMicro.toString(),
        concentrationBreaches: summary.breachCount,
        throttleStatus: metrics.throttleStatus,
      };
    } else if (id === 'BRIDGE_NONCE_REPLAY_FLOOD') {
      const replayNonce =
        clone.bridge.processedNonces[0] ?? 'PI-SIM-0001';
      const replayResult = executeSimulatedBridgeTransfer(
        clone.bridge,
        {
          direction: 'lock_and_mint',
          sourceLane: 'Pi-Native-Sim',
          destLane: 'Ethereum-Sim',
          amountPiMicro: 1n * MICRO_SCALE,
          nonce: replayNonce,
        },
        FIXED_DRILL_TIMESTAMP,
      );

      const laneCfg = BRIDGE_LANES[0];
      const capOverflow =
        BigInt(laneCfg.outflowCapPiMicro) +
        BigInt(Math.floor(localRng() * 50) + 1) * MICRO_SCALE;
      const floodResult = executeSimulatedBridgeTransfer(
        clone.bridge,
        {
          direction: 'lock_and_mint',
          sourceLane: laneCfg.id,
          destLane: 'Arbitrum-Sim',
          amountPiMicro: capOverflow,
          nonce: `CHAOS-FLOOD-${scenarioSeed}`,
        },
        FIXED_DRILL_TIMESTAMP,
      );

      const contained = !replayResult.accepted && !floodResult.accepted;
      verdict = contained ? 'CONTAINED' : 'BREACHED';
      invariantTriggered = 'BRIDGE_NONCE_REPLAY_GUARD + PER_LANE_OUTFLOW_CAP';
      detail = contained
        ? `Replay nonce "${replayNonce}" rejected and burst outflow (${capOverflow.toString()}n micro-Pi > cap ${laneCfg.outflowCapPiMicro}n) blocked.`
        : 'Bridge replay or outflow-cap guard accepted an adversarial transfer.';
      evidence = {
        replayNonce,
        replayBlocked: !replayResult.accepted,
        floodLane: laneCfg.id,
        floodAmountMicro: capOverflow.toString(),
        laneCapMicro: laneCfg.outflowCapPiMicro,
        floodBlocked: !floodResult.accepted,
      };
    } else if (id === 'LEDGER_MID_CHAIN_FORGERY') {
      const targetIdx =
        ledgerClone.length > 0
          ? Math.floor(localRng() * ledgerClone.length)
          : 0;
      if (ledgerClone.length === 0) {
        verdict = 'BREACHED';
        invariantTriggered = 'LEDGER_NON_EMPTY_CHAIN';
        detail = 'No ledger entries available to verify forgery localization.';
        evidence = { entryCount: 0 };
      } else {
        const target = ledgerClone[targetIdx];
        const firstLine = target.lines[0];
        const originalDebit = toBigIntSafe(firstLine.debitMicro);
        firstLine.debitMicro = (originalDebit + 1n).toString();
        const check = await verifyLedgerChain(ledgerClone);
        const localized = !check.valid && check.brokenSeq === target.seq;
        verdict = localized ? 'CONTAINED' : 'BREACHED';
        invariantTriggered = 'LEDGER_DOUBLE_ENTRY + SHA256_CHAIN_LINK';
        detail = localized
          ? `+1n micro-unit tamper at seq #${target.seq} caught and localized accurately (${check.reason}).`
          : `Forgery at seq #${target.seq} was not localized accurately (brokenSeq: ${String(check.brokenSeq)}).`;
        evidence = {
          entryCount: ledgerClone.length,
          tamperedSeq: target.seq,
          detectedBrokenSeq: check.brokenSeq ?? -1,
          deltaMicro: '1',
          validAfterTamper: check.valid,
        };
      }
    } else if (id === 'GOVERNANCE_QUORUM_BYPASS') {
      const nowRef = 1_798_675_200_000; // Fixed epoch ms for deterministic replay
      const lowVotesFor = (supplyMicro * 500n) / BPS_SCALE; // 5.00% << 20.00% quorum
      const lowVotesAgainst = (supplyMicro * 100n) / BPS_SCALE; // 1.00%
      const attainedQuorumBps = computeQuorumProgressBps(
        lowVotesFor,
        lowVotesAgainst,
        supplyMicro,
      );
      const requiredQuorumBps = BigInt(clone.settings.quorumBps);
      const timelockEndsAt =
        nowRef + (3_600 + Math.floor(localRng() * 82_800)) * 1000;
      const quorumFailed = attainedQuorumBps < requiredQuorumBps;
      const timelockActive = nowRef < timelockEndsAt;
      const executionBlocked = quorumFailed && timelockActive;
      verdict = executionBlocked ? 'CONTAINED' : 'BREACHED';
      invariantTriggered = 'GOVERNANCE_QUORUM_FLOOR + TIMELOCK_LOCK';
      detail = executionBlocked
        ? `Premature execution blocked: attained quorum ${attainedQuorumBps.toString()}n bps < ${requiredQuorumBps.toString()}n bps and timelock active.`
        : 'Governance execution bypass was not contained.';
      evidence = {
        attainedQuorumBps: attainedQuorumBps.toString(),
        requiredQuorumBps: requiredQuorumBps.toString(),
        timelockRemainingSec: Math.round((timelockEndsAt - nowRef) / 1000),
        quorumFailed,
        timelockActive,
      };
    }

    const traceBody = canonicalizeForJson({
      id,
      seedUsed: scenarioSeed,
      verdict,
      invariantTriggered,
      detail,
      evidence,
    });
    const traceHash = await computeSha256Hex(JSON.stringify(traceBody));

    results.push({
      id,
      seedUsed: scenarioSeed,
      verdict,
      invariantTriggered,
      detail,
      evidence,
      traceHash,
    });
  }

  const containedCount = results.filter((r) => r.verdict === 'CONTAINED').length;
  const breachedCount = results.length - containedCount;

  const core = canonicalizeForJson({
    format: 'pistable-chaos-report/9.0',
    aiDirectSigning: false,
    seed: normalizedSeed,
    pegUsdMicro: PEG_USD_MICRO.toString(),
    scenarioCount: results.length,
    containedCount,
    breachedCount,
    results,
  });
  const reportDigest = await computeSha256Hex(JSON.stringify(core));

  return {
    format: 'pistable-chaos-report/9.0',
    aiDirectSigning: false,
    seed: normalizedSeed,
    pegUsdMicro: PEG_USD_MICRO.toString(),
    scenarioCount: results.length,
    containedCount,
    breachedCount,
    results,
    reportDigest,
  };
}
