const QUALITIES = [0.82, 0.7, 0.55, 0.4];

export interface Shrunk {
  width: number;
  height: number;
  jpeg: ArrayBuffer;
}

/**
 * Makes a picture small enough to send: so many pixels on its longer side, and so many bytes. It is
 * drawn anew, so nothing else that was in the file is left: not where and when it was taken, and
 * not with what.
 */
export async function shrink(file: Blob, most: { side: number; bytes: number }): Promise<Shrunk> {
  const address = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = address;
    await image.decode();
    const scale = Math.min(1, most.side / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    canvas.getContext("2d", { alpha: false })?.drawImage(image, 0, 0, width, height);
    for (const quality of QUALITIES) {
      const jpeg = await new Promise<Blob | null>((done) =>
        canvas.toBlob(done, "image/jpeg", quality),
      );
      if (jpeg && jpeg.size <= most.bytes) return { width, height, jpeg: await jpeg.arrayBuffer() };
    }
  } catch {
    // What the browser says about it is not for people.
  } finally {
    URL.revokeObjectURL(address);
  }
  throw new Error("This picture cannot be sent. Try another one.");
}
