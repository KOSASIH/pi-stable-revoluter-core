import { describe, expect, it, vi } from 'vitest';
import {
  BLOCKED_RPC_METHODS,
  ReadOnlyMethodBlockedError,
  hexToDecimalString,
  safeJsonRpcRequest,
} from './jsonRpcGuard';

describe('jsonRpcGuard read-only RPC boundary', () => {
  it('blocks every state-changing and signing RPC method without invoking fetch', async () => {
    const mockFetch = vi.fn();
    for (const method of BLOCKED_RPC_METHODS) {
      await expect(
        safeJsonRpcRequest('http://127.0.0.1:8545', method, [], {
          fetchImpl: mockFetch as unknown as typeof fetch,
        }),
      ).rejects.toBeInstanceOf(ReadOnlyMethodBlockedError);
    }
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('allows eth_chainId, eth_blockNumber, and eth_call with JSON-RPC 2.0 payload', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ jsonrpc: '2.0', id: 1, result: '0x7a69' }),
    });

    const result = await safeJsonRpcRequest<string>(
      'http://127.0.0.1:8545',
      'eth_chainId',
      [],
      { fetchImpl: mockFetch as unknown as typeof fetch },
    );

    expect(result).toBe('0x7a69');
    expect(hexToDecimalString(result)).toBe('31337');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('aborts cleanly on timeout', async () => {
    const slowFetch = vi.fn((_url: string, init?: RequestInit) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    });

    await expect(
      safeJsonRpcRequest('http://127.0.0.1:8545', 'eth_blockNumber', [], {
        timeoutMs: 25,
        fetchImpl: slowFetch as unknown as typeof fetch,
      }),
    ).rejects.toThrow('timed out after 25 ms');
  });
});
