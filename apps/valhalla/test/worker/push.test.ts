import { Buffer } from "node:buffer";
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";
import { reset, runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { HALL, type PushDevice } from "@gaiaprotocol/valhalla";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isDevice } from "../../worker/push.ts";
import { hall, Phone } from "./phone.ts";

interface Notification {
  title: string;
  body: string;
  navigate: string;
  tag: string;
  app_badge: string;
}

/** A browser that is subscribed to push messages, and reads them the way RFC 8291 says. */
class Browser {
  private readonly pair = createECDH("prime256v1");
  private readonly auth = randomBytes(16);
  readonly device: PushDevice;

  constructor(endpoint = `https://web.push.apple.com/${crypto.randomUUID()}`) {
    const p256dh = this.pair.generateKeys().toString("base64url");
    this.device = { endpoint, p256dh, auth: this.auth.toString("base64url") };
  }

  read(body: Uint8Array): Notification {
    const bytes = Buffer.from(body);
    const [salt, length] = [bytes.subarray(0, 16), bytes.readUInt8(20)];
    const [theirs, sealed] = [bytes.subarray(21, 21 + length), bytes.subarray(21 + length)];
    const derive = (secret: Uint8Array, by: Uint8Array, info: Uint8Array, size: number) =>
      Buffer.from(hkdfSync("sha256", secret, by, info, size));
    const info = Buffer.concat([
      Buffer.from("WebPush: info\0"),
      Buffer.from(this.device.p256dh, "base64url"),
      theirs,
    ]);
    const secret = derive(this.pair.computeSecret(theirs), this.auth, info, 32);
    const key = derive(secret, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
    const nonce = derive(secret, salt, Buffer.from("Content-Encoding: nonce\0"), 12);
    const opener = createDecipheriv("aes-128-gcm", key, nonce).setAuthTag(sealed.subarray(-16));
    const text = Buffer.concat([opener.update(sealed.subarray(0, -16)), opener.final()]);
    expect(text.at(-1)).toBe(2);
    const message = JSON.parse(text.subarray(0, -1).toString()) as {
      web_push: number;
      notification: Notification;
    };
    expect(message.web_push).toBe(8030);
    return message.notification;
  }
}

/** What the push services got. */
let posts: { url: string; headers: Headers; body: Uint8Array }[] = [];
let status = 201;

beforeEach(() => {
  posts = [];
  status = 201;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    const { headers, body } = init as { headers: HeadersInit; body: Uint8Array };
    posts.push({ url: String(url), headers: new Headers(headers), body });
    return new Response(null, { status });
  });
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await reset();
});

const arrived = (count: number) => vi.waitFor(() => expect(posts).toHaveLength(count));
const nothingMore = async (count: number) => {
  await new Promise((resolve) => setTimeout(resolve, 100));
  expect(posts).toHaveLength(count);
};

/** Someone who put their phone away. */
async function asleep(about = {}) {
  const [phone, browser] = [await Phone.open(about), new Browser()];
  await phone.ask("push", { device: browser.device });
  phone.tell({ t: "away", on: true });
  await phone.rest();
  return { phone, browser };
}

