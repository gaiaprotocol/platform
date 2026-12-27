import { app } from "./valhalla.ts";

const MINUTE = 60 * 1_000;
const HOUR = 60 * MINUTE;

/** A new version is there, and this is still the old one. */
let old = false;
let lookedAt = Date.now();

const isHidden = () => document.visibilityState === "hidden";

/**
 * Whether nothing would be lost now. What someone types is kept, but not what they are in the
 * middle of, such as signing in with the app of their wallet, or a photo they have picked.
 * Whatever has such a thing says so with `data-busy`.
 */
const isIdle = () =>
  app.get().place === "inside" && !document.querySelector("dialog[open], [data-busy]");

/** Reloads into a new version when nobody looks. */
function renew() {
  if (old && isHidden() && isIdle()) location.reload();
}

const RELOADED = "valhalla:reloaded";

/** A part of the app is not on this phone, and since the last version not on the server either. */
function reloadOnce(event: Event) {
  // When that did not help, the app says that something broke.
  if (Date.now() - Number(sessionStorage.getItem(RELOADED)) < MINUTE) return;
  event.preventDefault();
  sessionStorage.setItem(RELOADED, String(Date.now()));
  location.reload();
}

/** Keeps the app on this phone, so that it opens without a connection, and keeps it up to date. */
export async function keepAppHere() {
  addEventListener("vite:preloadError", reloadOnce);
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  // The very first one takes over from nobody.
  let first = !navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!first) old = true;
    first = false;
    renew();
  });
  // Some browsers do not let us, such as in private windows. Then the app needs a connection.
  const registration = await navigator.serviceWorker
    .register("/sw.js", { updateViaCache: "none" })
    .catch(() => undefined);
  document.addEventListener("visibilitychange", () => {
    renew();
    if (isHidden() || Date.now() - lookedAt < HOUR) return;
    lookedAt = Date.now();
    void registration?.update().catch(() => undefined);
  });
}
