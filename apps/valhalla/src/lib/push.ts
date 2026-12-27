import type { PushDevice } from "@gaiaprotocol/valhalla";
import { install, isApple } from "./install.ts";
import { Store } from "./store.ts";
import { app, ask } from "./valhalla.ts";

export type Push =
  /** This browser has no notifications for apps. */
  | "impossible"
  /** iPhones have them only for apps on the home screen. */
  | "install-first"
  /** The person told the browser that we may not. Only they can change that, in its settings. */
  | "denied"
  | "off"
  | "on";

export const push = new Store<{ state: Push; busy: boolean }>({ state: "off", busy: false });

const isPossible = () =>
  "serviceWorker" in navigator && "PushManager" in globalThis && "Notification" in globalThis;

const subscription = async () =>
  (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();

/** Looks at how things are, and tells the hall again where this phone can be reached. */
export async function lookAtPush() {
  if (!isPossible()) {
    const first = isApple && !install.get().installed;
    return push.set({ state: first ? "install-first" : "impossible" });
  }
  if (Notification.permission === "denied") return push.set({ state: "denied" });
  const current = await subscription();
  if (!current || Notification.permission !== "granted") return push.set({ state: "off" });
  push.set({ state: (await register(current)) ? "on" : "off" });
}

/** Has to be called from a tap, or browsers do not ask the person. */
export async function turnOnPush() {
  const key = app.get().known?.me.pushKey;
  if (!key || push.get().busy) return;
  push.set({ busy: true });
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted")
      return push.set({ state: permission === "denied" ? "denied" : "off" });
    const { pushManager } = await navigator.serviceWorker.ready;
    // One that was made for another key gets nothing from us any more.
    await (await pushManager.getSubscription())?.unsubscribe();
    const made = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    push.set({ state: (await register(made)) ? "on" : "off" });
  } catch {
    push.set({ state: "off" });
  } finally {
    push.set({ busy: false });
  }
}

export async function turnOffPush() {
  push.set({ busy: true, state: "off" });
  const current = await subscription();
  if (current) {
    await ask("unpush", { endpoint: current.endpoint });
    await current.unsubscribe();
  }
  push.set({ busy: false });
}

async function register(current: PushSubscription): Promise<boolean> {
  const { endpoint, keys } = current.toJSON();
  if (!endpoint || !keys?.p256dh || !keys.auth) return false;
  const device: PushDevice = { endpoint, p256dh: keys.p256dh, auth: keys.auth };
  return Boolean(await ask("push", { device }));
}

/** Takes away the notifications of a room that someone reads now. */
export async function clearNotices(room: number) {
  const registration = await navigator.serviceWorker?.getRegistration();
  for (const notice of (await registration?.getNotifications({ tag: `room-${room}` })) ?? [])
    notice.close();
}
