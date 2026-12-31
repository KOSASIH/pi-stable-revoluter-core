import {
  DEFAULT_USD_TO_IDR_RATE,
  MICRO_SCALE,
  PEG_USD_MICRO,
  computeCollateralRatioBps,
  computeTotalReserveUsdMicro,
  toBigIntSafe,
} from './microMath';
import { canonicalizeForJson, computeSha256Hex } from './snapshot';
import { validateBundleAgainstSchema } from '../schemas/bundleSchemas';
import type { ProtocolState } from '../types/protocol';

export const GLOBAL_ROUTING_BUNDLE_FORMAT =
  'pistable-global-routing-bundle/13.0' as const;
export const SETTLEMENT_ENV_SIM = 'SIM-NON-LIVE' as const;
export const ENVIRONMENT_LABEL_SIM = 'SIMULATION / SANDBOX' as const;

export const SUPPORTED_CORRIDOR_CURRENCIES = [
  'USD',
  'IDR',
  'EUR',
  'SGD',
] as const;

export type CorridorCurrency = (typeof SUPPORTED_CORRIDOR_CURRENCIES)[number];

export type LiquidityTierId =
  | 'TIER_1_RESERVE'
  | 'TIER_2_CORRIDOR_POOL'
  | 'TIER_3_BUFFER_VAULT';

export type QuoteLockStatus =
  | 'LOCKED'
  | 'EXPIRED'
  | 'REJECTED_INSUFFICIENT_DEPTH';

export type JurisdictionId =
  | 'ID-SANDBOX-REVIEW'
  | 'SG-MAS-MODEL'
  | 'EU-MICA-MODEL'
  | 'GLOBAL-AUDIT-MODEL';

export type JurisdictionStatus =
  | 'ALIGNED_IN_SIMULATION'
  | 'ACTION_REQUIRED'
  | 'BLOCKED';

/** Micro-units of target currency per 1 USD (10^6 scale). */
export type FxRateOverrides = Record<CorridorCurrency, string>;

export interface LiquidityTierConfig {
  id: LiquidityTierId;
  label: string;
  availableUsdMicro: string;
  feeBps: number;
}

export interface TierAllocation {
  tierId: LiquidityTierId;
  label: string;
  feeBps: number;
  availableUsdMicro: string;
  allocatedUsdMicro: string;
  allocatedTargetMicro: string;
  feeUsdMicro: string;
}

export interface WaterfallRouteResult {
  settlementEnv: 'SIM-NON-LIVE';
  targetCurrency: CorridorCurrency;
  fxRatePerUsdMicro: string;
  requestedUsdMicro: string;
  requestedTargetMicro: string;
  totalAllocatedUsdMicro: string;
  totalAllocatedTargetMicro: string;
  unallocatedGapUsdMicro: string;
  unallocatedGapTargetMicro: string;
  totalFeeUsdMicro: string;
  blendedFeeBps: string;
  conservationVerified: boolean;
  allocations: TierAllocation[];
}

export interface SimulatedQuoteLock {
  quoteId: string;
  settlementEnv: 'SIM-NON-LIVE';
  targetCurrency: CorridorCurrency;
  requestedUsdMicro: string;
  allocatedUsdMicro: string;
  unallocatedGapUsdMicro: string;
  expectedTargetMicro: string;
  fxRatePerUsdMicro: string;
  ttlSeconds: number;
  createdAt: string;
  expiresAtMs: number;
  initialStatus: QuoteLockStatus;
  quoteDigest: string;
}

export interface JurisdictionRuleCheck {
  ruleId: string;
  description: string;
  thresholdLabel: string;
  observedLabel: string;
  status: JurisdictionStatus;
}

export interface JurisdictionEvaluation {
  jurisdictionId: JurisdictionId;
  title: string;
  disclaimer: string;
  settlementEnv: 'SIM-NON-LIVE';
  overallStatus: JurisdictionStatus;
  alignedCount: number;
  actionRequiredCount: number;
  blockedCount: number;
  coverageRatioBps: string;
  maxConcentrationBps: string;
  checks: JurisdictionRuleCheck[];
}

export interface GlobalRoutingState {
  fxRatesPerUsdMicro: FxRateOverrides;
  quoteLocks: SimulatedQuoteLock[];
}

