import { createMulberry32 } from './chaosEngine';
import {
  DEFAULT_USD_TO_IDR_RATE,
  MICRO_SCALE,
  PEG_USD_MICRO,
  computeCollateralRatioBps,
  computeTotalReserveUsdMicro,
  toBigIntSafe,
} from './microMath';
import { canonicalizeForJson, computeSha256Hex } from './snapshot';
import { validateBundleAgainstSchema } from '../schemas/bundleSchemas';
import type { ProtocolState } from '../types/protocol';

export const ZK_PQ_BUNDLE_FORMAT = 'pistable-zk-pq-bundle/11.0' as const;
export const CRYPTO_MODE_SIM = 'SIM-NON-LIVE' as const;
export const AGILITY_POLICY_DUAL = 'REQUIRE_BOTH_LEGS' as const;
export const DEFAULT_KEY_EPOCH_ID = 'KEY-EPOCH-2026-Q4';

export type CommitmentBucketType = 'liability' | 'reserve';

export interface ZkParticipantWitness {
  accountId: string;
  bucketType: CommitmentBucketType;
  label: string;
  /** Raw integer USD micro-units (10^6 scale) kept strictly inside private witness scope */
  amountMicro: string;
  /** Seeded deterministic blinding salt hex (never Math.random()) */
  blindingSaltHex: string;
  /** C_i = SHA-256(accountId || amountMicro || blindingSaltHex) */
  commitment: string;
}

export interface ZkRedactedCommitment {
  /** Opaque public commitment reference (does not expose raw participant balance) */
  refId: string;
  bucketType: CommitmentBucketType;
  label: string;
  commitment: string;
  nonNegativeProven: boolean;
}

export interface ZkPublicSolvencyProof {
  cryptoMode: 'SIM-NON-LIVE';
  environmentLabel: 'SIMULATION / SANDBOX';
  aiDirectSigning: false;
  pegUsdMicro: string;
  seed: number;
  totalVerifiedReserveMicro: string;
  totalLiabilityMicro: string;
  coverageRatioBps: string;
  solvent: boolean;
  allNonNegative: boolean;
  redactedCount: number;
  commitments: ZkRedactedCommitment[];
  commitmentMerkleRoot: string;
  proofDigest: string;
}

export interface ZkSolvencyArtifacts {
  publicProof: ZkPublicSolvencyProof;
  witnesses: ZkParticipantWitness[];
}

export interface ZkVerificationResult {
  valid: boolean;
  reason: string;
  tamperedRefId: string | null;
  leakDetected: boolean;
  solvencyOk: boolean;
  nonNegativeOk: boolean;
}

export interface PqSignatureLeg {
  algorithm: 'Ed25519' | 'ML-DSA-65' | string;
  legType: 'classical' | 'post_quantum_lattice' | string;
  keyId: string;
  signatureSimHex: string;
  status: 'SIM_SIGNED';
}

export interface HybridPqEnvelope {
  cryptoMode: 'SIM-NON-LIVE';
  environmentLabel: 'SIMULATION / SANDBOX';
  aiDirectSigning: false;
  keyEpochId: string;
  agilityPolicy: 'REQUIRE_BOTH_LEGS' | string;
  payloadSha256: string;
  legs: PqSignatureLeg[];
  envelopeDigest: string;
  createdAt: string;
}

export interface PqEnvelopeVerificationResult {
  valid: boolean;
  reason: string;
  downgradeDetected: boolean;
  missingClassicalLeg: boolean;
  missingPostQuantumLeg: boolean;
}

export interface ZkPqBundleV11 {
  format: 'pistable-zk-pq-bundle/11.0';
  cryptoMode: 'SIM-NON-LIVE';
  environmentLabel: 'SIMULATION / SANDBOX';
  aiDirectSigning: false;
  pegUsdMicro: string;
  usdToIdrRate: string;
  latestEpochSealHash: string;
  zkProof: ZkPublicSolvencyProof;
  pqEnvelope: HybridPqEnvelope;
  generatedAt: string;
  bundleDigest: string;
}

