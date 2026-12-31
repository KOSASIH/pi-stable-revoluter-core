import { runBenchmarkSuite } from './benchmarkEngine';
import { runChaosFaultLab } from './chaosEngine';
import {
  createDefaultClearingInstructions,
  executeAtomicDvpBatch,
  exportClearingBundleV10,
} from './clearingEngine';
import { computeDualValueMetrics, exportDualValueBundleV8 } from './dualValue';
import { exportLedgerBundleV4, type LedgerEntry } from './ledgerChain';
import { buildReserveMerkleTree } from './merkleProof';
import {
  DEFAULT_USD_TO_IDR_RATE,
  PEG_USD_MICRO,
  computeTotalReserveUsdMicro,
  toBigIntSafe,
} from './microMath';
import { exportPolicyReportV6 } from './policyEngine';
import { buildReleaseBundleV5 } from './readinessGate';
import { buildPistableReportV2, canonicalizeForJson, computeSha256Hex } from './snapshot';
import { validateBundleAgainstSchema } from '../schemas/bundleSchemas';
import { exportZkPqBundleV11 } from './zkPqEngine';
import { exportInvariantBundleV12 } from './invariantProver';
import { exportGlobalRoutingBundleV13 } from './globalRoutingEngine';
import type { LiveRpcConfig, ProtocolState } from '../types/protocol';

export type EpochLayerKey =
  | 'v2_stress_report'
  | 'v3_por_merkle'
  | 'v4_ledger_head'
  | 'v5_release_bundle'
  | 'v6_policy_report'
  | 'v7_benchmark_report'
  | 'v8_dual_value_report'
  | 'v9_chaos_drill'
  | 'v10_clearing_bundle'
  | 'v11_zk_pq_bundle'
  | 'v12_invariant_bundle'
  | 'v13_global_routing_bundle';

export interface EpochSealLayer {
  layer: EpochLayerKey;
  schemaFormat: string;
  digest: string;
  leafHash: string;
}

export interface EpochSealBundleV9 {
  format: 'pistable-epoch-seal/9.0';
  aiDirectSigning: false;
  pegUsdMicro: string;
  epochIndex: number;
  prevEpochSealHash: string;
  chaosSeed: number;
  layers: EpochSealLayer[];
  masterMerkleRoot: string;
  sealHash: string;
  generatedAt: string;
}

export interface EpochVerificationResult {
  valid: boolean;
  reason: string;
  tamperedLayer: EpochLayerKey | null;
  epochMismatch: boolean;
}

export const GENESIS_EPOCH_PREV_HASH = 'genesis';

async function hashPair(left: string, right: string): Promise<string> {
  return computeSha256Hex(`${left}:${right}`);
}

export async function computeMerkleRootFromLeaves(
  leafHashes: string[],
): Promise<string> {
  if (leafHashes.length === 0) {
    return computeSha256Hex('EMPTY_EPOCH_SEAL_TREE');
  }
  let level = [...leafHashes];
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2) {
      const left = level[i];
      const right = level[i + 1] ?? left;
      next.push(await hashPair(left, right));
    }
    level = next;
  }
  return level[0];
}

export async function computeEpochLayerLeafHash(
  layer: EpochLayerKey,
  schemaFormat: string,
  digest: string,
): Promise<string> {
  const canonical = JSON.stringify(
    canonicalizeForJson({ layer, schemaFormat, digest }),
  );
  return computeSha256Hex(canonical);
}

