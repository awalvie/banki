import type { Store } from "../store";
import { type Catalog, readLegacyCatalog, readModernCatalog } from "./catalog";
import { Budget, inflateZstd } from "./limits";
import { type MediaMapEntry, readLegacyMediaMap, readModernMediaMap } from "./media";

/** Everything that differs between the old and the new package layout. */
export interface Format {
  /** The zip entry that holds the collection. */
  collectionFile: string;
  /** Turns a stored collection or media file into plain bytes. */
  unpack(data: Uint8Array, budget: Budget): Uint8Array;
  readMediaMap(map: Uint8Array, budget: Budget): MediaMapEntry[];
  readCatalog(store: Store): Promise<Catalog>;
}

const plain = (data: Uint8Array) => data;

const legacy = (collectionFile: string): Format => ({
  collectionFile,
  unpack: plain,
  readMediaMap: readLegacyMediaMap,
  readCatalog: readLegacyCatalog,
});

/** The version in `meta` picks the format (research section 1). */
export const FORMATS = {
  1: legacy("collection.anki2"),
  2: legacy("collection.anki21"),
  3: {
    collectionFile: "collection.anki21b",
    unpack: inflateZstd,
    readMediaMap: readModernMediaMap,
    readCatalog: readModernCatalog,
  } satisfies Format,
} as const;

export type Version = keyof typeof FORMATS;
