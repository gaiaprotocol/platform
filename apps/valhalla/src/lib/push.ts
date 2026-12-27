import type { PushDevice } from "@gaiaprotocol/valhalla";
import { install, isApple } from "./install.ts";
import { remember, remembers } from "./remember.ts";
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

/** What this browser remembers when someone has turned them on here. */
const WANTED = "push";

const isPossible = () =>
  "serviceWorker" in navigator && "PushManager" in globalThis && "Notification" in globalThis;

const subscription = async () =>
  (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription();

/** Whom this phone was looked at for. Once is enough while the app is open, if the hall heard it. */
let looked: number | undefined;

/** Looks at how things are, and tells the hall again where this phone can be reached. */
export async function lookAtPush() {
  const me = app.get().known?.me;
  if (!me || me.covered || looked === me.id) return;
  looked = me.id;
  if (!isPossible()) {
    const first = isApple && !install.get().installed;
    return push.set({ state: first ? "install-first" : "impossible" });
  }
  if (Notification.permission === "denied") return push.set({ state: "denied" });
  if (Notification.permission !== "granted" || !remembers(WANTED))
    return push.set({ state: "off" });
  push.set({ state: "on" });
  try {
    // Browsers forget where a phone can be reached now and then, and iPhones do so quite often.
    const isTold = await subscribe(me.pushKey);
    if (!isTold) looked = undefined;
  } catch {
    push.set({ state: "off" });
  }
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
    const isOn = await subscribe(key);
    remember(WANTED, isOn);
    push.set({ state: isOn ? "on" : "off" });
  } catch {
    push.set({ state: "off" });
  } finally {
    push.set({ busy: false });
  }
}

export async function turnOffPush() {
  push.set({ busy: true, state: "off" });
  remember(WANTED, false);
  const current = await subscription();
  if (current) {
    await ask("unpush", { endpoint: current.endpoint });
    await current.unsubscribe();
  }
  push.set({ busy: false });
}

/** After signing out: whoever signs in next on this phone turns them on for themselves. */
export async function forgetPush() {
  looked = undefined;
  remember(WANTED, false);
  push.set({ state: "off" });
  // The hall has let go of this phone already.
  await (await subscription())?.unsubscribe();
}

/** Makes sure that this phone can be reached, and that the hall knows where. */
async function subscribe(key: string): Promise<boolean> {
  const { pushManager } = await navigator.serviceWorker.ready;
  let current = await pushManager.getSubscription();
  // One that was made for another key gets nothing from us any more.
  if (current && keyOf(current) !== key) {
    await current.unsubscribe();
    current = null;
  }
  current ??= await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const { endpoint, keys } = current.toJSON();
  if (!endpoint || !keys?.p256dh || !keys.auth) return false;
  const device: PushDevice = { endpoint, p256dh: keys.p256dh, auth: keys.auth };
  return Boolean(await ask("push", { device }));
}

const keyOf = ({ options: { applicationServerKey: key } }: PushSubscription) =>
  key &&
  btoa(String.fromCharCode(...new Uint8Array(key)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

/** Takes away the notifications of a room that someone reads now. */
export async function clearNotices(room: number) {
  const registration = await navigator.serviceWorker?.getRegistration();
  for (const notice of (await registration?.getNotifications({ tag: `room-${room}` })) ?? [])
    notice.close();
}
