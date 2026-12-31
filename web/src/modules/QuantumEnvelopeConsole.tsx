import { useState, type ChangeEvent } from 'react';
import {
  CheckCircle2,
  Download,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  DEFAULT_KEY_EPOCH_ID,
  buildHybridPqEnvelope,
  exportZkPqBundleV11,
  generateZkSolvencyProof,
  simulateDowngradeAttack,
  verifyHybridPqEnvelope,
  type DowngradeAttackMode,
  type HybridPqEnvelope,
  type PqEnvelopeVerificationResult,
} from '../lib/zkPqEngine';
import { triggerJsonDownload } from '../lib/snapshot';
import { t } from '../lib/i18n';
import type { ProtocolState } from '../types/protocol';

interface QuantumEnvelopeConsoleProps {
  state: ProtocolState;
  auditorReadOnly: boolean;
}

export function QuantumEnvelopeConsole({
  state,
  auditorReadOnly,
}: QuantumEnvelopeConsoleProps) {
  const { locale } = state.settings;
  const [keyEpochId, setKeyEpochId] = useState(DEFAULT_KEY_EPOCH_ID);
  const [envelope, setEnvelope] = useState<HybridPqEnvelope | null>(null);
  const [verifierInput, setVerifierInput] = useState('');
  const [verifyResult, setVerifyResult] =
    useState<PqEnvelopeVerificationResult | null>(null);
  const [busy, setBusy] = useState(false);

  const handleBuildEnvelope = async () => {
    setBusy(true);
    try {
      const { publicProof } = await generateZkSolvencyProof({
        state,
        seed: 314159,
      });
      const built = await buildHybridPqEnvelope({
        payloadSha256: publicProof.proofDigest,
        keyEpochId: keyEpochId.trim() || DEFAULT_KEY_EPOCH_ID,
      });
      setEnvelope(built);
      setVerifierInput(JSON.stringify(built, null, 2));
      setVerifyResult(await verifyHybridPqEnvelope(built));
    } finally {
      setBusy(false);
    }
  };

  const handleSimulateDowngrade = async (mode: DowngradeAttackMode) => {
    if (!envelope) return;
    const attacked = simulateDowngradeAttack(envelope, mode);
    setVerifierInput(JSON.stringify(attacked, null, 2));
    setVerifyResult(await verifyHybridPqEnvelope(attacked));
  };

  const handleVerifyPasted = async () => {
    if (!verifierInput.trim()) {
      setVerifyResult({
        valid: false,
        reason: 'Paste or upload a hybrid PQ envelope JSON object first.',
        downgradeDetected: false,
        missingClassicalLeg: false,
        missingPostQuantumLeg: false,
      });
      return;
    }
    try {
      const parsed = JSON.parse(verifierInput) as HybridPqEnvelope;
      setVerifyResult(await verifyHybridPqEnvelope(parsed));
    } catch {
      setVerifyResult({
        valid: false,
        reason: 'Malformed JSON — unable to parse hybrid PQ envelope.',
        downgradeDetected: false,
        missingClassicalLeg: false,
        missingPostQuantumLeg: false,
      });
    }
  };

  const handleUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setVerifierInput(text);
    try {
      const parsed = JSON.parse(text) as { pqEnvelope?: HybridPqEnvelope } & HybridPqEnvelope;
      const target = parsed.pqEnvelope ?? parsed;
      setVerifyResult(await verifyHybridPqEnvelope(target));
    } catch {
      setVerifyResult({
        valid: false,
        reason: 'Uploaded file contains invalid JSON.',
        downgradeDetected: false,
        missingClassicalLeg: false,
        missingPostQuantumLeg: false,
      });
    }
    e.target.value = '';
  };

  const handleExportCombinedBundle = async () => {
    const bundle = await exportZkPqBundleV11({
      state,
      seed: 314159,
      keyEpochId: keyEpochId.trim() || DEFAULT_KEY_EPOCH_ID,
    });
    triggerJsonDownload(
      `pistable-zk-pq-bundle-v11-${bundle.pqEnvelope.keyEpochId.toLowerCase()}.json`,
      JSON.stringify(bundle, null, 2),
    );
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">
            {t(locale, 'pqTitle')}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {t(locale, 'pqSubtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={keyEpochId}
            onChange={(e) => setKeyEpochId(e.target.value)}
            aria-label="Key epoch identifier"
            className="w-44 rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleBuildEnvelope()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-60 whitespace-nowrap"
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {busy ? 'Wrapping...' : t(locale, 'wrapPqEnvelopeBtn')}
          </button>
          <button
            type="button"
            onClick={() => void handleExportCombinedBundle()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {t(locale, 'exportZkPqBundle')}
          </button>
        </div>
      </div>

      {/* Honest Disclaimer */}
      <div className="rounded-lg border border-warning/40 bg-warning-soft px-4 py-3 text-xs text-ink">
        <span className="font-mono font-semibold text-warning">
          cryptoMode: &quot;SIM-NON-LIVE&quot; · agilityPolicy: &quot;REQUIRE_BOTH_LEGS&quot;
        </span>{' '}
        — Simulated Ed25519 + ML-DSA-65 envelope descriptors for protocol agility and downgrade-attack testing only. Does not claim FIPS 204 HSM custody or live signing keys.
        {auditorReadOnly && ' Runs strictly read-only in Auditor mode.'}
      </div>

      {/* Active Envelope Legs */}
      {envelope && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {envelope.legs.map((leg) => (
            <div
              key={leg.algorithm}
              className="rounded-lg border border-line bg-surface p-5 space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-sm font-semibold text-ink">
                  {leg.algorithm}
                </span>
                <span className="font-mono text-xs text-nominal">
                  {leg.status}
                </span>
              </div>
              <p className="text-xs text-ink-muted">
                Leg type: <span className="font-mono">{leg.legType}</span>
              </p>
              <p className="font-mono text-xs text-ink-subtle truncate">
                keyId: {leg.keyId}
              </p>
              <p className="font-mono text-xs text-ink-subtle truncate">
                sigSim: {leg.signatureSimHex.slice(0, 28)}…
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Downgrade Attack Simulator & Offline Verifier */}
      <div className="rounded-lg border border-line bg-surface p-6 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-ink">
              Downgrade Attack Simulator & Policy Verifier
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Policy engine requires both <span className="font-mono">Ed25519</span> and <span className="font-mono">ML-DSA-65</span> legs simultaneously.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Upload JSON
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleUpload(e)}
                className="sr-only"
              />
            </label>
            <button
              type="button"
              disabled={!envelope}
              onClick={() => void handleSimulateDowngrade('strip_pq')}
              className="rounded-lg border border-warning/40 bg-warning-soft px-3 py-1.5 text-xs font-semibold text-warning disabled:opacity-50 whitespace-nowrap"
            >
              Strip ML-DSA-65
            </button>
            <button
              type="button"
              disabled={!envelope}
              onClick={() => void handleSimulateDowngrade('swap_alg')}
              className="rounded-lg border border-warning/40 bg-warning-soft px-3 py-1.5 text-xs font-semibold text-warning disabled:opacity-50 whitespace-nowrap"
            >
              Swap Alg ID
            </button>
            <button
              type="button"
              onClick={() => void handleVerifyPasted()}
              className="rounded-lg bg-accent px-4 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover whitespace-nowrap"
            >
              Verify Envelope
            </button>
          </div>
        </div>

        <textarea
          value={verifierInput}
          onChange={(e) => setVerifierInput(e.target.value)}
          rows={10}
          placeholder='Generate or paste a hybrid Ed25519 + ML-DSA-65 SIM-NON-LIVE envelope JSON...'
          aria-label="Hybrid PQ envelope JSON input"
          className="w-full rounded-lg border border-line bg-canvas p-3 font-mono text-xs text-ink focus:border-accent focus:outline-none"
        />

        {verifyResult && (
          <div
            className={`flex items-start gap-2 rounded-lg border px-4 py-3 text-xs ${
              verifyResult.valid
                ? 'border-nominal/30 bg-nominal-soft text-nominal'
                : 'border-critical/40 bg-critical-soft text-critical'
            }`}
          >
            {verifyResult.valid ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{verifyResult.reason}</span>
          </div>
        )}
      </div>
    </div>
  );
}
