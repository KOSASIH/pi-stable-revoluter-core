import { describe, expect, it } from 'vitest';
import { MICRO_SCALE, PEG_USD_MICRO } from './microMath';
import {
  STRESS_DEMAND_SHOCKS_BPS,
  STRESS_HAIRCUT_TIERS_BPS,
  runStressTestMatrix,
} from './stressMath';

describe('stressMath deterministic BigInt matrix', () => {
  it('evaluates full 5 x 4 shock matrix with zero floating-point drift', () => {
    const summary = runStressTestMatrix({
      circulatingSupplyPiMicro: 1_000n * MICRO_SCALE,
      totalReserveUsdMicro: 345_574_900n * MICRO_SCALE,
      marketPriceUsdMicro: PEG_USD_MICRO,
      deadbandBps: 50n,
      adjustmentFactorBps: 5_000n,
    });

    expect(summary.totalScenarios).toBe(
      STRESS_DEMAND_SHOCKS_BPS.length * STRESS_HAIRCUT_TIERS_BPS.length,
    );
    expect(
      summary.normalCount + summary.warningCount + summary.breakerCount,
    ).toBe(summary.totalScenarios);

    const baseline = summary.rows.find(
      (r) => r.haircutBps === 0n && r.demandShockBps === 0n,
    );
    expect(baseline?.action).toBe('hold');
    expect(baseline?.circuitBreaker).toBe('NORMAL');

    const extremeHaircut = summary.rows.find(
      (r) => r.haircutBps === 4_000n && r.demandShockBps === 5_000n,
    );
    expect(extremeHaircut?.circuitBreaker).toBe('CIRCUIT_BREAKER');
    expect(extremeHaircut?.postCollateralRatioBps).toBeLessThan(10_000n);
  });

  it('triggers mint on +20% demand shock and burn on -20% demand shock', () => {
    const summary = runStressTestMatrix({
      circulatingSupplyPiMicro: 1_000n * MICRO_SCALE,
      totalReserveUsdMicro: 345_574_900n * MICRO_SCALE,
      marketPriceUsdMicro: PEG_USD_MICRO,
      deadbandBps: 50n,
      adjustmentFactorBps: 5_000n,
    });

    const plus20 = summary.rows.find(
      (r) => r.haircutBps === 0n && r.demandShockBps === 2_000n,
    );
    const minus20 = summary.rows.find(
      (r) => r.haircutBps === 0n && r.demandShockBps === -2_000n,
    );
    expect(plus20?.action).toBe('mint');
    expect(plus20?.supplyDeltaPiMicro).toBeGreaterThan(0n);
    expect(minus20?.action).toBe('burn');
    expect(minus20?.supplyDeltaPiMicro).toBeLessThan(0n);
  });
});
