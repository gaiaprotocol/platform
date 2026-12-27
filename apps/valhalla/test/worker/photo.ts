import type { Photo } from "@gaiaprotocol/valhalla";
import { type Phone, request } from "./phone.ts";

/** The start of a JPEG, which is all that the server looks at, and some bytes to tell it by. */
export function jpeg(width = 1_200, height = 900, inside = "pixels") {
  const start = [0xff, 0xd8, 0xff, 0xe0, 0, 6, 74, 70, 73, 70];
  const size = [height >> 8, height & 255, width >> 8, width & 255];
  const frame = [0xff, 0xc0, 0, 11, 8, ...size, 1, 1, 0x11, 0];
  return new Uint8Array([...start, ...frame, ...new TextEncoder().encode(inside)]);
}

export const upload = (phone: Phone, body: Uint8Array = jpeg()) =>
  request("photos", phone.who, { method: "POST", body });

export async function sendPhoto(phone: Phone, room: number, text?: string): Promise<Photo> {
  const photo = (await (await upload(phone)).json()) as Photo;
  const draft = { id: crypto.randomUUID(), photo: photo.id, ...(text ? { text } : {}) };
  await phone.ask("send", { room, draft });
  return photo;
}
