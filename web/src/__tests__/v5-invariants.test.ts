import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  STORAGE_KEY,
  STORAGE_KEY_BACKUP_V4,
  STORAGE_KEY_V1,
  STORAGE_KEY_V2,
  STORAGE_KEY_V3,
  STORAGE_KEY_V4,
  createDefaultState,
} from '../state/defaults';
import { loadPersistedState } from '../state/store';
import { runGuardedMutation } from '../state/auditorGuard';
import { createSeedLedgerEntries } from '../lib/ledgerChain';
import {
  buildReleaseBundleV5,
  evaluateReadinessGate,
  verifyReleaseBundleV5,
} from '../lib/readinessGate';

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

describe('V5.0 chained state migrations (v1/v2/v3/v4 -> v5)', () => {
  it('migrates pistable_web_v4 into pistable_web_v5 preserving all prior fields and saving pistable_web_backup_v4', async () => {
    const storage = new MemoryStorage();
    const base = createDefaultState(1_700_000_000_000);
    const ledger = await createSeedLedgerEntries();
    const v4Payload = {
      ...base,
      schemaVersion: '4.0',
      settings: {
        ...base.settings,
        locale: 'id',
        currency: 'IDR',
        usdToIdrRate: '16550',
      },
      porSnapshots: [
        {
          id: 'por-v4-1',
          timestamp: '2026-12-30T18:00:00.000Z',
          merkleRoot: 'deadbeef1234',
          coverageRatioBps: '11000',
        },
      ],
      ledgerEntries: ledger,
      stressHistory: [
        {
          id: 'stress-v4-1',
          createdAt: '2026-12-30T17:00:00.000Z',
          totalScenarios: 20,
          breakerCount: 2,
          worstRatioBps: '7100',
        },
      ],
    };

    const rawV4 = JSON.stringify(v4Payload);
    storage.setItem(STORAGE_KEY_V4, rawV4);

    const loaded = loadPersistedState(storage);
    expect(loaded.warning).toBeNull();
    expect(loaded.migratedFromVersion).toBe('4.0');
    expect(loaded.state.schemaVersion).toBe(SCHEMA_VERSION);
    expect(loaded.state.schemaVersion).toBe('5.0');
    expect(loaded.state.settings.locale).toBe('id');
    expect(loaded.state.settings.currency).toBe('IDR');
    expect(loaded.state.settings.usdToIdrRate).toBe('16550');
    expect(loaded.state.porSnapshots).toHaveLength(1);
    expect(loaded.state.ledgerEntries).toHaveLength(ledger.length);
    expect(loaded.state.stressHistory).toHaveLength(1);
    expect(storage.getItem(STORAGE_KEY_BACKUP_V4)).toBe(rawV4);
    expect(storage.getItem(STORAGE_KEY)).not.toBeNull();
  });

  it('supports chained fallback migrations from v3, v2, and v1 into v5', () => {
    const base = createDefaultState(1_700_000_000_000);
    const cases: Array<{ key: string; schemaVersion: string | number; expectedFrom: string }> = [
      { key: STORAGE_KEY_V3, schemaVersion: '3.0', expectedFrom: '3.0' },
      { key: STORAGE_KEY_V2, schemaVersion: '2.0', expectedFrom: '2.0' },
      { key: STORAGE_KEY_V1, schemaVersion: 1, expectedFrom: '1.0' },
    ];

    for (const item of cases) {
      const storage = new MemoryStorage();
      const raw = JSON.stringify({
        ...base,
        schemaVersion: item.schemaVersion,
        settings: { ...base.settings, locale: 'id' },
      });
      storage.setItem(item.key, raw);

      const loaded = loadPersistedState(storage);
      expect(loaded.warning).toBeNull();
      expect(loaded.migratedFromVersion).toBe(item.expectedFrom);
      expect(loaded.state.schemaVersion).toBe('5.0');
      expect(loaded.state.settings.locale).toBe('id');
      expect(storage.getItem(STORAGE_KEY_BACKUP_V4)).toBe(raw);
      expect(storage.getItem(STORAGE_KEY)).not.toBeNull();
    }
  });
});