export interface GlobalRoutingBundleV13 {
  format: 'pistable-global-routing-bundle/13.0';
  settlementEnv: 'SIM-NON-LIVE';
  environmentLabel: 'SIMULATION / SANDBOX';
  aiDirectSigning: false;
  pegUsdMicro: string;
  usdToIdrRate: string;
  latestEpochSealHash: string;
  waterfallRoute: WaterfallRouteResult;
  quoteLock: SimulatedQuoteLock;
  jurisdictionMatrix: JurisdictionEvaluation[];
  generatedAt: string;
  bundleDigest: string;
}

export function createDefaultFxRates(
  usdToIdrRate: bigint = DEFAULT_USD_TO_IDR_RATE,
): FxRateOverrides {
  const safeIdr = usdToIdrRate > 0n ? usdToIdrRate : DEFAULT_USD_TO_IDR_RATE;
  return {
    USD: MICRO_SCALE.toString(), // 1.000000 USD per 1 USD
    IDR: (safeIdr * MICRO_SCALE).toString(), // 16,000.000000 IDR per 1 USD
    EUR: '920000', // 0.920000 EUR per 1 USD
    SGD: '1340000', // 1.340000 SGD per 1 USD
  };
}

export function createDefaultLiquidityTiers(): LiquidityTierConfig[] {
  return [
    {
      id: 'TIER_1_RESERVE',
      label: 'Tier 1 — Primary Reserve Pool',
      availableUsdMicro: (120_000_000n * MICRO_SCALE).toString(),
      feeBps: 5,
    },
    {
      id: 'TIER_2_CORRIDOR_POOL',
      label: 'Tier 2 — Regional Corridor Pool',
      availableUsdMicro: (160_000_000n * MICRO_SCALE).toString(),
      feeBps: 18,
    },
    {
      id: 'TIER_3_BUFFER_VAULT',
      label: 'Tier 3 — Sovereign Buffer Vault',
      availableUsdMicro: (200_000_000n * MICRO_SCALE).toString(),
      feeBps: 42,
    },
  ];
}

export function createInitialGlobalRoutingState(): GlobalRoutingState {
  return {
    fxRatesPerUsdMicro: createDefaultFxRates(),
    quoteLocks: [],
  };
}

export function convertUsdMicroToCorridorMicro(
  usdMicro: bigint,
  ratePerUsdMicro: bigint,
): bigint {
  if (usdMicro <= 0n || ratePerUsdMicro <= 0n) return 0n;
  return (usdMicro * ratePerUsdMicro) / MICRO_SCALE;
}

export function formatCorridorAmount(
  currency: CorridorCurrency,
  microAmount: bigint,
): string {
  const negative = microAmount < 0n;
  const abs = negative ? -microAmount : microAmount;
  const whole = abs / MICRO_SCALE;
  const frac = abs % MICRO_SCALE;
  const wholeStr = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const sign = negative ? '-' : '';
  if (currency === 'IDR') {
    return `${sign}Rp ${wholeStr}`;
  }
  const fracStr = frac.toString().padStart(6, '0').slice(0, 2);
  if (currency === 'EUR') return `${sign}€${wholeStr}.${fracStr}`;
  if (currency === 'SGD') return `${sign}S$${wholeStr}.${fracStr}`;
  return `${sign}$${wholeStr}.${fracStr}`;
}

/**
 * Pure BigInt shortest-cost corridor waterfall router.
 * Sorts tiers ascending by feeBps and enforces exact flow conservation:
 * sum(tierAllocations) + unallocatedGap === requestedAmountMicro.
 */
