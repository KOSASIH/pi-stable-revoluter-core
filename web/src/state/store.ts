import type {
  GovernanceProposal,
  PegHistoryPoint,
  ProtocolState,
  ReserveAsset,
  SettingsState,
} from '../types/protocol';
import {
  SCHEMA_VERSION,
  STORAGE_KEY,
  STORAGE_KEY_V1,
  createDefaultState,
} from './defaults';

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
      envelope.format === 'pistable-report/2.0') &&
    envelope.payload &&
    typeof envelope.payload === 'object'
  ) {
    return envelope.payload as Record<string, unknown>;
  }
  return envelope;
}

/**
 * Migrate a V1.0 state payload (schemaVersion: 1) cleanly into V2.0 (schemaVersion: "2.0")
 * without losing FX rate, language, reserve basket edits, or governance proposals.
 */
export function migrateV1ToV2(v1Raw: unknown): ProtocolState | null {
  const candidate = extractCandidate(v1Raw);
  if (!candidate || candidate.schemaVersion !== 1) return null;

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
    settings: migratedSettings,
  };
}

export function validateProtocolState(raw: unknown): {
  valid: boolean;
  state: ProtocolState | null;
  error: string | null;
  migratedFromV1?: boolean;
} {
  const candidate = extractCandidate(raw);
  if (!candidate) {
    return { valid: false, state: null, error: 'Payload is not a JSON object.' };
  }

  // Backward-compatible upgrade for V1.0 imports
  if (candidate.schemaVersion === 1) {
    const migrated = migrateV1ToV2(raw);
    if (!migrated) {
      return {
        valid: false,
        state: null,
        error: 'Could not migrate V1.0 payload to schemaVersion "2.0".',
      };
    }
    return { valid: true, state: migrated, error: null, migratedFromV1: true };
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
  migratedFromV1: boolean;
  /** Raw V1.0 JSON captured before migration so users can download a backup */
  v1BackupJson: string | null;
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
      migratedFromV1: false,
      v1BackupJson: null,
    };
  }

  try {
    const rawV2 = target.getItem(STORAGE_KEY);
    if (rawV2) {
      const parsedV2: unknown = JSON.parse(rawV2);
      const check = validateProtocolState(parsedV2);
      if (check.valid && check.state) {
        return {
          state: check.state,
          warning: null,
          migratedFromV1: false,
          v1BackupJson: null,
        };
      }
      return {
        state: createDefaultState(),
        warning: `Stored state under ${STORAGE_KEY} failed validation (${check.error}). Loaded clean V2.0 defaults.`,
        migratedFromV1: false,
        v1BackupJson: null,
      };
    }

    // Attempt automatic backward-compatible migration from pistable_web_v1
    const rawV1 = target.getItem(STORAGE_KEY_V1);
    if (rawV1) {
      const parsedV1: unknown = JSON.parse(rawV1);
      const migrated = migrateV1ToV2(parsedV1);
      if (migrated) {
        // Persist migrated V2 state while retaining V1 key intact as a safety backup
        target.setItem(STORAGE_KEY, JSON.stringify(migrated));
        return {
          state: migrated,
          warning: null,
          migratedFromV1: true,
          v1BackupJson: rawV1,
        };
      }
      return {
        state: createDefaultState(),
        warning: `Detected ${STORAGE_KEY_V1} but could not migrate schema. Loaded clean V2.0 defaults.`,
        migratedFromV1: false,
        v1BackupJson: rawV1,
      };
    }

    return {
      state: createDefaultState(),
      warning: null,
      migratedFromV1: false,
      v1BackupJson: null,
    };
  } catch {
    return {
      state: createDefaultState(),
      warning: `Could not parse persisted browser state. Loaded clean V2.0 defaults.`,
      migratedFromV1: false,
      v1BackupJson: null,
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
      target.removeItem(STORAGE_KEY_V1);
    } catch {
      // Ignore storage errors gracefully
    }
  }
  return createDefaultState();
}
