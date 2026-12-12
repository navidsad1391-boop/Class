import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

if (process.env.VITE_SERVER_URL) {
  const url = new URL(process.env.VITE_SERVER_URL);
  if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || url.username || url.password) throw new Error('VITE_SERVER_URL must be a public HTTPS origin, with no path or credentials.');
}

const root = fileURLToPath(new URL('../', import.meta.url));
const output = path.join(root, 'android-app/app/build/generated/novaraWebAssets');
const result = spawnSync(process.execPath, [
  path.join(root, 'node_modules/vite/bin/vite.js'), 'build', '--outDir', output,
], { cwd: root, env: { ...process.env, VITE_STATIC_MODE: 'true' }, stdio: 'inherit' });
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
fs.renameSync(path.join(output, 'client.html'), path.join(output, 'index.html'));

// Check every file referenced directly by the entry, plus all split chunks/fonts,
// then record hashes so CI can verify the bytes actually packaged inside each APK.
const html = fs.readFileSync(path.join(output, 'index.html'), 'utf8');
for (const match of html.matchAll(/(?:src|href)="(\.\/[^"?#]+)(?:[?#][^"]*)?"/g)) {
  if (!fs.statSync(path.join(output, match[1])).isFile()) throw new Error(`Missing asset: ${match[1]}`);
}
const files = {};
function visit(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) visit(full);
    else files[path.relative(output, full).split(path.sep).join('/')] = createHash('sha256').update(fs.readFileSync(full)).digest('hex');
  }
}
visit(output);
if (!Object.keys(files).some(name => name.endsWith('.js'))) throw new Error('No bundled JavaScript');
fs.writeFileSync(path.join(output, 'bundle-info.json'), JSON.stringify({ files, serverOrigin: process.env.VITE_SERVER_URL ? new URL(process.env.VITE_SERVER_URL).origin : '' }, null, 2));
console.log(`Verified ${Object.keys(files).length} bundled web files for the Android APKs.`);
