import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { me } from "./hall.ts";

const KEY = "BAcd-_8";
const toBytes = (key: string) =>
  Uint8Array.from(atob(key.replaceAll("-", "+").replaceAll("_", "/") + "="), (c) => c.charCodeAt(0))
    .buffer;

/** What the app is to notifications. */
const valhalla = vi.hoisted(() => ({
  known: undefined as unknown,
  place: "inside",
  ask: vi.fn(async (_what: string, _with: unknown): Promise<unknown> => ({ value: null })),
}));
vi.mock("../../src/lib/valhalla.ts", () => ({
  app: { get: () => ({ known: valhalla.known, place: valhalla.place }) },
  ask: valhalla.ask,
  link: { ask: valhalla.ask },
}));

/** A phone, with the push service of its browser. */
function newPhone() {
  const phone = {
    permission: "default" as NotificationPermission,
    /** What the person says when the browser asks them. */
    answer: "granted" as NotificationPermission,
    subscribed: null as { endpoint: string; key: string } | null,
    made: 0,
    /** Whether its push service can be reached. */
    works: true,
    remembered: new Map<string, string>(),
  };
  const subscription = () =>
    phone.subscribed && {
      endpoint: phone.subscribed.endpoint,
      options: { applicationServerKey: toBytes(phone.subscribed.key) },
      toJSON: () => ({ endpoint: phone.subscribed?.endpoint, keys: { p256dh: "p", auth: "a" } }),
      unsubscribe: async () => {
        phone.subscribed = null;
        return true;
      },
    };
  const registration = {
    pushManager: {
      getSubscription: async () => subscription(),
      subscribe: async ({ applicationServerKey }: { applicationServerKey: string }) => {
        if (!phone.works) throw new DOMException("Registration failed", "AbortError");
        phone.subscribed = {
          endpoint: `https://push.example/${++phone.made}`,
          key: applicationServerKey,
        };
        return subscription();
      },
    },
  };
  vi.stubGlobal("navigator", {
    userAgent: "",
    serviceWorker: {
      ready: Promise.resolve(registration),
      getRegistration: async () => registration,
    },
  });
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", {
    get permission() {
      return phone.permission;
    },
    requestPermission: async () => (phone.permission = phone.answer),
  });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => phone.remembered.get(key) ?? null,
    setItem: (key: string, value: string) => phone.remembered.set(key, value),
    removeItem: (key: string) => phone.remembered.delete(key),
  });
  return phone;
}

let phone: ReturnType<typeof newPhone>;

/** The app is opened, on the same phone as before. */
async function open() {
  vi.resetModules();
  const { push, ...rest } = await import("../../src/lib/push.ts");
  return { ...rest, state: () => push.get().state };
}
const told = () => valhalla.ask.mock.calls;

