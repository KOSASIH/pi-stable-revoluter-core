import manifestJson from '../abi/manifest.json';
import { checkBridgeConservation } from './bridgeSim';
import {
  ALLOWED_READ_METHODS,
  BLOCKED_RPC_METHODS,
  isAllowedReadMethod,
  isMethodBlocked,
} from './jsonRpcGuard';
import { verifyLedgerChain, type LedgerEntry } from './ledgerChain';
import {
  buildReserveMerkleTree,
  verifyPorBundleIntegrity,
} from './merkleProof';
import { PEG_USD_MICRO, toBigIntSafe } from './microMath';
import { canonicalizeForJson, computeSha256Hex } from './snapshot';
import type { LiveRpcConfig, ProtocolState } from '../types/protocol';

export type GateStatus = 'PASS' | 'WARN' | 'FAIL';

export type ReadinessCheckId =
  | 'peg_anchor'
  | 'ai_signing_disabled'
  | 'rpc_guard_active'
  | 'por_merkle_verified'
  | 'bridge_conservation'
  | 'ledger_integrity'
  | 'abi_manifest_loaded'
  | 'env_hygiene';

export interface ReadinessCheck {
  id: ReadinessCheckId;
  order: number;
  title: string;
  status: GateStatus;
  evidence: string;
  detail: string;
}

export interface ReadinessGateReport {
  overallStatus: GateStatus;
  passCount: number;
  warnCount: number;
  failCount: number;
  checks: ReadinessCheck[];
  abiManifestSha256: string;
  porMerkleRoot: string;
  ledgerHeadHash: string;
  evaluatedAt: string;
}

export interface AbiManifestLike {
  manifestType?: string;
  schemaVersion?: string;
  readOnly?: boolean;
  contracts?: Array<{
    contractName?: string;
    abi?: unknown[];
  }>;
}

export interface EvaluateReadinessOptions {
  state: ProtocolState;
  ledgerEntries: LedgerEntry[];
  rpcConfig?: Partial<LiveRpcConfig>;
  /** Override for deterministic unit testing */
  pegUsdMicroOverride?: bigint;
  /** Override for deterministic unit testing */
  aiDirectSigningFlag?: boolean;
  /** Override for deterministic unit testing */
  manifestOverride?: AbiManifestLike;
  /** Optional explicit timestamp for deterministic evaluation */
  evaluatedAt?: string;
}

export const AI_DIRECT_SIGNING = false as const;

