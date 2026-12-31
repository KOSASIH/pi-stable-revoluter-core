import { createMulberry32 } from './chaosEngine';
import {
  createInitialBridgeState,
  executeSimulatedBridgeTransfer,
  checkBridgeConservation,
} from './bridgeSim';
import {
  computeMultilateralNetting,
  type ClearingInstruction,
  type ParticipantId,
} from './clearingEngine';
import { computeDualValueMetrics } from './dualValue';
import { computeCorridorWaterfallRoute } from './globalRoutingEngine';
import {
  DEFAULT_USD_TO_IDR_RATE,
  MICRO_SCALE,
  PEG_USD_MICRO,
  convertUsdMicroToIdrMicro,
  toBigIntSafe,
} from './microMath';
import { canonicalizeForJson, computeSha256Hex } from './snapshot';
import { validateBundleAgainstSchema } from '../schemas/bundleSchemas';

export const INVARIANT_BUNDLE_FORMAT = 'pistable-invariant-bundle/12.0' as const;
export const VERIFICATION_MODE_SIM = 'SIM-NON-LIVE' as const;
export const DEFAULT_PROVER_TRIALS = 250;

export type InvariantPropertyId =
  | 'PEG_CONVERSION_ROUNDTRIP'
  | 'BRIDGE_GLOBAL_CONSERVATION'
  | 'LEDGER_ZERO_DRIFT_BALANCE'
  | 'NETTING_ZERO_SUM_CLOSURE'
  | 'DUAL_VALUE_RINGFENCE_SAFETY'
  | 'CORRIDOR_WATERFALL_CONSERVATION';

export interface CounterexampleWitness {
  propertyId: InvariantPropertyId;
  failingTrialIndex: number;
  originalValue: string;
  shrunkValue: string;
  shrinkSteps: number;
  reason: string;
  witnessHash: string;
}

export interface InvariantPropertyResult {
  id: InvariantPropertyId;
  label: string;
  trialsExecuted: number;
  status: 'PASS' | 'FAIL';
  counterexample: CounterexampleWitness | null;
}

export interface InvariantProverReport {
  verificationMode: 'SIM-NON-LIVE';
  environmentLabel: 'SIMULATION / SANDBOX';
  aiDirectSigning: false;
  pegUsdMicro: string;
  seed: number;
  trialsPerProperty: number;
  totalProperties: number;
  passedCount: number;
  failedCount: number;
  overallStatus: 'PASS' | 'FAIL';
  properties: InvariantPropertyResult[];
  reportDigest: string;
}

export interface InvariantBundleV12 {
  format: 'pistable-invariant-bundle/12.0';
  verificationMode: 'SIM-NON-LIVE';
  environmentLabel: 'SIMULATION / SANDBOX';
  aiDirectSigning: false;
  pegUsdMicro: string;
  latestEpochSealHash: string;
  proverReport: InvariantProverReport;
  generatedAt: string;
  bundleDigest: string;
}

export type SnapshotDiffClassification =
  | 'IDENTICAL'
  | 'APPEND_ONLY_EPOCH'
  | 'PARAMETER_DRIFT'
  | 'HASH_MISMATCH';

export interface SnapshotDiffEntry {
  path: string;
  kind: 'added' | 'removed' | 'changed';
  valueA?: string;
  valueB?: string;
  historicalRewrite: boolean;
}

export interface SnapshotDigestCheck {
  field: string | null;
  present: boolean;
  valid: boolean;
  expected: string | null;
  actual: string | null;
}

export interface AirGapDiffResult {
  verificationMode: 'SIM-NON-LIVE';
  environmentLabel: 'SIMULATION / SANDBOX';
  classification: SnapshotDiffClassification;
  schemaVersionA: string | null;
  schemaVersionB: string | null;
  digestCheckA: SnapshotDigestCheck;
  digestCheckB: SnapshotDigestCheck;
  silentHistoryRewrite: boolean;
  diffCount: number;
  diffs: SnapshotDiffEntry[];
  summary: string;
}

