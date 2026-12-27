import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Route } from "../../src/lib/route.ts";

/** As much of a browser as moving between screens takes. */
class Browser {
  readonly entries: { path: string; state: unknown }[];
  at = 0;
  wide = false;
  /** Changes of the screen that the browser has not made so far. */
  readonly waiting: (() => void)[] = [];
  private readonly events = new EventTarget();

  constructor(path: string) {
    this.entries = [{ path, state: null }];
    const { events } = this;
    vi.stubGlobal("location", {
      get pathname() {
        return browser.entries[browser.at]?.path;
      },
    });
    vi.stubGlobal("history", {
      get state() {
        return browser.entries[browser.at]?.state;
      },
      pushState: (state: unknown, _: string, to: string) =>
        this.entries.splice(++this.at, Infinity, { path: to, state }),
      replaceState: (state: unknown, _: string, to: string) =>
        void (this.entries[this.at] = { path: to, state }),
      back: () => {
        this.at--;
        events.dispatchEvent(new Event("popstate"));
      },
    });
    vi.stubGlobal("addEventListener", events.addEventListener.bind(events));
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: this.wide && query.includes("width"),
    }));
    vi.stubGlobal("document", {
      hidden: false,
      documentElement: { dataset: {} },
      startViewTransition: (update: () => void) => {
        const finished = new Promise<void>((done) =>
          this.waiting.push(() => {
            update();
            done();
          }),
        );
        return { ready: Promise.resolve(), finished };
      },
    });
  }

  /** Lets the browser catch up. */
  paint() {
    for (const update of this.waiting.splice(0)) update();
  }

  get path() {
    return this.entries[this.at]?.path;
  }
}

let browser: Browser;

/** The app, opened at an address. */
async function openAt(path: string, wide = false) {
  browser = new Browser(path);
  browser.wide = wide;
  const route = await import("../../src/lib/route.ts");
  route.followHistory();
  return route;
}

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

describe("addresses", () => {
  it("lead to the same screen that they were made for", async () => {
    const { pathOf, routeAt } = await openAt("/");
    const routes: Route[] = [
      { at: "chats" },
      { at: "gods" },
      { at: "you" },
      { at: "new" },
      { at: "search" },
      { at: "search", room: 12 },
      { at: "to", person: 7 },
      { at: "person", person: 7 },
      { at: "chat", room: 12 },
      { at: "about", room: 12 },
    ];
    for (const route of routes) expect(routeAt(pathOf(route))).toEqual(route);
    expect(new Set(routes.map(pathOf)).size).toBe(routes.length);
  });

  it("lead to the chats when they make no sense", async () => {
    const { routeAt } = await openAt("/");
    for (const path of ["/chat", "/chat/x", "/chat/0", "/p/-1", "/to/1e3", "/nowhere", ""])
      expect(routeAt(path)).toEqual({ at: "chats" });
  });
});

