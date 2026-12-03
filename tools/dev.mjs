// For working on the studio itself: rebuilds the web app on change and restarts the server on change.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const run = (cwd, args) => spawn(process.execPath, args, { cwd, stdio: 'inherit' });

const children = [
  run(path.join(root, 'web'), [path.join('node_modules', 'vite', 'bin', 'vite.js'), 'build', '--watch']),
  run(root, ['--watch-path=server/src', '--watch-path=shared/src', path.join('server', 'src', 'main.ts')]),
];
const stop = () => children.forEach((child) => child.kill());
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
for (const child of children) child.on('exit', stop);
