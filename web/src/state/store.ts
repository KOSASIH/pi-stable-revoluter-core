import type {
  BenchmarkHistoryEntry,
  ChaosHistoryEntry,
  GovernanceProposal,
  PegHistoryPoint,
  PorSnapshotMeta,
  ProtocolState,
  ReserveAsset,
  SavedReadinessReportMeta,
  SettingsState,
  StressHistoryEntry,
  ZkProofSnapshotMeta,
  InvariantRunMeta,
} from '../types/protocol';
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
import { createInitialBridgeState, type BridgeState } from '../lib/bridgeSim';
import type { LedgerEntry, LedgerLine } from '../lib/ledgerChain';
import {
  createDefaultPolicyRuleset,
  isValidPolicyRuleset,
} from '../lib/policyEngine';
import {
  createDefaultDualValueScenario,
  type DualValueScenario,
} from '../lib/dualValue';
import type { EpochSealBundleV9 } from '../lib/epochSeal';
import {
  createInitialClearingState,
  type ClearingState,
} from '../lib/clearingEngine';
import {
  createInitialGlobalRoutingState,
  type GlobalRoutingState,
} from '../lib/globalRoutingEngine';

export type LegacySchemaVersion =
  | '1.0'
  | '2.0'
  | '3.0'
  | '4.0'
  | '5.0'
  | '6.0'
  | '7.0'
  | '8.0'
  | '9.0'
  | '10.0'
  | '11.0'
  | '12.0';

function isIntString(value: unknown): value is string {
  return typeof value === 'string' && /^[+-]?\d+$/.test(value.trim());
}

function isReserveAsset(value: unknown): value is ReserveAsset {
  if (!value || typeof value !== 'object') return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    typeof r.symbol === 'string' &&
    typeof r.name === 'string' &&
    (r.category === 'cash' ||
      r.category === 'treasury' ||
      r.category === 'crypto' ||
      r.category === 'commodity') &&
    isIntString(r.valueUsdMicro) &&
    typeof r.targetWeightBps === 'number' &&
    Number.isFinite(r.targetWeightBps) &&
    typeof r.concentrationLimitBps === 'number' &&
    Number.isFinite(r.concentrationLimitBps) &&
    typeof r.lastAttestedAt === 'string' &&
    typeof r.sourceLabel === 'string'
  );
}

function isHistoryPoint(value: unknown): value is PegHistoryPoint {
  if (!value || typeof value !== 'object') return false;
  const p = value as Record<string, unknown>;
  return (
    typeof p.id === 'string' &&
    typeof p.label === 'string' &&
    isIntString(p.marketPriceUsdMicro) &&
    isIntString(p.supplyPiMicro) &&
    isIntString(p.reserveUsdMicro) &&
    typeof p.action === 'string'
  );
}

function isProposal(value: unknown): value is GovernanceProposal {
  if (!value || typeof value !== 'object') return false;
  const g = value as Record<string, unknown>;
  return (
    typeof g.id === 'number' &&
    typeof g.title === 'string' &&
    typeof g.description === 'string' &&
    typeof g.proposer === 'string' &&
    isIntString(g.votesForMicro) &&
    isIntString(g.votesAgainstMicro) &&
    typeof g.votingEndsAt === 'number' &&
    typeof g.timelockEndsAt === 'number' &&
    (g.status === 'Pending' ||
      g.status === 'Active' ||
      g.status === 'Executed' ||
      g.status === 'Canceled') &&
    typeof g.hasVoted === 'boolean' &&
    (g.userSupport === null || typeof g.userSupport === 'boolean') &&
    typeof g.createdAt === 'number'
  );
}

function isStressEntry(value: unknown): value is StressHistoryEntry {
  if (!value || typeof value !== 'object') return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s.id === 'string' &&
    typeof s.createdAt === 'string' &&
    typeof s.totalScenarios === 'number' &&
    typeof s.breakerCount === 'number' &&
    isIntString(s.worstRatioBps)
  );
}

function isBridgeState(value: unknown): value is BridgeState {
  if (!value || typeof value !== 'object') return false;
  const b = value as Record<string, unknown>;
  return (
    isIntString(b.sourceLockedPiMicro) &&
    isIntString(b.destMintedPiMicro) &&
    isIntString(b.totalBridgedSupplyPiMicro) &&
    Array.isArray(b.processedNonces) &&
    Array.isArray(b.messages) &&
    typeof b.nextNonce === 'number'
  );
}

