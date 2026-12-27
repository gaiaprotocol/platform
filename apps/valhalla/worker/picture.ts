/** The size of a JPEG, or undefined when the bytes are not one. */
export function measureJpeg(bytes: Uint8Array): { width: number; height: number } | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 4 || view.getUint16(0) !== 0xffd8) return;
  // A row of segments, each with its kind and its length. One of them is the start of the frame.
  for (let at = 2; at + 9 <= bytes.length;) {
    if (bytes[at] !== 0xff) return;
    const kind = view.getUint8(at + 1);
    const isFrame = kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind);
    if (isFrame) {
      const [height, width] = [view.getUint16(at + 5), view.getUint16(at + 7)];
      return width && height ? { width, height } : undefined;
    }
    // The pixels start here, so the frame should have come before.
    if (kind === 0xda) return;
    at += 2 + view.getUint16(at + 2);
  }
}
