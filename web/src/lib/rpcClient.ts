import { Contract, JsonRpcProvider, isAddress } from 'ethers';
import type { AbiEntry } from './contractAbis';
import type { LiveRpcConfig } from '../types/protocol';

export function getEnvRpcConfig(): LiveRpcConfig {
  const rpcUrl = (import.meta.env.VITE_RPC_URL ?? '').trim();
  const chainId = (import.meta.env.VITE_CHAIN_ID ?? '').trim();
  const contractAddress = (import.meta.env.VITE_PISTABLE_CONTRACT_ADDRESS ?? '').trim();
  const simRaw = (import.meta.env.VITE_SIMULATION_MODE ?? 'true').trim().toLowerCase();
  return {
    rpcUrl,
    chainId,
    contractAddress,
    simulationModeEnv: simRaw !== 'false',
  };
}

export function isValidRpcUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isValidContractAddress(address: string): boolean {
  return isAddress(address.trim());
}

export interface RpcConnectionInfo {
  chainId: string;
  networkName: string;
  blockNumber: number;
}

/**
 * Strictly read-only RPC probe. AI_DIRECT_SIGNING = FALSE (no signers created).
 */
export async function probeReadOnlyRpc(rpcUrl: string): Promise<RpcConnectionInfo> {
  if (!isValidRpcUrl(rpcUrl)) {
    throw new Error('RPC URL must start with http:// or https://');
  }
  const provider = new JsonRpcProvider(rpcUrl);
  const [network, blockNumber] = await Promise.all([
    provider.getNetwork(),
    provider.getBlockNumber(),
  ]);
  return {
    chainId: network.chainId.toString(),
    networkName: network.name || 'custom',
    blockNumber,
  };
}

function serializeContractValue(value: unknown): string {
  if (typeof value === 'bigint') return value.toString();
  if (Array.isArray(value)) {
    return JSON.stringify(value.map((item) => serializeContractValue(item)));
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const normalized: Record<string, string> = {};
    for (const [key, val] of Object.entries(record)) {
      if (!/^\d+$/.test(key)) {
        normalized[key] = serializeContractValue(val);
      }
    }
    return JSON.stringify(normalized, null, 2);
  }
  return String(value);
}

/**
 * Execute strictly view/pure contract call using a read-only JsonRpcProvider.
 */
export async function callReadOnlyView(
  rpcUrl: string,
  contractAddress: string,
  abi: AbiEntry[],
  functionName: string,
  args: string[],
): Promise<string> {
  if (!isValidRpcUrl(rpcUrl)) {
    throw new Error('Invalid RPC URL');
  }
  if (!isValidContractAddress(contractAddress)) {
    throw new Error('Invalid Ethereum contract address');
  }
  const targetEntry = abi.find(
    (item) =>
      item.type === 'function' &&
      item.name === functionName &&
      (item.stateMutability === 'view' || item.stateMutability === 'pure'),
  );
  if (!targetEntry) {
    throw new Error(`Function "${functionName}" is not a view/pure read function`);
  }

  const provider = new JsonRpcProvider(rpcUrl);
  const contract = new Contract(contractAddress, abi as unknown as readonly object[], provider);
  const fn = contract.getFunction(functionName);
  const result = await fn.staticCall(...args);
  return serializeContractValue(result);
}
