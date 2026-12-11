// src/core is the image engine: no UI. It must not import from the rest of the site (components, i18n,
// pages…) or from UI frameworks, so it stays testable on its own and easy to reuse later.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

const CORE = new URL('../src/core/', import.meta.url).pathname;
const FORBIDDEN = [/^\.\.\//, /^react(-dom)?(\/|$)/, /^astro(\/|:|$)/, /^@astrojs\//, /^lucide-react$/, /^@\/|^~\//];
const files = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : /\.(ts|tsx|mts)$/.test(e.name) ? [join(d, e.name)] : []));

const bad = [];
for (const f of files(CORE)) {
  const src = readFileSync(f, 'utf8');
  for (const m of src.matchAll(/(?:import|export)[^'"]*?from\s*['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)|new URL\(\s*['"]([^'"]+)['"]/g)) {
    const spec = m[1] ?? m[2] ?? m[3];
    if (FORBIDDEN.some((re) => re.test(spec))) bad.push(`${relative(process.cwd(), f)}: ${spec}`);
  }
}
if (bad.length) {
  console.error('src/core must not import UI or site code:\n  ' + bad.join('\n  '));
  process.exit(1);
}
console.log(`core boundary OK (${files(CORE).length} files)`);
