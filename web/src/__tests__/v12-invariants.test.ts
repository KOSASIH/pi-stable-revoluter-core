import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  INVARIANT_BUNDLE_FORMAT,
  VERIFICATION_MODE_SIM,
  diffAuditSnapshots,
  exportInvariantBundleV12,
  runInvariantProverSuite,
  verifyInvariantBundleV12,
} from '../lib/invariantProver';
import { runBenchmarkSuite } from '../lib/benchmarkEngine';
import { createSeedLedgerEntries } from '../lib/ledgerChain';
import { canonicalizeForJson, computeSha256Hex } from '../lib/snapshot';
import { validateBundleAgainstSchema } from '../schemas/bundleSchemas';
import { runGuardedMutation } from '../state/auditorGuard';
import {
  STORAGE_KEY,
  STORAGE_KEY_BACKUP_V11,
  STORAGE_KEY_V1,
  STORAGE_KEY_V10,
  STORAGE_KEY_V11,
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

async function sealSnapshot(
  payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const bundleDigest = await computeSha256Hex(
    JSON.stringify(canonicalizeForJson(payload)),
  );
  return { ...payload, bundleDigest };
}

describe('V12.0 Invariants — Migration, Property-Based Prover, Air-Gap Diff & Auditor Guard', () => {
  const storage = createMemoryStorage();

  beforeEach(() => {
    storage.clear();
    vi.stubGlobal('window', {
      localStorage: storage,
      location: { search: '' },
    });
  });

  it('migrates pistable_web_v11 into pistable_web_v12 preserving all prior fields and saving pistable_web_backup_v11', () => {
    const base = createDefaultState(1_735_000_000_000);
    const v11State = {
      ...base,
      schemaVersion: '11.0',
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
      settings: {
        ...base.settings,
        locale: 'id' as const,
        currency: 'IDR' as const,
        usdToIdrRate: '16500',
      },
    };

    const rawV11 = JSON.stringify(v11State);
    storage.setItem(STORAGE_KEY_V11, rawV11);

    const loaded = loadPersistedState();
    expect(loaded.warning).toBeNull();
    expect(loaded.migratedFromVersion).toBe('11.0');
    expect(loaded.state.schemaVersion).toBe('12.0');
    expect(storage.getItem(STORAGE_KEY_BACKUP_V11)).toBe(rawV11);
    expect(loaded.state.settings.locale).toBe('id');
    expect(loaded.state.settings.usdToIdrRate).toBe('16500');
    expect(loaded.state.readinessReports).toHaveLength(1);
    expect(loaded.state.zkSnapshots).toHaveLength(1);
    expect(loaded.state.invariantRuns).toEqual([]);
  });

  it('supports chained migration fallback across v10 and v1 into v12', () => {
    const base = createDefaultState(1_735_000_000_000);
    storage.setItem(
      STORAGE_KEY_V10,
      JSON.stringify({ ...base, schemaVersion: '10.0' }),
    );
    const fromV10 = loadPersistedState();
    expect(fromV10.state.schemaVersion).toBe('12.0');
    expect(fromV10.migratedFromVersion).toBe('10.0');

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

  it('runs deterministic seeded Mulberry32 property checks across all 5 invariants and shrinks injected counterexamples', async () => {
    const runA = await runInvariantProverSuite({ seed: 314159, trialsPerProperty: 100 });
    const runB = await runInvariantProverSuite({ seed: 314159, trialsPerProperty: 100 });
    const runDiffSeed = await runInvariantProverSuite({ seed: 271828, trialsPerProperty: 100 });

    expect(runA.verificationMode).toBe(VERIFICATION_MODE_SIM);
    expect(runA.aiDirectSigning).toBe(false);
    expect(runA.overallStatus).toBe('PASS');
    expect(runA.passedCount).toBe(5);
    expect(runA.failedCount).toBe(0);
    expect(runA.reportDigest).toBe(runB.reportDigest);
    expect(runA).toEqual(runB);
    expect(runDiffSeed.overallStatus).toBe('PASS');

    // Inject fault and confirm deterministic binary shrinking & SHA-256 witness hash
    const faultRun = await runInvariantProverSuite({
      seed: 314159,
      trialsPerProperty: 60,
      injectFaultProperty: 'LEDGER_ZERO_DRIFT_BALANCE',
    });
    expect(faultRun.overallStatus).toBe('FAIL');
    expect(faultRun.failedCount).toBe(1);
    const failedProp = faultRun.properties.find((p) => p.id === 'LEDGER_ZERO_DRIFT_BALANCE');
    expect(failedProp?.status).toBe('FAIL');
    expect(failedProp?.counterexample).not.toBeNull();
    expect(failedProp?.counterexample?.shrunkValue).toBe('1');
    expect(failedProp?.counterexample?.shrinkSteps).toBeGreaterThan(0);
    expect(failedProp?.counterexample?.witnessHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('classifies air-gapped snapshot diffs into IDENTICAL, APPEND_ONLY_EPOCH, PARAMETER_DRIFT, and HASH_MISMATCH', async () => {
    const basePayload = {
      format: INVARIANT_BUNDLE_FORMAT,
      schemaVersion: '12.0',
      verificationMode: VERIFICATION_MODE_SIM,
      pegUsdMicro: '314159000000',
      deadbandBps: 50,
      epochSeals: [{ epochIndex: 0, sealHash: 'a'.repeat(64) }],
    };

    const snapA = await sealSnapshot(basePayload);
    const snapIdentical = await sealSnapshot(basePayload);

    // 1. IDENTICAL
    const resIdentical = await diffAuditSnapshots(snapA, snapIdentical);
    expect(resIdentical.classification).toBe('IDENTICAL');
    expect(resIdentical.silentHistoryRewrite).toBe(false);
    expect(resIdentical.diffCount).toBe(0);

    // 2. APPEND_ONLY_EPOCH
    const snapAppended = await sealSnapshot({
      ...basePayload,
      epochSeals: [
        ...basePayload.epochSeals,
        { epochIndex: 1, sealHash: 'b'.repeat(64) },
      ],
    });
    const resAppend = await diffAuditSnapshots(snapA, snapAppended);
    expect(resAppend.classification).toBe('APPEND_ONLY_EPOCH');
    expect(resAppend.silentHistoryRewrite).toBe(false);
    expect(resAppend.diffs.some((d) => d.path === '/epochSeals/1' && d.kind === 'added')).toBe(
      true,
    );

    // 3. PARAMETER_DRIFT
    const snapDrift = await sealSnapshot({
      ...basePayload,
      deadbandBps: 75,
    });
    const resDrift = await diffAuditSnapshots(snapA, snapDrift);
    expect(resDrift.classification).toBe('PARAMETER_DRIFT');
    expect(resDrift.silentHistoryRewrite).toBe(false);
    expect(resDrift.diffs.some((d) => d.path === '/deadbandBps')).toBe(true);

    // 4. HASH_MISMATCH via silent historical rewrite (even with valid outer digest)
    const snapRewrite = await sealSnapshot({
      ...basePayload,
      epochSeals: [{ epochIndex: 0, sealHash: 'f'.repeat(64) }],
    });
    const resRewrite = await diffAuditSnapshots(snapA, snapRewrite);
    expect(resRewrite.classification).toBe('HASH_MISMATCH');
    expect(resRewrite.silentHistoryRewrite).toBe(true);
    expect(resRewrite.digestCheckB.valid).toBe(true);

    // 5. HASH_MISMATCH via broken embedded digest
    const resBadDigest = await diffAuditSnapshots(snapA, {
      ...snapA,
      deadbandBps: 99,
    });
    expect(resBadDigest.classification).toBe('HASH_MISMATCH');
    expect(resBadDigest.digestCheckB.valid).toBe(false);
  });

  it('validates pistable-invariant-bundle/12.0 schema, verifies digests, and reports RFC 6901 error pointers', async () => {
    const bundle = await exportInvariantBundleV12({
      seed: 314159,
      trialsPerProperty: 40,
      latestEpochSealHash: 'genesis',
      generatedAt: '2026-12-31T00:00:00.000Z',
    });

    const schemaOk = validateBundleAgainstSchema(bundle, INVARIANT_BUNDLE_FORMAT);
    expect(schemaOk.valid).toBe(true);
    expect((await verifyInvariantBundleV12(bundle)).valid).toBe(true);

    // Tampered peg and mode yield exact JSON Pointers
    const schemaBad = validateBundleAgainstSchema(
      {
        ...bundle,
        verificationMode: 'CERTIFIED-COQ',
        pegUsdMicro: '314158000000',
      },
      INVARIANT_BUNDLE_FORMAT,
    );
    expect(schemaBad.valid).toBe(false);
    expect(schemaBad.errors.map((e) => e.path)).toEqual(
      expect.arrayContaining(['/verificationMode', '/pegUsdMicro']),
    );
  });

  it('includes invariant_prover_trials and airgap_snapshot_diff in benchmark suite', async () => {
    const state = createDefaultState(1_735_000_000_000);
    const ledger = await createSeedLedgerEntries();
    const report = await runBenchmarkSuite({ state, ledgerEntries: ledger });
    const ids = report.benchmarks.map((b) => b.id);
    expect(ids).toContain('invariant_prover_trials');
    expect(ids).toContain('airgap_snapshot_diff');
  });

  it('blocks invariant_run_save and state_reset under auditorGuard while allowing read-only prover runs and export', async () => {
    let blocked = 0;
    const onBlocked = () => {
      blocked += 1;
    };
    expect(
      runGuardedMutation(true, 'invariant_run_save', () => {}, onBlocked),
    ).toBe(false);
    expect(runGuardedMutation(true, 'state_reset', () => {}, onBlocked)).toBe(false);
    expect(blocked).toBe(2);

    // Read-only execution and export stay usable
    const bundle = await exportInvariantBundleV12({ seed: 99, trialsPerProperty: 25 });
    expect((await verifyInvariantBundleV12(bundle)).valid).toBe(true);

    // Non-auditor reset clears V12 storage & V11 backup cleanly
    const state = createDefaultState(1_735_000_000_000);
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    storage.setItem(STORAGE_KEY_BACKUP_V11, '{}');
    const reset = resetPersistedState();
    expect(reset.schemaVersion).toBe('12.0');
    expect(storage.getItem(STORAGE_KEY_BACKUP_V11)).toBeNull();
  });
});
