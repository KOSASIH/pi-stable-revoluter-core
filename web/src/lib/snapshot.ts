import type { ProtocolState } from '../types/protocol';
import { PEG_USD_MICRO } from './microMath';

/**
 * Recursively sort object keys so JSON audit snapshots are byte-deterministic.
 */
export function canonicalizeForJson(value: unknown): unknown {
  if (typeof value === 'bigint') return value.toString();
  if (Array.isArray(value)) return value.map((item) => canonicalizeForJson(item));
  if (value !== null && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    const keys = Object.keys(value as Record<string, unknown>).sort();
    for (const key of keys) {
      sorted[key] = canonicalizeForJson((value as Record<string, unknown>)[key]);
    }
    return sorted;
  }
  return value;
}

export interface AuditSnapshotEnvelope {
  format: 'pistable-audit-snapshot-v1' | 'pistable-report/2.0';
  aiDirectSigning: false;
  pegUsdMicro: string;
  schemaVersion: string | number;
  sha256: string;
  payload: unknown;
}

export async function computeSha256Hex(input: string): Promise<string> {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    globalThis.crypto.subtle &&
    typeof TextEncoder !== 'undefined'
  ) {
    const bytes = new TextEncoder().encode(input);
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic FNV-1a fallback when Web Crypto subtle API is unavailable
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

export async function buildDeterministicAuditJson(
  state: ProtocolState,
): Promise<string> {
  const canonicalPayload = canonicalizeForJson(state);
  const canonicalString = JSON.stringify(canonicalPayload);
  const sha256 = await computeSha256Hex(canonicalString);

  const envelope: AuditSnapshotEnvelope = {
    format: 'pistable-report/2.0',
    aiDirectSigning: false,
    pegUsdMicro: PEG_USD_MICRO.toString(),
    schemaVersion: state.schemaVersion,
    sha256,
    payload: canonicalPayload,
  };

  return JSON.stringify(envelope, null, 2);
}

/**
 * Build a verifiable pistable-report/2.0 JSON bundle for arbitrary stress/audit payloads.
 */
export async function buildPistableReportV2(
  reportType: string,
  payload: unknown,
): Promise<{ json: string; sha256: string }> {
  const canonicalPayload = canonicalizeForJson({
    reportType,
    aiDirectSigning: false,
    pegUsdMicro: PEG_USD_MICRO.toString(),
    data: payload,
  });
  const canonicalString = JSON.stringify(canonicalPayload);
  const sha256 = await computeSha256Hex(canonicalString);

  const envelope: AuditSnapshotEnvelope = {
    format: 'pistable-report/2.0',
    aiDirectSigning: false,
    pegUsdMicro: PEG_USD_MICRO.toString(),
    schemaVersion: '2.0',
    sha256,
    payload: canonicalPayload,
  };

  return {
    json: JSON.stringify(envelope, null, 2),
    sha256,
  };
}

export function triggerJsonDownload(filename: string, contents: string): void {
  const blob = new Blob([contents], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