export async function buildEpochSealFromDigests(input: {
  epochIndex: number;
  prevEpochSealHash: string;
  chaosSeed: number;
  digests: Record<EpochLayerKey, { schemaFormat: string; digest: string }>;
  generatedAt?: string;
}): Promise<EpochSealBundleV9> {
  const orderedKeys: EpochLayerKey[] = [
    'v2_stress_report',
    'v3_por_merkle',
    'v4_ledger_head',
    'v5_release_bundle',
    'v6_policy_report',
    'v7_benchmark_report',
    'v8_dual_value_report',
    'v9_chaos_drill',
    'v10_clearing_bundle',
    'v11_zk_pq_bundle',
    'v12_invariant_bundle',
    'v13_global_routing_bundle',
  ];

  const layers: EpochSealLayer[] = [];
  for (const key of orderedKeys) {
    const entry = input.digests[key];
    const leafHash = await computeEpochLayerLeafHash(
      key,
      entry.schemaFormat,
      entry.digest,
    );
    layers.push({
      layer: key,
      schemaFormat: entry.schemaFormat,
      digest: entry.digest,
      leafHash,
    });
  }

  const masterMerkleRoot = await computeMerkleRootFromLeaves(
    layers.map((l) => l.leafHash),
  );
  const generatedAt = input.generatedAt ?? new Date().toISOString();

  const sealCore = canonicalizeForJson({
    format: 'pistable-epoch-seal/9.0',
    aiDirectSigning: false,
    pegUsdMicro: PEG_USD_MICRO.toString(),
    epochIndex: input.epochIndex,
    prevEpochSealHash: input.prevEpochSealHash,
    chaosSeed: input.chaosSeed,
    masterMerkleRoot,
    layers,
    generatedAt,
  });
  const sealHash = await computeSha256Hex(JSON.stringify(sealCore));

  return {
    format: 'pistable-epoch-seal/9.0',
    aiDirectSigning: false,
    pegUsdMicro: PEG_USD_MICRO.toString(),
    epochIndex: input.epochIndex,
    prevEpochSealHash: input.prevEpochSealHash,
    chaosSeed: input.chaosSeed,
    layers,
    masterMerkleRoot,
    sealHash,
    generatedAt,
  };
}

/**
 * Seal all active PiStable bundle layers (V2.0 through V9.0) into a single
 * SHA-256 Merkle master root chained to prevEpochSealHash ("genesis" for epoch 0).
 */
