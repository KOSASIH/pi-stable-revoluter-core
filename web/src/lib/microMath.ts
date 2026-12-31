import type { ReserveAsset } from '../types/protocol';

/** Fixed-point integer precision: 10^6 micro-units per whole unit */
export const MICRO_SCALE = 1_000_000n;

/** Target peg anchored strictly in integer micro-units: 1 Pi = $314,159.000000 USD */
export const PEG_USD_MICRO = 314_159_000_000n;

/** Basis point denominator: 10,000 bps = 100.00% */
export const BPS_SCALE = 10_000n;

/** Default FX conversion rate: 1 USD = 16,000 IDR */
export const DEFAULT_USD_TO_IDR_RATE = 16_000n;

/**
 * Safely parse a decimal string into BigInt micro-units (10^6 scale).
 * Zero floating-point operations. Throws on invalid syntax.
 */
export function parseDecimalToMicro(input: string): bigint {
  const trimmed = input.trim().replaceAll(',', '');
  if (!trimmed) {
    throw new Error('Value cannot be empty');
  }
  const match = /^([+-])?(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) {
    throw new Error(`Invalid decimal number: "${input}"`);
  }
  const sign = match[1] === '-' ? -1n : 1n;
  const wholePart = BigInt(match[2]);
  const rawFrac = match[3] ?? '';
  const fracPadded = rawFrac.padEnd(6, '0').slice(0, 6);
  const fracPart = BigInt(fracPadded);

  return sign * (wholePart * MICRO_SCALE + fracPart);
}

/**
 * Parse a safe non-negative integer string to BigInt.
 */
export function parseIntegerToBigInt(input: string, fallback: bigint): bigint {
  const trimmed = input.trim().replaceAll(',', '');
  if (!/^\d+$/.test(trimmed)) return fallback;
  const value = BigInt(trimmed);
  return value > 0n ? value : fallback;
}

/**
 * Convert a BigInt string field safely back to BigInt.
 */
export function toBigIntSafe(raw: string | bigint, fallback = 0n): bigint {
  if (typeof raw === 'bigint') return raw;
  const trimmed = raw.trim();
  if (!/^[+-]?\d+$/.test(trimmed)) return fallback;
  return BigInt(trimmed);
}

/**
 * Multiply two micro-scaled BigInts and return a micro-scaled BigInt (truncating toward zero).
 */
export function mulMicro(a: bigint, b: bigint): bigint {
  return (a * b) / MICRO_SCALE;
}

/**
 * Divide two micro-scaled BigInts and return a micro-scaled BigInt (truncating toward zero).
 */
export function divMicro(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) {
    throw new Error('Division by zero in micro-unit math');
  }
  return (numerator * MICRO_SCALE) / denominator;
}

/**
 * Add thousands separators to an integer string (pure integer string manipulation).
 */
function addThousandsSeparators(digits: string, sep: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
}

/**
 * Format a BigInt micro-unit value into a human-readable decimal string without floats.
 */
export function formatMicro(
  value: bigint,
  decimals = 2,
  options?: { thousandsSep?: string; decimalSep?: string; signed?: boolean },
): string {
  const thousandsSep = options?.thousandsSep ?? ',';
  const decimalSep = options?.decimalSep ?? '.';
  const signed = options?.signed ?? false;

  const isNegative = value < 0n;
  const abs = isNegative ? -value : value;
  const whole = abs / MICRO_SCALE;
  const fracFull = (abs % MICRO_SCALE).toString().padStart(6, '0');

  const clampedDecimals = Math.max(0, Math.min(6, decimals));
  let prefix = '';
  if (isNegative) prefix = '-';
  else if (signed && value > 0n) prefix = '+';

  const wholeFormatted = addThousandsSeparators(whole.toString(), thousandsSep);
  if (clampedDecimals === 0) {
    return `${prefix}${wholeFormatted}`;
  }
  const fracFormatted = fracFull.slice(0, clampedDecimals);
  return `${prefix}${wholeFormatted}${decimalSep}${fracFormatted}`;
}

/**
 * Convert USD micro-units to IDR micro-units using integer FX rate (IDR per 1 USD).
 */
export function convertUsdMicroToIdrMicro(
  usdMicro: bigint,
  usdToIdrRate: bigint,
): bigint {
  return usdMicro * usdToIdrRate;
}

/**
 * Format USD micro-units as either USD or IDR currency string.
 */
