import { describe, expect, it } from 'vitest';
import { SCHEMA_VERSION, STORAGE_KEY, createDefaultState } from './defaults';
import {
  loadPersistedState,
  resetPersistedState,
  savePersistedState,
  validateProtocolState,
} from './store';
import { buildDeterministicAuditJson } from '../lib/snapshot';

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

describe('pistable_web_v1 state persistence & schema validation', () => {
  it('saves, loads, and resets cleanly under pistable_web_v1', () => {
    const storage = new MemoryStorage();
    const initial = createDefaultState(1_700_000_000_000);
    savePersistedState(initial, storage);

    const loaded = loadPersistedState(storage);
    expect(loaded.warning).toBeNull();
    expect(loaded.state.schemaVersion).toBe(SCHEMA_VERSION);
    expect(loaded.state.marketPriceUsdMicro).toBe(initial.marketPriceUsdMicro);

    const reset = resetPersistedState(storage);
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
    expect(reset.schemaVersion).toBe(SCHEMA_VERSION);
  });

  it('rejects incompatible schema versions and corrupt payloads', () => {
    const storage = new MemoryStorage();
    storage.setItem(STORAGE_KEY, JSON.stringify({ schemaVersion: 99 }));

    const fallback = loadPersistedState(storage);
    expect(fallback.warning).toContain('schemaVersion');
    expect(fallback.state.schemaVersion).toBe(SCHEMA_VERSION);
  });

  it('produces deterministic canonical JSON audit exports and re-imports them', async () => {
    const sample = createDefaultState(1_700_000_000_000);
    const jsonA = await buildDeterministicAuditJson(sample);
    const jsonB = await buildDeterministicAuditJson(sample);
    expect(jsonA).toBe(jsonB);

    const parsed = JSON.parse(jsonA) as { sha256: string; aiDirectSigning: boolean };
    expect(parsed.aiDirectSigning).toBe(false);
    expect(parsed.sha256.length).toBeGreaterThan(8);

    const validated = validateProtocolState(parsed);
    expect(validated.valid).toBe(true);
    expect(validated.state?.circulatingSupplyPiMicro).toBe(sample.circulatingSupplyPiMicro);
  });
});