export async function generateLiveEpochSealV9(input: {
  state: ProtocolState;
  ledgerEntries: LedgerEntry[];
  rpcConfig: LiveRpcConfig;
  simulationMode: boolean;
  aiDirectSigning: boolean;
  epochIndex: number;
  prevEpochSealHash: string;
  chaosSeed: number;
  generatedAt?: string;
}): Promise<EpochSealBundleV9> {
  const { state, ledgerEntries, rpcConfig, simulationMode, aiDirectSigning } =
    input;
  const supplyMicro = toBigIntSafe(state.circulatingSupplyPiMicro);
  const totalReserve = computeTotalReserveUsdMicro(state.reserves);
  const fxRate = toBigIntSafe(
    state.settings.usdToIdrRate,
    DEFAULT_USD_TO_IDR_RATE,
  );
  const fixedTs = input.generatedAt ?? new Date().toISOString();

  // 2.0 Stress Report digest
  const stressReport = await buildPistableReportV2('stress-matrix', {
    latest: state.stressHistory[0] ?? null,
    historyCount: state.stressHistory.length,
    pegUsdMicro: PEG_USD_MICRO.toString(),
  });

  // 3.0 PoR Merkle root
  const porBundle = await buildReserveMerkleTree(
    state.reserves,
    supplyMicro,
    fixedTs,
  );

  // 4.0 Ledger head hash
  const ledgerBundle = await exportLedgerBundleV4(ledgerEntries);
  const ledgerHeadHash =
    ledgerEntries.length > 0
      ? ledgerEntries[ledgerEntries.length - 1].entryHash
      : ledgerBundle.genesisHash;

  // 5.0 Release Readiness bundle digest
  const releaseBundle = await buildReleaseBundleV5({
    state,
    ledgerEntries,
    rpcConfig,
    generatedAt: fixedTs,
  });

  // 6.0 Policy evaluation report digest
  const policyReport = await exportPolicyReportV6({
    policy: state.policy,
    state,
    simulationMode,
    aiDirectSigning,
    evaluatedAt: fixedTs,
  });

  // 7.0 Benchmark report deterministic digest (excludes wall-clock duration jitter)
  const benchmarkReport = await runBenchmarkSuite({ state, ledgerEntries });
  const benchmarkDigest = await computeSha256Hex(
    JSON.stringify(
      canonicalizeForJson({
        format: benchmarkReport.format,
        aiDirectSigning: benchmarkReport.aiDirectSigning,
        historyCount: state.benchmarkHistory.length,
        latestRunAt: state.benchmarkHistory[0]?.runAt ?? null,
        suites: benchmarkReport.benchmarks.map((b) => ({
          id: b.id,
          label: b.label,
          iterations: b.iterations,
        })),
      }),
    ),
  );

  // 8.0 Dual-value isolation report digest
  const dualMetrics = computeDualValueMetrics({
    circulatingSpiMicro: supplyMicro,
    verifiedReserveUsdMicro: totalReserve,
    usdToIdrRate: fxRate,
    scenario: state.dualValue,
  });
  const dualBundle = await exportDualValueBundleV8({
    metrics: dualMetrics,
    generatedAt: fixedTs,
  });

  // 9.0 Chaos Fault Lab report digest
  const chaosReport = await runChaosFaultLab({
    state,
    ledgerEntries,
    seed: input.chaosSeed,
  });

  // 10.0 Clearing & Atomic DvP supervisory evidence digest
  const clearingDvp = executeAtomicDvpBatch({
    balances: state.clearing.balances,
    instructions: createDefaultClearingInstructions(),
    usdToIdrRate: fxRate,
  });
  const clearingBundle = await exportClearingBundleV10({
    batchId: `CLR-BATCH-${String(state.clearing.nextBatchSeq).padStart(4, '0')}`,
    dvp: clearingDvp,
    currency: state.settings.currency,
    usdToIdrRate: fxRate,
    latestEpochSealHash: input.prevEpochSealHash,
    generatedAt: fixedTs,
  });

  // 11.0 Redacted ZK Solvency & Post-Quantum Hybrid Envelope digest (SIM-NON-LIVE)
  const zkPqBundle = await exportZkPqBundleV11({
    state,
    seed: input.chaosSeed,
    latestEpochSealHash: input.prevEpochSealHash,
    generatedAt: fixedTs,
  });

  // 12.0 Property-Based Invariant Prover evidence digest (SIM-NON-LIVE)
  const invariantBundle = await exportInvariantBundleV12({
    seed: input.chaosSeed,
    trialsPerProperty: 50,
    latestEpochSealHash: input.prevEpochSealHash,
    generatedAt: fixedTs,
  });

  // 13.0 Multi-Currency Sovereign FX & Rulepack Matrix digest (SIM-NON-LIVE)
  const globalRoutingBundle = await exportGlobalRoutingBundleV13({
    state,
    latestEpochSealHash: input.prevEpochSealHash,
    generatedAt: fixedTs,
  });

  return buildEpochSealFromDigests({
    epochIndex: input.epochIndex,
    prevEpochSealHash: input.prevEpochSealHash,
    chaosSeed: input.chaosSeed,
    generatedAt: fixedTs,
    digests: {
      v2_stress_report: {
        schemaFormat: 'pistable-report/2.0',
        digest: stressReport.sha256,
      },
      v3_por_merkle: {
        schemaFormat: 'pistable-por-bundle/3.0',
        digest: porBundle.merkleRoot,
      },
      v4_ledger_head: {
        schemaFormat: 'pistable-audit-ledger/4.0',
        digest: ledgerHeadHash,
      },
      v5_release_bundle: {
        schemaFormat: 'pistable-release-bundle/5.0',
        digest: releaseBundle.bundleDigest,
      },
      v6_policy_report: {
        schemaFormat: 'pistable-policy-report/6.0',
        digest: policyReport.reportDigest,
      },
      v7_benchmark_report: {
        schemaFormat: 'pistable-benchmark-report/7.0',
        digest: benchmarkDigest,
      },
      v8_dual_value_report: {
        schemaFormat: 'pistable-dual-value/8.0',
        digest: dualBundle.bundleDigest,
      },
      v9_chaos_drill: {
        schemaFormat: 'pistable-chaos-report/9.0',
        digest: chaosReport.reportDigest,
      },
      v10_clearing_bundle: {
        schemaFormat: 'pistable-clearing-bundle/10.0',
        digest: clearingBundle.bundleDigest,
      },
      v11_zk_pq_bundle: {
        schemaFormat: 'pistable-zk-pq-bundle/11.0',
        digest: zkPqBundle.bundleDigest,
      },
      v12_invariant_bundle: {
        schemaFormat: 'pistable-invariant-bundle/12.0',
        digest: invariantBundle.bundleDigest,
      },
      v13_global_routing_bundle: {
        schemaFormat: 'pistable-global-routing-bundle/13.0',
        digest: globalRoutingBundle.bundleDigest,
      },
    },
  });
}

/**
 * Interactive offline verifier for pistable-epoch-seal/9.0 bundles.
 * Validates Draft 2020-12 schema, recomputes leaf hashes & Merkle master root,
 * verifies optional parent epoch link, and pinpoints any tampered layer.
 */