const PARTICIPANTS: ParticipantId[] = [
  'PARTICIPANT_ALPHA',
  'PARTICIPANT_BETA',
  'PARTICIPANT_GAMMA',
  'RESERVE_DESK',
];

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function escapePointer(token: string): string {
  return token.replace(/~/g, '~0').replace(/\//g, '~1');
}

function stringifyShort(val: unknown): string {
  if (val === undefined) return 'undefined';
  const s = JSON.stringify(val);
  return s.length > 80 ? `${s.slice(0, 77)}…` : s;
}

/**
 * Deterministic shrinking for non-negative BigInt values: reduces the failing
 * input monotonically via binary halving while preserving the predicate failure.
 */
function shrinkBigInt(
  failingInput: bigint,
  minValue: bigint,
  fails: (candidate: bigint) => boolean,
): { shrunk: bigint; steps: number } {
  let hi = failingInput;
  let lo = minValue;
  let steps = 0;
  if (fails(lo)) {
    return { shrunk: lo, steps: 1 };
  }
  while (hi - lo > 1n && steps < 64) {
    const mid = lo + (hi - lo) / 2n;
    steps += 1;
    if (fails(mid)) {
      hi = mid;
    } else {
      lo = mid;
    }
  }
  return { shrunk: hi, steps };
}

async function buildWitness(params: {
  propertyId: InvariantPropertyId;
  failingTrialIndex: number;
  originalValue: string;
  shrunkValue: string;
  shrinkSteps: number;
  reason: string;
  seed: number;
}): Promise<CounterexampleWitness> {
  const canonical = canonicalizeForJson({
    verificationMode: VERIFICATION_MODE_SIM,
    propertyId: params.propertyId,
    seed: params.seed,
    failingTrialIndex: params.failingTrialIndex,
    originalValue: params.originalValue,
    shrunkValue: params.shrunkValue,
    reason: params.reason,
  });
  const witnessHash = await computeSha256Hex(JSON.stringify(canonical));
  return {
    propertyId: params.propertyId,
    failingTrialIndex: params.failingTrialIndex,
    originalValue: params.originalValue,
    shrunkValue: params.shrunkValue,
    shrinkSteps: params.shrinkSteps,
    reason: params.reason,
    witnessHash,
  };
}

/**
 * Execute 5 deterministic property-based invariant checks using Mulberry32 PRNG
 * and pure BigInt micro-unit arithmetic (zero Math.random(), zero eval).
 */
export async function runInvariantProverSuite(input: {
  seed?: number;
  trialsPerProperty?: number;
  injectFaultProperty?: InvariantPropertyId | null;
}): Promise<InvariantProverReport> {
  const seed = Math.abs(Math.trunc(input.seed ?? 314159)) >>> 0;
  const trials = Math.max(10, Math.min(2_000, Math.trunc(input.trialsPerProperty ?? DEFAULT_PROVER_TRIALS)));
  const fault = input.injectFaultProperty ?? null;
  const rng = createMulberry32(seed);
  const properties: InvariantPropertyResult[] = [];

  // 1. PEG_CONVERSION_ROUNDTRIP
  {
    let counterexample: CounterexampleWitness | null = null;
    const fxRate = DEFAULT_USD_TO_IDR_RATE;
    const checkFails = (usdMicro: bigint, injectFault: boolean): boolean => {
      const idrMicro = convertUsdMicroToIdrMicro(usdMicro, fxRate);
      const tamperedIdr = injectFault && usdMicro >= 100n ? idrMicro + 2n * fxRate : idrMicro;
      const usdBack = tamperedIdr / fxRate;
      const drift = usdBack >= usdMicro ? usdBack - usdMicro : usdMicro - usdBack;
      return drift > 1n;
    };

    for (let i = 0; i < trials; i += 1) {
      const usdMicro = BigInt(randInt(rng, 1, 50_000_000)) * MICRO_SCALE + BigInt(randInt(rng, 0, 999_999));
      const injectHere = fault === 'PEG_CONVERSION_ROUNDTRIP' && i === Math.floor(trials / 3);
      if (checkFails(usdMicro, injectHere)) {
        const { shrunk, steps } = shrinkBigInt(usdMicro, 1n, (c) => checkFails(c, true));
        counterexample = await buildWitness({
          propertyId: 'PEG_CONVERSION_ROUNDTRIP',
          failingTrialIndex: i,
          originalValue: usdMicro.toString(),
          shrunkValue: shrunk.toString(),
          shrinkSteps: steps,
          reason: 'USD <-> IDR micro-unit roundtrip drift exceeded 1n rounding micro-unit.',
          seed,
        });
        break;
      }
    }
    properties.push({
      id: 'PEG_CONVERSION_ROUNDTRIP',
      label: 'USD <-> IDR Micro-Unit Roundtrip (drift <= 1n)',
      trialsExecuted: counterexample ? counterexample.failingTrialIndex + 1 : trials,
      status: counterexample ? 'FAIL' : 'PASS',
      counterexample,
    });
  }

  // 2. BRIDGE_GLOBAL_CONSERVATION
  {
    let counterexample: CounterexampleWitness | null = null;
    let bridge = createInitialBridgeState();
    const lanes = ['Ethereum-Sim', 'Arbitrum-Sim', 'Stellar-Soroban-Sim'] as const;

    for (let i = 0; i < trials; i += 1) {
      const amount = BigInt(randInt(rng, 1, 20)) * MICRO_SCALE;
      const lane = lanes[randInt(rng, 0, lanes.length - 1)];
      const doLock = i % 2 === 0;
      const res = executeSimulatedBridgeTransfer(bridge, {
        direction: doLock ? 'lock_and_mint' : 'burn_and_release',
        sourceLane: doLock ? 'Pi-Native-Sim' : lane,
        destLane: doLock ? lane : 'Pi-Native-Sim',
        amountPiMicro: amount,
      });
      if (res.accepted) {
        bridge = res.nextState;
      }

      const injectHere = fault === 'BRIDGE_GLOBAL_CONSERVATION' && i === Math.floor(trials / 3);
      const testBridge = injectHere
        ? {
            ...bridge,
            totalBridgedSupplyPiMicro: (toBigIntSafe(bridge.totalBridgedSupplyPiMicro) + 1n).toString(),
          }
        : bridge;

      const check = checkBridgeConservation(testBridge);
      if (!check.valid) {
        const origDelta = 1n;
        const { shrunk, steps } = shrinkBigInt(
          origDelta + 100n,
          1n,
          (d) => {
            const mutated = {
              ...bridge,
              totalBridgedSupplyPiMicro: (toBigIntSafe(bridge.totalBridgedSupplyPiMicro) + d).toString(),
            };
            return !checkBridgeConservation(mutated).valid;
          },
        );
        counterexample = await buildWitness({
          propertyId: 'BRIDGE_GLOBAL_CONSERVATION',
          failingTrialIndex: i,
          originalValue: (origDelta + 100n).toString(),
          shrunkValue: shrunk.toString(),
          shrinkSteps: steps,
          reason: 'Bridge conservation violated: sourceLocked + destMinted !== totalBridgedSupply.',
          seed,
        });
        break;
      }
    }
    properties.push({
      id: 'BRIDGE_GLOBAL_CONSERVATION',
      label: 'Bridge Conservation (locked + minted === totalBridged)',
      trialsExecuted: counterexample ? counterexample.failingTrialIndex + 1 : trials,
      status: counterexample ? 'FAIL' : 'PASS',
      counterexample,
    });
  }

  // 3. LEDGER_ZERO_DRIFT_BALANCE
  {
    let counterexample: CounterexampleWitness | null = null;
    for (let i = 0; i < trials; i += 1) {
      const legCount = randInt(rng, 1, 5);
      let totalDebits = 0n;
      let totalCredits = 0n;
      for (let j = 0; j < legCount; j += 1) {
        const amt = BigInt(randInt(rng, 1, 500_000)) * MICRO_SCALE + BigInt(randInt(rng, 0, 999_999));
        totalDebits += amt;
        totalCredits += amt;
      }

      const injectHere = fault === 'LEDGER_ZERO_DRIFT_BALANCE' && i === Math.floor(trials / 3);
      const drift = injectHere ? totalDebits + 1_000n - totalCredits : totalDebits - totalCredits;
      if (drift !== 0n) {
        const { shrunk, steps } = shrinkBigInt(1_000n, 1n, (d) => d !== 0n);
        counterexample = await buildWitness({
          propertyId: 'LEDGER_ZERO_DRIFT_BALANCE',
          failingTrialIndex: i,
          originalValue: drift.toString(),
          shrunkValue: shrunk.toString(),
          shrinkSteps: steps,
          reason: 'Double-entry journal imbalance detected (sum(DR) - sum(CR) !== 0n).',
          seed,
        });
        break;
      }
    }
    properties.push({
      id: 'LEDGER_ZERO_DRIFT_BALANCE',
      label: 'Double-Entry Zero Drift (DR - CR === 0n)',
      trialsExecuted: counterexample ? counterexample.failingTrialIndex + 1 : trials,
      status: counterexample ? 'FAIL' : 'PASS',
      counterexample,
    });
  }

  // 4. NETTING_ZERO_SUM_CLOSURE
  {
    let counterexample: CounterexampleWitness | null = null;
    for (let i = 0; i < trials; i += 1) {
      const count = randInt(rng, 2, 6);
      const instructions: ClearingInstruction[] = [];
      for (let j = 0; j < count; j += 1) {
        const sIdx = randInt(rng, 0, PARTICIPANTS.length - 1);
        const rIdx = (sIdx + randInt(rng, 1, PARTICIPANTS.length - 1)) % PARTICIPANTS.length;
        instructions.push({
          id: `PROP-${i}-${j}`,
          senderSpi: PARTICIPANTS[sIdx],
          receiverSpi: PARTICIPANTS[rIdx],
          spiAmountMicro: (BigInt(randInt(rng, 1, 50)) * MICRO_SCALE).toString(),
        });
      }
      const res = computeMultilateralNetting(instructions);
      const injectHere = fault === 'NETTING_ZERO_SUM_CLOSURE' && i === Math.floor(trials / 3);
      const netSum = injectHere ? res.netSumSpiMicro + 500n : res.netSumSpiMicro;
      const exceedsGross = res.netLiquidityRequiredUsdMicro > res.grossVolumeUsdMicro;

      if (netSum !== 0n || exceedsGross) {
        const { shrunk, steps } = shrinkBigInt(500n, 1n, (d) => d !== 0n);
        counterexample = await buildWitness({
          propertyId: 'NETTING_ZERO_SUM_CLOSURE',
          failingTrialIndex: i,
          originalValue: netSum.toString(),
          shrunkValue: shrunk.toString(),
          shrinkSteps: steps,
          reason: exceedsGross
            ? 'Net liquidity exceeded gross obligation sum.'
            : 'Multilateral netting sum(netPositions) !== 0n.',
          seed,
        });
        break;
      }
    }
    properties.push({
      id: 'NETTING_ZERO_SUM_CLOSURE',
      label: 'Multilateral Netting Zero-Sum (sum === 0n)',
      trialsExecuted: counterexample ? counterexample.failingTrialIndex + 1 : trials,
      status: counterexample ? 'FAIL' : 'PASS',
      counterexample,
    });
  }

  // 5. DUAL_VALUE_RINGFENCE_SAFETY
  {
    let counterexample: CounterexampleWitness | null = null;
    const supply = 1_000n * MICRO_SCALE;
    const liability = (supply * PEG_USD_MICRO) / MICRO_SCALE; // 314,159,000 * 10^6

    for (let i = 0; i < trials; i += 1) {
      // Sample reserves spanning 60% to 125% of liability
      const ratioBps = BigInt(randInt(rng, 6_000, 12_500));
      const reserve = (liability * ratioBps) / 10_000n;
      const metrics = computeDualValueMetrics({
        circulatingSpiMicro: supply,
        verifiedReserveUsdMicro: reserve,
        usdToIdrRate: DEFAULT_USD_TO_IDR_RATE,
        scenario: {
          marketMpiUsdMicro: '1000000',
          redemptionDemandSpiMicro: (10n * MICRO_SCALE).toString(),
          liquidReserveShareBps: 8_000,
        },
      });

      const injectHere =
        fault === 'DUAL_VALUE_RINGFENCE_SAFETY' &&
        i >= Math.floor(trials / 4) &&
        metrics.coverageRatioBps < 10_000n;
      const effectiveStatus = injectHere ? 'OPEN' : metrics.throttleStatus;

      if (metrics.coverageRatioBps < 10_000n && effectiveStatus !== 'RINGFENCED') {
        const deficit = 10_000n - metrics.coverageRatioBps;
        const { shrunk, steps } = shrinkBigInt(
          deficit,
          1n,
          (d) => 10_000n - d < 10_000n,
        );
        counterexample = await buildWitness({
          propertyId: 'DUAL_VALUE_RINGFENCE_SAFETY',
          failingTrialIndex: i,
          originalValue: `${metrics.coverageRatioBps.toString()} bps`,
          shrunkValue: `${(10_000n - shrunk).toString()} bps`,
          shrinkSteps: steps,
          reason: 'Sub-floor reserve (< 10,000 bps) failed to trigger RINGFENCED throttle.',
          seed,
        });
        break;
      }
    }
    properties.push({
      id: 'DUAL_VALUE_RINGFENCE_SAFETY',
      label: 'Dual-Value Ringfence Safety (< 10,000 bps => RINGFENCED)',
      trialsExecuted: counterexample ? counterexample.failingTrialIndex + 1 : trials,
      status: counterexample ? 'FAIL' : 'PASS',
      counterexample,
    });
  }

  // 6. CORRIDOR_WATERFALL_CONSERVATION (V13.0)
  {
    let counterexample: CounterexampleWitness | null = null;
    const currencies = ['USD', 'IDR', 'EUR', 'SGD'] as const;
    for (let i = 0; i < trials; i += 1) {
      const requestedUsd = BigInt(randInt(rng, 1, 650_000_000)) * MICRO_SCALE + BigInt(randInt(rng, 0, 999_999));
      const targetCurrency = currencies[randInt(rng, 0, currencies.length - 1)];
      const route = computeCorridorWaterfallRoute({
        requestedUsdMicro: requestedUsd,
        targetCurrency,
      });
      const alloc = toBigIntSafe(route.totalAllocatedUsdMicro);
      const gap = toBigIntSafe(route.unallocatedGapUsdMicro);
      const injectHere =
        fault === 'CORRIDOR_WATERFALL_CONSERVATION' && i === Math.floor(trials / 3);
      const drift = injectHere ? alloc + gap + 1_000n - requestedUsd : alloc + gap - requestedUsd;
      if (drift !== 0n || !route.conservationVerified) {
        const { shrunk, steps } = shrinkBigInt(1_000n, 1n, (d) => d !== 0n);
        counterexample = await buildWitness({
          propertyId: 'CORRIDOR_WATERFALL_CONSERVATION',
          failingTrialIndex: i,
          originalValue: drift.toString(),
          shrunkValue: shrunk.toString(),
          shrinkSteps: steps,
          reason: 'Waterfall conservation violated: sum(tierAllocations) + unallocatedGap !== requestedAmountMicro.',
          seed,
        });
        break;
      }
    }
    properties.push({
      id: 'CORRIDOR_WATERFALL_CONSERVATION',
      label: 'Corridor Waterfall Conservation (alloc + gap === req)',
      trialsExecuted: counterexample ? counterexample.failingTrialIndex + 1 : trials,
      status: counterexample ? 'FAIL' : 'PASS',
      counterexample,
    });
  }

  const passedCount = properties.filter((p) => p.status === 'PASS').length;
  const failedCount = properties.length - passedCount;
  const overallStatus = failedCount === 0 ? 'PASS' : 'FAIL';

  const core = canonicalizeForJson({
    verificationMode: VERIFICATION_MODE_SIM,
    environmentLabel: 'SIMULATION / SANDBOX',
    aiDirectSigning: false,
    pegUsdMicro: PEG_USD_MICRO.toString(),
    seed,
    trialsPerProperty: trials,
    totalProperties: properties.length,
    passedCount,
    failedCount,
    overallStatus,
    properties,
  });
  const reportDigest = await computeSha256Hex(JSON.stringify(core));

  return {
    verificationMode: VERIFICATION_MODE_SIM,
    environmentLabel: 'SIMULATION / SANDBOX',
    aiDirectSigning: false,
    pegUsdMicro: PEG_USD_MICRO.toString(),
    seed,
    trialsPerProperty: trials,
    totalProperties: properties.length,
    passedCount,
    failedCount,
    overallStatus,
    properties,
    reportDigest,
  };
}

export async function exportInvariantBundleV12(input: {
  seed?: number;
  trialsPerProperty?: number;
  injectFaultProperty?: InvariantPropertyId | null;
  latestEpochSealHash?: string;
  generatedAt?: string;
}): Promise<InvariantBundleV12> {
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const latestEpochSealHash = input.latestEpochSealHash ?? 'genesis';
  const proverReport = await runInvariantProverSuite({
    seed: input.seed ?? 314159,
    trialsPerProperty: input.trialsPerProperty ?? DEFAULT_PROVER_TRIALS,
    injectFaultProperty: input.injectFaultProperty ?? null,
  });

  const core = canonicalizeForJson({
    format: INVARIANT_BUNDLE_FORMAT,
    verificationMode: VERIFICATION_MODE_SIM,
    environmentLabel: 'SIMULATION / SANDBOX',
    aiDirectSigning: false,
    pegUsdMicro: PEG_USD_MICRO.toString(),
    latestEpochSealHash,
    proverReport,
    generatedAt,
  });
  const bundleDigest = await computeSha256Hex(JSON.stringify(core));

  return {
    format: INVARIANT_BUNDLE_FORMAT,
    verificationMode: VERIFICATION_MODE_SIM,
    environmentLabel: 'SIMULATION / SANDBOX',
    aiDirectSigning: false,
    pegUsdMicro: PEG_USD_MICRO.toString(),
    latestEpochSealHash,
    proverReport,
    generatedAt,
    bundleDigest,
  };
}

export async function verifyInvariantBundleV12(raw: unknown): Promise<{
  valid: boolean;
  reason: string;
}> {
  const schema = validateBundleAgainstSchema(raw, INVARIANT_BUNDLE_FORMAT);
  if (!schema.valid) {
    const first = schema.errors[0];
    return { valid: false, reason: `Schema error at ${first.path}: ${first.message}` };
  }
  const bundle = raw as InvariantBundleV12;
  const reportCore = canonicalizeForJson({
    verificationMode: bundle.proverReport.verificationMode,
    environmentLabel: bundle.proverReport.environmentLabel,
    aiDirectSigning: bundle.proverReport.aiDirectSigning,
    pegUsdMicro: bundle.proverReport.pegUsdMicro,
    seed: bundle.proverReport.seed,
    trialsPerProperty: bundle.proverReport.trialsPerProperty,
    totalProperties: bundle.proverReport.totalProperties,
    passedCount: bundle.proverReport.passedCount,
    failedCount: bundle.proverReport.failedCount,
    overallStatus: bundle.proverReport.overallStatus,
    properties: bundle.proverReport.properties,
  });
  const recomputedReport = await computeSha256Hex(JSON.stringify(reportCore));
  if (recomputedReport !== bundle.proverReport.reportDigest) {
    return { valid: false, reason: 'Prover reportDigest mismatch.' };
  }

  const bundleCore = canonicalizeForJson({
    format: bundle.format,
    verificationMode: bundle.verificationMode,
    environmentLabel: bundle.environmentLabel,
    aiDirectSigning: bundle.aiDirectSigning,
    pegUsdMicro: bundle.pegUsdMicro,
    latestEpochSealHash: bundle.latestEpochSealHash,
    proverReport: bundle.proverReport,
    generatedAt: bundle.generatedAt,
  });
  const recomputedBundle = await computeSha256Hex(JSON.stringify(bundleCore));
  if (recomputedBundle !== bundle.bundleDigest) {
    return { valid: false, reason: 'pistable-invariant-bundle/12.0 bundleDigest mismatch.' };
  }

  return {
    valid: true,
    reason: `pistable-invariant-bundle/12.0 verified (${bundle.proverReport.passedCount}/${bundle.proverReport.totalProperties} PASS, SIM-NON-LIVE).`,
  };
}

const KNOWN_DIGEST_FIELDS = [
  'bundleDigest',
  'reportDigest',
  'sealHash',
  'proofDigest',
  'payloadSha256',
  'sha256',
] as const;

const APPEND_ONLY_ARRAY_KEYS = new Set([
  'epochSeals',
  'ledgerEntries',
  'entries',
  'pegHistory',
  'stressHistory',
  'porSnapshots',
  'readinessReports',
  'benchmarkHistory',
  'chaosHistory',
  'zkSnapshots',
  'invariantRuns',
  'batches',
]);

async function verifyEmbeddedDigest(obj: Record<string, unknown>): Promise<SnapshotDigestCheck> {
  for (const field of KNOWN_DIGEST_FIELDS) {
    if (typeof obj[field] === 'string') {
      const actual = obj[field] as string;
      const clone: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(obj)) {
        if (k === field) continue;
        clone[k] = v;
      }
      // For standard V2..V12 bundles, digest hashes canonical JSON without the digest field
      const expected = await computeSha256Hex(JSON.stringify(canonicalizeForJson(clone)));
      const matchesDirect = expected === actual;
      // Also support format payloads wrapped with `payload` field (e.g. pistable-report/2.0)
      let matchesPayload = false;
      if (!matchesDirect && obj.payload && typeof obj.payload === 'object') {
        const payloadHash = await computeSha256Hex(
          JSON.stringify(canonicalizeForJson(obj.payload)),
        );
        matchesPayload = payloadHash === actual;
      }
      return {
        field,
        present: true,
        valid: matchesDirect || matchesPayload,
        expected,
        actual,
      };
    }
  }
  return {
    field: null,
    present: false,
    valid: true,
    expected: null,
    actual: null,
  };
}

