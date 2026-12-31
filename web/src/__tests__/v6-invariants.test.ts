import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  STORAGE_KEY,
  STORAGE_KEY_BACKUP_V12,
  STORAGE_KEY_V1,
  STORAGE_KEY_V2,
  STORAGE_KEY_V3,
  STORAGE_KEY_V4,
  STORAGE_KEY_V5,
  createDefaultState,
} from '../state/defaults';
import { loadPersistedState } from '../state/store';
import { runGuardedMutation } from '../state/auditorGuard';
import {
  appendBalancedLedgerEntry,
  createSeedLedgerEntries,
} from '../lib/ledgerChain';
import {
  compareReplayedWithActiveState,
  replayLedgerToStep,
} from '../lib/stateReplay';
import {
  createDefaultPolicyRuleset,
  evaluatePolicyRuleset,
  exportPolicyReportV6,
  verifyPolicyReportV6,
} from '../lib/policyEngine';
import { MICRO_SCALE, PEG_USD_MICRO } from '../lib/microMath';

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

describe('V6.0 -> V13.0 chained state migrations', () => {
  it('migrates pistable_web_v5 into pistable_web_v13 preserving readinessReports and saving pistable_web_backup_v12', async () => {
    const storage = new MemoryStorage();
    const base = createDefaultState(1_700_000_000_000);
    const ledger = await createSeedLedgerEntries();
    const v5Payload = {
      ...base,
      schemaVersion: '5.0',
      settings: {
        ...base.settings,
        locale: 'id',
        currency: 'IDR',
        usdToIdrRate: '16600',
      },
      ledgerEntries: ledger,
      porSnapshots: [
        {
          id: 'por-v5-1',
          timestamp: '2026-12-30T20:00:00.000Z',
          merkleRoot: 'abcd1234',
          coverageRatioBps: '11000',
        },
      ],
      readinessReports: [
        {
          id: 'rg-v5-1',
          evaluatedAt: '2026-12-30T21:00:00.000Z',
          overallStatus: 'WARN',
          passCount: 7,
          warnCount: 1,
          failCount: 0,
          abiManifestSha256: 'sha256abi',
          porMerkleRoot: 'merkle5',
          ledgerHeadHash: ledger[ledger.length - 1].entryHash,
        },
      ],
    };

    const rawV5 = JSON.stringify(v5Payload);
    storage.setItem(STORAGE_KEY_V5, rawV5);

    const loaded = loadPersistedState(storage);
    expect(loaded.warning).toBeNull();
    expect(loaded.migratedFromVersion).toBe('5.0');
    expect(loaded.state.schemaVersion).toBe(SCHEMA_VERSION);
    expect(loaded.state.schemaVersion).toBe('13.0');
    expect(loaded.state.settings.locale).toBe('id');
    expect(loaded.state.settings.currency).toBe('IDR');
    expect(loaded.state.settings.usdToIdrRate).toBe('16600');
    expect(loaded.state.porSnapshots).toHaveLength(1);
    expect(loaded.state.ledgerEntries).toHaveLength(ledger.length);
    expect(loaded.state.readinessReports).toHaveLength(1);
    expect(loaded.state.readinessReports[0].id).toBe('rg-v5-1');
    expect(loaded.state.policy.format).toBe('pistable-policy/6.0');
    expect(storage.getItem(STORAGE_KEY_BACKUP_V12)).toBe(rawV5);
    expect(storage.getItem(STORAGE_KEY)).not.toBeNull();
  });

  it('supports chained fallback migrations across v4, v3, v2, and v1 into v13', () => {
    const base = createDefaultState(1_700_000_000_000);
    const legacyCases: Array<{
      key: string;
      schemaVersion: string | number;
      expectedFrom: string;
    }> = [
      { key: STORAGE_KEY_V4, schemaVersion: '4.0', expectedFrom: '4.0' },
      { key: STORAGE_KEY_V3, schemaVersion: '3.0', expectedFrom: '3.0' },
      { key: STORAGE_KEY_V2, schemaVersion: '2.0', expectedFrom: '2.0' },
      { key: STORAGE_KEY_V1, schemaVersion: 1, expectedFrom: '1.0' },
    ];

    for (const item of legacyCases) {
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
      expect(loaded.state.schemaVersion).toBe('13.0');
      expect(loaded.state.settings.locale).toBe('id');
      expect(storage.getItem(STORAGE_KEY_BACKUP_V12)).toBe(raw);
      expect(storage.getItem(STORAGE_KEY)).not.toBeNull();
    }
  });
});

