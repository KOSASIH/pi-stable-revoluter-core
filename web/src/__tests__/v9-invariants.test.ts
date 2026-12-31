import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ALL_CHAOS_SCENARIOS,
  createMulberry32,
  runChaosFaultLab,
} from '../lib/chaosEngine';
import {
  GENESIS_EPOCH_PREV_HASH,
  buildEpochSealFromDigests,
  generateLiveEpochSealV9,
  verifyEpochChain,
  verifyEpochSealBundleV9,
  type EpochSealBundleV9,
} from '../lib/epochSeal';
import { runBenchmarkSuite } from '../lib/benchmarkEngine';
import { createSeedLedgerEntries } from '../lib/ledgerChain';
import { validateBundleAgainstSchema } from '../schemas/bundleSchemas';
import { runGuardedMutation } from '../state/auditorGuard';
import {
  STORAGE_KEY,
  STORAGE_KEY_BACKUP_V10,
  STORAGE_KEY_V1,
  STORAGE_KEY_V7,
  STORAGE_KEY_V8,
  createDefaultState,
} from '../state/defaults';
import { loadPersistedState, resetPersistedState } from '../state/store';
import type { LiveRpcConfig } from '../types/protocol';

const TEST_RPC_CONFIG: LiveRpcConfig = {
  rpcUrl: '',
  chainId: '',
  contractAddress: '',
  simulationModeEnv: true,
};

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

