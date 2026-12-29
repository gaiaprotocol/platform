import type { Live } from "@gaiaprotocol/personas";
import type { Actor } from "@gaiaprotocol/personas/backstage";
import { expect, vi } from "vitest";
import { stage } from "./people.ts";

/** The start of a JPEG, which is all that the server looks at, and some bytes to tell it by. */
export function jpeg(width = 1_200, height = 900, inside = "pixels") {
  const start = [0xff, 0xd8, 0xff, 0xe0, 0, 6, 74, 70, 73, 70];
  const size = [height >> 8, height & 255, width >> 8, width & 255];
  const frame = [0xff, 0xc0, 0, 11, 8, ...size, 1, 1, 0x11, 0];
  return new Uint8Array([...start, ...frame, ...new TextEncoder().encode(inside)]);
}

const caller = (who: object) => ({ "x-caller": encodeURIComponent(JSON.stringify(who)) });

export const upload = (who: Actor, body: Uint8Array = jpeg()) =>
  stage().fetch(
    new Request("https://api.gaia.cc/personas/photos", {
      method: "POST",
      headers: caller(who),
      body,
    }),
  );

/** Sends a photo, and answers what the server calls it. */
export async function send(who: Actor, body?: Uint8Array): Promise<string> {
  const response = await upload(who, body);
  const { id, error } = (await response.json()) as { id?: string; error?: string };
  if (!id) throw Object.assign(new Error(error), { status: response.status });
  return id;
}

/** Someone's app, listening. Their line was down since a moment, if there is one. */
export async function listen(who: object, session = "first", since?: number) {
  const { webSocket } = await stage().fetch(
    new Request(`https://api.gaia.cc/personas/live${since ? `?since=${since}` : ""}`, {
      headers: { ...caller({ ...who, session }), Upgrade: "websocket" },
    }),
  );
  if (!webSocket) throw new Error("There was no socket");
  const heard: string[] = [];
  let isOpen = true;
  webSocket.addEventListener("message", ({ data }) => void heard.push(String(data)));
  webSocket.addEventListener("close", () => (isOpen = false));
  webSocket.accept();
  return {
    heard,
    /** What every line begins with, taken off the rest. */
    async hello() {
      await vi.waitFor(() => expect(heard).not.toEqual([]));
      return JSON.parse(heard.shift() ?? "") as Extract<Live, { t: "hello" }>;
    },
    close: () => webSocket.close(1000),
    isOpen: () => isOpen,
    /** What came in after a moment. */
    async rest() {
      await new Promise((done) => setTimeout(done, 30));
      const news = heard.splice(0).map((one) => JSON.parse(one) as Live);
      return news.filter(({ t }) => t !== "hello");
    },
  };
}
