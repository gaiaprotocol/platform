import { flushSync } from "react-dom";
import { Store } from "./store.ts";

export type Tab = "chats" | "gods" | "you";

/** What is on the screen. Every one has an address of its own, so that notifications can open it. */
export type Route =
  | { at: Tab }
  | { at: "new" }
  /** Someone there is no conversation with so far. */
  | { at: "to"; person: number }
  | { at: "person"; person: number }
  | { at: "chat"; room: number }
  | { at: "about"; room: number };

export const isTab = (route: Route): route is { at: Tab } =>
  route.at === "chats" || route.at === "gods" || route.at === "you";

export function pathOf(route: Route): string {
  switch (route.at) {
    case "chats":
      return "/";
    case "to":
      return `/to/${route.person}`;
    case "person":
      return `/p/${route.person}`;
    case "chat":
      return `/chat/${route.room}`;
    case "about":
      return `/chat/${route.room}/about`;
    default:
      return `/${route.at}`;
  }
}

export function routeAt(path: string): Route {
  const [, first = "", second = "", third = ""] = path.split("/");
  const number = /^[1-9]\d{0,14}$/.test(second) ? Number(second) : undefined;
  if (first === "gods" || first === "you" || first === "new") return { at: first };
  if (number !== undefined) {
    if (first === "to") return { at: "to", person: number };
    if (first === "p") return { at: "person", person: number };
    if (first === "chat") return { at: third === "about" ? "about" : "chat", room: number };
  }
  return { at: "chats" };
}

interface Screen {
  here: Route;
  /** The tab that was open last. On a wide screen it stays next to everything else. */
  tab: Tab;
  /** The chat that is open. It stays open while someone looks at who is in it. */
  chat: OpenChat | undefined;
}

type OpenChat = Extract<Route, { at: "chat" | "to" }>;

const chatAt = (here: Route, before?: OpenChat): OpenChat | undefined =>
  here.at === "chat" || here.at === "to"
    ? here
    : here.at === "person" || here.at === "about"
      ? before
      : undefined;

const start = globalThis.location ? routeAt(location.pathname) : ({ at: "chats" } as const);
/**
 * What someone wants to see. The screen gets there a moment later when it moves, and by then they
 * may already want something else.
 */
let wanted: Screen = {
  here: start,
  tab: isTab(start) ? start.at : "chats",
  chat: chatAt(start),
};
export const screen = new Store<Screen>(wanted);

/** How many screens of ours are under this one. */
const depth = () => (history.state as { depth?: number } | null)?.depth ?? 0;
let wantedDepth = globalThis.history ? depth() : 0;

type Move = "in" | "out" | "none";
let moves = 0;

/** Wide screens show the tab and what was opened from it side by side. */
const WIDE = "(min-width: 900px)";
const STILL = "(prefers-reduced-motion: reduce)";

function show(here: Route, move: Move) {
  const tab = isTab(here) ? here.at : wanted.tab;
  wanted = { here, tab, chat: chatAt(here, wanted.chat) };
  wantedDepth = depth();
  const update = () => flushSync(() => screen.set(wanted));
  const still =
    move === "none" || document.hidden || matchMedia(WIDE).matches || matchMedia(STILL).matches;
  if (still || !document.startViewTransition) return update();
  const { dataset } = document.documentElement;
  dataset.move = move;
  const mine = ++moves;
  const { ready, finished } = document.startViewTransition(update);
  // Both fail when the browser would rather not move anything. The screen changes all the same.
  void ready.catch(() => undefined);
  void finished
    .catch(() => undefined)
    .then(() => {
      // Unless another one began meanwhile.
      if (mine === moves) delete dataset.move;
    });
}

export function go(to: Route, how: "push" | "replace" = "push") {
  if (how === "push") history.pushState({ depth: depth() + 1 }, "", pathOf(to));
  else history.replaceState({ depth: depth() }, "", pathOf(to));
  show(to, how === "push" ? "in" : "none");
}

/** Back to where someone came from, or to another screen when the app was opened right here. */
export function goBack(otherwise: Route = { at: "chats" }) {
  if (depth() > 0) return history.back();
  history.replaceState({ depth: 0 }, "", pathOf(otherwise));
  show(otherwise, "out");
}

/** Tabs do not pile up: going back from any of them leads to the chats. */
export function goToTab(tab: Tab) {
  const { here } = wanted;
  if (here.at === tab) return;
  // What is open next to the tabs stays there.
  if (!isTab(here) && matchMedia(WIDE).matches) {
    wanted = { ...wanted, tab };
    return screen.set(wanted);
  }
  if (tab === "chats" && isTab(here) && depth() > 0) return history.back();
  history[here.at === "chats" ? "pushState" : "replaceState"](
    { depth: here.at === "chats" ? depth() + 1 : depth() },
    "",
    pathOf({ at: tab }),
  );
  show({ at: tab }, "none");
}

/** Follows the back button and the back swipe of the phone. */
export function followHistory() {
  addEventListener("popstate", (event) => {
    const here = routeAt(location.pathname);
    const between = isTab(here) && isTab(wanted.here);
    // Some phones slide the screens themselves.
    if (between || event.hasUAVisualTransition) return show(here, "none");
    show(here, depth() < wantedDepth ? "out" : "in");
  });
}