export interface ZkPqBundleVerificationResult {
  valid: boolean;
  reason: string;
  schemaValid: boolean;
  zkValid: boolean;
  pqValid: boolean;
  digestValid: boolean;
}

export type DowngradeAttackMode = 'strip_pq' | 'strip_classical' | 'swap_alg';

/**
 * Deterministic blinding salt generator using Mulberry32 + SHA-256.
 * Never uses Math.random().
 */
export async function deriveDeterministicSaltHex(
  seed: number,
  bucketType: CommitmentBucketType,
  accountId: string,
): Promise<string> {
  const normalizedSeed = Math.abs(Math.trunc(seed)) >>> 0;
  const rng = createMulberry32(normalizedSeed);
  const words = [rng(), rng(), rng(), rng()].map((w) =>
    Math.floor(w * 0xffffffff)
      .toString(16)
      .padStart(8, '0'),
  );
  return computeSha256Hex(
    `PISTABLE_ZK_SALT_V11||${normalizedSeed}||${bucketType}||${accountId}||${words.join('')}`,
  );
}

/**
 * Deterministic hiding commitment:
 *   C_i = SHA-256(accountId || amountMicro || blindingSaltHex)
 */
export async function computeHidingCommitment(
  accountId: string,
  amountMicro: bigint,
  blindingSaltHex: string,
): Promise<string> {
  return computeSha256Hex(
    `${accountId}||${amountMicro.toString()}||${blindingSaltHex}`,
  );
}

async function computeCommitmentMerkleRoot(hashes: string[]): Promise<string> {
  if (hashes.length === 0) {
    return computeSha256Hex('EMPTY_ZK_COMMITMENT_TREE');
  }
  let level = [...hashes];
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i];
      const right = level[i + 1] ?? left;
      next.push(await computeSha256Hex(`${left}:${right}`));
    }
    level = next;
  }
  return level[0];
}

/**
 * Derive simulated institutional participant liability slices that sum EXACTLY
 * to totalLiabilityUsdMicro = (circulatingSupplyPiMicro * PEG_USD_MICRO) / MICRO_SCALE.
 */
function buildLiabilitySlices(totalLiabilityUsdMicro: bigint): Array<{
  accountId: string;
  label: string;
  amountMicro: bigint;
}> {
  const safeTotal = totalLiabilityUsdMicro > 0n ? totalLiabilityUsdMicro : 0n;
  const alpha = (safeTotal * 3500n) / 10_000n;
  const beta = (safeTotal * 2500n) / 10_000n;
  const gamma = (safeTotal * 2200n) / 10_000n;
  const retailPool = safeTotal - alpha - beta - gamma;

  return [
    {
      accountId: 'PARTICIPANT_ALPHA',
      label: 'Clearing Participant Alpha (Redacted)',
      amountMicro: alpha,
    },
    {
      accountId: 'PARTICIPANT_BETA',
      label: 'Clearing Participant Beta (Redacted)',
      amountMicro: beta,
    },
    {
      accountId: 'PARTICIPANT_GAMMA',
      label: 'Clearing Participant Gamma (Redacted)',
      amountMicro: gamma,
    },
    {
      accountId: 'RESERVE_DESK',
      label: 'Treasury Reserve Desk Liability Pool (Redacted)',
      amountMicro: retailPool,
    },
  ];
}

/**
 * Generate a redacted Zero-Knowledge Solvency Proof (SIM-NON-LIVE) and its separate
 * private witness set so individual sibling balances are omitted from publicProof.
 */