function isPorSnapshotMeta(value: unknown): value is PorSnapshotMeta {
  if (!value || typeof value !== 'object') return false;
  const p = value as Record<string, unknown>;
  return (
    typeof p.id === 'string' &&
    typeof p.timestamp === 'string' &&
    typeof p.merkleRoot === 'string' &&
    isIntString(p.coverageRatioBps)
  );
}

function isSavedReadinessReportMeta(
  value: unknown,
): value is SavedReadinessReportMeta {
  if (!value || typeof value !== 'object') return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    typeof r.evaluatedAt === 'string' &&
    (r.overallStatus === 'PASS' ||
      r.overallStatus === 'WARN' ||
      r.overallStatus === 'FAIL') &&
    typeof r.passCount === 'number' &&
    typeof r.warnCount === 'number' &&
    typeof r.failCount === 'number' &&
    typeof r.abiManifestSha256 === 'string' &&
    typeof r.porMerkleRoot === 'string' &&
    typeof r.ledgerHeadHash === 'string'
  );
}

function isBenchmarkHistoryEntry(value: unknown): value is BenchmarkHistoryEntry {
  if (!value || typeof value !== 'object') return false;
  const b = value as Record<string, unknown>;
  return (
    typeof b.id === 'string' &&
    typeof b.runAt === 'string' &&
    typeof b.totalDurationMs === 'number' &&
    Number.isFinite(b.totalDurationMs) &&
    typeof b.suiteCount === 'number'
  );
}

function isDualValueScenario(value: unknown): value is DualValueScenario {
  if (!value || typeof value !== 'object') return false;
  const d = value as Record<string, unknown>;
  return (
    isIntString(d.marketMpiUsdMicro) &&
    isIntString(d.redemptionDemandSpiMicro) &&
    typeof d.liquidReserveShareBps === 'number' &&
    Number.isFinite(d.liquidReserveShareBps) &&
    d.liquidReserveShareBps >= 0 &&
    d.liquidReserveShareBps <= 10_000
  );
}

function isChaosHistoryEntry(value: unknown): value is ChaosHistoryEntry {
  if (!value || typeof value !== 'object') return false;
  const c = value as Record<string, unknown>;
  return (
    typeof c.id === 'string' &&
    typeof c.runAt === 'string' &&
    typeof c.seed === 'number' &&
    typeof c.scenarioCount === 'number' &&
    typeof c.containedCount === 'number' &&
    typeof c.breachedCount === 'number' &&
    typeof c.reportDigest === 'string'
  );
}

function isEpochSealBundleV9(value: unknown): value is EpochSealBundleV9 {
  if (!value || typeof value !== 'object') return false;
  const e = value as Record<string, unknown>;
  return (
    e.format === 'pistable-epoch-seal/9.0' &&
    e.aiDirectSigning === false &&
    typeof e.epochIndex === 'number' &&
    typeof e.prevEpochSealHash === 'string' &&
    typeof e.masterMerkleRoot === 'string' &&
    typeof e.sealHash === 'string' &&
    Array.isArray(e.layers)
  );
}

function isClearingState(value: unknown): value is ClearingState {
  if (!value || typeof value !== 'object') return false;
  const c = value as Record<string, unknown>;
  return (
    Boolean(c.balances && typeof c.balances === 'object') &&
    Array.isArray(c.batches) &&
    typeof c.nextBatchSeq === 'number'
  );
}

function isZkProofSnapshotMeta(value: unknown): value is ZkProofSnapshotMeta {
  if (!value || typeof value !== 'object') return false;
  const z = value as Record<string, unknown>;
  return (
    typeof z.id === 'string' &&
    typeof z.generatedAt === 'string' &&
    typeof z.seed === 'number' &&
    isIntString(z.coverageRatioBps) &&
    typeof z.solvent === 'boolean' &&
    typeof z.redactedCount === 'number' &&
    typeof z.commitmentMerkleRoot === 'string' &&
    typeof z.proofDigest === 'string' &&
    typeof z.keyEpochId === 'string' &&
    z.cryptoMode === 'SIM-NON-LIVE'
  );
}

