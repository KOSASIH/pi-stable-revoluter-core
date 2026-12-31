import {
  DEFAULT_USD_TO_IDR_RATE,
  MICRO_SCALE,
  PEG_USD_MICRO,
  toBigIntSafe,
} from './microMath';
import { canonicalizeForJson, computeSha256Hex } from './snapshot';
import { validateBundleAgainstSchema } from '../schemas/bundleSchemas';

export type RedemptionThrottleStatus = 'OPEN' | 'THROTTLED' | 'RINGFENCED';

export interface DualValueScenario {
  /** Simulated open-market mPI price in USD micro-units (default $1.00 = 1_000_000) */
  marketMpiUsdMicro: string;
  /** Simulated redemption demand in micro-sPI (10^6) */
  redemptionDemandSpiMicro: string;
  /** Share of verified reserves considered immediately liquid (bps, default 8000 = 80%) */
  liquidReserveShareBps: number;
}

export interface DualValueMetrics {
  spiPegUsdMicro: bigint;
  spiPegIdrMicro: bigint;
  usdToIdrRate: bigint;
  circulatingSpiMicro: bigint;
  marketMpiUsdMicro: bigint;
  verifiedReserveUsdMicro: bigint;
  liquidReserveUsdMicro: bigint;
  redemptionDemandSpiMicro: bigint;
  redemptionDemandUsdMicro: bigint;
  /** Total redemption liability at closed-loop peg (circulatingSpiMicro * PEG_USD_MICRO / 10^6) */
  liabilityUsdMicro: bigint;
  /** Unbacked liquidity gap: max(0n, liabilityUsdMicro - verifiedReserveUsdMicro) */
  liquidityGapUsdMicro: bigint;
  liquidityGapIdrMicro: bigint;
  /** Coverage ratio in basis points (10_000n = 100.00%) */
  coverageRatioBps: bigint;
  /** Spread multiple scaled by 10^6 (PEG_USD_MICRO * 10^6 / marketMpiUsdMicro), null when mPI === 0n */
  spreadMultipleMicro: bigint | null;
  throttleStatus: RedemptionThrottleStatus;
  throttleReason: string;
}

export interface DualValueReportBundleV8 {
  format: 'pistable-dual-value/8.0';
  aiDirectSigning: false;
  spiPegUsdMicro: string;
  spiPegIdrMicro: string;
  usdToIdrRate: string;
  circulatingSpiMicro: string;
  marketMpiUsdMicro: string;
  verifiedReserveUsdMicro: string;
  liquidReserveUsdMicro: string;
  redemptionDemandSpiMicro: string;
  liabilityUsdMicro: string;
  liquidityGapUsdMicro: string;
  liquidityGapIdrMicro: string;
  coverageRatioBps: string;
  /** Omitted when mPI === 0n to prevent division by zero */
  spreadMultipleMicro?: string;
  throttleStatus: RedemptionThrottleStatus;
  generatedAt: string;
  bundleDigest: string;
}

export function createDefaultDualValueScenario(): DualValueScenario {
  return {
    marketMpiUsdMicro: (1_000_000n).toString(), // $1.00 simulated open-market reference
    redemptionDemandSpiMicro: (50n * MICRO_SCALE).toString(), // 50 sPI queue
    liquidReserveShareBps: 8_000, // 80% immediately liquid
  };
}

/**
 * Pure BigInt dual-value solvency & isolation engine.
 * Strictly separates closed-loop sPI (PEG_USD_MICRO = 314_159_000_000n) from open-market mPI.
 */
