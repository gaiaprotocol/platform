/*
 * Small things that this browser remembers by itself, such as what someone put off. They say
 * nothing about anyone. A browser may not let us have them, and then nothing is remembered.
 */

const keyOf = (what: string) => `valhalla:${what}`;

export function remembers(what: string): boolean {
  try {
    return localStorage.getItem(keyOf(what)) !== null;
  } catch {
    return false;
  }
}

export function remember(what: string, on = true) {
  try {
    if (on) localStorage.setItem(keyOf(what), "1");
    else localStorage.removeItem(keyOf(what));
  } catch {
    // It is asked again next time.
  }
}