function isInvariantRunMeta(value: unknown): value is InvariantRunMeta {
  if (!value || typeof value !== 'object') return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    typeof r.runAt === 'string' &&
    typeof r.seed === 'number' &&
    typeof r.trialsPerProperty === 'number' &&
    typeof r.passedCount === 'number' &&
    typeof r.failedCount === 'number' &&
    (r.overallStatus === 'PASS' || r.overallStatus === 'FAIL') &&
    typeof r.reportDigest === 'string' &&
    r.verificationMode === 'SIM-NON-LIVE'
  );
}

function isGlobalRoutingState(value: unknown): value is GlobalRoutingState {
  if (!value || typeof value !== 'object') return false;
  const g = value as Record<string, unknown>;
  if (!g.fxRatesPerUsdMicro || typeof g.fxRatesPerUsdMicro !== 'object') {
    return false;
  }
  const rates = g.fxRatesPerUsdMicro as Record<string, unknown>;
  return (
    isIntString(rates.USD) &&
    isIntString(rates.IDR) &&
    isIntString(rates.EUR) &&
    isIntString(rates.SGD) &&
    Array.isArray(g.quoteLocks)
  );
}

function isLedgerLine(value: unknown): value is LedgerLine {
  if (!value || typeof value !== 'object') return false;
  const l = value as Record<string, unknown>;
  return (
    typeof l.account === 'string' &&
    isIntString(l.debitMicro) &&
    isIntString(l.creditMicro)
  );
}

function isLedgerEntry(value: unknown): value is LedgerEntry {
  if (!value || typeof value !== 'object') return false;
  const e = value as Record<string, unknown>;
  return (
    typeof e.seq === 'number' &&
    typeof e.id === 'string' &&
    typeof e.type === 'string' &&
    typeof e.memo === 'string' &&
    typeof e.timestamp === 'string' &&
    isIntString(e.pegUsdMicro) &&
    Array.isArray(e.lines) &&
    e.lines.every(isLedgerLine) &&
    typeof e.prevHash === 'string' &&
    typeof e.entryHash === 'string'
  );
}

function isSettings(value: unknown): value is SettingsState {
  if (!value || typeof value !== 'object') return false;
  const s = value as Record<string, unknown>;
  return (
    (s.locale === 'en' || s.locale === 'id') &&
    (s.currency === 'USD' || s.currency === 'IDR') &&
    isIntString(s.usdToIdrRate) &&
    typeof s.quorumBps === 'number' &&
    s.quorumBps > 0 &&
    s.quorumBps <= 10000 &&
    typeof s.deadbandBps === 'number' &&
    s.deadbandBps >= 0 &&
    s.deadbandBps <= 2000 &&
    typeof s.adjustmentFactorBps === 'number' &&
    s.adjustmentFactorBps > 0 &&
    s.adjustmentFactorBps <= 10000
  );
}

function extractCandidate(raw: unknown): Record<string, unknown> | null {
  if (!raw || typeof raw !== 'object') return null;
  const envelope = raw as Record<string, unknown>;
  if (
    (envelope.format === 'pistable-audit-snapshot-v1' ||
      envelope.format === 'pistable-report/2.0' ||
      envelope.format === 'pistable-report/3.0' ||
      envelope.format === 'pistable-report/4.0' ||
      envelope.format === 'pistable-report/5.0' ||
      envelope.format === 'pistable-report/6.0' ||
      envelope.format === 'pistable-report/7.0' ||
      envelope.format === 'pistable-report/8.0' ||
      envelope.format === 'pistable-report/9.0' ||
      envelope.format === 'pistable-report/10.0' ||
      envelope.format === 'pistable-report/11.0' ||
      envelope.format === 'pistable-report/12.0' ||
      envelope.format === 'pistable-report/13.0') &&
    envelope.payload &&
    typeof envelope.payload === 'object'
  ) {
    return envelope.payload as Record<string, unknown>;
  }
  return envelope;
}

