import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { JPEG_QUALITY, NotAPicture, prepare, type Drawing, type Picture } from "../../app/src/shell/picture-rules";
import { pngSeeThrough } from "./png";

// The web's picture rules (app/src/shell/picture-rules.ts) with the phone's tools.

export type Source = "library" | "camera";

/** The camera is not allowed. */
export class NoCamera extends Error {}

/**
 * The files the user takes or chooses, as addresses in the cache. None when they close it. The camera is asked
 * for here, on the press. The library is Android's photo picker, which needs no permission.
 */
export async function pickPictures(source: Source): Promise<string[]> {
  if (source === "camera" && !(await ImagePicker.requestCameraPermissionsAsync()).granted) throw new NoCamera();
  // Quality 1: the file comes as it is, not packed again.
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 1 };
  const result = source === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync({ ...options, allowsMultipleSelection: true });
  return result.canceled ? [] : result.assets.map((a) => a.uri);
}

const remove = (file: File) => {
  try {
    if (file.exists) file.delete();
  } catch (e) {
    console.error(e);
  }
};

/** The picture at `uri`, turned the way its camera says, ready to draw at another size. */
async function drawing(uri: string): Promise<Drawing> {
  let whole;
  try {
    whole = await ImageManipulator.manipulate(uri).renderAsync();
  } catch (cause) {
    throw new NotAPicture("The phone cannot read this file.", { cause });
  }
  const { width, height } = whole;
  const made = new Map<string, Uint8Array>();
  const encode: Drawing["encode"] = async (size, ext) => {
    const key = `${size.width}x${size.height}.${ext}`;
    let bytes = made.get(key);
    if (!bytes) {
      const context = ImageManipulator.manipulate(uri);
      if (size.width !== width || size.height !== height) context.resize(size);
      const saved = await (await context.renderAsync()).saveAsync({ format: ext === "png" ? SaveFormat.PNG : SaveFormat.JPEG, compress: JPEG_QUALITY });
      const file = new File(saved.uri);
      bytes = await file.bytes();
      remove(file);
      made.set(key, bytes);
    }
    return bytes;
  };
  return { width, height, encode, seeThrough: async (size) => pngSeeThrough(await encode(size, "png")) };
}

/** Makes the file at `uri` ready to store, and takes its copy out of the cache. Throws `NotAPicture`. */
export async function preparePicture(uri: string): Promise<Picture> {
  const file = new File(uri);
  try {
    const bytes = await file.bytes();
    return await prepare(bytes, async (ext) => (ext === "svg" ? ({ width: 0, height: 0 } as Drawing) : drawing(uri)));
  } finally {
    remove(file);
  }
}
