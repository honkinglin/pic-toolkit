/**
 * Draws the link preview images (public/og/<locale>/<page>-<hash>.png) with the installed Chrome.
 *
 *   pnpm og          draw the missing ones, delete the outdated ones
 *   pnpm og --all    draw all of them again
 *
 * Needs Node 22.18+ (loads TypeScript directly). Run it on a Mac: Chinese text uses PingFang SC.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TOOL_ICONS } from '../src/components/toolIcons.ts';
import { getDict } from '../src/i18n/index.ts';
import { OG_SIZE, ogCards, ogPath } from '../src/lib/og.ts';

const PUBLIC = fileURLToPath(new URL('../public', import.meta.url));
const read = (p) => readFileSync(p);
const fontDir = join(dirname(createRequire(import.meta.url).resolve('@fontsource-variable/geist/package.json')), 'files');
const font = read(join(fontDir, 'geist-latin-wght-normal.woff2')).toString('base64');
// The site's own colours (light theme).
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const color = (name) => css.match(new RegExp(`--${name}: (#[0-9a-f]+)`))[1];

const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const logo = readFileSync(join(PUBLIC, 'favicon.svg'), 'utf8').replace(/^<\?xml.*?\?>/, '');

// The logo's two overlapping squares, large: a tool's icon in front, or the format before and after.
function art(card) {
  if (!card.art) return '';
  if ('tool' in card.art) return `<div class="art"><i class="back"></i><i class="front">${renderToStaticMarkup(createElement(TOOL_ICONS[card.art.tool], { size: 150, strokeWidth: 1.5 }))}</i></div>`;
  return `<div class="art pair"><i class="back"><b>${esc(card.art.from)}</b></i><i class="front"><b>${esc(card.art.to)}</b></i></div>`;
}

const html = (card) => `<!doctype html><html lang="${card.locale === 'zh' ? 'zh-CN' : 'en'}"><meta charset="utf-8"><style>
@font-face { font-family: Geist; src: url(data:font/woff2;base64,${font}) format('woff2'); font-weight: 100 900; }
* { box-sizing: border-box; margin: 0; }
body { position: relative; width: ${OG_SIZE.width}px; height: ${OG_SIZE.height}px; overflow: hidden; padding: 64px 72px; display: flex; flex-direction: column; justify-content: space-between;
  font-family: Geist, "PingFang SC", sans-serif; color: ${color('ink')}; background: ${color(`tint-${card.tint}`)}; }
.brand { display: flex; align-items: center; gap: 16px; font-size: 32px; font-weight: 650; letter-spacing: -.01em; }
.brand svg { width: 52px; height: 52px; }
.text { width: ${card.art ? 640 : 1000}px; }
h1 { font-size: 92px; line-height: 1.04; font-weight: 700; letter-spacing: -.035em; text-wrap: balance; white-space: pre-line; }
h1:lang(zh-CN) { line-height: 1.16; letter-spacing: 0; font-weight: 600; }
.text p { margin-top: 22px; font-size: 34px; line-height: 1.35; color: ${color('ink')}; opacity: .72; text-wrap: balance; }
.points { font-size: 27px; font-weight: 550; color: ${color(`ink-${card.tint}`)}; display: flex; gap: 36px; }
.art { position: absolute; right: 72px; top: 125px; width: 380px; height: 380px; color: ${color(`ink-${card.tint}`)}; }
.art i { position: absolute; width: 270px; height: 270px; border-radius: 56px; display: grid; place-items: center; font-style: normal; }
.back { left: 0; top: 0; background: ${color(`ink-${card.tint}`)}; color: #fff; }
.front { right: 0; bottom: 0; background: #fff; box-shadow: 0 0 0 10px ${color(`tint-${card.tint}`)}; }
.pair b { font-size: 60px; line-height: 1; font-weight: 700; letter-spacing: -.02em; }
.pair .back { place-items: start; padding: 28px 34px; }
.pair .front b { font-size: 76px; }
</style><body>
<div class="brand">${logo}${esc(getDict(card.locale).site.name)}</div>
<div class="text"><h1>${esc(card.title)}</h1><p>${esc(card.sub)}</p></div>
<div class="points">${card.points.map((p) => `<span>${esc(p)}</span>`).join('')}</div>
${art(card)}</body></html>`;

const all = process.argv.includes('--all');
const cards = ogCards();
const wanted = new Set(cards.map(ogPath));
for (const l of new Set(cards.map((c) => c.locale))) {
  const dir = join(PUBLIC, 'og', l);
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) if (!wanted.has(`/og/${l}/${f}`)) rmSync(join(dir, f));
}
const todo = cards.filter((c) => all || !existsSync(join(PUBLIC, ogPath(c))));
if (todo.length) {
  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: OG_SIZE });
  for (const card of todo) {
    await page.setContent(html(card));
    // Long titles: shrink until the text clears the logo above and the line below, and no word sticks out.
    const fits = await page.evaluate(async () => {
      await document.fonts.ready;
      const [h1, text] = [document.querySelector('h1'), document.querySelector('.text')];
      const ok = () => text.offsetHeight <= 350 && h1.scrollWidth <= h1.clientWidth;
      for (let s = 92; !ok() && s > 48; s -= 2) h1.style.fontSize = `${s}px`;
      return ok() && document.fonts.check('700 40px Geist');
    });
    if (!fits) throw new Error(`Text doesn't fit: ${card.title}`);
    await page.screenshot({ path: join(PUBLIC, ogPath(card)) });
  }
  await browser.close();
}
const bytes = [...wanted].reduce((n, f) => n + statSync(join(PUBLIC, f)).size, 0);
console.log(`Link previews: ${todo.length} drawn, ${wanted.size} in total, ${(bytes / 1e6).toFixed(1)} MB`);