function detectLegacyVersion(
  schemaVersion: unknown,
): LegacySchemaVersion | null {
  if (schemaVersion === 1 || schemaVersion === '1.0') return '1.0';
  if (schemaVersion === 2 || schemaVersion === '2.0') return '2.0';
  if (schemaVersion === 3 || schemaVersion === '3.0') return '3.0';
  if (schemaVersion === 4 || schemaVersion === '4.0') return '4.0';
  if (schemaVersion === 5 || schemaVersion === '5.0') return '5.0';
  if (schemaVersion === 6 || schemaVersion === '6.0') return '6.0';
  if (schemaVersion === 7 || schemaVersion === '7.0') return '7.0';
  if (schemaVersion === 8 || schemaVersion === '8.0') return '8.0';
  if (schemaVersion === 9 || schemaVersion === '9.0') return '9.0';
  if (schemaVersion === 10 || schemaVersion === '10.0') return '10.0';
  if (schemaVersion === 11 || schemaVersion === '11.0') return '11.0';
  if (schemaVersion === 12 || schemaVersion === '12.0') return '12.0';
  return null;
}

/**
 * Chained backward-compatible migration:
 * V1.0..V12.0 -> V13.0 (schemaVersion: "13.0").
 * Preserves every prior setting, reserve, proposal, stress history, bridge lane,
 * PoR snapshot, ledger entry, readiness report, policy ruleset, benchmark history,
 * dual-value scenario, chaos drill trace, epoch audit seal, clearing batch,
 * ZK snapshot, and invariant prover run.
 */
export function migrateLegacyToV13(raw: unknown): {
  state: ProtocolState;
  fromVersion: LegacySchemaVersion;
} | null {
  const candidate = extractCandidate(raw);
  if (!candidate) return null;

  const fromVersion = detectLegacyVersion(candidate.schemaVersion);
  if (!fromVersion) return null;

  const fallback = createDefaultState();
  const rawSettings =
    candidate.settings && typeof candidate.settings === 'object'
      ? (candidate.settings as Partial<SettingsState>)
      : {};

  const migratedSettings: SettingsState = {
    locale: rawSettings.locale === 'id' ? 'id' : 'en',
    currency: rawSettings.currency === 'IDR' ? 'IDR' : 'USD',
    usdToIdrRate: isIntString(rawSettings.usdToIdrRate)
      ? rawSettings.usdToIdrRate
      : fallback.settings.usdToIdrRate,
    quorumBps:
      typeof rawSettings.quorumBps === 'number' &&
      rawSettings.quorumBps > 0 &&
      rawSettings.quorumBps <= 10000
        ? rawSettings.quorumBps
        : fallback.settings.quorumBps,
    deadbandBps:
      typeof rawSettings.deadbandBps === 'number' &&
      rawSettings.deadbandBps >= 0 &&
      rawSettings.deadbandBps <= 2000
        ? rawSettings.deadbandBps
        : fallback.settings.deadbandBps,
    adjustmentFactorBps:
      typeof rawSettings.adjustmentFactorBps === 'number' &&
      rawSettings.adjustmentFactorBps > 0 &&
      rawSettings.adjustmentFactorBps <= 10000
        ? rawSettings.adjustmentFactorBps
        : fallback.settings.adjustmentFactorBps,
  };

  return {
    fromVersion,
    state: {
      schemaVersion: SCHEMA_VERSION,
      updatedAt: new Date().toISOString(),
      circulatingSupplyPiMicro: isIntString(candidate.circulatingSupplyPiMicro)
        ? candidate.circulatingSupplyPiMicro
        : fallback.circulatingSupplyPiMicro,
      marketPriceUsdMicro: isIntString(candidate.marketPriceUsdMicro)
        ? candidate.marketPriceUsdMicro
        : fallback.marketPriceUsdMicro,
      lastAdjustmentPiMicro: isIntString(candidate.lastAdjustmentPiMicro)
        ? candidate.lastAdjustmentPiMicro
        : fallback.lastAdjustmentPiMicro,
      reserves:
        Array.isArray(candidate.reserves) && candidate.reserves.every(isReserveAsset)
          ? candidate.reserves
          : fallback.reserves,
      pegHistory:
        Array.isArray(candidate.pegHistory) &&
        candidate.pegHistory.every(isHistoryPoint)
          ? candidate.pegHistory
          : fallback.pegHistory,
      proposals:
        Array.isArray(candidate.proposals) && candidate.proposals.every(isProposal)
          ? candidate.proposals
          : fallback.proposals,
      stressHistory:
        Array.isArray(candidate.stressHistory) &&
        candidate.stressHistory.every(isStressEntry)
          ? candidate.stressHistory
          : [],
      bridge: isBridgeState(candidate.bridge)
        ? candidate.bridge
        : createInitialBridgeState(),
      porSnapshots:
        Array.isArray(candidate.porSnapshots) &&
        candidate.porSnapshots.every(isPorSnapshotMeta)
          ? candidate.porSnapshots
          : [],
      ledgerEntries:
        Array.isArray(candidate.ledgerEntries) &&
        candidate.ledgerEntries.every(isLedgerEntry)
          ? candidate.ledgerEntries
          : [],
      readinessReports:
        Array.isArray(candidate.readinessReports) &&
        candidate.readinessReports.every(isSavedReadinessReportMeta)
          ? candidate.readinessReports
          : [],
      policy: isValidPolicyRuleset(candidate.policy)
        ? candidate.policy
        : createDefaultPolicyRuleset(),
      benchmarkHistory:
        Array.isArray(candidate.benchmarkHistory) &&
        candidate.benchmarkHistory.every(isBenchmarkHistoryEntry)
          ? candidate.benchmarkHistory
          : [],
      dualValue: isDualValueScenario(candidate.dualValue)
        ? candidate.dualValue
        : createDefaultDualValueScenario(),
      chaosHistory:
        Array.isArray(candidate.chaosHistory) &&
        candidate.chaosHistory.every(isChaosHistoryEntry)
          ? candidate.chaosHistory
          : [],
      epochSeals:
        Array.isArray(candidate.epochSeals) &&
        candidate.epochSeals.every(isEpochSealBundleV9)
          ? candidate.epochSeals
          : [],
      clearing: isClearingState(candidate.clearing)
        ? candidate.clearing
        : createInitialClearingState(),
      zkSnapshots:
        Array.isArray(candidate.zkSnapshots) &&
        candidate.zkSnapshots.every(isZkProofSnapshotMeta)
          ? candidate.zkSnapshots
          : [],
      invariantRuns:
        Array.isArray(candidate.invariantRuns) &&
        candidate.invariantRuns.every(isInvariantRunMeta)
          ? candidate.invariantRuns
          : [],
      routing: isGlobalRoutingState(candidate.routing)
        ? candidate.routing
        : createInitialGlobalRoutingState(),
      settings: migratedSettings,
    },
  };
}

