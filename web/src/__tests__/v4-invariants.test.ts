import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  STORAGE_KEY,
  STORAGE_KEY_BACKUP_V3,
  STORAGE_KEY_V1,
  STORAGE_KEY_V2,
  STORAGE_KEY_V3,
  createDefaultState,
} from '../state/defaults';
import { loadPersistedState } from '../state/store';
import {
  AuditorReadOnlyError,
  assertMutable,
  runGuardedMutation,
  type MutatingActionType,
} from '../state/auditorGuard';
import {
  appendBalancedLedgerEntry,
  createSeedLedgerEntries,
  exportLedgerBundleV4,
  verifyLedgerBundleV4,
  verifyLedgerChain,
} from '../lib/ledgerChain';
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

describe('V4.0 chained state migrations (v1/v2/v3 -> v4)', () => {
  it('migrates pistable_web_v3 into pistable_web_v4 and saves pistable_web_backup_v3', () => {
    const storage = new MemoryStorage();
    const base = createDefaultState(1_700_000_000_000);
    const v3Payload = {
      ...base,
      schemaVersion: '3.0',
      settings: { ...base.settings, locale: 'id', usdToIdrRate: '16400' },
      porSnapshots: [
        {
          id: 'por-1',
          timestamp: '2026-12-30T15:00:00.000Z',
          merkleRoot: 'abc123',
          coverageRatioBps: '11000',
        },
      ],
    };
    const rawV3 = JSON.stringify(v3Payload);
    storage.setItem(STORAGE_KEY_V3, rawV3);

    const loaded = loadPersistedState(storage);
    expect(loaded.warning).toBeNull();
    expect(loaded.migratedFromVersion).toBe('3.0');
    expect(loaded.state.schemaVersion).toBe(SCHEMA_VERSION);
    expect(loaded.state.schemaVersion).toBe('4.0');
    expect(loaded.state.settings.locale).toBe('id');
    expect(loaded.state.settings.usdToIdrRate).toBe('16400');
    expect(loaded.state.porSnapshots).toHaveLength(1);
    expect(storage.getItem(STORAGE_KEY_BACKUP_V3)).toBe(rawV3);
    expect(storage.getItem(STORAGE_KEY)).not.toBeNull();
  });

  it('supports fallback migration directly from pistable_web_v2 and pistable_web_v1', () => {
    const s2 = new MemoryStorage();
    const base = createDefaultState(1_700_000_000_000);
    s2.setItem(
      STORAGE_KEY_V2,
      JSON.stringify({ ...base, schemaVersion: '2.0', settings: { ...base.settings, currency: 'IDR' } }),
    );
    const res2 = loadPersistedState(s2);
    expect(res2.migratedFromVersion).toBe('2.0');
    expect(res2.state.schemaVersion).toBe('4.0');
    expect(res2.state.settings.currency).toBe('IDR');

    const s1 = new MemoryStorage();
    s1.setItem(
      STORAGE_KEY_V1,
      JSON.stringify({ ...base, schemaVersion: 1, settings: { ...base.settings, locale: 'id' } }),
    );
    const res1 = loadPersistedState(s1);
    expect(res1.migratedFromVersion).toBe('1.0');
    expect(res1.state.schemaVersion).toBe('4.0');
    expect(res1.state.settings.locale).toBe('id');
  });
});

describe('V4.0 Auditor Read-Only handler guard', () => {
  it('blocks every mutating action handler when Auditor Read-Only is active', () => {
    const actions: MutatingActionType[] = [
      'peg_shock',
      'reserve_add',
      'reserve_remove',
      'reserve_update_limit',
      'bridge_transfer',
      'governance_create',
      'governance_vote',
      'governance_execute',
      'governance_cancel',
      'ledger_post',
      'state_import',
      'state_reset',
      'settings_update',
    ];

    const blocked: string[] = [];
    for (const action of actions) {
      let ran = false;
      expect(() => assertMutable(true, action)).toThrow(AuditorReadOnlyError);
      const allowed = runGuardedMutation(
        true,
        action,
        () => {
          ran = true;
        },
        (evt) => blocked.push(evt.action),
      );
      expect(allowed).toBe(false);
      expect(ran).toBe(false);
    }
    expect(blocked).toHaveLength(actions.length);
  });
});

describe('V4.0 double-entry reconciliation ledger & SHA-256 hash chain', () => {
  it('enforces sum(debits) === sum(credits), verifies chain, and pinpoints exact tampered seq', async () => {
    let chain = await createSeedLedgerEntries();
    chain = await appendBalancedLedgerEntry(chain, {
      type: 'mint',
      memo: 'Mint 10 Pi on demand expansion',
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

    await expect(
      appendBalancedLedgerEntry(chain, {
        type: 'burn',
        memo: 'Invalid unbalanced test',
        lines: [
          {
            account: 'Liabilities:PiStable:Circulating',
            debitMicro: (5n * MICRO_SCALE).toString(),
            creditMicro: '0',
          },
          {
            account: 'Assets:ReserveVault:USD',
            debitMicro: '0',
            creditMicro: (4n * MICRO_SCALE).toString(),
          },
        ],
      }),
    ).rejects.toThrow('Unbalanced double-entry journal');

    const ok = await verifyLedgerChain(chain);
    expect(ok.valid).toBe(true);
    expect(ok.balanced).toBe(true);
    expect(ok.diffMicro).toBe(0n);
    expect(ok.brokenSeq).toBeNull();

    const bundle = await exportLedgerBundleV4(chain);
    expect(bundle.format).toBe('pistable-audit-ledger/4.0');
    const bundleCheck = await verifyLedgerBundleV4(bundle);
    expect(bundleCheck.valid).toBe(true);

    // Non-destructive tamper copy at sequence #2
    const tampered = chain.map((entry, idx) =>
      idx === 1 ? { ...entry, memo: `${entry.memo} [tampered]` } : entry,
    );
    const broken = await verifyLedgerChain(tampered);
    expect(broken.valid).toBe(false);
    expect(broken.brokenSeq).toBe(2);
    expect(broken.reason).toContain('entry #2');
  });
});