const SECRET_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'PEM private key header', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/i },
  { label: 'Hex private key (0x + 64 hex)', regex: /\b0x[a-fA-F0-9]{64}\b/ },
  { label: 'Live API key prefix (sk_live_)', regex: /\bsk_live_[A-Za-z0-9]{8,}\b/ },
  { label: 'GitHub token prefix (ghp_)', regex: /\bghp_[A-Za-z0-9]{20,}\b/ },
  { label: 'Google API key prefix (AIza)', regex: /\bAIza[0-9A-Za-z_-]{20,}\b/ },
  { label: 'Assigned private key / mnemonic', regex: /(PRIVATE_KEY|MNEMONIC|SEED_PHRASE)\s*[:=]\s*["']?[^\s"']{6,}/i },
];

function scanForSecrets(
  input: unknown,
  path = 'state',
): string[] {
  const hits: string[] = [];
  if (typeof input === 'string') {
    for (const pattern of SECRET_PATTERNS) {
      if (pattern.regex.test(input)) {
        hits.push(`${path} matched ${pattern.label}`);
      }
    }
    return hits;
  }
  if (Array.isArray(input)) {
    for (let i = 0; i < input.length; i += 1) {
      hits.push(...scanForSecrets(input[i], `${path}[${i}]`));
    }
    return hits;
  }
  if (input && typeof input === 'object') {
    for (const [key, val] of Object.entries(input as Record<string, unknown>)) {
      if (
        key === 'merkleRoot' ||
        key === 'entryHash' ||
        key === 'prevHash' ||
        key === 'leafHash' ||
        key === 'bytecodeHash' ||
        key === 'payloadSha256' ||
        key === 'bundleDigest' ||
        key === 'abiManifestSha256' ||
        key === 'ledgerHeadHash' ||
        key === 'porMerkleRoot' ||
        key === 'genesisHash'
      ) {
        continue;
      }
      hits.push(...scanForSecrets(val, `${path}.${key}`));
    }
  }
  return hits;
}

export async function computeAbiManifestSha256(
  manifest: AbiManifestLike = manifestJson as AbiManifestLike,
): Promise<string> {
  return computeSha256Hex(JSON.stringify(canonicalizeForJson(manifest)));
}

/**
 * Pure, strictly non-mutating 8-check Go-Live Readiness Gate evaluator.
 * Safe to run inside Auditor Read-Only mode.
 */
export async function evaluateReadinessGate(
  options: EvaluateReadinessOptions,
): Promise<ReadinessGateReport> {
  const evaluatedAt = options.evaluatedAt ?? new Date().toISOString();
  const pegValue = options.pegUsdMicroOverride ?? PEG_USD_MICRO;
  const aiSigning = options.aiDirectSigningFlag ?? AI_DIRECT_SIGNING;
  const manifest = (options.manifestOverride ?? (manifestJson as AbiManifestLike));
  const checks: ReadinessCheck[] = [];

  // 1. Peg anchor invariant
  const expectedPeg = 314_159_000_000n;
  const pegOk = pegValue === expectedPeg;
  checks.push({
    id: 'peg_anchor',
    order: 1,
    title: 'Peg anchor invariant',
    status: pegOk ? 'PASS' : 'FAIL',
    evidence: `PEG_USD_MICRO=${pegValue.toString()}n (expected ${expectedPeg.toString()}n)`,
    detail: pegOk
      ? 'Target reference peg locked at 1 Pi = $314,159.000000 USD (10^6 micro-units).'
      : 'Peg anchor drifted from required 314_159_000_000n micro-USD constant.',
  });

  // 2. AI direct signing disabled
  checks.push({
    id: 'ai_signing_disabled',
    order: 2,
    title: 'AI direct signing disabled',
    status: aiSigning === false ? 'PASS' : 'FAIL',
    evidence: `AI_DIRECT_SIGNING=${String(aiSigning)}`,
    detail:
      aiSigning === false
        ? 'Autonomous signing and private key custody remain strictly disabled.'
        : 'AI_DIRECT_SIGNING must be false before release.',
  });

  // 3. Read-only RPC guard active
  const allBlocked = BLOCKED_RPC_METHODS.every((m) => isMethodBlocked(m));
  const allAllowedValid = ALLOWED_READ_METHODS.every((m) => isAllowedReadMethod(m));
  const noneAllowedBlocked = ALLOWED_READ_METHODS.every((m) => !isMethodBlocked(m));
  const rpcGuardOk = allBlocked && allAllowedValid && noneAllowedBlocked;
  checks.push({
    id: 'rpc_guard_active',
    order: 3,
    title: 'Read-only RPC guard active',
    status: rpcGuardOk ? 'PASS' : 'FAIL',
    evidence: `blocked=${BLOCKED_RPC_METHODS.length} allowedRead=${ALLOWED_READ_METHODS.length}`,
    detail: rpcGuardOk
      ? 'All transaction/signing RPC methods are blocked; only eth_chainId, eth_blockNumber, and eth_call are allowed.'
      : 'RPC method allowlist/blocklist integrity check failed.',
  });

  // 4. Reserve Proof-of-Reserve Merkle root verified & coverage >= 10_000n bps
  const supplyMicro = toBigIntSafe(options.state.circulatingSupplyPiMicro);
  const porBundle = await buildReserveMerkleTree(
    options.state.reserves,
    supplyMicro,
    evaluatedAt,
  );
  const porIntegrity = await verifyPorBundleIntegrity(porBundle);
  const coverageBps = toBigIntSafe(porBundle.coverageRatioBps);
  const porOk = porIntegrity.valid && coverageBps >= 10_000n;
  checks.push({
    id: 'por_merkle_verified',
    order: 4,
    title: 'PoR Merkle root & coverage >= 100.00%',
    status: porOk ? 'PASS' : 'FAIL',
    evidence: `coverage=${coverageBps.toString()}n bps · root=${porBundle.merkleRoot.slice(0, 12)}...`,
    detail: porOk
      ? `Merkle tree verified across ${porBundle.leaves.length} reserve assets with full collateral coverage.`
      : !porIntegrity.valid
        ? `Merkle integrity verification failed: ${porIntegrity.reason}`
        : `Reserve coverage ${coverageBps.toString()}n bps is below 10_000n bps (100.00%).`,
  });

  // 5. Cross-chain bridge global supply conservation
  const bridgeCheck = checkBridgeConservation(options.state.bridge);
  checks.push({
    id: 'bridge_conservation',
    order: 5,
    title: 'Bridge global supply conservation',
    status: bridgeCheck.valid ? 'PASS' : 'FAIL',
    evidence: `locked=${bridgeCheck.sourceLocked.toString()}n + minted=${bridgeCheck.destMinted.toString()}n vs total=${bridgeCheck.totalBridgedSupply.toString()}n`,
    detail: bridgeCheck.valid
      ? 'sourceLocked + destMinted === totalBridgedSupply holds exactly in BigInt micro-units.'
      : 'Cross-chain bridge conservation drift detected.',
  });

  // 6. Double-entry trial balance & SHA-256 hash chain
  const ledgerCheck = await verifyLedgerChain(options.ledgerEntries);
  const ledgerHeadHash =
    options.ledgerEntries.length > 0
      ? options.ledgerEntries[options.ledgerEntries.length - 1].entryHash
      : 'EMPTY_LEDGER';
  const ledgerHasEntries = options.ledgerEntries.length > 0;
  const ledgerOk = ledgerHasEntries && ledgerCheck.valid && ledgerCheck.diffMicro === 0n;
  checks.push({
    id: 'ledger_integrity',
    order: 6,
    title: 'Double-entry ledger & hash chain',
    status: ledgerOk ? 'PASS' : 'FAIL',
    evidence: `entries=${options.ledgerEntries.length} DR-CR=${ledgerCheck.diffMicro.toString()}n · head=${ledgerHeadHash.slice(0, 12)}...`,
    detail: !ledgerHasEntries
      ? 'Reconciliation ledger has no genesis/journal entries.'
      : ledgerOk
        ? ledgerCheck.reason
        : ledgerCheck.reason,
  });

  // 7. ABI manifest loaded (flag SIMULATED_MANIFEST as WARN, never silent PASS)
  const abiManifestSha256 = await computeAbiManifestSha256(manifest);
  const hasContracts = Array.isArray(manifest.contracts) && manifest.contracts.length > 0;
  const isReadOnlyManifest = manifest.readOnly === true;
  const isSimulated = manifest.manifestType === 'SIMULATED_MANIFEST';
  let abiStatus: GateStatus = 'FAIL';
  let abiDetail = 'ABI manifest missing, empty, or not marked readOnly.';
  if (hasContracts && isReadOnlyManifest) {
    if (isSimulated) {
      abiStatus = 'WARN';
      abiDetail =
        'Manifest is valid and read-only, but currently uses SIMULATED_MANIFEST fallback interfaces rather than live compiled artifacts.';
    } else {
      abiStatus = 'PASS';
      abiDetail = 'Compiled read-only contract ABI manifest loaded and verified.';
    }
  }
  checks.push({
    id: 'abi_manifest_loaded',
    order: 7,
    title: 'Contract ABI manifest loaded',
    status: abiStatus,
    evidence: `type=${String(manifest.manifestType ?? 'UNKNOWN')} contracts=${manifest.contracts?.length ?? 0} sha256=${abiManifestSha256.slice(0, 12)}...`,
    detail: abiDetail,
  });

  // 8. Environment hygiene check
  const envHits = [
    ...scanForSecrets(options.state, 'state'),
    ...scanForSecrets(options.rpcConfig ?? {}, 'viteEnv'),
  ];
  const envOk = envHits.length === 0;
  checks.push({
    id: 'env_hygiene',
    order: 8,
    title: 'Environment & secret hygiene',
    status: envOk ? 'PASS' : 'FAIL',
    evidence: envOk ? 'matches=0' : `matches=${envHits.length} (${envHits[0]})`,
    detail: envOk
      ? 'No private keys, mnemonics, or live secret prefixes detected in browser state or VITE_* config.'
      : `Detected potential secret material: ${envHits.slice(0, 2).join('; ')}`,
  });

  const passCount = checks.filter((c) => c.status === 'PASS').length;
  const warnCount = checks.filter((c) => c.status === 'WARN').length;
  const failCount = checks.filter((c) => c.status === 'FAIL').length;
  const overallStatus: GateStatus =
    failCount > 0 ? 'FAIL' : warnCount > 0 ? 'WARN' : 'PASS';

  return {
    overallStatus,
    passCount,
    warnCount,
    failCount,
    checks,
    abiManifestSha256,
    porMerkleRoot: porBundle.merkleRoot,
    ledgerHeadHash,
    evaluatedAt,
  };
}

export interface ReleaseAttestationBundleV5 {
  format: 'pistable-release-bundle/5.0';
  schemaVersion: '5.0';
  aiDirectSigning: false;
  pegUsdMicro: string;
  generatedAt: string;
  abiManifestSha256: string;
  porMerkleRoot: string;
  ledgerHeadHash: string;
  gateReport: ReadinessGateReport;
  bundleDigest: string;
}

function buildBundleCanonicalBody(bundle: Omit<ReleaseAttestationBundleV5, 'bundleDigest'>): string {
  return JSON.stringify(canonicalizeForJson(bundle));
}

export async function buildReleaseBundleV5(input: {
  state: ProtocolState;
  ledgerEntries: LedgerEntry[];
  gateReport?: ReadinessGateReport;
  rpcConfig?: Partial<LiveRpcConfig>;
  generatedAt?: string;
}): Promise<ReleaseAttestationBundleV5> {
  const generatedAt = input.generatedAt ?? new Date().toISOString();
  const gateReport =
    input.gateReport ??
    (await evaluateReadinessGate({
      state: input.state,
      ledgerEntries: input.ledgerEntries,
      rpcConfig: input.rpcConfig,
      evaluatedAt: generatedAt,
    }));

  const body: Omit<ReleaseAttestationBundleV5, 'bundleDigest'> = {
    format: 'pistable-release-bundle/5.0',
    schemaVersion: '5.0',
    aiDirectSigning: false,
    pegUsdMicro: PEG_USD_MICRO.toString(),
    generatedAt,
    abiManifestSha256: gateReport.abiManifestSha256,
    porMerkleRoot: gateReport.porMerkleRoot,
    ledgerHeadHash: gateReport.ledgerHeadHash,
    gateReport,
  };

  const bundleDigest = await computeSha256Hex(buildBundleCanonicalBody(body));
  return {
    ...body,
    bundleDigest,
  };
}

export interface ReleaseBundleVerifyResult {
  valid: boolean;
  reason: string;
  recomputedDigest: string | null;
  declaredDigest: string | null;
  schemaVersion: string | null;
  overallStatus: GateStatus | null;
}

export async function verifyReleaseBundleV5(
  raw: unknown,
): Promise<ReleaseBundleVerifyResult> {
  if (!raw || typeof raw !== 'object') {
    return {
      valid: false,
      reason: 'Payload is not a valid JSON object.',
      recomputedDigest: null,
      declaredDigest: null,
      schemaVersion: null,
      overallStatus: null,
    };
  }

  const candidate = raw as Record<string, unknown>;
  if (candidate.format !== 'pistable-release-bundle/5.0') {
    return {
      valid: false,
      reason: `Unsupported bundle format "${String(candidate.format)}" (expected "pistable-release-bundle/5.0").`,
      recomputedDigest: null,
      declaredDigest:
        typeof candidate.bundleDigest === 'string' ? candidate.bundleDigest : null,
      schemaVersion:
        typeof candidate.schemaVersion === 'string' ? candidate.schemaVersion : null,
      overallStatus: null,
    };
  }

  const schemaVersion = String(candidate.schemaVersion ?? '');
  if (schemaVersion !== '5.0') {
    return {
      valid: false,
      reason: `Schema downgrade or mismatch rejected: "${schemaVersion}" (expected "5.0").`,
      recomputedDigest: null,
      declaredDigest:
        typeof candidate.bundleDigest === 'string' ? candidate.bundleDigest : null,
      schemaVersion,
      overallStatus: null,
    };
  }

  if (
    typeof candidate.bundleDigest !== 'string' ||
    typeof candidate.abiManifestSha256 !== 'string' ||
    typeof candidate.porMerkleRoot !== 'string' ||
    typeof candidate.ledgerHeadHash !== 'string' ||
    typeof candidate.pegUsdMicro !== 'string' ||
    typeof candidate.generatedAt !== 'string' ||
    !candidate.gateReport ||
    typeof candidate.gateReport !== 'object'
  ) {
    return {
      valid: false,
      reason: 'Release bundle is missing required attestation fields.',
      recomputedDigest: null,
      declaredDigest:
        typeof candidate.bundleDigest === 'string' ? candidate.bundleDigest : null,
      schemaVersion,
      overallStatus: null,
    };
  }

  const gateReport = candidate.gateReport as ReadinessGateReport;
  const declaredDigest = candidate.bundleDigest;
  const body: Omit<ReleaseAttestationBundleV5, 'bundleDigest'> = {
    format: 'pistable-release-bundle/5.0',
    schemaVersion: '5.0',
    aiDirectSigning: false,
    pegUsdMicro: candidate.pegUsdMicro,
    generatedAt: candidate.generatedAt,
    abiManifestSha256: candidate.abiManifestSha256,
    porMerkleRoot: candidate.porMerkleRoot,
    ledgerHeadHash: candidate.ledgerHeadHash,
    gateReport,
  };

  if (candidate.aiDirectSigning !== false) {
    return {
      valid: false,
      reason: 'Invalid attestation: aiDirectSigning must be false.',
      recomputedDigest: null,
      declaredDigest,
      schemaVersion,
      overallStatus: gateReport.overallStatus ?? null,
    };
  }

  const recomputedDigest = await computeSha256Hex(buildBundleCanonicalBody(body));
  if (recomputedDigest !== declaredDigest) {
    return {
      valid: false,
      reason:
        'SHA-256 bundle digest mismatch — one or more check statuses, hashes, or metadata fields were altered.',
      recomputedDigest,
      declaredDigest,
      schemaVersion,
      overallStatus: gateReport.overallStatus ?? null,
    };
  }

  if (
    gateReport.abiManifestSha256 !== candidate.abiManifestSha256 ||
    gateReport.porMerkleRoot !== candidate.porMerkleRoot ||
    gateReport.ledgerHeadHash !== candidate.ledgerHeadHash
  ) {
    return {
      valid: false,
      reason:
        'Cross-field hash mismatch between bundle header and embedded gateReport.',
      recomputedDigest,
      declaredDigest,
      schemaVersion,
      overallStatus: gateReport.overallStatus ?? null,
    };
  }

  if (!Array.isArray(gateReport.checks) || gateReport.checks.length !== 8) {
    return {
      valid: false,
      reason: `Expected exactly 8 readiness checks inside gateReport (found ${Array.isArray(gateReport.checks) ? gateReport.checks.length : 0}).`,
      recomputedDigest,
      declaredDigest,
      schemaVersion,
      overallStatus: gateReport.overallStatus ?? null,
    };
  }

  return {
    valid: true,
    reason: `Canonical SHA-256 digest verified across all 8 checks (overall: ${gateReport.overallStatus}).`,
    recomputedDigest,
    declaredDigest,
    schemaVersion,
    overallStatus: gateReport.overallStatus,
  };
}
