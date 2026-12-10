// Builds dist/Lumen-Setup-<version>.exe (per-user installer) from dist/Lumen-win32-x64.
// usage: npm run setup   (runs `npm run package` first)
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { version } = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const iscc = path.join(root, 'node_modules', 'innosetup-compiler', 'bin', 'ISCC.exe');
execFileSync(iscc, ['/Qp', `/DAppVersion=${version}`, path.join(root, 'tools', 'installer.iss')], { stdio: 'inherit' });
console.log('Built', path.join(root, 'dist', `Lumen-Setup-${version}.exe`));
