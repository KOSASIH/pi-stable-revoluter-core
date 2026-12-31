# PiStable Web Application (`web/` — V5.0)

Modular V5.0 web console, deterministic 8-check Go-Live Readiness Gate, canonical `pistable-release-bundle/5.0` exporter and offline verifier, double-entry reconciliation ledger with SHA-256 hash chain, handler-enforced Auditor Read-Only mode, cross-chain bridge conservation simulator, Merkle Proof-of-Reserve verifier, deterministic risk engine, and read-only Web3 inspector for **PiStable (`KOSASIH/pi-stable-revoluter-core`)**, targeting `1 Pi = $314,159.000000 USD` (`PEG_USD_MICRO = 314_159_000_000n`).

All application code lives strictly inside `web/` on feature branch `feat/web-app`, with an isolated GitHub Actions workflow at `.github/workflows/web-ci.yml`.

## What's New in V5.0

1. **Chained Backward-Compatible Migration (`pistable_web_v4` / `v3` / `v2` / `v1` → `pistable_web_v5`)**:
   - Auto-migrates existing V4.0 state (with clean fallback across V3.0, V2.0, and V1.0) into `schemaVersion: "5.0"` while preserving FX settings, `EN / ID` locale, reserve basket weights, governance proposals, stress-test history, bridge lane balances, PoR snapshots, and double-entry reconciliation ledger entries.
   - Stores a pre-migration JSON snapshot under `pistable_web_backup_v4` with one-click download and reset controls (reset remains guarded by `auditorGuard` when `Auditor Read-Only` mode is active).
2. **Deterministic 8-Check Go-Live Readiness Gate (`src/modules/ReadinessGate.tsx` + `src/lib/readinessGate.ts`)**:
   - Non-mutating release checks reporting `PASS`, `WARN`, or `FAIL` with exact `BigInt` evidence: peg anchor (`314_159_000_000n`), `AI_DIRECT_SIGNING === false`, read-only RPC guard, PoR Merkle integrity & coverage `>= 10_000n` bps, bridge supply conservation, double-entry trial balance & SHA-256 hash chain, ABI manifest validation (flagging `SIMULATED_MANIFEST` as `WARN`), and environment/state secret hygiene.
3. **Release Attestation Bundle Exporter & Offline Verifier (`src/modules/ReleaseBundleVerifier.tsx`)**:
   - Exports canonical sorted JSON (`pistable-release-bundle/5.0`) aggregating schema version, ABI manifest SHA-256, latest PoR Merkle root, ledger head hash, 8-check gate report, and Web Crypto SHA-256 bundle digest.
   - Offline client-side verifier accepting uploaded or pasted JSON, recomputing the canonical digest, and rejecting altered check statuses, hash mismatches, or schema downgrades.
4. **Automated V5.0 Invariant Tests (`src/__tests__/v5-invariants.test.ts`)**:
   - Executed by `npm test` and `.github/workflows/web-ci.yml`.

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