describe('V5.0 deterministic 8-check Go-Live Readiness Gate', () => {
  it('passes 7 checks and warns on SIMULATED_MANIFEST for valid baseline state', async () => {
    const state = createDefaultState(1_700_000_000_000);
    const ledger = await createSeedLedgerEntries();

    const report = await evaluateReadinessGate({
      state,
      ledgerEntries: ledger,
      evaluatedAt: '2026-12-31T00:00:00.000Z',
    });

    expect(report.checks).toHaveLength(8);
    expect(report.failCount).toBe(0);
    expect(report.warnCount).toBe(1);
    expect(report.passCount).toBe(7);
    expect(report.overallStatus).toBe('WARN');

    const abiCheck = report.checks.find((c) => c.id === 'abi_manifest_loaded');
    expect(abiCheck?.status).toBe('WARN');
    expect(abiCheck?.evidence).toContain('SIMULATED_MANIFEST');

    const compiledReport = await evaluateReadinessGate({
      state,
      ledgerEntries: ledger,
      manifestOverride: {
        manifestType: 'COMPILED_ARTIFACT_MANIFEST',
        readOnly: true,
        contracts: [{ contractName: 'StableCoin', abi: [] }],
      },
      evaluatedAt: '2026-12-31T00:00:00.000Z',
    });
    expect(compiledReport.overallStatus).toBe('PASS');
    expect(compiledReport.passCount).toBe(8);
  });

  it('fails immediately on broken trial balance, bridge conservation drift, or secret-like strings', async () => {
    const state = createDefaultState(1_700_000_000_000);
    const ledger = await createSeedLedgerEntries();

    // 1. Broken trial balance / tampered ledger entry
    const brokenLedger = ledger.map((e, idx) =>
      idx === 1 ? { ...e, memo: `${e.memo} [tampered]` } : e,
    );
    const ledgerFailReport = await evaluateReadinessGate({
      state,
      ledgerEntries: brokenLedger,
    });
    expect(ledgerFailReport.checks.find((c) => c.id === 'ledger_integrity')?.status).toBe('FAIL');
    expect(ledgerFailReport.overallStatus).toBe('FAIL');

    // 2. Bridge conservation drift
    const driftedBridgeState = {
      ...state,
      bridge: {
        ...state.bridge,
        totalBridgedSupplyPiMicro: '999999999999',
      },
    };
    const bridgeFailReport = await evaluateReadinessGate({
      state: driftedBridgeState,
      ledgerEntries: ledger,
    });
    expect(bridgeFailReport.checks.find((c) => c.id === 'bridge_conservation')?.status).toBe('FAIL');
    expect(bridgeFailReport.overallStatus).toBe('FAIL');

    // 3. Secret-like string in state/VITE_* config
    const fakeKey = ['0x', 'a'.repeat(64)].join('');
    const secretFailReport = await evaluateReadinessGate({
      state,
      ledgerEntries: ledger,
      rpcConfig: { rpcUrl: `https://rpc.example.com?key=${fakeKey}` },
    });
    expect(secretFailReport.checks.find((c) => c.id === 'env_hygiene')?.status).toBe('FAIL');
    expect(secretFailReport.overallStatus).toBe('FAIL');
  });
});

describe('V5.0 pistable-release-bundle/5.0 digest determinism, tamper detection & auditor read-only compatibility', () => {
  it('produces deterministic SHA-256 bundle digests and catches single-field tampering or schema downgrade', async () => {
    const state = createDefaultState(1_700_000_000_000);
    const ledger = await createSeedLedgerEntries();
    const ts = '2026-12-31T00:00:00.000Z';

    const bundleA = await buildReleaseBundleV5({
      state,
      ledgerEntries: ledger,
      generatedAt: ts,
    });
    const bundleB = await buildReleaseBundleV5({
      state,
      ledgerEntries: ledger,
      generatedAt: ts,
    });
    expect(bundleA.format).toBe('pistable-release-bundle/5.0');
    expect(bundleA.bundleDigest).toBe(bundleB.bundleDigest);

    const validCheck = await verifyReleaseBundleV5(bundleA);
    expect(validCheck.valid).toBe(true);
    expect(validCheck.overallStatus).toBe('WARN');

    // Single-field tamper: flip WARN -> PASS on abi_manifest_loaded
    const tampered = {
      ...bundleA,
      gateReport: {
        ...bundleA.gateReport,
        checks: bundleA.gateReport.checks.map((c) =>
          c.id === 'abi_manifest_loaded' ? { ...c, status: 'PASS' as const } : c,
        ),
      },
    };
    const tamperCheck = await verifyReleaseBundleV5(tampered);
    expect(tamperCheck.valid).toBe(false);
    expect(tamperCheck.reason).toContain('digest mismatch');

    // Schema downgrade rejected
    const downgraded = {
      ...bundleA,
      schemaVersion: '4.0',
    };
    const downgradeCheck = await verifyReleaseBundleV5(downgraded);
    expect(downgradeCheck.valid).toBe(false);
    expect(downgradeCheck.reason).toContain('downgrade');
  });

  it('allows Readiness Gate evaluation and bundle export while Auditor Read-Only blocks mutations', async () => {
    const auditorReadOnly = true;
    const state = createDefaultState(1_700_000_000_000);
    const ledger = await createSeedLedgerEntries();

    // Non-mutating reads and exports remain fully functional
    const report = await evaluateReadinessGate({ state, ledgerEntries: ledger });
    const bundle = await buildReleaseBundleV5({
      state,
      ledgerEntries: ledger,
      gateReport: report,
    });
    const verified = await verifyReleaseBundleV5(bundle);
    expect(verified.valid).toBe(true);

    // Destructive reset remains strictly blocked by auditorGuard
    let resetRan = false;
    const allowed = runGuardedMutation(auditorReadOnly, 'state_reset', () => {
      resetRan = true;
    });
    expect(allowed).toBe(false);
    expect(resetRan).toBe(false);
  });
});