export function formatCurrencyFromUsdMicro(
  usdMicro: bigint,
  currency: 'USD' | 'IDR',
  usdToIdrRate: bigint,
  decimals?: number,
): string {
  if (currency === 'IDR') {
    const idrMicro = convertUsdMicroToIdrMicro(usdMicro, usdToIdrRate);
    const idrDecimals = decimals ?? 0;
    return `Rp ${formatMicro(idrMicro, idrDecimals, {
      thousandsSep: '.',
      decimalSep: ',',
    })}`;
  }
  const usdDecimals = decimals ?? 2;
  const isNegative = usdMicro < 0n;
  const abs = isNegative ? -usdMicro : usdMicro;
  const formatted = formatMicro(abs, usdDecimals, {
    thousandsSep: ',',
    decimalSep: '.',
  });
  return isNegative ? `-$${formatted}` : `$${formatted}`;
}

/**
 * Format large USD/IDR micro values compactly using BigInt thresholds (K / M / B / T).
 */
export function formatCompactCurrencyFromUsdMicro(
  usdMicro: bigint,
  currency: 'USD' | 'IDR',
  usdToIdrRate: bigint,
): string {
  const scaled =
    currency === 'IDR'
      ? convertUsdMicroToIdrMicro(usdMicro, usdToIdrRate)
      : usdMicro;
  const isNeg = scaled < 0n;
  const abs = isNeg ? -scaled : scaled;
  const sign = isNeg ? '-' : '';
  const unit = currency === 'IDR' ? 'Rp ' : '$';

  const trillion = 1_000_000_000_000n * MICRO_SCALE;
  const billion = 1_000_000_000n * MICRO_SCALE;
  const million = 1_000_000n * MICRO_SCALE;
  const thousand = 1_000n * MICRO_SCALE;

  const formatScaled = (divisor: bigint, suffix: string) => {
    const scaledHundredths = (abs * 100n) / divisor;
    const whole = scaledHundredths / 100n;
    const frac = (scaledHundredths % 100n).toString().padStart(2, '0');
    const decSep = currency === 'IDR' ? ',' : '.';
    return `${sign}${unit}${whole.toString()}${decSep}${frac}${suffix}`;
  };

  if (abs >= trillion) return formatScaled(trillion, 'T');
  if (abs >= billion) return formatScaled(billion, 'B');
  if (abs >= million) return formatScaled(million, 'M');
  if (abs >= thousand) return formatScaled(thousand, 'K');
  return formatCurrencyFromUsdMicro(usdMicro, currency, usdToIdrRate, currency === 'IDR' ? 0 : 2);
}

/**
 * Format basis points (e.g. 125n -> "+1.25%", -50n -> "-0.50%").
 */
export function formatBps(bps: bigint, signed = false): string {
  const isNeg = bps < 0n;
  const abs = isNeg ? -bps : bps;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, '0');
  let sign = '';
  if (isNeg) sign = '-';
  else if (signed && bps > 0n) sign = '+';
  return `${sign}${whole.toString()}.${frac}%`;
}

/**
 * Compute market price deviation relative to target peg in basis points.
 * Positive means market price is above peg; negative means below peg.
 */
export function computePegDeltaBps(
  marketPriceUsdMicro: bigint,
  targetPegUsdMicro: bigint = PEG_USD_MICRO,
): bigint {
  if (targetPegUsdMicro <= 0n) return 0n;
  return ((marketPriceUsdMicro - targetPegUsdMicro) * BPS_SCALE) / targetPegUsdMicro;
}

/**
 * Compute total circulating liabilities at target peg in USD micro-units.
 */
export function computeLiabilityUsdMicro(
  circulatingSupplyPiMicro: bigint,
  targetPegUsdMicro: bigint = PEG_USD_MICRO,
): bigint {
  return mulMicro(circulatingSupplyPiMicro, targetPegUsdMicro);
}

/**
 * Compute total reserve valuation in USD micro-units.
 */
export function computeTotalReserveUsdMicro(reserves: ReserveAsset[]): bigint {
  return reserves.reduce(
    (sum, asset) => sum + toBigIntSafe(asset.valueUsdMicro),
    0n,
  );
}

/**
 * Compute collateralization ratio in basis points (10,000 bps = 100.00%).
 */
export function computeCollateralRatioBps(
  totalReserveUsdMicro: bigint,
  liabilityUsdMicro: bigint,
): bigint {
  if (liabilityUsdMicro <= 0n) return 0n;
  return (totalReserveUsdMicro * BPS_SCALE) / liabilityUsdMicro;
}

export interface PegSimulationInput {
  currentSupplyPiMicro: bigint;
  currentReserveUsdMicro: bigint;
  currentMarketPriceUsdMicro: bigint;
  /** Demand shock in basis points (-2500 to +2500) */
  demandShockBps: bigint;
  /** Reserve delta in USD micro-units (positive deposit, negative withdrawal) */
  reserveShockUsdMicro: bigint;
  /** Deadband threshold in basis points before mint/burn executes */
  deadbandBps: bigint;
  /** Dampening factor in basis points (0..10000) */
  adjustmentFactorBps: bigint;
  targetPegUsdMicro?: bigint;
}

