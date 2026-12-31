# PiStable Web Application (`web/` — V4.0)

Modular V4.0 web console, double-entry reconciliation ledger with SHA-256 hash chain, handler-enforced Auditor Read-Only mode, cross-chain bridge conservation simulator, Merkle Proof-of-Reserve verifier, deterministic risk engine, and read-only Web3 inspector for **PiStable (`KOSASIH/pi-stable-revoluter-core`)**, targeting `1 Pi = $314,159.000000 USD` (`PEG_USD_MICRO = 314_159_000_000n`).

All application code lives strictly inside `web/` on feature branch `feat/web-app`, with an isolated GitHub Actions workflow at `.github/workflows/web-ci.yml`.

## What's New in V4.0

1. **Chained Backward-Compatible Migration (`pistable_web_v3` / `v2` / `v1` → `pistable_web_v4`)**:
   - Auto-migrates existing V3.0 state (with clean fallback from V2.0 and V1.0) into `schemaVersion: "4.0"` while preserving FX settings, `EN / ID` language preference, reserve basket weights, governance proposals, stress-test history, bridge lane balances, and PoR snapshots.
   - Saves pre-migration backup JSON under `pistable_web_backup_v3` with one-click download and reset controls.
2. **Handler-Enforced `Auditor Read-Only` Mode (`src/state/auditorGuard.ts`)**:
   - Top-bar `Auditor Read-Only` toggle and `?mode=auditor` URL query parameter activation.
   - Enforces read-only protection inside every state mutation handler (`peg_shock`, `reserve_add`, `reserve_remove`, `reserve_update_limit`, `bridge_transfer`, `governance_create`, `governance_vote`, `governance_execute`, `governance_cancel`, `ledger_post`, `state_import`, `state_reset`, `settings_update`) while keeping JSON exports, Merkle verification, and hash-chain audits usable.
   - Logs blocked mutation attempts into an ephemeral in-memory diagnostic notice.
3. **Double-Entry Reconciliation Ledger & SHA-256 Hash Chain (`src/lib/ledgerChain.ts` + `src/modules/ReconciliationLedger.tsx`)**:
   - Records every simulated mint, burn, reserve rebalance, and cross-chain lock/release as balanced double-entry journal entries (`sum(debits) === sum(credits)` in `BigInt` micro-units at `10^6` scale, anchored at `PEG_USD_MICRO = 314_159_000_000n`).
   - Chains entries from a deterministic genesis hash via Web Crypto SHA-256 (`prevHash` + canonical sorted payload → `entryHash`).
   - Provides live trial-balance check (`DR - CR === 0n`), non-destructive tamper simulation highlighting the exact broken sequence index, and export/re-import verification for `pistable-audit-ledger/4.0` JSON bundles.
4. **Automated V4.0 Invariant Tests (`src/__tests__/v4-invariants.test.ts`)**:
   - Executed by `npm test` and `.github/workflows/web-ci.yml` covering chained migrations, all 13 `Auditor Read-Only` handler guards, double-entry balance enforcement, SHA-256 hash-chain tamper pinpointing, and `pistable-audit-ledger/4.0` bundle verification.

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
