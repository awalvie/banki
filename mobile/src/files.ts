import * as DocumentPicker from "expo-document-picker";
import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { Platform, Share } from "react-native";

// The user's files: take one in with the system picker, give one out with the share sheet.
// Both pass through the cache, and neither copy stays there.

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
 * Opens the share sheet with a file of these bytes. Gives back false when the user closed the sheet and the phone
 * says so. iOS says so; Android never does, so there it is always true.
 */
export async function shareFile(name: string, bytes: Uint8Array): Promise<boolean> {
  const dir = new Directory(shareDir(), String(Date.now()));
  dir.create({ intermediates: true });
  const file = new File(dir, name);
  await file.write(bytes);
  let sent = true;
  if (Platform.OS === "ios") sent = (await Share.share({ url: file.uri })).action !== Share.dismissedAction;
  else await Sharing.shareAsync(file.uri, { mimeType: "application/octet-stream", dialogTitle: name });
  if (sent) setTimeout(() => remove(dir), KEEP_SHARED_MS);
  else remove(dir);
  return sent;
}
