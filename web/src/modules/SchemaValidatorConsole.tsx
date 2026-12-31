import { useState, type ChangeEvent } from 'react';
import {
  CheckCircle2,
  FileSearch2,
  ShieldAlert,
  Upload,
  XCircle,
} from 'lucide-react';
import {
  SUPPORTED_SCHEMA_FORMATS,
  validateBundleAgainstSchema,
  type SchemaFormatId,
  type SchemaValidationResult,
} from '../schemas/bundleSchemas';
import {
  computeDualValueMetrics,
  exportDualValueBundleV8,
} from '../lib/dualValue';
import { runBenchmarkSuite } from '../lib/benchmarkEngine';
import { runChaosFaultLab } from '../lib/chaosEngine';
import {
  createDefaultClearingInstructions,
  executeAtomicDvpBatch,
  exportClearingBundleV10,
} from '../lib/clearingEngine';
import { buildEpochSealFromDigests, GENESIS_EPOCH_PREV_HASH } from '../lib/epochSeal';
import { exportZkPqBundleV11 } from '../lib/zkPqEngine';
import { exportInvariantBundleV12 } from '../lib/invariantProver';
import { exportGlobalRoutingBundleV13 } from '../lib/globalRoutingEngine';
import {
  DEFAULT_USD_TO_IDR_RATE,
  computeTotalReserveUsdMicro,
  toBigIntSafe,
} from '../lib/microMath';
import type { LedgerEntry } from '../lib/ledgerChain';
import { t } from '../lib/i18n';
import type { ProtocolState } from '../types/protocol';

interface SchemaValidatorConsoleProps {
  state: ProtocolState;
  ledgerEntries: LedgerEntry[];
  auditorReadOnly: boolean;
}

