/**
 * The slice of @pic-toolkit/core the extension uses. Importing the package index would also pull in
 * the AI background-removal worker, which loads its runtime from a CDN: extensions may not run remote code.
 */
export { convertFile } from '../../../packages/core/src/convert';
export * from '../../../packages/core/src/formats';
export { makeZip } from '../../../packages/core/src/zip';
export { getPool } from '../../../packages/core/src/pool';
export type { CodecFormat, EngineState } from '../../../packages/core/src/pool';