export function computeCorridorWaterfallRoute(input: {
  requestedUsdMicro: bigint;
  targetCurrency: CorridorCurrency;
  fxRatesPerUsdMicro?: FxRateOverrides;
  tiers?: LiquidityTierConfig[];
}): WaterfallRouteResult {
  const rates = input.fxRatesPerUsdMicro ?? createDefaultFxRates();
  const rateMicro = toBigIntSafe(rates[input.targetCurrency], MICRO_SCALE);
  const effectiveRate = rateMicro > 0n ? rateMicro : MICRO_SCALE;
  const requestedUsd = input.requestedUsdMicro > 0n ? input.requestedUsdMicro : 0n;
  const tiers = [...(input.tiers ?? createDefaultLiquidityTiers())].sort(
    (a, b) => a.feeBps - b.feeBps || a.id.localeCompare(b.id),
  );

  let remainingUsd = requestedUsd;
  let totalAllocatedUsd = 0n;
  let totalFeeUsd = 0n;
  const allocations: TierAllocation[] = [];

  for (const tier of tiers) {
    const avail = toBigIntSafe(tier.availableUsdMicro);
    const safeAvail = avail > 0n ? avail : 0n;
    const allocUsd = remainingUsd <= safeAvail ? remainingUsd : safeAvail;
    const feeUsd = (allocUsd * BigInt(Math.max(0, tier.feeBps))) / 10_000n;
    const allocTarget = convertUsdMicroToCorridorMicro(allocUsd, effectiveRate);

    allocations.push({
      tierId: tier.id,
      label: tier.label,
      feeBps: tier.feeBps,
      availableUsdMicro: safeAvail.toString(),
      allocatedUsdMicro: allocUsd.toString(),
      allocatedTargetMicro: allocTarget.toString(),
      feeUsdMicro: feeUsd.toString(),
    });

    totalAllocatedUsd += allocUsd;
    totalFeeUsd += feeUsd;
    remainingUsd -= allocUsd;
  }

  const unallocatedGapUsd = remainingUsd;
  const conservationVerified = totalAllocatedUsd + unallocatedGapUsd === requestedUsd;

  const requestedTarget = convertUsdMicroToCorridorMicro(requestedUsd, effectiveRate);
  const totalAllocatedTarget = convertUsdMicroToCorridorMicro(
    totalAllocatedUsd,
    effectiveRate,
  );
  const unallocatedGapTarget = convertUsdMicroToCorridorMicro(
    unallocatedGapUsd,
    effectiveRate,
  );
  const blendedFeeBps =
    totalAllocatedUsd > 0n ? (totalFeeUsd * 10_000n) / totalAllocatedUsd : 0n;

  return {
    settlementEnv: SETTLEMENT_ENV_SIM,
    targetCurrency: input.targetCurrency,
    fxRatePerUsdMicro: effectiveRate.toString(),
    requestedUsdMicro: requestedUsd.toString(),
    requestedTargetMicro: requestedTarget.toString(),
    totalAllocatedUsdMicro: totalAllocatedUsd.toString(),
    totalAllocatedTargetMicro: totalAllocatedTarget.toString(),
    unallocatedGapUsdMicro: unallocatedGapUsd.toString(),
    unallocatedGapTargetMicro: unallocatedGapTarget.toString(),
    totalFeeUsdMicro: totalFeeUsd.toString(),
    blendedFeeBps: blendedFeeBps.toString(),
    conservationVerified,
    allocations,
  };
}

export async function createSimulatedQuoteLock(input: {
  route: WaterfallRouteResult;
  ttlSeconds?: number;
  createdAtMs?: number;
  quoteId?: string;
}): Promise<SimulatedQuoteLock> {
  const ttlSeconds = Math.max(5, Math.min(3600, Math.trunc(input.ttlSeconds ?? 120)));
  const createdAtMs = input.createdAtMs ?? Date.now();
  const createdAt = new Date(createdAtMs).toISOString();
  const expiresAtMs = createdAtMs + ttlSeconds * 1000;
  const quoteId = input.quoteId ?? `QSIM-${createdAtMs}`;
  const gap = toBigIntSafe(input.route.unallocatedGapUsdMicro);
  const initialStatus: QuoteLockStatus =
    gap > 0n ? 'REJECTED_INSUFFICIENT_DEPTH' : 'LOCKED';

  const core = canonicalizeForJson({
    quoteId,
    settlementEnv: SETTLEMENT_ENV_SIM,
    targetCurrency: input.route.targetCurrency,
    requestedUsdMicro: input.route.requestedUsdMicro,
    allocatedUsdMicro: input.route.totalAllocatedUsdMicro,
    unallocatedGapUsdMicro: input.route.unallocatedGapUsdMicro,
    expectedTargetMicro: input.route.totalAllocatedTargetMicro,
    fxRatePerUsdMicro: input.route.fxRatePerUsdMicro,
    ttlSeconds,
    createdAt,
    expiresAtMs,
    initialStatus,
  });
  const quoteDigest = await computeSha256Hex(JSON.stringify(core));

  return {
    quoteId,
    settlementEnv: SETTLEMENT_ENV_SIM,
    targetCurrency: input.route.targetCurrency,
    requestedUsdMicro: input.route.requestedUsdMicro,
    allocatedUsdMicro: input.route.totalAllocatedUsdMicro,
    unallocatedGapUsdMicro: input.route.unallocatedGapUsdMicro,
    expectedTargetMicro: input.route.totalAllocatedTargetMicro,
    fxRatePerUsdMicro: input.route.fxRatePerUsdMicro,
    ttlSeconds,
    createdAt,
    expiresAtMs,
    initialStatus,
    quoteDigest,
  };
}

