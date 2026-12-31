import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const webRoot = path.resolve(__dirname, '..');
const repoRoot = path.resolve(webRoot, '..');
const outputPath = path.join(webRoot, 'src', 'abi', 'manifest.json');

const HARDHAT_DIR = path.join(repoRoot, 'artifacts', 'contracts');
const TRUFFLE_DIR = path.join(repoRoot, 'build', 'contracts');

function sha256Hex(input) {
  return crypto.createHash('sha256').update(String(input)).digest('hex');
}

function collectJsonFiles(dirPath) {
  if (!fs.existsSync(dirPath)) return [];
  const results = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectJsonFiles(fullPath));
    } else if (
      entry.isFile() &&
      entry.name.endsWith('.json') &&
      !entry.name.endsWith('.dbg.json')
    ) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

function normalizeAbi(abi) {
  if (!Array.isArray(abi)) return [];
  return abi.map((item) => {
    if (item && item.type === 'function') {
      const mut = item.stateMutability;
      const isReadOnly = mut === 'view' || mut === 'pure';
      return {
        ...item,
        isReadOnly,
      };
    }
    return item;
  });
}

function buildSimulatedFallback() {
  const simulatedContracts = [
    {
      contractName: 'StableCoin',
      sourceName: 'contracts/StableCoin.sol',
      artifactPath: 'artifacts/contracts/StableCoin.sol/StableCoin.json',
      summary:
        'ERC20 with Ownable, Pausable, ERC20Snapshot, fee recipient, and transaction fee percentage.',
      bytecodeHash: sha256Hex('SIMULATED:contracts/StableCoin.sol'),
      abi: normalizeAbi([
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
      ]),
    },
    {
      contractName: 'ReserveManager',
      sourceName: 'contracts/ReserveManager.sol',
      artifactPath: 'artifacts/contracts/ReserveManager.sol/ReserveManager.json',
      summary:
        'Manages reserve asset allocations, reserve ratios, totalReserves, and emergency withdrawal controls.',
      bytecodeHash: sha256Hex('SIMULATED:contracts/ReserveManager.sol'),
      abi: normalizeAbi([
        { type: 'function', name: 'totalReserves', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
        { type: 'function', name: 'getAllReserves', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'address[]' }] },
        { type: 'function', name: 'getReserve', stateMutability: 'view', inputs: [{ name: 'asset', type: 'address' }], outputs: [{ name: 'amount', type: 'uint256' }, { name: 'ratio', type: 'uint256' }] },
        { type: 'function', name: 'owner', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'address' }] },
      ]),
    },
    {
      contractName: 'Governance',
      sourceName: 'contracts/Governance.sol',
      artifactPath: 'artifacts/contracts/Governance.sol/Governance.json',
      summary:
        'Proposal lifecycle (Pending/Active/Executed/Canceled), voting tally, and configurable quorum threshold.',
      bytecodeHash: sha256Hex('SIMULATED:contracts/Governance.sol'),
      abi: normalizeAbi([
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
      ]),
    },
    {
      contractName: 'ChainlinkOracle',
      sourceName: 'contracts/oracles/ChainlinkOracle.sol',
      artifactPath: 'artifacts/contracts/oracles/ChainlinkOracle.sol/ChainlinkOracle.json',
      summary:
        'Wraps AggregatorV3Interface with staleness validation and owner-controlled feed address rotation.',
      bytecodeHash: sha256Hex('SIMULATED:contracts/oracles/ChainlinkOracle.sol'),
      abi: normalizeAbi([
        { type: 'function', name: 'getLatestPrice', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'int256' }] },
        { type: 'function', name: 'getPriceFeedAddress', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'address' }] },
        { type: 'function', name: 'owner', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'address' }] },
      ]),
    },
    {
      contractName: 'MultiSigWallet',
      sourceName: 'contracts/governance/MultiSigWallet.sol',
      artifactPath: 'artifacts/contracts/governance/MultiSigWallet.sol/MultiSigWallet.json',
      summary: 'M-of-N owner approval wallet protecting privileged protocol operations.',
      bytecodeHash: sha256Hex('SIMULATED:contracts/governance/MultiSigWallet.sol'),
      abi: normalizeAbi([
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
      ]),
    },
    {
      contractName: 'StableCoinTokenVariant',
      sourceName: 'contracts/tokens/StableCoin.sol',
      artifactPath: 'artifacts/contracts/tokens/StableCoin.sol/StableCoin.json',
      summary: 'ERC20 token variant with configurable pegValue state variable and pause guard.',
      bytecodeHash: sha256Hex('SIMULATED:contracts/tokens/StableCoin.sol'),
      abi: normalizeAbi([
        { type: 'function', name: 'name', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'string' }] },
        { type: 'function', name: 'symbol', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'string' }] },
        { type: 'function', name: 'totalSupply', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
        { type: 'function', name: 'pegValue', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'uint256' }] },
        { type: 'function', name: 'paused', stateMutability: 'view', inputs: [], outputs: [{ name: '', type: 'bool' }] },
      ]),
    },
  ];

  return {
    manifestType: 'SIMULATED_MANIFEST',
    schemaVersion: '2.0',
    source: 'fallback-static-interfaces',
    readOnly: true,
    generatedAt: '2026-01-01T00:00:00.000Z',
    contracts: simulatedContracts,
  };
}

function loadCompiledArtifacts() {
  const hardhatFiles = collectJsonFiles(HARDHAT_DIR);
  const truffleFiles = collectJsonFiles(TRUFFLE_DIR);

  const selected =
    hardhatFiles.length > 0
      ? { source: 'hardhat-artifacts', files: hardhatFiles }
      : truffleFiles.length > 0
        ? { source: 'truffle-build', files: truffleFiles }
        : null;

  if (!selected) return null;

  const contracts = [];
  for (const file of selected.files) {
    try {
      const raw = fs.readFileSync(file, 'utf8');
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.contractName || !Array.isArray(parsed.abi)) {
        continue;
      }
      const normalizedAbi = normalizeAbi(parsed.abi);
      const rawBytecode =
        typeof parsed.bytecode === 'string'
          ? parsed.bytecode
          : typeof parsed.bytecode === 'object' && parsed.bytecode?.object
            ? parsed.bytecode.object
            : '';
      const relPath = path.relative(repoRoot, file).replaceAll('\\', '/');
      contracts.push({
        contractName: String(parsed.contractName),
        sourceName: String(parsed.sourceName || relPath),
        artifactPath: relPath,
        summary: `Synced read-only ABI from ${selected.source}`,
        bytecodeHash: sha256Hex(rawBytecode || JSON.stringify(normalizedAbi)),
        abi: normalizedAbi,
      });
    } catch {
      // Skip unreadable or non-artifact JSON files strictly in read-only mode
    }
  }

  if (contracts.length === 0) return null;

  return {
    manifestType: 'COMPILED_MANIFEST',
    schemaVersion: '2.0',
    source: selected.source,
    readOnly: true,
    generatedAt: new Date().toISOString(),
    contracts,
  };
}

function main() {
  const manifest = loadCompiledArtifacts() ?? buildSimulatedFallback();
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(
    `[sync-abi] Wrote ${manifest.manifestType} (${manifest.contracts.length} contracts) -> ${path.relative(webRoot, outputPath)}`,
  );
}

main();
