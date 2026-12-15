import { spawn } from 'node:child_process';
import { setDefaultResultOrder } from 'node:dns';
import { createRequire } from 'node:module';

setDefaultResultOrder('ipv4first');

const require = createRequire(import.meta.url);
const nextBin = require.resolve('next/dist/bin/next');

const rawArgs = process.argv.slice(2);
let hostname = '0.0.0.0';
let port = '3000';
const extraArgs = [];

for (let i = 0; i < rawArgs.length; i += 1) {
  const arg = rawArgs[i];

  if (arg === '--host' || arg === '--hostname' || arg === '-H') {
    const nextVal = rawArgs[i + 1];
    if (nextVal && !nextVal.startsWith('-')) {
      hostname = nextVal;
      i += 1;
    } else {
      hostname = '0.0.0.0';
    }
    continue;
  }

  if (arg.startsWith('--host=')) {
    hostname = arg.slice('--host='.length) || '0.0.0.0';
    continue;
  }

  if (arg.startsWith('--hostname=')) {
    hostname = arg.slice('--hostname='.length) || '0.0.0.0';
    continue;
  }

  if (arg === '--port' || arg === '-p') {
    const nextVal = rawArgs[i + 1];
    if (nextVal && !nextVal.startsWith('-')) {
      port = nextVal;
      i += 1;
    }
    continue;
  }

  if (arg.startsWith('--port=')) {
    port = arg.slice('--port='.length) || '3000';
    continue;
  }

  extraArgs.push(arg);
}

const hasBundlerFlag = extraArgs.includes('--webpack') || extraArgs.includes('--turbopack');

const nextArgs = [
  nextBin,
  'dev',
  ...(hasBundlerFlag ? [] : ['--turbopack']),
  '--hostname',
  hostname,
  '--port',
  port,
  ...extraArgs,
];

const childEnv = {
  ...process.env,
  PORT: port,
};

delete childEnv.FIRESTORE_EMULATOR_HOST;
delete childEnv.FIREBASE_AUTH_EMULATOR_HOST;
delete childEnv.FIREBASE_STORAGE_EMULATOR_HOST;

const child = spawn(process.execPath, nextArgs, {
  stdio: 'inherit',
  env: childEnv,
});

for (const signal of ['SIGINT', 'SIGTERM']) {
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
