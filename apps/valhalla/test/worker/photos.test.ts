import { env } from "cloudflare:workers";
import { reset, runDurableObjectAlarm } from "cloudflare:test";
import { HALL, LIMITS, type Photo } from "@gaiaprotocol/valhalla";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { measureJpeg } from "../../worker/picture.ts";
import { hall, Phone, request, setJudge } from "./phone.ts";
import { jpeg, sendPhoto, upload } from "./photo.ts";

beforeEach(() => setJudge());
afterEach(async () => {
  vi.useRealTimers();
  await reset();
});

const errorOf = async (response: Response) => ((await response.json()) as { error: string }).error;
const inBucket = async () => (await env.PHOTOS.list()).objects.map(({ key }) => key);

describe("a photo", () => {
  it("goes to the people in the room, and stays sealed in the bucket", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    const eve = await Phone.open();
    const { message } = await ana.write(ben.id, "Look at this");
    const { id } = await sendPhoto(ana, message.room, "My cat");
    await ben.hear("message");
    const photo = { id, width: 1_200, height: 900 };
    expect((await ben.hear("message")).message).toMatchObject({ text: "My cat", photo });

    const shown = await request(`photos/${id}`, ben.who);
    expect(shown.headers.get("content-type")).toBe("image/jpeg");
    expect(new Uint8Array(await shown.arrayBuffer())).toEqual(jpeg());
    expect((await request(`photos/${id}`, eve.who)).status).toBe(404);
    const stored = new TextDecoder("latin1").decode(await (await env.PHOTOS.get(id))?.bytes());
    expect(stored).not.toContain("pixels");
  });

  it("is only for its sender until it is in a message", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    const { id } = (await (await upload(ana)).json()) as Photo;
    expect((await request(`photos/${id}`, ana.who)).status).toBe(200);
    expect((await request(`photos/${id}`, ben.who)).status).toBe(404);
    const draft = { id: crypto.randomUUID(), photo: id };
    await expect(ben.ask("send", { room: HALL, draft })).rejects.toThrow("not there any more");
    await ana.ask("send", { room: HALL, draft });
    // And it is in one message alone.
    const another = { id: crypto.randomUUID(), photo: id };
    await expect(ana.ask("send", { room: HALL, draft: another })).rejects.toThrow("not there");
  });

  it("goes away with its message", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    const { id } = await sendPhoto(ana, HALL);
    const { seq } = (await ben.hear("message")).message;
    await ana.ask("unsend", { room: HALL, seq });
    expect((await request(`photos/${id}`, ben.who)).status).toBe(404);
    await vi.waitFor(async () => expect(await inBucket()).toEqual([]));
  });

  it("goes away after a day when it was never sent", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const ana = await Phone.open();
    await upload(ana);
    vi.setSystemTime(Date.now() + 25 * 60 * 60_000);
    await runDurableObjectAlarm(hall());
    await vi.waitFor(async () => expect(await inBucket()).toEqual([]));
  });

  it("is refused when the AI says so, or says nothing", async () => {
    const ana = await Phone.open();
    await setJudge({ photo: async () => "bad" });
    const bad = await upload(ana);
    expect([bad.status, await errorOf(bad)]).toEqual([
      422,
      "This photo is not allowed in Valhalla",
    ]);
    await setJudge({
      photo: async () => {
        throw new Error("down");
      },
    });
    expect((await upload(ana)).status).toBe(503);
    expect(await inBucket()).toEqual([]);
  });

  it("has to be a JPEG of a sensible size", async () => {
    const ana = await Phone.open();
    const page = new TextEncoder().encode("<script>alert(1)</script>");
    expect((await upload(ana, page)).status).toBe(415);
    expect((await upload(ana, jpeg(LIMITS.photoSide + 1, 10))).status).toBe(415);
    expect((await upload(ana, new Uint8Array(LIMITS.photo + 1))).status).toBe(413);
    expect(await inBucket()).toEqual([]);
  });

  it("is one of few in an hour", async () => {
    const ana = await Phone.open();
    for (let i = 0; i < 30; i++) expect((await upload(ana)).status).toBe(200);
    expect((await upload(ana)).status).toBe(429);
  });

  it("needs a seat", async () => {
    const ana = await Phone.open();
    await hall().keepOnly(["someone else"], Date.now() + 60 * 60_000);
    expect((await upload(ana)).status).toBe(403);
  });
});

describe("the size of a JPEG", () => {
  it("is read from the frame", () => {
    expect(measureJpeg(jpeg(640, 480))).toEqual({ width: 640, height: 480 });
  });

  it("is unknown when something is wrong with it", () => {
    for (const bytes of [
      new Uint8Array(),
      jpeg().subarray(0, 12),
      jpeg(0, 10),
      new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 4, 0, 0, 0, 0, 0, 0]),
      new Uint8Array([0xff, 0xd8, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]),
    ])
      expect(measureJpeg(bytes)).toBeUndefined();
  });
});
