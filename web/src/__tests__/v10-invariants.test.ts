import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  computeMultilateralNetting,
  createDefaultClearingInstructions,
  createInitialClearingState,
  executeAtomicDvpBatch,
  exportClearingBundleV10,
  verifyClearingBundleV10,
  type ClearingInstruction,
} from '../lib/clearingEngine';
import { runBenchmarkSuite } from '../lib/benchmarkEngine';
import { createSeedLedgerEntries } from '../lib/ledgerChain';
import { MICRO_SCALE, PEG_USD_MICRO } from '../lib/microMath';
import { validateBundleAgainstSchema } from '../schemas/bundleSchemas';
import { runGuardedMutation } from '../state/auditorGuard';
import {
  STORAGE_KEY,
  STORAGE_KEY_BACKUP_V11,
  STORAGE_KEY_V1,
  STORAGE_KEY_V8,
  STORAGE_KEY_V9,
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

describe('V10.0 Invariants — Migration, Multilateral Netting, Atomic DvP, ISO 20022 & Auditor Guard', () => {
  const storage = createMemoryStorage();

  beforeEach(() => {
    storage.clear();
    vi.stubGlobal('window', {
      localStorage: storage,
      location: { search: '' },
    });
  });

  it('migrates pistable_web_v9 to pistable_web_v10 preserving all prior fields and saving pistable_web_backup_v9', () => {
    const base = createDefaultState(1_735_000_000_000);
    const v9State = {
      ...base,
      schemaVersion: '9.0',
      chaosHistory: [
        {
          id: 'chaos-1',
          runAt: '2026-12-31T00:00:00.000Z',
          seed: 314159,
          scenarioCount: 5,
          containedCount: 5,
          breachedCount: 0,
          reportDigest: 'a'.repeat(64),
        },
      ],
      settings: {
        ...base.settings,
        locale: 'id' as const,
        currency: 'IDR' as const,
        usdToIdrRate: '16500',
      },
    };
    const rawV9 = JSON.stringify(v9State);
    storage.setItem(STORAGE_KEY_V9, rawV9);

    const loaded = loadPersistedState();
    expect(loaded.state.schemaVersion).toBe('12.0');
    expect(loaded.migratedFromVersion).toBe('9.0');
    expect(storage.getItem(STORAGE_KEY_BACKUP_V11)).toBe(rawV9);
    expect(loaded.state.chaosHistory).toHaveLength(1);
    expect(loaded.state.settings.usdToIdrRate).toBe('16500');
    expect(loaded.state.clearing.batches).toEqual([]);
  });

  it('supports chained migration fallback across v8 and v1 into v10', () => {
    const base = createDefaultState(1_735_000_000_000);
    storage.setItem(
      STORAGE_KEY_V8,
      JSON.stringify({ ...base, schemaVersion: '8.0' }),
    );
    const fromV8 = loadPersistedState();
    expect(fromV8.state.schemaVersion).toBe('12.0');
    expect(fromV8.migratedFromVersion).toBe('8.0');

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
    expect(fromV1.state.schemaVersion).toBe('12.0');
    expect(fromV1.migratedFromVersion).toBe('1.0');
  });

  it('guarantees zero-sum multilateral netting (sum === 0n) and exact liquidity-saving basis points', () => {
    const ring: ClearingInstruction[] = [
      {
        id: 'R1',
        senderSpi: 'PARTICIPANT_ALPHA',
        receiverSpi: 'PARTICIPANT_BETA',
        spiAmountMicro: (10n * MICRO_SCALE).toString(),
      },
      {
        id: 'R2',
        senderSpi: 'PARTICIPANT_BETA',
        receiverSpi: 'PARTICIPANT_GAMMA',
        spiAmountMicro: (10n * MICRO_SCALE).toString(),
      },
      {
        id: 'R3',
        senderSpi: 'PARTICIPANT_GAMMA',
        receiverSpi: 'PARTICIPANT_ALPHA',
        spiAmountMicro: (10n * MICRO_SCALE).toString(),
      },
    ];

    const ringNet = computeMultilateralNetting(ring);
    expect(ringNet.zeroSumVerified).toBe(true);
    expect(ringNet.netSumSpiMicro).toBe(0n);
    expect(ringNet.netSumUsdMicro).toBe(0n);
    expect(ringNet.grossVolumeUsdMicro).toBe(30n * PEG_USD_MICRO);
    expect(ringNet.netLiquidityRequiredUsdMicro).toBe(0n);
    // Perfect offsetting cycle achieves 100.00% (10_000n bps) liquidity savings
    expect(ringNet.liquiditySavingsBps).toBe(10_000n);

    const defNet = computeMultilateralNetting(createDefaultClearingInstructions());
    expect(defNet.zeroSumVerified).toBe(true);
    expect(defNet.netSumSpiMicro).toBe(0n);
    expect(defNet.netSumUsdMicro).toBe(0n);
    expect(defNet.liquiditySavingsBps > 0n).toBe(true);
  });

  it('commits atomic DvP when funded and rolls back cleanly with zero balance delta when underfunded', () => {
    const initial = createInitialClearingState();
    const okDvp = executeAtomicDvpBatch({
      balances: initial.balances,
      instructions: createDefaultClearingInstructions(),
    });
    expect(okDvp.status).toBe('SETTLED');
    expect(okDvp.failedParticipant).toBeNull();

    // Journal lines must balance strictly (DR - CR === 0n)
    const debits = okDvp.journalLines.reduce(
      (sum, l) => sum + BigInt(l.debitMicro),
      0n,
    );
    const credits = okDvp.journalLines.reduce(
      (sum, l) => sum + BigInt(l.creditMicro),
      0n,
    );
    expect(debits).toBe(credits);
    expect(debits > 0n).toBe(true);

    // Underfunded batch rolls back atomically with zero balance mutation
    const overdraftInstructions: ClearingInstruction[] = [
      ...createDefaultClearingInstructions(),
      {
        id: 'OVERDRAFT-1',
        senderSpi: 'PARTICIPANT_GAMMA',
        receiverSpi: 'RESERVE_DESK',
        spiAmountMicro: (500n * MICRO_SCALE).toString(),
      },
    ];
    const failedDvp = executeAtomicDvpBatch({
      balances: initial.balances,
      instructions: overdraftInstructions,
    });
    expect(failedDvp.status).toBe('ROLLED_BACK');
    expect(failedDvp.failedParticipant).toBe('PARTICIPANT_GAMMA');
    expect(failedDvp.nextBalances).toEqual(initial.balances);
    expect(failedDvp.journalLines).toHaveLength(0);
  });

  it('tags every ISO 20022 message SIM-NON-LIVE and verifies pistable-clearing-bundle/10.0 schema and digest', async () => {
    const initial = createInitialClearingState();
    const dvp = executeAtomicDvpBatch({
      balances: initial.balances,
      instructions: createDefaultClearingInstructions(),
    });
    const bundle = await exportClearingBundleV10({
      batchId: 'CLR-BATCH-0001',
      dvp,
      currency: 'IDR',
      latestEpochSealHash: 'genesis',
      generatedAt: '2026-12-31T00:00:00.000Z',
    });

    expect(bundle.settlementEnv).toBe('SIM-NON-LIVE');
    expect(bundle.iso20022Messages.map((m) => m.msgType)).toEqual([
      'pacs.008',
      'pacs.009',
      'camt.053',
    ]);
    for (const msg of bundle.iso20022Messages) {
      expect(msg.settlementEnv).toBe('SIM-NON-LIVE');
      expect(msg.payload.settlementEnv).toBe('SIM-NON-LIVE');
    }

    const schemaCheck = validateBundleAgainstSchema(
      bundle,
      'pistable-clearing-bundle/10.0',
    );
    expect(schemaCheck.valid).toBe(true);
    expect((await verifyClearingBundleV10(bundle)).valid).toBe(true);

    // Tampered settlementEnv must fail Draft 2020-12 schema check
    const badSchema = validateBundleAgainstSchema(
      { ...bundle, settlementEnv: 'LIVE' },
      'pistable-clearing-bundle/10.0',
    );
    expect(badSchema.valid).toBe(false);
    expect(badSchema.errors.map((e) => e.path)).toContain('/settlementEnv');
  });

  it('benchmarks V10.0 multilateral netting and clearing bundle schema validation', async () => {
    const state = createDefaultState(1_735_000_000_000);
    const ledger = await createSeedLedgerEntries();
    const report = await runBenchmarkSuite({ state, ledgerEntries: ledger });
    const ids = report.benchmarks.map((b) => b.id);
    expect(ids).toContain('multilateral_netting_bigint');
    expect(ids).toContain('clearing_bundle_schema_validate');
  });

  it('blocks clearing_commit and state_reset under auditorGuard while allowing dry-run netting and evidence export', async () => {
    let blocked = 0;
    const onBlocked = () => {
      blocked += 1;
    };
    expect(
      runGuardedMutation(true, 'clearing_commit', () => {}, onBlocked),
    ).toBe(false);
    expect(runGuardedMutation(true, 'state_reset', () => {}, onBlocked)).toBe(
      false,
    );
    expect(blocked).toBe(2);

    // Read-only netting preview & bundle export stay usable
    const state = createDefaultState();
    const dvp = executeAtomicDvpBatch({
      balances: state.clearing.balances,
      instructions: createDefaultClearingInstructions(),
    });
    const bundle = await exportClearingBundleV10({
      batchId: 'CLR-RO-0001',
      dvp,
      currency: 'USD',
      latestEpochSealHash: 'genesis',
    });
    expect(bundle.format).toBe('pistable-clearing-bundle/10.0');

    // Non-auditor reset clears V10 storage & backup cleanly
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    const reset = resetPersistedState();
    expect(reset.schemaVersion).toBe('12.0');
    expect(storage.getItem(STORAGE_KEY_BACKUP_V11)).toBeNull();
  });
});
