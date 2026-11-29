// Shrinks phone photos in the browser before upload, so a 12-megapixel camera
// shot stays well under the server's 4 MB limit. Only camera and file uploads
// go through here; the sample bills are sent exactly as they are.

const MAX_SIDE = 1600;
const SKIP_BELOW_BYTES = 1.5 * 1024 * 1024;
const QUALITY = 0.85;

/**
 * Returns a JPEG whose long side is at most 1600 px, with the camera's EXIF
 * orientation applied. Returns the original file when it is already small
 * (under 1.5 MB and at most 1600 px), when the browser cannot decode it (HEIC
 * in Chrome, old browsers), or when shrinking would not make it smaller.
 */
export async function shrinkImage(file: File): Promise<File> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return file;
  }
  try {
    const { width, height } = bitmap;
    const long = Math.max(width, height);
    if (!long) return file;
    if (file.size < SKIP_BELOW_BYTES && long <= MAX_SIDE) return file;

    const scale = Math.min(1, MAX_SIDE / long);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    // JPEG has no alpha: paint white first so transparent PNGs don't turn black.
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", QUALITY));
    if (!blob || blob.size >= file.size) return file;
    const name = (file.name || "bill").replace(/\.[^.]+$/, "") + ".jpg";
    return new File([blob], name, { type: "image/jpeg" });
  } catch {
    return file;
  } finally {
    bitmap.close();
  }
}
