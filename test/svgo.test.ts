import { describe, expect, it } from 'vitest';
import { optimizeSvg, SVG_DEFAULTS } from '../src/core/svgo';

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
});