export const migrateLegacyToV12 = migrateLegacyToV13;
export const migrateLegacyToV11 = migrateLegacyToV13;
export const migrateLegacyToV10 = migrateLegacyToV13;

export function validateProtocolState(raw: unknown): {
  valid: boolean;
  state: ProtocolState | null;
  error: string | null;
  migratedFromVersion?: LegacySchemaVersion;
} {
  const candidate = extractCandidate(raw);
  if (!candidate) {
    return { valid: false, state: null, error: 'Payload is not a JSON object.' };
  }

  const legacyVersion = detectLegacyVersion(candidate.schemaVersion);
  if (legacyVersion) {
    const migrated = migrateLegacyToV13(raw);
    if (!migrated) {
      return {
        valid: false,
        state: null,
        error: `Could not migrate legacy payload to schemaVersion "${SCHEMA_VERSION}".`,
      };
    }
    return {
      valid: true,
      state: migrated.state,
      error: null,
      migratedFromVersion: migrated.fromVersion,
    };
  }

  if (candidate.schemaVersion !== SCHEMA_VERSION) {
    return {
      valid: false,
      state: null,
      error: `Unsupported schemaVersion "${String(candidate.schemaVersion)}" (expected "${SCHEMA_VERSION}").`,
    };
  }
  if (!isIntString(candidate.circulatingSupplyPiMicro)) {
    return { valid: false, state: null, error: 'Invalid circulatingSupplyPiMicro.' };
  }
  if (!isIntString(candidate.marketPriceUsdMicro)) {
    return { valid: false, state: null, error: 'Invalid marketPriceUsdMicro.' };
  }
  if (!isIntString(candidate.lastAdjustmentPiMicro)) {
    return { valid: false, state: null, error: 'Invalid lastAdjustmentPiMicro.' };
  }
  if (!Array.isArray(candidate.reserves) || !candidate.reserves.every(isReserveAsset)) {
    return { valid: false, state: null, error: 'Invalid reserves array.' };
  }
  if (!Array.isArray(candidate.pegHistory) || !candidate.pegHistory.every(isHistoryPoint)) {
    return { valid: false, state: null, error: 'Invalid pegHistory array.' };
  }
  if (!Array.isArray(candidate.proposals) || !candidate.proposals.every(isProposal)) {
    return { valid: false, state: null, error: 'Invalid proposals array.' };
  }
  if (!Array.isArray(candidate.stressHistory) || !candidate.stressHistory.every(isStressEntry)) {
    return { valid: false, state: null, error: 'Invalid stressHistory array.' };
  }
  if (!isBridgeState(candidate.bridge)) {
    return { valid: false, state: null, error: 'Invalid bridge state.' };
  }
  if (!Array.isArray(candidate.porSnapshots) || !candidate.porSnapshots.every(isPorSnapshotMeta)) {
    return { valid: false, state: null, error: 'Invalid porSnapshots array.' };
  }
  if (!Array.isArray(candidate.ledgerEntries) || !candidate.ledgerEntries.every(isLedgerEntry)) {
    return { valid: false, state: null, error: 'Invalid ledgerEntries array.' };
  }
  if (
    !Array.isArray(candidate.readinessReports) ||
    !candidate.readinessReports.every(isSavedReadinessReportMeta)
  ) {
    return { valid: false, state: null, error: 'Invalid readinessReports array.' };
  }
  if (!isValidPolicyRuleset(candidate.policy)) {
    return { valid: false, state: null, error: 'Invalid policy ruleset.' };
  }
  if (
    !Array.isArray(candidate.benchmarkHistory) ||
    !candidate.benchmarkHistory.every(isBenchmarkHistoryEntry)
  ) {
    return { valid: false, state: null, error: 'Invalid benchmarkHistory array.' };
  }
  if (!isDualValueScenario(candidate.dualValue)) {
    return { valid: false, state: null, error: 'Invalid dualValue scenario.' };
  }
  if (
    !Array.isArray(candidate.chaosHistory) ||
    !candidate.chaosHistory.every(isChaosHistoryEntry)
  ) {
    return { valid: false, state: null, error: 'Invalid chaosHistory array.' };
  }
  if (
    !Array.isArray(candidate.epochSeals) ||
    !candidate.epochSeals.every(isEpochSealBundleV9)
  ) {
    return { valid: false, state: null, error: 'Invalid epochSeals array.' };
  }
  if (!isClearingState(candidate.clearing)) {
    return { valid: false, state: null, error: 'Invalid clearing state.' };
  }
  if (
    !Array.isArray(candidate.zkSnapshots) ||
    !candidate.zkSnapshots.every(isZkProofSnapshotMeta)
  ) {
    return { valid: false, state: null, error: 'Invalid zkSnapshots array.' };
  }
  if (
    !Array.isArray(candidate.invariantRuns) ||
    !candidate.invariantRuns.every(isInvariantRunMeta)
  ) {
    return { valid: false, state: null, error: 'Invalid invariantRuns array.' };
  }
  if (!isGlobalRoutingState(candidate.routing)) {
    return { valid: false, state: null, error: 'Invalid routing state.' };
  }
  if (!isSettings(candidate.settings)) {
    return { valid: false, state: null, error: 'Invalid settings object.' };
  }
  if (typeof candidate.updatedAt !== 'string') {
    return { valid: false, state: null, error: 'Missing updatedAt timestamp.' };
  }

  return {
    valid: true,
    state: candidate as unknown as ProtocolState,
    error: null,
  };
}

