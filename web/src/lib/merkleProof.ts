import type { ReserveAsset } from '../types/protocol';
import {
  PEG_USD_MICRO,
  computeCollateralRatioBps,
  computeLiabilityUsdMicro,
  toBigIntSafe,
} from './microMath';
import { canonicalizeForJson, computeSha256Hex } from './snapshot';

export interface MerkleLeaf {
  index: number;
  assetId: string;
  symbol: string;
  valueUsdMicro: string;
  lastAttestedAt: string;
  canonicalPayload: string;
  leafHash: string;
}

export interface MerkleProofStep {
  siblingHash: string;
  position: 'left' | 'right';
}

export interface MerkleProof {
  assetId: string;
  symbol: string;
  leafHash: string;
  steps: MerkleProofStep[];
}

export interface ReserveMerkleBundle {
  format: 'pistable-por-bundle/3.0';
  aiDirectSigning: false;
  pegUsdMicro: string;
  timestamp: string;
  totalReserveUsdMicro: string;
  liabilityUsdMicro: string;
  coverageRatioBps: string;
  merkleRoot: string;
  leaves: MerkleLeaf[];
  proofs: Record<string, MerkleProof>;
  payloadSha256: string;
}

async function hashPair(leftHex: string, rightHex: string): Promise<string> {
  return computeSha256Hex(`${leftHex}:${rightHex}`);
}

export async function buildReserveMerkleTree(
  reserves: ReserveAsset[],
  circulatingSupplyPiMicro: bigint,
  timestamp = new Date().toISOString(),
  tamperAssetId?: string,
): Promise<ReserveMerkleBundle> {
  const sortedAssets = [...reserves].sort((a, b) => a.id.localeCompare(b.id));

  let totalReserve = 0n;
  const leaves: MerkleLeaf[] = [];

  for (let i = 0; i < sortedAssets.length; i += 1) {
    const asset = sortedAssets[i];
    const baseValue = toBigIntSafe(asset.valueUsdMicro);
    const effectiveValue =
      tamperAssetId && asset.id === tamperAssetId ? baseValue + 1n : baseValue;
    totalReserve += effectiveValue;

    const canonicalObj = canonicalizeForJson({
      assetId: asset.id,
      symbol: asset.symbol,
      category: asset.category,
      valueUsdMicro: effectiveValue.toString(),
      targetWeightBps: asset.targetWeightBps,
      pegUsdMicro: PEG_USD_MICRO.toString(),
      lastAttestedAt: asset.lastAttestedAt,
    });
    const canonicalPayload = JSON.stringify(canonicalObj);
    const leafHash = await computeSha256Hex(canonicalPayload);

    leaves.push({
      index: i,
      assetId: asset.id,
      symbol: asset.symbol,
      valueUsdMicro: effectiveValue.toString(),
      lastAttestedAt: asset.lastAttestedAt,
      canonicalPayload,
      leafHash,
    });
  }

  const levels: string[][] = [];
  if (leaves.length === 0) {
    const emptyHash = await computeSha256Hex('EMPTY_RESERVE_TREE');
    levels.push([emptyHash]);
  } else {
    levels.push(leaves.map((l) => l.leafHash));
    while (levels[levels.length - 1].length > 1) {
      const current = levels[levels.length - 1];
      const next: string[] = [];
      for (let i = 0; i < current.length; i += 2) {
        const left = current[i];
        const right = current[i + 1] ?? left;
        next.push(await hashPair(left, right));
      }
      levels.push(next);
    }
  }

  const merkleRoot = levels[levels.length - 1][0];
  const proofs: Record<string, MerkleProof> = {};

  for (let leafIdx = 0; leafIdx < leaves.length; leafIdx += 1) {
    let idx = leafIdx;
    const steps: MerkleProofStep[] = [];
    for (let lvl = 0; lvl < levels.length - 1; lvl += 1) {
      const row = levels[lvl];
      const isRightNode = idx % 2 === 1;
      const siblingIdx = isRightNode ? idx - 1 : idx + 1;
      const siblingHash = row[siblingIdx] ?? row[idx];
      steps.push({
        siblingHash,
        position: isRightNode ? 'left' : 'right',
      });
      idx = Math.floor(idx / 2);
    }
    const leaf = leaves[leafIdx];
    proofs[leaf.assetId] = {
      assetId: leaf.assetId,
      symbol: leaf.symbol,
      leafHash: leaf.leafHash,
      steps,
    };
  }

  const liabilityUsdMicro = computeLiabilityUsdMicro(
    circulatingSupplyPiMicro,
    PEG_USD_MICRO,
  );
  const coverageRatioBps = computeCollateralRatioBps(
    totalReserve,
    liabilityUsdMicro,
  );

  const payloadCore = canonicalizeForJson({
    format: 'pistable-por-bundle/3.0',
    pegUsdMicro: PEG_USD_MICRO.toString(),
    timestamp,
    totalReserveUsdMicro: totalReserve.toString(),
    liabilityUsdMicro: liabilityUsdMicro.toString(),
    coverageRatioBps: coverageRatioBps.toString(),
    merkleRoot,
    leaves,
  });
  const payloadSha256 = await computeSha256Hex(JSON.stringify(payloadCore));

  return {
    format: 'pistable-por-bundle/3.0',
    aiDirectSigning: false,
    pegUsdMicro: PEG_USD_MICRO.toString(),
    timestamp,
    totalReserveUsdMicro: totalReserve.toString(),
    liabilityUsdMicro: liabilityUsdMicro.toString(),
    coverageRatioBps: coverageRatioBps.toString(),
    merkleRoot,
    leaves,
    proofs,
    payloadSha256,
  };
}

