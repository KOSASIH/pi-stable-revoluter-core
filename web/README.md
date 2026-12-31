# PiStable Web Application (`web/` — V12.0)

Modular V12.0 web console featuring a deterministic Property-Based Invariant Prover (`InvariantProverStudio.tsx` + `src/lib/invariantProver.ts`), strictly offline Air-Gapped Snapshot Diff & Conflict-Free Verifier (`AirGapDiffConsole.tsx`, strictly labeled `verificationMode: "SIM-NON-LIVE"`), `pistable-invariant-bundle/12.0` schema & evidence pack, ZK Solvency & Selective-Disclosure Verifier (`ZkSolvencyStudio.tsx`), hybrid `Ed25519 + ML-DSA-65` Post-Quantum Attestation Envelope Console (`QuantumEnvelopeConsole.tsx`), institutional multilateral netting & atomic DvP clearing hub (`pistable-clearing-bundle/10.0`), deterministic Mulberry32 Chaos & Adversarial Fault Lab (`pistable-chaos-report/9.0`), multi-epoch SHA-256 Merkle Cryptographic Audit Seal (`pistable-epoch-seal/9.0`, 11 sealed layers `V2.0`–`V12.0`), dual-value `sPI / mPI` isolation simulator (`pistable-dual-value/8.0`), zero-dependency Draft 2020-12 JSON Schema validator (`2.0`–`12.0`), automated benchmark suite (`pistable-benchmark-report/7.0`), state replay verifier, Policy-as-Code evaluator (`pistable-policy/6.0`, zero `eval`), 8-check Go-Live Readiness Gate, canonical `pistable-release-bundle/5.0` exporter/verifier, double-entry reconciliation ledger, handler-enforced Auditor Read-Only mode, cross-chain bridge conservation simulator, Merkle PoR verifier, stress matrix, and read-only Web3 inspector for **PiStable (`KOSASIH/pi-stable-revoluter-core`)**, targeting `1 Pi = $314,159.000000 USD` (`PEG_USD_MICRO = 314_159_000_000n`).

All application code lives strictly inside `web/` on feature branch `feat/web-app`, with an isolated GitHub Actions workflow at `.github/workflows/web-ci.yml`.

## What's New in V12.0

1. **Chained Backward-Compatible Migration (`pistable_web_v11` → `pistable_web_v12`, fallback across `v10`–`v1`)**:
   - Auto-migrates existing state into `schemaVersion: "12.0"`, preserving FX rate, `EN / ID` locale, reserves, governance proposals, stress history, bridge lanes, PoR snapshots, ledger entries, `readinessReports`, `policy`, `benchmarkHistory`, `dualValue`, `chaosHistory`, `epochSeals`, `clearing`, and `zkSnapshots`.
   - Saves raw pre-migration JSON under `pistable_web_backup_v11` with one-click download and reset controls (reset blocked by `auditorGuard`).
2. **Deterministic Property-Based Invariant Prover (`src/modules/InvariantProverStudio.tsx` + `src/lib/invariantProver.ts`)**:
   - Seeded `Mulberry32` property checks (zero `Math.random()`, zero `eval`/`new Function`), configurable trials (default `250`), pure `BigInt` micro-units (`10^6` scale).
   - Verifies 5 core properties: `PEG_CONVERSION_ROUNDTRIP`, `BRIDGE_GLOBAL_CONSERVATION`, `LEDGER_ZERO_DRIFT_BALANCE`, `NETTING_ZERO_SUM_CLOSURE`, and `DUAL_VALUE_RINGFENCE_SAFETY`.
   - Includes optional fault injection with deterministic binary counterexample shrinking and canonical `SHA-256` witness hashes.
   - Explicitly labeled `verificationMode: "SIM-NON-LIVE"` / `SIMULATION / SANDBOX`. Saving runs is blocked by `auditorGuard` (`invariant_run_save`).
3. **Air-Gapped Snapshot Diff & Conflict-Free Verifier (`src/modules/AirGapDiffConsole.tsx`)**:
   - Compares two pasted or uploaded audit snapshots strictly offline in browser memory (zero network requests).
   - Computes RFC 6901 JSON Pointer diffs, verifies both embedded `SHA-256` digests and schema versions (`2.0`–`12.0`), classifies outcomes as `IDENTICAL`, `APPEND_ONLY_EPOCH`, `PARAMETER_DRIFT`, or `HASH_MISMATCH`, and flags silent historical rewrites.
4. **Schema Extension, Epoch Seal Layer & Benchmarks (`pistable-invariant-bundle/12.0`)**:
   - Added to Draft 2020-12 validator (`2.0`–`12.0`), `SchemaValidatorConsole.tsx`, `EpochAuditSeal.tsx` (11 sealed layers `V2.0`–`V12.0`), and `BenchmarkSuite.tsx` (benchmarking invariant trials and air-gapped snapshot diffing).
5. **Automated V12.0 Invariant Tests (`src/__tests__/v12-invariants.test.ts`)**:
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
