import type {
  GovernanceProposal,
  PegHistoryPoint,
  ProtocolState,
  ReserveAsset,
  SettingsState,
} from '../types/protocol';
import { SCHEMA_VERSION, STORAGE_KEY, createDefaultState } from './defaults';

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

export function validateProtocolState(raw: unknown): {
  valid: boolean;
  state: ProtocolState | null;
  error: string | null;
} {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, state: null, error: 'Payload is not a JSON object.' };
  }
  const envelope = raw as Record<string, unknown>;
  const candidate =
    envelope.format === 'pistable-audit-snapshot-v1' &&
    envelope.payload &&
    typeof envelope.payload === 'object'
      ? (envelope.payload as Record<string, unknown>)
      : envelope;

  if (candidate.schemaVersion !== SCHEMA_VERSION) {
    return {
      valid: false,
      state: null,
      error: `Unsupported schemaVersion "${String(candidate.schemaVersion)}" (expected ${SCHEMA_VERSION}).`,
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

export function loadPersistedState(
  storage?: Pick<Storage, 'getItem'>,
): { state: ProtocolState; warning: string | null } {
  const target =
    storage ?? (typeof window !== 'undefined' ? window.localStorage : undefined);
  if (!target) {
    return { state: createDefaultState(), warning: null };
  }
  try {
    const raw = target.getItem(STORAGE_KEY);
    if (!raw) {
      return { state: createDefaultState(), warning: null };
    }
    const parsed: unknown = JSON.parse(raw);
    const check = validateProtocolState(parsed);
    if (!check.valid || !check.state) {
      return {
        state: createDefaultState(),
        warning: `Stored state under ${STORAGE_KEY} failed validation (${check.error}). Loaded clean defaults.`,
      };
    }
    return { state: check.state, warning: null };
  } catch {
    return {
      state: createDefaultState(),
      warning: `Could not parse ${STORAGE_KEY}. Loaded clean defaults.`,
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
    } catch {
      // Ignore storage errors gracefully
    }
  }
  return createDefaultState();
}