export function evaluateQuoteLockStatus(
  lock: SimulatedQuoteLock,
  nowMs: number = Date.now(),
): QuoteLockStatus {
  if (lock.initialStatus === 'REJECTED_INSUFFICIENT_DEPTH') {
    return 'REJECTED_INSUFFICIENT_DEPTH';
  }
  if (nowMs >= lock.expiresAtMs) {
    return 'EXPIRED';
  }
  return 'LOCKED';
}

interface DeclarativeRulepackSpec {
  id: JurisdictionId;
  title: string;
  disclaimer: string;
  minCoverageBps: bigint;
  maxConcentrationBps: bigint;
  requireSimNonLive: boolean;
  requireDisclosureComplete: boolean;
}

const DECLARATIVE_RULEPACKS: readonly DeclarativeRulepackSpec[] = [
  {
    id: 'ID-SANDBOX-REVIEW',
    title: 'ID Sandbox Review Model (Non-Advisory)',
    disclaimer:
      'Technical simulation matrix modeled after Indonesian regulatory sandbox review concepts; NOT OJK/BI approval or legal certification.',
    minCoverageBps: 10_500n,
    maxConcentrationBps: 4_500n,
    requireSimNonLive: true,
    requireDisclosureComplete: true,
  },
  {
    id: 'SG-MAS-MODEL',
    title: 'SG MAS SCS Technical Model (Non-Advisory)',
    disclaimer:
      'Technical simulation matrix modeled after single-currency reserve segregation concepts; NOT MAS licensing or legal certification.',
    minCoverageBps: 10_000n,
    maxConcentrationBps: 5_000n,
    requireSimNonLive: true,
    requireDisclosureComplete: true,
  },
  {
    id: 'EU-MICA-MODEL',
    title: 'EU MiCA EMT/ART Technical Model (Non-Advisory)',
    disclaimer:
      'Technical simulation matrix modeled after reserve diversification and transparency concepts; NOT EU MiCA authorization or legal advice.',
    minCoverageBps: 10_200n,
    maxConcentrationBps: 4_000n,
    requireSimNonLive: true,
    requireDisclosureComplete: true,
  },
  {
    id: 'GLOBAL-AUDIT-MODEL',
    title: 'Global Audit Baseline Model (Non-Advisory)',
    disclaimer:
      'Technical baseline checking 100%+ BigInt reserve coverage, concentration limits, disclosure fields, and SIM-NON-LIVE honesty tags.',
    minCoverageBps: 10_000n,
    maxConcentrationBps: 5_500n,
    requireSimNonLive: true,
    requireDisclosureComplete: true,
  },
];

function computeMaxConcentrationBps(state: ProtocolState): bigint {
  const total = computeTotalReserveUsdMicro(state.reserves);
  if (total <= 0n || state.reserves.length === 0) return 10_000n;
  let maxBps = 0n;
  for (const r of state.reserves) {
    const val = toBigIntSafe(r.valueUsdMicro);
    const bps = val > 0n ? (val * 10_000n) / total : 0n;
    if (bps > maxBps) maxBps = bps;
  }
  return maxBps;
}

/**
 * Pure declarative JSON rulepack evaluation (zero eval, zero new Function).
 */