describe('V6.0 deterministic state replay & time-travel parity verifier', () => {
  it('reproduces exact BigInt balances at intermediate step k and head N, and catches synthetic state drift', async () => {
    const state = createDefaultState(1_700_000_000_000);
    let ledger = await createSeedLedgerEntries();

    // Intermediate replay at seq k = 1 (genesis only, before bridge lock seq #2)
    const step1 = await replayLedgerToStep(ledger, 1);
    expect(step1.replayedEntryCount).toBe(1);
    expect(step1.chainVerification.valid).toBe(true);
    expect(step1.circulatingSupplyPiMicro).toBe(1_000n * MICRO_SCALE);
    expect(step1.bridgeLockedPiMicro).toBe(0n);

    // Final replay at seq N = 2 matches baseline active state with zero delta
    const step2 = await replayLedgerToStep(ledger, 2);
    const baselineParity = compareReplayedWithActiveState(step2, state);
    expect(baselineParity.allMatched).toBe(true);
    for (const row of baselineParity.rows) {
      expect(row.deltaMicro).toBe(0n);
    }

    // Append mint of 10 Pi at seq #3 and confirm parity fails against un-updated state
    ledger = await appendBalancedLedgerEntry(ledger, {
      type: 'mint',
      memo: 'Mint 10 Pi',
      lines: [
        {
          account: 'Assets:ReserveVault:USD',
          debitMicro: (10n * PEG_USD_MICRO).toString(),
          creditMicro: '0',
        },
        {
          account: 'Liabilities:PiStable:Circulating',
          debitMicro: '0',
          creditMicro: (10n * PEG_USD_MICRO).toString(),
        },
      ],
    });
    const step3 = await replayLedgerToStep(ledger, 3);
    expect(step3.circulatingSupplyPiMicro).toBe(1_010n * MICRO_SCALE);

    const driftedParity = compareReplayedWithActiveState(step3, state);
    expect(driftedParity.allMatched).toBe(false);
    const supplyRow = driftedParity.rows.find((r) => r.key === 'circulatingSupply');
    expect(supplyRow?.deltaMicro).toBe(-10n * MICRO_SCALE);
  });
});

describe('V6.0 declarative Policy-as-Code evaluator & auditorGuard enforcement', () => {
  it('passes valid baseline and flags concentration breaches, sub-floor collateralization, and excessive bridge outflows', () => {
    const state = createDefaultState(1_700_000_000_000);
    const policy = createDefaultPolicyRuleset();

    const baseline = evaluatePolicyRuleset({
      policy,
      state,
      simulationMode: true,
      aiDirectSigning: false,
    });
    expect(baseline.overallStatus).toBe('PASS');
    expect(baseline.failedCount).toBe(0);

    // 1. Single-asset concentration breach (TBILL becomes > 40% ceiling)
    const concentratedState = {
      ...state,
      reserves: state.reserves.map((r, i) =>
        i === 0 ? { ...r, valueUsdMicro: (300_000_000n * MICRO_SCALE).toString() } : r,
      ),
    };
    const concEval = evaluatePolicyRuleset({
      policy,
      state: concentratedState,
      simulationMode: true,
      aiDirectSigning: false,
    });
    expect(
      concEval.rules.find((r) => r.id === 'reserve_concentration_ceiling')?.status,
    ).toBe('FAIL');

    // 2. Sub-floor collateralization breach (< 105.00%)
    const underState = {
      ...state,
      reserves: [
        {
          ...state.reserves[0],
          valueUsdMicro: (300_000_000n * MICRO_SCALE).toString(), // ~95.49%
        },
      ],
    };
    const underEval = evaluatePolicyRuleset({
      policy,
      state: underState,
      simulationMode: true,
      aiDirectSigning: false,
    });
    expect(
      underEval.rules.find((r) => r.id === 'min_collateralization_floor')?.status,
    ).toBe('FAIL');

    // 3. Excessive bridge outflow breach (> 500 Pi cap)
    const bridgeBreachState = {
      ...state,
      bridge: {
        ...state.bridge,
        laneOutflowPiMicro: {
          ...state.bridge.laneOutflowPiMicro,
          'Ethereum-Sim': (750n * MICRO_SCALE).toString(),
        },
      },
    };
    const bridgeEval = evaluatePolicyRuleset({
      policy,
      state: bridgeBreachState,
      simulationMode: true,
      aiDirectSigning: false,
    });
    expect(bridgeEval.rules.find((r) => r.id === 'bridge_outflow_cap')?.status).toBe(
      'FAIL',
    );
  });

  it('blocks policy threshold mutations under Auditor Read-Only while allowing replay & policy report export', async () => {
    const auditorReadOnly = true;
    const state = createDefaultState(1_700_000_000_000);
    const ledger = await createSeedLedgerEntries();

    let updated = false;
    const allowed = runGuardedMutation(auditorReadOnly, 'policy_update', () => {
      updated = true;
    });
    expect(allowed).toBe(false);
    expect(updated).toBe(false);

    // Read-only replay & policy report export remain usable
    const replay = await replayLedgerToStep(ledger, ledger.length);
    expect(replay.chainVerification.valid).toBe(true);

    const report = await exportPolicyReportV6({
      policy: state.policy,
      state,
      simulationMode: true,
      aiDirectSigning: false,
      evaluatedAt: '2026-12-31T00:00:00.000Z',
    });
    expect(report.format).toBe('pistable-policy-report/6.0');
    const verified = await verifyPolicyReportV6(report);
    expect(verified.valid).toBe(true);

    // Altered report digest rejected
    const altered = {
      ...report,
      evaluation: {
        ...report.evaluation,
        overallStatus: 'FAIL' as const,
      },
    };
    const badCheck = await verifyPolicyReportV6(altered);
    expect(badCheck.valid).toBe(false);
  });
});
