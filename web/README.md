# PiStable Web Application (`web/` — V3.0)

Modular V3.0 web console, cross-chain bridge conservation simulator, Merkle Proof-of-Reserve verifier, deterministic risk engine, and read-only Web3 inspector for **PiStable (`KOSASIH/pi-stable-revoluter-core`)**, targeting `1 Pi = $314,159.000000 USD` (`PEG_USD_MICRO = 314_159_000_000n`).

All application code lives strictly inside `web/` on feature branch `feat/web-app`, with an isolated GitHub Actions workflow at `.github/workflows/web-ci.yml`.

## What's New in V3.0

1. **Backward-Compatible Migration (`pistable_web_v2` / `pistable_web_v1` → `pistable_web_v3`)**:
   - Auto-migrates existing V2.0 (or direct V1.0) state into `schemaVersion: "3.0"` while preserving FX settings, language (`EN / ID`), reserve basket weights, governance proposals, and stress-test history.
   - Persists pre-migration backup JSON under `pistable_web_backup_v2` with one-click download and reset.
2. **Cross-Chain Bridge Simulator (`src/modules/BridgeSimulator.tsx`)**:
   - Sandbox lock-and-mint / burn-and-release routing across `Pi-Native-Sim`, `Ethereum-Sim`, `Stellar-Soroban-Sim`, and `Arbitrum-Sim` (zero live CCIP calls).
   - Enforces `sourceLocked + destMinted === totalBridgedSupply`, per-lane outflow caps, finality stages (`QUEUED`, `ATTESTED`, `FINALIZED`, `REJECTED`), and nonce replay protection with a manual replay-attack test button.
3. **Proof-of-Reserve & Merkle Attestation Verifier (`src/modules/ReserveProofVerifier.tsx`)**:
   - Computes deterministic Web Crypto SHA-256 Merkle roots and per-asset inclusion proofs from the active Reserve Console basket anchored at `PEG_USD_MICRO = 314_159_000_000n`.
   - Includes coverage ratio in basis points, stale-feed age checks, interactive `+1 micro-USD` tamper detection, and standalone `pistable-por-bundle/3.0` JSON export/verification.
4. **Automated V3.0 Invariant Tests (`src/__tests__/v3-invariants.test.ts`)**:
   - Executed by `npm test` and `.github/workflows/web-ci.yml` covering migrations, bridge conservation/caps/replay rejection, and Merkle determinism/tamper detection.

## Commands

```bash
cd web
npm run sync:abi
npx tsc --noEmit
npm test
npm run build
```

## Licensing

- Source code inside `web/` is licensed under the **MIT License**, consistent with the repository's root `LICENSE`.
- Documentation follows the repository's existing attribution rules (`Creative Commons Attribution 4.0 International` — `KOSASIH/pi-stable-revoluter-core`).