export function evaluateJurisdictionRulepacks(input: {
  state: ProtocolState;
  settlementEnv?: string;
  disclosureComplete?: boolean;
}): JurisdictionEvaluation[] {
  const { state } = input;
  const settlementEnv = input.settlementEnv ?? SETTLEMENT_ENV_SIM;
  const disclosureComplete =
    input.disclosureComplete ??
    (state.reserves.length > 0 &&
      state.reserves.every((r) => r.sourceLabel.trim().length > 0 && r.lastAttestedAt.trim().length > 0));

  const totalReserve = computeTotalReserveUsdMicro(state.reserves);
  const supplyMicro = toBigIntSafe(state.circulatingSupplyPiMicro);
  const liabilityUsdMicro = (supplyMicro * PEG_USD_MICRO) / MICRO_SCALE;
  const coverageBps = computeCollateralRatioBps(totalReserve, liabilityUsdMicro);
  const maxConcBps = computeMaxConcentrationBps(state);

  return DECLARATIVE_RULEPACKS.map((pack) => {
    const checks: JurisdictionRuleCheck[] = [];

    // Rule 1: Reserve Coverage Floor
    const covStatus: JurisdictionStatus =
      coverageBps >= pack.minCoverageBps
        ? 'ALIGNED_IN_SIMULATION'
        : coverageBps < 10_000n
          ? 'BLOCKED'
          : 'ACTION_REQUIRED';
    checks.push({
      ruleId: `${pack.id}::RESERVE_COVERAGE`,
      description: 'Verified simulated reserve coverage vs. modeled floor.',
      thresholdLabel: `>= ${pack.minCoverageBps.toString()} bps`,
      observedLabel: `${coverageBps.toString()} bps`,
      status: covStatus,
    });

    // Rule 2: Single-Asset Concentration Ceiling
    const concStatus: JurisdictionStatus =
      maxConcBps <= pack.maxConcentrationBps
        ? 'ALIGNED_IN_SIMULATION'
        : 'ACTION_REQUIRED';
    checks.push({
      ruleId: `${pack.id}::ASSET_CONCENTRATION`,
      description: 'Largest single reserve asset share vs. modeled ceiling.',
      thresholdLabel: `<= ${pack.maxConcentrationBps.toString()} bps`,
      observedLabel: `${maxConcBps.toString()} bps`,
      status: concStatus,
    });

    // Rule 3: Disclosure Completeness
    const discStatus: JurisdictionStatus =
      !pack.requireDisclosureComplete || disclosureComplete
        ? 'ALIGNED_IN_SIMULATION'
        : 'ACTION_REQUIRED';
    checks.push({
      ruleId: `${pack.id}::DISCLOSURE_COMPLETENESS`,
      description: 'All reserve assets carry source labels and attestation timestamps.',
      thresholdLabel: 'complete = true',
      observedLabel: `complete = ${String(disclosureComplete)}`,
      status: discStatus,
    });

    // Rule 4: Honest SIM-NON-LIVE Labeling
    const labelOk = settlementEnv === SETTLEMENT_ENV_SIM;
    checks.push({
      ruleId: `${pack.id}::SIM_ENV_LABEL`,
      description: 'Artifacts explicitly carry settlementEnv = "SIM-NON-LIVE".',
      thresholdLabel: 'SIM-NON-LIVE',
      observedLabel: settlementEnv,
      status: labelOk ? 'ALIGNED_IN_SIMULATION' : 'BLOCKED',
    });

    const blockedCount = checks.filter((c) => c.status === 'BLOCKED').length;
    const actionRequiredCount = checks.filter((c) => c.status === 'ACTION_REQUIRED').length;
    const alignedCount = checks.filter((c) => c.status === 'ALIGNED_IN_SIMULATION').length;
    const overallStatus: JurisdictionStatus =
      blockedCount > 0
        ? 'BLOCKED'
        : actionRequiredCount > 0
          ? 'ACTION_REQUIRED'
          : 'ALIGNED_IN_SIMULATION';

    return {
      jurisdictionId: pack.id,
      title: pack.title,
      disclaimer: pack.disclaimer,
      settlementEnv: SETTLEMENT_ENV_SIM,
      overallStatus,
      alignedCount,
      actionRequiredCount,
      blockedCount,
      coverageRatioBps: coverageBps.toString(),
      maxConcentrationBps: maxConcBps.toString(),
      checks,
    };
  });
}

