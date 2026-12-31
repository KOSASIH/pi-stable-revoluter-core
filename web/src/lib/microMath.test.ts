import { describe, expect, it } from 'vitest';
import {
  BPS_SCALE,
  DEFAULT_USD_TO_IDR_RATE,
  MICRO_SCALE,
  PEG_USD_MICRO,
  computeCollateralRatioBps,
  computePegDeltaBps,
  computeQuorumProgressBps,
  computeReserveSummary,
  convertUsdMicroToIdrMicro,
  formatBps,
  formatCurrencyFromUsdMicro,
  formatMicro,
  parseDecimalToMicro,
  simulatePegAdjustment,
} from './microMath';

describe('microMath deterministic BigInt engine', () => {
  it('anchors target peg exactly at 1 Pi = $314,159.000000 USD', () => {
    expect(PEG_USD_MICRO).toBe(314_159_000_000n);
    expect(PEG_USD_MICRO).toBe(314_159n * MICRO_SCALE);
  });

  it('parses decimal strings without floating-point drift', () => {
    expect(parseDecimalToMicro('314159')).toBe(314_159_000_000n);
    expect(parseDecimalToMicro('0.000001')).toBe(1n);
    expect(parseDecimalToMicro('1,234.567890')).toBe(1_234_567_890n);
    expect(parseDecimalToMicro('-42.5')).toBe(-42_500_000n);
    expect(() => parseDecimalToMicro('abc')).toThrow();
  });

  it('formats micro-units and currencies deterministically', () => {
    expect(formatMicro(PEG_USD_MICRO, 2)).toBe('314,159.00');
    expect(formatCurrencyFromUsdMicro(PEG_USD_MICRO, 'USD', DEFAULT_USD_TO_IDR_RATE, 2)).toBe(
      '$314,159.00',
    );
    const idrMicro = convertUsdMicroToIdrMicro(PEG_USD_MICRO, DEFAULT_USD_TO_IDR_RATE);
    expect(idrMicro).toBe(5_026_544_000_000_000n);
    expect(formatCurrencyFromUsdMicro(PEG_USD_MICRO, 'IDR', DEFAULT_USD_TO_IDR_RATE, 0)).toBe(
      'Rp 5.026.544.000',
    );
    expect(formatBps(125n, true)).toBe('+1.25%');
    expect(formatBps(-75n, true)).toBe('-0.75%');
  });

  it('computes peg delta and collateralization ratio in basis points', () => {
    const abovePeg = (PEG_USD_MICRO * 10_250n) / BPS_SCALE;
    expect(computePegDeltaBps(abovePeg)).toBe(250n);

    const belowPeg = (PEG_USD_MICRO * 9_900n) / BPS_SCALE;
    expect(computePegDeltaBps(belowPeg)).toBe(-100n);

    const ratio = computeCollateralRatioBps(112_000_000_000n, 100_000_000_000n);
    expect(ratio).toBe(11_200n); // 112.00%
  });

  it('holds supply constant when peg deviation stays inside deadband', () => {
    const result = simulatePegAdjustment({
      currentSupplyPiMicro: 1_000n * MICRO_SCALE,
      currentReserveUsdMicro: 340_000_000n * MICRO_SCALE,
      currentMarketPriceUsdMicro: PEG_USD_MICRO,
      demandShockBps: 30n,
      reserveShockUsdMicro: 0n,
      deadbandBps: 50n,
      adjustmentFactorBps: 5_000n,
    });
    expect(result.action).toBe('hold');
    expect(result.supplyDeltaPiMicro).toBe(0n);
  });

  it('mints on positive shock above deadband and burns on negative shock', () => {
    const mintResult = simulatePegAdjustment({
      currentSupplyPiMicro: 1_000n * MICRO_SCALE,
      currentReserveUsdMicro: 340_000_000n * MICRO_SCALE,
      currentMarketPriceUsdMicro: PEG_USD_MICRO,
      demandShockBps: 400n,
      reserveShockUsdMicro: 0n,
      deadbandBps: 50n,
      adjustmentFactorBps: 5_000n,
    });
    expect(mintResult.action).toBe('mint');
    expect(mintResult.supplyDeltaPiMicro).toBeGreaterThan(0n);
    expect(mintResult.projectedSupplyPiMicro).toBe(
      1_000n * MICRO_SCALE + mintResult.supplyDeltaPiMicro,
    );

    const burnResult = simulatePegAdjustment({
      currentSupplyPiMicro: 1_000n * MICRO_SCALE,
      currentReserveUsdMicro: 340_000_000n * MICRO_SCALE,
      currentMarketPriceUsdMicro: PEG_USD_MICRO,
      demandShockBps: -400n,
      reserveShockUsdMicro: 0n,
      deadbandBps: 50n,
      adjustmentFactorBps: 5_000n,
    });
    expect(burnResult.action).toBe('burn');
    expect(burnResult.supplyDeltaPiMicro).toBeLessThan(0n);
    expect(burnResult.projectedSupplyPiMicro).toBe(
      1_000n * MICRO_SCALE + burnResult.supplyDeltaPiMicro,
    );
  });

  it('detects reserve concentration limit breaches accurately', () => {
    const summary = computeReserveSummary([
      {
        id: 'a',
        symbol: 'TBILL',
        name: 'Treasury Bills',
        category: 'treasury',
        valueUsdMicro: (600_000n * MICRO_SCALE).toString(),
        targetWeightBps: 4000,
        concentrationLimitBps: 5000,
        lastAttestedAt: '2026-12-31T00:00:00Z',
        sourceLabel: 'Simulated',
      },
      {
        id: 'b',
        symbol: 'USDC',
        name: 'USD Coin',
        category: 'cash',
        valueUsdMicro: (400_000n * MICRO_SCALE).toString(),
        targetWeightBps: 6000,
        concentrationLimitBps: 5000,
        lastAttestedAt: '2026-12-31T00:00:00Z',
        sourceLabel: 'Simulated',
      },
    ]);
    expect(summary.breachCount).toBe(1);
    expect(summary.assets[0].overLimit).toBe(true);
    expect(summary.assets[0].weightBps).toBe(6000n);
    expect(summary.assets[1].overLimit).toBe(false);
  });

  it('calculates governance quorum progress in bps', () => {
    const progress = computeQuorumProgressBps(
      150n * MICRO_SCALE,
      50n * MICRO_SCALE,
      1_000n * MICRO_SCALE,
    );
    expect(progress).toBe(2000n);
  });
});
