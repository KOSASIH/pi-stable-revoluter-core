# PiStable Web Application (`web/` — V2.0)

Modular V2.0 web interface, deterministic risk engine, and read-only Web3 inspector for **PiStable (`KOSASIH/pi-stable-revoluter-core`)**, targeting `1 Pi = $314,159.000000 USD` (`PEG_USD_MICRO = 314_159_000_000n`).

All application code lives strictly inside `web/` on feature branch `feat/web-app`, with an isolated GitHub Actions workflow at `.github/workflows/web-ci.yml`.

## What's New in V2.0

1. **Backward-Compatible Migration (`pistable_web_v1` → `pistable_web_v2`)**:
   - Auto-migrates existing V1.0 browser state to `schemaVersion: "2.0"` while preserving FX rate (`USD / IDR`), language (`EN / ID`), reserve basket edits, and governance proposals.
   - Retains the pre-migration V1 backup JSON with one-click download and reset.
2. **Read-Only Artifact ABI Loader (`scripts/sync-abi.mjs`)**:
   - Run `npm run sync:abi` inside `web/` to extract `contractName`, `abi` (`view`/`pure` flagged with `isReadOnly: true`), and SHA-256 `bytecodeHash` from `../artifacts/contracts` (Hardhat) or `../build/contracts` (Truffle) in strict read-only mode.
   - Writes normalized output strictly to `web/src/abi/manifest.json` and emits a clearly labeled `SIMULATED_MANIFEST` fallback when compiled artifacts are absent.
3. **Live Read-Only RPC Inspector (`src/modules/RpcInspector.tsx`)**:
   - Uses standard `fetch` JSON-RPC (`eth_chainId`, `eth_blockNumber`, `eth_call`) with a `4,000 ms` timeout.
   - Blocks `eth_sendTransaction`, `eth_sendRawTransaction`, `personal_sign`, `eth_signTypedData_v4`, `eth_sign`, and `eth_signTransaction` client-side.
   - Falls back cleanly to `SIMULATION / SANDBOX` mode whenever the endpoint is unreachable.
4. **Deterministic Peg Stress-Test Matrix (`src/modules/StressMatrix.tsx`)**:
   - Pure `BigInt` shock matrix (`-50%`, `-20%`, `0%`, `+20%`, `+50%` demand × reserve haircut tiers) computing mint/burn deltas, post-shock collateral ratios in basis points, and circuit-breaker triggers.
   - Exports verifiable `pistable-report/2.0` JSON bundles with a canonical Web Crypto `SHA-256` digest.

## Safety Model

- Defaults to **SIMULATION / SANDBOX** mode on first load.
- **`AI_DIRECT_SIGNING = FALSE`**: No private keys, wallet signers, or state-changing transactions are requested, stored, or executed.

## Commands

```bash
cd web
cp .env.example .env.local
npm ci
npm run sync:abi
npm test
npm run typecheck
npm run build
```

## Licensing

- Source code inside `web/` is licensed under the **MIT License**, consistent with the repository's root `LICENSE`.
- Documentation follows the repository's existing attribution rules (`Creative Commons Attribution 4.0 International` — `KOSASIH/pi-stable-revoluter-core`).
