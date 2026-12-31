import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Download, Upload, ShieldAlert, CheckCircle2 } from 'lucide-react';
import {
  buildReserveMerkleTree,
  verifyMerkleInclusionProof,
  verifyPorBundleIntegrity,
  type ReserveMerkleBundle,
} from '../lib/merkleProof';
import {
  formatBps,
  formatCurrencyFromUsdMicro,
  parseIntegerToBigInt,
  toBigIntSafe,
} from '../lib/microMath';
import { triggerJsonDownload } from '../lib/snapshot';
import { t } from '../lib/i18n';
import type { ProtocolState } from '../types/protocol';

interface ReserveProofVerifierProps {
  state: ProtocolState;
}

const STALE_FEED_THRESHOLD_HOURS = 24;

export function ReserveProofVerifier({ state }: ReserveProofVerifierProps) {
  const { locale, currency } = state.settings;
  const fxRate = parseIntegerToBigInt(state.settings.usdToIdrRate, 16_000n);
  const supplyPiMicro = toBigIntSafe(state.circulatingSupplyPiMicro);

  const [bundle, setBundle] = useState<ReserveMerkleBundle | null>(null);
  const [tamperedBundle, setTamperedBundle] =
    useState<ReserveMerkleBundle | null>(null);
  const [tamperAssetId, setTamperAssetId] = useState<string | null>(null);
  const [verifiedLeaves, setVerifiedLeaves] = useState<Record<string, boolean>>({});
  const [importStatus, setImportStatus] = useState<{
    valid: boolean;
    reason: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let active = true;
    const build = async () => {
      const next = await buildReserveMerkleTree(state.reserves, supplyPiMicro);
      if (!active) return;
      setBundle(next);

      const leafChecks: Record<string, boolean> = {};
      for (const leaf of next.leaves) {
        const proof = next.proofs[leaf.assetId];
        leafChecks[leaf.assetId] = await verifyMerkleInclusionProof(
          leaf.leafHash,
          proof.steps,
          next.merkleRoot,
        );
      }
      if (active) {
        setVerifiedLeaves(leafChecks);
        setTamperedBundle(null);
        setTamperAssetId(null);
      }
    };
    void build();
    return () => {
      active = false;
    };
  }, [state.reserves, supplyPiMicro]);

  const handleTamperTest = async () => {
    if (!bundle || bundle.leaves.length === 0) return;
    const targetId = bundle.leaves[0].assetId;
    const altered = await buildReserveMerkleTree(
      state.reserves,
      supplyPiMicro,
      bundle.timestamp,
      targetId,
    );
    setTamperedBundle(altered);
    setTamperAssetId(targetId);
  };

  const handleExportBundle = () => {
    if (!bundle) return;
    const stamp = new Date().toISOString().slice(0, 10);
    triggerJsonDownload(
      `pistable-por-bundle-3.0-${stamp}.json`,
      JSON.stringify(bundle, null, 2),
    );
  };

  const handleImportVerify = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      void (async () => {
        try {
          const parsed: unknown = JSON.parse(String(reader.result));
          const result = await verifyPorBundleIntegrity(parsed);
          setImportStatus(result);
        } catch {
          setImportStatus({
            valid: false,
            reason: 'Malformed JSON file.',
          });
        }
      })();
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const nowMs = Date.now();

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {t(locale, 'porTitle')}
          </h1>
          <p className="max-w-2xl text-sm text-ink-muted">
            {t(locale, 'porSubtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            {t(locale, 'verifyPorBundle')}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportVerify}
            className="hidden"
          />
          <button
            type="button"
            disabled={!bundle}
            onClick={handleExportBundle}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            {t(locale, 'exportPorBundle')}
          </button>
        </div>
      </div>

      {importStatus && (
        <div
          className={`rounded-lg border px-4 py-2.5 text-xs font-medium ${
            importStatus.valid
              ? 'border-nominal/30 bg-nominal-soft text-nominal'
              : 'border-critical/30 bg-critical-soft text-critical'
          }`}
        >
          {importStatus.valid ? 'VERIFIED: ' : 'INVALID: '}
          {importStatus.reason}
        </div>
      )}

      {/* Root & Coverage Summary */}
      <div className="grid grid-cols-1 divide-y divide-line rounded-lg border border-line bg-surface lg:grid-cols-3 lg:divide-x lg:divide-y-0">
        <div className="p-5">
          <p className="text-xs text-ink-subtle">Coverage Ratio (bps)</p>
          <p className="mt-1.5 font-mono text-xl font-semibold tabular-nums text-ink">
            {bundle ? formatBps(BigInt(bundle.coverageRatioBps)) : '—'}
          </p>
          <p className="mt-0.5 font-mono text-xs tabular-nums text-ink-subtle">
            {bundle ? `${bundle.coverageRatioBps} bps` : 'Computing...'}
          </p>
        </div>
        <div className="p-5 lg:col-span-2">
          <p className="text-xs text-ink-subtle">
            Canonical SHA-256 Merkle Root (Web Crypto)
          </p>
          <p className="mt-1.5 break-all font-mono text-xs font-semibold text-ink">
            {bundle ? bundle.merkleRoot : 'Computing...'}
          </p>
          <p className="mt-1 break-all font-mono text-[11px] text-ink-subtle">
            Payload SHA-256: {bundle ? bundle.payloadSha256 : '—'}
          </p>
        </div>
      </div>

      {/* Interactive Tamper Check */}
      <section className="rounded-lg border border-line bg-surface p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-ink">
              Interactive Single-Unit Tamper Check
            </h2>
            <p className="text-xs text-ink-muted">
              Mutates the first leaf valuation by +1 micro-USD ($0.000001) in
              memory and recomputes the Merkle root.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleTamperTest()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-critical/30 px-3 py-2 text-xs font-semibold text-critical hover:bg-critical-soft whitespace-nowrap shrink-0"
          >
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
            {t(locale, 'runTamperCheck')}
          </button>
        </div>

        {tamperedBundle && bundle && (
          <div className="mt-4 space-y-2 rounded-lg border border-critical/30 bg-critical-soft p-3 text-xs">
            <p className="font-semibold text-critical">
              TAMPER DETECTED — Root mismatch after +1 micro-USD change on asset{' '}
              <span className="font-mono">{tamperAssetId}</span>
            </p>
            <p className="break-all font-mono text-ink">
              Expected Root: {bundle.merkleRoot}
            </p>
            <p className="break-all font-mono text-critical">
              Tampered Root: {tamperedBundle.merkleRoot}
            </p>
          </div>
        )}
      </section>

      {/* Per-Asset Leaves & Inclusion Proofs */}
      <div className="overflow-x-auto rounded-lg border border-line bg-surface">
        <table className="w-full min-w-[740px] border-collapse text-left text-sm">
          <thead className="border-b border-line bg-surface-subtle text-xs font-semibold text-ink-muted">
            <tr>
              <th className="px-4 py-3">Asset Leaf</th>
              <th className="px-4 py-3 text-right">Valuation</th>
              <th className="px-4 py-3">Leaf SHA-256</th>
              <th className="px-4 py-3">Feed Age</th>
              <th className="px-4 py-3">Proof Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {bundle?.leaves.map((leaf) => {
              const ageMs = nowMs - Date.parse(leaf.lastAttestedAt);
              const ageHours = Number.isFinite(ageMs)
                ? Math.max(0, Math.floor(ageMs / 3_600_000))
                : 0;
              const isStale = ageHours >= STALE_FEED_THRESHOLD_HOURS;
              const proofValid = verifiedLeaves[leaf.assetId] === true;

              return (
                <tr key={leaf.assetId} className="hover:bg-surface-subtle/50">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-ink">{leaf.symbol}</p>
                    <p className="font-mono text-xs text-ink-subtle">
                      idx #{leaf.index} · {leaf.assetId}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-ink">
                    {formatCurrencyFromUsdMicro(
                      BigInt(leaf.valueUsdMicro),
                      currency,
                      fxRate,
                      2,
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-ink-subtle">
                    {leaf.leafHash.slice(0, 18)}...{leaf.leafHash.slice(-6)}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <span className={isStale ? 'font-semibold text-warning' : 'text-ink-muted'}>
                      {isStale ? `Stale (${ageHours}h)` : `Fresh (${ageHours}h)`}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs font-semibold">
                    {proofValid ? (
                      <span className="inline-flex items-center gap-1 text-nominal">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Inclusion Verified ({bundle.proofs[leaf.assetId]?.steps.length ?? 0} hops)
                      </span>
                    ) : (
                      <span className="text-critical">Proof Failed</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
