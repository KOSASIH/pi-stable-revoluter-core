import {
  BPS_SCALE,
  PEG_USD_MICRO,
  computeCollateralRatioBps,
  computeLiabilityUsdMicro,
  simulatePegAdjustment,
} from './microMath';

/** Demand shock scenarios in basis points (-50%, -20%, 0%, +20%, +50%) */
export const STRESS_DEMAND_SHOCKS_BPS: readonly bigint[] = [
  -5_000n,
  -2_000n,
  0n,
  2_000n,
  5_000n,
];

/** Reserve haircut scenarios in basis points (0%, -10%, -25%, -40%) */
export const STRESS_HAIRCUT_TIERS_BPS: readonly bigint[] = [
  0n,
  1_000n,
  2_500n,
  4_000n,
];

export type CircuitBreakerStatus = 'NORMAL' | 'WARNING' | 'CIRCUIT_BREAKER';

export interface StressScenarioRow {
  id: string;
  demandShockBps: bigint;
  haircutBps: bigint;
  shockedMarketPriceUsdMicro: bigint;
  haircutReserveUsdMicro: bigint;
  action: 'mint' | 'burn' | 'hold';
  supplyDeltaPiMicro: bigint;
  projectedSupplyPiMicro: bigint;
  preCollateralRatioBps: bigint;
  postCollateralRatioBps: bigint;
  circuitBreaker: CircuitBreakerStatus;
  breakerReason: string;
}

export interface StressMatrixSummary {
  totalScenarios: number;
  normalCount: number;
  warningCount: number;
  breakerCount: number;
  worstRatioBps: bigint;
  rows: StressScenarioRow[];
}

export interface StressMatrixInput {
  circulatingSupplyPiMicro: bigint;
  totalReserveUsdMicro: bigint;
  marketPriceUsdMicro: bigint;
  deadbandBps: bigint;
  adjustmentFactorBps: bigint;
  targetPegUsdMicro?: bigint;
  /** Minimum ratio in bps before warning triggers (default 10500 = 105.00%) */
  warningFloorBps?: bigint;
  /** Minimum ratio in bps before circuit breaker halts mint/burn (default 10000 = 100.00%) */
  breakerFloorBps?: bigint;
  /** Absolute peg deviation in bps that triggers circuit breaker (default 2500 = 25.00%) */
  breakerPegDeviationBps?: bigint;
}

/**
 * Pure BigInt deterministic stress-test matrix (zero floating-point arithmetic).
 */
export function runStressTestMatrix(
  input: StressMatrixInput,
): StressMatrixSummary {
  const targetPeg = input.targetPegUsdMicro ?? PEG_USD_MICRO;
  const warningFloor = input.warningFloorBps ?? 10_500n;
  const breakerFloor = input.breakerFloorBps ?? 10_000n;
  const breakerPegDev = input.breakerPegDeviationBps ?? 2_500n;

  const rows: StressScenarioRow[] = [];
  let normalCount = 0;
  let warningCount = 0;
  let breakerCount = 0;
  let worstRatioBps = 0n;

  for (const haircutBps of STRESS_HAIRCUT_TIERS_BPS) {
    const reserveHaircutUsdMicro =
      (input.totalReserveUsdMicro * haircutBps) / BPS_SCALE;
    const reserveShockUsdMicro = -reserveHaircutUsdMicro;
    const haircutReserveUsdMicro =
      input.totalReserveUsdMicro > reserveHaircutUsdMicro
        ? input.totalReserveUsdMicro - reserveHaircutUsdMicro
        : 0n;

    for (const demandShockBps of STRESS_DEMAND_SHOCKS_BPS) {
      const sim = simulatePegAdjustment({
        currentSupplyPiMicro: input.circulatingSupplyPiMicro,
        currentReserveUsdMicro: input.totalReserveUsdMicro,
        currentMarketPriceUsdMicro: input.marketPriceUsdMicro,
        demandShockBps,
        reserveShockUsdMicro,
        deadbandBps: input.deadbandBps,
        adjustmentFactorBps: input.adjustmentFactorBps,
        targetPegUsdMicro: targetPeg,
      });

      const liabilityBefore = computeLiabilityUsdMicro(
        input.circulatingSupplyPiMicro,
        targetPeg,
      );
      const preRatioBps = computeCollateralRatioBps(
        haircutReserveUsdMicro,
        liabilityBefore,
      );
      const absPegDelta =
        sim.pegDeltaBps < 0n ? -sim.pegDeltaBps : sim.pegDeltaBps;

      let circuitBreaker: CircuitBreakerStatus = 'NORMAL';
      let breakerReason = 'Within protocol bounds';

      if (sim.postCollateralRatioBps < breakerFloor) {
        circuitBreaker = 'CIRCUIT_BREAKER';
        breakerReason = 'Post-shock collateral below 100.00% floor';
        breakerCount += 1;
      } else if (absPegDelta >= breakerPegDev) {
        circuitBreaker = 'CIRCUIT_BREAKER';
        breakerReason = 'Extreme peg deviation (>= 25.00%)';
        breakerCount += 1;
      } else if (sim.postCollateralRatioBps < warningFloor) {
        circuitBreaker = 'WARNING';
        breakerReason = 'Collateral buffer below 105.00% target';
        warningCount += 1;
      } else {
        normalCount += 1;
      }

      if (rows.length === 0 || sim.postCollateralRatioBps < worstRatioBps) {
        worstRatioBps = sim.postCollateralRatioBps;
      }

      rows.push({
        id: `hc-${haircutBps.toString()}-d-${demandShockBps.toString()}`,
        demandShockBps,
        haircutBps,
        shockedMarketPriceUsdMicro: sim.shockedMarketPriceUsdMicro,
        haircutReserveUsdMicro,
        action: sim.action,
        supplyDeltaPiMicro: sim.supplyDeltaPiMicro,
        projectedSupplyPiMicro: sim.projectedSupplyPiMicro,
        preCollateralRatioBps: preRatioBps,
        postCollateralRatioBps: sim.postCollateralRatioBps,
        circuitBreaker,
        breakerReason,
      });
    }
  }

  return {
    totalScenarios: rows.length,
    normalCount,
    warningCount,
    breakerCount,
    worstRatioBps,
    rows,
  };
}
