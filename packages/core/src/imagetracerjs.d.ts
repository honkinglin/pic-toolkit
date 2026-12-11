declare module 'imagetracerjs' {
  const ImageTracer: {
    imagedataToSVG(imgd: { width: number; height: number; data: ArrayLike<number> }, options?: Record<string, unknown> | string): string;
  };
  export default ImageTracer;
}
