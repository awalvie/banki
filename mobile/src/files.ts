import * as DocumentPicker from "expo-document-picker";
import { Directory, File, Paths } from "expo-file-system";
import { Platform, Share } from "react-native";
import { OutOfRoom } from "../../app/src/engine/store";
import { saveAsync } from "../modules/save-file";

// The user's files: take one in with the system picker, give one out with the save dialog (Android) or the share
// sheet (iOS). Both pass through the cache, and neither copy stays there.

/** The app that got a shared file may still be reading it when the share sheet closes. */
const KEEP_SHARED_MS = 10 * 60 * 1000;

const shareDir = () => new Directory(Paths.cache, "share");

const remove = (entry: File | Directory) => {
  try {
    if (entry.exists) entry.delete();
  } catch (e) {
    console.error(e);
  }
};

/** Removes copies that an earlier run of the app left behind. */
export function removeLeftovers() {
  remove(shareDir());
  remove(new Directory(Paths.cache, "DocumentPicker"));
  remove(new Directory(Paths.cache, "ImagePicker"));
  remove(new Directory(Paths.cache, "ImageManipulator"));
}

export type Picked = {
  name: string;
  /** The bytes of the file. It can be read once: the copy in the cache goes with it. */
  read: () => Promise<Uint8Array>;
};

/** Asks for a file. null when the user closes the picker. Any type: Android often mislabels `.apkg` and `.banki`. */
export async function pickFile(): Promise<Picked | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: "*/*", copyToCacheDirectory: true });
  if (result.canceled) return null;
  const { name, uri } = result.assets[0]!;
  return {
    name,
    read: async () => {
      const copy = new File(uri);
      try {
        return await copy.bytes();
      } finally {
        remove(copy);
      }
    },
  };
}

/**
 * Gives the user a file of these bytes. true only when banki knows it left the app:
 * - Android: the system's save dialog, then the file is written and read back (modules/save-file).
 * - iOS: the share sheet, which says when the user closed it.
 * false when the user closed either one. Throws when the file could not be written.
 */
export async function saveFile(name: string, bytes: Uint8Array): Promise<boolean> {
  const dir = new Directory(shareDir(), String(Date.now()));
  dir.create({ intermediates: true });
  const file = new File(dir, name);
  let shared = false;
  try {
    await file.write(bytes);
    if (Platform.OS !== "ios") return await saveAsync(file.uri, name);
    shared = (await Share.share({ url: file.uri })).action !== Share.dismissedAction;
    return shared;
  } catch (e) {
    // A full disk gets its own line, as in the database.
    if (e instanceof Error && e.message.includes("ENOSPC")) throw new OutOfRoom();
    throw e;
  } finally {
    // The app that got a shared file may still be reading it. Every other copy can go at once.
    if (shared) setTimeout(() => remove(dir), KEEP_SHARED_MS);
    else remove(dir);
  }
}
