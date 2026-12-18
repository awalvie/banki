/** Hands the bytes to the browser as a download. */
export function download(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/octet-stream" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  // The click starts the download at once, so the URL can go.
  setTimeout(() => URL.revokeObjectURL(url));
}
