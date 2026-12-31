# PiStable Web Application (`web/` — V6.0)

Modular V6.0 web console, deterministic state replay & time-travel verifier, declarative Policy-as-Code evaluator (`pistable-policy/6.0`, zero `eval`), 8-check Go-Live Readiness Gate, canonical `pistable-release-bundle/5.0` exporter & offline verifier, double-entry reconciliation ledger with SHA-256 hash chain, handler-enforced Auditor Read-Only mode, cross-chain bridge conservation simulator, Merkle Proof-of-Reserve verifier, deterministic risk engine, and read-only Web3 inspector for **PiStable (`KOSASIH/pi-stable-revoluter-core`)**, targeting `1 Pi = $314,159.000000 USD` (`PEG_USD_MICRO = 314_159_000_000n`).

All application code lives strictly inside `web/` on feature branch `feat/web-app`, with an isolated GitHub Actions workflow at `.github/workflows/web-ci.yml`.

## What's New in V6.0

1. **Chained Backward-Compatible Migration (`pistable_web_v5` / `v4` / `v3` / `v2` / `v1` → `pistable_web_v6`)**:
   - Auto-migrates existing V5.0 state (with clean fallback across V4.0–V1.0) into `schemaVersion: "6.0"`, preserving FX settings, `EN / ID` locale, reserve basket weights, governance proposals, stress-test history, bridge lane balances, PoR snapshots, double-entry reconciliation ledger entries, and saved V5.0 readiness reports.
   - Saves a pre-migration JSON snapshot under `pistable_web_backup_v5` with one-click download and reset controls (reset remains guarded by `auditorGuard`).
2. **Deterministic State Replay & Time-Travel Verifier (`src/modules/StateReplayVerifier.tsx` + `src/lib/stateReplay.ts`)**:
   - Rebuilds balances purely from the `SHA-256` hash-chained double-entry ledger from sequence `0` up to any selected step `N` using `BigInt` micro-unit math (`10^6` scale, `PEG_USD_MICRO = 314_159_000_000n`).
   - Compares replayed `reserveBalances`, `bridgeLanes`, and `circulatingSupply` against active UI state and outputs exact `delta === 0n` match status per domain. Runs strictly read-only in memory inside `Auditor Read-Only` mode (`?mode=auditor`).
3. **Declarative Policy-as-Code Evaluator (`src/modules/PolicyEngine.tsx` + `src/lib/policyEngine.ts`)**:
   - Zero-`eval` JSON ruleset (`pistable-policy/6.0`) covering single-asset concentration ceiling (`4_000n` bps), minimum collateralization floor (`10_500n` bps), per-lane bridge outflow cap in `BigInt` micro-units, governance quorum & timelock floors, and mandatory `SIMULATION / SANDBOX` enforcement while `AI_DIRECT_SIGNING === false`.
   - Policy threshold edits are blocked inside `auditorGuard` when `Auditor Read-Only` mode is active, while evaluation and canonical `pistable-policy-report/6.0` SHA-256 export work in both modes.
4. **Automated V6.0 Invariant Tests (`src/__tests__/v6-invariants.test.ts`)**:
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
