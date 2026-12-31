import { describe, expect, it } from 'vitest';
import { indentSvg, optimizeSvg, SVG_DEFAULTS } from '../src/core/svg-optimize';

// What an editor typically saves: XML declaration, comments, editor metadata, long numbers.
const INKSCAPE = `<?xml version="1.0" encoding="UTF-8" standalone="no"?>
<!-- Created with Inkscape -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"
  width="100" height="50" viewBox="0 0 100 50" version="1.1" id="svg8" inkscape:version="1.3">
  <sodipodi:namedview id="base" pagecolor="#ffffff"/>
  <metadata id="metadata5"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/></metadata>
  <g id="layer1" inkscape:label="Layer 1">
    <rect id="logo-box" x="10.123456" y="5.987654" width="30.000001" height="20.5" style="fill:#ff0000;stroke:none"/>
    <path id="p1" d="M 50.123456,10.654321 L 90.111111,10.654321 L 90.111111,40.222222 Z" fill="#0000ff"/>
  </g>
</svg>`;

describe('SVG optimizer', () => {
  it('removes editor leftovers and shortens numbers, keeping the drawing', () => {
    const out = optimizeSvg(INKSCAPE);
    expect(out.length).toBeLessThan(INKSCAPE.length / 2);
    expect(out).not.toMatch(/inkscape|sodipodi|metadata|<!--|<\?xml/);
    expect(out).toMatch(/viewBox="0 0 100 50"/);
    expect(out).toMatch(/#f00|red/);
    expect(out).not.toMatch(/\d\.\d{4}/); // 3 decimals at most
  });

  it('honours the options', () => {
    expect(optimizeSvg(INKSCAPE, { ...SVG_DEFAULTS, precision: 1 })).not.toMatch(/\d\.\d{2}/);
    const responsive = optimizeSvg(INKSCAPE, { ...SVG_DEFAULTS, responsive: true });
    expect(responsive).not.toMatch(/ width="100"/);
    expect(responsive).toMatch(/viewBox/);
    expect(optimizeSvg(INKSCAPE)).toMatch(/ width="100"/);
    expect(optimizeSvg(INKSCAPE, { ...SVG_DEFAULTS, keepIds: true })).toMatch(/id="logo-box"/);
    expect(optimizeSvg(INKSCAPE)).not.toMatch(/id="logo-box"/);
    expect(optimizeSvg(INKSCAPE, { ...SVG_DEFAULTS, pretty: true }).split('\n').length).toBeGreaterThan(3);
  });

  it('rejects what is not an SVG', () => {
    expect(() => optimizeSvg('<html><body>hi</body></html>')).toThrow();
    expect(() => optimizeSvg('<svg><g></svg')).toThrow();
  });

  const svg = (body: string, attrs = 'width="200" height="200" viewBox="0 0 200 200"') => `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${body}</svg>`;

  // Each of these came out drawn differently with svgtidy 0.1.6.
  it('keeps what the drawing depends on', () => {
    // A small scale is a factor of every coordinate.
    expect(optimizeSvg(svg('<g transform="scale(0.0125)"><path d="M1000 1000L9000 3000 5000 15000z"/></g>'), { ...SVG_DEFAULTS, precision: 1 })).toMatch(/scale\(0?\.0125\)/);
    // Defaults that override an inherited value.
    expect(optimizeSvg(svg('<g stroke="red" stroke-width="9"><path d="M20 20h60v60z" stroke="none"/><path d="M100 20h60v60"/></g>'))).toMatch(/stroke="none"/);
    expect(optimizeSvg(svg('<g fill="red" stroke-width="9"><path d="M0 0h60v60z" stroke="#00f" stroke-width="1"/><path d="M90 0h60v60z"/></g>'))).toMatch(/stroke-width="1"/);
    // Elements a stylesheet selects by name or place.
    const css = optimizeSvg(svg('<style>g rect{fill:red}g>circle{fill:blue}</style><g><rect width="50" height="50"/><circle cx="100" cy="140" r="40"/></g>'));
    expect(css).toMatch(/<g><rect [^>]*\/><circle [^>]*\/><\/g>/);
  });

  it('keeps every reference pointing at its element', () => {
    // Ids that start with each other, that are short already, and enough of them for two-letter names.
    const sets = [['hole', 'holes'], ['SVGID_1', 'SVGID_10', 'SVGID_100'], ['a', 'b', 'c', 'ab'], Array.from({ length: 60 }, (_, i) => `shape${i + 100}`)];
    for (const ids of sets) {
      const src = svg(ids.map((id, i) => `<path id="${id}" d="M${i} 0h9v9z"/>`).join('') + ids.map((id, i) => `<use href="#${id}" y="${i + 1}"/>`).join(''));
      for (let run = 0; run < 20; run++) { // svgtidy 0.1.6 renamed in a different order from run to run
        const out = optimizeSvg(src);
        const at = new Map([...out.matchAll(/<path [^>]*>/g)].map((m) => [m[0].match(/ id="([^"]*)"/)![1]!, +m[0].match(/ d="M(\d+)/i)![1]!]));
        const refs = [...out.matchAll(/<use [^>]*>/g)].map((m) => at.get(m[0].match(/href="#([^"]*)"/)![1]!));
        expect(refs, ids.slice(0, 4).join()).toEqual(ids.map((_, i) => i));
      }
    }
  });

  it('keeps references without a # pointing at their element', () => {
    const name = optimizeSvg(svg('<title id="name">Logo</title><path d="M0 0h9v9z"/>', 'viewBox="0 0 9 9" role="img" aria-labelledby="name"'));
    expect(name).toContain(`<title id="${name.match(/aria-labelledby="([^"]+)"/)![1]}">`);
    const click = optimizeSvg(svg('<path id="button" d="M0 0h9v9z"/><path d="M9 9h9v9z"><animate attributeName="opacity" to="0" dur="1s" begin="button.click"/></path>'));
    expect(click).toContain(`id="${click.match(/begin="([^".]+)\.click"/)![1]}"`);
  });

  it('takes SVGs with a namespace prefix', () => {
    expect(optimizeSvg('<svg:svg xmlns:svg="http://www.w3.org/2000/svg"><!-- x --><svg:path d="M0 0h9v9z"/></svg:svg>')).toMatch(/^<svg:svg [^>]*><svg:path [^>]*\/><\/svg:svg>$/);
  });

  it('keeps titles, descriptions, scripts, width and height', () => {
    const out = optimizeSvg(svg('<title>Logo</title><desc>A red box</desc><script>go()</script><path d="M0 0h9v9z" onclick="go()"/>'));
    for (const s of ['<title>Logo</title>', '<desc>A red box</desc>', 'go()</script>', 'onclick="go()"', 'width="200"', 'height="200"']) expect(out).toContain(s);
  });

  it('gives a responsive SVG without a viewBox one, from its size', () => {
    const out = optimizeSvg(svg('<path d="M0 0h9v9z"/>', 'width="120px" height="60"'), { ...SVG_DEFAULTS, responsive: true });
    expect(out).toContain('viewBox="0 0 120 60"');
    expect(out).not.toMatch(/ (width|height)=/);
  });

  it('never makes a file bigger', () => {
    const small = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M0 0h9v9z"/></svg>';
    expect(optimizeSvg(small).length).toBeLessThanOrEqual(small.length);
    const once = optimizeSvg(INKSCAPE);
    expect(optimizeSvg(once).length).toBeLessThanOrEqual(once.length);
  });

  it('indents elements but leaves text alone', () => {
    expect(indentSvg('<svg a="x>y"><g><path d="M0 0"/><text x="1">Hi <tspan>there</tspan> <a>x</a></text></g><style>a > b{fill:red}</style></svg>')).toBe(
      '<svg a="x>y">\n  <g>\n    <path d="M0 0"/>\n    <text x="1">Hi <tspan>there</tspan> <a>x</a></text>\n  </g>\n  <style>a > b{fill:red}</style>\n</svg>\n');
  });

  it('lines up text without adding spaces to it', () => {
    expect(optimizeSvg(svg('<text x="5" y="50">ab<tspan fill="red">cd</tspan>ef</text>'), { ...SVG_DEFAULTS, pretty: true })).toMatch(/>ab<tspan [^>]*>cd<\/tspan>ef<\/text>/);
  });

  it('keeps ids in files with scripts', () => {
    expect(optimizeSvg(svg('<script>document.getElementById("dot")</script><path id="dot" d="M0 0h9v9z"/>'))).toContain('id="dot"');
  });

  it('refuses invalid XML instead of handing it back', () => {
    for (const bad of ['<svg><g></svg>', '<svg><g/>', '<svg a=1/>', '<svg/><svg/>']) expect(() => optimizeSvg(bad), bad).toThrow();
  });
});
