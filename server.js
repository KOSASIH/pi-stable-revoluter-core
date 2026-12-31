const express = require('express');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const HOST = '0.0.0.0';
const dashboardDir = path.join(__dirname, 'analytics', 'dashboard');

// Serve locally installed ethers v5 UMD bundle to avoid CDN v6 mismatch
const localEthersPath = path.join(
  __dirname,
  'node_modules',
  'ethers',
  'dist',
  'ethers.umd.min.js',
);
app.get('/vendor/ethers.umd.min.js', (req, res) => {
  if (fs.existsSync(localEthersPath)) {
    return res.sendFile(localEthersPath);
  }
  return res.status(404).end();
});

app.use(express.static(dashboardDir));

app.use((req, res) => {
  res.sendFile(path.join(dashboardDir, 'index.html'));
});

app.listen(PORT, HOST, () => {
  console.log(
    `Blockchain Analytics Dashboard listening on http://${HOST}:${PORT}`,
  );
});
