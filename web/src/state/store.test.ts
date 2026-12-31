import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  STORAGE_KEY,
  STORAGE_KEY_BACKUP_V2,
  STORAGE_KEY_BACKUP_V3,
  STORAGE_KEY_BACKUP_V4,
  STORAGE_KEY_BACKUP_V5,
  STORAGE_KEY_BACKUP_V6,
  STORAGE_KEY_BACKUP_V7,
  STORAGE_KEY_BACKUP_V8,
  STORAGE_KEY_BACKUP_V9,
  STORAGE_KEY_BACKUP_V10,
  STORAGE_KEY_BACKUP_V11,
  STORAGE_KEY_BACKUP_V12,
  STORAGE_KEY_V1,
  STORAGE_KEY_V2,
  STORAGE_KEY_V3,
  STORAGE_KEY_V4,
  STORAGE_KEY_V5,
  STORAGE_KEY_V6,
  STORAGE_KEY_V7,
  STORAGE_KEY_V8,
  STORAGE_KEY_V9,
  STORAGE_KEY_V10,
  STORAGE_KEY_V11,
  STORAGE_KEY_V12,
  createDefaultState,
} from './defaults';
import {
  loadPersistedState,
  resetPersistedState,
  savePersistedState,
  validateProtocolState,
} from './store';
import { buildDeterministicAuditJson, buildPistableReportV2 } from '../lib/snapshot';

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

describe('pistable_web_v13 persistence', () => {
  it('saves, loads, and resets V13.0 keys cleanly', () => {
    const storage = new MemoryStorage();
    const initial = createDefaultState(1_700_000_000_000);
    savePersistedState(initial, storage);

    const loaded = loadPersistedState(storage);
    expect(loaded.warning).toBeNull();
    expect(loaded.state.schemaVersion).toBe('13.0');
    expect(loaded.state.schemaVersion).toBe(SCHEMA_VERSION);

    const reset = resetPersistedState(storage);
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_V12)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_V11)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_V10)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_V9)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_V8)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_V7)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_V6)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_V5)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_V4)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_V3)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_V2)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_V1)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_BACKUP_V12)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_BACKUP_V11)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_BACKUP_V10)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_BACKUP_V9)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_BACKUP_V8)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_BACKUP_V7)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_BACKUP_V6)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_BACKUP_V5)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_BACKUP_V4)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_BACKUP_V3)).toBeNull();
    expect(storage.getItem(STORAGE_KEY_BACKUP_V2)).toBeNull();
    expect(reset.schemaVersion).toBe('13.0');
  });

  it('rejects incompatible future schema versions', () => {
    const storage = new MemoryStorage();
    storage.setItem(STORAGE_KEY, JSON.stringify({ schemaVersion: '13.9' }));

    const fallback = loadPersistedState(storage);
    expect(fallback.warning).toContain('schemaVersion');
    expect(fallback.state.schemaVersion).toBe('13.0');
  });

  it('exports deterministic JSON bundles with SHA-256 digest and re-validates', async () => {
    const sample = createDefaultState(1_700_000_000_000);
    const jsonA = await buildDeterministicAuditJson(sample);
    const jsonB = await buildDeterministicAuditJson(sample);
    expect(jsonA).toBe(jsonB);

    const parsed = JSON.parse(jsonA) as { sha256: string; aiDirectSigning: boolean };
    expect(parsed.aiDirectSigning).toBe(false);
    expect(parsed.sha256.length).toBeGreaterThan(8);

    const validated = validateProtocolState(parsed);
    expect(validated.valid).toBe(true);

    const report = await buildPistableReportV2('stress-matrix', { rows: [] });
    expect(JSON.parse(report.json).sha256).toBe(report.sha256);
  });
});
