declare module 'imagetracerjs' {
  export interface Color { r: number; g: number; b: number; a: number }
  /** Color index per pixel, [row][column], with a border of -1 around the picture. */
  export interface Quantized { array: number[][]; palette: Color[] }
  export interface ScannedPath {
    /** The outline, one step along a pixel edge at a time. */
    points: { x: number; y: number }[];
    boundingbox: [number, number, number, number];
    holechildren: number[];
    isholepath: boolean;
  }
  export interface Segment { type: 'L' | 'Q'; x1: number; y1: number; x2: number; y2: number; x3?: number; y3?: number }
  type Options = Record<string, unknown>;
  const ImageTracer: {
    checkoptions(options: Options): Options;
    colorquantization(img: { width: number; height: number; data: ArrayLike<number> }, options: Options): Quantized;
    layeringstep(q: Quantized, color: number): number[][];
    pathscan(layer: number[][], pathomit: number): ScannedPath[];
    internodes(paths: ScannedPath[], options: Options): unknown;
    batchtracepaths(nodes: unknown, ltres: number, qtres: number): { segments: Segment[] }[];
  };
  export default ImageTracer;
}