export async function generateZkSolvencyProof(input: {
  state: ProtocolState;
  seed: number;
}): Promise<ZkSolvencyArtifacts> {
  const seed = Math.abs(Math.trunc(input.seed)) >>> 0;
  const supplyMicro = toBigIntSafe(input.state.circulatingSupplyPiMicro);
  const totalLiabilityUsdMicro = (supplyMicro * PEG_USD_MICRO) / MICRO_SCALE;
  const totalReserveUsdMicro = computeTotalReserveUsdMicro(input.state.reserves);
  const coverageRatioBps = computeCollateralRatioBps(
    totalReserveUsdMicro,
    totalLiabilityUsdMicro,
  );

  const liabilitySlices = buildLiabilitySlices(totalLiabilityUsdMicro);
  const reserveSlices = input.state.reserves.map((r) => ({
    accountId: `RESERVE_${r.symbol.toUpperCase()}_${r.id}`,
    label: `Reserve Bucket ${r.symbol} (Redacted)`,
    amountMicro: toBigIntSafe(r.valueUsdMicro),
  }));

  const witnesses: ZkParticipantWitness[] = [];
  const redactedCommitments: ZkRedactedCommitment[] = [];

  const allEntries: Array<{
    accountId: string;
    bucketType: CommitmentBucketType;
    label: string;
    amountMicro: bigint;
  }> = [
    ...liabilitySlices.map((s) => ({ ...s, bucketType: 'liability' as const })),
    ...reserveSlices.map((s) => ({ ...s, bucketType: 'reserve' as const })),
  ];

  for (let i = 0; i < allEntries.length; i += 1) {
    const item = allEntries[i];
    const salt = await deriveDeterministicSaltHex(
      seed,
      item.bucketType,
      item.accountId,
    );
    const commitment = await computeHidingCommitment(
      item.accountId,
      item.amountMicro,
      salt,
    );
    const refHash = await computeSha256Hex(`REF||${item.bucketType}||${item.accountId}`);
    const nonNegative = item.amountMicro >= 0n;

    witnesses.push({
      accountId: item.accountId,
      bucketType: item.bucketType,
      label: item.label,
      amountMicro: item.amountMicro.toString(),
      blindingSaltHex: salt,
      commitment,
    });

    // Strictly redacted: NEVER include raw amountMicro or blindingSaltHex in publicProof
    redactedCommitments.push({
      refId: `${item.bucketType === 'liability' ? 'LIAB' : 'RESV'}-${refHash.slice(0, 10).toUpperCase()}`,
      bucketType: item.bucketType,
      label: item.label,
      commitment,
      nonNegativeProven: nonNegative,
    });
  }

  const commitmentMerkleRoot = await computeCommitmentMerkleRoot(
    redactedCommitments.map((c) => c.commitment),
  );
  const allNonNegative = witnesses.every((w) => toBigIntSafe(w.amountMicro) >= 0n);
  const solvent =
    totalReserveUsdMicro >= totalLiabilityUsdMicro && coverageRatioBps >= 10_000n;

  const core = canonicalizeForJson({
    cryptoMode: CRYPTO_MODE_SIM,
    environmentLabel: 'SIMULATION / SANDBOX',
    aiDirectSigning: false,
    pegUsdMicro: PEG_USD_MICRO.toString(),
    seed,
    totalVerifiedReserveMicro: totalReserveUsdMicro.toString(),
    totalLiabilityMicro: totalLiabilityUsdMicro.toString(),
    coverageRatioBps: coverageRatioBps.toString(),
    solvent,
    allNonNegative,
    redactedCount: redactedCommitments.length,
    commitments: redactedCommitments,
    commitmentMerkleRoot,
  });
  const proofDigest = await computeSha256Hex(JSON.stringify(core));

  return {
    publicProof: {
      cryptoMode: CRYPTO_MODE_SIM,
      environmentLabel: 'SIMULATION / SANDBOX',
      aiDirectSigning: false,
      pegUsdMicro: PEG_USD_MICRO.toString(),
      seed,
      totalVerifiedReserveMicro: totalReserveUsdMicro.toString(),
      totalLiabilityMicro: totalLiabilityUsdMicro.toString(),
      coverageRatioBps: coverageRatioBps.toString(),
      solvent,
      allNonNegative,
      redactedCount: redactedCommitments.length,
      commitments: redactedCommitments,
      commitmentMerkleRoot,
      proofDigest,
    },
    witnesses,
  };
}

