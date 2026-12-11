/**
 * The slice of @pic-toolkit/core the extension uses. Importing the package index would also pull in
 * the AI background-removal worker, which loads its runtime from a CDN: extensions may not run remote code.
 */
export { convertFile } from '../../../packages/core/src/convert';
export * from '../../../packages/core/src/formats';
export { makeZip } from '../../../packages/core/src/zip';
export { getPool, isAbort } from '../../../packages/core/src/pool';
export { looksHeic, normalizeImageFiles, sourceSize } from '../../../packages/core/src/heic';
export type { CodecFormat, EngineState } from '../../../packages/core/src/pool';
