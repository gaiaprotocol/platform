import type { Audience, God, Live, Start, You } from "@gaiaprotocol/personas";
import { markIn } from "@gaiaprotocol/social/mark";
import { Store } from "@gaiaprotocol/social/store";
import { accountApi } from "@gaiaprotocol/wallet/api";
import { flushSync } from "react-dom";
import { ask, onChanged, Outdated, reasonOf, Refusal } from "./api.ts";
import { forgetAll, lifeNow, onForget } from "./forget.ts";
import { Line } from "./line.ts";
import { client } from "./queries.ts";
import { keepScroll } from "./route.ts";

/** Where someone is. Only those inside get anything that people wrote. */
export type Place =
  /** Nobody knows so far. */
  | "opening"
  /** The mask is on, or they cannot come in. */
  | "front"
  | "inside"
  /** There is no answer. */
  | "away";

/** Posts that came while someone was reading. */
interface Fresh {
  /** They were away for long, so there may be more than we heard of. */
  isOld: boolean;
  count: number;
  /** How many of them are by those whom they follow. */
  followed: number;
  /** By which gods, the newest first. */
  gods: Pick<God, "id" | "image">[];
}
const NONE: Fresh = { isOld: false, count: 0, followed: 0, gods: [] };

export interface App {
  place: Place;
  start?: Start;
  /** Grows whenever everything is forgotten, so that nothing on the screen outlives that. */
  life: number;
  fresh: Fresh;
  /** Something to tell the person, for a moment. */
  notice?: { text: string } | undefined;
}

export const app = new Store<App>({ place: "opening", life: 0, fresh: NONE });
onForget(() => app.set({ life: lifeNow(), fresh: NONE, notice: undefined }));

export const useYou = (): You | undefined => app.use(({ start }) => start?.you);
/** Whether nothing that others write comes here, because of who is or was signed in. */
export const useCovered = () => app.use(({ start }) => start?.mask === "covered");

export const say = (text: string) => app.set({ notice: { text } });
/** Says what went wrong. */
export const sayWhy = (error: unknown) => {
  if (!(error instanceof Outdated)) say(reasonOf(error));
};

/** Waits for something that can fail, and says so when it does. */
export async function attempt<T>(work: Promise<T>): Promise<{ value: T } | undefined> {
  try {
    return { value: await work };
  } catch (error) {
    sayWhy(error);
    return undefined;
  }
}

/*
 * The mask is in a cookie that no page can read. So whichever tab moves it leaves a new value here,
 * and the others notice, also those that slept meanwhile.
 */
const MOVED = "personas:moved";
const movedAt = () => localStorage.getItem(MOVED) ?? "";
const tellTabs = () => localStorage.setItem(MOVED, crypto.randomUUID());

/** What someone gets here stays the same for as long as this does. */
const seatNow = () => `${markIn(document.cookie) ?? ""} ${movedAt()}`;
/** What it was when we last heard who is here. */
let seat: string | undefined;
/** Whose everything on this page is. */
let whose: string | undefined;

const isInside = ({ open, mask, reading }: Start) => open && reading && mask !== "on";

function settle(start: Start) {
  const now = `${markIn(document.cookie)} ${start.mask}`;
  // Whatever is here was for someone else.
  if (whose !== undefined && now !== whose) forgetAll();
  whose = now;
  seat = seatNow();
  const { place: before } = app.get();
  const place = isInside(start) ? "inside" : "front";
  const show = () => app.set({ start, place });
  // Behind the mask is the timeline.
  if (before === "front" && place === "inside" && !document.hidden && document.startViewTransition)
    document.startViewTransition(() => flushSync(show));
  else show();
  keepListening();
}

let looking: { seat: string; done: Promise<void> } | undefined;
let looks = 0;
let lookedAt = 0;

/** After an answer did not come, it is asked for again, less and less often. */
let misses = 0;
let retrying: ReturnType<typeof setTimeout> | undefined;
const FIRST_RETRY = 15_000;
const LAST_RETRY = 15 * 60_000;

/** Asks who is here, and what they may have. `anew`: an answer that is on its way does not count. */
export function look({ anew = false } = {}): Promise<void> {
  if (looking?.seat === seatNow() && !anew) return looking.done;
  const mine = ++looks;
  const isLast = () => mine === looks;
  const done = lookNow(isLast).finally(() => {
    if (isLast()) looking = undefined;
  });
  looking = { seat: seatNow(), done };
  return done;
}

