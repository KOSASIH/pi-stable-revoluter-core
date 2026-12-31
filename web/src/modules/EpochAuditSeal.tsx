import { useState, type ChangeEvent } from 'react';
import {
  CheckCircle2,
  Download,
  Lock,
  Save,
  ShieldAlert,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import {
  GENESIS_EPOCH_PREV_HASH,
  generateLiveEpochSealV9,
  verifyEpochChain,
  verifyEpochSealBundleV9,
  type EpochSealBundleV9,
  type EpochVerificationResult,
} from '../lib/epochSeal';
import type { LedgerEntry } from '../lib/ledgerChain';
import { triggerJsonDownload } from '../lib/snapshot';
import { t } from '../lib/i18n';
import type { LiveRpcConfig, ProtocolState } from '../types/protocol';

interface EpochAuditSealProps {
  state: ProtocolState;
  ledgerEntries: LedgerEntry[];
  rpcConfig: LiveRpcConfig;
  simulationMode: boolean;
  aiDirectSigning: boolean;
  auditorReadOnly: boolean;
  onSaveEpochSeal: (seal: EpochSealBundleV9) => boolean;
}

export function EpochAuditSeal({
  state,
  ledgerEntries,
  rpcConfig,
  simulationMode,
  aiDirectSigning,
  auditorReadOnly,
  onSaveEpochSeal,
}: EpochAuditSealProps) {
  const { locale } = state.settings;
  const [chaosSeed, setChaosSeed] = useState('314159');
  const [sealing, setSealing] = useState(false);
  const [currentSeal, setCurrentSeal] = useState<EpochSealBundleV9 | null>(
    state.epochSeals[state.epochSeals.length - 1] ?? null,
  );
  const [verifierInput, setVerifierInput] = useState('');
  const [verifyResult, setVerifyResult] =
    useState<EpochVerificationResult | null>(null);
  const [chainStatus, setChainStatus] = useState<{
    valid: boolean;
    reason: string;
  } | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(
    null,
  );

  const nextEpochIndex = state.epochSeals.length;
  const prevSealHash =
    nextEpochIndex === 0
      ? GENESIS_EPOCH_PREV_HASH
      : state.epochSeals[nextEpochIndex - 1].sealHash;

  const handleGenerateSeal = async () => {
    setNotice(null);
    const seed = Number.parseInt(chaosSeed.trim(), 10);
    if (!Number.isInteger(seed) || seed < 0) {
      setNotice({
        ok: false,
        message: 'Enter a valid non-negative integer chaos seed.',
      });
      return;
    }
    setSealing(true);
    try {
      const seal = await generateLiveEpochSealV9({
        state,
        ledgerEntries,
        rpcConfig,
        simulationMode,
        aiDirectSigning,
        epochIndex: nextEpochIndex,
        prevEpochSealHash: prevSealHash,
        chaosSeed: seed,
      });
      setCurrentSeal(seal);
      setVerifierInput(JSON.stringify(seal, null, 2));
      const check = await verifyEpochSealBundleV9(seal, {
        expectedEpochIndex: nextEpochIndex,
        expectedPrevSealHash: prevSealHash,
      });
      setVerifyResult(check);
    } finally {
      setSealing(false);
    }
  };

  const handleCommitSeal = () => {
    if (!currentSeal) return;
    const allowed = onSaveEpochSeal(currentSeal);
    if (allowed) {
      setNotice({
        ok: true,
        message: `Epoch #${currentSeal.epochIndex} sealed and chained under pistable_web_v11.`,
      });
    } else {
      setNotice({
        ok: false,
        message:
          'Persisting new epoch seals is blocked in Auditor Read-Only mode. Generation, verification, and export stay active.',
      });
    }
  };

  const handleExportSeal = () => {
    if (!currentSeal) return;
    triggerJsonDownload(
      `pistable-epoch-seal-v9-epoch-${currentSeal.epochIndex}.json`,
      JSON.stringify(currentSeal, null, 2),
    );
  };

  const handleVerifyPasted = async () => {
    if (!verifierInput.trim()) {
      setVerifyResult({
        valid: false,
        reason: 'Paste or upload a pistable-epoch-seal/9.0 JSON bundle first.',
        tamperedLayer: null,
        epochMismatch: false,
      });
      return;
    }
    try {
      const parsed: unknown = JSON.parse(verifierInput);
      const check = await verifyEpochSealBundleV9(parsed);
      setVerifyResult(check);
    } catch {
      setVerifyResult({
        valid: false,
        reason: 'Malformed JSON payload — unable to parse epoch seal.',
        tamperedLayer: null,
        epochMismatch: false,
      });
    }
  };

  const handleSimulateLayerTamper = async () => {
    if (!currentSeal) return;
    const tampered: EpochSealBundleV9 = JSON.parse(
      JSON.stringify(currentSeal),
    ) as EpochSealBundleV9;
    const target = tampered.layers[tampered.layers.length - 1];
    const firstChar = target.digest[0] === 'a' ? 'b' : 'a';
    target.digest = `${firstChar}${target.digest.slice(1)}`;
    setVerifierInput(JSON.stringify(tampered, null, 2));
    const check = await verifyEpochSealBundleV9(tampered);
    setVerifyResult(check);
  };

  const handleUploadSeal = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setVerifierInput(text);
    try {
      const parsed: unknown = JSON.parse(text);
      const check = await verifyEpochSealBundleV9(parsed);
      setVerifyResult(check);
    } catch {
      setVerifyResult({
        valid: false,
        reason: 'Uploaded file contains invalid JSON.',
        tamperedLayer: null,
        epochMismatch: false,
      });
    }
    e.target.value = '';
  };

  const handleVerifyStoredChain = async () => {
    const result = await verifyEpochChain(state.epochSeals);
    setChainStatus({ valid: result.valid, reason: result.reason });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">
            {t(locale, 'epochsTitle')}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {t(locale, 'epochsSubtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            inputMode="numeric"
            value={chaosSeed}
            onChange={(e) => setChaosSeed(e.target.value)}
            aria-label="Chaos seed for epoch seal"
            className="w-28 rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
          />
          <button
            type="button"
            disabled={sealing}
            onClick={() => void handleGenerateSeal()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-60 whitespace-nowrap"
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {sealing ? 'Sealing...' : t(locale, 'generateEpochSealBtn')}
          </button>
          <button
            type="button"
            disabled={!currentSeal}
            onClick={handleCommitSeal}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle disabled:opacity-50 whitespace-nowrap"
          >
            {auditorReadOnly ? (
              <Lock className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
            ) : (
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Commit Epoch
          </button>
          <button
            type="button"
            disabled={!currentSeal}
            onClick={handleExportSeal}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {t(locale, 'exportEpochSeal')}
          </button>
        </div>
      </div>

      {notice && (
        <p
          className={`rounded-lg border px-4 py-2.5 text-xs ${
            notice.ok
              ? 'border-nominal/30 bg-nominal-soft text-nominal'
              : 'border-warning/40 bg-warning-soft text-warning'
          }`}
        >
          {notice.message}
        </p>
      )}

      {/* Active Epoch Summary */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-lg border border-line bg-surface p-5">
          <p className="text-xs font-medium text-ink-subtle">Next Epoch Index</p>
          <p className="mt-2 font-mono text-xl font-semibold text-ink tabular-nums">
            #{nextEpochIndex}
          </p>
          <p className="mt-1 font-mono text-xs text-ink-muted truncate">
            prev: {prevSealHash === GENESIS_EPOCH_PREV_HASH ? 'genesis' : `${prevSealHash.slice(0, 14)}…`}
          </p>
        </div>
        <div className="rounded-lg border border-line bg-surface p-5">
          <p className="text-xs font-medium text-ink-subtle">
            Master Merkle Root (10 Layers)
          </p>
          <p className="mt-2 font-mono text-sm font-semibold text-ink truncate">
            {currentSeal ? `${currentSeal.masterMerkleRoot.slice(0, 22)}…` : '—'}
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            Seals V2.0–V11.0 bundle digests
          </p>
        </div>
        <div className="rounded-lg border border-line bg-surface p-5">
          <p className="text-xs font-medium text-ink-subtle">
            Stored Epoch Chain
          </p>
          <p className="mt-2 font-mono text-xl font-semibold text-ink tabular-nums">
            {state.epochSeals.length} epoch(s)
          </p>
          <button
            type="button"
            onClick={() => void handleVerifyStoredChain()}
            className="mt-1 text-xs font-semibold text-accent hover:underline"
          >
            Verify Full Chain
          </button>
        </div>
      </div>

      {chainStatus && (
        <p
          className={`rounded-lg border px-4 py-2.5 text-xs ${
            chainStatus.valid
              ? 'border-nominal/30 bg-nominal-soft text-nominal'
              : 'border-critical/40 bg-critical-soft text-critical'
          }`}
        >
          {chainStatus.reason}
        </p>
      )}

      {/* Sealed Layer Matrix */}
      {currentSeal && (
        <div className="overflow-hidden rounded-lg border border-line bg-surface">
          <div className="border-b border-line px-6 py-4">
            <h2 className="text-sm font-semibold text-ink">
              Sealed Bundle Layers — Epoch #{currentSeal.epochIndex}
            </h2>
            <p className="mt-0.5 font-mono text-xs text-ink-subtle">
              sealHash: {currentSeal.sealHash}
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-surface-subtle text-ink-subtle">
                <tr>
                  <th className="px-6 py-3 font-medium">Layer</th>
                  <th className="px-6 py-3 font-medium">Schema Format</th>
                  <th className="px-6 py-3 font-medium">Digest</th>
                  <th className="px-6 py-3 font-medium">Merkle Leaf Hash</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line font-mono">
                {currentSeal.layers.map((layer) => {
                  const isTampered = verifyResult?.tamperedLayer === layer.layer;
                  return (
                    <tr
                      key={layer.layer}
                      className={isTampered ? 'bg-critical-soft' : undefined}
                    >
                      <td className="px-6 py-3 font-semibold text-ink">
                        {layer.layer}
                      </td>
                      <td className="px-6 py-3 text-ink-muted">
                        {layer.schemaFormat}
                      </td>
                      <td className="px-6 py-3 text-ink-muted">
                        {layer.digest.slice(0, 18)}…
                      </td>
                      <td className="px-6 py-3 text-ink-muted">
                        {layer.leafHash.slice(0, 18)}…
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Cross-Epoch Offline Verifier */}
      <div className="rounded-lg border border-line bg-surface p-6 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-ink">
              Interactive Cross-Epoch Verifier
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Validates Draft 2020-12 schema, recomputes SHA-256 Merkle master root, and pinpoints tampered layers.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Upload Seal JSON
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleUploadSeal(e)}
                className="sr-only"
              />
            </label>
            <button
              type="button"
              disabled={!currentSeal}
              onClick={() => void handleSimulateLayerTamper()}
              className="rounded-lg border border-warning/40 bg-warning-soft px-3 py-1.5 text-xs font-semibold text-warning disabled:opacity-50 whitespace-nowrap"
            >
              Simulate 1-Char Tamper
            </button>
            <button
              type="button"
              onClick={() => void handleVerifyPasted()}
              className="rounded-lg bg-accent px-4 py-1.5 text-xs font-semibold text-white hover:bg-accent-hover whitespace-nowrap"
            >
              Verify Epoch Seal
            </button>
          </div>
        </div>

        <textarea
          value={verifierInput}
          onChange={(e) => setVerifierInput(e.target.value)}
          rows={9}
          placeholder='Paste a pistable-epoch-seal/9.0 JSON bundle to verify offline...'
          aria-label="Epoch seal JSON verifier input"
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
