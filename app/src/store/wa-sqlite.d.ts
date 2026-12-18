// wa-sqlite ships types only for its package root. Loose types for the files we import.
declare module "wa-sqlite/src/sqlite-api.js" {
  export const SQLITE_ROW: number;
  export const SQLITE_UTF8: number;
  export const SQLITE_DETERMINISTIC: number;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  export function Factory(module: unknown): any;
}
declare module "wa-sqlite/dist/wa-sqlite.mjs" {
  const factory: (config?: { wasmBinary?: BufferSource; locateFile?: (name: string) => string }) => Promise<unknown>;
  export default factory;
}
declare module "wa-sqlite/dist/wa-sqlite-async.mjs" {
  const factory: (config?: { wasmBinary?: BufferSource; locateFile?: (name: string) => string }) => Promise<unknown>;
  export default factory;
}
declare module "wa-sqlite/src/examples/IDBBatchAtomicVFS.js" {
  export class IDBBatchAtomicVFS {
    constructor(name: string);
    close(): Promise<void>;
  }
}
declare module "wa-sqlite/src/examples/MemoryVFS.js" {
  export class MemoryVFS {
    mapNameToFile: Map<string, { name: string; flags: number; size: number; data: ArrayBuffer }>;
  }
}
declare module "wa-sqlite/src/examples/AccessHandlePoolVFS.js" {
  export class AccessHandlePoolVFS {
    constructor(directory: string);
    isReady: Promise<void>;
    close(): Promise<void>;
  }
}
declare module "*.wasm?inline" {
  const url: string;
  export default url;
}
