import type {
  GovernanceProposal,
  PegHistoryPoint,
  ProtocolState,
  ReserveAsset,
  SettingsState,
  StressHistoryEntry,
} from '../types/protocol';
import {
  SCHEMA_VERSION,
  STORAGE_KEY,
  STORAGE_KEY_BACKUP_V2,
  STORAGE_KEY_V1,
  STORAGE_KEY_V2,
  createDefaultState,
} from './defaults';
import { createInitialBridgeState, type BridgeState } from '../lib/bridgeSim';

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
      envelope.format === 'pistable-report/3.0') &&
    envelope.payload &&
    typeof envelope.payload === 'object'
  ) {
    return envelope.payload as Record<string, unknown>;
  }
  return envelope;
}

/**
 * Migrate either V1.0 (schemaVersion: 1) or V2.0 (schemaVersion: "2.0") state
 * cleanly into V3.0 (schemaVersion: "3.0") preserving FX, language, reserves,
 * proposals, and stress-test history.
 */
export function migrateLegacyToV3(raw: unknown): {
  state: ProtocolState;
  fromVersion: '1.0' | '2.0';
} | null {
  const candidate = extractCandidate(raw);
  if (!candidate) return null;

  const isV1 = candidate.schemaVersion === 1 || candidate.schemaVersion === '1.0';
  const isV2 = candidate.schemaVersion === '2.0' || candidate.schemaVersion === 2;
  if (!isV1 && !isV2) return null;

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
    fromVersion: isV2 ? '2.0' : '1.0',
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
      settings: migratedSettings,
    },
  };
}

export function validateProtocolState(raw: unknown): {
  valid: boolean;
  state: ProtocolState | null;
  error: string | null;
  migratedFromVersion?: '1.0' | '2.0';
} {
  const candidate = extractCandidate(raw);
  if (!candidate) {
    return { valid: false, state: null, error: 'Payload is not a JSON object.' };
  }

  if (
    candidate.schemaVersion === 1 ||
    candidate.schemaVersion === '1.0' ||
    candidate.schemaVersion === '2.0' ||
    candidate.schemaVersion === 2
  ) {
    const migrated = migrateLegacyToV3(raw);
    if (!migrated) {
      return {
        valid: false,
        state: null,
        error: 'Could not migrate legacy payload to schemaVersion "3.0".',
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
  migratedFromVersion: '1.0' | '2.0' | null;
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
    const rawV3 = target.getItem(STORAGE_KEY);
    if (rawV3) {
      const parsedV3: unknown = JSON.parse(rawV3);
      const check = validateProtocolState(parsedV3);
      if (check.valid && check.state) {
        return {
          state: check.state,
          warning: null,
          migratedFromVersion: null,
          backupJson: target.getItem(STORAGE_KEY_BACKUP_V2),
        };
      }
      return {
        state: createDefaultState(),
        warning: `Stored state under ${STORAGE_KEY} failed validation (${check.error}). Loaded clean V3.0 defaults.`,
        migratedFromVersion: null,
        backupJson: target.getItem(STORAGE_KEY_BACKUP_V2),
      };
    }

    // Primary migration path: pistable_web_v2 -> pistable_web_v3
    const rawV2 = target.getItem(STORAGE_KEY_V2);
    if (rawV2) {
      const parsedV2: unknown = JSON.parse(rawV2);
      const migrated = migrateLegacyToV3(parsedV2);
      if (migrated) {
        target.setItem(STORAGE_KEY_BACKUP_V2, rawV2);
        target.setItem(STORAGE_KEY, JSON.stringify(migrated.state));
        return {
          state: migrated.state,
          warning: null,
          migratedFromVersion: migrated.fromVersion,
          backupJson: rawV2,
        };
      }
    }

    // Direct fallback migration path: pistable_web_v1 -> pistable_web_v3
    const rawV1 = target.getItem(STORAGE_KEY_V1);
    if (rawV1) {
      const parsedV1: unknown = JSON.parse(rawV1);
      const migrated = migrateLegacyToV3(parsedV1);
      if (migrated) {
        target.setItem(STORAGE_KEY_BACKUP_V2, rawV1);
        target.setItem(STORAGE_KEY, JSON.stringify(migrated.state));
        return {
          state: migrated.state,
          warning: null,
          migratedFromVersion: migrated.fromVersion,
          backupJson: rawV1,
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
      warning: 'Could not parse persisted browser state. Loaded clean V3.0 defaults.',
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
      target.removeItem(STORAGE_KEY_V2);
      target.removeItem(STORAGE_KEY_V1);
      target.removeItem(STORAGE_KEY_BACKUP_V2);
    } catch {
      // Ignore storage errors gracefully
    }
  }
  return createDefaultState();
}