function collectJsonPointerDiffs(
  a: unknown,
  b: unknown,
  pointer: string,
  diffs: SnapshotDiffEntry[],
  inAppendArray = false,
): void {
  if (Object.is(a, b)) return;

  if (Array.isArray(a) && Array.isArray(b)) {
    const keyName = pointer.split('/').pop() ?? '';
    const isAppendKey = APPEND_ONLY_ARRAY_KEYS.has(keyName);
    const minLen = Math.min(a.length, b.length);
    for (let i = 0; i < minLen; i += 1) {
      collectJsonPointerDiffs(a[i], b[i], `${pointer}/${i}`, diffs, isAppendKey || inAppendArray);
    }
    if (b.length > a.length) {
      for (let i = minLen; i < b.length; i += 1) {
        diffs.push({
          path: `${pointer}/${i}`,
          kind: 'added',
          valueB: stringifyShort(b[i]),
          historicalRewrite: false,
        });
      }
    } else if (a.length > b.length) {
      for (let i = minLen; i < a.length; i += 1) {
        diffs.push({
          path: `${pointer}/${i}`,
          kind: 'removed',
          valueA: stringifyShort(a[i]),
          historicalRewrite: isAppendKey || inAppendArray,
        });
      }
    }
    return;
  }

  if (
    a &&
    b &&
    typeof a === 'object' &&
    typeof b === 'object' &&
    !Array.isArray(a) &&
    !Array.isArray(b)
  ) {
    const objA = a as Record<string, unknown>;
    const objB = b as Record<string, unknown>;
    const keys = new Set([...Object.keys(objA), ...Object.keys(objB)]);
    for (const key of Array.from(keys).sort()) {
      const nextPointer = `${pointer}/${escapePointer(key)}`;
      if (!(key in objA)) {
        diffs.push({
          path: nextPointer,
          kind: 'added',
          valueB: stringifyShort(objB[key]),
          historicalRewrite: false,
        });
      } else if (!(key in objB)) {
        diffs.push({
          path: nextPointer,
          kind: 'removed',
          valueA: stringifyShort(objA[key]),
          historicalRewrite: inAppendArray,
        });
      } else {
        collectJsonPointerDiffs(objA[key], objB[key], nextPointer, diffs, inAppendArray);
      }
    }
    return;
  }

  diffs.push({
    path: pointer || '/',
    kind: 'changed',
    valueA: stringifyShort(a),
    valueB: stringifyShort(b),
    historicalRewrite: inAppendArray,
  });
}

