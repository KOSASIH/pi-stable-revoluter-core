export interface AbiParam {
  name: string;
  type: string;
}

export interface AbiEntry {
  type: 'function' | 'event' | 'constructor' | 'receive';
  name?: string;
  stateMutability?: 'view' | 'pure' | 'nonpayable' | 'payable';
  inputs?: AbiParam[];
  outputs?: AbiParam[];
}

export interface RepositoryContractDef {
  id: string;
  name: string;
  sourcePath: string;
  artifactPath: string;
  summary: string;
  abi: AbiEntry[];
}

/**
 * Read-only ABI definitions matching root contracts/ without modifying Solidity files.
 */
export const REPOSITORY_CONTRACTS: RepositoryContractDef[] = [
  {
    id: 'stablecoin-core',
    name: 'StableCoin (PiStable / PST)',
    sourcePath: 'contracts/StableCoin.sol',
    artifactPath: 'artifacts/contracts/StableCoin.sol/StableCoin.json',
    summary:
      'ERC20 with Ownable, Pausable, ERC20Snapshot, fee recipient, and transaction fee percentage.',
    abi: [
      { type: 'function', name: 'name', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'string' }] },
      { type: 'function', name: 'symbol', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'string' }] },
      { type: 'function', name: 'decimals', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint8' }] },
      { type: 'function', name: 'totalSupply', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
      { type: 'function', name: 'INITIAL_SUPPLY', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
      { type: 'function', name: 'transactionFee', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
      { type: 'function', name: 'feeRecipient', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'address' }] },
      { type: 'function', name: 'paused', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'bool' }] },
      { type: 'function', name: 'owner', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'address' }] },
      { type: 'function', name: 'getCurrentSnapshotId', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
      { type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ name: 'account', type: 'address' }], outputs: [{ name: '', type: 'uint256' }] },
    ],
  },
  {
    id: 'reserve-manager',
    name: 'ReserveManager',
    sourcePath: 'contracts/ReserveManager.sol',
    artifactPath: 'artifacts/contracts/ReserveManager.sol/ReserveManager.json',
    summary:
      'Manages reserve asset allocations, reserve ratios, totalReserves, and emergency withdrawal controls.',
    abi: [
      { type: 'function', name: 'totalReserves', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
      { type: 'function', name: 'getAllReserves', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'address[]' }] },
      { type: 'function', name: 'getReserve', stateMutability: 'view', inputs: [{ name: 'asset', type: 'address' }], outputs: [{ name: 'amount', type: 'uint256' }, { name: 'ratio', type: 'uint256' }] },
      { type: 'function', name: 'owner', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'address' }] },
    ],
  },
  {
    id: 'governance-core',
    name: 'Governance',
    sourcePath: 'contracts/Governance.sol',
    artifactPath: 'artifacts/contracts/Governance.sol/Governance.json',
    summary:
      'Proposal lifecycle (Pending/Active/Executed/Canceled), voting tally, and configurable quorum threshold.',
    abi: [
      { type: 'function', name: 'proposalCount', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
      { type: 'function', name: 'quorum', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
      { type: 'function', name: 'owner', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'address' }] },
      {
        type: 'function',
        name: 'proposals',
        stateMutability: 'view',
        inputs: [{ name: '', type: 'uint256' }],
        outputs: [
          { name: 'id', type: 'uint256' },
          { name: 'title', type: 'string' },
          { name: 'description', type: 'string' },
          { name: 'votesFor', type: 'uint256' },
          { name: 'votesAgainst', type: 'uint256' },
          { name: 'endTime', type: 'uint256' },
          { name: 'status', type: 'uint8' },
          { name: 'proposer', type: 'address' },
        ],
      },
    ],
  },
  {
    id: 'chainlink-oracle',
    name: 'ChainlinkOracle',
    sourcePath: 'contracts/oracles/ChainlinkOracle.sol',
    artifactPath: 'artifacts/contracts/oracles/ChainlinkOracle.sol/ChainlinkOracle.json',
    summary:
      'Wraps AggregatorV3Interface with staleness validation and owner-controlled feed address rotation.',
    abi: [
      { type: 'function', name: 'getLatestPrice', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'int256' }] },
      { type: 'function', name: 'getPriceFeedAddress', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'address' }] },
      { type: 'function', name: 'owner', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'address' }] },
    ],
  },
  {
    id: 'multisig-wallet',
    name: 'MultiSigWallet',
    sourcePath: 'contracts/governance/MultiSigWallet.sol',
    artifactPath: 'artifacts/contracts/governance/MultiSigWallet.sol/MultiSigWallet.json',
    summary: 'M-of-N owner approval wallet protecting privileged protocol operations.',
    abi: [
      { type: 'function', name: 'requiredApprovals', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
      { type: 'function', name: 'getTransactionCount', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
      {
        type: 'function',
        name: 'getTransaction',
        stateMutability: 'view',
        inputs: [{ name: 'txIndex', type: 'uint256' }],
        outputs: [
          { name: 'to', type: 'address' },
          { name: 'value', type: 'uint256' },
          { name: 'data', type: 'bytes' },
          { name: 'executed', type: 'bool' },
          { name: 'approvalCount', type: 'uint256' },
        ],
      },
    ],
  },
  {
    id: 'stablecoin-token',
    name: 'StableCoin (Token Variant)',
    sourcePath: 'contracts/tokens/StableCoin.sol',
    artifactPath: 'artifacts/contracts/tokens/StableCoin.sol/StableCoin.json',
    summary: 'ERC20 token variant with configurable pegValue state variable and pause guard.',
    abi: [
      { type: 'function', name: 'name', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'string' }] },
      { type: 'function', name: 'symbol', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'string' }] },
      { type: 'function', name: 'totalSupply', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
      { type: 'function', name: 'pegValue', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
      { type: 'function', name: 'paused', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'bool' }] },
    ],
  },
];

export function extractViewFunctions(abi: AbiEntry[]): AbiEntry[] {
  return abi.filter(
    (entry) =>
      entry.type === 'function' &&
      Boolean(entry.name) &&
      (entry.stateMutability === 'view' || entry.stateMutability === 'pure'),
  );
}
