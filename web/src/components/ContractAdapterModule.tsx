import { useRef, useState, type ChangeEvent } from 'react';
import { Upload, Link2, Unlink } from 'lucide-react';
import {
  ACTIVE_ABI_MANIFEST,
  REPOSITORY_CONTRACTS,
  extractViewFunctions,
  type AbiEntry,
} from '../lib/contractAbis';
import {
  callReadOnlyView,
  isValidContractAddress,
  isValidRpcUrl,
  probeReadOnlyRpc,
  type RpcConnectionInfo,
} from '../lib/rpcClient';
import { t } from '../lib/i18n';
import type { LiveRpcConfig, Locale } from '../types/protocol';

interface ContractAdapterModuleProps {
  locale: Locale;
  rpcConfig: LiveRpcConfig;
  onConnectionChange: (connected: boolean) => void;
}

export function ContractAdapterModule({
  locale,
  rpcConfig,
  onConnectionChange,
}: ContractAdapterModuleProps) {
  const [rpcUrl, setRpcUrl] = useState(
    rpcConfig.rpcUrl || 'http://127.0.0.1:8545',
  );
  const [contractAddress, setContractAddress] = useState(
    rpcConfig.contractAddress,
  );
  const [selectedContractId, setSelectedContractId] = useState(
    REPOSITORY_CONTRACTS[0].id,
  );
  const [customArtifact, setCustomArtifact] = useState<{
    name: string;
    abi: AbiEntry[];
  } | null>(null);

  const [connInfo, setConnInfo] = useState<RpcConnectionInfo | null>(null);
  const [connStatus, setConnStatus] = useState<'idle' | 'connecting' | 'error'>(
    'idle',
  );
  const [connError, setConnError] = useState<string | null>(null);
  const [fnArgs, setFnArgs] = useState<Record<string, string[]>>({});
  const [fnResults, setFnResults] = useState<
    Record<string, { value?: string; error?: string; loading?: boolean }>
  >({});

  const fileInputRef = useRef<HTMLInputElement>(null);

  const selectedRepoContract =
    REPOSITORY_CONTRACTS.find((c) => c.id === selectedContractId) ??
    REPOSITORY_CONTRACTS[0];
  const activeAbi = customArtifact ? customArtifact.abi : selectedRepoContract.abi;
  const activeLabel = customArtifact
    ? customArtifact.name
    : selectedRepoContract.name;
  const viewFunctions = extractViewFunctions(activeAbi);

  const handleConnect = async () => {
    setConnError(null);
    if (!isValidRpcUrl(rpcUrl)) {
      setConnStatus('error');
      setConnError('Enter a valid http:// or https:// RPC URL.');
      return;
    }
    setConnStatus('connecting');
    try {
      const info = await probeReadOnlyRpc(rpcUrl);
      setConnInfo(info);
      setConnStatus('idle');
      onConnectionChange(true);
    } catch (err) {
      setConnInfo(null);
      setConnStatus('error');
      onConnectionChange(false);
      setConnError(
        err instanceof Error
          ? `Read-only connection failed: ${err.message}`
          : 'Unable to reach RPC endpoint.',
      );
    }
  };

  const handleDisconnect = () => {
    setConnInfo(null);
    setConnError(null);
    setFnResults({});
    onConnectionChange(false);
  };

  const handleArtifactUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as {
          contractName?: string;
          abi?: AbiEntry[];
        };
        if (!Array.isArray(parsed.abi)) {
          setConnError('Uploaded JSON must contain a Hardhat "abi" array.');
          return;
        }
        setCustomArtifact({
          name: parsed.contractName || file.name,
          abi: parsed.abi,
        });
        setConnError(null);
        setFnResults({});
      } catch {
        setConnError('Failed to parse artifact JSON file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleQuery = async (fn: AbiEntry) => {
    const name = fn.name ?? '';
    if (!name) return;
    if (!isValidContractAddress(contractAddress)) {
      setFnResults((prev) => ({
        ...prev,
        [name]: { error: 'Enter a valid 0x deployed contract address first.' },
      }));
      return;
    }
    const args = (fn.inputs ?? []).map((_, idx) => fnArgs[name]?.[idx] ?? '');
    setFnResults((prev) => ({ ...prev, [name]: { loading: true } }));
    try {
      const value = await callReadOnlyView(
        rpcUrl,
        contractAddress,
        activeAbi,
        name,
        args,
      );
      setFnResults((prev) => ({ ...prev, [name]: { value } }));
    } catch (err) {
      setFnResults((prev) => ({
        ...prev,
        [name]: {
          error:
            err instanceof Error ? err.message : 'Contract read call failed.',
        },
      }));
    }
  };

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
          {t(locale, 'contractsTitle')}
        </h1>
        <p className="max-w-2xl text-sm text-ink-muted">
          {t(locale, 'contractsSubtitle')}
        </p>
      </div>

      {/* RPC Connection Panel */}
      <section className="rounded-lg border border-line bg-surface p-5">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-5">
            <label
              htmlFor="rpc-url"
              className="block text-xs font-medium text-ink-muted"
            >
              {t(locale, 'rpcEndpointLabel')}
            </label>
            <input
              id="rpc-url"
              type="text"
              value={rpcUrl}
              onChange={(e) => setRpcUrl(e.target.value)}
              placeholder="http://127.0.0.1:8545"
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 font-mono text-sm text-ink"
            />
          </div>
          <div className="lg:col-span-5">
            <label
              htmlFor="contract-addr"
              className="block text-xs font-medium text-ink-muted"
            >
              {t(locale, 'contractAddressLabel')}
            </label>
            <input
              id="contract-addr"
              type="text"
              value={contractAddress}
              onChange={(e) => setContractAddress(e.target.value)}
              placeholder="0x5FbDB2315678afecb367f032d93F642f64180aa3"
              className="mt-1 w-full rounded-lg border border-line px-3 py-2 font-mono text-sm text-ink"
            />
          </div>
          <div className="flex items-end gap-2 lg:col-span-2">
            {connInfo ? (
              <button
                type="button"
                onClick={handleDisconnect}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-line px-3 py-2 text-xs font-semibold text-ink hover:bg-surface-subtle whitespace-nowrap"
              >
                <Unlink className="h-3.5 w-3.5" aria-hidden="true" />
                {t(locale, 'disconnectRpc')}
              </button>
            ) : (
              <button
                type="button"
                disabled={connStatus === 'connecting'}
                onClick={handleConnect}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-50 whitespace-nowrap"
              >
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                {connStatus === 'connecting' ? 'Connecting...' : t(locale, 'connectRpc')}
              </button>
            )}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="text-ink-subtle">
            {connInfo ? (
              <span className="font-medium text-nominal">
                Connected (Read-Only) · Chain ID {connInfo.chainId} · Block #
                {connInfo.blockNumber}
              </span>
            ) : (
              <span>
                Not connected · Runs safely in offline ABI inspection mode
              </span>
            )}
          </div>
          <span className="font-mono text-ink-subtle">
            AI_DIRECT_SIGNING = FALSE
          </span>
        </div>
        {connError && (
          <p className="mt-2 text-xs font-medium text-critical">{connError}</p>
        )}
      </section>

      {/* Contract Selector + Artifact Loader */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <aside className="space-y-4 rounded-lg border border-line bg-surface p-5 lg:col-span-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-ink">
              {t(locale, 'selectContractLabel')}
            </h2>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 text-xs font-semibold text-accent hover:text-accent-hover whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              {t(locale, 'uploadArtifactLabel')}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleArtifactUpload}
              className="hidden"
            />
          </div>

          <ul className="divide-y divide-line">
            {REPOSITORY_CONTRACTS.map((def) => {
              const active = !customArtifact && def.id === selectedContractId;
              return (
                <li key={def.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomArtifact(null);
                      setSelectedContractId(def.id);
                      setFnResults({});
                    }}
                    className={`w-full py-2.5 text-left transition-colors ${
                      active
                        ? 'font-semibold text-accent'
                        : 'text-ink hover:text-accent'
                    }`}
                  >
                    <p className="text-sm">{def.name}</p>
                    <p className="font-mono text-xs font-normal text-ink-subtle">
                      {def.sourcePath}
                    </p>
                  </button>
                </li>
              );
            })}
          </ul>
          {customArtifact && (
            <div className="border-t border-line pt-3 text-xs text-ink-muted">
              Custom artifact loaded:{' '}
              <span className="font-mono font-semibold text-ink">
                {customArtifact.name}
              </span>
            </div>
          )}
        </aside>

        {/* View Functions Panel */}
        <section className="rounded-lg border border-line bg-surface p-5 lg:col-span-8">
          <div className="mb-4 border-b border-line pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-ink">{activeLabel}</h2>
              <span className="font-mono text-xs text-ink-subtle">
                {ACTIVE_ABI_MANIFEST.manifestType}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-ink-subtle">
              {customArtifact
                ? 'Loaded from local JSON artifact'
                : `${selectedRepoContract.summary} · Expected artifact: ${selectedRepoContract.artifactPath}`}
            </p>
            {!customArtifact && (
              <p className="mt-1 break-all font-mono text-[11px] text-ink-subtle">
                bytecode SHA-256: {selectedRepoContract.bytecodeHash.slice(0, 24)}...
              </p>
            )}
          </div>

          <h3 className="mb-3 text-xs font-semibold text-ink-muted">
            {t(locale, 'readFunctionsHeading')} ({viewFunctions.length})
          </h3>

          <div className="divide-y divide-line">
            {viewFunctions.map((fn) => {
              const name = fn.name ?? 'unknown';
              const inputs = fn.inputs ?? [];
              const outputs = (fn.outputs ?? []).map((o) => o.type).join(', ');
              const res = fnResults[name];

              return (
                <div key={name} className="py-3.5">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <p className="font-mono text-sm font-semibold text-ink">
                        {name}({inputs.map((i) => `${i.type} ${i.name}`.trim()).join(', ')})
                      </p>
                      <p className="font-mono text-xs text-ink-subtle">
                        returns ({outputs || 'void'}) · {fn.stateMutability}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={Boolean(res?.loading)}
                      onClick={() => handleQuery(fn)}
                      className="rounded-lg border border-line px-3 py-1.5 text-xs font-semibold text-ink hover:bg-surface-subtle disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {res?.loading ? 'Reading...' : t(locale, 'executeReadCall')}
                    </button>
                  </div>

                  {inputs.length > 0 && (
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {inputs.map((inp, idx) => (
                        <input
                          key={`${name}-${idx}`}
                          type="text"
                          value={fnArgs[name]?.[idx] ?? ''}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            setFnArgs((prev) => {
                              const current = [...(prev[name] ?? [])];
                              current[idx] = nextVal;
                              return { ...prev, [name]: current };
                            });
                          }}
                          placeholder={`${inp.name || `arg${idx}`} (${inp.type})`}
                          className="rounded-md border border-line px-2.5 py-1.5 font-mono text-xs text-ink"
                        />
                      ))}
                    </div>
                  )}

                  {res?.value !== undefined && (
                    <pre className="mt-2 overflow-x-auto rounded-md bg-surface-subtle p-2.5 font-mono text-xs text-ink">
                      {res.value}
                    </pre>
                  )}
                  {res?.error && (
                    <p className="mt-2 text-xs text-critical">{res.error}</p>
                  )}
                </div>
              );
            })}
            {viewFunctions.length === 0 && (
              <p className="py-6 text-sm text-ink-subtle">
                No view or pure functions found in this ABI.
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