/**
 * Verify a redacted public solvency proof and its witness commitments.
 * Catches any 1n micro-unit alteration, leaked raw balance inside publicProof,
 * negative balance violation, or undercollateralization.
 */
export async function verifyRedactedSolvencyProof(
  publicProof: ZkPublicSolvencyProof,
  witnesses?: ZkParticipantWitness[],
): Promise<ZkVerificationResult> {
  // Check for accidental leakage of raw participant amounts or blinding salts inside public proof
  const leaked = publicProof.commitments.some((c) => {
    const raw = c as unknown as Record<string, unknown>;
    return 'amountMicro' in raw || 'blindingSaltHex' in raw;
  });
  if (leaked) {
    return {
      valid: false,
      reason: 'Redaction failure: raw amountMicro or blindingSaltHex leaked in publicProof.',
      tamperedRefId: null,
      leakDetected: true,
      solvencyOk: false,
      nonNegativeOk: false,
    };
  }

  const reserveMicro = toBigIntSafe(publicProof.totalVerifiedReserveMicro);
  const liabilityMicro = toBigIntSafe(publicProof.totalLiabilityMicro);
  const coverageBps = toBigIntSafe(publicProof.coverageRatioBps);
  const solvencyOk = reserveMicro >= liabilityMicro && coverageBps >= 10_000n;
  const nonNegativeOk =
    publicProof.allNonNegative &&
    publicProof.commitments.every((c) => c.nonNegativeProven);

  const recomputedRoot = await computeCommitmentMerkleRoot(
    publicProof.commitments.map((c) => c.commitment),
  );
  if (recomputedRoot !== publicProof.commitmentMerkleRoot) {
    return {
      valid: false,
      reason: 'Commitment Merkle root mismatch — one or more commitments were altered.',
      tamperedRefId: null,
      leakDetected: false,
      solvencyOk,
      nonNegativeOk,
    };
  }

  if (witnesses) {
    if (witnesses.length !== publicProof.commitments.length) {
      return {
        valid: false,
        reason: `Witness count (${witnesses.length}) does not match commitment count (${publicProof.commitments.length}).`,
        tamperedRefId: null,
        leakDetected: false,
        solvencyOk,
        nonNegativeOk,
      };
    }

    let witnessReserveSum = 0n;
    let witnessLiabilitySum = 0n;

    for (let i = 0; i < witnesses.length; i += 1) {
      const w = witnesses[i];
      const pub = publicProof.commitments[i];
      const amt = toBigIntSafe(w.amountMicro);
      if (amt < 0n) {
        return {
          valid: false,
          reason: `Non-negativity violation on ${pub.refId} (balance < 0n).`,
          tamperedRefId: pub.refId,
          leakDetected: false,
          solvencyOk,
          nonNegativeOk: false,
        };
      }
      const recomputed = await computeHidingCommitment(
        w.accountId,
        amt,
        w.blindingSaltHex,
      );
      if (recomputed !== pub.commitment || recomputed !== w.commitment) {
        return {
          valid: false,
          reason: `Commitment mismatch detected on ${pub.refId} (${w.accountId}) — balance or salt tampered.`,
          tamperedRefId: pub.refId,
          leakDetected: false,
          solvencyOk,
          nonNegativeOk,
        };
      }
      if (w.bucketType === 'reserve') {
        witnessReserveSum += amt;
      } else {
        witnessLiabilitySum += amt;
      }
    }

    if (witnessReserveSum !== reserveMicro || witnessLiabilitySum !== liabilityMicro) {
      return {
        valid: false,
        reason: 'Aggregate witness sums do not equal public proof totals.',
        tamperedRefId: null,
        leakDetected: false,
        solvencyOk: false,
        nonNegativeOk,
      };
    }
  }

  const core = canonicalizeForJson({
    cryptoMode: publicProof.cryptoMode,
    environmentLabel: publicProof.environmentLabel,
    aiDirectSigning: publicProof.aiDirectSigning,
    pegUsdMicro: publicProof.pegUsdMicro,
    seed: publicProof.seed,
    totalVerifiedReserveMicro: publicProof.totalVerifiedReserveMicro,
    totalLiabilityMicro: publicProof.totalLiabilityMicro,
    coverageRatioBps: publicProof.coverageRatioBps,
    solvent: publicProof.solvent,
    allNonNegative: publicProof.allNonNegative,
    redactedCount: publicProof.redactedCount,
    commitments: publicProof.commitments,
    commitmentMerkleRoot: publicProof.commitmentMerkleRoot,
  });
  const recomputedDigest = await computeSha256Hex(JSON.stringify(core));
  if (recomputedDigest !== publicProof.proofDigest) {
    return {
      valid: false,
      reason: 'Public proof SHA-256 proofDigest mismatch.',
      tamperedRefId: null,
      leakDetected: false,
      solvencyOk,
      nonNegativeOk,
    };
  }

  if (!solvencyOk) {
    return {
      valid: false,
      reason: `Aggregate solvency failed: reserve (${reserveMicro.toString()}) < liability (${liabilityMicro.toString()}) or coverage < 10,000 bps.`,
      tamperedRefId: null,
      leakDetected: false,
      solvencyOk: false,
      nonNegativeOk,
    };
  }

  if (!nonNegativeOk) {
    return {
      valid: false,
      reason: 'Per-participant non-negativity invariant failed.',
      tamperedRefId: null,
      leakDetected: false,
      solvencyOk,
      nonNegativeOk: false,
    };
  }

  return {
    valid: true,
    reason: `Verified ${publicProof.redactedCount} redacted hiding commitments (coverage ${coverageBps.toString()} bps >= 10,000 bps, SIM-NON-LIVE).`,
    tamperedRefId: null,
    leakDetected: false,
    solvencyOk: true,
    nonNegativeOk: true,
  };
}

