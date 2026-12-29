import type { Me, PushDevice } from "@gaiaprotocol/valhalla";
import { install, isApple } from "./install.ts";
import { remember, remembers } from "./remember.ts";
import { Store } from "@gaiaprotocol/social/store";
import { app, ask, link } from "./valhalla.ts";

export type Push =
  /** Nobody has looked so far. */
  | "unknown"
  /** This browser has no notifications for apps. */
  | "impossible"
  /** iPhones have them only for apps on the home screen. */
  | "install-first"
  /** The person told the browser that we may not. Only they can change that, in its settings. */
  | "denied"
  | "off"
  | "on";

export const push = new Store<{ state: Push; busy: boolean }>({ state: "unknown", busy: false });

/** What this browser remembers when someone has turned them on here. */
const WANTED = "push";

const isPossible = () =>
  "serviceWorker" in navigator && "PushManager" in globalThis && "Notification" in globalThis;

const subscription = async () =>
  (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription();

/** Whom the hall was told of, and with which permission. Once is enough while the app is open. */
let told: string | undefined;

/** Looks at how things are, and tells the hall again where this phone can be reached. */
export async function lookAtPush() {
  const { known, place } = app.get();
  if (!known || known.me.covered || place !== "inside" || push.get().busy) return;
  const { me } = known;
  // People change it in the settings of their browser too, while the app is open.
  const now = `${me.id} ${isPossible() && Notification.permission}`;
  if (told === now) return;
  told = now;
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
    if (await subscribe(me)) return;
  } catch {
    push.set({ state: "off" });
  }
  // It gets another go when someone looks at the app again.
  told = undefined;
}

/** Has to be called from a tap, or browsers do not ask the person. */
export async function turnOnPush() {
  const me = app.get().known?.me;
  if (!me?.pushKey || push.get().busy) return;
  push.set({ busy: true });
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted")
      return push.set({ state: permission === "denied" ? "denied" : "off" });
    const isOn = await subscribe(me);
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
  try {
    const current = await subscription();
    if (!current) return;
    // When the hall does not hear it, the next notification that cannot get here tells it.
    void link.ask("unpush", { endpoint: current.endpoint }).catch(() => undefined);
    await current.unsubscribe();
  } catch {
    // The browser has none, then.
  } finally {
    push.set({ busy: false });
  }
}

/** After signing out: whoever signs in next on this phone turns them on for themselves. */
export async function forgetPush() {
  told = undefined;
  remember(WANTED, false);
  push.set({ state: "unknown" });
  // The hall has let go of this phone already.
  await (await subscription())?.unsubscribe();
}

/** Makes sure that this phone can be reached, and that the hall knows where. */
async function subscribe({ id, pushKey: key }: Me): Promise<boolean> {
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
  // Someone else may have signed in meanwhile, and they were not asked.
  if (app.get().known?.me.id !== id) return false;
  const device: PushDevice = { endpoint, p256dh: keys.p256dh, auth: keys.auth };
  return Boolean(await ask("push", { device }));
}

const keyOf = ({ options: { applicationServerKey: key } }: PushSubscription) =>
  key &&
  btoa(String.fromCharCode(...new Uint8Array(key)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");

/** Takes away the notifications of a room that someone reads now, or all of them. */
export async function clearNotices(room?: number) {
  const registration = await navigator.serviceWorker?.getRegistration();
  const those = room === undefined ? {} : { tag: `room-${room}` };
  for (const notice of (await registration?.getNotifications(those)) ?? []) notice.close();
}
