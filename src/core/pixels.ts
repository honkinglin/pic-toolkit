/**
 * Exact pixels of an image. A 2D canvas stores colors multiplied by their alpha, so reading them back
 * changes half-transparent pixels (a lot, where they are faint). WebGL hands them over as they are in the file.
 */
let gl: WebGLRenderingContext | null | undefined;

/** RGBA of the image, colors not touched by the alpha; null where WebGL isn't available or the image is too big for it. */
export async function straightPixels(file: Blob): Promise<ImageData | null> {
  gl ??= new OffscreenCanvas(1, 1).getContext('webgl') as WebGLRenderingContext | null;
  if (!gl || gl.isContextLost()) return null;
  const bmp = await createImageBitmap(file, { premultiplyAlpha: 'none' });
  const { width, height } = bmp;
  const texture = gl.createTexture(), buffer = gl.createFramebuffer();
  try {
    if (Math.max(width, height) > gl.getParameter(gl.MAX_TEXTURE_SIZE)) return null;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE); // the bitmap is already sRGB
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) return null;
    const data = new Uint8Array(width * height * 4);
    gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, data);
    return gl.getError() ? null : new ImageData(new Uint8ClampedArray(data.buffer), width, height);
  } finally {
    bmp.close();
    gl.deleteFramebuffer(buffer);
    gl.deleteTexture(texture);
  }
}

/** Whether any pixel is partly transparent. */
export function hasSoftAlpha({ data }: Pick<ImageData, 'data'>): boolean {
  for (let i = 3; i < data.length; i += 4) if (data[i]! > 0 && data[i]! < 255) return true;
  return false;
}