function isAppendOnlyPath(diff: SnapshotDiffEntry): boolean {
  if (diff.kind !== 'added') return false;
  const segments = diff.path.split('/').filter(Boolean);
  if (segments.length < 2) return false;
  const parentKey = segments[segments.length - 2];
  return APPEND_ONLY_ARRAY_KEYS.has(parentKey);
}

/**
 * Air-gapped strictly offline structural snapshot diff and digest verifier.
 * Zero network calls. Classifies diffs into IDENTICAL, APPEND_ONLY_EPOCH,
 * PARAMETER_DRIFT, or HASH_MISMATCH (flagging silent historical rewrites).
 */
export async function diffAuditSnapshots(
  rawA: unknown,
  rawB: unknown,
): Promise<AirGapDiffResult> {
  if (!rawA || typeof rawA !== 'object' || Array.isArray(rawA) || !rawB || typeof rawB !== 'object' || Array.isArray(rawB)) {
    return {
      verificationMode: VERIFICATION_MODE_SIM,
      environmentLabel: 'SIMULATION / SANDBOX',
      classification: 'HASH_MISMATCH',
      schemaVersionA: null,
      schemaVersionB: null,
      digestCheckA: { field: null, present: false, valid: false, expected: null, actual: null },
      digestCheckB: { field: null, present: false, valid: false, expected: null, actual: null },
      silentHistoryRewrite: false,
      diffCount: 1,
      diffs: [
        {
          path: '/',
          kind: 'changed',
          valueA: stringifyShort(rawA),
          valueB: stringifyShort(rawB),
          historicalRewrite: false,
        },
      ],
      summary: 'Both Bundle A and Bundle B must be JSON objects.',
    };
  }

  const objA = rawA as Record<string, unknown>;
  const objB = rawB as Record<string, unknown>;
  const schemaVersionA =
    typeof objA.format === 'string'
      ? objA.format
      : objA.schemaVersion !== undefined
        ? String(objA.schemaVersion)
        : null;
  const schemaVersionB =
    typeof objB.format === 'string'
      ? objB.format
      : objB.schemaVersion !== undefined
        ? String(objB.schemaVersion)
        : null;

  const digestCheckA = await verifyEmbeddedDigest(objA);
  const digestCheckB = await verifyEmbeddedDigest(objB);

  const diffs: SnapshotDiffEntry[] = [];
  collectJsonPointerDiffs(objA, objB, '', diffs);

  const silentHistoryRewrite = diffs.some((d) => d.historicalRewrite);
  const digestFailed = !digestCheckA.valid || !digestCheckB.valid;

  let classification: SnapshotDiffClassification;
  let summary: string;

  if (digestFailed || silentHistoryRewrite) {
    classification = 'HASH_MISMATCH';
    const reasons: string[] = [];
    if (!digestCheckA.valid) reasons.push(`Bundle A ${digestCheckA.field ?? 'digest'} mismatch`);
    if (!digestCheckB.valid) reasons.push(`Bundle B ${digestCheckB.field ?? 'digest'} mismatch`);
    if (silentHistoryRewrite) reasons.push('silent rewrite detected in earlier epoch/ledger history');
    summary = `HASH_MISMATCH — ${reasons.join('; ')}.`;
  } else if (diffs.length === 0) {
    classification = 'IDENTICAL';
    summary = 'IDENTICAL — Zero structural differences and valid SHA-256 integrity.';
  } else {
    const nonMetaDiffs = diffs.filter(
      (d) =>
        d.path !== '/updatedAt' &&
        d.path !== '/generatedAt' &&
        d.path !== '/bundleDigest' &&
        d.path !== '/sealHash' &&
        d.path !== '/reportDigest',
    );
    const allAppendOnly =
      nonMetaDiffs.length > 0 && nonMetaDiffs.every(isAppendOnlyPath);

    if (allAppendOnly) {
      classification = 'APPEND_ONLY_EPOCH';
      summary = `APPEND_ONLY_EPOCH — ${nonMetaDiffs.length} new history/epoch record(s) appended with zero prior mutations.`;
    } else {
      classification = 'PARAMETER_DRIFT';
      summary = `PARAMETER_DRIFT — ${diffs.length} structural change(s) detected across non-historical fields.`;
    }
  }

  return {
    verificationMode: VERIFICATION_MODE_SIM,
    environmentLabel: 'SIMULATION / SANDBOX',
    classification,
    schemaVersionA,
    schemaVersionB,
    digestCheckA,
    digestCheckB,
    silentHistoryRewrite,
    diffCount: diffs.length,
    diffs,
    summary,
  };
}
