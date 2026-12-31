import { useState } from 'react';
import { ShieldCheck, ShieldOff, Radio, RefreshCw } from 'lucide-react';
import {
  ALLOWED_READ_METHODS,
  BLOCKED_RPC_METHODS,
  DEFAULT_RPC_TIMEOUT_MS,
  ReadOnlyMethodBlockedError,
  hexToDecimalString,
  safeJsonRpcRequest,
} from '../lib/jsonRpcGuard';
import { t } from '../lib/i18n';
import type { LiveRpcConfig, Locale } from '../types/protocol';

interface RpcInspectorProps {
  locale: Locale;
  rpcConfig: LiveRpcConfig;
  onStatusChange: (connected: boolean) => void;
}

interface ProbeSnapshot {
  chainIdHex: string;
  chainIdDec: string;
  blockNumberHex: string;
  blockNumberDec: string;
  checkedAt: string;
}

export function RpcInspector({
  locale,
  rpcConfig,
  onStatusChange,
}: RpcInspectorProps) {
  const [rpcUrl, setRpcUrl] = useState(
    rpcConfig.rpcUrl || 'http://127.0.0.1:8545',
  );
  const [selectedMethod, setSelectedMethod] = useState<string>('eth_chainId');
  const [callTo, setCallTo] = useState(rpcConfig.contractAddress || '');
  const [callData, setCallData] = useState('0x18160ddd'); // totalSupply() selector
  const [status, setStatus] = useState<'sandbox' | 'live' | 'probing'>('sandbox');
  const [snapshot, setSnapshot] = useState<ProbeSnapshot | null>(null);
  const [probeError, setProbeError] = useState<string | null>(null);
  const [queryOutput, setQueryOutput] = useState<{
    ok: boolean;
    method: string;
    detail: string;
  } | null>(null);
  const [isQuerying, setIsQuerying] = useState(false);

  const handleProbe = async () => {
    setStatus('probing');
    setProbeError(null);
    try {
      const [chainIdHex, blockNumberHex] = await Promise.all([
        safeJsonRpcRequest<string>(rpcUrl, 'eth_chainId', [], {
          timeoutMs: DEFAULT_RPC_TIMEOUT_MS,
        }),
        safeJsonRpcRequest<string>(rpcUrl, 'eth_blockNumber', [], {
          timeoutMs: DEFAULT_RPC_TIMEOUT_MS,
        }),
      ]);
      setSnapshot({
        chainIdHex,
        chainIdDec: hexToDecimalString(chainIdHex),
        blockNumberHex,
        blockNumberDec: hexToDecimalString(blockNumberHex),
        checkedAt: new Date().toISOString(),
      });
      setStatus('live');
      onStatusChange(true);
    } catch (err) {
      setSnapshot(null);
      setStatus('sandbox');
      onStatusChange(false);
      setProbeError(
        err instanceof Error
          ? `${err.message} Falling back to SIMULATION / SANDBOX mode.`
          : 'RPC endpoint unreachable. Falling back to SIMULATION / SANDBOX mode.',
      );
    }
  };

  const handleRunMethod = async (methodOverride?: string) => {
    const method = methodOverride ?? selectedMethod;
    setIsQuerying(true);
    setQueryOutput(null);
    try {
      const params =
        method === 'eth_call'
          ? [{ to: callTo.trim(), data: callData.trim() }, 'latest']
          : [];
      const result = await safeJsonRpcRequest<string>(rpcUrl, method, params, {
        timeoutMs: DEFAULT_RPC_TIMEOUT_MS,
      });
      const readable =
        method === 'eth_chainId' || method === 'eth_blockNumber'
          ? `${result} (decimal: ${hexToDecimalString(result)})`
          : result;
      setQueryOutput({ ok: true, method, detail: readable });
    } catch (err) {
      if (err instanceof ReadOnlyMethodBlockedError) {
        setQueryOutput({
          ok: false,
          method,
          detail: err.message,
        });
      } else {
        setStatus('sandbox');
        onStatusChange(false);
        setQueryOutput({
          ok: false,
          method,
          detail:
            err instanceof Error
              ? `${err.message} (SIMULATION / SANDBOX fallback active)`
              : 'RPC call failed.',
        });
      }
    } finally {
      setIsQuerying(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {t(locale, 'rpcTitle')}
          </h1>
          <p className="max-w-2xl text-sm text-ink-muted">
            {t(locale, 'rpcSubtitle')}
          </p>
        </div>
        <div className="inline-flex items-center gap-2 text-xs font-semibold">
          {status === 'live' ? (
            <span className="inline-flex items-center gap-1.5 text-nominal">
              <Radio className="h-3.5 w-3.5" aria-hidden="true" />
              LIVE READ-ONLY
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-warning">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              SIMULATION / SANDBOX
            </span>
          )}
          <span className="text-ink-subtle" aria-hidden="true">
            ·
          </span>
          <span className="font-mono font-normal text-ink-subtle">
            timeout {DEFAULT_RPC_TIMEOUT_MS}ms
          </span>
        </div>
      </div>

      {/* Endpoint Probe */}
      <section className="rounded-lg border border-line bg-surface p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex-1">
            <label
              htmlFor="inspector-rpc-url"
              className="block text-xs font-medium text-ink-muted"
            >
              {t(locale, 'rpcEndpointLabel')} (VITE_RPC_URL)
            </label>
            <input
              id="inspector-rpc-url"
              type="text"
              value={rpcUrl}
              onChange={(e) => setRpcUrl(e.target.value)}
              placeholder="http://127.0.0.1:8545"
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 font-mono text-sm text-ink"
            />
          </div>
          <button
            type="button"
            disabled={status === 'probing'}
            onClick={() => void handleProbe()}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-white hover:bg-accent-hover disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw
              className={`h-4 w-4 ${status === 'probing' ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            {status === 'probing' ? 'Probing...' : t(locale, 'rpcProbeBtn')}
          </button>
        </div>

        {probeError && (
          <p className="mt-3 rounded-md border border-warning/30 bg-warning-soft px-3 py-2 text-xs font-medium text-ink">
            {probeError}
          </p>
        )}

        <div className="mt-5 grid grid-cols-1 divide-y divide-line border-t border-line pt-4 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="pb-3 sm:pb-0 sm:pr-4">
            <p className="text-xs text-ink-subtle">Chain ID (eth_chainId)</p>
            <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-ink">
              {snapshot
                ? `${snapshot.chainIdDec} (${snapshot.chainIdHex})`
                : 'Simulated (offline)'}
            </p>
          </div>
          <div className="py-3 sm:px-4 sm:py-0">
            <p className="text-xs text-ink-subtle">
              Block Number (eth_blockNumber)
            </p>
            <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-ink">
              {snapshot
                ? `#${snapshot.blockNumberDec} (${snapshot.blockNumberHex})`
                : 'Simulated (offline)'}
            </p>
          </div>
          <div className="pt-3 sm:pl-4 sm:pt-0">
            <p className="text-xs text-ink-subtle">Signing Policy</p>
            <p className="mt-1 font-mono text-sm font-semibold text-nominal">
              AI_DIRECT_SIGNING = FALSE
            </p>
          </div>
        </div>
      </section>

      {/* Read-Only Method Runner + Guard List */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="space-y-4 rounded-lg border border-line bg-surface p-5 lg:col-span-7">
          <h2 className="text-base font-semibold text-ink">
            {t(locale, 'rpcRunnerHeading')}
          </h2>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {ALLOWED_READ_METHODS.map((method) => (
              <button
                key={method}
                type="button"
                onClick={() => setSelectedMethod(method)}
                className={`rounded-lg border px-3 py-2 font-mono text-xs font-semibold transition-colors ${
                  selectedMethod === method
                    ? 'border-accent bg-accent-soft text-accent'
                    : 'border-line bg-surface text-ink-muted hover:bg-surface-subtle hover:text-ink'
                }`}
              >
                {method}
              </button>
            ))}
          </div>

          {selectedMethod === 'eth_call' && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="eth-call-to"
                  className="block text-xs font-medium text-ink-muted"
                >
                  Target Contract (to)
                </label>
                <input
                  id="eth-call-to"
                  type="text"
                  value={callTo}
                  onChange={(e) => setCallTo(e.target.value)}
                  placeholder="0x5FbDB2315678afecb367f032d93F642f64180aa3"
                  className="mt-1 w-full rounded-lg border border-line px-3 py-2 font-mono text-xs text-ink"
                />
              </div>
              <div>
                <label
                  htmlFor="eth-call-data"
                  className="block text-xs font-medium text-ink-muted"
                >
                  Calldata (default: totalSupply)
                </label>
                <input
                  id="eth-call-data"
                  type="text"
                  value={callData}
                  onChange={(e) => setCallData(e.target.value)}
                  placeholder="0x18160ddd"
                  className="mt-1 w-full rounded-lg border border-line px-3 py-2 font-mono text-xs text-ink"
                />
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={isQuerying}
            onClick={() => void handleRunMethod()}
            className="rounded-lg bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50"
          >
            {isQuerying ? 'Sending...' : `Execute ${selectedMethod}`}
          </button>

          {queryOutput && (
            <div
              className={`rounded-lg border p-3 text-xs ${
                queryOutput.ok
                  ? 'border-nominal/30 bg-nominal-soft text-ink'
                  : 'border-critical/30 bg-critical-soft text-critical'
              }`}
            >
              <p className="font-mono font-semibold">{queryOutput.method}</p>
              <pre className="mt-1 overflow-x-auto whitespace-pre-wrap font-mono">
                {queryOutput.detail}
              </pre>
            </div>
          )}
        </section>

        <section className="rounded-lg border border-line bg-surface p-5 lg:col-span-5">
          <div className="flex items-center gap-2">
            <ShieldOff className="h-4 w-4 text-critical" aria-hidden="true" />
            <h2 className="text-base font-semibold text-ink">
              {t(locale, 'rpcBlockedHeading')}
            </h2>
          </div>
          <p className="mt-1 text-xs text-ink-muted">
            Rejected client-side before any network request is dispatched. Click
            any method below to verify enforcement.
          </p>
          <ul className="mt-4 divide-y divide-line">
            {BLOCKED_RPC_METHODS.map((method) => (
              <li
                key={method}
                className="flex items-center justify-between py-2.5 text-xs"
              >
                <span className="font-mono text-ink">{method}</span>
                <button
                  type="button"
                  onClick={() => void handleRunMethod(method)}
                  className="rounded border border-line px-2.5 py-1 font-medium text-critical hover:bg-critical-soft whitespace-nowrap"
                >
                  Test Block
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}
