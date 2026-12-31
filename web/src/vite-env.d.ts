/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_RPC_URL?: string;
  readonly VITE_CHAIN_ID?: string;
  readonly VITE_PISTABLE_CONTRACT_ADDRESS?: string;
  readonly VITE_SIMULATION_MODE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
