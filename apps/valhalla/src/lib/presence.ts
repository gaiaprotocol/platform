/** Someone who touches nothing for this long is not there, even with the app in front of them. */
const IDLE = 5 * 60 * 1_000;

export interface Presence {
  /** Someone has the app in front of them and uses it, or does so no longer. */
  changed: (here: boolean) => void;
  /** Any sign of life, and a network that came back. A good time to see to the connection. */
  stirred: () => void;
}

/**
 * Notices whether someone is there. Those who are not get push messages instead. Answers whether
 * someone is there now.
 */
export function watchPresence({ changed, stirred }: Presence): boolean {
  let here = document.visibilityState === "visible";
  let idle: ReturnType<typeof setTimeout> | undefined;

  const set = (now: boolean) => {
    if (now === here) return;
    here = now;
    changed(now);
  };
  const stir = () => {
    clearTimeout(idle);
    if (document.visibilityState !== "visible") return set(false);
    idle = setTimeout(() => set(false), IDLE);
    set(true);
    stirred();
  };

  document.addEventListener("visibilitychange", stir);
  for (const type of ["online", "offline", "focus", "pageshow"]) addEventListener(type, stirred);
  for (const type of ["pointerdown", "keydown"]) addEventListener(type, stir, { capture: true });
  // Moving the mouse or scrolling happens too often to look at each time.
  let quiet = false;
  for (const type of ["pointermove", "wheel"])
    addEventListener(
      type,
      () => {
        if (quiet) return;
        quiet = true;
        setTimeout(() => (quiet = false), 10_000);
        stir();
      },
      { capture: true, passive: true },
    );
  if (here) idle = setTimeout(() => set(false), IDLE);
  return here;
}
