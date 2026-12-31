# PiStable Web Application (`web/` — V8.0)

Modular V8.0 web console, dual-value `sPI / mPI` isolation & arbitrage gap simulator (`pistable-dual-value/8.0`), zero-dependency Draft 2020-12 JSON Schema validator (`2.0`–`8.0` with RFC 6901 JSON Pointer errors), automated in-browser performance benchmark suite (`pistable-benchmark-report/7.0`), deterministic state replay & time-travel verifier, declarative Policy-as-Code evaluator (`pistable-policy/6.0`, zero `eval`), 8-check Go-Live Readiness Gate, canonical `pistable-release-bundle/5.0` exporter & offline verifier, double-entry reconciliation ledger with SHA-256 hash chain, handler-enforced Auditor Read-Only mode, cross-chain bridge conservation simulator, Merkle Proof-of-Reserve verifier, deterministic risk engine, and read-only Web3 inspector for **PiStable (`KOSASIH/pi-stable-revoluter-core`)**, targeting `1 Pi = $314,159.000000 USD` (`PEG_USD_MICRO = 314_159_000_000n`).

All application code lives strictly inside `web/` on feature branch `feat/web-app`, with an isolated GitHub Actions workflow at `.github/workflows/web-ci.yml`.

## What's New in V8.0

1. **Chained Backward-Compatible Migration (`pistable_web_v7` → `pistable_web_v8`, fallback across `v6`–`v1`)**:
   - Auto-migrates existing state into `schemaVersion: "8.0"`, preserving FX rate, `EN / ID` locale, reserves, governance proposals, stress history, bridge lanes, PoR snapshots, ledger entries, `readinessReports`, `policy`, and `benchmarkHistory`.
   - Saves raw pre-migration JSON under `pistable_web_backup_v7` with one-click download and reset controls (reset blocked by `auditorGuard`).
2. **Dual-Value Isolation & Arbitrage Gap Simulator (`src/modules/DualValueSimulator.tsx` + `src/lib/dualValue.ts`)**:
   - Strictly separates closed-loop `sPI` (`PEG_USD_MICRO = 314_159_000_000n`, `Rp 5,026,544,000` at `1 USD = 16,000 IDR`) from open-market `mPI`.
   - Computes exact `BigInt` liability, unbacked liquidity gap (`max(0n, liabilityUsdMicro - verifiedReserveUsdMicro)`), safe zero-division spread multiple (`null` when `mPI === 0n`), and redemption throttle status (`OPEN`, `THROTTLED`, `RINGFENCED`).
   - Scenario updates are guarded by `auditorGuard` (`dual_value_update`); calculations and `pistable-dual-value/8.0` SHA-256 exports stay usable in read-only mode.
3. **Zero-Dependency Schema Validator & Benchmark Suite (`src/schemas/bundleSchemas.ts`, `src/modules/SchemaValidatorConsole.tsx`, `src/modules/BenchmarkSuite.tsx`)**:
   - Validates formats `2.0` through `8.0` with exact RFC 6901 JSON Pointer error paths (`validateBundleAgainstSchema`).
   - Benchmarks `BigInt` peg math, V8.0 dual-value liquidity-gap calculations, `pistable-dual-value/8.0` schema validation, and SHA-256 ledger chain verification.
4. **Automated V8.0 Invariant Tests (`src/__tests__/v8-invariants.test.ts`)**:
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