export interface LoadStateResult {
  state: ProtocolState;
  warning: string | null;
  migratedFromVersion: LegacySchemaVersion | null;
  backupJson: string | null;
}

export function loadPersistedState(
  storage?: Pick<Storage, 'getItem' | 'setItem'>,
): LoadStateResult {
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) {
    return {
      state: createDefaultState(),
      warning: null,
      migratedFromVersion: null,
      backupJson: null,
    };
  }

  try {
    const rawV13 = target.getItem(STORAGE_KEY);
    if (rawV13) {
      const parsedV13: unknown = JSON.parse(rawV13);
      const check = validateProtocolState(parsedV13);
      if (check.valid && check.state) {
        return {
          state: check.state,
          warning: null,
          migratedFromVersion: null,
          backupJson: target.getItem(STORAGE_KEY_BACKUP_V12),
        };
      }
      return {
        state: createDefaultState(),
        warning: `Stored state under ${STORAGE_KEY} failed validation (${check.error}). Loaded clean V13.0 defaults.`,
        migratedFromVersion: null,
        backupJson: target.getItem(STORAGE_KEY_BACKUP_V12),
      };
    }

    // Chained migration priority: v12 -> v11 -> ... -> v1
    const legacyKeys: string[] = [
      STORAGE_KEY_V12,
      STORAGE_KEY_V11,
      STORAGE_KEY_V10,
      STORAGE_KEY_V9,
      STORAGE_KEY_V8,
      STORAGE_KEY_V7,
      STORAGE_KEY_V6,
      STORAGE_KEY_V5,
      STORAGE_KEY_V4,
      STORAGE_KEY_V3,
      STORAGE_KEY_V2,
      STORAGE_KEY_V1,
    ];
    for (const key of legacyKeys) {
      const rawLegacy = target.getItem(key);
      if (!rawLegacy) continue;
      const parsedLegacy: unknown = JSON.parse(rawLegacy);
      const migrated = migrateLegacyToV13(parsedLegacy);
      if (migrated) {
        target.setItem(STORAGE_KEY_BACKUP_V12, rawLegacy);
        target.setItem(STORAGE_KEY, JSON.stringify(migrated.state));
        return {
          state: migrated.state,
          warning: null,
          migratedFromVersion: migrated.fromVersion,
          backupJson: rawLegacy,
        };
      }
    }

    return {
      state: createDefaultState(),
      warning: null,
      migratedFromVersion: null,
      backupJson: null,
    };
  } catch {
    return {
      state: createDefaultState(),
      warning: 'Could not parse persisted browser state. Loaded clean V13.0 defaults.',
      migratedFromVersion: null,
      backupJson: null,
    };
  }
}

