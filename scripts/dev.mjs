import { spawn } from 'node:child_process';

const isWindows = process.platform === 'win32';
const npmCmd = isWindows ? 'npm.cmd' : 'npm';

const serverProc = spawn('node', ['server/index.mjs'], {
  stdio: 'inherit',
  env: { ...process.env, PORT: process.env.PORT || '3001' },
});

const viteProc = spawn(npmCmd, ['exec', 'vite'], {
  stdio: 'inherit',
  shell: isWindows,
});

function shutdown() {
  serverProc.kill();
  viteProc.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
