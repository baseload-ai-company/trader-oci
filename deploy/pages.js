// Copies the dashboard page (web/) into ./_site for the deploy-dashboard-page workflow. The VM does the same on its own
// (publish.js ensureAssets), so either path gives the same gh-pages files.
const fs = require('fs');
const path = require('path');
const out = process.argv[2] || '_site';
fs.cpSync(path.join(__dirname, '../web'), out, { recursive: true });
console.log('sayfa hazır:', out);
