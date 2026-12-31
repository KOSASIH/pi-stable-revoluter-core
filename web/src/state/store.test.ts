import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  STORAGE_KEY,
  STORAGE_KEY_V1,
  createDefaultState,
} from './defaults';
import {
  loadPersistedState,
  resetPersistedState,
  savePersistedState,
  validateProtocolState,
} from './store';
import { buildDeterministicAuditJson, buildPistableReportV2 } from '../lib/snapshot';
import { MICRO_SCALE } from '../lib/microMath';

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

describe('pistable_web_v2 persistence & V1->V2 migration', () => {
  it('saves, loads, and resets cleanly under pistable_web_v2', () => {
    const storage = new MemoryStorage();
    const initial = createDefaultState(1_700_000_000_000);
    savePersistedState(initial, storage);

    const loaded = loadPersistedState(storage);
    expect(loaded.warning).toBeNull();
    expect(loaded.migratedFromV1).toBe(false);
    expect(loaded.state.schemaVersion).toBe('2.0');
    expect(loaded.state.schemaVersion).toBe(SCHEMA_VERSION);

    const reset = resetPersistedState(storage);
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_V1)).toBeNull();
    expect(reset.schemaVersion).toBe('2.0');
  });

  it('automatically migrates pistable_web_v1 to pistable_web_v2 without data loss', () => {
    const storage = new MemoryStorage();
    const v1Base = createDefaultState(1_700_000_000_000);
    const v1Payload = {
      ...v1Base,
      schemaVersion: 1,
      settings: {
        ...v1Base.settings,
        locale: 'id',
        currency: 'IDR',
        usdToIdrRate: '16250',
      },
      reserves: [
        ...v1Base.reserves,
        {
          id: 'custom-idr-bond',
          symbol: 'SBN',
          name: 'Indonesian Sovereign Bond',
          category: 'treasury',
          valueUsdMicro: (12_000_000n * MICRO_SCALE).toString(),
          targetWeightBps: 500,
          concentrationLimitBps: 1500,
          lastAttestedAt: '2026-12-30T00:00:00.000Z',
          sourceLabel: 'User V1 entry',
        },
      ],
      proposals: [
        {
          ...v1Base.proposals[0],
          id: 99,
          title: 'Custom V1 Governance Proposal',
        },
      ],
    };

    const rawV1 = JSON.stringify(v1Payload);
    storage.setItem(STORAGE_KEY_V1, rawV1);

    const loaded = loadPersistedState(storage);
    expect(loaded.warning).toBeNull();
    expect(loaded.migratedFromV1).toBe(true);
    expect(loaded.v1BackupJson).toBe(rawV1);
    expect(loaded.state.schemaVersion).toBe('2.0');
    expect(loaded.state.settings.locale).toBe('id');
    expect(loaded.state.settings.currency).toBe('IDR');
    expect(loaded.state.settings.usdToIdrRate).toBe('16250');
    expect(loaded.state.reserves.some((r) => r.symbol === 'SBN')).toBe(true);
    expect(loaded.state.proposals[0].title).toBe('Custom V1 Governance Proposal');
    expect(storage.getItem(STORAGE_KEY)).not.toBeNull();
  });

  it('rejects incompatible schema versions', () => {
    const storage = new MemoryStorage();
    storage.setItem(STORAGE_KEY, JSON.stringify({ schemaVersion: '9.9' }));

    const fallback = loadPersistedState(storage);
    expect(fallback.warning).toContain('schemaVersion');
    expect(fallback.state.schemaVersion).toBe('2.0');
  });

  it('produces deterministic pistable-report/2.0 JSON bundles with SHA-256 digest', async () => {
    const sample = createDefaultState(1_700_000_000_000);
    const jsonA = await buildDeterministicAuditJson(sample);
    const jsonB = await buildDeterministicAuditJson(sample);
    expect(jsonA).toBe(jsonB);

    const parsed = JSON.parse(jsonA) as {
      format: string;
      sha256: string;
      aiDirectSigning: boolean;
    };
    expect(parsed.format).toBe('pistable-report/2.0');
    expect(parsed.aiDirectSigning).toBe(false);
    expect(parsed.sha256.length).toBeGreaterThan(8);

    const validated = validateProtocolState(parsed);
    expect(validated.valid).toBe(true);

    const report = await buildPistableReportV2('stress-matrix', { rows: [] });
    const parsedReport = JSON.parse(report.json) as { format: string; sha256: string };
    expect(parsedReport.format).toBe('pistable-report/2.0');
    expect(parsedReport.sha256).toBe(report.sha256);
  });
});
