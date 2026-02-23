#!/usr/bin/env node
const { spawn } = require('child_process');
const path = require('path');

// Cross-platform launcher: set sane defaults if not already present,
// then invoke ts-node to run main.ts.

  const defaults = {
  LM_STUDIO_URL: 'http://localhost:1234/v1',
  LM_STUDIO_MODEL: process.env.LM_STUDIO_MODEL || 'glm-z1-9b-0414',
  LM_STUDIO_TEMPERATURE: process.env.LM_STUDIO_TEMPERATURE || '0.7',
  LM_STUDIO_MAX_TOKENS: process.env.LM_STUDIO_MAX_TOKENS || '40000',
  LM_STUDIO_TOP_P: process.env.LM_STUDIO_TOP_P || '0.95',
  LM_STUDIO_STREAM: process.env.LM_STUDIO_STREAM || 'false',
};

for (const k of Object.keys(defaults)) {
  if (!process.env[k]) process.env[k] = defaults[k];
}

// If user passed --debug, set DEBUG env
if (process.argv.includes('--debug')) process.env.DEBUG = 'true';

// Do not suppress Node warnings here; prefer to surface deprecation notices
// so upstream dependencies can be fixed.

console.log('Starting CollaborAIt with:');
console.log(`  LM_STUDIO_URL=${process.env.LM_STUDIO_URL}`);
console.log(`  LM_STUDIO_MODEL=${process.env.LM_STUDIO_MODEL}`);
console.log(`  LM_STUDIO_MAX_TOKENS=${process.env.LM_STUDIO_MAX_TOKENS}`);
console.log(`  LM_STUDIO_TEMPERATURE=${process.env.LM_STUDIO_TEMPERATURE}`);

const fs = require('fs');

const trySpawn = (cmd, args, opts = {}) => new Promise((resolve, reject) => {
  const child = spawn(cmd, args, Object.assign({ stdio: 'inherit', env: process.env, shell: false }, opts));
  child.on('exit', code => resolve(code));
  child.on('error', err => reject(err));
});

const run = async () => {
  // Health check: verify LM Studio server reachable and model is loaded
  const lmUrl = process.env.LM_STUDIO_URL || 'http://localhost:1234/v1';
  const modelId = process.env.LM_STUDIO_MODEL;
  const baseUrl = lmUrl.replace(/\/v1\/?$/, '');
  const modelsEndpoint = `${baseUrl}/v1/models`;

  const wait = ms => new Promise(res => setTimeout(res, ms));

  const checkModels = async () => {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await fetch(modelsEndpoint, { method: 'GET' });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        const asString = JSON.stringify(json).toLowerCase();
        if (modelId && asString.includes(String(modelId).toLowerCase())) {
          console.log(`LM Studio health check: model '${modelId}' is available`);
          return true;
        }
        if (asString.length > 0) {
          console.warn(`LM Studio reachable but model '${modelId}' not found in model list (attempt ${attempt})`);
        }
      } catch (err) {
        console.warn(`LM Studio health check attempt ${attempt} failed:`, err.message ?? err);
      }
      if (attempt < 3) await wait(1000 * attempt);
    }
    return false;
  };

  const healthy = await checkModels();
  if (!healthy) {
    console.error(`LM Studio is not ready or model '${modelId}' not loaded. Please start LM Studio and load the model.`);
    process.exit(1);
  }

  // 1) try local node_modules/.bin/ts-node
  const tsNodeLocal = path.join(__dirname, '..', 'node_modules', '.bin', `ts-node${process.platform === 'win32' ? '.cmd' : ''}`);
  try {
    if (fs.existsSync(tsNodeLocal)) {
      console.log('Using local ts-node at', tsNodeLocal);
      // Invoke local ts-node through the shell to avoid spawn EINVAL errors
      // in environments like MSYS/MinGW where executing .cmd directly can fail.
      const cmdString = `${tsNodeLocal} main.ts`;
      const code = await trySpawn(cmdString, [], { shell: true });
      process.exit(code ?? 0);
    }
  } catch (err) {
    console.warn('Local ts-node failed:', err);
  }

  // 2) try `node -r ts-node/register main.ts`
  try {
    console.log('Falling back to running: node -r ts-node/register main.ts');
    const code = await trySpawn(process.execPath, ['-r', 'ts-node/register', 'main.ts']);
    process.exit(code ?? 0);
  } catch (err) {
    console.warn('node -r ts-node/register failed:', err);
  }

  // 3) finally try npx
  try {
    const npxCmd = process.platform === 'win32' ? 'npx.cmd' : 'npx';
    console.log('Falling back to npx ts-node main.ts');
    const code = await trySpawn(npxCmd, ['ts-node', 'main.ts']);
    process.exit(code ?? 0);
  } catch (err) {
    console.error('All methods to launch the app failed:', err);
    process.exit(1);
  }
};

run();
