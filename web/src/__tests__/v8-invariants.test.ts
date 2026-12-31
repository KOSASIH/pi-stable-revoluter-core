import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  computeDualValueMetrics,
  createDefaultDualValueScenario,
  exportDualValueBundleV8,
  verifyDualValueBundleV8,
} from '../lib/dualValue';
import { runBenchmarkSuite } from '../lib/benchmarkEngine';
import { createSeedLedgerEntries } from '../lib/ledgerChain';
import {
  DEFAULT_USD_TO_IDR_RATE,
  MICRO_SCALE,
  PEG_USD_MICRO,
  computeTotalReserveUsdMicro,
  toBigIntSafe,
} from '../lib/microMath';
import { validateBundleAgainstSchema } from '../schemas/bundleSchemas';
import { runGuardedMutation } from '../state/auditorGuard';
import {
  STORAGE_KEY,
  STORAGE_KEY_BACKUP_V10,
  STORAGE_KEY_V1,
  STORAGE_KEY_V6,
  STORAGE_KEY_V7,
  createDefaultState,
} from '../state/defaults';
import { loadPersistedState, resetPersistedState } from '../state/store';

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
    clear: () => {
      map.clear();
    },
  };
}

describe('V8.0 Invariants — Migration, Dual-Value Isolation, Schema Validation & Auditor Guard', () => {
  const storage = createMemoryStorage();

  beforeEach(() => {
    storage.clear();
    vi.stubGlobal('window', {
      localStorage: storage,
      location: { search: '' },
    });
  });

  it('migrates pistable_web_v7 to pistable_web_v8 preserving readinessReports, policy, benchmarkHistory and backing up v7', () => {
    const base = createDefaultState(1_735_000_000_000);
    const v7State = {
      ...base,
      schemaVersion: '7.0',
      readinessReports: [
        {
          id: 'rep-v5',
          evaluatedAt: '2026-01-01T00:00:00.000Z',
          overallStatus: 'PASS' as const,
          passCount: 8,
          warnCount: 0,
          failCount: 0,
          abiManifestSha256: 'abcd1234',
          porMerkleRoot: 'efgh5678',
          ledgerHeadHash: 'ijkl9012',
        },
      ],
      benchmarkHistory: [
        {
          id: 'bench-1',
          runAt: '2026-02-01T00:00:00.000Z',
          totalDurationMs: 12.34,
          suiteCount: 4,
        },
      ],
      settings: {
        ...base.settings,
        locale: 'id' as const,
        currency: 'IDR' as const,
        usdToIdrRate: '16500',
      },
    };
    const rawV7 = JSON.stringify(v7State);
    storage.setItem(STORAGE_KEY_V7, rawV7);

    const loaded = loadPersistedState();
    expect(loaded.state.schemaVersion).toBe('11.0');
    expect(loaded.migratedFromVersion).toBe('7.0');
    expect(storage.getItem(STORAGE_KEY_BACKUP_V10)).toBe(rawV7);
    expect(loaded.state.readinessReports).toHaveLength(1);
    expect(loaded.state.benchmarkHistory).toHaveLength(1);
    expect(loaded.state.settings.usdToIdrRate).toBe('16500');
    expect(loaded.state.policy.format).toBe('pistable-policy/6.0');
    expect(loaded.state.dualValue.marketMpiUsdMicro).toBe('1000000');
  });

  it('supports chained migration fallback from v6 and v1 into v8', () => {
    const base = createDefaultState(1_735_000_000_000);
    storage.setItem(
      STORAGE_KEY_V6,
      JSON.stringify({ ...base, schemaVersion: '6.0' }),
    );
    const fromV6 = loadPersistedState();
    expect(fromV6.state.schemaVersion).toBe('11.0');
    expect(fromV6.migratedFromVersion).toBe('6.0');

    storage.clear();
    storage.setItem(
      STORAGE_KEY_V1,
      JSON.stringify({
        schemaVersion: '1.0',
        updatedAt: base.updatedAt,
        circulatingSupplyPiMicro: base.circulatingSupplyPiMicro,
        marketPriceUsdMicro: base.marketPriceUsdMicro,
        lastAdjustmentPiMicro: '0',
        reserves: base.reserves,
        pegHistory: base.pegHistory,
        proposals: base.proposals,
        settings: base.settings,
      }),
    );
    const fromV1 = loadPersistedState();
    expect(fromV1.state.schemaVersion).toBe('11.0');
    expect(fromV1.migratedFromVersion).toBe('1.0');
  });

  it('enforces pure BigInt sPI liability, IDR conversion, liquidity gap, and mPI=0 zero-division guard', () => {
    const supplyMicro = 1_000n * MICRO_SCALE; // 1,000 sPI
    const expectedLiability = (supplyMicro * PEG_USD_MICRO) / MICRO_SCALE; // $314,159,000.000000
    expect(expectedLiability).toBe(314_159_000_000_000n);

    // Default overcollateralized scenario => OPEN
    const openMetrics = computeDualValueMetrics({
      circulatingSpiMicro: supplyMicro,
      verifiedReserveUsdMicro: 345_574_900n * MICRO_SCALE,
      usdToIdrRate: DEFAULT_USD_TO_IDR_RATE,
      scenario: createDefaultDualValueScenario(),
    });
    expect(openMetrics.spiPegUsdMicro).toBe(314_159_000_000n);
    // 314,159 * 16,000 = 5,026,544,000 IDR (in micro units)
    expect(openMetrics.spiPegIdrMicro).toBe(5_026_544_000n * MICRO_SCALE);
    expect(openMetrics.liquidityGapUsdMicro).toBe(0n);
    expect(openMetrics.throttleStatus).toBe('OPEN');
    expect(openMetrics.spreadMultipleMicro).toBe(314_159n * MICRO_SCALE);

    // Zero mPI => safe zero-division guard, spreadMultipleMicro === null, RINGFENCED
    const zeroMpiMetrics = computeDualValueMetrics({
      circulatingSpiMicro: supplyMicro,
      verifiedReserveUsdMicro: 345_574_900n * MICRO_SCALE,
      usdToIdrRate: DEFAULT_USD_TO_IDR_RATE,
      scenario: {
        marketMpiUsdMicro: '0',
        redemptionDemandSpiMicro: (10n * MICRO_SCALE).toString(),
        liquidReserveShareBps: 8_000,
      },
    });
    expect(zeroMpiMetrics.spreadMultipleMicro).toBeNull();
    expect(zeroMpiMetrics.throttleStatus).toBe('RINGFENCED');

    // Demand exceeds liquid reserve while total reserve >= 100% => THROTTLED
    const throttledMetrics = computeDualValueMetrics({
      circulatingSpiMicro: supplyMicro,
      verifiedReserveUsdMicro: 345_574_900n * MICRO_SCALE,
      usdToIdrRate: DEFAULT_USD_TO_IDR_RATE,
      scenario: {
        marketMpiUsdMicro: '1000000',
        redemptionDemandSpiMicro: (500n * MICRO_SCALE).toString(), // ~$157M > 20% liquid ($69M)
        liquidReserveShareBps: 2_000,
      },
    });
    expect(throttledMetrics.throttleStatus).toBe('THROTTLED');

    // Undercollateralized reserve (< 10_000n bps) => positive liquidity gap & RINGFENCED
    const underReserve = 300_000_000n * MICRO_SCALE;
    const gapMetrics = computeDualValueMetrics({
      circulatingSpiMicro: supplyMicro,
      verifiedReserveUsdMicro: underReserve,
      usdToIdrRate: DEFAULT_USD_TO_IDR_RATE,
      scenario: createDefaultDualValueScenario(),
    });
    expect(gapMetrics.liquidityGapUsdMicro).toBe(
      expectedLiability - underReserve,
    );
    expect(gapMetrics.coverageRatioBps < 10_000n).toBe(true);
    expect(gapMetrics.throttleStatus).toBe('RINGFENCED');
  });

  it('validates pistable-dual-value/8.0 bundles and catches tampered schema/digest with RFC 6901 JSON Pointers', async () => {
    const state = createDefaultState(1_735_000_000_000);
    const metrics = computeDualValueMetrics({
      circulatingSpiMicro: toBigIntSafe(state.circulatingSupplyPiMicro),
      verifiedReserveUsdMicro: computeTotalReserveUsdMicro(state.reserves),
      usdToIdrRate: DEFAULT_USD_TO_IDR_RATE,
      scenario: state.dualValue,
    });
    const bundle = await exportDualValueBundleV8({
      metrics,
      generatedAt: '2026-12-31T00:00:00.000Z',
    });

    const schemaOk = validateBundleAgainstSchema(
      bundle,
      'pistable-dual-value/8.0',
    );
    expect(schemaOk.valid).toBe(true);
    expect(schemaOk.errors).toHaveLength(0);

    const verifyOk = await verifyDualValueBundleV8(bundle);
    expect(verifyOk.valid).toBe(true);

    // Tampered peg and enum produce exact RFC 6901 JSON Pointers
    const schemaBad = validateBundleAgainstSchema(
      {
        ...bundle,
        spiPegUsdMicro: '314158000000',
        throttleStatus: 'INVALID',
      },
      'pistable-dual-value/8.0',
    );
    expect(schemaBad.valid).toBe(false);
    expect(schemaBad.errors.map((e) => e.path)).toEqual(
      expect.arrayContaining(['/spiPegUsdMicro', '/throttleStatus']),
    );

    // Schema-valid field altered without recomputing digest fails SHA-256 verification
    const digestTampered = await verifyDualValueBundleV8({
      ...bundle,
      marketMpiUsdMicro: '2000000',
    });
    expect(digestTampered.valid).toBe(false);
  });

  it('includes pistable-dual-value/8.0 schema validation and liquidity-gap math in benchmark suite', async () => {
    const state = createDefaultState(1_735_000_000_000);
    const ledger = await createSeedLedgerEntries();
    const report = await runBenchmarkSuite({ state, ledgerEntries: ledger });

    expect(report.format).toBe('pistable-benchmark-report/7.0');
    const ids = report.benchmarks.map((b) => b.id);
    expect(ids).toContain('dual_value_liquidity_gap');
    expect(ids).toContain('dual_value_schema_validate');
    expect(
      validateBundleAgainstSchema(report, 'pistable-benchmark-report/7.0')
        .valid,
    ).toBe(true);
  });

  it('blocks dual_value_update, benchmark_save, and state_reset under auditorGuard while allowing read-only export', async () => {
    let blockedCount = 0;
    const onBlocked = () => {
      blockedCount += 1;
    };

    expect(
      runGuardedMutation(true, 'dual_value_update', () => {}, onBlocked),
    ).toBe(false);
    expect(
      runGuardedMutation(true, 'benchmark_save', () => {}, onBlocked),
    ).toBe(false);
    expect(
      runGuardedMutation(true, 'state_reset', () => {}, onBlocked),
    ).toBe(false);
    expect(blockedCount).toBe(3);

    // Read-only dual-value export still works
    const state = createDefaultState();
    const metrics = computeDualValueMetrics({
      circulatingSpiMicro: toBigIntSafe(state.circulatingSupplyPiMicro),
      verifiedReserveUsdMicro: computeTotalReserveUsdMicro(state.reserves),
      scenario: state.dualValue,
    });
    const bundle = await exportDualValueBundleV8({ metrics });
    expect(bundle.format).toBe('pistable-dual-value/8.0');

    // Non-auditor reset clears v8 storage cleanly
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    const reset = resetPersistedState();
    expect(reset.schemaVersion).toBe('11.0');
    expect(storage.getItem(STORAGE_KEY_BACKUP_V10)).toBeNull();
  });
});
