import { LIMITS, type Photo } from "@gaiaprotocol/personas";
import { shrink as shrinkTo } from "@gaiaprotocol/social/shrink";
import { useEffect, useState } from "react";
import { ask } from "./api.ts";
import { onForget } from "./forget.ts";

export const shrink = (file: Blob) =>
  shrinkTo(file, { side: LIMITS.photoSide, bytes: LIMITS.photo });

/** Hands a photo to the server, which answers what it calls it. */
export const sendPhoto = (jpeg: ArrayBuffer) =>
  ask<{ id: string }>("/personas/photos", { body: jpeg });

const IV = 12;

/** Photos are locked where they are stored, and the key comes with the post. */
async function open({ url, key }: Photo): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`The photo is not there: ${response.status}`);
  const file = await response.arrayBuffer();
  const bytes = Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (letter) =>
    letter.charCodeAt(0),
  );
  const opener = await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["decrypt"]);
  const jpeg = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: file.slice(0, IV) },
    opener,
    file.slice(IV),
  );
  return URL.createObjectURL(new Blob([jpeg], { type: "image/jpeg" }));
}

/** Addresses of the photos that were looked at last. */
const opened = new Map<string, Promise<string>>();
const MOST_OPENED = 60;

function addressOf(photo: Photo): Promise<string> {
  const known = opened.get(photo.url);
  // The last one looked at goes to the end.
  opened.delete(photo.url);
  const address = known ?? open(photo);
  opened.set(photo.url, address);
  address.catch(() => opened.delete(photo.url));
  const [oldest] = opened.keys();
  if (opened.size > MOST_OPENED && oldest) letGo(oldest);
  return address;
}

function letGo(url: string) {
  void opened.get(url)?.then(
    (address) => URL.revokeObjectURL(address),
    () => undefined,
  );
  opened.delete(url);
}

onForget(() => {
  for (const url of opened.keys()) letGo(url);
});

/** The address of a photo that someone posted, once it is here, or that it did not come. */
export function usePhoto(photo: Photo): { address?: string; failed?: true } {
  const [found, setFound] = useState<{ address?: string; failed?: true }>({});
  const { url, key } = photo;
  useEffect(() => {
    let isOver = false;
    addressOf({ url, key } as Photo).then(
      (address) => isOver || setFound({ address }),
      () => isOver || setFound({ failed: true }),
    );
    return () => {
      isOver = true;
    };
  }, [url, key]);
  return found;
}

/** A photo that has not been sent so far. */
export function useOwnPhoto(jpeg: ArrayBuffer | undefined): string | undefined {
  const [address, setAddress] = useState<string>();
  useEffect(() => {
    if (!jpeg) return setAddress(undefined);
    const own = URL.createObjectURL(new Blob([jpeg], { type: "image/jpeg" }));
    setAddress(own);
    return () => URL.revokeObjectURL(own);
  }, [jpeg]);
  return address;
}
