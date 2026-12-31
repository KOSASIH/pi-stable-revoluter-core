export const BLOCKED_RPC_METHODS = [
  'eth_sendTransaction',
  'eth_sendRawTransaction',
  'personal_sign',
  'eth_signTypedData_v4',
  'eth_sign',
  'eth_signTransaction',
] as const;

export const ALLOWED_READ_METHODS = [
  'eth_chainId',
  'eth_blockNumber',
  'eth_call',
] as const;

export type AllowedReadMethod = (typeof ALLOWED_READ_METHODS)[number];

export const DEFAULT_RPC_TIMEOUT_MS = 4_000;

export class ReadOnlyMethodBlockedError extends Error {
  public readonly method: string;

  constructor(method: string) {
    super(
      `Blocked RPC method "${method}": AI_DIRECT_SIGNING = FALSE (read-only client).`,
    );
    this.name = 'ReadOnlyMethodBlockedError';
    this.method = method;
  }
}

export function isMethodBlocked(method: string): boolean {
  const normalized = method.trim();
  return (BLOCKED_RPC_METHODS as readonly string[]).includes(normalized);
}

export function isAllowedReadMethod(method: string): method is AllowedReadMethod {
  const normalized = method.trim();
  return (ALLOWED_READ_METHODS as readonly string[]).includes(normalized);
}

export interface JsonRpcResponse<T = unknown> {
  jsonrpc: string;
  id: number;
  result?: T;
  error?: { code: number; message: string };
}

export interface SafeRpcCallOptions {
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
}

/**
 * Strictly read-only JSON-RPC client using fetch with a 4,000 ms timeout.
 * Throws ReadOnlyMethodBlockedError immediately for any state-changing or signing method.
 */
export async function safeJsonRpcRequest<T = string>(
  rpcUrl: string,
  method: string,
  params: unknown[] = [],
  options?: SafeRpcCallOptions,
): Promise<T> {
  const trimmedMethod = method.trim();

  if (isMethodBlocked(trimmedMethod) || !isAllowedReadMethod(trimmedMethod)) {
    throw new ReadOnlyMethodBlockedError(trimmedMethod);
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rpcUrl.trim());
  } catch {
    throw new Error('Invalid RPC URL format (must be http:// or https://).');
  }
  if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
    throw new Error('Unsupported RPC protocol (only http:// and https:// allowed).');
  }

  const fetchFn = options?.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new Error('Fetch API is unavailable in this environment.');
  }

  const timeoutMs = options?.timeoutMs ?? DEFAULT_RPC_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchFn(parsedUrl.toString(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: trimmedMethod,
        params,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`RPC HTTP error ${response.status} ${response.statusText}`);
    }

    const body = (await response.json()) as JsonRpcResponse<T>;
    if (body.error) {
      throw new Error(`RPC error (${body.error.code}): ${body.error.message}`);
    }
    if (body.result === undefined) {
      throw new Error('RPC response missing "result" field.');
    }
    return body.result;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(`RPC request timed out after ${timeoutMs} ms.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export function hexToDecimalString(hex: string): string {
  const cleaned = hex.trim();
  if (!/^0x[0-9a-fA-F]+$/.test(cleaned)) {
    return cleaned;
  }
  return BigInt(cleaned).toString(10);
}
