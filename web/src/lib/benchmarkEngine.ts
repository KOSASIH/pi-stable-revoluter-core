import { computeDualValueMetrics, exportDualValueBundleV8 } from './dualValue';
import { runChaosFaultLab } from './chaosEngine';
import {
  computeMultilateralNetting,
  createDefaultClearingInstructions,
  executeAtomicDvpBatch,
  exportClearingBundleV10,
} from './clearingEngine';
import {
  exportZkPqBundleV11,
  generateZkSolvencyProof,
  verifyRedactedSolvencyProof,
} from './zkPqEngine';
import {
  diffAuditSnapshots,
  runInvariantProverSuite,
} from './invariantProver';
import {
  computeCorridorWaterfallRoute,
  exportGlobalRoutingBundleV13,
} from './globalRoutingEngine';
import { verifyLedgerChain, type LedgerEntry } from './ledgerChain';
import {
  MICRO_SCALE,
  computeTotalReserveUsdMicro,
  simulatePegAdjustment,
  toBigIntSafe,
} from './microMath';
import { validateBundleAgainstSchema } from '../schemas/bundleSchemas';
import type { ProtocolState } from '../types/protocol';

export interface BenchmarkMetric {
  id: string;
  label: string;
  iterations: number;
  durationMs: number;
  opsPerSec: number;
}

export interface BenchmarkReportV7 {
  format: 'pistable-benchmark-report/7.0';
  aiDirectSigning: false;
  runAt: string;
  totalDurationMs: number;
  benchmarks: BenchmarkMetric[];
}

