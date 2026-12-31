# PiStable Web Application (`web/` — V9.0)

Modular V9.0 web console, deterministic Mulberry32 Chaos & Adversarial Fault Lab (`pistable-chaos-report/9.0`), multi-epoch SHA-256 Merkle Cryptographic Audit Seal (`pistable-epoch-seal/9.0`), dual-value `sPI / mPI` isolation & arbitrage gap simulator (`pistable-dual-value/8.0`), zero-dependency Draft 2020-12 JSON Schema validator (`2.0`–`9.0` with RFC 6901 JSON Pointer errors), automated in-browser performance benchmark suite (`pistable-benchmark-report/7.0`), deterministic state replay & time-travel verifier, declarative Policy-as-Code evaluator (`pistable-policy/6.0`, zero `eval`), 8-check Go-Live Readiness Gate, canonical `pistable-release-bundle/5.0` exporter & offline verifier, double-entry reconciliation ledger with SHA-256 hash chain, handler-enforced Auditor Read-Only mode, cross-chain bridge conservation simulator, Merkle Proof-of-Reserve verifier, deterministic risk engine, and read-only Web3 inspector for **PiStable (`KOSASIH/pi-stable-revoluter-core`)**, targeting `1 Pi = $314,159.000000 USD` (`PEG_USD_MICRO = 314_159_000_000n`).

All application code lives strictly inside `web/` on feature branch `feat/web-app`, with an isolated GitHub Actions workflow at `.github/workflows/web-ci.yml`.

## What's New in V9.0

1. **Chained Backward-Compatible Migration (`pistable_web_v8` → `pistable_web_v9`, fallback across `v7`–`v1`)**:
   - Auto-migrates existing state into `schemaVersion: "9.0"`, preserving FX rate, `EN / ID` locale, reserves, governance proposals, stress history, bridge lanes, PoR snapshots, ledger entries, `readinessReports`, `policy`, `benchmarkHistory`, and `dualValue`.
   - Saves raw pre-migration JSON under `pistable_web_backup_v8` with one-click download and reset controls (reset blocked by `auditorGuard`).
2. **Deterministic Chaos & Adversarial Fault Lab (`src/modules/ChaosFaultLab.tsx` + `src/lib/chaosEngine.ts`)**:
   - Seeded `Mulberry32` PRNG (integer seed state, zero `Math.random()`) executed against isolated deep-cloned snapshots so live state is never mutated.
   - Covers `ORACLE_FREEZE_AND_DEPEG`, `RESERVE_CUSTODIAN_HAIRCUT`, `BRIDGE_NONCE_REPLAY_FLOOD`, `LEDGER_MID_CHAIN_FORGERY`, and `GOVERNANCE_QUORUM_BYPASS`, outputting per-scenario verdict (`CONTAINED` / `BREACHED`), invariant triggered, and SHA-256 trace hash.
   - Saving fault-run history is blocked by `auditorGuard` (`chaos_save`) while dry-runs and `pistable-chaos-report/9.0` exports remain usable in both modes.
3. **Multi-Epoch Cryptographic Audit Seal (`src/modules/EpochAuditSeal.tsx` + `src/lib/epochSeal.ts`)**:
   - Seals all 8 bundle layers (`2.0` through `9.0`) into a canonical SHA-256 Merkle master root chained to `prevEpochSealHash` (`genesis` for epoch `0`).
   - Offline cross-epoch verifier validates Draft 2020-12 schema (`2.0`–`9.0`), recomputes Merkle leaf hashes and master root, and pinpoints the exact tampered layer or epoch mismatch.
4. **Automated V9.0 Invariant Tests (`src/__tests__/v9-invariants.test.ts`)**:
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