/**
 * Selective disclosure: verify a single disclosed participant witness against the
 * redacted public proof WITHOUT requiring sibling witness amounts or salts.
 */
export async function verifySelectiveDisclosureWitness(
  publicProof: ZkPublicSolvencyProof,
  witness: ZkParticipantWitness,
): Promise<{
  valid: boolean;
  matchedRefId: string | null;
  reason: string;
}> {
  const amt = toBigIntSafe(witness.amountMicro);
  if (amt < 0n) {
    return {
      valid: false,
      matchedRefId: null,
      reason: `Disclosed witness "${witness.accountId}" failed non-negativity check (< 0n).`,
    };
  }

  const recomputed = await computeHidingCommitment(
    witness.accountId,
    amt,
    witness.blindingSaltHex,
  );
  const match = publicProof.commitments.find(
    (c) => c.commitment === recomputed && c.bucketType === witness.bucketType,
  );
  if (!match) {
    return {
      valid: false,
      matchedRefId: null,
      reason: `No matching redacted commitment found for "${witness.accountId}" (balance or salt mismatch).`,
    };
  }

  return {
    valid: true,
    matchedRefId: match.refId,
    reason: `Single-account witness verified against ${match.refId} (${witness.bucketType}) with zero sibling disclosure.`,
  };
}

async function computeSimulatedLegSignature(
  algorithm: 'Ed25519' | 'ML-DSA-65',
  keyEpochId: string,
  payloadSha256: string,
): Promise<string> {
  return computeSha256Hex(
    `SIM_NON_LIVE_SIG||${algorithm}||${keyEpochId}||${payloadSha256}`,
  );
}

/**
 * Construct a dual-algorithm hybrid post-quantum attestation envelope descriptor
 * modeling Ed25519 (classical leg) + ML-DSA-65 (post-quantum lattice leg).
 * Strictly labeled cryptoMode: "SIM-NON-LIVE" — NOT FIPS 204 HSM custody.
 */
