import { flushSync } from "react-dom";
import { Store } from "@gaiaprotocol/social/store";

export type Tab = "chats" | "gods" | "you";

/** What is on the screen. Every one has an address of its own, so that notifications can open it. */
export type Route =
  | { at: Tab }
  /** Looking for something, in one room or in all. It takes the place of the list of chats. */
  | { at: "search"; room?: number }
  | { at: "new" }
  /** Someone there is no conversation with so far. */
  | { at: "to"; person: number }
  | { at: "person"; person: number }
  | { at: "chat"; room: number }
  | { at: "about"; room: number };

export const isTab = (route: Route): route is { at: Tab } =>
  route.at === "chats" || route.at === "gods" || route.at === "you";

/** Whether a screen lies over the tabs on a phone, and next to them on a wide screen. */
export const isOver = (route: Route) => !isTab(route) && route.at !== "search";

export function pathOf(route: Route): string {
  switch (route.at) {
    case "chats":
      return "/";
    case "search":
      return route.room === undefined ? "/search" : `/search/${route.room}`;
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
  if (first === "search") return number === undefined ? { at: first } : { at: first, room: number };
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
  /** The search that is open. It stays open while someone looks at what it found. */
  search: OpenSearch | undefined;
}

export type OpenChat = Extract<Route, { at: "chat" | "to" }>;
type OpenSearch = Extract<Route, { at: "search" }>;

const chatAt = (here: Route, before?: OpenChat): OpenChat | undefined =>
  here.at === "chat" || here.at === "to"
    ? here
    : here.at === "person" || here.at === "about"
      ? before
      : undefined;

const searchAt = (here: Route, before?: OpenSearch): OpenSearch | undefined =>
  here.at === "search" ? here : isTab(here) ? undefined : before;

const start = globalThis.location ? routeAt(location.pathname) : ({ at: "chats" } as const);
/**
 * What someone wants to see. The screen gets there a moment later when it moves, and by then they
 * may already want something else.
 */
let wanted: Screen = {
  here: start,
  tab: isTab(start) ? start.at : "chats",
  chat: chatAt(start),
  search: searchAt(start),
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
  const tab = isTab(here) ? here.at : here.at === "search" ? "chats" : wanted.tab;
  const { chat, search } = wanted;
  wanted = { here, tab, chat: chatAt(here, chat), search: searchAt(here, search) };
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
  // Someone who is there already does not want to go back to the same place.
  if (pathOf(to) === pathOf(wanted.here)) how = "replace";
  if (how === "push") history.pushState({ depth: depth() + 1 }, "", pathOf(to));
  else history.replaceState({ depth: depth() }, "", pathOf(to));
  // iPhones only bring up the keyboard for a field that is there at once.
  show(to, how === "push" && to.at !== "search" ? "in" : "none");
}

/** Back to where someone came from, or to another screen when the app was opened right here. */
export function goBack(otherwise: Route = { at: "chats" }) {
  if (depth() > 0) return history.back();
  history.replaceState({ depth: 0 }, "", pathOf(otherwise));
  show(otherwise, "out");
}

/** What is open next to the tabs on a wide screen stays there while they change. */
const isBeside = () => isOver(wanted.here) && matchMedia(WIDE).matches;

export function openSearch(room?: number) {
  const search: OpenSearch = { at: "search", ...(room === undefined ? {} : { room }) };
  if (!isBeside()) return go(search);
  wanted = { ...wanted, tab: "chats", search };
  flushSync(() => screen.set(wanted));
}

export function closeSearch() {
  if (wanted.here.at === "search") return goBack();
  wanted = { ...wanted, search: undefined };
  screen.set(wanted);
}

/** Tabs do not pile up: going back from any of them leads to the chats. */
export function goToTab(tab: Tab) {
  const { here, search } = wanted;
  if (here.at === tab) return;
  if (isBeside()) {
    wanted = { ...wanted, tab, search: tab === wanted.tab ? undefined : search };
    return screen.set(wanted);
  }
  const cameFromChats = isTab(here) || (here.at === "search" && here.room === undefined);
  if (tab === "chats" && cameFromChats && depth() > 0) return history.back();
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
    const isBack = depth() < wantedDepth;
    // Whoever goes back from a search is done with it.
    if (isBack && wanted.here.at === "search") wanted = { ...wanted, search: undefined };
    const between = !isOver(here) && !isOver(wanted.here);
    // Some phones slide the screens themselves.
    if (between || event.hasUAVisualTransition) return show(here, "none");
    show(here, isBack ? "out" : "in");
  });
}
