import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const appDir = path.join(rootDir, 'ezz-box');
const viteBin = path.join(appDir, 'node_modules', 'vite', 'bin', 'vite.js');
const pwaPkg = path.join(appDir, 'node_modules', 'vite-plugin-pwa', 'package.json');

if (!fs.existsSync(viteBin) || !fs.existsSync(pwaPkg)) {
  const hasLock = fs.existsSync(path.join(appDir, 'package-lock.json'));
  const installCmd = hasLock ? 'ci' : 'install';
  console.log(`[dev] Installing dependencies in ezz-box (npm ${installCmd})...`);
  const res = spawnSync('npm', [installCmd], {
    cwd: appDir,
    stdio: 'inherit',
    env: process.env,
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

const port = '3000';
const child = spawn(
  process.execPath,
  [viteBin, '--port', port, '--host', '0.0.0.0'],
  {
    cwd: appDir,
    stdio: 'inherit',
    env: process.env,
  }
);

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    if (!child.killed) {
      child.kill(signal);
    }
  });
}

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