beforeEach(() => {
  phone = newPhone();
  valhalla.known = { me: { ...me, pushKey: KEY } };
  valhalla.place = "inside";
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("notifications", () => {
  it("are off until someone turns them on", async () => {
    const { lookAtPush, turnOnPush, state } = await open();
    await lookAtPush();
    expect(state()).toBe("off");
    expect(told()).toEqual([]);
    await turnOnPush();
    expect(state()).toBe("on");
    const device = { endpoint: "https://push.example/1", p256dh: "p", auth: "a" };
    expect(told()).toEqual([["push", { device }]]);
  });

  it("stay on, and the hall hears where this phone is each time the app is opened", async () => {
    await (await open()).turnOnPush();
    const { lookAtPush, state } = await open();
    await lookAtPush();
    await lookAtPush();
    expect(state()).toBe("on");
    expect(phone.made).toBe(1);
    expect(told()).toHaveLength(2);
  });

  it("come back when the browser has lost them", async () => {
    await (await open()).turnOnPush();
    phone.subscribed = null;
    const { lookAtPush, state } = await open();
    await lookAtPush();
    expect(state()).toBe("on");
    expect(told().at(-1)).toMatchObject([
      "push",
      { device: { endpoint: "https://push.example/2" } },
    ]);
  });

  it("move to a new key of ours", async () => {
    await (await open()).turnOnPush();
    valhalla.known = { me: { ...me, pushKey: "BBBBBB8" } };
    await (await open()).lookAtPush();
    expect(phone.subscribed).toEqual({ endpoint: "https://push.example/2", key: "BBBBBB8" });
  });

  it("are told again when the hall did not hear it", async () => {
    await (await open()).turnOnPush();
    const { lookAtPush } = await open();
    valhalla.ask.mockResolvedValueOnce(undefined);
    await lookAtPush();
    await lookAtPush();
    expect(told()).toHaveLength(3);
  });

  it("come back once the push service of the browser works again", async () => {
    await (await open()).turnOnPush();
    phone.subscribed = null;
    phone.works = false;
    const { lookAtPush, state } = await open();
    await lookAtPush();
    expect(state()).toBe("off");
    phone.works = true;
    await lookAtPush();
    expect(state()).toBe("on");
  });

  it("do not pass to whoever signs in next", async () => {
    const { turnOnPush, forgetPush, lookAtPush, state } = await open();
    await turnOnPush();
    await forgetPush();
    expect(phone.subscribed).toBeNull();
    expect(state()).toBe("unknown");
    valhalla.known = { me: { ...me, id: 2, pushKey: KEY } };
    await lookAtPush();
    expect(state()).toBe("off");
    expect(phone.subscribed).toBeNull();
  });

  it("do not go to someone who signed in while they were being turned on", async () => {
    const { turnOnPush, state } = await open();
    const turning = turnOnPush();
    valhalla.known = { me: { ...me, id: 2, pushKey: KEY } };
    await turning;
    expect(told()).toEqual([]);
    expect(state()).toBe("off");
  });

  it("are not looked at before it is certain who is there", async () => {
    await (await open()).turnOnPush();
    valhalla.place = "opening";
    const { lookAtPush, state } = await open();
    await lookAtPush();
    expect(state()).toBe("unknown");
    expect(told()).toHaveLength(1);
  });

  it("follow what someone changes in the settings of their browser", async () => {
    const { turnOnPush, lookAtPush, state } = await open();
    await turnOnPush();
    phone.permission = "denied";
    await lookAtPush();
    expect(state()).toBe("denied");
    phone.permission = "granted";
    await lookAtPush();
    expect(state()).toBe("on");
  });

  it("can be turned off", async () => {
    const { turnOnPush, turnOffPush } = await open();
    await turnOnPush();
    await turnOffPush();
    expect(told().at(-1)).toEqual(["unpush", { endpoint: "https://push.example/1" }]);
    expect(phone.subscribed).toBeNull();
    const again = await open();
    await again.lookAtPush();
    expect(again.state()).toBe("off");
  });

  it("can be turned off without a connection to the hall", async () => {
    const { turnOnPush, turnOffPush, state } = await open();
    await turnOnPush();
    valhalla.ask.mockRejectedValueOnce(new Error("There is no connection"));
    await turnOffPush();
    expect(state()).toBe("off");
    expect(phone.subscribed).toBeNull();
  });

  it("are not asked for twice when someone said no", async () => {
    phone.answer = "denied";
    const { turnOnPush, lookAtPush, state } = await open();
    await turnOnPush();
    expect(state()).toBe("denied");
    expect(told()).toEqual([]);
    await lookAtPush();
    expect(state()).toBe("denied");
  });

  it("are not for accounts of Gaia", async () => {
    valhalla.known = { me: { ...me, covered: true, pushKey: "" } };
    const { turnOnPush, lookAtPush } = await open();
    await lookAtPush();
    await turnOnPush();
    expect(phone.permission).toBe("default");
    expect(told()).toEqual([]);
  });
});
