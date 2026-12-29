import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Line } from "../../src/lib/line.ts";
import { app, begin } from "../../src/lib/personas.ts";

/*
 * When something does not work, the app asks again, and each time costs one of the requests that all
 * of Gaia has for a day. With many people it must not be the app itself that uses them up.
 */
const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

const listeners = new Map<string, (() => void)[]>();
const listen = (name: string, listener: () => void) =>
  void listeners.set(name, [...(listeners.get(name) ?? []), listener]);
const page = { hidden: false, cookie: "", addEventListener: listen };
const happens = (name: string) => {
  for (const listener of listeners.get(name) ?? []) listener();
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, "random").mockReturnValue(0.5);
  listeners.clear();
  Object.assign(page, { hidden: false });
  vi.stubGlobal("document", page);
  vi.stubGlobal("addEventListener", listen);
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("the line for news", () => {
  /** A server that answers and hangs up again after a while. */
  function server(staysFor: number) {
    const calls: number[] = [];
    class Socket extends EventTarget {
      private over: ReturnType<typeof setTimeout>;
      constructor() {
        super();
        calls.push(Date.now());
        setTimeout(() => this.dispatchEvent(new Event("open")), 50);
        this.over = setTimeout(() => this.dispatchEvent(new Event("close")), 50 + staysFor);
      }
      send() {}
      close() {
        clearTimeout(this.over);
      }
    }
    vi.stubGlobal("WebSocket", Socket);
    return calls;
  }

  it("is tried less and less often when the server hangs up at once", () => {
    const calls = server(10);
    new Line(() => {}).open();
    vi.advanceTimersByTime(HOUR);
    expect(calls.length).toBeLessThan(16);
  });

  it("says since when it was down, by the clock of the server", () => {
    const asked: string[] = [];
    let speak = (_news: object | string) => {};
    let hangUp = () => {};
    class Socket extends EventTarget {
      constructor(url: string) {
        super();
        asked.push(new URL(url).search);
        speak = (news) =>
          this.dispatchEvent(
            Object.assign(new Event("message"), {
              data: typeof news === "string" ? news : JSON.stringify(news),
            }),
          );
        hangUp = () => this.dispatchEvent(new Event("close"));
      }
      send() {}
      close() {}
    }
    vi.stubGlobal("WebSocket", Socket);
    const heard = vi.fn();
    const line = new Line(heard);
    line.open();
    speak({ t: "hello", at: 5_000_000, alerts: 0, posts: 0, followed: 0 });
    vi.advanceTimersByTime(20 * SECOND);
    speak("pong");
    // The device sleeps, and notices much later that the line is dead.
    vi.setSystemTime(Date.now() + HOUR);
    hangUp();
    vi.advanceTimersByTime(5 * SECOND);
    expect(asked).toEqual(["", `?since=${5_000_000 + 20 * SECOND}`]);
    // Whoever comes after someone else has missed nothing.
    line.close();
    line.open();
    expect(asked.at(-1)).toBe("");
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("comes back soon when it was open for a while", () => {
    const calls = server(10 * MINUTE);
    new Line(() => {}).open();
    vi.advanceTimersByTime(HOUR);
    expect(calls.length).toBe(6);
  });
});

describe("the first page", () => {
  it("asks less and less often while Personas is closed, and never while it is hidden", async () => {
    const asked = vi.fn(async () => Response.json({ error: "Closed" }, { status: 503 }));
    vi.stubGlobal("fetch", asked);
    begin();
    await vi.advanceTimersByTimeAsync(SECOND);
    expect(app.get().place).toBe("front");
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(asked.mock.calls.length).toBeLessThan(11);

    // Someone who comes and goes gets one answer each time, and not a clock of their own for each.
    asked.mockClear();
    for (let i = 0; i < 10; i++) {
      page.hidden = true;
      happens("visibilitychange");
      await vi.advanceTimersByTimeAsync(MINUTE);
      page.hidden = false;
      for (const event of ["visibilitychange", "focus"]) happens(event);
      await vi.advanceTimersByTimeAsync(SECOND);
    }
    expect(asked).toHaveBeenCalledTimes(10);
    asked.mockClear();
    page.hidden = true;
    happens("visibilitychange");
    await vi.advanceTimersByTimeAsync(12 * HOUR);
    expect(asked.mock.calls.length).toBeLessThan(2);
  });
});