async function lookNow(isLast: () => boolean) {
  try {
    const start = await ask<Start>("/personas/start", { isAboutWho: true });
    if (!isLast()) return;
    settle(start);
    lookedAt = Date.now();
    misses = 0;
    clearTimeout(retrying);
  } catch (error) {
    // Whoever is reading can go on. The next thing they ask for says what is wrong.
    if (!isLast() || app.get().place === "inside") return;
    app.set({ place: error instanceof Refusal && error.status === 503 ? "front" : "away" });
    clearTimeout(retrying);
    // Nobody waits for it on a page that is hidden. It is asked for when they come back.
    const wait = Math.min(LAST_RETRY, FIRST_RETRY * 2 ** misses++);
    retrying = setTimeout(() => void (document.hidden || look()), wait);
  }
}

/** Takes everything off the screen until we know who is here. */
function lookAgain() {
  forgetAll();
  if (app.get().place === "inside") app.set({ place: "opening" });
  return look({ anew: true });
}

const LONG = 10 * 60_000;
let leftAt = 0;

/** Someone comes back to this page. Meanwhile they may have signed in elsewhere. */
function stirred() {
  if (document.hidden) {
    leftAt = Date.now();
    return;
  }
  if (leftAt && Date.now() - leftAt > LONG) app.set({ fresh: { ...app.get().fresh, isOld: true } });
  leftAt = 0;
  if (seat !== undefined && seatNow() !== seat) return void lookAgain();
  if (misses || Date.now() - lookedAt > LONG) return void look();
  keepListening();
}

export function begin() {
  onChanged(() => void look());
  for (const event of ["visibilitychange", "focus", "online"])
    addEventListener(event, stirred, true);
  addEventListener("storage", ({ key }) => {
    if (key === MOVED) stirred();
  });
  // Browsers keep a page the way it was when someone goes on to another one, and show it again when
  // they come back. By then it may not be for them any more.
  addEventListener("pagehide", ({ persisted }) => {
    if (!persisted || app.get().place !== "inside") return;
    keepScroll();
    flushSync(() => app.set({ place: "opening" }));
  });
  addEventListener("pageshow", ({ persisted }) => {
    if (persisted) void look({ anew: true });
  });
  void look();
}

// The mask

/** The server has to know before anything comes. */
export async function liftMask() {
  await ask("/personas/mask", { as: "PUT", body: { to: "lifted" }, isAboutWho: true });
  tellTabs();
  await look({ anew: true });
}

export async function putMaskOn(how: "on" | "left") {
  // What is here goes before the server has heard of it.
  forgetAll();
  app.set({ place: "opening" });
  await attempt(ask("/personas/mask", { as: "PUT", body: { to: how }, isAboutWho: true }));
  tellTabs();
  await look({ anew: true });
}

// Signing in and out

export async function signedIn() {
  tellTabs();
  await lookAgain();
}

export async function signOut() {
  await accountApi.signOut().catch(() => undefined);
  tellTabs();
  await lookAgain();
}

/** What the server remembers about them has changed by what they did. */
export function changeYou(by: Partial<You>) {
  const { start } = app.get();
  if (start?.you) app.set({ start: { ...start, you: { ...start.you, ...by } } });
}

export async function setUp(wishes: { about?: string; audience?: Audience }) {
  await ask("/me/persona", { as: "PUT", body: wishes });
  changeYou(wishes);
}

// News

const line = new Line((news: Live) => {
  switch (news.t) {
    case "post": {
      const { isOld, count, followed, gods } = app.get().fresh;
      const others = gods.filter(({ id }) => id !== news.god?.id);
      app.set({
        fresh: {
          isOld,
          count: count + 1,
          followed: followed + Number(news.followed),
          gods: [...(news.god ? [news.god] : []), ...others].slice(0, 3),
        },
      });
      return;
    }
    case "alert": {
      const { start } = app.get();
      if (start?.you) changeYou({ alerts: start.you.alerts + 1 });
      void client.invalidateQueries({ queryKey: ["alerts"], refetchType: "none" });
      return;
    }
    default:
      // What this browser gets has changed.
      void lookAgain();
  }
});

/** Only those who are signed in have a line, because each costs one of the requests of a day. */
function keepListening() {
  const { place, start } = app.get();
  if (place === "inside" && start?.you) line.open();
  else line.close();
}

export const sawFresh = () => app.set({ fresh: NONE });

export async function sawAlerts() {
  if (!app.get().start?.you?.alerts) return;
  changeYou({ alerts: 0 });
  await ask("/me/persona/alerts", { as: "PUT" }).catch(() => undefined);
}