describe("a push message", () => {
  it("says who wrote, and never what", async () => {
    const { phone, browser } = await asleep();
    const ana = await Phone.open({ name: "ana", god: 46 });
    const { message } = await ana.write(phone.id, "Secret words");
    await arrived(1);
    const first = browser.read(posts[0]!.body);
    expect(first).toMatchObject({ title: "ana.gaia", body: "Wants to write to you" });
    expect(first.navigate).toBe(`https://valhalla.gaia.cc/chat/${message.room}`);
    expect(JSON.stringify(first)).not.toContain("Secret");
    expect(posts[0]?.url).toBe(browser.device.endpoint);
    expect(Buffer.from(posts[0]!.body).toString("latin1")).not.toContain("ana.gaia");
  });

  it("goes to the people who run Gaia in a rehearsal, and to them no more after it", async () => {
    const ours = { covered: true, rehearsal: true };
    const { phone, browser } = await asleep({ ...ours, official: true });
    const ana = await Phone.open({ ...ours, name: "ana" });
    const { room } = (await ana.write(phone.id, "Hi")).message;
    await arrived(1);
    expect(browser.read(posts[0]!.body)).toMatchObject({ title: "ana.gaia" });

    const notice = () =>
      runInDurableObject(hall(), (it) =>
        it["noticeFor"]({ room, person: phone.id, from: ana.id, due: 0 }),
      );
    expect(await notice()).toMatchObject({ title: "ana.gaia" });
    await Phone.open();
    expect(await notice()).toBeUndefined();
  });

  it("leads to where the app is tried, before it opens", async () => {
    const { phone, browser } = await asleep();
    await runInDurableObject(hall(), (it) => {
      it["env"] = { ...it["env"], PREVIEW_ORIGIN: "https://quiet-otter.example" };
    });
    const ana = await Phone.open();
    const { message } = await ana.write(phone.id, "Hi");
    await arrived(1);
    const { navigate } = browser.read(posts[0]!.body);
    expect(navigate).toBe(`https://quiet-otter.example/chat/${message.room}`);
    // The push service cannot read that, but it can read who we are.
    const [, token = ""] = /^vapid t=([^,]+)/.exec(posts[0]!.headers.get("authorization")!) ?? [];
    expect(Buffer.from(token.split(".")[1]!, "base64url").toString()).not.toContain("quiet-otter");
  });

  it("is signed with our key, for this push service", async () => {
    const { phone } = await asleep();
    const ana = await Phone.open();
    await ana.write(phone.id, "Hi");
    await arrived(1);
    const { headers } = posts[0]!;
    const [, token = "", key = ""] =
      /^vapid t=([^,]+), k=(.+)$/.exec(headers.get("authorization") ?? "") ?? [];
    expect(key).toBe(phone.welcome.me.pushKey);
    const [head, claims, signature] = token.split(".") as [string, string, string];
    const read = (part: string) => JSON.parse(Buffer.from(part, "base64url").toString()) as object;
    expect(read(head)).toEqual({ typ: "JWT", alg: "ES256" });
    expect(read(claims)).toMatchObject({
      aud: "https://web.push.apple.com",
      sub: "https://valhalla.gaia.cc",
    });
    const algorithm = { name: "ECDSA", namedCurve: "P-256" };
    const publicKey = await crypto.subtle.importKey(
      "raw",
      Buffer.from(key, "base64url"),
      algorithm,
      false,
      ["verify"],
    );
    const valid = await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      publicKey,
      Buffer.from(signature, "base64url"),
      Buffer.from(`${head}.${claims}`),
    );
    expect(valid).toBe(true);
    expect(headers.get("content-encoding")).toBe("aes128gcm");
    expect(headers.get("urgency")).toBe("high");
    expect(headers.get("topic")).toMatch(/^room-\d+$/);
  });

  it("does not come while the app is open", async () => {
    const { phone } = await asleep();
    const laptop = await Phone.open(phone.who);
    const ana = await Phone.open();
    await ana.write(phone.id, "Hi");
    await laptop.hear("message");
    await nothingMore(0);
  });

  it("comes once a minute for a room at most, and then for all that is new", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { phone, browser } = await asleep();
    const ana = await Phone.open();
    const { message } = await ana.write(phone.id, "One");
    await arrived(1);
    await ana.write(phone.id, "Two");
    await ana.write(phone.id, "Three");
    vi.setSystemTime(Date.now() + 30_000);
    await runDurableObjectAlarm(hall());
    await nothingMore(1);
    // They say yes on another device, so from now on it is a conversation like any other.
    await phone.ask("accept", { room: message.room });
    vi.setSystemTime(Date.now() + 31_000);
    await runDurableObjectAlarm(hall());
    await arrived(2);
    const second = browser.read(posts[1]!.body);
    expect(second).toMatchObject({ title: `God #${ana.who.god}`, body: "3 new messages" });
    expect(second.app_badge).toBe("3");
  });

  it("comes for the hall only when someone answers, unless they want all of it", async () => {
    const { phone, browser } = await asleep();
    const ana = await Phone.open({ name: "ana" });
    const { seq } = (await phone.say(HALL, "Who has a rare god?")).message;
    await ana.say(HALL, "Good morning");
    await nothingMore(0);
    await ana.say(HALL, "I have one", { reply: seq });
    await arrived(1);
    expect(browser.read(posts[0]!.body)).toMatchObject({
      title: "Great Hall",
      body: "ana.gaia answered you",
    });

    const loud = await asleep();
    await loud.phone.ask("notify", { room: HALL, to: "all" });
    await ana.say(HALL, "Good evening");
    await arrived(2);
    expect(loud.browser.read(posts[1]!.body).body).toBe("1 new message");
  });

  it("does not come for a room that is muted, or from someone who is blocked", async () => {
    const { phone } = await asleep();
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    const { message } = await ana.write(phone.id, "Hi");
    await arrived(1);
    await phone.ask("notify", { room: message.room, to: "none" });
    await ana.write(phone.id, "Hello?");
    await phone.ask("block", { who: ben.id, on: true });
    await phone.ask("notify", { room: HALL, to: "all" });
    await ben.say(HALL, "Hi all");
    await nothingMore(1);
  });

  it("tells about a new group", async () => {
    const { phone, browser } = await asleep();
    const ana = await Phone.open({ name: "ana" });
    await ana.makeGroup("Fire gods", [phone.id]);
    await arrived(1);
    expect(browser.read(posts[0]!.body)).toMatchObject({
      title: "Fire gods",
      body: "ana.gaia added you",
    });
  });

  it("comes from a group only once they have said yes to it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { phone, browser } = await asleep();
    const ana = await Phone.open();
    const { id: room } = await ana.makeGroup("Fire gods", [phone.id]);
    await arrived(1);
    const later = async (text: string) => {
      vi.setSystemTime(Date.now() + 61_000);
      await ana.say(room, text);
      await runDurableObjectAlarm(hall());
    };
    await later("Come in!");
    await nothingMore(1);
    await phone.ask("accept", { room });
    await later("Welcome!");
    await arrived(2);
    expect(browser.read(posts[1]!.body).body).toBe("3 new messages");
  });

  it("keeps the hall awake until the next one may come", async () => {
    const { phone } = await asleep();
    const ana = await Phone.open();
    await ana.write(phone.id, "One");
    await arrived(1);
    await vi.waitFor(() =>
      runInDurableObject(hall(), (it) => {
        expect(it["rings"].size).toBe(0);
        expect(it["ringing"]).toBeDefined();
      }),
    );
  });

  it("goes to no browser that is gone", async () => {
    const { phone } = await asleep();
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    status = 410;
    await ana.write(phone.id, "Hi");
    await arrived(1);
    await ben.write(phone.id, "Hi");
    await nothingMore(1);
  });

  it("goes to no one who signed out", async () => {
    const { phone } = await asleep({ session: "phone" });
    const ana = await Phone.open();
    await hall().signOut(phone.who.account, "phone");
    expect(await phone.closing()).toBe(4401);
    await ana.write(phone.id, "Hi");
    await nothingMore(0);
  });

  it("stops when the app says so", async () => {
    const { phone, browser } = await asleep();
    const ana = await Phone.open();
    await phone.ask("unpush", { endpoint: browser.device.endpoint });
    await ana.write(phone.id, "Hi");
    await nothingMore(0);
  });
});

describe("a device", () => {
  it("has a key, and the address of a push service that we know", async () => {
    const { device } = new Browser();
    for (const endpoint of [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://web.push.apple.com/abc",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
    ])
      expect(isDevice({ ...device, endpoint })).toBe(true);
    for (const endpoint of [
      "http://web.push.apple.com/abc",
      "https://web.push.apple.com:8443/abc",
      "https://web.push.apple.com.example.com/abc",
      "https://api.gaia.cc/me",
      "https://localhost/",
      "nothing",
    ])
      expect(isDevice({ ...device, endpoint })).toBe(false);
    expect(isDevice({ ...device, p256dh: "abc" })).toBe(false);
    expect(isDevice({ ...device, auth: "abc" })).toBe(false);

    const ana = await Phone.open();
    const elsewhere = { ...device, endpoint: "https://example.com/" };
    await expect(ana.ask("push", { device: elsewhere })).rejects.toThrow("cannot get");
  });
});
