import type { Audience, God, Live, Start, You } from "@gaiaprotocol/personas";
import { markIn } from "@gaiaprotocol/social/mark";
import { Store } from "@gaiaprotocol/social/store";
import { accountApi } from "@gaiaprotocol/wallet/api";
import { flushSync } from "react-dom";
import { ask, onChanged, reasonOf, Refusal } from "./api.ts";
import { forgetAll, onForget } from "./forget.ts";
import { Line } from "./line.ts";
import { client } from "./queries.ts";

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
onForget(() => app.set({ life: app.get().life + 1, fresh: NONE }));

export const useYou = (): You | undefined => app.use(({ start }) => start?.you);
/** Whether nothing that others write comes here, because of who is or was signed in. */
export const useCovered = () => app.use(({ start }) => start?.mask === "covered");

export const say = (text: string) => app.set({ notice: { text } });

/** Waits for something that can fail, and says so when it does. */
export async function attempt<T>(work: Promise<T>): Promise<{ value: T } | undefined> {
  try {
    return { value: await work };
  } catch (error) {
    say(reasonOf(error));
    return undefined;
  }
}

/** Which sign-in this browser had when we last heard who is here. */
let seat: string | undefined;
const seatNow = () => markIn(document.cookie);
/** What someone gets is the same for as long as this is. */
let whose: string | undefined;

/** Other tabs with Personas in them. They do not notice by themselves when the mask moves. */
const tabs = "BroadcastChannel" in globalThis ? new BroadcastChannel("personas") : undefined;
const tellTabs = () => tabs?.postMessage("look again");

const isInside = ({ open, mask, reading }: Start) => open && reading && mask !== "on";

function settle(start: Start) {
  const now = `${seatNow()} ${start.mask}`;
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

let looking: Promise<void> | undefined;
let lookedAt = 0;

/** Asks who is here, and what they may have. */
export const look = (): Promise<void> =>
  (looking ??= lookNow().finally(() => {
    looking = undefined;
  }));

async function lookNow() {
  try {
    settle(await ask<Start>("/personas/start"));
    lookedAt = Date.now();
  } catch (error) {
    // Whoever is reading can go on. The next thing they ask for says what is wrong.
    if (app.get().place === "inside") return;
    app.set({ place: error instanceof Refusal && error.status === 503 ? "front" : "away" });
    setTimeout(() => void look(), 15_000);
  }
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
  if (seatNow() !== seat) {
    // Until we know who this is, nothing shows.
    forgetAll();
    app.set({ place: "opening" });
    return void look();
  }
  if (Date.now() - lookedAt > LONG) return void look();
  keepListening();
}

export function begin() {
  onChanged(() => void look());
  tabs?.addEventListener("message", () => void look());
  for (const event of ["visibilitychange", "pageshow", "focus", "online"])
    addEventListener(event, stirred, true);
  void look();
}

// The mask

/** The server has to know before anything comes. */
export async function liftMask() {
  await ask("/personas/mask", { as: "PUT", body: { to: "lifted" } });
  await look();
  tellTabs();
}

export async function putMaskOn(how: "on" | "left") {
  // It goes before the server has heard of it.
  forgetAll();
  app.set({ place: "opening" });
  await attempt(ask("/personas/mask", { as: "PUT", body: { to: how } }));
  await look();
  tellTabs();
}

// Signing in and out

export async function signedIn() {
  await look();
  tellTabs();
}

export async function signOut() {
  await accountApi.signOut().catch(() => undefined);
  forgetAll();
  app.set({ place: "opening" });
  await look();
  tellTabs();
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
      forgetAll();
      app.set({ place: "opening" });
      void look();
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