export interface PegSimulationResult {
  targetPegUsdMicro: bigint;
  shockedMarketPriceUsdMicro: bigint;
  pegDeltaUsdMicro: bigint;
  pegDeltaBps: bigint;
  projectedReserveUsdMicro: bigint;
  action: 'mint' | 'burn' | 'hold';
  /** Signed supply delta in micro-Pi (+mint, -burn, 0 hold) */
  supplyDeltaPiMicro: bigint;
  projectedSupplyPiMicro: bigint;
  postAdjustmentPriceUsdMicro: bigint;
  preLiabilityUsdMicro: bigint;
  postLiabilityUsdMicro: bigint;
  preCollateralRatioBps: bigint;
  postCollateralRatioBps: bigint;
  reserveRebalanceUsdMicro: bigint;
  /** Required collateral delta to keep 100% floor (if undercollateralized) */
  reserveShortfallUsdMicro: bigint;
  steps: Array<{
    stepNumber: number;
    key: 'shock' | 'deadband' | 'adjustment' | 'rebalance' | 'collateral';
    summary: string;
    valueDisplay: string;
  }>;
}

/**
 * Deterministic peg stabilization simulator using pure BigInt integer arithmetic.
 * - Demand shock > 0 pushes market price above peg -> mint supply to expand and cool price.
 * - Demand shock < 0 pushes market price below peg -> burn supply to contract and support price.
 * - Deadband suppresses small adjustments when |deltaBps| <= deadbandBps.
 */
export function simulatePegAdjustment(
  input: PegSimulationInput,
): PegSimulationResult {
  const targetPeg = input.targetPegUsdMicro ?? PEG_USD_MICRO;
  const shockedPriceRaw =
    input.currentMarketPriceUsdMicro +
    (input.currentMarketPriceUsdMicro * input.demandShockBps) / BPS_SCALE;
  const shockedMarketPriceUsdMicro = shockedPriceRaw > 0n ? shockedPriceRaw : 1n;

  const pegDeltaUsdMicro = shockedMarketPriceUsdMicro - targetPeg;
  const pegDeltaBps = computePegDeltaBps(shockedMarketPriceUsdMicro, targetPeg);
  const absDeltaBps = pegDeltaBps < 0n ? -pegDeltaBps : pegDeltaBps;

  const projectedReserveRaw =
    input.currentReserveUsdMicro + input.reserveShockUsdMicro;
  const projectedReserveUsdMicro =
    projectedReserveRaw > 0n ? projectedReserveRaw : 0n;

  const preLiabilityUsdMicro = computeLiabilityUsdMicro(
    input.currentSupplyPiMicro,
    targetPeg,
  );
  const preCollateralRatioBps = computeCollateralRatioBps(
    projectedReserveUsdMicro,
    preLiabilityUsdMicro,
  );

  let action: 'mint' | 'burn' | 'hold' = 'hold';
  let supplyDeltaPiMicro = 0n;

  if (absDeltaBps > input.deadbandBps && input.currentSupplyPiMicro > 0n) {
    // Proportional mint/burn = supply * (deltaBps / 10000) * (adjustmentFactorBps / 10000)
    const rawMagnitude =
      (input.currentSupplyPiMicro * absDeltaBps * input.adjustmentFactorBps) /
      (BPS_SCALE * BPS_SCALE);
    // Clamp contraction to max 50% of current supply for safety in simulation
    const maxBurn = input.currentSupplyPiMicro / 2n;
    const boundedMagnitude =
      pegDeltaBps < 0n && rawMagnitude > maxBurn ? maxBurn : rawMagnitude;

    if (pegDeltaBps > 0n && boundedMagnitude > 0n) {
      action = 'mint';
      supplyDeltaPiMicro = boundedMagnitude;
    } else if (pegDeltaBps < 0n && boundedMagnitude > 0n) {
      action = 'burn';
      supplyDeltaPiMicro = -boundedMagnitude;
    }
  }

  const projectedSupplyPiMicro = input.currentSupplyPiMicro + supplyDeltaPiMicro;
  const postLiabilityUsdMicro = computeLiabilityUsdMicro(
    projectedSupplyPiMicro,
    targetPeg,
  );
  const postCollateralRatioBps = computeCollateralRatioBps(
    projectedReserveUsdMicro,
    postLiabilityUsdMicro,
  );

  // Price dampened proportionally to the adjustment applied
  const residualBps =
    action === 'hold'
      ? pegDeltaBps
      : pegDeltaBps - (pegDeltaBps * input.adjustmentFactorBps) / BPS_SCALE;
  const postAdjustmentPriceUsdMicro =
    targetPeg + (targetPeg * residualBps) / BPS_SCALE;

  // Target 105% reserve buffer relative to post-adjustment liabilities
  const targetReserveBufferUsdMicro = (postLiabilityUsdMicro * 10_500n) / BPS_SCALE;
  const reserveRebalanceUsdMicro =
    targetReserveBufferUsdMicro - projectedReserveUsdMicro;
  const reserveShortfallUsdMicro =
    postLiabilityUsdMicro > projectedReserveUsdMicro
      ? postLiabilityUsdMicro - projectedReserveUsdMicro
      : 0n;

  return {
    targetPegUsdMicro: targetPeg,
    shockedMarketPriceUsdMicro,
    pegDeltaUsdMicro,
    pegDeltaBps,
    projectedReserveUsdMicro,
    action,
    supplyDeltaPiMicro,
    projectedSupplyPiMicro,
    postAdjustmentPriceUsdMicro,
    preLiabilityUsdMicro,
    postLiabilityUsdMicro,
    preCollateralRatioBps,
    postCollateralRatioBps,
    reserveRebalanceUsdMicro,
    reserveShortfallUsdMicro,
    steps: [
      {
        stepNumber: 1,
        key: 'shock',
        summary: 'Apply demand shock to oracle price',
        valueDisplay: `${formatBps(input.demandShockBps, true)} → $${formatMicro(shockedMarketPriceUsdMicro, 2)}`,
      },
      {
        stepNumber: 2,
        key: 'deadband',
        summary: 'Evaluate peg deviation against deadband',
        valueDisplay: `${formatBps(pegDeltaBps, true)} vs ±${formatBps(input.deadbandBps)}`,
      },
      {
        stepNumber: 3,
        key: 'adjustment',
        summary:
          action === 'mint'
            ? 'Expand circulating supply (mint)'
            : action === 'burn'
              ? 'Contract circulating supply (burn)'
              : 'Hold supply constant within deadband',
        valueDisplay: `${formatMicro(supplyDeltaPiMicro, 4, { signed: true })} Pi`,
      },
      {
        stepNumber: 4,
        key: 'rebalance',
        summary: 'Compute reserve adjustment for 105.00% buffer',
        valueDisplay: `${reserveRebalanceUsdMicro >= 0n ? '+' : '-'}$${formatMicro(reserveRebalanceUsdMicro < 0n ? -reserveRebalanceUsdMicro : reserveRebalanceUsdMicro, 2)}`,
      },
      {
        stepNumber: 5,
        key: 'collateral',
        summary: 'Verify post-adjustment collateral ratio',
        valueDisplay: formatBps(postCollateralRatioBps),
      },
    ],
  };
}

