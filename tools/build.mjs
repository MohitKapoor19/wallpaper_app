// Builds dist/Lumen-win32-x64/Lumen.exe from the locally installed Electron
// (no download needed): copies the runtime, renames the exe, embeds the icon
// and version info, and places the app in resources/app.
// usage: node tools/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ResEdit from 'resedit';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const electronDist = path.join(root, 'node_modules', 'electron', 'dist');
const out = path.join(root, 'dist', 'Lumen-win32-x64');

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(electronDist, out, { recursive: true, filter: (src) => !src.endsWith('default_app.asar') });
fs.renameSync(path.join(out, 'electron.exe'), path.join(out, 'Lumen.exe'));

// App files
const app = path.join(out, 'resources', 'app');
for (const item of ['src', 'wallpapers', 'assets']) fs.cpSync(path.join(root, item), path.join(app, item), { recursive: true });
const { devDependencies, scripts, ...runtimePkg } = pkg;
fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify(runtimePkg, null, 2));
// Production dependency: koffi + its Windows x64 binary only.
for (const dep of ['koffi', '@koromix/koffi-win32-x64']) {
  fs.cpSync(path.join(root, 'node_modules', dep), path.join(app, 'node_modules', dep), { recursive: true });
}

// Icon + version info
const exePath = path.join(out, 'Lumen.exe');
const exe = ResEdit.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true });
const res = ResEdit.NtExecutableResource.from(exe);
const icon = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(root, 'assets', 'lumen.ico')));
const group = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries)[0];
ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, group.id, group.lang, icon.icons.map((i) => i.data));
const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
const [a, b, c] = pkg.version.split('.').map(Number);
vi.setFileVersion(a, b, c, 0, 1033);
vi.setProductVersion(a, b, c, 0, 1033);
vi.setStringValues(
  { lang: 1033, codepage: 1200 },
  {
    ProductName: 'Lumen',
    FileDescription: 'Lumen live wallpapers',
    InternalName: 'Lumen',
    OriginalFilename: 'Lumen.exe',
    CompanyName: 'Lumen',
    FileVersion: pkg.version,
    ProductVersion: pkg.version,
  }
);
vi.outputToResourceEntries(res.entries);
res.outputResource(exe);
fs.writeFileSync(exePath, Buffer.from(exe.generate()));
console.log('Built', exePath);