export async function verifyEpochSealBundleV9(
  raw: unknown,
  options?: { expectedEpochIndex?: number; expectedPrevSealHash?: string },
): Promise<EpochVerificationResult> {
  const schemaCheck = validateBundleAgainstSchema(raw, 'pistable-epoch-seal/9.0');
  if (!schemaCheck.valid) {
    const first = schemaCheck.errors[0];
    return {
      valid: false,
      reason: `Schema error at ${first.path}: ${first.message}`,
      tamperedLayer: null,
      epochMismatch: first.path === '/epochIndex' || first.path === '/prevEpochSealHash',
    };
  }

  const bundle = raw as EpochSealBundleV9;

  if (
    options?.expectedEpochIndex !== undefined &&
    bundle.epochIndex !== options.expectedEpochIndex
  ) {
    return {
      valid: false,
      reason: `Epoch index mismatch: expected #${options.expectedEpochIndex}, received #${bundle.epochIndex}.`,
      tamperedLayer: null,
      epochMismatch: true,
    };
  }

  if (
    options?.expectedPrevSealHash !== undefined &&
    bundle.prevEpochSealHash !== options.expectedPrevSealHash
  ) {
    return {
      valid: false,
      reason: `Cross-epoch chain broken at epoch #${bundle.epochIndex}: prevEpochSealHash mismatch.`,
      tamperedLayer: null,
      epochMismatch: true,
    };
  }

  if (bundle.epochIndex === 0 && bundle.prevEpochSealHash !== GENESIS_EPOCH_PREV_HASH) {
    return {
      valid: false,
      reason: `Epoch #0 must anchor prevEpochSealHash to "${GENESIS_EPOCH_PREV_HASH}".`,
      tamperedLayer: null,
      epochMismatch: true,
    };
  }

  const leafHashes: string[] = [];
  for (const item of bundle.layers) {
    const recomputedLeaf = await computeEpochLayerLeafHash(
      item.layer,
      item.schemaFormat,
      item.digest,
    );
    if (recomputedLeaf !== item.leafHash) {
      return {
        valid: false,
        reason: `Tamper detected in layer "${item.layer}" (${item.schemaFormat}): leafHash mismatch.`,
        tamperedLayer: item.layer,
        epochMismatch: false,
      };
    }
    leafHashes.push(recomputedLeaf);
  }

  const recomputedRoot = await computeMerkleRootFromLeaves(leafHashes);
  if (recomputedRoot !== bundle.masterMerkleRoot) {
    return {
      valid: false,
      reason: `Master Merkle root mismatch at epoch #${bundle.epochIndex}.`,
      tamperedLayer: null,
      epochMismatch: false,
    };
  }

  const sealCore = canonicalizeForJson({
    format: bundle.format,
    aiDirectSigning: bundle.aiDirectSigning,
    pegUsdMicro: bundle.pegUsdMicro,
    epochIndex: bundle.epochIndex,
    prevEpochSealHash: bundle.prevEpochSealHash,
    chaosSeed: bundle.chaosSeed,
    masterMerkleRoot: bundle.masterMerkleRoot,
    layers: bundle.layers,
    generatedAt: bundle.generatedAt,
  });
  const recomputedSealHash = await computeSha256Hex(JSON.stringify(sealCore));
  if (recomputedSealHash !== bundle.sealHash) {
    return {
      valid: false,
      reason: `Epoch #${bundle.epochIndex} sealHash mismatch (metadata or digest altered).`,
      tamperedLayer: null,
      epochMismatch: true,
    };
  }

  return {
    valid: true,
    reason: `Epoch #${bundle.epochIndex} Merkle master root (${bundle.layers.length} layers) and sealHash verified.`,
    tamperedLayer: null,
    epochMismatch: false,
  };
}

export async function verifyEpochChain(
  seals: EpochSealBundleV9[],
): Promise<{ valid: boolean; brokenEpoch: number | null; reason: string }> {
  const ordered = [...seals].sort((a, b) => a.epochIndex - b.epochIndex);
  let expectedPrev = GENESIS_EPOCH_PREV_HASH;
  for (let i = 0; i < ordered.length; i += 1) {
    const seal = ordered[i];
    const check = await verifyEpochSealBundleV9(seal, {
      expectedEpochIndex: i,
      expectedPrevSealHash: expectedPrev,
    });
    if (!check.valid) {
      return {
        valid: false,
        brokenEpoch: seal.epochIndex,
        reason: check.reason,
      };
    }
    expectedPrev = seal.sealHash;
  }
  return {
    valid: true,
    brokenEpoch: null,
    reason: `All ${ordered.length} epoch seals verified from genesis.`,
  };
}
