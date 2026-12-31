import { describe, expect, it } from 'vitest';
import {
  SCHEMA_VERSION,
  STORAGE_KEY,
  STORAGE_KEY_BACKUP_V11,
  STORAGE_KEY_V1,
  STORAGE_KEY_V2,
  createDefaultState,
} from '../state/defaults';
import { loadPersistedState } from '../state/store';
import {
  checkBridgeConservation,
  createInitialBridgeState,
  executeSimulatedBridgeTransfer,
} from '../lib/bridgeSim';
import {
  buildReserveMerkleTree,
  verifyMerkleInclusionProof,
  verifyPorBundleIntegrity,
} from '../lib/merkleProof';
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

describe('V3.0 -> V12.0 state migration invariants', () => {
  it('migrates pistable_web_v2 cleanly to current schemaVersion and saves backup', () => {
    const storage = new MemoryStorage();
    const base = createDefaultState(1_700_000_000_000);
    const v2Payload = {
      ...base,
      schemaVersion: '2.0',
      settings: {
        ...base.settings,
        locale: 'id',
        currency: 'IDR',
        usdToIdrRate: '16500',
      },
      stressHistory: [
        {
          id: 'stress-1',
          createdAt: '2026-12-30T12:00:00.000Z',
          totalScenarios: 20,
          breakerCount: 4,
          worstRatioBps: '6200',
        },
      ],
    };

    const rawV2 = JSON.stringify(v2Payload);
    storage.setItem(STORAGE_KEY_V2, rawV2);

    const loaded = loadPersistedState(storage);
    expect(loaded.warning).toBeNull();
    expect(loaded.migratedFromVersion).toBe('2.0');
    expect(loaded.state.schemaVersion).toBe(SCHEMA_VERSION);
    expect(loaded.state.schemaVersion).toBe('12.0');
    expect(loaded.state.settings.locale).toBe('id');
    expect(loaded.state.settings.usdToIdrRate).toBe('16500');
    expect(loaded.state.stressHistory).toHaveLength(1);
    expect(storage.getItem(STORAGE_KEY_BACKUP_V11)).toBe(rawV2);
    expect(storage.getItem(STORAGE_KEY)).not.toBeNull();
  });

  it('migrates directly from pistable_web_v1 to current schemaVersion when newer keys are absent', () => {
    const storage = new MemoryStorage();
    const base = createDefaultState(1_700_000_000_000);
    const v1Payload = {
      ...base,
      schemaVersion: 1,
      settings: {
        ...base.settings,
        locale: 'id',
        usdToIdrRate: '15900',
      },
    };
    storage.setItem(STORAGE_KEY_V1, JSON.stringify(v1Payload));

    const loaded = loadPersistedState(storage);
    expect(loaded.migratedFromVersion).toBe('1.0');
    expect(loaded.state.schemaVersion).toBe('12.0');
    expect(loaded.state.settings.locale).toBe('id');
    expect(loaded.state.settings.usdToIdrRate).toBe('15900');
    expect(storage.getItem(STORAGE_KEY)).not.toBeNull();
  });
});

describe('V3.0 cross-chain bridge conservation invariants', () => {
  it('preserves sourceLocked + destMinted === totalBridgedSupply across lock-and-mint and burn-and-release', () => {
    const initial = createInitialBridgeState();
    expect(checkBridgeConservation(initial).valid).toBe(true);

    const mintRes = executeSimulatedBridgeTransfer(initial, {
      direction: 'lock_and_mint',
      sourceLane: 'Pi-Native-Sim',
      destLane: 'Arbitrum-Sim',
      amountPiMicro: 40n * MICRO_SCALE,
    });
    expect(mintRes.accepted).toBe(true);
    expect(checkBridgeConservation(mintRes.nextState).valid).toBe(true);
    expect(BigInt(mintRes.nextState.sourceLockedPiMicro)).toBe(140n * MICRO_SCALE);
    expect(BigInt(mintRes.nextState.destMintedPiMicro)).toBe(140n * MICRO_SCALE);
    expect(BigInt(mintRes.nextState.totalBridgedSupplyPiMicro)).toBe(
      280n * MICRO_SCALE,
    );

    const burnRes = executeSimulatedBridgeTransfer(mintRes.nextState, {
      direction: 'burn_and_release',
      sourceLane: 'Arbitrum-Sim',
      destLane: 'Pi-Native-Sim',
      amountPiMicro: 20n * MICRO_SCALE,
    });
    expect(burnRes.accepted).toBe(true);
    expect(checkBridgeConservation(burnRes.nextState).valid).toBe(true);
    expect(BigInt(burnRes.nextState.totalBridgedSupplyPiMicro)).toBe(
      240n * MICRO_SCALE,
    );
  });

  it('rejects duplicate nonces (replay attack) and per-lane outflow cap violations', () => {
    const initial = createInitialBridgeState();

    const replay = executeSimulatedBridgeTransfer(initial, {
      direction: 'lock_and_mint',
      sourceLane: 'Pi-Native-Sim',
      destLane: 'Ethereum-Sim',
      amountPiMicro: 10n * MICRO_SCALE,
      nonce: 'PI-SIM-0001',
    });
    expect(replay.accepted).toBe(false);
    expect(replay.message.stage).toBe('REJECTED');
    expect(replay.error).toContain('Replay rejected');

    const overCap = executeSimulatedBridgeTransfer(initial, {
      direction: 'lock_and_mint',
      sourceLane: 'Pi-Native-Sim',
      destLane: 'Ethereum-Sim',
      amountPiMicro: 450n * MICRO_SCALE, // 100 existing + 450 > 500 cap
    });
    expect(overCap.accepted).toBe(false);
    expect(overCap.error).toContain('Outflow cap exceeded');
  });
});

describe('V3.0 Merkle Proof-of-Reserve invariants', () => {
  it('produces deterministic Merkle root, valid inclusion proofs, and catches +1 micro-USD tampering', async () => {
    const state = createDefaultState(1_700_000_000_000);
    const ts = '2026-12-31T00:00:00.000Z';
    const supply = BigInt(state.circulatingSupplyPiMicro);

    const bundleA = await buildReserveMerkleTree(state.reserves, supply, ts);
    const bundleB = await buildReserveMerkleTree(state.reserves, supply, ts);
    expect(bundleA.merkleRoot).toBe(bundleB.merkleRoot);
    expect(bundleA.payloadSha256).toBe(bundleB.payloadSha256);

    const firstLeaf = bundleA.leaves[0];
    const proof = bundleA.proofs[firstLeaf.assetId];
    const verified = await verifyMerkleInclusionProof(
      firstLeaf.leafHash,
      proof.steps,
      bundleA.merkleRoot,
    );
    expect(verified).toBe(true);

    const integrity = await verifyPorBundleIntegrity(bundleA);
    expect(integrity.valid).toBe(true);

    // Tamper one leaf balance by +1 micro-USD ($0.000001)
    const tamperedBundle = await buildReserveMerkleTree(
      state.reserves,
      supply,
      ts,
      firstLeaf.assetId,
    );
    expect(tamperedBundle.merkleRoot).not.toBe(bundleA.merkleRoot);

    const tamperedProofCheck = await verifyMerkleInclusionProof(
      tamperedBundle.leaves[0].leafHash,
      proof.steps,
      bundleA.merkleRoot,
    );
    expect(tamperedProofCheck).toBe(false);
  });
});
