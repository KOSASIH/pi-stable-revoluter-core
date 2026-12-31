import { useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Lock,
  Save,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  DEFAULT_KEY_EPOCH_ID,
  exportZkPqBundleV11,
  generateZkSolvencyProof,
  verifyRedactedSolvencyProof,
  verifySelectiveDisclosureWitness,
  type ZkParticipantWitness,
  type ZkSolvencyArtifacts,
  type ZkVerificationResult,
} from '../lib/zkPqEngine';
import {
  DEFAULT_USD_TO_IDR_RATE,
  formatBps,
  formatCurrencyFromUsdMicro,
  toBigIntSafe,
} from '../lib/microMath';
import { triggerJsonDownload } from '../lib/snapshot';
import { t } from '../lib/i18n';
import type { ProtocolState, ZkProofSnapshotMeta } from '../types/protocol';

interface ZkSolvencyStudioProps {
  state: ProtocolState;
  auditorReadOnly: boolean;
  onSaveZkSnapshot: (meta: ZkProofSnapshotMeta) => boolean;
}

export function ZkSolvencyStudio({
  state,
  auditorReadOnly,
  onSaveZkSnapshot,
}: ZkSolvencyStudioProps) {
  const { locale, currency } = state.settings;
  const fxRate = toBigIntSafe(state.settings.usdToIdrRate, DEFAULT_USD_TO_IDR_RATE);

  const [seedInput, setSeedInput] = useState('314159');
  const [generating, setGenerating] = useState(false);
  const [artifacts, setArtifacts] = useState<ZkSolvencyArtifacts | null>(null);
  const [verifyResult, setVerifyResult] = useState<ZkVerificationResult | null>(null);
  const [disclosedAccountId, setDisclosedAccountId] = useState<string | null>(null);
  const [disclosureResult, setDisclosureResult] = useState<{
    valid: boolean;
    matchedRefId: string | null;
    reason: string;
  } | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);

  const handleGenerate = async () => {
    setNotice(null);
    setDisclosureResult(null);
    setDisclosedAccountId(null);
    const seed = Number.parseInt(seedInput.trim(), 10);
    if (!Number.isInteger(seed) || seed < 0) {
      setNotice({
        ok: false,
        message: 'Enter a valid non-negative integer seed.',
      });
      return;
    }
    setGenerating(true);
    try {
      const next = await generateZkSolvencyProof({ state, seed });
      setArtifacts(next);
      const check = await verifyRedactedSolvencyProof(
        next.publicProof,
        next.witnesses,
      );
      setVerifyResult(check);
    } finally {
      setGenerating(false);
    }
  };

  const handleTamperOneMicro = async () => {
    if (!artifacts) return;
    setNotice(null);
    const tamperedWitnesses: ZkParticipantWitness[] = artifacts.witnesses.map(
      (w, idx) =>
        idx === 0
          ? { ...w, amountMicro: (toBigIntSafe(w.amountMicro) + 1n).toString() }
          : w,
    );
    const check = await verifyRedactedSolvencyProof(
      artifacts.publicProof,
      tamperedWitnesses,
    );
    setVerifyResult(check);
  };

  const handleToggleDisclose = async (accountId: string) => {
    if (!artifacts) return;
    if (disclosedAccountId === accountId) {
      setDisclosedAccountId(null);
      setDisclosureResult(null);
      return;
    }
    const witness = artifacts.witnesses.find((w) => w.accountId === accountId);
    if (!witness) return;
    setDisclosedAccountId(accountId);
    const res = await verifySelectiveDisclosureWitness(
      artifacts.publicProof,
      witness,
    );
    setDisclosureResult(res);
  };

  const handleSaveSnapshot = () => {
    if (!artifacts) return;
    const { publicProof } = artifacts;
    const meta: ZkProofSnapshotMeta = {
      id: `zk-${Date.now()}`,
      generatedAt: new Date().toISOString(),
      seed: publicProof.seed,
      coverageRatioBps: publicProof.coverageRatioBps,
      solvent: publicProof.solvent,
      redactedCount: publicProof.redactedCount,
      commitmentMerkleRoot: publicProof.commitmentMerkleRoot,
      proofDigest: publicProof.proofDigest,
      keyEpochId: DEFAULT_KEY_EPOCH_ID,
      cryptoMode: 'SIM-NON-LIVE',
    };
    const allowed = onSaveZkSnapshot(meta);
    if (allowed) {
      setNotice({
        ok: true,
        message: 'Redacted ZK solvency snapshot saved under pistable_web_v11.',
      });
    } else {
      setNotice({
        ok: false,
        message:
          'Saving ZK proof snapshots is blocked in Auditor Read-Only mode. Proof generation, selective disclosure, and JSON export remain active.',
      });
    }
  };

  const handleExportBundle = async () => {
    const seed = Number.parseInt(seedInput.trim(), 10);
    const validSeed = Number.isInteger(seed) && seed >= 0 ? seed : 314159;
    const bundle = await exportZkPqBundleV11({
      state,
      seed: validSeed,
    });
    triggerJsonDownload(
      `pistable-zk-pq-bundle-v11-seed-${validSeed}.json`,
      JSON.stringify(bundle, null, 2),
    );
  };

  const disclosedWitness = artifacts?.witnesses.find(
    (w) => w.accountId === disclosedAccountId,
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">
            {t(locale, 'zkTitle')}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {t(locale, 'zkSubtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            inputMode="numeric"
            value={seedInput}
            onChange={(e) => setSeedInput(e.target.value)}
            aria-label="Deterministic blinding salt seed"
            className="w-28 rounded-lg border border-line bg-surface px-3 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
          />
          <button
            type="button"
            disabled={generating}
            onClick={() => void handleGenerate()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-60 whitespace-nowrap"
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {generating ? 'Proving...' : t(locale, 'generateZkProofBtn')}
          </button>
          <button
            type="button"
            disabled={!artifacts}
            onClick={handleSaveSnapshot}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle disabled:opacity-50 whitespace-nowrap"
          >
            {auditorReadOnly ? (
              <Lock className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
            ) : (
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Save Snapshot
          </button>
          <button
            type="button"
            onClick={() => void handleExportBundle()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {t(locale, 'exportZkPqBundle')}
          </button>
        </div>
      </div>

      {/* Honest Simulation Disclaimer */}
      <div className="rounded-lg border border-warning/40 bg-warning-soft px-4 py-3 text-xs text-ink">
        <span className="font-mono font-semibold text-warning">
          cryptoMode: &quot;SIM-NON-LIVE&quot; · SIMULATION / SANDBOX
        </span>{' '}
        — Models salted SHA-256 hiding commitments and redacted aggregate solvency verification strictly in browser memory. Does not claim production Groth16/PLONK soundness or mainnet custody.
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

      {/* Aggregate Solvency Summary */}
      {artifacts && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div className="rounded-lg border border-line bg-surface p-5">
              <p className="text-xs font-medium text-ink-subtle">
                Verified Reserves (Aggregate)
              </p>
              <p className="mt-2 font-mono text-base font-semibold text-ink tabular-nums">
                {formatCurrencyFromUsdMicro(
                  toBigIntSafe(artifacts.publicProof.totalVerifiedReserveMicro),
                  currency,
                  fxRate,
                )}
              </p>
            </div>
            <div className="rounded-lg border border-line bg-surface p-5">
              <p className="text-xs font-medium text-ink-subtle">
                Total Liabilities (Aggregate)
              </p>
              <p className="mt-2 font-mono text-base font-semibold text-ink tabular-nums">
                {formatCurrencyFromUsdMicro(
                  toBigIntSafe(artifacts.publicProof.totalLiabilityMicro),
                  currency,
                  fxRate,
                )}
              </p>
            </div>
            <div className="rounded-lg border border-line bg-surface p-5">
              <p className="text-xs font-medium text-ink-subtle">
                Coverage Ratio (≥ 10,000 bps)
              </p>
              <p
                className={`mt-2 font-mono text-base font-semibold tabular-nums ${
                  artifacts.publicProof.solvent ? 'text-nominal' : 'text-critical'
                }`}
              >
                {formatBps(toBigIntSafe(artifacts.publicProof.coverageRatioBps))}
              </p>
            </div>
            <div className="rounded-lg border border-line bg-surface p-5">
              <p className="text-xs font-medium text-ink-subtle">
                Redacted Commitments
              </p>
              <p className="mt-2 font-mono text-base font-semibold text-ink tabular-nums">
                {artifacts.publicProof.redactedCount} hidden
              </p>
              <p className="mt-0.5 text-xs text-ink-muted">
                All balances ≥ 0n
              </p>
            </div>
          </div>

          {/* Verifier Banner */}
          {verifyResult && (
            <div
              className={`flex flex-col gap-3 rounded-lg border px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between ${
                verifyResult.valid
                  ? 'border-nominal/30 bg-nominal-soft text-nominal'
                  : 'border-critical/40 bg-critical-soft text-critical'
              }`}
            >
              <div className="flex items-start gap-2">
                {verifyResult.valid ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                ) : (
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                <span>{verifyResult.reason}</span>
              </div>
              <button
                type="button"
                onClick={() => void handleTamperOneMicro()}
                className="shrink-0 rounded-lg border border-warning/40 bg-surface px-3 py-1.5 font-semibold text-warning hover:bg-warning-soft whitespace-nowrap"
              >
                Simulate +1 Micro-Unit Tamper
              </button>
            </div>
          )}

          {/* Redacted Commitments & Selective Disclosure Table */}
          <div className="overflow-hidden rounded-lg border border-line bg-surface">
            <div className="border-b border-line px-6 py-4">
              <h2 className="text-sm font-semibold text-ink">
                Redacted Public Commitments & Selective Disclosure
              </h2>
              <p className="mt-0.5 font-mono text-xs text-ink-subtle truncate">
                root: {artifacts.publicProof.commitmentMerkleRoot}
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-line bg-surface-subtle text-ink-subtle">
                  <tr>
                    <th className="px-6 py-3 font-medium">Public Ref</th>
                    <th className="px-6 py-3 font-medium">Bucket</th>
                    <th className="px-6 py-3 font-medium">Commitment (C_i)</th>
                    <th className="px-6 py-3 font-medium">Public Balance</th>
                    <th className="px-6 py-3 text-right font-medium">
                      Selective Disclosure
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {artifacts.publicProof.commitments.map((c, idx) => {
                    const witness = artifacts.witnesses[idx];
                    const isDisclosed = disclosedAccountId === witness.accountId;
                    const isTampered = verifyResult?.tamperedRefId === c.refId;
                    return (
                      <tr
                        key={c.refId}
                        className={isTampered ? 'bg-critical-soft' : undefined}
                      >
                        <td className="px-6 py-3 font-mono font-semibold text-ink">
                          {c.refId}
                        </td>
                        <td className="px-6 py-3 uppercase text-ink-muted">
                          {c.bucketType}
                        </td>
                        <td className="px-6 py-3 font-mono text-ink-muted">
                          {c.commitment.slice(0, 20)}…
                        </td>
                        <td className="px-6 py-3 font-mono text-ink">
                          {isDisclosed ? (
                            <span className="font-semibold text-accent">
                              {formatCurrencyFromUsdMicro(
                                toBigIntSafe(witness.amountMicro),
                                currency,
                                fxRate,
                              )}
                            </span>
                          ) : (
                            <span className="text-ink-subtle">REDACTED</span>
                          )}
                        </td>
                        <td className="px-6 py-3 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              void handleToggleDisclose(witness.accountId)
                            }
                            className="inline-flex items-center gap-1 rounded border border-line bg-surface px-2.5 py-1 font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap"
                          >
                            {isDisclosed ? (
                              <>
                                <EyeOff className="h-3 w-3" aria-hidden="true" />
                                Hide Witness
                              </>
                            ) : (
                              <>
                                <Eye className="h-3 w-3" aria-hidden="true" />
                                Reveal Only This
                              </>
                            )}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {disclosedWitness && disclosureResult && (
            <div className="rounded-lg border border-accent/30 bg-accent-soft p-5 space-y-2 text-xs">
              <p className="font-semibold text-ink">
                Single-Account Selective Disclosure Witness —{' '}
                <span className="font-mono">{disclosedWitness.accountId}</span>
              </p>
              <p className="text-ink-muted">{disclosureResult.reason}</p>
              <div className="grid grid-cols-1 gap-2 pt-1 font-mono sm:grid-cols-2">
                <p className="truncate text-ink">
                  amountMicro: {disclosedWitness.amountMicro}
                </p>
                <p className="truncate text-ink-muted">
                  saltHex: {disclosedWitness.blindingSaltHex.slice(0, 28)}…
                </p>
              </div>
              <p className="text-ink-subtle">
                All {artifacts.publicProof.redactedCount - 1} sibling participant balances remain redacted.
              </p>
            </div>
          )}
        </>
      )}

      {/* Saved ZK Snapshots History */}
      <div className="overflow-hidden rounded-lg border border-line bg-surface">
        <div className="border-b border-line px-6 py-4">
          <h2 className="text-sm font-semibold text-ink">
            Saved ZK Proof Snapshots ({state.zkSnapshots.length})
          </h2>
        </div>
        {state.zkSnapshots.length === 0 ? (
          <p className="px-6 py-6 text-xs text-ink-muted">
            No saved ZK solvency proof snapshots yet. Click &ldquo;{t(locale, 'generateZkProofBtn')}&rdquo; to create and verify one.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-surface-subtle text-ink-subtle">
                <tr>
                  <th className="px-6 py-3 font-medium">Timestamp</th>
                  <th className="px-6 py-3 font-medium">Seed</th>
                  <th className="px-6 py-3 font-medium">Coverage</th>
                  <th className="px-6 py-3 font-medium">Mode</th>
                  <th className="px-6 py-3 font-medium">Commitment Root</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line font-mono">
                {state.zkSnapshots.map((snap) => (
                  <tr key={snap.id}>
                    <td className="px-6 py-3 text-ink">{snap.generatedAt}</td>
                    <td className="px-6 py-3 text-ink-muted">{snap.seed}</td>
                    <td
                      className={`px-6 py-3 font-semibold ${
                        snap.solvent ? 'text-nominal' : 'text-critical'
                      }`}
                    >
                      {formatBps(toBigIntSafe(snap.coverageRatioBps))}
                    </td>
                    <td className="px-6 py-3 text-warning">{snap.cryptoMode}</td>
                    <td className="px-6 py-3 text-ink-muted">
                      {snap.commitmentMerkleRoot.slice(0, 18)}…
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
