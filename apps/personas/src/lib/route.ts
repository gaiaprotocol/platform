import { nameOfTag } from "@gaiaprotocol/personas/words";
import { Store } from "@gaiaprotocol/social/store";
import { flushSync } from "react-dom";

const TABS = ["home", "explore", "alerts", "bookmarks", "settings"] as const;
export type Tab = (typeof TABS)[number];

/** What is on the screen. All of it has an address of its own. */
export type Route =
  | { at: Tab }
  /** Whoever holds a god, or the people around them. */
  | { at: "god"; god: number; circle?: "following" | "followers" }
  /** Whoever has a name. */
  | { at: "name"; name: string }
  | { at: "post"; code: string }
  | { at: "tag"; tag: string }
  /** Someone's rights are hurt by a post, maybe this one, or what became of that. */
  | { at: "claims"; code?: string; post?: string }
  | { at: "lost" };

const isTab = (at: string): at is Tab => TABS.includes(at as Tab);

export function pathOf(route: Route): string {
  switch (route.at) {
    case "home":
      return "/";
    case "god":
      return `/god/${route.god}${route.circle ? `/${route.circle}` : ""}`;
    case "name":
      return `/@${route.name}`;
    case "post":
      return `/p/${route.code}`;
    case "tag":
      return `/tag/${encodeURIComponent(route.tag)}`;
    case "claims":
      return `/claims${route.code ? `/${route.code}` : route.post ? `?post=${route.post}` : ""}`;
    default:
      return `/${route.at}`;
  }
}

const decoded = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return "";
  }
};

const isCode = (text: string | null): text is string => /^[a-z\d]{10}$/.test(text ?? "");

export function routeAt(path: string, search = ""): Route {
  const [first = "", second = "", third = ""] = path.split("/").filter(Boolean);
  const what = decoded(second);
  if (!first) return { at: "home" };
  if (first !== "home" && isTab(first) && !second) return { at: first };
  if (first === "god" && /^\d{1,4}$/.test(what)) {
    const god = { at: "god", god: Number(what) } as const;
    return third === "following" || third === "followers" ? { ...god, circle: third } : god;
  }
  if (first === "p" && isCode(what)) return { at: "post", code: what };
  if (first === "tag" && what) return { at: "tag", tag: nameOfTag(what) };
  if (first === "claims") {
    if (isCode(what)) return { at: "claims", code: what };
    const post = new URLSearchParams(search).get("post");
    return isCode(post) ? { at: "claims", post } : { at: "claims" };
  }
  const name = decoded(first);
  if (name.startsWith("@") && name.length > 1 && !second)
    return { at: "name", name: name.slice(1).replace(/\.gaia$/i, "") };
  return { at: "lost" };
}

/** How a screen was when someone left it. */
interface Left {
  /** How far down it was, in pixels. */
  scroll: number;
  /** The first post that was in sight, and where. Posts above it may be taller when it comes back. */
  post?: { code: string; top: number } | undefined;
  /** What they used last. */
  used?: HTMLElement | undefined;
}

/** A screen that is there, on top or behind another one. */
export interface Screen extends Left {
  key: string;
  route: Route;
}

/** So many stay behind. Whoever goes back finds them the way they were. */
const MOST_KEPT = 8;

interface Place {
  /** The key of the one on top. */
  here: string;
  /** In the order in which people came to them last. */
  screens: readonly Screen[];
}

interface Step {
  key: string;
  /** How many steps of ours are before this one. */
  depth: number;
}

const newKey = () => crypto.randomUUID().slice(0, 8);
/** There is one of each tab, however people come to it. */
const keyFor = ({ at }: Route) => (isTab(at) ? at : newKey());
const stepNow = () => history.state as Step | null;

const first = (): Screen => {
  const route = globalThis.location
    ? routeAt(location.pathname, location.search)
    : ({ at: "home" } as const);
  return { key: keyFor(route), route, scroll: 0 };
};
const beginning = first();
export const place = new Store<Place>({ here: beginning.key, screens: [beginning] });