describe("moving around", () => {
  it("goes back to where someone came from", async () => {
    const { go, goBack, screen } = await openAt("/");
    go({ at: "chat", room: 4 });
    browser.paint();
    expect(screen.get()).toMatchObject({ here: { at: "chat", room: 4 }, tab: "chats" });
    goBack();
    browser.paint();
    expect(screen.get()).toMatchObject({ here: { at: "chats" }, chat: undefined });
    expect(browser.path).toBe("/");
  });

  it("adds nothing for someone who is there already", async () => {
    const { go } = await openAt("/");
    go({ at: "chat", room: 5 });
    go({ at: "chat", room: 5 });
    browser.paint();
    expect(browser.entries.map(({ path }) => path)).toEqual(["/", "/chat/5"]);
  });

  it("shows the chats when there is nowhere to go back to", async () => {
    const { goBack, screen } = await openAt("/chat/4");
    expect(screen.get().here).toEqual({ at: "chat", room: 4 });
    goBack();
    browser.paint();
    expect(browser.path).toBe("/");
    expect(screen.get().here).toEqual({ at: "chats" });
    expect(browser.entries).toHaveLength(1);
  });

  it("ends up where someone went last, also when the browser is slow", async () => {
    const { go, screen } = await openAt("/");
    go({ at: "chat", room: 4 });
    // Back at once, before the chat was on the screen.
    history.back();
    browser.paint();
    expect(browser.path).toBe("/");
    expect(screen.get()).toMatchObject({ here: { at: "chats" }, chat: undefined });
  });

  it("moves the right way until the last screen is there", async () => {
    const { go } = await openAt("/");
    const { dataset } = document.documentElement;
    go({ at: "chat", room: 4 });
    expect(dataset["move"]).toBe("in");
    const [first, ...others] = browser.waiting.splice(0);
    history.back();
    expect(dataset["move"]).toBe("out");
    // The first one ends while the second one moves.
    first?.();
    await Promise.resolve();
    expect(others).toEqual([]);
    expect(dataset["move"]).toBe("out");
    browser.paint();
    await vi.waitFor(() => expect(dataset["move"]).toBeUndefined());
  });

  it("keeps a chat open under what is opened from it", async () => {
    const { go, screen } = await openAt("/chat/4");
    go({ at: "about", room: 4 });
    go({ at: "person", person: 7 });
    browser.paint();
    expect(screen.get()).toMatchObject({
      here: { at: "person", person: 7 },
      chat: { at: "chat", room: 4 },
    });
    go({ at: "to", person: 7 });
    browser.paint();
    expect(screen.get().chat).toEqual({ at: "to", person: 7 });
  });

  it("does not pile up tabs", async () => {
    const { goToTab, screen } = await openAt("/");
    goToTab("gods");
    goToTab("you");
    goToTab("gods");
    expect(browser.entries).toHaveLength(2);
    expect(screen.get().tab).toBe("gods");
    goToTab("chats");
    expect(browser.path).toBe("/");
    expect(screen.get().tab).toBe("chats");
    expect(browser.waiting).toEqual([]);
  });

  it("leaves a chat open next to the tabs of a wide screen", async () => {
    const { go, goToTab, screen } = await openAt("/", true);
    go({ at: "chat", room: 4 });
    goToTab("gods");
    expect(screen.get()).toMatchObject({ here: { at: "chat", room: 4 }, tab: "gods" });
    expect(browser.path).toBe("/chat/4");
    history.back();
    expect(screen.get()).toMatchObject({ here: { at: "chats" }, tab: "chats" });
  });
});

describe("a search", () => {
  it("is there at once, and ends with going back", async () => {
    const { closeSearch, openSearch, screen } = await openAt("/");
    openSearch();
    expect(browser.waiting).toEqual([]);
    expect(screen.get()).toMatchObject({ tab: "chats", search: { at: "search" } });
    history.back();
    expect(screen.get()).toMatchObject({ here: { at: "chats" }, search: undefined });
    openSearch();
    closeSearch();
    expect(screen.get().search).toBeUndefined();
    expect(browser.at).toBe(0);
  });

  it("is still there after a look at what it found", async () => {
    const { go, openSearch, screen } = await openAt("/");
    openSearch();
    const { search } = screen.get();
    go({ at: "chat", room: 4 });
    browser.paint();
    expect(screen.get().search).toBe(search);
    history.back();
    browser.paint();
    expect(screen.get()).toMatchObject({ here: { at: "search" }, chat: undefined });
  });

  it("in one chat leads back to that chat", async () => {
    const { closeSearch, go, openSearch, screen } = await openAt("/");
    go({ at: "chat", room: 4 });
    browser.paint();
    openSearch(4);
    expect(browser.path).toBe("/search/4");
    closeSearch();
    browser.paint();
    expect(screen.get()).toMatchObject({ here: { at: "chat", room: 4 }, search: undefined });
  });

  it("ends when someone goes to the chats", async () => {
    const { go, goToTab, openSearch, screen } = await openAt("/");
    openSearch();
    goToTab("chats");
    expect(browser.at).toBe(0);
    go({ at: "chat", room: 4 });
    openSearch(4);
    goToTab("chats");
    // And not back at the chat, which is what was there before.
    expect(screen.get()).toMatchObject({ here: { at: "chats" }, search: undefined });
  });

  it("goes next to what is open on a wide screen", async () => {
    const { closeSearch, go, goToTab, openSearch, screen } = await openAt("/", true);
    go({ at: "chat", room: 4 });
    goToTab("gods");
    openSearch(4);
    expect(browser.path).toBe("/chat/4");
    const chat = { at: "chat", room: 4 };
    expect(screen.get()).toMatchObject({ here: chat, tab: "chats", search: { room: 4 } });
    closeSearch();
    expect(screen.get()).toMatchObject({ here: chat, tab: "chats", search: undefined });
    openSearch();
    goToTab("chats");
    expect(screen.get()).toMatchObject({ here: chat, search: undefined });
  });
});
