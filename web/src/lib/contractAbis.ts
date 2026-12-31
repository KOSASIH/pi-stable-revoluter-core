import manifestData from '../abi/manifest.json';

export interface AbiParam {
  name: string;
  type: string;
}

export interface AbiEntry {
  type: 'function' | 'event' | 'constructor' | 'receive';
  name?: string;
  stateMutability?: 'view' | 'pure' | 'nonpayable' | 'payable';
  isReadOnly?: boolean;
  inputs?: AbiParam[];
  outputs?: AbiParam[];
}

export interface RepositoryContractDef {
  id: string;
  name: string;
  sourcePath: string;
  artifactPath: string;
  summary: string;
  bytecodeHash: string;
  abi: AbiEntry[];
}

export interface AbiManifest {
  manifestType: string;
  schemaVersion: string;
  source: string;
  readOnly: boolean;
  generatedAt: string;
  contracts: Array<{
    contractName: string;
    sourceName: string;
    artifactPath: string;
    summary: string;
    bytecodeHash: string;
    abi: AbiEntry[];
  }>;
}

export const ACTIVE_ABI_MANIFEST = manifestData as AbiManifest;

export const REPOSITORY_CONTRACTS: RepositoryContractDef[] =
  ACTIVE_ABI_MANIFEST.contracts.map((item) => ({
    id: item.contractName.toLowerCase(),
    name: item.contractName,
    sourcePath: item.sourceName,
    artifactPath: item.artifactPath,
    summary: item.summary,
    bytecodeHash: item.bytecodeHash,
    abi: item.abi,
  }));

export function extractViewFunctions(abi: AbiEntry[]): AbiEntry[] {
  return abi.filter(
    (entry) =>
      entry.type === 'function' &&
      Boolean(entry.name) &&
      (entry.isReadOnly === true ||
        entry.stateMutability === 'view' ||
        entry.stateMutability === 'pure'),
  );
}