export function savePersistedState(
  state: ProtocolState,
  storage?: Pick<Storage, 'setItem'>,
): void {
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) return;
  try {
    target.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function resetPersistedState(
  storage?: Pick<Storage, 'removeItem'>,
): ProtocolState {
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (target) {
    try {
      target.removeItem(STORAGE_KEY);
      target.removeItem(STORAGE_KEY_V12);
      target.removeItem(STORAGE_KEY_V11);
      target.removeItem(STORAGE_KEY_V10);
      target.removeItem(STORAGE_KEY_V9);
      target.removeItem(STORAGE_KEY_V8);
      target.removeItem(STORAGE_KEY_V7);
      target.removeItem(STORAGE_KEY_V6);
      target.removeItem(STORAGE_KEY_V5);
      target.removeItem(STORAGE_KEY_V4);
      target.removeItem(STORAGE_KEY_V3);
      target.removeItem(STORAGE_KEY_V2);
      target.removeItem(STORAGE_KEY_V1);
      target.removeItem(STORAGE_KEY_BACKUP_V12);
      target.removeItem(STORAGE_KEY_BACKUP_V11);
      target.removeItem(STORAGE_KEY_BACKUP_V10);
      target.removeItem(STORAGE_KEY_BACKUP_V9);
      target.removeItem(STORAGE_KEY_BACKUP_V8);
      target.removeItem(STORAGE_KEY_BACKUP_V7);
      target.removeItem(STORAGE_KEY_BACKUP_V6);
      target.removeItem(STORAGE_KEY_BACKUP_V5);
      target.removeItem(STORAGE_KEY_BACKUP_V4);
      target.removeItem(STORAGE_KEY_BACKUP_V3);
      target.removeItem(STORAGE_KEY_BACKUP_V2);
    } catch {
      // Ignore storage errors gracefully
    }
  }
  return createDefaultState();
}