describe('V9.0 Invariants — Migration, Mulberry32 Chaos Lab, Multi-Epoch Seal & Auditor Guard', () => {
  const storage = createMemoryStorage();

  beforeEach(() => {
    storage.clear();
    vi.stubGlobal('window', {
      localStorage: storage,
      location: { search: '' },
    });
  });

  it('migrates pistable_web_v8 to pistable_web_v9 preserving all prior fields and saving pistable_web_backup_v8', () => {
    const base = createDefaultState(1_735_000_000_000);
    const v8State = {
      ...base,
      schemaVersion: '8.0',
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
          totalDurationMs: 11.2,
          suiteCount: 6,
        },
      ],
      dualValue: {
        marketMpiUsdMicro: '2500000',
        redemptionDemandSpiMicro: '25000000',
        liquidReserveShareBps: 7500,
      },
      settings: {
        ...base.settings,
        locale: 'id' as const,
        currency: 'IDR' as const,
        usdToIdrRate: '16500',
      },
    };
    const rawV8 = JSON.stringify(v8State);
    storage.setItem(STORAGE_KEY_V8, rawV8);

    const loaded = loadPersistedState();
    expect(loaded.state.schemaVersion).toBe('11.0');
    expect(loaded.migratedFromVersion).toBe('8.0');
    expect(storage.getItem(STORAGE_KEY_BACKUP_V10)).toBe(rawV8);
    expect(loaded.state.readinessReports).toHaveLength(1);
    expect(loaded.state.benchmarkHistory).toHaveLength(1);
    expect(loaded.state.dualValue.marketMpiUsdMicro).toBe('2500000');
    expect(loaded.state.settings.usdToIdrRate).toBe('16500');
    expect(loaded.state.chaosHistory).toEqual([]);
    expect(loaded.state.epochSeals).toEqual([]);
  });

  it('supports chained migration fallback across v7 and v1 into v9', () => {
    const base = createDefaultState(1_735_000_000_000);
    storage.setItem(
      STORAGE_KEY_V7,
      JSON.stringify({ ...base, schemaVersion: '7.0' }),
    );
    const fromV7 = loadPersistedState();
    expect(fromV7.state.schemaVersion).toBe('11.0');
    expect(fromV7.migratedFromVersion).toBe('7.0');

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

  it('produces bit-for-bit identical Chaos Fault Lab traces for equal Mulberry32 seeds and contains all 5 scenarios', async () => {
    const rngA = createMulberry32(314159);
    const rngB = createMulberry32(314159);
    expect([rngA(), rngA(), rngA()]).toEqual([rngB(), rngB(), rngB()]);

    const state = createDefaultState(1_735_000_000_000);
    const beforeSnapshot = JSON.stringify(state);
    const ledger = await createSeedLedgerEntries();

    const run1 = await runChaosFaultLab({
      state,
      ledgerEntries: ledger,
      seed: 314159,
    });
    const run2 = await runChaosFaultLab({
      state,
      ledgerEntries: ledger,
      seed: 314159,
    });
    const runDiffSeed = await runChaosFaultLab({
      state,
      ledgerEntries: ledger,
      seed: 271828,
    });

    // Live state must never be mutated by fault drills
    expect(JSON.stringify(state)).toBe(beforeSnapshot);
    expect(run1).toEqual(run2);
    expect(run1.reportDigest).toBe(run2.reportDigest);
    expect(run1.reportDigest).not.toBe(runDiffSeed.reportDigest);
    expect(run1.scenarioCount).toBe(ALL_CHAOS_SCENARIOS.length);
    expect(run1.containedCount).toBe(5);
    expect(run1.breachedCount).toBe(0);
    expect(
      validateBundleAgainstSchema(run1, 'pistable-chaos-report/9.0').valid,
    ).toBe(true);
  });

  it('seals all 10 layers into deterministic Merkle roots, chains epochs, and pinpoints single-char tampers', async () => {
    const state = createDefaultState(1_735_000_000_000);
    const ledger = await createSeedLedgerEntries();

    const epoch0A = await generateLiveEpochSealV9({
      state,
      ledgerEntries: ledger,
      rpcConfig: TEST_RPC_CONFIG,
      simulationMode: true,
      aiDirectSigning: false,
      epochIndex: 0,
      prevEpochSealHash: GENESIS_EPOCH_PREV_HASH,
      chaosSeed: 314159,
      generatedAt: '2026-12-31T00:00:00.000Z',
    });
    const epoch0B = await generateLiveEpochSealV9({
      state,
      ledgerEntries: ledger,
      rpcConfig: TEST_RPC_CONFIG,
      simulationMode: true,
      aiDirectSigning: false,
      epochIndex: 0,
      prevEpochSealHash: GENESIS_EPOCH_PREV_HASH,
      chaosSeed: 314159,
      generatedAt: '2026-12-31T00:00:00.000Z',
    });

    expect(epoch0A.masterMerkleRoot).toBe(epoch0B.masterMerkleRoot);
    expect(epoch0A.sealHash).toBe(epoch0B.sealHash);
    expect(epoch0A.layers).toHaveLength(10);
    expect(
      validateBundleAgainstSchema(epoch0A, 'pistable-epoch-seal/9.0').valid,
    ).toBe(true);

    // Chain epoch 1 to epoch 0
    const epoch1 = await buildEpochSealFromDigests({
      epochIndex: 1,
      prevEpochSealHash: epoch0A.sealHash,
      chaosSeed: 314160,
      generatedAt: '2026-12-31T01:00:00.000Z',
      digests: Object.fromEntries(
        epoch0A.layers.map((l) => [
          l.layer,
          { schemaFormat: l.schemaFormat, digest: l.digest },
        ]),
      ) as Record<
        EpochSealBundleV9['layers'][number]['layer'],
        { schemaFormat: string; digest: string }
      >,
    });

    const chainCheck = await verifyEpochChain([epoch0A, epoch1]);
    expect(chainCheck.valid).toBe(true);

    // Broken parent link caught
    const brokenChain = await verifyEpochChain([
      epoch0A,
      { ...epoch1, prevEpochSealHash: 'bad_prev_hash' },
    ]);
    expect(brokenChain.valid).toBe(false);
    expect(brokenChain.brokenEpoch).toBe(1);

    // Single-character tamper localized to exact layer
    const tampered: EpochSealBundleV9 = JSON.parse(
      JSON.stringify(epoch0A),
    ) as EpochSealBundleV9;
    const targetLayer = tampered.layers[4]; // v6_policy_report
    targetLayer.digest = `${targetLayer.digest[0] === '0' ? '1' : '0'}${targetLayer.digest.slice(1)}`;
    const tamperResult = await verifyEpochSealBundleV9(tampered);
    expect(tamperResult.valid).toBe(false);
    expect(tamperResult.tamperedLayer).toBe('v6_policy_report');

    // Schema error pointer check
    const schemaErr = validateBundleAgainstSchema(
      { ...epoch0A, pegUsdMicro: '999', epochIndex: -1 },
      'pistable-epoch-seal/9.0',
    );
    expect(schemaErr.valid).toBe(false);
    expect(schemaErr.errors.map((e) => e.path)).toEqual(
      expect.arrayContaining(['/pegUsdMicro', '/epochIndex']),
    );
  });

  it('includes pistable-epoch-seal/9.0 schema validation and chaos drills in benchmark suite', async () => {
    const state = createDefaultState(1_735_000_000_000);
    const ledger = await createSeedLedgerEntries();
    const report = await runBenchmarkSuite({ state, ledgerEntries: ledger });
    const ids = report.benchmarks.map((b) => b.id);
    expect(ids).toContain('epoch_seal_schema_validate');
    expect(ids).toContain('chaos_fault_lab_suite');
  });

  it('blocks chaos_save, epoch_seal_save, and state_reset under auditorGuard while allowing read-only runs & verification', async () => {
    let blocked = 0;
    const onBlocked = () => {
      blocked += 1;
    };
    expect(runGuardedMutation(true, 'chaos_save', () => {}, onBlocked)).toBe(
      false,
    );
    expect(
      runGuardedMutation(true, 'epoch_seal_save', () => {}, onBlocked),
    ).toBe(false);
    expect(runGuardedMutation(true, 'state_reset', () => {}, onBlocked)).toBe(
      false,
    );
    expect(blocked).toBe(3);

    // Read-only chaos dry-run and epoch seal generation remain available
    const state = createDefaultState(1_735_000_000_000);
    const ledger = await createSeedLedgerEntries();
    const dryRun = await runChaosFaultLab({
      state,
      ledgerEntries: ledger,
      seed: 42,
    });
    expect(dryRun.containedCount).toBe(5);

    const seal = await generateLiveEpochSealV9({
      state,
      ledgerEntries: ledger,
      rpcConfig: TEST_RPC_CONFIG,
      simulationMode: true,
      aiDirectSigning: false,
      epochIndex: 0,
      prevEpochSealHash: GENESIS_EPOCH_PREV_HASH,
      chaosSeed: 42,
    });
    expect((await verifyEpochSealBundleV9(seal)).valid).toBe(true);

    // Non-auditor reset clears V9 storage and backup cleanly
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    const reset = resetPersistedState();
    expect(reset.schemaVersion).toBe('11.0');
    expect(storage.getItem(STORAGE_KEY_BACKUP_V10)).toBeNull();
  });
});
