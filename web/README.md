# PiStable Web Application (`web/` — V10.0)

Modular V10.0 web console, institutional multilateral netting & atomic DvP clearing hub with `SIM-NON-LIVE` ISO 20022 messages (`pistable-clearing-bundle/10.0`), deterministic Mulberry32 Chaos & Adversarial Fault Lab (`pistable-chaos-report/9.0`), multi-epoch SHA-256 Merkle Cryptographic Audit Seal (`pistable-epoch-seal/9.0`, 9 sealed layers `V2.0`–`V10.0`), dual-value `sPI / mPI` isolation & arbitrage gap simulator (`pistable-dual-value/8.0`), zero-dependency Draft 2020-12 JSON Schema validator (`2.0`–`10.0`), automated in-browser performance benchmark suite (`pistable-benchmark-report/7.0`), deterministic state replay & time-travel verifier, declarative Policy-as-Code evaluator (`pistable-policy/6.0`, zero `eval`), 8-check Go-Live Readiness Gate, canonical `pistable-release-bundle/5.0` exporter & offline verifier, double-entry reconciliation ledger with SHA-256 hash chain, handler-enforced Auditor Read-Only mode, cross-chain bridge conservation simulator, Merkle Proof-of-Reserve verifier, deterministic risk engine, and read-only Web3 inspector for **PiStable (`KOSASIH/pi-stable-revoluter-core`)**, targeting `1 Pi = $314,159.000000 USD` (`PEG_USD_MICRO = 314_159_000_000n`).

All application code lives strictly inside `web/` on feature branch `feat/web-app`, with an isolated GitHub Actions workflow at `.github/workflows/web-ci.yml`.

## What's New in V10.0

1. **Chained Backward-Compatible Migration (`pistable_web_v9` → `pistable_web_v10`, fallback across `v8`–`v1`)**:
   - Auto-migrates existing state into `schemaVersion: "10.0"`, preserving FX rate, `EN / ID` locale, reserves, governance proposals, stress history, bridge lanes, PoR snapshots, ledger entries, `readinessReports`, `policy`, `benchmarkHistory`, `dualValue`, `chaosHistory`, and `epochSeals`.
   - Saves raw pre-migration JSON under `pistable_web_backup_v9` with one-click download and reset controls (reset blocked by `auditorGuard`).
2. **Institutional Clearing, Netting & Atomic DvP Hub (`src/modules/InstitutionalClearingHub.tsx` + `src/lib/clearingEngine.ts`)**:
   - Models `PARTICIPANT_ALPHA`, `PARTICIPANT_BETA`, `PARTICIPANT_GAMMA`, and `RESERVE_DESK` in pure `BigInt` micro-units (`10^6` scale, `USD / IDR`).
   - Computes bilateral gross vs multilateral net positions guaranteeing `sum(netPositions) === 0n` and exact liquidity-savings basis points.
   - Enforces atomic DvP Model 1: commits both legs with balanced double-entry journal postings (`SETTLED`), or rolls back atomically (`ROLLED_BACK`) with zero partial state mutation.
   - Generates `pacs.008`, `pacs.009`, and `camt.053` JSON payloads tagged explicitly with `settlementEnv: "SIM-NON-LIVE"`.
   - Committing batches is blocked by `auditorGuard` (`clearing_commit`) while dry-run netting previews and evidence exports stay usable in both modes.
3. **Supervisory Evidence Pack & Schema Extension (`pistable-clearing-bundle/10.0`)**:
   - Added to Draft 2020-12 validator (`2.0`–`10.0`), `SchemaValidatorConsole.tsx`, `EpochAuditSeal.tsx` (9 sealed layers `V2.0`–`V10.0`), and `BenchmarkSuite.tsx`.
4. **Automated V10.0 Invariant Tests (`src/__tests__/v10-invariants.test.ts`)**:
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
