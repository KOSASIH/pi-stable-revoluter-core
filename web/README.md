# PiStable Web Application (`web/`)

Modular web interface and deterministic risk simulator for **PiStable (`KOSASIH/pi-stable-revoluter-core`)**, targeting the reference peg `1 Pi = $314,159 USD`.

This application is isolated strictly inside `web/` on feature branch `feat/web-app` so its Vite, React, TypeScript, and Tailwind CSS dependencies never conflict with the repository's root Hardhat/Truffle toolchain.

## Safety Model

- Defaults to **SIMULATION / SANDBOX** mode on first load.
- **`AI_DIRECT_SIGNING = FALSE`**: No private keys, wallet signers, or state-changing transactions are requested, stored, or executed.
- Live blockchain integration is strictly **read-only** (`view`/`pure` calls via `ethers` `JsonRpcProvider`).

## Local Setup

```bash
cd web
cp .env.example .env.local
npm install
npm run dev
```

### Environment Variables (`web/.env.local`)

| Variable | Description | Default |
| --- | --- | --- |
| `VITE_RPC_URL` | Read-only Ethereum RPC URL (e.g., `http://127.0.0.1:8545`) | Empty (simulation) |
| `VITE_CHAIN_ID` | Expected chain ID (e.g., `1337` or `31337`) | Empty |
| `VITE_PISTABLE_CONTRACT_ADDRESS` | Deployed `StableCoin` contract address | Empty |
| `VITE_SIMULATION_MODE` | Keep `true` for sandbox defaults | `true` |

## Testing & Production Build

```bash
cd web
npm test
npm run typecheck
npm run build
```

## Architecture

- `src/lib/microMath.ts` — Deterministic `BigInt` micro-unit math (`10^6` precision, `PEG_USD_MICRO = 314_159_000_000n`).
- `src/lib/i18n.ts` — Bilingual `EN / ID` dictionary and currency formatting helpers (`USD / IDR`, default `1 USD = 16,000 IDR`).
- `src/lib/contractAbis.ts` — Read-only ABI definitions aligned with root `contracts/*.sol` without modifying any Solidity files.
- `src/lib/rpcClient.ts` — Read-only `ethers` v6 RPC adapter for Ganache/Hardhat or custom endpoints.
- `src/lib/snapshot.ts` — Deterministic canonical JSON export with SHA-256 digest.
- `src/state/store.ts` — Namespaced `localStorage` persistence under `pistable_web_v1` with schema validation and one-click reset.
- `src/components/` — Five protocol modules: Overview & Peg Monitor, Dynamic Pegging Simulator, Decentralized Reserve Console, Contract ABI Adapter, and Governance & Proposal Sandbox.

## Licensing

- Source code inside `web/` is licensed under the **MIT License**, consistent with the repository's root `LICENSE`.
- Documentation follows the repository's existing attribution rules (`Creative Commons Attribution 4.0 International` — `KOSASIH/pi-stable-revoluter-core`).
