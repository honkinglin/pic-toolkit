// Renders the extension icons from the site's favicon. Run after changing the logo: pnpm icons
import { mkdirSync, readFileSync } from 'node:fs';
import sharp from 'sharp';

const svg = readFileSync(new URL('../../web/public/favicon.svg', import.meta.url));
const out = new URL('../public/icons/', import.meta.url);
mkdirSync(out, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  await sharp(svg, { density: 72 * Math.ceil(size / 64) * 4 }).resize(size, size).png().toFile(new URL(`icon-${size}.png`, out).pathname);
}
console.log('icons written');
