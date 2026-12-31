import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileCheck2,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  buildReleaseBundleV5,
  verifyReleaseBundleV5,
  type ReleaseAttestationBundleV5,
  type ReleaseBundleVerifyResult,
} from '../lib/readinessGate';
import type { LedgerEntry } from '../lib/ledgerChain';
import { triggerJsonDownload } from '../lib/snapshot';
import { t } from '../lib/i18n';
import type { LiveRpcConfig, ProtocolState } from '../types/protocol';

interface ReleaseBundleVerifierProps {
  state: ProtocolState;
  ledgerEntries: LedgerEntry[];
  rpcConfig: LiveRpcConfig;
  auditorReadOnly: boolean;
}

export function ReleaseBundleVerifier({
  state,
  ledgerEntries,
  rpcConfig,
  auditorReadOnly,
}: ReleaseBundleVerifierProps) {
  const { locale } = state.settings;
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [bundle, setBundle] = useState<ReleaseAttestationBundleV5 | null>(null);
  const [pasteInput, setPasteInput] = useState('');
  const [verifyResult, setVerifyResult] =
    useState<ReleaseBundleVerifyResult | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void buildReleaseBundleV5({
      state,
      ledgerEntries,
      rpcConfig,
    }).then((next) => {
      if (!cancelled) setBundle(next);
    });
    return () => {
      cancelled = true;
    };
  }, [state, ledgerEntries, rpcConfig]);

  const handleExportBundle = async () => {
    const fresh = await buildReleaseBundleV5({
      state,
      ledgerEntries,
      rpcConfig,
    });
    setBundle(fresh);
    const json = JSON.stringify(fresh, null, 2);
    const stamp = new Date().toISOString().slice(0, 10);
    triggerJsonDownload(`pistable-release-bundle-v5-${stamp}.json`, json);
    setPasteInput(json);
    setExportNotice(
      `Exported pistable-release-bundle/5.0 (SHA-256 ${fresh.bundleDigest.slice(0, 12)}..., overall: ${fresh.gateReport.overallStatus}).`,
    );
  };

  const handleVerifyJsonString = async (rawText: string) => {
    if (!rawText.trim()) {
      setVerifyResult({
        valid: false,
        reason: 'Paste or upload a pistable-release-bundle/5.0 JSON file first.',
        recomputedDigest: null,
        declaredDigest: null,
        schemaVersion: null,
        overallStatus: null,
      });
      return;
    }
    try {
      const parsed: unknown = JSON.parse(rawText);
      const res = await verifyReleaseBundleV5(parsed);
      setVerifyResult(res);
    } catch {
      setVerifyResult({
        valid: false,
        reason: 'Malformed JSON — unable to parse release bundle.',
        recomputedDigest: null,
        declaredDigest: null,
        schemaVersion: null,
        overallStatus: null,
      });
    }
  };

  const handleUploadFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setPasteInput(text);
      await handleVerifyJsonString(text);
    } finally {
      e.target.value = '';
    }
  };

  const handleLoadTamperedSample = () => {
    if (!bundle) return;
    const altered: ReleaseAttestationBundleV5 = {
      ...bundle,
      gateReport: {
        ...bundle.gateReport,
        overallStatus: 'PASS',
        checks: bundle.gateReport.checks.map((c) =>
          c.id === 'abi_manifest_loaded' ? { ...c, status: 'PASS' } : c,
        ),
      },
    };
    const json = JSON.stringify(altered, null, 2);
    setPasteInput(json);
    void handleVerifyJsonString(json);
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {t(locale, 'releaseTitle')}
          </h1>
          <p className="max-w-2xl text-sm text-ink-muted">
            {t(locale, 'releaseSubtitle')}
          </p>
        </div>
        <span className="text-xs font-semibold text-ink-muted">
          {auditorReadOnly
            ? 'AUDITOR READ-ONLY · Export & offline verify enabled'
            : 'pistable-release-bundle/5.0 · Web Crypto SHA-256'}
        </span>
      </div>

      {/* Live Bundle Preview & Export */}
      <section className="rounded-lg border border-line bg-surface p-5 space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <FileCheck2 className="h-4 w-4 text-accent" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">
              Current Release Attestation Bundle
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleExportBundle()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-white hover:bg-accent-hover whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              {t(locale, 'exportReleaseBundle')}
            </button>
            <button
              type="button"
              onClick={handleLoadTamperedSample}
              disabled={!bundle}
              className="inline-flex items-center gap-1.5 rounded-lg border border-warning/40 bg-warning-soft px-3.5 py-2 text-xs font-semibold text-warning hover:bg-warning/15 disabled:opacity-60 whitespace-nowrap"
            >
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
              Test Altered Check Tamper
            </button>
          </div>
        </div>

        {bundle && (
          <div className="grid grid-cols-1 gap-4 border-t border-line pt-4 sm:grid-cols-2">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-ink-subtle">
                Format / Schema / Gate
              </p>
              <p className="mt-1 font-mono text-xs text-ink">
                {bundle.format} · v{bundle.schemaVersion} · overall:{' '}
                <span
                  className={
                    bundle.gateReport.overallStatus === 'PASS'
                      ? 'font-bold text-nominal'
                      : bundle.gateReport.overallStatus === 'WARN'
                        ? 'font-bold text-warning'
                        : 'font-bold text-critical'
                  }
                >
                  {bundle.gateReport.overallStatus}
                </span>
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-ink-subtle">
                Canonical Bundle SHA-256 Digest
              </p>
              <p className="mt-1 font-mono text-xs text-ink break-all">
                {bundle.bundleDigest}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-ink-subtle">
                ABI Manifest SHA-256
              </p>
              <p className="mt-1 font-mono text-xs text-ink-muted break-all">
                {bundle.abiManifestSha256}
              </p>
            </div>
            <div>
              <p className="text-[11px] font-medium uppercase tracking-wide text-ink-subtle">
                PoR Merkle Root
              </p>
              <p className="mt-1 font-mono text-xs text-ink-muted break-all">
                {bundle.porMerkleRoot}
              </p>
            </div>
            <div className="sm:col-span-2">
              <p className="text-[11px] font-medium uppercase tracking-wide text-ink-subtle">
                Reconciliation Ledger Head Hash
              </p>
              <p className="mt-1 font-mono text-xs text-ink-muted break-all">
                {bundle.ledgerHeadHash}
              </p>
            </div>
          </div>
        )}

        {exportNotice && (
          <p className="text-xs font-medium text-nominal">{exportNotice}</p>
        )}
      </section>

      {/* Offline Bundle Verifier */}
      <section className="rounded-lg border border-line bg-surface p-5 space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-semibold text-ink">
              Offline Bundle Verifier
            </h2>
            <p className="text-xs text-ink-muted">
              Upload or paste a <span className="font-mono">pistable-release-bundle/5.0</span> JSON payload to recompute its canonical SHA-256 digest and reject altered statuses, hash mismatches, or schema downgrades.
            </p>
          </div>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            Upload JSON File
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={(e) => void handleUploadFile(e)}
          />
        </div>

        <textarea
          value={pasteInput}
          onChange={(e) => setPasteInput(e.target.value)}
          rows={9}
          placeholder='{"format": "pistable-release-bundle/5.0", ...}'
          className="w-full rounded-lg border border-line bg-canvas p-3 font-mono text-xs text-ink"
        />

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleVerifyJsonString(pasteInput)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover whitespace-nowrap"
          >
            <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
            {t(locale, 'verifyReleaseBundle')}
          </button>
          <button
            type="button"
            onClick={() => {
              setPasteInput('');
              setVerifyResult(null);
            }}
            className="rounded-lg border border-line px-3.5 py-2 text-xs font-medium text-ink-muted hover:bg-surface-subtle whitespace-nowrap"
          >
            Clear
          </button>
        </div>

        {verifyResult && (
          <div
            className={`rounded-lg border p-4 text-xs space-y-2 ${
              verifyResult.valid
                ? 'border-nominal/30 bg-nominal-soft text-ink'
                : 'border-critical/30 bg-critical-soft text-ink'
            }`}
          >
            <p className="flex items-center gap-1.5 font-semibold">
              {verifyResult.valid ? (
                <CheckCircle2 className="h-4 w-4 text-nominal shrink-0" aria-hidden="true" />
              ) : (
                <XCircle className="h-4 w-4 text-critical shrink-0" aria-hidden="true" />
              )}
              <span>
                {verifyResult.valid ? 'VERIFIED' : 'VERIFICATION FAILED'} — {verifyResult.reason}
              </span>
            </p>
            {(verifyResult.declaredDigest || verifyResult.recomputedDigest) && (
              <div className="space-y-1 font-mono text-[11px] text-ink-muted break-all">
                {verifyResult.declaredDigest && (
                  <div>declared:   {verifyResult.declaredDigest}</div>
                )}
                {verifyResult.recomputedDigest && (
                  <div>recomputed: {verifyResult.recomputedDigest}</div>
                )}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
