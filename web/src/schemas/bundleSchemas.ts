export type SchemaFormatId =
  | 'pistable-report/2.0'
  | 'pistable-por-bundle/3.0'
  | 'pistable-audit-ledger/4.0'
  | 'pistable-release-bundle/5.0'
  | 'pistable-policy/6.0'
  | 'pistable-policy-report/6.0'
  | 'pistable-benchmark-report/7.0'
  | 'pistable-dual-value/8.0'
  | 'pistable-chaos-report/9.0'
  | 'pistable-epoch-seal/9.0'
  | 'pistable-clearing-bundle/10.0'
  | 'pistable-zk-pq-bundle/11.0'
  | 'pistable-invariant-bundle/12.0'
  | 'pistable-global-routing-bundle/13.0';

export interface JsonSchemaNode {
  $schema?: string;
  $id?: string;
  title?: string;
  type?:
    | 'object'
    | 'array'
    | 'string'
    | 'number'
    | 'integer'
    | 'boolean'
    | 'null';
  const?: unknown;
  enum?: readonly unknown[];
  pattern?: string;
  minLength?: number;
  minimum?: number;
  maximum?: number;
  required?: readonly string[];
  properties?: Record<string, JsonSchemaNode>;
  additionalProperties?: boolean;
  items?: JsonSchemaNode;
}

export interface SchemaValidationError {
  path: string;
  message: string;
}

export interface SchemaValidationResult {
  valid: boolean;
  format: string | null;
  errors: SchemaValidationError[];
}

const DRAFT_2020_12 = 'https://json-schema.org/draft/2020-12/schema';