export const routeHere = (): Route => screenHere().route;
const screenHere = () => {
  const { here, screens } = place.get();
  return screens.find(({ key }) => key === here) ?? beginning;
};
const LOST: Route = { at: "lost" };
export const useRoute = (): Route =>
  place.use(({ here, screens }) => screens.find(({ key }) => key === here)?.route ?? LOST);

const isShown = (element: Element) => element.getClientRects().length > 0;
/** As much as the bar at the top covers. */
const BAR = 60;

function leftNow(): Left {
  const { activeElement: used } = document;
  const isOnScreen = used instanceof HTMLElement && used.closest("main, aside") !== null;
  const left: Left = { scroll: scrollY, used: isOnScreen ? used : undefined };
  for (const row of document.querySelectorAll<HTMLElement>("main [data-post]")) {
    if (!isShown(row)) continue;
    const { top, bottom } = row.getBoundingClientRect();
    if (bottom > BAR) return { ...left, post: { code: row.dataset.post ?? "", top } };
  }
  return left;
}

/** Whether someone went anywhere since the page came. */
let hasMoved = false;
const find = (selector: string) =>
  [...document.querySelectorAll<HTMLElement>(selector)].find(isShown);

/**
 * What had the focus may have gone away with the screen that it was on. The keyboard and whoever
 * reads the screen aloud go on from what they used there before, or from where the new one begins.
 */
export function keepFocus(used?: HTMLElement) {
  const { activeElement: now } = document;
  if (!hasMoved || (now && now !== document.body && !now.matches("main") && isShown(now))) return;
  const canUse = used?.isConnected && isShown(used) && !used.matches("input, textarea");
  (canUse ? used : find("main"))?.focus({ preventScroll: true });
}

/** Puts the screen that is on top now the way it was when someone left it. */
export function comeBack() {
  const { here, screens } = place.get();
  const { scroll = 0, post, used } = screens.find(({ key }) => key === here) ?? {};
  scrollTo(0, scroll);
  const align = () => {
    const row = post && find(`main [data-post="${post.code}"]`);
    if (row) scrollBy(0, row.getBoundingClientRect().top - post.top);
  };
  align();
  // The browser finds out how tall posts are once they are in sight.
  requestAnimationFrame(align);
  keepFocus(used);
}

function show(key: string, route: Route) {
  const { here, screens } = place.get();
  const left = leftNow();
  const kept = screens.map((screen) => (screen.key === here ? { ...screen, ...left } : screen));
  const known = kept.find((screen) => screen.key === key) ?? { key, route, scroll: 0 };
  const others = kept.filter((screen) => screen.key !== key).slice(1 - MOST_KEPT);
  hasMoved = true;
  // The browser may take a picture of the screen right after this, for the swipe back.
  flushSync(() => place.set({ here: key, screens: [...others, { ...known, route }] }));
}

/** Remembers how far down someone is, for when the screen goes away and comes back. */
export function keepScroll() {
  const { here, screens } = place.get();
  const { scroll, post } = leftNow();
  place.set({
    screens: screens.map((screen) => (screen.key === here ? { ...screen, scroll, post } : screen)),
  });
}

/** What someone who is on a screen already gets when they ask for it once more. */
let again = (_route: Route) => {};
export const onAgain = (work: (route: Route) => void) => void (again = work);

export function go(route: Route, how: "push" | "replace" = "push") {
  const path = pathOf(route);
  if (path === pathOf(routeHere())) {
    scrollTo({ top: 0, behavior: "smooth" });
    return again(route);
  }
  const key = keyFor(route);
  const depth = stepNow()?.depth ?? 0;
  if (how === "push") history.pushState({ key, depth: depth + 1 } satisfies Step, "", path);
  else history.replaceState({ key, depth } satisfies Step, "", path);
  show(key, route);
}

/** Back to where someone came from, or home when the app was opened right here. */
export function goBack() {
  if ((stepNow()?.depth ?? 0) > 0) return history.back();
  go({ at: "home" }, "replace");
}

export function followHistory() {
  history.scrollRestoration = "manual";
  history.replaceState({ key: place.get().here, depth: stepNow()?.depth ?? 0 }, "");
  addEventListener("popstate", () => {
    const route = routeAt(location.pathname, location.search);
    show(stepNow()?.key ?? keyFor(route), route);
  });
}