export interface ReserveAssetComputed extends ReserveAsset {
  valueBigInt: bigint;
  weightBps: bigint;
  overLimit: boolean;
  deviationFromTargetBps: bigint;
}

export interface ReserveSummary {
  totalReserveUsdMicro: bigint;
  totalTargetWeightBps: number;
  breachCount: number;
  assets: ReserveAssetComputed[];
}

export function computeReserveSummary(reserves: ReserveAsset[]): ReserveSummary {
  const totalReserveUsdMicro = computeTotalReserveUsdMicro(reserves);
  let totalTargetWeightBps = 0;
  let breachCount = 0;

  const assets: ReserveAssetComputed[] = reserves.map((asset) => {
    const valueBigInt = toBigIntSafe(asset.valueUsdMicro);
    const weightBps =
      totalReserveUsdMicro > 0n
        ? (valueBigInt * BPS_SCALE) / totalReserveUsdMicro
        : 0n;
    const overLimit = weightBps > BigInt(asset.concentrationLimitBps);
    if (overLimit) breachCount += 1;
    totalTargetWeightBps += asset.targetWeightBps;
    return {
      ...asset,
      valueBigInt,
      weightBps,
      overLimit,
      deviationFromTargetBps: weightBps - BigInt(asset.targetWeightBps),
    };
  });

  return {
    totalReserveUsdMicro,
    totalTargetWeightBps,
    breachCount,
    assets,
  };
}

/**
 * Compute governance quorum percentage attained in basis points.
 */
export function computeQuorumProgressBps(
  votesForMicro: bigint,
  votesAgainstMicro: bigint,
  circulatingSupplyPiMicro: bigint,
): bigint {
  if (circulatingSupplyPiMicro <= 0n) return 0n;
  const totalVotes = votesForMicro + votesAgainstMicro;
  return (totalVotes * BPS_SCALE) / circulatingSupplyPiMicro;
}