export async function buildHybridPqEnvelope(input: {
  payloadSha256: string;
  keyEpochId?: string;
  createdAt?: string;
}): Promise<HybridPqEnvelope> {
  const keyEpochId = input.keyEpochId ?? DEFAULT_KEY_EPOCH_ID;
  const createdAt = input.createdAt ?? new Date().toISOString();

  const edSig = await computeSimulatedLegSignature(
    'Ed25519',
    keyEpochId,
    input.payloadSha256,
  );
  const mlSig = await computeSimulatedLegSignature(
    'ML-DSA-65',
    keyEpochId,
    input.payloadSha256,
  );

  const legs: PqSignatureLeg[] = [
    {
      algorithm: 'Ed25519',
      legType: 'classical',
      keyId: `sim-ed25519-${keyEpochId.toLowerCase()}`,
      signatureSimHex: edSig,
      status: 'SIM_SIGNED',
    },
    {
      algorithm: 'ML-DSA-65',
      legType: 'post_quantum_lattice',
      keyId: `sim-mldsa65-${keyEpochId.toLowerCase()}`,
      signatureSimHex: mlSig,
      status: 'SIM_SIGNED',
    },
  ];

  const core = canonicalizeForJson({
    cryptoMode: CRYPTO_MODE_SIM,
    environmentLabel: 'SIMULATION / SANDBOX',
    aiDirectSigning: false,
    keyEpochId,
    agilityPolicy: AGILITY_POLICY_DUAL,
    payloadSha256: input.payloadSha256,
    legs,
    createdAt,
  });
  const envelopeDigest = await computeSha256Hex(JSON.stringify(core));

  return {
    cryptoMode: CRYPTO_MODE_SIM,
    environmentLabel: 'SIMULATION / SANDBOX',
    aiDirectSigning: false,
    keyEpochId,
    agilityPolicy: AGILITY_POLICY_DUAL,
    payloadSha256: input.payloadSha256,
    legs,
    envelopeDigest,
    createdAt,
  };
}

/**
 * Policy verifier enforcing REQUIRE_BOTH_LEGS (Ed25519 + ML-DSA-65).
 * Immediately rejects stripped legs, swapped/downgraded algorithm identifiers,
 * wrong cryptoMode, or envelope digest tampering.
 */
