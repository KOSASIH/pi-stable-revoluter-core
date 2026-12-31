import type { BridgeState } from '../lib/bridgeSim';
import type { LedgerEntry } from '../lib/ledgerChain';
import type { PolicyRuleset } from '../lib/policyEngine';
import type { DualValueScenario } from '../lib/dualValue';
import type { EpochSealBundleV9 } from '../lib/epochSeal';
import type { ClearingState } from '../lib/clearingEngine';
import type { GlobalRoutingState } from '../lib/globalRoutingEngine';

export type Locale = 'en' | 'id';
export type DisplayCurrency = 'USD' | 'IDR';
export type ModuleId =
  | 'overview'
  | 'simulator'
  | 'dual'
  | 'stress'
  | 'bridge'
  | 'reserves'
  | 'por'
  | 'ledger'
  | 'replay'
  | 'policy'
  | 'schemas'
  | 'benchmarks'
  | 'chaos'
  | 'epochs'
  | 'clearing'
  | 'zksolvency'
  | 'pqenvelope'
  | 'prover'
  | 'airgapdiff'
  | 'routing'
  | 'jurisdictions'
  | 'readiness'
  | 'release'
  | 'rpc'
  | 'contracts'
  | 'governance';

export type ProposalStatus = 'Pending' | 'Active' | 'Executed' | 'Canceled';

export interface ReserveAsset {
  id: string;
  symbol: string;
  name: string;
  category: 'cash' | 'treasury' | 'crypto' | 'commodity';
  /** Total asset valuation in USD micro-units (10^6) as decimal integer string for JSON safety */
  valueUsdMicro: string;
  /** Target basket weight in basis points (10000 = 100.00%) */
  targetWeightBps: number;
  /** Max allowed concentration in basis points (10000 = 100.00%) */
  concentrationLimitBps: number;
  /** Last attestation timestamp ISO string */
  lastAttestedAt: string;
  /** Verification source descriptor */
  sourceLabel: string;
}

export interface GovernanceProposal {
  id: number;
  title: string;
  description: string;
  proposer: string;
  /** Votes cast in micro-Pi units (10^6) as decimal integer string */
  votesForMicro: string;
  /** Votes cast against in micro-Pi units (10^6) as decimal integer string */
  votesAgainstMicro: string;
  /** Voting deadline epoch ms */
  votingEndsAt: number;
  /** Timelock execution unlock epoch ms (after voting ends) */
  timelockEndsAt: number;
  status: ProposalStatus;
  hasVoted: boolean;
  userSupport: boolean | null;
  createdAt: number;
}

export interface PegHistoryPoint {
  id: string;
  label: string;
  marketPriceUsdMicro: string;
  supplyPiMicro: string;
  reserveUsdMicro: string;
  action: 'initial' | 'mint' | 'burn' | 'hold' | 'reserve_rebalance';
}

export interface SettingsState {
  locale: Locale;
  currency: DisplayCurrency;
  /** Integer IDR per 1 USD (default 16000) */
  usdToIdrRate: string;
  /** Governance quorum threshold in basis points (e.g. 2000 = 20.00%) */
  quorumBps: number;
  /** Deadband threshold in basis points before mint/burn triggers (e.g. 50 = 0.50%) */
  deadbandBps: number;
  /** Adjustment dampening factor in basis points (e.g. 5000 = 50.00% of implied gap) */
  adjustmentFactorBps: number;
}

export interface StressHistoryEntry {
  id: string;
  createdAt: string;
  totalScenarios: number;
  breakerCount: number;
  worstRatioBps: string;
}

export interface PorSnapshotMeta {
  id: string;
  timestamp: string;
  merkleRoot: string;
  coverageRatioBps: string;
}

export interface SavedReadinessReportMeta {
  id: string;
  evaluatedAt: string;
  overallStatus: 'PASS' | 'WARN' | 'FAIL';
  passCount: number;
  warnCount: number;
  failCount: number;
  abiManifestSha256: string;
  porMerkleRoot: string;
  ledgerHeadHash: string;
}

export interface BenchmarkHistoryEntry {
  id: string;
  runAt: string;
  totalDurationMs: number;
  suiteCount: number;
}

export interface ChaosHistoryEntry {
  id: string;
  runAt: string;
  seed: number;
  scenarioCount: number;
  containedCount: number;
  breachedCount: number;
  reportDigest: string;
}

export interface ZkProofSnapshotMeta {
  id: string;
  generatedAt: string;
  seed: number;
  coverageRatioBps: string;
  solvent: boolean;
  redactedCount: number;
  commitmentMerkleRoot: string;
  proofDigest: string;
  keyEpochId: string;
  cryptoMode: 'SIM-NON-LIVE';
}

export interface InvariantRunMeta {
  id: string;
  runAt: string;
  seed: number;
  trialsPerProperty: number;
  passedCount: number;
  failedCount: number;
  overallStatus: 'PASS' | 'FAIL';
  reportDigest: string;
  verificationMode: 'SIM-NON-LIVE';
}

export interface ProtocolState {
  schemaVersion: string | number;
  updatedAt: string;
  /** Circulating PiStable supply in micro-Pi (10^6) */
  circulatingSupplyPiMicro: string;
  /** Simulated oracle market price in USD micro-units (10^6) */
  marketPriceUsdMicro: string;
  /** Last simulated adjustment delta in micro-Pi (signed string) */
  lastAdjustmentPiMicro: string;
  /** Reserve asset basket */
  reserves: ReserveAsset[];
  /** Historical peg snapshots for charts */
  pegHistory: PegHistoryPoint[];
  /** Local governance sandbox queue */
  proposals: GovernanceProposal[];
  /** Saved stress-test matrix snapshots */
  stressHistory: StressHistoryEntry[];
  /** Isolated cross-chain bridge sandbox state */
  bridge: BridgeState;
  /** Saved Proof-of-Reserve snapshot metadata */
  porSnapshots: PorSnapshotMeta[];
  /** Double-entry SHA-256 hash-chained reconciliation ledger */
  ledgerEntries: LedgerEntry[];
  /** Saved V5.0+ Go-Live Readiness Gate report snapshots */
  readinessReports: SavedReadinessReportMeta[];
  /** Declarative Policy-as-Code ruleset (pistable-policy/6.0) */
  policy: PolicyRuleset;
  /** Saved V7.0+ Performance Benchmark history */
  benchmarkHistory: BenchmarkHistoryEntry[];
  /** V8.0 Dual-Value (sPI / mPI) simulation scenario */
  dualValue: DualValueScenario;
  /** V9.0 Saved Chaos Fault Lab drill history */
  chaosHistory: ChaosHistoryEntry[];
  /** V9.0 Chained Multi-Epoch Cryptographic Audit Seals */
  epochSeals: EpochSealBundleV9[];
  /** V10.0 Simulated Multilateral Netting & Atomic DvP Clearing State */
  clearing: ClearingState;
  /** V11.0 Saved Redacted ZK Solvency Proof Metadata (SIM-NON-LIVE) */
  zkSnapshots: ZkProofSnapshotMeta[];
  /** V12.0 Saved Property-Based Invariant Prover Runs (SIM-NON-LIVE) */
  invariantRuns: InvariantRunMeta[];
  /** V13.0 Sovereign FX Rates & Simulated Quote Locks (SIM-NON-LIVE) */
  routing: GlobalRoutingState;
  /** User-configurable locale, currency, and risk parameters */
  settings: SettingsState;
}

export interface LiveRpcConfig {
  rpcUrl: string;
  chainId: string;
  contractAddress: string;
  simulationModeEnv: boolean;
}