function nowMs(): number {
  return typeof globalThis.performance?.now === 'function'
    ? globalThis.performance.now()
    : Date.now();
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Deterministic in-browser micro-benchmark suite covering BigInt peg math,
 * SHA-256 ledger verification, pistable-dual-value/8.0 schema validation,
 * and BigInt dual-value liquidity-gap calculations.
 */
export async function runBenchmarkSuite(input: {
  state: ProtocolState;
  ledgerEntries: LedgerEntry[];
}): Promise<BenchmarkReportV7> {
  const { state, ledgerEntries } = input;
  const runAt = new Date().toISOString();
  const benchmarks: BenchmarkMetric[] = [];
  const totalReserve = computeTotalReserveUsdMicro(state.reserves);
  const supplyMicro = toBigIntSafe(state.circulatingSupplyPiMicro);
  const marketPrice = toBigIntSafe(state.marketPriceUsdMicro);
  const fxRate = toBigIntSafe(state.settings.usdToIdrRate, 16_000n);

  // 1. BigInt Peg Adjustment Simulation
  {
    const iterations = 1_000;
    const t0 = nowMs();
    for (let i = 0; i < iterations; i += 1) {
      simulatePegAdjustment({
        currentSupplyPiMicro: supplyMicro,
        currentReserveUsdMicro: totalReserve,
        currentMarketPriceUsdMicro: marketPrice,
        demandShockBps: BigInt((i % 500) - 250),
        reserveShockUsdMicro: 0n,
        deadbandBps: BigInt(state.settings.deadbandBps),
        adjustmentFactorBps: BigInt(state.settings.adjustmentFactorBps),
      });
    }
    const elapsed = Math.max(0.05, nowMs() - t0);
    benchmarks.push({
      id: 'bigint_peg_sim',
      label: 'BigInt Peg Adjustment Math',
      iterations,
      durationMs: round2(elapsed),
      opsPerSec: Math.round((iterations / elapsed) * 1000),
    });
  }

  // 2. Dual-Value BigInt Liquidity-Gap Calculation (V8.0)
  {
    const iterations = 2_000;
    const t0 = nowMs();
    for (let i = 0; i < iterations; i += 1) {
      computeDualValueMetrics({
        circulatingSpiMicro: supplyMicro,
        verifiedReserveUsdMicro: totalReserve - BigInt(i) * MICRO_SCALE,
        usdToIdrRate: fxRate,
        scenario: state.dualValue,
      });
    }
    const elapsed = Math.max(0.05, nowMs() - t0);
    benchmarks.push({
      id: 'dual_value_liquidity_gap',
      label: 'Dual-Value BigInt Liquidity-Gap Math (V8.0)',
      iterations,
      durationMs: round2(elapsed),
      opsPerSec: Math.round((iterations / elapsed) * 1000),
    });
  }

  // 3. pistable-dual-value/8.0 JSON Schema Validation (V8.0)
  {
    const sampleMetrics = computeDualValueMetrics({
      circulatingSpiMicro: supplyMicro,
      verifiedReserveUsdMicro: totalReserve,
      usdToIdrRate: fxRate,
      scenario: state.dualValue,
    });
    const sampleBundle = await exportDualValueBundleV8({
      metrics: sampleMetrics,
      generatedAt: runAt,
    });
    const iterations = 1_000;
    const t0 = nowMs();
    for (let i = 0; i < iterations; i += 1) {
      validateBundleAgainstSchema(sampleBundle, 'pistable-dual-value/8.0');
    }
    const elapsed = Math.max(0.05, nowMs() - t0);
    benchmarks.push({
      id: 'dual_value_schema_validate',
      label: 'Schema Validation: pistable-dual-value/8.0',
      iterations,
      durationMs: round2(elapsed),
      opsPerSec: Math.round((iterations / elapsed) * 1000),
    });
  }

  // 4. SHA-256 Ledger Chain Verification
  {
    const iterations = 10;
    const t0 = nowMs();
    for (let i = 0; i < iterations; i += 1) {
      await verifyLedgerChain(ledgerEntries);
    }
    const elapsed = Math.max(0.05, nowMs() - t0);
    benchmarks.push({
      id: 'ledger_sha256_verify',
      label: `SHA-256 Ledger Chain Verify (${ledgerEntries.length} entries)`,
      iterations,
      durationMs: round2(elapsed),
      opsPerSec: Math.round((iterations / elapsed) * 1000),
    });
  }

  // 5. pistable-epoch-seal/9.0 Schema Validation (V9.0)
  {
    const dummyHash = '0'.repeat(64);
    const sampleEpochSeal = {
      format: 'pistable-epoch-seal/9.0',
      aiDirectSigning: false,
      pegUsdMicro: '314159000000',
      epochIndex: 0,
      prevEpochSealHash: 'genesis',
      chaosSeed: 314159,
      masterMerkleRoot: dummyHash,
      sealHash: dummyHash,
      generatedAt: runAt,
      layers: [
        {
          layer: 'v9_chaos_drill',
          schemaFormat: 'pistable-chaos-report/9.0',
          digest: dummyHash,
          leafHash: dummyHash,
        },
      ],
    };
    const iterations = 1_000;
    const t0 = nowMs();
    for (let i = 0; i < iterations; i += 1) {
      validateBundleAgainstSchema(sampleEpochSeal, 'pistable-epoch-seal/9.0');
    }
    const elapsed = Math.max(0.05, nowMs() - t0);
    benchmarks.push({
      id: 'epoch_seal_schema_validate',
      label: 'Schema Validation: pistable-epoch-seal/9.0',
      iterations,
      durationMs: round2(elapsed),
      opsPerSec: Math.round((iterations / elapsed) * 1000),
    });
  }

  // 6. Deterministic Chaos Fault Lab Suite (V9.0)
  {
    const iterations = 5;
    const t0 = nowMs();
    for (let i = 0; i < iterations; i += 1) {
      await runChaosFaultLab({ state, ledgerEntries, seed: 314159 + i });
    }
    const elapsed = Math.max(0.05, nowMs() - t0);
    benchmarks.push({
      id: 'chaos_fault_lab_suite',
      label: 'Chaos Fault Lab 5-Scenario Drill (V9.0)',
      iterations,
      durationMs: round2(elapsed),
      opsPerSec: Math.round((iterations / elapsed) * 1000),
    });
  }

  // 7. Multilateral Netting Zero-Sum Engine (V10.0)
  {
    const instructions = createDefaultClearingInstructions();
    const iterations = 2_000;
    const t0 = nowMs();
    for (let i = 0; i < iterations; i += 1) {
      computeMultilateralNetting(instructions, fxRate);
    }
    const elapsed = Math.max(0.05, nowMs() - t0);
    benchmarks.push({
      id: 'multilateral_netting_bigint',
      label: 'Multilateral Netting Zero-Sum Math (V10.0)',
      iterations,
      durationMs: round2(elapsed),
      opsPerSec: Math.round((iterations / elapsed) * 1000),
    });
  }

  // 8. pistable-clearing-bundle/10.0 Schema Validation (V10.0)
  {
    const dvp = executeAtomicDvpBatch({
      balances: state.clearing.balances,
      instructions: createDefaultClearingInstructions(),
      usdToIdrRate: fxRate,
    });
    const sampleClearing = await exportClearingBundleV10({
      batchId: 'CLR-BENCH-0001',
      dvp,
      currency: state.settings.currency,
      usdToIdrRate: fxRate,
      latestEpochSealHash: 'genesis',
      generatedAt: runAt,
    });
    const iterations = 1_000;
    const t0 = nowMs();
    for (let i = 0; i < iterations; i += 1) {
      validateBundleAgainstSchema(
        sampleClearing,
        'pistable-clearing-bundle/10.0',
      );
    }
    const elapsed = Math.max(0.05, nowMs() - t0);
    benchmarks.push({
      id: 'clearing_bundle_schema_validate',
      label: 'Schema Validation: pistable-clearing-bundle/10.0',
      iterations,
      durationMs: round2(elapsed),
      opsPerSec: Math.round((iterations / elapsed) * 1000),
    });
  }

  // 9. ZK Solvency Commitment Batch Verification (V11.0, SIM-NON-LIVE)
  {
    const { publicProof, witnesses } = await generateZkSolvencyProof({
      state,
      seed: 314159,
    });
    const iterations = 10;
    const t0 = nowMs();
    for (let i = 0; i < iterations; i += 1) {
      await verifyRedactedSolvencyProof(publicProof, witnesses);
    }
    const elapsed = Math.max(0.05, nowMs() - t0);
    benchmarks.push({
      id: 'zk_commitment_batch_verify',
      label: 'ZK Commitment Batch Verify (V11.0 SIM-NON-LIVE)',
      iterations,
      durationMs: round2(elapsed),
      opsPerSec: Math.round((iterations / elapsed) * 1000),
    });
  }

  // 10. pistable-zk-pq-bundle/11.0 Schema Validation (V11.0)
  {
    const sampleZkPq = await exportZkPqBundleV11({
      state,
      seed: 314159,
      latestEpochSealHash: 'genesis',
      generatedAt: runAt,
    });
    const iterations = 1_000;
    const t0 = nowMs();
    for (let i = 0; i < iterations; i += 1) {
      validateBundleAgainstSchema(sampleZkPq, 'pistable-zk-pq-bundle/11.0');
    }
    const elapsed = Math.max(0.05, nowMs() - t0);
    benchmarks.push({
      id: 'zk_pq_bundle_schema_validate',
      label: 'Schema Validation: pistable-zk-pq-bundle/11.0',
      iterations,
      durationMs: round2(elapsed),
      opsPerSec: Math.round((iterations / elapsed) * 1000),
    });
  }

  // 11. Property-Based Invariant Prover Trials (V12.0, SIM-NON-LIVE)
  {
    const iterations = 1;
    const t0 = nowMs();
    await runInvariantProverSuite({ seed: 314159, trialsPerProperty: 100 });
    const elapsed = Math.max(0.05, nowMs() - t0);
    benchmarks.push({
      id: 'invariant_prover_trials',
      label: 'Property-Based Invariant Prover (6×100 trials, V12/V13)',
      iterations,
      durationMs: round2(elapsed),
      opsPerSec: Math.round((iterations / elapsed) * 1000),
    });
  }

  // 12. Air-Gapped Snapshot Diffing (V12.0, SIM-NON-LIVE)
  {
    const snapA = { schemaVersion: '12.0', pegUsdMicro: '314159000000', epochSeals: [{ epochIndex: 0 }] };
    const snapB = { schemaVersion: '12.0', pegUsdMicro: '314159000000', epochSeals: [{ epochIndex: 0 }, { epochIndex: 1 }] };
    const iterations = 25;
    const t0 = nowMs();
    for (let i = 0; i < iterations; i += 1) {
      await diffAuditSnapshots(snapA, snapB);
    }
    const elapsed = Math.max(0.05, nowMs() - t0);
    benchmarks.push({
      id: 'airgap_snapshot_diff',
      label: 'Air-Gapped Structural Snapshot Diff (V12.0)',
      iterations,
      durationMs: round2(elapsed),
      opsPerSec: Math.round((iterations / elapsed) * 1000),
    });
  }

  // 13. Multi-Corridor Waterfall Routing (V13.0, SIM-NON-LIVE)
  {
    const iterations = 1_500;
    const t0 = nowMs();
    for (let i = 0; i < iterations; i += 1) {
      computeCorridorWaterfallRoute({
        requestedUsdMicro: BigInt(100_000_000 + i * 1_000) * MICRO_SCALE,
        targetCurrency: i % 2 === 0 ? 'IDR' : 'EUR',
      });
    }
    const elapsed = Math.max(0.05, nowMs() - t0);
    benchmarks.push({
      id: 'global_waterfall_routing',
      label: 'Multi-Corridor Waterfall Routing (USD/IDR/EUR/SGD, V13.0)',
      iterations,
      durationMs: round2(elapsed),
      opsPerSec: Math.round((iterations / elapsed) * 1000),
    });
  }

  // 14. pistable-global-routing-bundle/13.0 Schema Validation (V13.0)
  {
    const sampleRouting = await exportGlobalRoutingBundleV13({
      state,
      latestEpochSealHash: 'genesis',
      generatedAt: runAt,
    });
    const iterations = 1_000;
    const t0 = nowMs();
    for (let i = 0; i < iterations; i += 1) {
      validateBundleAgainstSchema(
        sampleRouting,
        'pistable-global-routing-bundle/13.0',
      );
    }
    const elapsed = Math.max(0.05, nowMs() - t0);
    benchmarks.push({
      id: 'global_routing_schema_validate',
      label: 'Schema Validation: pistable-global-routing-bundle/13.0',
      iterations,
      durationMs: round2(elapsed),
      opsPerSec: Math.round((iterations / elapsed) * 1000),
    });
  }

  const totalDurationMs = round2(
    benchmarks.reduce((acc, b) => acc + b.durationMs, 0),
  );

  return {
    format: 'pistable-benchmark-report/7.0',
    aiDirectSigning: false,
    runAt,
    totalDurationMs,
    benchmarks,
  };
}
