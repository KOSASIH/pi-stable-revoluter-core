const express = require('express');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;
const HOST = '0.0.0.0';

const webDistDir = path.join(__dirname, 'web', 'dist');
const webIndexPath = path.join(webDistDir, 'index.html');
const legacyDashboardDir = path.join(__dirname, 'analytics', 'dashboard');
const localEthersPath = path.join(
  __dirname,
  'node_modules',
  'ethers',
  'dist',
  'ethers.umd.min.js',
);

// Serve locally installed ethers v5 UMD bundle for the legacy dashboard
app.get('/vendor/ethers.umd.min.js', (req, res) => {
  if (fs.existsSync(localEthersPath)) {
    return res.sendFile(localEthersPath);
  }
  return res.status(404).end();
});

// Always expose the legacy analytics dashboard under /legacy
app.use('/legacy', express.static(legacyDashboardDir));

// Prefer the built Vite React app in web/dist; fall back to analytics/dashboard
if (fs.existsSync(webIndexPath)) {
  app.use(express.static(webDistDir));
  app.use((req, res) => {
    res.sendFile(webIndexPath);
  });
} else {
  app.use(express.static(legacyDashboardDir));
  app.use((req, res) => {
    res.sendFile(path.join(legacyDashboardDir, 'index.html'));
  });
}

app.listen(PORT, HOST, () => {
  const mode = fs.existsSync(webIndexPath) ? 'web/dist' : 'analytics/dashboard';
  console.log(`PiStable server listening on http://${HOST}:${PORT} (${mode})`);
});
