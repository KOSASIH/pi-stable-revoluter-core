// analytics/dashboard/app.js
/* global ethers */

let provider = null;
const stableCoinAddress = '0xYourStableCoinAddress'; // Replace with your deployed contract address
const chainlinkOracleAddress = '0xYourChainlinkOracleAddress'; // Replace with your deployed contract address

function getProvider() {
  if (typeof ethers === 'undefined' || !ethers.providers) {
    return null;
  }
  if (!provider) {
    provider = new ethers.providers.JsonRpcProvider('http://localhost:8545');
  }
  return provider;
}

function isValidAddress(address) {
  return typeof ethers !== 'undefined' && ethers.utils.isAddress(address);
}

async function fetchTokenBalance() {
  const balanceDiv = document.getElementById('tokenBalance');
  const rpcProvider = getProvider();
  if (!rpcProvider) {
    balanceDiv.innerText = 'Token Balance: ethers library failed to load';
    return;
  }
  if (!isValidAddress(stableCoinAddress)) {
    balanceDiv.innerText =
      'Token Balance: Unavailable (set a deployed StableCoin address in app.js)';
    return;
  }

  try {
    const signer = rpcProvider.getSigner();
    const stableCoin = new ethers.Contract(
      stableCoinAddress,
      ['function balanceOf(address owner) view returns (uint256)'],
      signer,
    );

    const address = await signer.getAddress();
    const balance = await stableCoin.balanceOf(address);
    balanceDiv.innerText = `Token Balance: ${ethers.utils.formatUnits(
      balance,
      18,
    )} STC`;
  } catch (error) {
    console.warn('Unable to fetch token balance:', error.message);
    balanceDiv.innerText =
      'Token Balance: Unavailable (no Ethereum RPC connection at localhost:8545)';
  }
}

async function fetchLatestPrice() {
  const priceDiv = document.getElementById('latestPrice');
  const rpcProvider = getProvider();
  if (!rpcProvider) {
    priceDiv.innerText = 'Latest Price: ethers library failed to load';
    return;
  }
  if (!isValidAddress(chainlinkOracleAddress)) {
    priceDiv.innerText =
      'Latest Price: Unavailable (set a deployed ChainlinkOracle address in app.js)';
    return;
  }

  try {
    const chainlinkOracle = new ethers.Contract(
      chainlinkOracleAddress,
      ['function getLatestPrice() view returns (int256)'],
      rpcProvider,
    );

    const latestPrice = await chainlinkOracle.getLatestPrice();
    priceDiv.innerText = `Latest Price: ${latestPrice.toString()}`;
  } catch (error) {
    console.warn('Unable to fetch latest price:', error.message);
    priceDiv.innerText =
      'Latest Price: Unavailable (no Ethereum RPC connection at localhost:8545)';
  }
}

async function fetchTransactionHistory() {
  // Placeholder for transaction history fetching logic
  // This could involve fetching logs or using a service like Etherscan API
  const history = [
    { txHash: '0x123...', amount: '50 STC', date: '2023-01-01' },
    { txHash: '0x456...', amount: '30 STC', date: '2023-01-02' },
  ];

  const historyDiv = document.getElementById('transactionHistory');
  historyDiv.innerHTML = '<h3>Transaction History</h3>';
  history.forEach((tx) => {
    historyDiv.innerHTML += `<p>Hash: ${tx.txHash}, Amount: ${tx.amount}, Date: ${tx.date}</p>`;
  });
}

async function init() {
  if (typeof ethers === 'undefined') {
    document.getElementById('tokenBalance').innerText =
      'Token Balance: ethers library failed to load';
    document.getElementById('latestPrice').innerText =
      'Latest Price: ethers library failed to load';
    await fetchTransactionHistory();
    return;
  }

  await fetchTokenBalance();
  await fetchLatestPrice();
  await fetchTransactionHistory();
}

init();
