import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  AGILITY_POLICY_DUAL,
  CRYPTO_MODE_SIM,
  buildHybridPqEnvelope,
  exportZkPqBundleV11,
  generateZkSolvencyProof,
  simulateDowngradeAttack,
  verifyHybridPqEnvelope,
  verifyRedactedSolvencyProof,
  verifySelectiveDisclosureWitness,
  verifyZkPqBundleV11,
} from '../lib/zkPqEngine';
import { runBenchmarkSuite } from '../lib/benchmarkEngine';
import { createSeedLedgerEntries } from '../lib/ledgerChain';
import { validateBundleAgainstSchema } from '../schemas/bundleSchemas';
import { runGuardedMutation } from '../state/auditorGuard';
import {
  STORAGE_KEY,
  STORAGE_KEY_BACKUP_V10,
  STORAGE_KEY_V1,
  STORAGE_KEY_V9,
  STORAGE_KEY_V10,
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

describe('V11.0 Invariants — Migration, Redacted ZK Solvency, Hybrid PQ Envelope & Auditor Guard', () => {
  const storage = createMemoryStorage();

  beforeEach(() => {
    storage.clear();
    vi.stubGlobal('window', {
      localStorage: storage,
      location: { search: '' },
    });
  });

  it('migrates pistable_web_v10 into pistable_web_v11 preserving all prior fields and saving pistable_web_backup_v10', () => {
    const base = createDefaultState(1_735_000_000_000);
    const v10State = {
      ...base,
      schemaVersion: '10.0',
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
          totalDurationMs: 14.5,
          suiteCount: 8,
        },
      ],
      chaosHistory: [
        {
          id: 'chaos-1',
          runAt: '2026-03-01T00:00:00.000Z',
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

    const rawV10 = JSON.stringify(v10State);
    storage.setItem(STORAGE_KEY_V10, rawV10);

    const loaded = loadPersistedState();
    expect(loaded.warning).toBeNull();
    expect(loaded.migratedFromVersion).toBe('10.0');
    expect(loaded.state.schemaVersion).toBe('11.0');
    expect(storage.getItem(STORAGE_KEY_BACKUP_V10)).toBe(rawV10);
    expect(loaded.state.settings.locale).toBe('id');
    expect(loaded.state.settings.usdToIdrRate).toBe('16500');
    expect(loaded.state.readinessReports).toHaveLength(1);
    expect(loaded.state.benchmarkHistory).toHaveLength(1);
    expect(loaded.state.chaosHistory).toHaveLength(1);
    expect(loaded.state.zkSnapshots).toEqual([]);
  });

  it('supports chained migration fallback across v9 and v1 into v11', () => {
    const base = createDefaultState(1_735_000_000_000);
    storage.setItem(
      STORAGE_KEY_V9,
      JSON.stringify({ ...base, schemaVersion: '9.0' }),
    );
    const fromV9 = loadPersistedState();
    expect(fromV9.state.schemaVersion).toBe('11.0');
    expect(fromV9.migratedFromVersion).toBe('9.0');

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

  it('verifies redacted ZK solvency proof, omits raw sibling balances, supports selective disclosure, and catches +1n micro-unit mutation', async () => {
    const state = createDefaultState(1_735_000_000_000);
    const runA = await generateZkSolvencyProof({ state, seed: 314159 });
    const runB = await generateZkSolvencyProof({ state, seed: 314159 });

    // Deterministic commitments (zero Math.random())
    expect(runA.publicProof.proofDigest).toBe(runB.publicProof.proofDigest);
    expect(runA.publicProof.cryptoMode).toBe(CRYPTO_MODE_SIM);
    expect(runA.publicProof.solvent).toBe(true);
    expect(runA.publicProof.allNonNegative).toBe(true);

    // Public proof strictly omits raw amountMicro and blindingSaltHex
    for (const c of runA.publicProof.commitments) {
      expect('amountMicro' in c).toBe(false);
      expect('blindingSaltHex' in c).toBe(false);
    }

    const ok = await verifyRedactedSolvencyProof(runA.publicProof, runA.witnesses);
    expect(ok.valid).toBe(true);
    expect(ok.solvencyOk).toBe(true);
    expect(ok.nonNegativeOk).toBe(true);

    // Selective disclosure verifies one participant witness without sibling exposure
    const single = await verifySelectiveDisclosureWitness(
      runA.publicProof,
      runA.witnesses[0],
    );
    expect(single.valid).toBe(true);
    expect(single.matchedRefId).toBe(runA.publicProof.commitments[0].refId);

    // +1n micro-unit mutation MUST fail verification immediately
    const tamperedWitnesses = runA.witnesses.map((w, idx) =>
      idx === 0
        ? { ...w, amountMicro: (BigInt(w.amountMicro) + 1n).toString() }
        : w,
    );
    const failed = await verifyRedactedSolvencyProof(
      runA.publicProof,
      tamperedWitnesses,
    );
    expect(failed.valid).toBe(false);
    expect(failed.tamperedRefId).toBe(runA.publicProof.commitments[0].refId);
  });

  it('accepts dual-leg Ed25519 + ML-DSA-65 SIM-NON-LIVE envelopes and rejects stripped or downgraded attacks', async () => {
    const payloadHash = 'a'.repeat(64);
    const env = await buildHybridPqEnvelope({
      payloadSha256: payloadHash,
      keyEpochId: 'KEY-EPOCH-TEST',
      createdAt: '2026-12-31T00:00:00.000Z',
    });
    expect(env.cryptoMode).toBe(CRYPTO_MODE_SIM);
    expect(env.agilityPolicy).toBe(AGILITY_POLICY_DUAL);
    expect(env.legs).toHaveLength(2);

    const valid = await verifyHybridPqEnvelope(env);
    expect(valid.valid).toBe(true);
    expect(valid.downgradeDetected).toBe(false);

    // Strip ML-DSA-65 leg
    const strippedPq = simulateDowngradeAttack(env, 'strip_pq');
    const strippedPqRes = await verifyHybridPqEnvelope(strippedPq);
    expect(strippedPqRes.valid).toBe(false);
    expect(strippedPqRes.missingPostQuantumLeg).toBe(true);

    // Strip classical Ed25519 leg
    const strippedClassic = simulateDowngradeAttack(env, 'strip_classical');
    const strippedClassicRes = await verifyHybridPqEnvelope(strippedClassic);
    expect(strippedClassicRes.valid).toBe(false);
    expect(strippedClassicRes.missingClassicalLeg).toBe(true);

    // Swap algorithm identifier downgrade
    const swapped = simulateDowngradeAttack(env, 'swap_alg');
    const swappedRes = await verifyHybridPqEnvelope(swapped);
    expect(swappedRes.valid).toBe(false);
    expect(swappedRes.downgradeDetected).toBe(true);
  });

  it('validates pistable-zk-pq-bundle/11.0 bundles and pinpoints exact RFC 6901 JSON Pointer errors', async () => {
    const state = createDefaultState(1_735_000_000_000);
    const bundle = await exportZkPqBundleV11({
      state,
      seed: 314159,
      latestEpochSealHash: 'genesis',
      generatedAt: '2026-12-31T00:00:00.000Z',
    });

    const schemaOk = validateBundleAgainstSchema(
      bundle,
      'pistable-zk-pq-bundle/11.0',
    );
    expect(schemaOk.valid).toBe(true);
    expect((await verifyZkPqBundleV11(bundle)).valid).toBe(true);

    // Malformed fields produce exact JSON Pointer paths
    const badSchema = validateBundleAgainstSchema(
      {
        ...bundle,
        cryptoMode: 'LIVE-HSM',
        pqEnvelope: {
          ...bundle.pqEnvelope,
          agilityPolicy: 'SINGLE_LEG_OK',
        },
      },
      'pistable-zk-pq-bundle/11.0',
    );
    expect(badSchema.valid).toBe(false);
    expect(badSchema.errors.map((e) => e.path)).toEqual(
      expect.arrayContaining(['/cryptoMode', '/pqEnvelope/agilityPolicy']),
    );
  });

  it('includes ZK commitment batch verification and V11.0 schema validation in benchmark suite', async () => {
    const state = createDefaultState(1_735_000_000_000);
    const ledger = await createSeedLedgerEntries();
    const report = await runBenchmarkSuite({ state, ledgerEntries: ledger });
    const ids = report.benchmarks.map((b) => b.id);
    expect(ids).toContain('zk_commitment_batch_verify');
    expect(ids).toContain('zk_pq_bundle_schema_validate');
  });

  it('blocks zk_snapshot_save and state_reset under auditorGuard while allowing read-only verification and export', async () => {
    let blocked = 0;
    const onBlocked = () => {
      blocked += 1;
    };
    expect(
      runGuardedMutation(true, 'zk_snapshot_save', () => {}, onBlocked),
    ).toBe(false);
    expect(
      runGuardedMutation(true, 'state_reset', () => {}, onBlocked),
    ).toBe(false);
    expect(blocked).toBe(2);

    // Read-only proof generation, verification, and bundle export remain usable
    const state = createDefaultState(1_735_000_000_000);
    const bundle = await exportZkPqBundleV11({ state, seed: 77 });
    expect((await verifyZkPqBundleV11(bundle)).valid).toBe(true);

    // Non-auditor reset clears V11 storage and V10 backup cleanly
    storage.setItem(STORAGE_KEY, JSON.stringify(state));
    storage.setItem(STORAGE_KEY_BACKUP_V10, '{}');
    const reset = resetPersistedState();
    expect(reset.schemaVersion).toBe('11.0');
    expect(storage.getItem(STORAGE_KEY_BACKUP_V10)).toBeNull();
  });
});