export const BUNDLE_SCHEMAS: Record<SchemaFormatId, JsonSchemaNode> = {
  'pistable-report/2.0': {
    $schema: DRAFT_2020_12,
    $id: 'pistable-report/2.0',
    title: 'PiStable V2.0 Stress/Audit Report',
    type: 'object',
    required: ['format', 'aiDirectSigning', 'sha256', 'payload'],
    properties: {
      format: { type: 'string', const: 'pistable-report/2.0' },
      aiDirectSigning: { type: 'boolean', const: false },
      sha256: { type: 'string', minLength: 8 },
      payload: { type: 'object' },
    },
  },
  'pistable-por-bundle/3.0': {
    $schema: DRAFT_2020_12,
    $id: 'pistable-por-bundle/3.0',
    title: 'PiStable V3.0 Proof-of-Reserve Merkle Bundle',
    type: 'object',
    required: [
      'format',
      'aiDirectSigning',
      'pegUsdMicro',
      'coverageRatioBps',
      'merkleRoot',
      'leaves',
      'payloadSha256',
    ],
    properties: {
      format: { type: 'string', const: 'pistable-por-bundle/3.0' },
      aiDirectSigning: { type: 'boolean', const: false },
      pegUsdMicro: { type: 'string', pattern: '^\\d+$' },
      coverageRatioBps: { type: 'string', pattern: '^\\d+$' },
      merkleRoot: { type: 'string', minLength: 8 },
      leaves: { type: 'array', items: { type: 'object' } },
      payloadSha256: { type: 'string', minLength: 8 },
    },
  },
  'pistable-audit-ledger/4.0': {
    $schema: DRAFT_2020_12,
    $id: 'pistable-audit-ledger/4.0',
    title: 'PiStable V4.0 Double-Entry Reconciliation Ledger Bundle',
    type: 'object',
    required: [
      'format',
      'aiDirectSigning',
      'pegUsdMicro',
      'genesisHash',
      'entryCount',
      'totalDebitsMicro',
      'totalCreditsMicro',
      'trialBalanceDiffMicro',
      'entries',
      'payloadSha256',
    ],
    properties: {
      format: { type: 'string', const: 'pistable-audit-ledger/4.0' },
      aiDirectSigning: { type: 'boolean', const: false },
      pegUsdMicro: { type: 'string', pattern: '^\\d+$' },
      genesisHash: { type: 'string', minLength: 8 },
      entryCount: { type: 'integer', minimum: 0 },
      totalDebitsMicro: { type: 'string', pattern: '^[+-]?\\d+$' },
      totalCreditsMicro: { type: 'string', pattern: '^[+-]?\\d+$' },
      trialBalanceDiffMicro: { type: 'string', const: '0' },
      entries: { type: 'array', items: { type: 'object' } },
      payloadSha256: { type: 'string', minLength: 8 },
    },
  },
  'pistable-release-bundle/5.0': {
    $schema: DRAFT_2020_12,
    $id: 'pistable-release-bundle/5.0',
    title: 'PiStable V5.0 Release Attestation Bundle',
    type: 'object',
    required: [
      'format',
      'schemaVersion',
      'aiDirectSigning',
      'pegUsdMicro',
      'abiManifestSha256',
      'porMerkleRoot',
      'ledgerHeadHash',
      'gateReport',
      'bundleDigest',
    ],
    properties: {
      format: { type: 'string', const: 'pistable-release-bundle/5.0' },
      schemaVersion: { type: 'string', const: '5.0' },
      aiDirectSigning: { type: 'boolean', const: false },
      pegUsdMicro: { type: 'string', pattern: '^\\d+$' },
      abiManifestSha256: { type: 'string', minLength: 8 },
      porMerkleRoot: { type: 'string', minLength: 8 },
      ledgerHeadHash: { type: 'string', minLength: 8 },
      gateReport: { type: 'object' },
      bundleDigest: { type: 'string', minLength: 8 },
    },
  },
  'pistable-policy/6.0': {
    $schema: DRAFT_2020_12,
    $id: 'pistable-policy/6.0',
    title: 'PiStable V6.0 Declarative Policy Ruleset',
    type: 'object',
    required: [
      'format',
      'maxSingleAssetConcentrationBps',
      'minCollateralRatioBps',
      'maxBridgeOutflowPerLanePiMicro',
      'minGovernanceQuorumBps',
      'minTimelockSeconds',
      'requireSandboxWhenSigningDisabled',
    ],
    properties: {
      format: { type: 'string', const: 'pistable-policy/6.0' },
      maxSingleAssetConcentrationBps: { type: 'integer', minimum: 1, maximum: 10000 },
      minCollateralRatioBps: { type: 'string', pattern: '^\\d+$' },
      maxBridgeOutflowPerLanePiMicro: { type: 'string', pattern: '^\\d+$' },
      minGovernanceQuorumBps: { type: 'integer', minimum: 1, maximum: 10000 },
      minTimelockSeconds: { type: 'integer', minimum: 0 },
      requireSandboxWhenSigningDisabled: { type: 'boolean' },
    },
  },
  'pistable-policy-report/6.0': {
    $schema: DRAFT_2020_12,
    $id: 'pistable-policy-report/6.0',
    title: 'PiStable V6.0 Policy Evaluation Report',
    type: 'object',
    required: ['format', 'aiDirectSigning', 'policy', 'evaluation', 'reportDigest'],
    properties: {
      format: { type: 'string', const: 'pistable-policy-report/6.0' },
      aiDirectSigning: { type: 'boolean', const: false },
      policy: { type: 'object' },
      evaluation: { type: 'object' },
      reportDigest: { type: 'string', minLength: 8 },
    },
  },
  'pistable-benchmark-report/7.0': {
    $schema: DRAFT_2020_12,
    $id: 'pistable-benchmark-report/7.0',
    title: 'PiStable V7.0 Performance Benchmark Report',
    type: 'object',
    required: ['format', 'aiDirectSigning', 'runAt', 'totalDurationMs', 'benchmarks'],
    properties: {
      format: { type: 'string', const: 'pistable-benchmark-report/7.0' },
      aiDirectSigning: { type: 'boolean', const: false },
      runAt: { type: 'string', minLength: 10 },
      totalDurationMs: { type: 'number', minimum: 0 },
      benchmarks: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'label', 'iterations', 'durationMs', 'opsPerSec'],
          properties: {
            id: { type: 'string', minLength: 1 },
            label: { type: 'string', minLength: 1 },
            iterations: { type: 'integer', minimum: 1 },
            durationMs: { type: 'number', minimum: 0 },
            opsPerSec: { type: 'number', minimum: 0 },
          },
        },
      },
    },
  },
  'pistable-dual-value/8.0': {
    $schema: DRAFT_2020_12,
    $id: 'pistable-dual-value/8.0',
    title: 'PiStable V8.0 Dual-Value Isolation & Arbitrage Gap Report',
    type: 'object',
    required: [
      'format',
      'aiDirectSigning',
      'spiPegUsdMicro',
      'spiPegIdrMicro',
      'usdToIdrRate',
      'circulatingSpiMicro',
      'marketMpiUsdMicro',
      'verifiedReserveUsdMicro',
      'liquidReserveUsdMicro',
      'redemptionDemandSpiMicro',
      'liabilityUsdMicro',
      'liquidityGapUsdMicro',
      'liquidityGapIdrMicro',
      'coverageRatioBps',
      'throttleStatus',
      'generatedAt',
      'bundleDigest',
    ],
    properties: {
      format: { type: 'string', const: 'pistable-dual-value/8.0' },
      aiDirectSigning: { type: 'boolean', const: false },
      spiPegUsdMicro: { type: 'string', const: '314159000000' },
      spiPegIdrMicro: { type: 'string', pattern: '^\\d+$' },
      usdToIdrRate: { type: 'string', pattern: '^\\d+$' },
      circulatingSpiMicro: { type: 'string', pattern: '^\\d+$' },
      marketMpiUsdMicro: { type: 'string', pattern: '^\\d+$' },
      verifiedReserveUsdMicro: { type: 'string', pattern: '^\\d+$' },
      liquidReserveUsdMicro: { type: 'string', pattern: '^\\d+$' },
      redemptionDemandSpiMicro: { type: 'string', pattern: '^\\d+$' },
      liabilityUsdMicro: { type: 'string', pattern: '^\\d+$' },
      liquidityGapUsdMicro: { type: 'string', pattern: '^\\d+$' },
      liquidityGapIdrMicro: { type: 'string', pattern: '^\\d+$' },
      coverageRatioBps: { type: 'string', pattern: '^\\d+$' },
      spreadMultipleMicro: { type: 'string', pattern: '^\\d+$' },
      throttleStatus: { type: 'string', enum: ['OPEN', 'THROTTLED', 'RINGFENCED'] },
      generatedAt: { type: 'string', minLength: 10 },
      bundleDigest: { type: 'string', minLength: 8 },
    },
  },
  'pistable-chaos-report/9.0': {
    $schema: DRAFT_2020_12,
    $id: 'pistable-chaos-report/9.0',
    title: 'PiStable V9.0 Deterministic Chaos & Adversarial Fault Report',
    type: 'object',
    required: [
      'format',
      'aiDirectSigning',
      'seed',
      'pegUsdMicro',
      'scenarioCount',
      'containedCount',
      'breachedCount',
      'results',
      'reportDigest',
    ],
    properties: {
      format: { type: 'string', const: 'pistable-chaos-report/9.0' },
      aiDirectSigning: { type: 'boolean', const: false },
      seed: { type: 'integer', minimum: 0 },
      pegUsdMicro: { type: 'string', const: '314159000000' },
      scenarioCount: { type: 'integer', minimum: 1 },
      containedCount: { type: 'integer', minimum: 0 },
      breachedCount: { type: 'integer', minimum: 0 },
      results: {
        type: 'array',
        items: {
          type: 'object',
          required: ['id', 'seedUsed', 'verdict', 'invariantTriggered', 'traceHash'],
          properties: {
            id: { type: 'string', minLength: 1 },
            seedUsed: { type: 'integer', minimum: 0 },
            verdict: { type: 'string', enum: ['CONTAINED', 'BREACHED'] },
            invariantTriggered: { type: 'string', minLength: 1 },
            traceHash: { type: 'string', minLength: 8 },
          },
        },
      },
      reportDigest: { type: 'string', minLength: 8 },
    },
  },
  'pistable-epoch-seal/9.0': {
    $schema: DRAFT_2020_12,
    $id: 'pistable-epoch-seal/9.0',
    title: 'PiStable V9.0 Multi-Epoch Cryptographic Audit Seal',
    type: 'object',
    required: [
      'format',
      'aiDirectSigning',
      'pegUsdMicro',
      'epochIndex',
      'prevEpochSealHash',
      'chaosSeed',
      'layers',
      'masterMerkleRoot',
      'sealHash',
      'generatedAt',
    ],
    properties: {
      format: { type: 'string', const: 'pistable-epoch-seal/9.0' },
      aiDirectSigning: { type: 'boolean', const: false },
      pegUsdMicro: { type: 'string', const: '314159000000' },
      epochIndex: { type: 'integer', minimum: 0 },
      prevEpochSealHash: { type: 'string', minLength: 7 },
      chaosSeed: { type: 'integer', minimum: 0 },
      masterMerkleRoot: { type: 'string', minLength: 8 },
      sealHash: { type: 'string', minLength: 8 },
      generatedAt: { type: 'string', minLength: 10 },
      layers: {
        type: 'array',
        items: {
          type: 'object',
          required: ['layer', 'schemaFormat', 'digest', 'leafHash'],
          properties: {
            layer: {
              type: 'string',
              enum: [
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
              ],
            },
            schemaFormat: { type: 'string', minLength: 1 },
            digest: { type: 'string', minLength: 8 },
            leafHash: { type: 'string', minLength: 8 },
          },
        },
      },
    },
  },
  'pistable-clearing-bundle/10.0': {
    $schema: DRAFT_2020_12,
    $id: 'pistable-clearing-bundle/10.0',
    title: 'PiStable V10.0 Supervisory Clearing & Atomic DvP Evidence Pack',
    type: 'object',
    required: [
      'format',
      'aiDirectSigning',
      'settlementEnv',
      'pegUsdMicro',
      'usdToIdrRate',
      'batchId',
      'jurisdictionTags',
      'latestEpochSealHash',
      'dvpStatus',
      'dvpReason',
      'nettingSummary',
      'iso20022Messages',
      'generatedAt',
      'bundleDigest',
    ],
    properties: {
      format: { type: 'string', const: 'pistable-clearing-bundle/10.0' },
      aiDirectSigning: { type: 'boolean', const: false },
      settlementEnv: { type: 'string', const: 'SIM-NON-LIVE' },
      pegUsdMicro: { type: 'string', const: '314159000000' },
      usdToIdrRate: { type: 'string', pattern: '^\\d+$' },
      batchId: { type: 'string', minLength: 1 },
      jurisdictionTags: {
        type: 'array',
        items: { type: 'string', minLength: 1 },
      },
      latestEpochSealHash: { type: 'string', minLength: 7 },
      dvpStatus: { type: 'string', enum: ['SETTLED', 'ROLLED_BACK'] },
      dvpReason: { type: 'string', minLength: 1 },
      nettingSummary: {
        type: 'object',
        required: [
          'grossInstructionCount',
          'grossVolumeSpiMicro',
          'grossVolumeUsdMicro',
          'netLiquidityRequiredUsdMicro',
          'liquiditySavingsBps',
          'netSumSpiMicro',
          'netSumUsdMicro',
          'zeroSumVerified',
          'positions',
        ],
        properties: {
          grossInstructionCount: { type: 'integer', minimum: 0 },
          grossVolumeSpiMicro: { type: 'string', pattern: '^\\d+$' },
          grossVolumeUsdMicro: { type: 'string', pattern: '^\\d+$' },
          netLiquidityRequiredUsdMicro: { type: 'string', pattern: '^\\d+$' },
          liquiditySavingsBps: { type: 'string', pattern: '^\\d+$' },
          netSumSpiMicro: { type: 'string', const: '0' },
          netSumUsdMicro: { type: 'string', const: '0' },
          zeroSumVerified: { type: 'boolean', const: true },
          positions: { type: 'array', items: { type: 'object' } },
        },
      },
      iso20022Messages: {
        type: 'array',
        items: {
          type: 'object',
          required: [
            'msgType',
            'msgId',
            'settlementEnv',
            'currency',
            'messageHash',
          ],
          properties: {
            msgType: {
              type: 'string',
              enum: ['pacs.008', 'pacs.009', 'camt.053'],
            },
            msgId: { type: 'string', minLength: 1 },
            settlementEnv: { type: 'string', const: 'SIM-NON-LIVE' },
            currency: { type: 'string', enum: ['USD', 'IDR'] },
            messageHash: { type: 'string', minLength: 8 },
          },
        },
      },
      generatedAt: { type: 'string', minLength: 10 },
      bundleDigest: { type: 'string', minLength: 8 },
    },
  },
  'pistable-zk-pq-bundle/11.0': {
    $schema: DRAFT_2020_12,
    $id: 'pistable-zk-pq-bundle/11.0',
    title: 'PiStable V11.0 ZK Solvency & Post-Quantum Hybrid Envelope Pack',
    type: 'object',
    required: [
      'format',
      'cryptoMode',
      'environmentLabel',
      'aiDirectSigning',
      'pegUsdMicro',
      'usdToIdrRate',
      'latestEpochSealHash',
      'zkProof',
      'pqEnvelope',
      'generatedAt',
      'bundleDigest',
    ],
    properties: {
      format: { type: 'string', const: 'pistable-zk-pq-bundle/11.0' },
      cryptoMode: { type: 'string', const: 'SIM-NON-LIVE' },
      environmentLabel: { type: 'string', const: 'SIMULATION / SANDBOX' },
      aiDirectSigning: { type: 'boolean', const: false },
      pegUsdMicro: { type: 'string', const: '314159000000' },
      usdToIdrRate: { type: 'string', pattern: '^\\d+$' },
      latestEpochSealHash: { type: 'string', minLength: 7 },
      zkProof: {
        type: 'object',
        required: [
          'cryptoMode',
          'environmentLabel',
          'aiDirectSigning',
          'pegUsdMicro',
          'seed',
          'totalVerifiedReserveMicro',
          'totalLiabilityMicro',
          'coverageRatioBps',
          'solvent',
          'allNonNegative',
          'redactedCount',
          'commitments',
          'commitmentMerkleRoot',
          'proofDigest',
        ],
        properties: {
          cryptoMode: { type: 'string', const: 'SIM-NON-LIVE' },
          environmentLabel: { type: 'string', const: 'SIMULATION / SANDBOX' },
          aiDirectSigning: { type: 'boolean', const: false },
          pegUsdMicro: { type: 'string', const: '314159000000' },
          seed: { type: 'integer', minimum: 0 },
          totalVerifiedReserveMicro: { type: 'string', pattern: '^\\d+$' },
          totalLiabilityMicro: { type: 'string', pattern: '^\\d+$' },
          coverageRatioBps: { type: 'string', pattern: '^\\d+$' },
          solvent: { type: 'boolean' },
          allNonNegative: { type: 'boolean' },
          redactedCount: { type: 'integer', minimum: 0 },
          commitments: {
            type: 'array',
            items: {
              type: 'object',
              required: [
                'refId',
                'bucketType',
                'label',
                'commitment',
                'nonNegativeProven',
              ],
              properties: {
                refId: { type: 'string', minLength: 1 },
                bucketType: { type: 'string', enum: ['liability', 'reserve'] },
                label: { type: 'string', minLength: 1 },
                commitment: { type: 'string', minLength: 8 },
                nonNegativeProven: { type: 'boolean' },
              },
            },
          },
          commitmentMerkleRoot: { type: 'string', minLength: 8 },
          proofDigest: { type: 'string', minLength: 8 },
        },
      },
      pqEnvelope: {
        type: 'object',
        required: [
          'cryptoMode',
          'environmentLabel',
          'aiDirectSigning',
          'keyEpochId',
          'agilityPolicy',
          'payloadSha256',
          'legs',
          'envelopeDigest',
          'createdAt',
        ],
        properties: {
          cryptoMode: { type: 'string', const: 'SIM-NON-LIVE' },
          environmentLabel: { type: 'string', const: 'SIMULATION / SANDBOX' },
          aiDirectSigning: { type: 'boolean', const: false },
          keyEpochId: { type: 'string', minLength: 1 },
          agilityPolicy: { type: 'string', const: 'REQUIRE_BOTH_LEGS' },
          payloadSha256: { type: 'string', minLength: 8 },
          legs: {
            type: 'array',
            items: {
              type: 'object',
              required: [
                'algorithm',
                'legType',
                'keyId',
                'signatureSimHex',
                'status',
              ],
              properties: {
                algorithm: { type: 'string', enum: ['Ed25519', 'ML-DSA-65'] },
                legType: {
                  type: 'string',
                  enum: ['classical', 'post_quantum_lattice'],
                },
                keyId: { type: 'string', minLength: 1 },
                signatureSimHex: { type: 'string', minLength: 8 },
                status: { type: 'string', const: 'SIM_SIGNED' },
              },
            },
          },
          envelopeDigest: { type: 'string', minLength: 8 },
          createdAt: { type: 'string', minLength: 10 },
        },
      },
      generatedAt: { type: 'string', minLength: 10 },
      bundleDigest: { type: 'string', minLength: 8 },
    },
  },
  'pistable-invariant-bundle/12.0': {
    $schema: DRAFT_2020_12,
    $id: 'pistable-invariant-bundle/12.0',
    title: 'PiStable V12.0 Property-Based Invariant Prover Evidence Pack',
    type: 'object',
    required: [
      'format',
      'verificationMode',
      'environmentLabel',
      'aiDirectSigning',
      'pegUsdMicro',
      'latestEpochSealHash',
      'proverReport',
      'generatedAt',
      'bundleDigest',
    ],
    properties: {
      format: { type: 'string', const: 'pistable-invariant-bundle/12.0' },
      verificationMode: { type: 'string', const: 'SIM-NON-LIVE' },
      environmentLabel: { type: 'string', const: 'SIMULATION / SANDBOX' },
      aiDirectSigning: { type: 'boolean', const: false },
      pegUsdMicro: { type: 'string', const: '314159000000' },
      latestEpochSealHash: { type: 'string', minLength: 7 },
      proverReport: {
        type: 'object',
        required: [
          'verificationMode',
          'environmentLabel',
          'aiDirectSigning',
          'pegUsdMicro',
          'seed',
          'trialsPerProperty',
          'totalProperties',
          'passedCount',
          'failedCount',
          'overallStatus',
          'properties',
          'reportDigest',
        ],
        properties: {
          verificationMode: { type: 'string', const: 'SIM-NON-LIVE' },
          environmentLabel: { type: 'string', const: 'SIMULATION / SANDBOX' },
          aiDirectSigning: { type: 'boolean', const: false },
          pegUsdMicro: { type: 'string', const: '314159000000' },
          seed: { type: 'integer', minimum: 0 },
          trialsPerProperty: { type: 'integer', minimum: 1 },
          totalProperties: { type: 'integer', minimum: 1 },
          passedCount: { type: 'integer', minimum: 0 },
          failedCount: { type: 'integer', minimum: 0 },
          overallStatus: { type: 'string', enum: ['PASS', 'FAIL'] },
          properties: {
            type: 'array',
            items: {
              type: 'object',
              required: ['id', 'label', 'trialsExecuted', 'status'],
              properties: {
                id: {
                  type: 'string',
                  enum: [
                    'PEG_CONVERSION_ROUNDTRIP',
                    'BRIDGE_GLOBAL_CONSERVATION',
                    'LEDGER_ZERO_DRIFT_BALANCE',
                    'NETTING_ZERO_SUM_CLOSURE',
                    'DUAL_VALUE_RINGFENCE_SAFETY',
                    'CORRIDOR_WATERFALL_CONSERVATION',
                  ],
                },
                label: { type: 'string', minLength: 1 },
                trialsExecuted: { type: 'integer', minimum: 1 },
                status: { type: 'string', enum: ['PASS', 'FAIL'] },
              },
            },
          },
          reportDigest: { type: 'string', minLength: 8 },
        },
      },
      generatedAt: { type: 'string', minLength: 10 },
      bundleDigest: { type: 'string', minLength: 8 },
    },
  },
  'pistable-global-routing-bundle/13.0': {
    $schema: DRAFT_2020_12,
    $id: 'pistable-global-routing-bundle/13.0',
    title: 'PiStable V13.0 Multi-Currency Sovereign FX & Rulepack Matrix Pack',
    type: 'object',
    required: [
      'format',
      'settlementEnv',
      'environmentLabel',
      'aiDirectSigning',
      'pegUsdMicro',
      'usdToIdrRate',
      'latestEpochSealHash',
      'waterfallRoute',
      'quoteLock',
      'jurisdictionMatrix',
      'generatedAt',
      'bundleDigest',
    ],
    properties: {
      format: { type: 'string', const: 'pistable-global-routing-bundle/13.0' },
      settlementEnv: { type: 'string', const: 'SIM-NON-LIVE' },
      environmentLabel: { type: 'string', const: 'SIMULATION / SANDBOX' },
      aiDirectSigning: { type: 'boolean', const: false },
      pegUsdMicro: { type: 'string', const: '314159000000' },
      usdToIdrRate: { type: 'string', pattern: '^\\d+$' },
      latestEpochSealHash: { type: 'string', minLength: 7 },
      waterfallRoute: {
        type: 'object',
        required: [
          'settlementEnv',
          'targetCurrency',
          'fxRatePerUsdMicro',
          'requestedUsdMicro',
          'requestedTargetMicro',
          'totalAllocatedUsdMicro',
          'totalAllocatedTargetMicro',
          'unallocatedGapUsdMicro',
          'unallocatedGapTargetMicro',
          'totalFeeUsdMicro',
          'blendedFeeBps',
          'conservationVerified',
          'allocations',
        ],
        properties: {
          settlementEnv: { type: 'string', const: 'SIM-NON-LIVE' },
          targetCurrency: { type: 'string', enum: ['USD', 'IDR', 'EUR', 'SGD'] },
          fxRatePerUsdMicro: { type: 'string', pattern: '^\\d+$' },
          requestedUsdMicro: { type: 'string', pattern: '^\\d+$' },
          totalAllocatedUsdMicro: { type: 'string', pattern: '^\\d+$' },
          unallocatedGapUsdMicro: { type: 'string', pattern: '^\\d+$' },
          conservationVerified: { type: 'boolean', const: true },
          allocations: { type: 'array', items: { type: 'object' } },
        },
      },
      quoteLock: {
        type: 'object',
        required: [
          'quoteId',
          'settlementEnv',
          'targetCurrency',
          'requestedUsdMicro',
          'allocatedUsdMicro',
          'unallocatedGapUsdMicro',
          'expectedTargetMicro',
          'fxRatePerUsdMicro',
          'ttlSeconds',
          'createdAt',
          'expiresAtMs',
          'initialStatus',
          'quoteDigest',
        ],
        properties: {
          quoteId: { type: 'string', minLength: 1 },
          settlementEnv: { type: 'string', const: 'SIM-NON-LIVE' },
          targetCurrency: { type: 'string', enum: ['USD', 'IDR', 'EUR', 'SGD'] },
          ttlSeconds: { type: 'integer', minimum: 5 },
          initialStatus: {
            type: 'string',
            enum: ['LOCKED', 'EXPIRED', 'REJECTED_INSUFFICIENT_DEPTH'],
          },
          quoteDigest: { type: 'string', minLength: 8 },
        },
      },
      jurisdictionMatrix: {
        type: 'array',
        items: {
          type: 'object',
          required: [
            'jurisdictionId',
            'title',
            'disclaimer',
            'settlementEnv',
            'overallStatus',
            'checks',
          ],
          properties: {
            jurisdictionId: {
              type: 'string',
              enum: [
                'ID-SANDBOX-REVIEW',
                'SG-MAS-MODEL',
                'EU-MICA-MODEL',
                'GLOBAL-AUDIT-MODEL',
              ],
            },
            settlementEnv: { type: 'string', const: 'SIM-NON-LIVE' },
            overallStatus: {
              type: 'string',
              enum: ['ALIGNED_IN_SIMULATION', 'ACTION_REQUIRED', 'BLOCKED'],
            },
            checks: { type: 'array', items: { type: 'object' } },
          },
        },
      },
      generatedAt: { type: 'string', minLength: 10 },
      bundleDigest: { type: 'string', minLength: 8 },
    },
  },
};

