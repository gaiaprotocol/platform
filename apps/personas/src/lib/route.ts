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
  /** Someone's rights are hurt by a post, or what became of that. */
  | { at: "claims"; code?: string }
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
      return `/claims${route.code ? `/${route.code}` : ""}`;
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

export function routeAt(path: string): Route {
  const [first = "", second = "", third = ""] = path.split("/").filter(Boolean);
  const what = decoded(second);
  if (!first) return { at: "home" };
  if (first !== "home" && isTab(first) && !second) return { at: first };
  if (first === "god" && /^\d{1,4}$/.test(what)) {
    const god = { at: "god", god: Number(what) } as const;
    return third === "following" || third === "followers" ? { ...god, circle: third } : god;
  }
  if (first === "p" && /^[a-z\d]{10}$/.test(what)) return { at: "post", code: what };
  if (first === "tag" && what) return { at: "tag", tag: nameOfTag(what) };
  if (first === "claims")
    return /^[a-z\d]{10}$/.test(what) ? { at: "claims", code: what } : { at: "claims" };
  const name = decoded(first);
  if (name.startsWith("@") && name.length > 1 && !second)
    return { at: "name", name: name.slice(1).replace(/\.gaia$/i, "") };
  return { at: "lost" };
}

/** A screen that is there, on top or behind another one. */
export interface Screen {
  key: string;
  route: Route;
  /** How far down it was when someone left it. */
  scroll: number;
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
  const route = globalThis.location ? routeAt(location.pathname) : ({ at: "home" } as const);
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

function show(key: string, route: Route) {
  const { here, screens } = place.get();
  const leaving = scrollY;
  const kept = screens.map((screen) =>
    screen.key === here ? { ...screen, scroll: leaving } : screen,
  );
  const known = kept.find((screen) => screen.key === key) ?? { key, route, scroll: 0 };
  const others = kept.filter((screen) => screen.key !== key).slice(1 - MOST_KEPT);
  // The browser may take a picture of the screen right after this, for the swipe back.
  flushSync(() => place.set({ here: key, screens: [...others, { ...known, route }] }));
}

/** Remembers how far down someone is, for when the screen goes away and comes back. */
export function keepScroll() {
  const { here, screens } = place.get();
  const scroll = scrollY;
  place.set({
    screens: screens.map((screen) => (screen.key === here ? { ...screen, scroll } : screen)),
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
    const route = routeAt(location.pathname);
    show(stepNow()?.key ?? keyFor(route), route);
  });
}
