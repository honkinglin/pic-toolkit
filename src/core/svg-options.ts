/** SVG optimizer settings: kept apart from svg-optimize.ts so pages can use them without loading svgtidy. */
export interface SvgOptions {
  /** Decimal places kept in numbers and path data (1–5; more where a transform magnifies). Fewer = smaller, coarser. */
  precision: number;
  /** Drop width/height (keep viewBox) so the SVG scales to its container. */
  responsive: boolean;
  /** Keep id attributes as they are (CSS or scripts outside the file may refer to them). */
  keepIds: boolean;
  /** Indented output instead of one line. */
  pretty: boolean;
}

export const SVG_DEFAULTS: SvgOptions = { precision: 3, responsive: false, keepIds: false, pretty: false };
