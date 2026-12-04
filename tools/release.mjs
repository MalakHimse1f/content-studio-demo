import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const version = fs.readFileSync(path.join(root, '.node-version'), 'utf8').trim();
const windows = process.platform === 'win32';
const pnpm = process.env.npm_execpath;
const flags = process.argv.slice(2);

if (!windows && process.platform !== 'darwin') throw new Error('Build each release on Windows or macOS.');
if (process.versions.node !== version) throw new Error(`Use Node ${version} to build this release.`);
if (!pnpm || path.basename(pnpm).split('.')[0] !== 'pnpm') throw new Error('Run pnpm release.');
if (flags.some((flag) => flag !== '--offline')) throw new Error('Usage: pnpm release [--offline]');

const nodeDir = path.dirname(fs.realpathSync(process.execPath));
const nodeLicense = [nodeDir, path.dirname(nodeDir)]
  .map((dir) => path.join(dir, 'LICENSE'))
  .find((file) => fs.existsSync(file));
if (!nodeLicense) throw new Error(`Use the official Node ${version} distribution with its LICENSE file.`);

const env = { ...process.env, PATH: `${nodeDir}${path.delimiter}${process.env.PATH ?? ''}` };
function run(file, args, cwd = root) {
  const result = spawnSync(file, args, { cwd, env, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${path.basename(file)} ${args.join(' ')} failed (${result.status ?? result.signal}).`);
}
const runPnpm = (...args) => run(process.execPath, [pnpm, ...args]);

// Node can run server/src directly. It refuses to strip TypeScript from node_modules,
// so emit JavaScript for the three workspace packages that deploy installs there.
function compilePackage(packageDir) {
  const source = path.join(packageDir, 'src');
  if (fs.lstatSync(packageDir).isSymbolicLink() || fs.lstatSync(source).isSymbolicLink()) {
    throw new Error(`Expected a deployed copy at ${packageDir}.`);
  }
  const entries = fs.globSync('**/*.ts', { cwd: source }).map((entry) => path.join(source, entry));
  runPnpm('exec', 'tsc', '--ignoreConfig', '--noCheck', '--module', 'nodenext', '--target', 'es2024',
    '--rewriteRelativeImportExtensions', '--allowJs', '--rootDir', source, '--outDir', path.join(packageDir, 'compiled'), ...entries);

  const manifest = path.join(packageDir, 'package.json');
  const data = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  data.exports = JSON.parse(JSON.stringify(data.exports), (key, value) => {
    if (key === 'types') return undefined;
    return typeof value === 'string' ? value.replace(/^\.\/src\/(.+)\.ts$/, './compiled/$1.js') : value;
  });
  // pnpm can hard-link a manifest back to its workspace. Replace the link itself.
  const replacement = `${manifest}.release`;
  fs.writeFileSync(replacement, `${JSON.stringify(data, null, 2)}\n`);
  fs.renameSync(replacement, manifest);
  fs.rmSync(source, { recursive: true });
}

const output = path.join(root, 'dist');
fs.mkdirSync(output, { recursive: true });
const staging = fs.mkdtempSync(path.join(output, '.release-'));
const bundle = path.join(staging, 'Content Studio');
const server = path.join(bundle, 'server');
const target = path.join(output, `Content-Studio-${windows ? 'windows' : 'macos'}-${process.arch}.zip`);

try {
  runPnpm('--filter', '@studio/web', 'exec', 'vite', 'build', '--outDir', path.join(bundle, 'web', 'dist'));
  runPnpm('--filter', '@studio/server', 'deploy', '--legacy', '--prod', ...flags, '--config.node-linker=hoisted', server);
  for (const name of ['@studio/shared', 'effect-acp', 'effect-codex-app-server']) {
    compilePackage(path.join(server, 'node_modules', name));
  }

  fs.cpSync(path.join(root, 'third_party'), path.join(bundle, 'third_party'), { recursive: true });
  const runtime = path.join(bundle, 'runtime');
  fs.mkdirSync(runtime);
  const bundledNode = path.join(runtime, windows ? 'node.exe' : 'node');
  fs.copyFileSync(process.execPath, bundledNode);
  fs.copyFileSync(nodeLicense, path.join(runtime, 'LICENSE'));

  const templates = path.join(root, 'tools', 'release');
  const launcher = windows ? 'Open Content Studio.cmd' : 'Open Content Studio.command';
  const script = fs.readFileSync(path.join(templates, launcher), 'utf8');
  fs.writeFileSync(path.join(bundle, launcher), windows ? script.replace(/\r?\n/g, '\r\n') : script, { mode: 0o755 });
  if (!windows) fs.chmodSync(bundledNode, 0o755);
  fs.copyFileSync(path.join(templates, 'Start Here.txt'), path.join(bundle, 'Start Here.txt'));
  fs.copyFileSync(path.join(root, 'docs', 'FORMAT-SKILLS.md'), path.join(bundle, 'Content Formats.md'));

  const archive = path.join(staging, 'Content-Studio.zip');
  if (windows) run('tar.exe', ['-a', '-cf', archive, path.basename(bundle)], staging);
  else run('/usr/bin/ditto', ['-c', '-k', '--keepParent', bundle, archive], staging);
  fs.renameSync(archive, target);
  console.log(target);
} finally {
  fs.rmSync(staging, { recursive: true, force: true });
}