export function computeDualValueMetrics(input: {
  circulatingSpiMicro: bigint;
  verifiedReserveUsdMicro: bigint;
  usdToIdrRate?: bigint;
  scenario: DualValueScenario;
}): DualValueMetrics {
  const usdToIdrRate = input.usdToIdrRate ?? DEFAULT_USD_TO_IDR_RATE;
  const circulatingSpiMicro = input.circulatingSpiMicro > 0n ? input.circulatingSpiMicro : 0n;
  const verifiedReserveUsdMicro =
    input.verifiedReserveUsdMicro > 0n ? input.verifiedReserveUsdMicro : 0n;
  const marketMpiRaw = toBigIntSafe(input.scenario.marketMpiUsdMicro, 0n);
  const marketMpiUsdMicro = marketMpiRaw > 0n ? marketMpiRaw : 0n;
  const redemptionDemandRaw = toBigIntSafe(input.scenario.redemptionDemandSpiMicro, 0n);
  const redemptionDemandSpiMicro = redemptionDemandRaw > 0n ? redemptionDemandRaw : 0n;
  const shareBps = BigInt(
    Math.max(0, Math.min(10_000, Math.round(input.scenario.liquidReserveShareBps))),
  );

  const spiPegUsdMicro = PEG_USD_MICRO;
  const spiPegIdrMicro = spiPegUsdMicro * usdToIdrRate;

  const liabilityUsdMicro = (circulatingSpiMicro * PEG_USD_MICRO) / MICRO_SCALE;
  const liquidReserveUsdMicro = (verifiedReserveUsdMicro * shareBps) / 10_000n;
  const redemptionDemandUsdMicro = (redemptionDemandSpiMicro * PEG_USD_MICRO) / MICRO_SCALE;

  const liquidityGapUsdMicro =
    liabilityUsdMicro > verifiedReserveUsdMicro
      ? liabilityUsdMicro - verifiedReserveUsdMicro
      : 0n;
  const liquidityGapIdrMicro = liquidityGapUsdMicro * usdToIdrRate;

  const coverageRatioBps =
    liabilityUsdMicro > 0n
      ? (verifiedReserveUsdMicro * 10_000n) / liabilityUsdMicro
      : 0n;

  // Explicit zero-division guard when mPI === 0n
  const spreadMultipleMicro =
    marketMpiUsdMicro > 0n
      ? (PEG_USD_MICRO * MICRO_SCALE) / marketMpiUsdMicro
      : null;

  let throttleStatus: RedemptionThrottleStatus = 'OPEN';
  let throttleReason =
    'Verified reserves cover >= 100.00% of sPI peg liability and redemption demand fits inside liquid reserves.';

  if (coverageRatioBps < 10_000n || liquidityGapUsdMicro > 0n) {
    throttleStatus = 'RINGFENCED';
    throttleReason = `Verified reserves (${coverageRatioBps.toString()}n bps) are below 10_000n bps (100.00%) — redemptions ringfenced until gap closes.`;
  } else if (marketMpiUsdMicro === 0n) {
    throttleStatus = 'RINGFENCED';
    throttleReason =
      'Simulated mPI reference price is 0n (division guard triggered) — external parity suspended.';
  } else if (redemptionDemandUsdMicro > liquidReserveUsdMicro) {
    throttleStatus = 'THROTTLED';
    throttleReason =
      'Redemption queue demand exceeds immediately liquid reserves — queued settlement throttled.';
  }

  return {
    spiPegUsdMicro,
    spiPegIdrMicro,
    usdToIdrRate,
    circulatingSpiMicro,
    marketMpiUsdMicro,
    verifiedReserveUsdMicro,
    liquidReserveUsdMicro,
    redemptionDemandSpiMicro,
    redemptionDemandUsdMicro,
    liabilityUsdMicro,
    liquidityGapUsdMicro,
    liquidityGapIdrMicro,
    coverageRatioBps,
    spreadMultipleMicro,
    throttleStatus,
    throttleReason,
  };
}

export async function exportDualValueBundleV8(input: {
  metrics: DualValueMetrics;
  generatedAt?: string;
}): Promise<DualValueReportBundleV8> {
  const m = input.metrics;
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const body: Omit<DualValueReportBundleV8, 'bundleDigest'> = {
    format: 'pistable-dual-value/8.0',
    aiDirectSigning: false,
    spiPegUsdMicro: m.spiPegUsdMicro.toString(),
    spiPegIdrMicro: m.spiPegIdrMicro.toString(),
    usdToIdrRate: m.usdToIdrRate.toString(),
    circulatingSpiMicro: m.circulatingSpiMicro.toString(),
    marketMpiUsdMicro: m.marketMpiUsdMicro.toString(),
    verifiedReserveUsdMicro: m.verifiedReserveUsdMicro.toString(),
    liquidReserveUsdMicro: m.liquidReserveUsdMicro.toString(),
    redemptionDemandSpiMicro: m.redemptionDemandSpiMicro.toString(),
    liabilityUsdMicro: m.liabilityUsdMicro.toString(),
    liquidityGapUsdMicro: m.liquidityGapUsdMicro.toString(),
    liquidityGapIdrMicro: m.liquidityGapIdrMicro.toString(),
    coverageRatioBps: m.coverageRatioBps.toString(),
    ...(m.spreadMultipleMicro !== null
      ? { spreadMultipleMicro: m.spreadMultipleMicro.toString() }
      : {}),
    throttleStatus: m.throttleStatus,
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

export async function verifyDualValueBundleV8(
  raw: unknown,
): Promise<{ valid: boolean; reason: string }> {
  const schemaCheck = validateBundleAgainstSchema(raw, 'pistable-dual-value/8.0');
  if (!schemaCheck.valid) {
    const first = schemaCheck.errors[0];
    return {
      valid: false,
      reason: `Schema error at ${first.path}: ${first.message}`,
    };
  }
  const bundle = raw as DualValueReportBundleV8;
  const { bundleDigest, ...body } = bundle;
  const recomputed = await computeSha256Hex(
    JSON.stringify(canonicalizeForJson(body)),
  );
  if (recomputed !== bundleDigest) {
    return {
      valid: false,
      reason: 'SHA-256 bundleDigest mismatch — dual-value report was altered.',
    };
  }
  return {
    valid: true,
    reason: `pistable-dual-value/8.0 schema and SHA-256 digest verified (status: ${bundle.throttleStatus}).`,
  };
}
