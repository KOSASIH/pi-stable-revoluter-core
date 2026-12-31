# PiStable Web Application (`web/` — V11.0)

Modular V11.0 web console featuring a simulated Zero-Knowledge Solvency & Selective-Disclosure Verifier (`ZkSolvencyStudio.tsx`), hybrid `Ed25519 + ML-DSA-65` Post-Quantum Attestation Envelope Console (`QuantumEnvelopeConsole.tsx`, strictly labeled `cryptoMode: "SIM-NON-LIVE"`), `pistable-zk-pq-bundle/11.0` schema & evidence pack, institutional multilateral netting & atomic DvP clearing hub (`pistable-clearing-bundle/10.0`), deterministic Mulberry32 Chaos & Adversarial Fault Lab (`pistable-chaos-report/9.0`), multi-epoch SHA-256 Merkle Cryptographic Audit Seal (`pistable-epoch-seal/9.0`, 10 sealed layers `V2.0`–`V11.0`), dual-value `sPI / mPI` isolation simulator (`pistable-dual-value/8.0`), zero-dependency Draft 2020-12 JSON Schema validator (`2.0`–`11.0`), automated benchmark suite (`pistable-benchmark-report/7.0`), state replay verifier, Policy-as-Code evaluator (`pistable-policy/6.0`, zero `eval`), 8-check Go-Live Readiness Gate, canonical `pistable-release-bundle/5.0` exporter/verifier, double-entry reconciliation ledger, handler-enforced Auditor Read-Only mode, cross-chain bridge conservation simulator, Merkle PoR verifier, stress matrix, and read-only Web3 inspector for **PiStable (`KOSASIH/pi-stable-revoluter-core`)**, targeting `1 Pi = $314,159.000000 USD` (`PEG_USD_MICRO = 314_159_000_000n`).

All application code lives strictly inside `web/` on feature branch `feat/web-app`, with an isolated GitHub Actions workflow at `.github/workflows/web-ci.yml`.

## What's New in V11.0

1. **Chained Backward-Compatible Migration (`pistable_web_v10` → `pistable_web_v11`, fallback across `v9`–`v1`)**:
   - Auto-migrates existing state into `schemaVersion: "11.0"`, preserving FX rate, `EN / ID` locale, reserves, governance proposals, stress history, bridge lanes, PoR snapshots, ledger entries, `readinessReports`, `policy`, `benchmarkHistory`, `dualValue`, `chaosHistory`, `epochSeals`, and `clearing`.
   - Saves raw pre-migration JSON under `pistable_web_backup_v10` with one-click download and reset controls (reset blocked by `auditorGuard`).
2. **ZK Solvency & Selective-Disclosure Verifier (`src/modules/ZkSolvencyStudio.tsx` + `src/lib/zkPqEngine.ts`)**:
   - Deterministic salted hiding commitments (`C_i = SHA-256(accountId || amountMicro || blindingSaltHex)`) using pure `BigInt` micro-units (`10^6` scale) and Mulberry32 deterministic salts (zero `Math.random()`).
   - Redacted public proof omits raw individual sibling balances while proving aggregate solvency (`totalVerifiedReserveMicro >= totalLiabilityMicro`, coverage `>= 10_000n` bps) and per-participant non-negativity (`>= 0n`).
   - Selective-disclosure toggle verifies one participant witness without exposing sibling accounts; catches any `+1n` micro-unit alteration.
   - Explicitly labeled `cryptoMode: "SIM-NON-LIVE"` / `SIMULATION / SANDBOX`. Saving snapshots is blocked by `auditorGuard` (`zk_snapshot_save`).
3. **Post-Quantum Hybrid Attestation Envelope (`src/modules/QuantumEnvelopeConsole.tsx`)**:
   - Wraps canonical payload digests inside dual-algorithm `Ed25519` (classical) + `ML-DSA-65` (post-quantum lattice) descriptors tagged `cryptoMode: "SIM-NON-LIVE"` and `agilityPolicy: "REQUIRE_BOTH_LEGS"`.
   - Interactive downgrade-attack simulator strips `ML-DSA-65` or swaps algorithm IDs to verify immediate rejection.
4. **Schema Extension, Epoch Seal Layer & Benchmarks (`pistable-zk-pq-bundle/11.0`)**:
   - Added to Draft 2020-12 validator (`2.0`–`11.0`), `SchemaValidatorConsole.tsx`, `EpochAuditSeal.tsx` (10 sealed layers `V2.0`–`V11.0`), and `BenchmarkSuite.tsx`.
5. **Automated V11.0 Invariant Tests (`src/__tests__/v11-invariants.test.ts`)**:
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
