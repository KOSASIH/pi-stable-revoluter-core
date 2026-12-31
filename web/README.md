# PiStable Web Application (`web/` — V13.0)

Modular V13.0 web console featuring a Multi-Currency Sovereign FX & Liquidity Waterfall Router (`GlobalLiquidityRouter.tsx` + `src/lib/globalRoutingEngine.ts`, `USD`, `IDR`, `EUR`, `SGD` in pure `BigInt` micro-units, shortest-cost splits, simulated quote locks with TTL expiry, strictly labeled `settlementEnv: "SIM-NON-LIVE"`), Cross-Jurisdiction Compliance Rulepack Matrix (`JurisdictionRuleMatrix.tsx`, declarative JSON rulepacks for `ID-SANDBOX-REVIEW`, `SG-MAS-MODEL`, `EU-MICA-MODEL`, `GLOBAL-AUDIT-MODEL` — zero `eval`, non-advisory), `pistable-global-routing-bundle/13.0` schema & evidence pack, deterministic Property-Based Invariant Prover (`InvariantProverStudio.tsx`, 6 properties including `CORRIDOR_WATERFALL_CONSERVATION`), strictly offline Air-Gapped Snapshot Diff & Conflict-Free Verifier (`AirGapDiffConsole.tsx`), ZK Solvency & Selective-Disclosure Verifier (`ZkSolvencyStudio.tsx`), hybrid `Ed25519 + ML-DSA-65` Post-Quantum Attestation Envelope Console (`QuantumEnvelopeConsole.tsx`), institutional multilateral netting & atomic DvP clearing hub (`pistable-clearing-bundle/10.0`), deterministic Mulberry32 Chaos & Adversarial Fault Lab (`pistable-chaos-report/9.0`), multi-epoch SHA-256 Merkle Cryptographic Audit Seal (`pistable-epoch-seal/9.0`, 12 sealed layers `V2.0`–`V13.0`), dual-value `sPI / mPI` isolation simulator (`pistable-dual-value/8.0`), zero-dependency Draft 2020-12 JSON Schema validator (`2.0`–`13.0`), automated benchmark suite (`pistable-benchmark-report/7.0`, 14 benchmarks), state replay verifier, Policy-as-Code evaluator (`pistable-policy/6.0`, zero `eval`), 8-check Go-Live Readiness Gate, canonical `pistable-release-bundle/5.0` exporter/verifier, double-entry reconciliation ledger, handler-enforced Auditor Read-Only mode, cross-chain bridge conservation simulator, Merkle PoR verifier, stress matrix, and read-only Web3 inspector for **PiStable (`KOSASIH/pi-stable-revoluter-core`)**, targeting `1 Pi = $314,159.000000 USD` (`PEG_USD_MICRO = 314_159_000_000n`).

All application code lives strictly inside `web/` on feature branch `feat/web-app`, with an isolated GitHub Actions workflow at `.github/workflows/web-ci.yml`.

## What's New in V13.0

1. **Chained Backward-Compatible Migration (`pistable_web_v12` → `pistable_web_v13`, fallback across `v11`–`v1`)**:
   - Auto-migrates existing state into `schemaVersion: "13.0"`, preserving FX rate, `EN / ID` locale, reserves, governance proposals, stress history, bridge lanes, PoR snapshots, ledger entries, `readinessReports`, `policy`, `benchmarkHistory`, `dualValue`, `chaosHistory`, `epochSeals`, `clearing`, `zkSnapshots`, and `invariantRuns`.
   - Saves raw pre-migration JSON under `pistable_web_backup_v12` with one-click download and reset controls (reset blocked by `auditorGuard`).
2. **Multi-Currency Sovereign FX & Liquidity Waterfall Router (`src/modules/GlobalLiquidityRouter.tsx` + `src/lib/globalRoutingEngine.ts`)**:
   - Pure `BigInt` micro-unit (`10^6` scale) FX routing across `USD`, `IDR` (default `1 USD = 16,000 IDR` → `Rp 5,026,544,000` per `1 sPI`), `EUR`, and `SGD`.
   - Shortest-cost splits across `TIER_1_RESERVE`, `TIER_2_CORRIDOR_POOL`, and `TIER_3_BUFFER_VAULT` enforcing exact flow conservation (`sum(tierAllocations) + unallocatedGap === requestedAmountMicro`).
   - Simulated quote locks with TTL expiry (`LOCKED`, `EXPIRED`, `REJECTED_INSUFFICIENT_DEPTH`) tagged `settlementEnv: "SIM-NON-LIVE"`.
   - `auditorGuard` blocks persisting quote locks (`routing_quote_save`) and FX rate overrides (`fx_override_update`), while dry-run previews and JSON exports remain active.
3. **Cross-Jurisdiction Compliance Rulepack Matrix (`src/modules/JurisdictionRuleMatrix.tsx`)**:
   - Declarative JSON rulepacks (zero `eval`, zero `new Function`) for `ID-SANDBOX-REVIEW`, `SG-MAS-MODEL`, `EU-MICA-MODEL`, and `GLOBAL-AUDIT-MODEL`.
   - Evaluates reserve coverage (`bps`), single-asset concentration (`bps`), disclosure completeness, and `SIM-NON-LIVE` honesty labeling into `ALIGNED_IN_SIMULATION`, `ACTION_REQUIRED`, or `BLOCKED` with non-advisory disclaimers.
4. **Schema Extension, Epoch Seal Layer, Prover Property & Benchmarks (`pistable-global-routing-bundle/13.0`)**:
   - Draft 2020-12 validator upgraded to `2.0`–`13.0`.
   - `EpochAuditSeal.tsx` seals layer `13.0` (`v13_global_routing_bundle`, 12 layers total).
   - `InvariantProverStudio.tsx` adds 6th property `CORRIDOR_WATERFALL_CONSERVATION`.
   - `BenchmarkSuite.tsx` benchmarks multi-corridor waterfall routing and `pistable-global-routing-bundle/13.0` schema validation.
5. **Automated V13.0 Invariant Tests (`src/__tests__/v13-invariants.test.ts`)**:
   - Executed by `npm test` and `.github/workflows/web-ci.yml`.

## Honest Simulation Guarantee

Every FX corridor route, quote lock, waterfall allocation, and jurisdiction rulepack evaluation is strictly labeled `settlementEnv: "SIM-NON-LIVE"` / `SIMULATION / SANDBOX`. This web console performs no live interbank FX execution, offers no legal or regulatory certification, uses no HSM custody, and executes no live mainnet settlement.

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