export async function verifyHybridPqEnvelope(
  envelope: HybridPqEnvelope,
): Promise<PqEnvelopeVerificationResult> {
  if (envelope.cryptoMode !== CRYPTO_MODE_SIM) {
    return {
      valid: false,
      reason: `Rejected invalid cryptoMode "${String(envelope.cryptoMode)}" (must be "${CRYPTO_MODE_SIM}").`,
      downgradeDetected: true,
      missingClassicalLeg: false,
      missingPostQuantumLeg: false,
    };
  }

  if (envelope.agilityPolicy !== AGILITY_POLICY_DUAL) {
    return {
      valid: false,
      reason: `Algorithm agility downgrade blocked: policy "${envelope.agilityPolicy}" violates "${AGILITY_POLICY_DUAL}".`,
      downgradeDetected: true,
      missingClassicalLeg: false,
      missingPostQuantumLeg: false,
    };
  }

  if (!Array.isArray(envelope.legs)) {
    return {
      valid: false,
      reason: 'Missing legs array in hybrid PQ envelope.',
      downgradeDetected: true,
      missingClassicalLeg: true,
      missingPostQuantumLeg: true,
    };
  }

  const edLeg = envelope.legs.find(
    (l) => l.algorithm === 'Ed25519' && l.legType === 'classical',
  );
  const mlLeg = envelope.legs.find(
    (l) => l.algorithm === 'ML-DSA-65' && l.legType === 'post_quantum_lattice',
  );

  if (!edLeg || !mlLeg || envelope.legs.length !== 2) {
    const missingClassical = !edLeg;
    const missingPq = !mlLeg;
    const parts: string[] = [];
    if (missingClassical) parts.push('missing classical Ed25519 leg');
    if (missingPq) parts.push('missing post-quantum ML-DSA-65 leg');
    if (envelope.legs.length !== 2) parts.push(`expected 2 legs, got ${envelope.legs.length}`);
    return {
      valid: false,
      reason: `Hybrid PQ downgrade attack rejected (${parts.join('; ')}).`,
      downgradeDetected: true,
      missingClassicalLeg: missingClassical,
      missingPostQuantumLeg: missingPq,
    };
  }

  const expectedEd = await computeSimulatedLegSignature(
    'Ed25519',
    envelope.keyEpochId,
    envelope.payloadSha256,
  );
  const expectedMl = await computeSimulatedLegSignature(
    'ML-DSA-65',
    envelope.keyEpochId,
    envelope.payloadSha256,
  );

  if (edLeg.signatureSimHex !== expectedEd) {
    return {
      valid: false,
      reason: 'Classical Ed25519 simulated leg signature mismatch.',
      downgradeDetected: true,
      missingClassicalLeg: false,
      missingPostQuantumLeg: false,
    };
  }
  if (mlLeg.signatureSimHex !== expectedMl) {
    return {
      valid: false,
      reason: 'Post-quantum ML-DSA-65 simulated leg signature mismatch.',
      downgradeDetected: true,
      missingClassicalLeg: false,
      missingPostQuantumLeg: false,
    };
  }

  const core = canonicalizeForJson({
    cryptoMode: envelope.cryptoMode,
    environmentLabel: envelope.environmentLabel,
    aiDirectSigning: envelope.aiDirectSigning,
    keyEpochId: envelope.keyEpochId,
    agilityPolicy: envelope.agilityPolicy,
    payloadSha256: envelope.payloadSha256,
    legs: envelope.legs,
    createdAt: envelope.createdAt,
  });
  const recomputedDigest = await computeSha256Hex(JSON.stringify(core));
  if (recomputedDigest !== envelope.envelopeDigest) {
    return {
      valid: false,
      reason: 'Hybrid PQ envelopeDigest mismatch.',
      downgradeDetected: false,
      missingClassicalLeg: false,
      missingPostQuantumLeg: false,
    };
  }

  return {
    valid: true,
    reason: `Dual-leg envelope verified (Ed25519 + ML-DSA-65 · ${AGILITY_POLICY_DUAL} · ${CRYPTO_MODE_SIM}).`,
    downgradeDetected: false,
    missingClassicalLeg: false,
    missingPostQuantumLeg: false,
  };
}

/**
 * Create a non-destructive downgraded copy of a hybrid PQ envelope to verify
 * that the policy engine immediately rejects single-leg or swapped-algorithm attacks.
 */
export function simulateDowngradeAttack(
  envelope: HybridPqEnvelope,
  mode: DowngradeAttackMode,
): HybridPqEnvelope {
  const clone: HybridPqEnvelope = JSON.parse(JSON.stringify(envelope)) as HybridPqEnvelope;
  if (mode === 'strip_pq') {
    clone.legs = clone.legs.filter((l) => l.algorithm !== 'ML-DSA-65');
    return clone;
  }
  if (mode === 'strip_classical') {
    clone.legs = clone.legs.filter((l) => l.algorithm !== 'Ed25519');
    return clone;
  }
  // swap_alg: downgrade ML-DSA-65 identifier to legacy RSA-2048
  clone.legs = clone.legs.map((l) =>
    l.algorithm === 'ML-DSA-65'
      ? { ...l, algorithm: 'RSA-2048', legType: 'legacy_downgrade' }
      : l,
  );
  return clone;
}

