// Temporary helper: run the e2e suite against an ephemeral in-memory MongoDB.
import { MongoMemoryServer } from 'mongodb-memory-server';
import { spawn } from 'node:child_process';

const mongod = await MongoMemoryServer.create({
  binary: { version: '7.0.5' },
  instance: { port: 27017, dbName: 'hakathon-test' },
});
console.log('MongoMemoryServer up:', mongod.getUri());

const child = spawn(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['vitest', 'run', '--config', './vitest.config.e2e.ts'],
  { cwd: 'E:/Hakathon/hackthon-backend', stdio: 'inherit', shell: false },
);

child.on('exit', async (code) => {
  await mongod.stop();
  process.exit(code ?? 1);
});
