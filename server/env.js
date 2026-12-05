// Loads settings from a .env file in the project folder, if there is one.
const fs = require('fs');
const path = require('path');
const p = path.join(__dirname, '..', '.env');
if (fs.existsSync(p)) process.loadEnvFile(p);