export async function exportZkPqBundleV11(input: {
  state: ProtocolState;
  seed?: number;
  keyEpochId?: string;
  latestEpochSealHash?: string;
  generatedAt?: string;
}): Promise<ZkPqBundleV11> {
  const seed = input.seed ?? 314159;
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const usdToIdrRate = toBigIntSafe(
    input.state.settings.usdToIdrRate,
    DEFAULT_USD_TO_IDR_RATE,
  ).toString();
  const latestEpochSealHash =
    input.latestEpochSealHash ??
    input.state.epochSeals[input.state.epochSeals.length - 1]?.sealHash ??
    'genesis';

  const { publicProof } = await generateZkSolvencyProof({
    state: input.state,
    seed,
  });

  const pqEnvelope = await buildHybridPqEnvelope({
    payloadSha256: publicProof.proofDigest,
    keyEpochId: input.keyEpochId ?? DEFAULT_KEY_EPOCH_ID,
    createdAt: generatedAt,
  });

  const core = canonicalizeForJson({
    format: ZK_PQ_BUNDLE_FORMAT,
    cryptoMode: CRYPTO_MODE_SIM,
    environmentLabel: 'SIMULATION / SANDBOX',
    aiDirectSigning: false,
    pegUsdMicro: PEG_USD_MICRO.toString(),
    usdToIdrRate,
    latestEpochSealHash,
    zkProof: publicProof,
    pqEnvelope,
    generatedAt,
  });
  const bundleDigest = await computeSha256Hex(JSON.stringify(core));

  return {
    format: ZK_PQ_BUNDLE_FORMAT,
    cryptoMode: CRYPTO_MODE_SIM,
    environmentLabel: 'SIMULATION / SANDBOX',
    aiDirectSigning: false,
    pegUsdMicro: PEG_USD_MICRO.toString(),
    usdToIdrRate,
    latestEpochSealHash,
    zkProof: publicProof,
    pqEnvelope,
    generatedAt,
    bundleDigest,
  };
}

export async function verifyZkPqBundleV11(
  raw: unknown,
): Promise<ZkPqBundleVerificationResult> {
  const schemaCheck = validateBundleAgainstSchema(raw, ZK_PQ_BUNDLE_FORMAT);
  if (!schemaCheck.valid) {
    const first = schemaCheck.errors[0];
    return {
      valid: false,
      reason: `Schema error at ${first.path}: ${first.message}`,
      schemaValid: false,
      zkValid: false,
      pqValid: false,
      digestValid: false,
    };
  }

  const bundle = raw as ZkPqBundleV11;
  const zkCheck = await verifyRedactedSolvencyProof(bundle.zkProof);
  if (!zkCheck.valid) {
    return {
      valid: false,
      reason: zkCheck.reason,
      schemaValid: true,
      zkValid: false,
      pqValid: false,
      digestValid: false,
    };
  }

  const pqCheck = await verifyHybridPqEnvelope(bundle.pqEnvelope);
  if (!pqCheck.valid) {
    return {
      valid: false,
      reason: pqCheck.reason,
      schemaValid: true,
      zkValid: true,
      pqValid: false,
      digestValid: false,
    };
  }

  if (bundle.pqEnvelope.payloadSha256 !== bundle.zkProof.proofDigest) {
    return {
      valid: false,
      reason: 'PQ envelope payloadSha256 does not bind to zkProof.proofDigest.',
      schemaValid: true,
      zkValid: true,
      pqValid: false,
      digestValid: false,
    };
  }

  const core = canonicalizeForJson({
    format: bundle.format,
    cryptoMode: bundle.cryptoMode,
    environmentLabel: bundle.environmentLabel,
    aiDirectSigning: bundle.aiDirectSigning,
    pegUsdMicro: bundle.pegUsdMicro,
    usdToIdrRate: bundle.usdToIdrRate,
    latestEpochSealHash: bundle.latestEpochSealHash,
    zkProof: bundle.zkProof,
    pqEnvelope: bundle.pqEnvelope,
    generatedAt: bundle.generatedAt,
  });
  const recomputedDigest = await computeSha256Hex(JSON.stringify(core));
  if (recomputedDigest !== bundle.bundleDigest) {
    return {
      valid: false,
      reason: 'pistable-zk-pq-bundle/11.0 bundleDigest mismatch.',
      schemaValid: true,
      zkValid: true,
      pqValid: true,
      digestValid: false,
    };
  }

  return {
    valid: true,
    reason: 'pistable-zk-pq-bundle/11.0 verified (schema, redacted ZK solvency, dual-leg PQ envelope, SHA-256 digest).',
    schemaValid: true,
    zkValid: true,
    pqValid: true,
    digestValid: true,
  };
}
