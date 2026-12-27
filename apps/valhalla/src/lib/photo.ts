import { LIMITS, type Photo } from "@gaiaprotocol/valhalla";
import { API } from "@gaiaprotocol/wallet/api";
import { useEffect, useState } from "react";
import { Lost, Refusal } from "./link.ts";
import type { Outgoing } from "./outgoing.ts";

const PHOTOS = `${API}/valhalla/photos`;
/** Photos that this phone has seen stay on it, so that they show at once and without a connection. */
const CACHE = "valhalla-photos";
const QUALITIES = [0.82, 0.7, 0.55, 0.4];

/**
 * Makes a picture small enough to send. It is drawn anew, so nothing else that was in the file is
 * left: not where and when it was taken, and not with what.
 */
export async function shrink(file: Blob): Promise<NonNullable<Outgoing["photo"]>> {
  const address = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = address;
    await image.decode();
    const scale = Math.min(1, LIMITS.photoSide / Math.max(image.naturalWidth, image.naturalHeight));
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
      if (jpeg && jpeg.size <= LIMITS.photo)
        return { width, height, jpeg: await jpeg.arrayBuffer() };
    }
  } catch {
    // What the browser says about it is not for people.
  } finally {
    URL.revokeObjectURL(address);
  }
  throw new Error("This picture cannot be sent. Try another one.");
}

/** Long enough for a large photo over a slow connection. */
const PATIENCE = 120_000;

/** Hands a photo to the hall. Answers what the hall calls it. */
export async function upload(jpeg: ArrayBuffer): Promise<string> {
  let response: Response;
  try {
    response = await fetch(PHOTOS, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "image/jpeg" },
      body: jpeg,
      signal: AbortSignal.timeout(PATIENCE),
    });
  } catch {
    throw new Lost();
  }
  const answer = (await response.json().catch(() => ({}))) as Partial<Photo> & {
    error?: string;
    wait?: number;
  };
  if (response.ok && answer.id) return answer.id;
  throw new Refusal(answer.error ?? "The photo did not get through. Try again.", answer.wait);
}

const nameOf = (id: string) => `/photos/${id}`;
const cache = () => globalThis.caches?.open(CACHE).catch(() => undefined);

/** Remembers a photo, so that nobody has to download what they have just sent. */
export async function rememberPhoto(id: string, jpeg: ArrayBuffer) {
  await (await cache())?.put(nameOf(id), new Response(jpeg)).catch(() => undefined);
}

export async function forgetPhoto(id: string) {
  const address = shown.get(id);
  shown.delete(id);
  // It may still be on its way here, and would stay then.
  await address?.then(
    (old) => URL.revokeObjectURL(old ?? ""),
    () => undefined,
  );
  await (await cache())?.delete(nameOf(id)).catch(() => undefined);
}

export async function forgetPhotos() {
  for (const id of shown.keys()) void forgetPhoto(id);
  await globalThis.caches?.delete(CACHE).catch(() => undefined);
}

/** Addresses of the photos that were looked at last. */
const shown = new Map<string, Promise<string | undefined>>();
const MOST_SHOWN = 80;

async function load(id: string): Promise<string | undefined> {
  const store = await cache();
  let found = await store?.match(nameOf(id));
  if (!found) {
    found = await fetch(`${PHOTOS}/${id}`, { credentials: "include" });
    if (found.status === 404) return;
    if (!found.ok) throw new Error(`The hall answered ${found.status}`);
    await store?.put(nameOf(id), found.clone()).catch(() => undefined);
  }
  return URL.createObjectURL(await found.blob());
}

/** The address of a photo, or undefined when it is not there any more. */
function addressOf(id: string): Promise<string | undefined> {
  const known = shown.get(id);
  // The last one looked at goes to the end.
  shown.delete(id);
  const address =
    known ??
    load(id).catch((error: unknown) => {
      shown.delete(id);
      throw error;
    });
  shown.set(id, address);
  const [oldest] = shown.keys();
  if (shown.size > MOST_SHOWN && oldest) {
    void shown.get(oldest)?.then((old) => URL.revokeObjectURL(old ?? ""));
    shown.delete(oldest);
  }
  return address;
}

export type Shown = { state: "loading" | "gone" | "failed" } | { state: "there"; address: string };

/** A photo that someone sent. Tries again when there is a connection again. */
export function usePhoto(id: string, on: boolean): Shown {
  const [found, setFound] = useState<Shown>({ state: "loading" });
  useEffect(() => {
    let gone = false;
    addressOf(id).then(
      (address) => {
        if (!gone) setFound(address ? { state: "there", address } : { state: "gone" });
      },
      () => {
        if (!gone) setFound((old) => (old.state === "there" ? old : { state: "failed" }));
      },
    );
    return () => {
      gone = true;
    };
  }, [id, on]);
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