export function SchemaValidatorConsole({
  state,
  ledgerEntries,
  auditorReadOnly,
}: SchemaValidatorConsoleProps) {
  const { locale } = state.settings;
  const [selectedFormat, setSelectedFormat] = useState<SchemaFormatId>(
    'pistable-dual-value/8.0',
  );
  const [jsonText, setJsonText] = useState<string>('');
  const [result, setResult] = useState<SchemaValidationResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  const handleLoadValidSample = async () => {
    setParseError(null);
    setResult(null);
    if (selectedFormat === 'pistable-benchmark-report/7.0') {
      const report = await runBenchmarkSuite({ state, ledgerEntries });
      setJsonText(JSON.stringify(report, null, 2));
      return;
    }
    if (selectedFormat === 'pistable-chaos-report/9.0') {
      const report = await runChaosFaultLab({ state, ledgerEntries, seed: 314159 });
      setJsonText(JSON.stringify(report, null, 2));
      return;
    }
    if (selectedFormat === 'pistable-epoch-seal/9.0') {
      const h = 'a'.repeat(64);
      const seal = await buildEpochSealFromDigests({
        epochIndex: 0,
        prevEpochSealHash: GENESIS_EPOCH_PREV_HASH,
        chaosSeed: 314159,
        digests: {
          v2_stress_report: { schemaFormat: 'pistable-report/2.0', digest: h },
          v3_por_merkle: { schemaFormat: 'pistable-por-bundle/3.0', digest: h },
          v4_ledger_head: { schemaFormat: 'pistable-audit-ledger/4.0', digest: h },
          v5_release_bundle: { schemaFormat: 'pistable-release-bundle/5.0', digest: h },
          v6_policy_report: { schemaFormat: 'pistable-policy-report/6.0', digest: h },
          v7_benchmark_report: { schemaFormat: 'pistable-benchmark-report/7.0', digest: h },
          v8_dual_value_report: { schemaFormat: 'pistable-dual-value/8.0', digest: h },
          v9_chaos_drill: { schemaFormat: 'pistable-chaos-report/9.0', digest: h },
          v10_clearing_bundle: { schemaFormat: 'pistable-clearing-bundle/10.0', digest: h },
          v11_zk_pq_bundle: { schemaFormat: 'pistable-zk-pq-bundle/11.0', digest: h },
          v12_invariant_bundle: { schemaFormat: 'pistable-invariant-bundle/12.0', digest: h },
          v13_global_routing_bundle: { schemaFormat: 'pistable-global-routing-bundle/13.0', digest: h },
        },
      });
      setJsonText(JSON.stringify(seal, null, 2));
      return;
    }
    if (selectedFormat === 'pistable-global-routing-bundle/13.0') {
      const bundle = await exportGlobalRoutingBundleV13({
        state,
        latestEpochSealHash:
          state.epochSeals[state.epochSeals.length - 1]?.sealHash ?? 'genesis',
      });
      setJsonText(JSON.stringify(bundle, null, 2));
      return;
    }
    if (selectedFormat === 'pistable-invariant-bundle/12.0') {
      const bundle = await exportInvariantBundleV12({
        seed: 314159,
        trialsPerProperty: 50,
        latestEpochSealHash:
          state.epochSeals[state.epochSeals.length - 1]?.sealHash ?? 'genesis',
      });
      setJsonText(JSON.stringify(bundle, null, 2));
      return;
    }
    if (selectedFormat === 'pistable-zk-pq-bundle/11.0') {
      const bundle = await exportZkPqBundleV11({
        state,
        seed: 314159,
        latestEpochSealHash:
          state.epochSeals[state.epochSeals.length - 1]?.sealHash ?? 'genesis',
      });
      setJsonText(JSON.stringify(bundle, null, 2));
      return;
    }
    if (selectedFormat === 'pistable-clearing-bundle/10.0') {
      const fxRate = toBigIntSafe(
        state.settings.usdToIdrRate,
        DEFAULT_USD_TO_IDR_RATE,
      );
      const dvp = executeAtomicDvpBatch({
        balances: state.clearing.balances,
        instructions: createDefaultClearingInstructions(),
        usdToIdrRate: fxRate,
      });
      const bundle = await exportClearingBundleV10({
        batchId: `CLR-SAMPLE-0001`,
        dvp,
        currency: state.settings.currency,
        usdToIdrRate: fxRate,
        latestEpochSealHash:
          state.epochSeals[state.epochSeals.length - 1]?.sealHash ?? 'genesis',
      });
      setJsonText(JSON.stringify(bundle, null, 2));
      return;
    }
    const metrics = computeDualValueMetrics({
      circulatingSpiMicro: toBigIntSafe(state.circulatingSupplyPiMicro),
      verifiedReserveUsdMicro: computeTotalReserveUsdMicro(state.reserves),
      usdToIdrRate: toBigIntSafe(
        state.settings.usdToIdrRate,
        DEFAULT_USD_TO_IDR_RATE,
      ),
      scenario: state.dualValue,
    });
    const bundle = await exportDualValueBundleV8({ metrics });
    setSelectedFormat('pistable-dual-value/8.0');
    setJsonText(JSON.stringify(bundle, null, 2));
  };

  const handleLoadTamperedSample = async () => {
    setParseError(null);
    setResult(null);
    const metrics = computeDualValueMetrics({
      circulatingSpiMicro: toBigIntSafe(state.circulatingSupplyPiMicro),
      verifiedReserveUsdMicro: computeTotalReserveUsdMicro(state.reserves),
      usdToIdrRate: toBigIntSafe(
        state.settings.usdToIdrRate,
        DEFAULT_USD_TO_IDR_RATE,
      ),
      scenario: state.dualValue,
    });
    const bundle = await exportDualValueBundleV8({ metrics });
    const tampered = {
      ...bundle,
      spiPegUsdMicro: '314158000000',
      throttleStatus: 'BYPASSED',
    };
    setSelectedFormat('pistable-dual-value/8.0');
    setJsonText(JSON.stringify(tampered, null, 2));
    setResult(validateBundleAgainstSchema(tampered, 'pistable-dual-value/8.0'));
  };

  const handleValidate = () => {
    setParseError(null);
    if (!jsonText.trim()) {
      setResult(null);
      setParseError('Paste a JSON bundle or load a sample before validating.');
      return;
    }
    try {
      const parsed: unknown = JSON.parse(jsonText);
      const check = validateBundleAgainstSchema(parsed, selectedFormat);
      setResult(check);
    } catch {
      setResult(null);
      setParseError('Malformed JSON syntax — unable to parse input.');
    }
  };

  const handleUploadFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setParseError(null);
    const text = await file.text();
    setJsonText(text);
    try {
      const parsed: unknown = JSON.parse(text);
      const check = validateBundleAgainstSchema(parsed);
      if (
        check.format &&
        SUPPORTED_SCHEMA_FORMATS.includes(check.format as SchemaFormatId)
      ) {
        setSelectedFormat(check.format as SchemaFormatId);
      }
      setResult(check);
    } catch {
      setResult(null);
      setParseError('Uploaded file contains invalid JSON.');
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink">
            {t(locale, 'schemasTitle')}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {t(locale, 'schemasSubtitle')}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleLoadValidSample()}
            className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap"
          >
            Load Valid Sample
          </button>
          <button
            type="button"
            onClick={() => void handleLoadTamperedSample()}
            className="rounded-lg border border-warning/40 bg-warning-soft px-3 py-2 text-xs font-semibold text-warning hover:bg-warning/15 whitespace-nowrap"
          >
            Load Tampered Sample
          </button>
        </div>
      </div>

      {/* Format Picker & Upload */}
      <div className="rounded-lg border border-line bg-surface p-6 space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="w-full sm:max-w-sm space-y-1.5">
            <label
              htmlFor="schema-format-select"
              className="text-xs font-medium text-ink-muted"
            >
              JSON Schema Format (Draft 2020-12 · 2.0–13.0)
            </label>
            <select
              id="schema-format-select"
              value={selectedFormat}
              onChange={(e) => {
                setSelectedFormat(e.target.value as SchemaFormatId);
                setResult(null);
              }}
              className="w-full rounded-lg border border-line bg-canvas px-3 py-2 font-mono text-xs text-ink focus:border-accent focus:outline-none"
            >
              {SUPPORTED_SCHEMA_FORMATS.map((fmt) => (
                <option key={fmt} value={fmt}>
                  {fmt}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              Upload JSON
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => void handleUploadFile(e)}
                className="sr-only"
              />
            </label>
            <button
              type="button"
              onClick={handleValidate}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover whitespace-nowrap"
            >
              <FileSearch2 className="h-3.5 w-3.5" aria-hidden="true" />
              Validate Schema
            </button>
          </div>
        </div>

        <textarea
          value={jsonText}
          onChange={(e) => setJsonText(e.target.value)}
          rows={11}
          placeholder='Paste a PiStable JSON bundle (e.g. "format": "pistable-dual-value/8.0")...'
          aria-label="JSON bundle payload"
          className="w-full rounded-lg border border-line bg-canvas p-3 font-mono text-xs text-ink focus:border-accent focus:outline-none"
        />

        {auditorReadOnly && (
          <p className="text-xs text-ink-subtle">
            Zero-dependency schema validation runs strictly read-only in memory — fully active in Auditor Read-Only mode.
          </p>
        )}

        {parseError && (
          <div className="flex items-center gap-2 rounded-lg border border-critical/40 bg-critical-soft px-4 py-3 text-xs text-critical">
            <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            {parseError}
          </div>
        )}
      </div>

      {/* Validation Result */}
      {result && (
        <div className="overflow-hidden rounded-lg border border-line bg-surface">
          <div
            className={`flex items-center justify-between border-b border-line px-6 py-4 ${
              result.valid ? 'bg-nominal-soft' : 'bg-critical-soft'
            }`}
          >
            <div className="flex items-center gap-2">
              {result.valid ? (
                <CheckCircle2
                  className="h-4 w-4 text-nominal"
                  aria-hidden="true"
                />
              ) : (
                <ShieldAlert
                  className="h-4 w-4 text-critical"
                  aria-hidden="true"
                />
              )}
              <span
                className={`text-sm font-semibold ${
                  result.valid ? 'text-nominal' : 'text-critical'
                }`}
              >
                {result.valid
                  ? `Valid against ${result.format}`
                  : `${result.errors.length} schema error(s) found for ${result.format ?? 'unknown format'}`}
              </span>
            </div>
            <span className="font-mono text-xs text-ink-muted">
              Draft 2020-12
            </span>
          </div>

          {result.errors.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-line bg-surface-subtle text-ink-subtle">
                  <tr>
                    <th className="px-6 py-3 font-medium">
                      JSON Pointer Path (RFC 6901)
                    </th>
                    <th className="px-6 py-3 font-medium">Error Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {result.errors.map((err, idx) => (
                    <tr key={`${err.path}-${idx}`}>
                      <td className="px-6 py-3 font-mono font-semibold text-critical">
                        {err.path}
                      </td>
                      <td className="px-6 py-3 text-ink">{err.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
