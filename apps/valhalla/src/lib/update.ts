const HOUR = 60 * 60 * 1_000;

/** A new version is there, and this is still the old one. */
let old = false;
let lookedAt = Date.now();

const isHidden = () => document.visibilityState === "hidden";

/** Reloads into a new version when nobody looks. What someone types stays, because it is kept. */
function renew() {
  if (old && isHidden()) location.reload();
}

/** Keeps the app on this phone, so that it opens without a connection, and keeps it up to date. */
export async function keepAppHere() {
  // A part of the app that is not here so far, and is gone from the server since the last version.
  addEventListener("vite:preloadError", (event) => {
    event.preventDefault();
    location.reload();
  });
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