export async function exportGlobalRoutingBundleV13(input: {
  state: ProtocolState;
  requestedUsdMicro?: bigint;
  targetCurrency?: CorridorCurrency;
  latestEpochSealHash?: string;
  ttlSeconds?: number;
  generatedAt?: string;
}): Promise<GlobalRoutingBundleV13> {
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const createdAtMs = Date.parse(generatedAt) || Date.now();
  const targetCurrency = input.targetCurrency ?? 'IDR';
  const requestedUsdMicro =
    input.requestedUsdMicro ?? 10n * PEG_USD_MICRO; // 10 sPI default route
  const fxRates = input.state.routing?.fxRatesPerUsdMicro ?? createDefaultFxRates(
    toBigIntSafe(input.state.settings.usdToIdrRate, DEFAULT_USD_TO_IDR_RATE),
  );
  const waterfallRoute = computeCorridorWaterfallRoute({
    requestedUsdMicro,
    targetCurrency,
    fxRatesPerUsdMicro: fxRates,
  });
  const quoteLock = await createSimulatedQuoteLock({
    route: waterfallRoute,
    ttlSeconds: input.ttlSeconds ?? 120,
    createdAtMs,
    quoteId: `QSIM-${createdAtMs}`,
  });
  const jurisdictionMatrix = evaluateJurisdictionRulepacks({
    state: input.state,
  });
  const latestEpochSealHash = input.latestEpochSealHash ?? 'genesis';
  const usdToIdrRate = input.state.settings.usdToIdrRate;

  const core = canonicalizeForJson({
    format: GLOBAL_ROUTING_BUNDLE_FORMAT,
    settlementEnv: SETTLEMENT_ENV_SIM,
    environmentLabel: ENVIRONMENT_LABEL_SIM,
    aiDirectSigning: false,
    pegUsdMicro: PEG_USD_MICRO.toString(),
    usdToIdrRate,
    latestEpochSealHash,
    waterfallRoute,
    quoteLock,
    jurisdictionMatrix,
    generatedAt,
  });
  const bundleDigest = await computeSha256Hex(JSON.stringify(core));

  return {
    format: GLOBAL_ROUTING_BUNDLE_FORMAT,
    settlementEnv: SETTLEMENT_ENV_SIM,
    environmentLabel: ENVIRONMENT_LABEL_SIM,
    aiDirectSigning: false,
    pegUsdMicro: PEG_USD_MICRO.toString(),
    usdToIdrRate,
    latestEpochSealHash,
    waterfallRoute,
    quoteLock,
    jurisdictionMatrix,
    generatedAt,
    bundleDigest,
  };
}

export async function verifyGlobalRoutingBundleV13(raw: unknown): Promise<{
  valid: boolean;
  reason: string;
}> {
  const schema = validateBundleAgainstSchema(raw, GLOBAL_ROUTING_BUNDLE_FORMAT);
  if (!schema.valid) {
    const first = schema.errors[0];
    return { valid: false, reason: `Schema error at ${first.path}: ${first.message}` };
  }
  const bundle = raw as GlobalRoutingBundleV13;
  const req = toBigIntSafe(bundle.waterfallRoute.requestedUsdMicro);
  const alloc = toBigIntSafe(bundle.waterfallRoute.totalAllocatedUsdMicro);
  const gap = toBigIntSafe(bundle.waterfallRoute.unallocatedGapUsdMicro);
  if (alloc + gap !== req) {
    return { valid: false, reason: 'Waterfall flow conservation violated.' };
  }

  const core = canonicalizeForJson({
    format: bundle.format,
    settlementEnv: bundle.settlementEnv,
    environmentLabel: bundle.environmentLabel,
    aiDirectSigning: bundle.aiDirectSigning,
    pegUsdMicro: bundle.pegUsdMicro,
    usdToIdrRate: bundle.usdToIdrRate,
    latestEpochSealHash: bundle.latestEpochSealHash,
    waterfallRoute: bundle.waterfallRoute,
    quoteLock: bundle.quoteLock,
    jurisdictionMatrix: bundle.jurisdictionMatrix,
    generatedAt: bundle.generatedAt,
  });
  const recomputed = await computeSha256Hex(JSON.stringify(core));
  if (recomputed !== bundle.bundleDigest) {
    return { valid: false, reason: 'pistable-global-routing-bundle/13.0 bundleDigest mismatch.' };
  }
  return {
    valid: true,
    reason: `pistable-global-routing-bundle/13.0 verified (${bundle.waterfallRoute.targetCurrency}, SIM-NON-LIVE).`,
  };
}
