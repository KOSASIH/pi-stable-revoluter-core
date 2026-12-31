import { beforeEach, describe, expect, it } from 'vitest';
import { vi } from 'vitest';
import {
  GLOBAL_ROUTING_BUNDLE_FORMAT,
  SETTLEMENT_ENV_SIM,
  computeCorridorWaterfallRoute,
  createDefaultFxRates,
  createDefaultLiquidityTiers,
  createSimulatedQuoteLock,
  evaluateJurisdictionRulepacks,
  evaluateQuoteLockStatus,
  exportGlobalRoutingBundleV13,
  formatCorridorAmount,
  verifyGlobalRoutingBundleV13,
} from '../lib/globalRoutingEngine';
import { runBenchmarkSuite } from '../lib/benchmarkEngine';
import { createSeedLedgerEntries } from '../lib/ledgerChain';
import { MICRO_SCALE, PEG_USD_MICRO } from '../lib/microMath';
import { validateBundleAgainstSchema } from '../schemas/bundleSchemas';
import { runGuardedMutation } from '../state/auditorGuard';
import {
  STORAGE_KEY,
  STORAGE_KEY_BACKUP_V12,
  STORAGE_KEY_V1,
  STORAGE_KEY_V11,
  STORAGE_KEY_V12,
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

describe('V13.0 Invariants — Migration, Global FX Waterfall Router, Rulepack Matrix & Auditor Guard', () => {
  const storage = createMemoryStorage();

  beforeEach(() => {
    storage.clear();
    vi.stubGlobal('window', {
      localStorage: storage,
      location: { search: '' },
    });
  });

  it('migrates pistable_web_v12 into pistable_web_v13 preserving all prior fields and saving pistable_web_backup_v12', () => {
    const base = createDefaultState(1_735_000_000_000);
    const v12State = {
      ...base,
      schemaVersion: '12.0',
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
      zkSnapshots: [
        {
          id: 'zk-1',
          generatedAt: '2026-04-01T00:00:00.000Z',
          seed: 314159,
          coverageRatioBps: '11000',
          solvent: true,
          redactedCount: 4,
          commitmentMerkleRoot: 'a'.repeat(64),
          proofDigest: 'b'.repeat(64),
          keyEpochId: 'KEY-EPOCH-1',
          cryptoMode: 'SIM-NON-LIVE' as const,
        },
      ],
      invariantRuns: [
        {
          id: 'inv-1',
          runAt: '2026-05-01T00:00:00.000Z',
          seed: 314159,
          trialsPerProperty: 250,
          passedCount: 5,
          failedCount: 0,
          overallStatus: 'PASS' as const,
          reportDigest: 'c'.repeat(64),
          verificationMode: 'SIM-NON-LIVE' as const,
        },
      ],
      settings: {
        ...base.settings,
        locale: 'id' as const,
        currency: 'IDR' as const,
        usdToIdrRate: '16500',
      },
    };

    const rawV12 = JSON.stringify(v12State);
    storage.setItem(STORAGE_KEY_V12, rawV12);

    const loaded = loadPersistedState();
    expect(loaded.warning).toBeNull();
    expect(loaded.migratedFromVersion).toBe('12.0');
    expect(loaded.state.schemaVersion).toBe('13.0');
    expect(storage.getItem(STORAGE_KEY_BACKUP_V12)).toBe(rawV12);
    expect(loaded.state.settings.locale).toBe('id');
    expect(loaded.state.settings.usdToIdrRate).toBe('16500');
    expect(loaded.state.readinessReports).toHaveLength(1);
    expect(loaded.state.zkSnapshots).toHaveLength(1);
    expect(loaded.state.invariantRuns).toHaveLength(1);
    expect(loaded.state.routing.quoteLocks).toEqual([]);
    expect(loaded.state.routing.fxRatesPerUsdMicro.IDR).toBe('16000000000');
  });

  it('supports chained migration fallback across v11 and v1 into v13', () => {
    const base = createDefaultState(1_735_000_000_000);
    storage.setItem(
      STORAGE_KEY_V11,
      JSON.stringify({ ...base, schemaVersion: '11.0' }),
    );
    const fromV11 = loadPersistedState();
    expect(fromV11.state.schemaVersion).toBe('13.0');
    expect(fromV11.migratedFromVersion).toBe('11.0');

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
    expect(fromV1.state.schemaVersion).toBe('13.0');
    expect(fromV1.migratedFromVersion).toBe('1.0');
  });

  it('enforces BigInt FX conversion (1 sPI = Rp 5,026,544,000) and shortest-cost waterfall conservation across USD/IDR/EUR/SGD', () => {
    const fxRates = createDefaultFxRates(16_000n);
    const idrSingle = computeCorridorWaterfallRoute({
      requestedUsdMicro: PEG_USD_MICRO,
      targetCurrency: 'IDR',
      fxRatesPerUsdMicro: fxRates,
    });
    expect(idrSingle.settlementEnv).toBe(SETTLEMENT_ENV_SIM);
    expect(idrSingle.requestedTargetMicro).toBe('5026544000000000');
    expect(
      formatCorridorAmount('IDR', BigInt(idrSingle.requestedTargetMicro)),
    ).toBe('Rp 5,026,544,000');
    expect(idrSingle.conservationVerified).toBe(true);
    expect(idrSingle.unallocatedGapUsdMicro).toBe('0');

    // Verify all currencies route shortest-cost ascending by feeBps with exact conservation
    const currencies = ['USD', 'IDR', 'EUR', 'SGD'] as const;
    const amounts = [
      1n,
      PEG_USD_MICRO,
      150_000_000n * MICRO_SCALE,
      300_000_000n * MICRO_SCALE,
      600_000_000n * MICRO_SCALE, // Exceeds total default depth (480M USD)
    ];

    const tiers = createDefaultLiquidityTiers();
    for (const currency of currencies) {
      for (const amt of amounts) {
        const res = computeCorridorWaterfallRoute({
          requestedUsdMicro: amt,
          targetCurrency: currency,
          fxRatesPerUsdMicro: fxRates,
          tiers,
        });
        expect(res.conservationVerified).toBe(true);
        const sumAlloc = res.allocations.reduce(
          (acc, row) => acc + BigInt(row.allocatedUsdMicro),
          0n,
        );
        expect(sumAlloc).toBe(BigInt(res.totalAllocatedUsdMicro));
        expect(sumAlloc + BigInt(res.unallocatedGapUsdMicro)).toBe(amt);
        // Ascending fee order: TIER_1 (5 bps) -> TIER_2 (18 bps) -> TIER_3 (42 bps)
        expect(res.allocations.map((a) => a.tierId)).toEqual([
          'TIER_1_RESERVE',
          'TIER_2_CORRIDOR_POOL',
          'TIER_3_BUFFER_VAULT',
        ]);
      }
    }

    // Exceeding 480M depth leaves exact 120M unallocated gap
    const overflow = computeCorridorWaterfallRoute({
      requestedUsdMicro: 600_000_000n * MICRO_SCALE,
      targetCurrency: 'USD',
      fxRatesPerUsdMicro: fxRates,
      tiers,
    });
    expect(BigInt(overflow.totalAllocatedUsdMicro)).toBe(
      480_000_000n * MICRO_SCALE,
    );
    expect(BigInt(overflow.unallocatedGapUsdMicro)).toBe(
      120_000_000n * MICRO_SCALE,
    );
  });

  it('manages simulated quote lock lifecycle: LOCKED, EXPIRED, and REJECTED_INSUFFICIENT_DEPTH', async () => {
    const baseMs = 1_767_225_600_000;
    const withinRoute = computeCorridorWaterfallRoute({
      requestedUsdMicro: 10n * PEG_USD_MICRO,
      targetCurrency: 'SGD',
    });
    const lock = await createSimulatedQuoteLock({
      route: withinRoute,
      ttlSeconds: 60,
      createdAtMs: baseMs,
    });
    expect(lock.settlementEnv).toBe(SETTLEMENT_ENV_SIM);
    expect(lock.initialStatus).toBe('LOCKED');
    expect(lock.quoteDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(evaluateQuoteLockStatus(lock, baseMs + 59_999)).toBe('LOCKED');
    expect(evaluateQuoteLockStatus(lock, baseMs + 60_000)).toBe('EXPIRED');

    const overRoute = computeCorridorWaterfallRoute({
      requestedUsdMicro: 500_000_000n * MICRO_SCALE,
      targetCurrency: 'EUR',
    });
    const rejectedLock = await createSimulatedQuoteLock({
      route: overRoute,
      ttlSeconds: 60,
      createdAtMs: baseMs,
    });
    expect(rejectedLock.initialStatus).toBe('REJECTED_INSUFFICIENT_DEPTH');
    expect(evaluateQuoteLockStatus(rejectedLock, baseMs)).toBe(
      'REJECTED_INSUFFICIENT_DEPTH',
    );
  });

  it('evaluates all 4 declarative jurisdiction rulepacks and blocks sub-floor reserves or tampered env tags', () => {
    const state = createDefaultState(1_735_000_000_000);
    const baseline = evaluateJurisdictionRulepacks({ state });
    expect(baseline.map((e) => e.jurisdictionId)).toEqual([
      'ID-SANDBOX-REVIEW',
      'SG-MAS-MODEL',
      'EU-MICA-MODEL',
      'GLOBAL-AUDIT-MODEL',
    ]);
    for (const ev of baseline) {
      expect(ev.settlementEnv).toBe(SETTLEMENT_ENV_SIM);
      expect(ev.blockedCount).toBe(0);
    }

    // Missing SIM-NON-LIVE honesty tag must BLOCK every rulepack
    const tamperedTag = evaluateJurisdictionRulepacks({
      state,
      settlementEnv: 'LIVE-UNVERIFIED',
    });
    for (const ev of tamperedTag) {
      expect(ev.overallStatus).toBe('BLOCKED');
      expect(
        ev.checks.find((c) => c.ruleId.endsWith('::SIM_ENV_LABEL'))?.status,
      ).toBe('BLOCKED');
    }

    // Sub-floor reserve coverage (< 10_000 bps) must BLOCK every rulepack
    const underReserveState = {
      ...state,
      reserves: [
        {
          ...state.reserves[0],
          valueUsdMicro: (200_000_000n * MICRO_SCALE).toString(),
        },
      ],
    };
    const underEval = evaluateJurisdictionRulepacks({ state: underReserveState });
    for (const ev of underEval) {
      expect(ev.overallStatus).toBe('BLOCKED');
      expect(
        ev.checks.find((c) => c.ruleId.endsWith('::RESERVE_COVERAGE'))?.status,
      ).toBe('BLOCKED');
    }
  });

  it('validates pistable-global-routing-bundle/13.0 schema, verifies digest, and reports RFC 6901 JSON Pointers', async () => {
    const state = createDefaultState(1_735_000_000_000);
    const bundle = await exportGlobalRoutingBundleV13({
      state,
      requestedUsdMicro: 5n * PEG_USD_MICRO,
      targetCurrency: 'IDR',
      latestEpochSealHash: 'genesis',
      ttlSeconds: 120,
      generatedAt: '2026-12-31T00:00:00.000Z',
    });

    expect(bundle.settlementEnv).toBe(SETTLEMENT_ENV_SIM);
    expect(bundle.aiDirectSigning).toBe(false);

    const schemaOk = validateBundleAgainstSchema(
      bundle,
      GLOBAL_ROUTING_BUNDLE_FORMAT,
    );
    expect(schemaOk.valid).toBe(true);
    expect((await verifyGlobalRoutingBundleV13(bundle)).valid).toBe(true);

    // Malformed settlementEnv and pegUsdMicro report exact JSON Pointers
    const schemaBad = validateBundleAgainstSchema(
      {
        ...bundle,
        settlementEnv: 'LIVE-FX',
        pegUsdMicro: '314158000000',
      },
      GLOBAL_ROUTING_BUNDLE_FORMAT,
    );
    expect(schemaBad.valid).toBe(false);
    expect(schemaBad.errors.map((e) => e.path)).toEqual(
      expect.arrayContaining(['/settlementEnv', '/pegUsdMicro']),
    );

    // Tampered bundle digest rejected
    const tampered = {
      ...bundle,
      usdToIdrRate: '17000',
    };
    const tamperedCheck = await verifyGlobalRoutingBundleV13(tampered);
    expect(tamperedCheck.valid).toBe(false);
    expect(tamperedCheck.reason).toContain('bundleDigest mismatch');
  });

  it('includes global_waterfall_routing and global_routing_schema_validate in benchmark suite', async () => {
    const state = createDefaultState(1_735_000_000_000);
    const ledger = await createSeedLedgerEntries();
    const report = await runBenchmarkSuite({ state, ledgerEntries: ledger });
    const ids = report.benchmarks.map((b) => b.id);
    expect(ids).toContain('global_waterfall_routing');
    expect(ids).toContain('global_routing_schema_validate');
  });

  it('blocks routing_quote_save, fx_override_update, and state_reset under auditorGuard while allowing dry-run routing and export', async () => {
    let blocked = 0;
    const onBlocked = () => {
      blocked += 1;
    };
    expect(
      runGuardedMutation(true, 'routing_quote_save', () => {}, onBlocked),
    ).toBe(false);
    expect(
      runGuardedMutation(true, 'fx_override_update', () => {}, onBlocked),
    ).toBe(false);
    expect(runGuardedMutation(true, 'state_reset', () => {}, onBlocked)).toBe(
      false,
    );
    expect(blocked).toBe(3);

    // Read-only routing, rulepack inspection, and bundle export remain active
    const state = createDefaultState(1_735_000_000_000);
    const dryRoute = computeCorridorWaterfallRoute({
      requestedUsdMicro: 2n * PEG_USD_MICRO,
      targetCurrency: 'EUR',
    });
    expect(dryRoute.conservationVerified).toBe(true);
    expect(evaluateJurisdictionRulepacks({ state })).toHaveLength(4);
    const bundle = await exportGlobalRoutingBundleV13({ state });
    expect((await verifyGlobalRoutingBundleV13(bundle)).valid).toBe(true);

    // Non-auditor reset clears V13 storage and V12 backup cleanly
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    storage.setItem(STORAGE_KEY_BACKUP_V12, '{}');
    const reset = resetPersistedState();
    expect(reset.schemaVersion).toBe('13.0');
    expect(storage.getItem(STORAGE_KEY_BACKUP_V12)).toBeNull();
  });
});