export const SUPPORTED_SCHEMA_FORMATS = Object.keys(
  BUNDLE_SCHEMAS,
) as SchemaFormatId[];

function escapePointer(token: string): string {
  return token.replace(/~/g, '~0').replace(/\//g, '~1');
}

function getJsonType(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function validateNode(
  value: unknown,
  schema: JsonSchemaNode,
  pointer: string,
  errors: SchemaValidationError[],
): void {
  const path = pointer || '/';

  if (schema.type) {
    const actual = getJsonType(value);
    if (schema.type === 'integer') {
      if (typeof value !== 'number' || !Number.isInteger(value)) {
        errors.push({ path, message: `Expected integer, received ${actual}.` });
        return;
      }
    } else if (actual !== schema.type) {
      errors.push({ path, message: `Expected ${schema.type}, received ${actual}.` });
      return;
    }
  }

  if ('const' in schema && value !== schema.const) {
    errors.push({
      path,
      message: `Expected constant ${JSON.stringify(schema.const)}, received ${JSON.stringify(value)}.`,
    });
  }

  if (schema.enum && !schema.enum.includes(value)) {
    errors.push({
      path,
      message: `Value ${JSON.stringify(value)} is not in enum [${schema.enum.map((e) => JSON.stringify(e)).join(', ')}].`,
    });
  }

  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) {
      errors.push({
        path,
        message: `String length ${value.length} is less than minLength ${schema.minLength}.`,
      });
    }
    if (schema.pattern) {
      const re = new RegExp(schema.pattern);
      if (!re.test(value)) {
        errors.push({
          path,
          message: `String "${value}" does not match pattern /${schema.pattern}/.`,
        });
      }
    }
  }

  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) {
      errors.push({ path, message: `Value ${value} is below minimum ${schema.minimum}.` });
    }
    if (typeof schema.maximum === 'number' && value > schema.maximum) {
      errors.push({ path, message: `Value ${value} exceeds maximum ${schema.maximum}.` });
    }
  }

  if (schema.type === 'object' && value && typeof value === 'object' && !Array.isArray(value)) {
    const obj = value as Record<string, unknown>;
    if (schema.required) {
      for (const reqKey of schema.required) {
        if (!(reqKey in obj) || obj[reqKey] === undefined) {
          errors.push({
            path: `${pointer}/${escapePointer(reqKey)}`,
            message: `Missing required property "${reqKey}".`,
          });
        }
      }
    }
    if (schema.properties) {
      for (const [propKey, propSchema] of Object.entries(schema.properties)) {
        if (propKey in obj && obj[propKey] !== undefined) {
          validateNode(
            obj[propKey],
            propSchema,
            `${pointer}/${escapePointer(propKey)}`,
            errors,
          );
        }
      }
    }
  }

  if (schema.type === 'array' && Array.isArray(value) && schema.items) {
    for (let i = 0; i < value.length; i += 1) {
      validateNode(value[i], schema.items, `${pointer}/${i}`, errors);
    }
  }
}

/**
 * Zero-dependency Draft 2020-12 compatible JSON Schema validator returning
 * RFC 6901 JSON Pointer error paths across formats 2.0 through 13.0.
 */
export function validateBundleAgainstSchema(
  raw: unknown,
  explicitFormat?: SchemaFormatId,
): SchemaValidationResult {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      valid: false,
      format: explicitFormat ?? null,
      errors: [{ path: '/', message: 'Root JSON value must be an object.' }],
    };
  }

  const obj = raw as Record<string, unknown>;
  const detectedFormat =
    explicitFormat ?? (typeof obj.format === 'string' ? obj.format : null);

  if (!detectedFormat || !(detectedFormat in BUNDLE_SCHEMAS)) {
    return {
      valid: false,
      format: detectedFormat,
      errors: [
        {
          path: '/format',
          message: `Unsupported or missing format "${String(detectedFormat)}".`,
        },
      ],
    };
  }

  const schema = BUNDLE_SCHEMAS[detectedFormat as SchemaFormatId];
  const errors: SchemaValidationError[] = [];
  validateNode(raw, schema, '', errors);
  return {
    valid: errors.length === 0,
    format: detectedFormat,
    errors,
  };
}
