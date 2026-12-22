/** `picture-rules.ts` with the browser's tools: an `<img>` reads the file, a canvas draws it. */
import { JPEG_QUALITY, MIME, NotAPicture, prepare, type Drawing, type Picture } from "./picture-rules";

export * from "./picture-rules";

/** Loads the file as an `<img>` would. A browser turns a photo the way its camera says. */
async function decode(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } catch (cause) {
    throw new NotAPicture("The browser cannot read this file.", { cause });
  } finally {
    URL.revokeObjectURL(url);
  }
}

const encode = (canvas: HTMLCanvasElement, ext: "png" | "jpg") =>
  new Promise<Uint8Array>((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? blob.arrayBuffer().then((b) => resolve(new Uint8Array(b)), reject) : reject(new Error("The picture was not made smaller."))), MIME[ext], JPEG_QUALITY);
  });

const seeThrough = (context: CanvasRenderingContext2D, width: number, height: number) => {
  const { data } = context.getImageData(0, 0, width, height);
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
  return false;
};

/** The picture drawn on a canvas at `size`, kept for the next question about the same size. */
function drawing(img: HTMLImageElement): Drawing {
  let drawn: { key: string; canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } | undefined;
  const at = (size: { width: number; height: number }) => {
    const key = `${size.width}x${size.height}`;
    if (drawn?.key !== key) {
      const canvas = document.createElement("canvas");
      Object.assign(canvas, size);
      const context = canvas.getContext("2d")!;
      context.imageSmoothingQuality = "high";
      context.drawImage(img, 0, 0, size.width, size.height);
      drawn = { key, canvas, context };
    }
    return drawn;
  };
  return {
    width: img.naturalWidth,
    height: img.naturalHeight,
    encode: (size, ext) => encode(at(size).canvas, ext),
    seeThrough: async (size) => seeThrough(at(size).context, size.width, size.height),
  };
}

/** Throws `NotAPicture`. */
export async function preparePicture(file: Blob): Promise<Picture> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  return prepare(bytes, async (ext) => drawing(await decode(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: ext ? MIME[ext] : file.type }))));
}