export async function verifyMerkleInclusionProof(
  leafHash: string,
  steps: MerkleProofStep[],
  expectedRoot: string,
): Promise<boolean> {
  let acc = leafHash;
  for (const step of steps) {
    acc =
      step.position === 'left'
        ? await hashPair(step.siblingHash, acc)
        : await hashPair(acc, step.siblingHash);
  }
  return acc === expectedRoot;
}

export async function verifyPorBundleIntegrity(
  rawBundle: unknown,
): Promise<{ valid: boolean; reason: string }> {
  if (!rawBundle || typeof rawBundle !== 'object') {
    return { valid: false, reason: 'Invalid JSON object.' };
  }
  const b = rawBundle as ReserveMerkleBundle;
  if (b.format !== 'pistable-por-bundle/3.0') {
    return { valid: false, reason: `Unsupported format "${String(b.format)}".` };
  }
  if (!Array.isArray(b.leaves) || typeof b.merkleRoot !== 'string') {
    return { valid: false, reason: 'Missing leaves array or merkleRoot.' };
  }

  // Recompute payload digest
  const payloadCore = canonicalizeForJson({
    format: b.format,
    pegUsdMicro: b.pegUsdMicro,
    timestamp: b.timestamp,
    totalReserveUsdMicro: b.totalReserveUsdMicro,
    liabilityUsdMicro: b.liabilityUsdMicro,
    coverageRatioBps: b.coverageRatioBps,
    merkleRoot: b.merkleRoot,
    leaves: b.leaves,
  });
  const recomputedDigest = await computeSha256Hex(JSON.stringify(payloadCore));
  if (recomputedDigest !== b.payloadSha256) {
    return { valid: false, reason: 'Payload SHA-256 digest mismatch (tampered bundle).' };
  }

  // Recompute Merkle root from leaves
  const row: string[] = [];
  for (const leaf of b.leaves) {
    const h = await computeSha256Hex(leaf.canonicalPayload);
    if (h !== leaf.leafHash) {
      return {
        valid: false,
        reason: `Leaf hash mismatch detected for asset ${leaf.symbol}.`,
      };
    }
    row.push(h);
  }

  let current = row.length > 0 ? row : [await computeSha256Hex('EMPTY_RESERVE_TREE')];
  while (current.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < current.length; i += 2) {
      const left = current[i];
      const right = current[i + 1] ?? left;
      next.push(await hashPair(left, right));
    }
    current = next;
  }

  if (current[0] !== b.merkleRoot) {
    return { valid: false, reason: 'Merkle root mismatch detected.' };
  }

  return { valid: true, reason: 'Bundle signature digest and Merkle root verified.' };
}
