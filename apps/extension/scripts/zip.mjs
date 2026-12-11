// Packs dist/ into a Chrome Web Store upload: pic-toolkit-extension-<version>.zip
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { zipSync } from 'fflate';

const root = new URL('..', import.meta.url).pathname;
const dist = join(root, 'dist');
const { version } = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8'));
const files = {};
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else files[relative(dist, p)] = readFileSync(p);
  }
};
walk(dist);
const out = join(root, `pic-toolkit-extension-${version}.zip`);
writeFileSync(out, zipSync(files, { level: 9 }));
console.log(`${relative(root, out)}  ${(statSync(out).size / 1024 / 1024).toFixed(2)} MB, ${Object.keys(files).length} files`);
