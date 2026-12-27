import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import type { Answer, Answers, Asks, Command, News, Welcome } from "@gaiaprotocol/valhalla";
import { type Visitor, withCaller } from "@gaiaprotocol/valhalla/visitor";
import type { Env as WorkerEnv } from "../../worker/env.ts";
import type { Hall } from "../../worker/hall.ts";
import type { Judge } from "../../worker/judge.ts";

declare global {
  namespace Cloudflare {
    interface Env extends WorkerEnv {}
  }
}

export const hall = () => env.HALL.getByName("hall");

/** Says OK to everything unless a test says otherwise, because the real AI is not asked here. */
export const setJudge = (judge: Partial<Judge> = {}) =>
  runInDurableObject(hall(), (it: Hall) => {
    it.judge = { text: async () => "ok", photo: async () => "ok", ...judge };
  });

let nextGod = 0;
/** Someone whom gaia-api let in. */
export const visitor = (about: Partial<Visitor> = {}): Visitor => {
  const god = about.god ?? nextGod++;
  const image = `https://god-images.gaia.cc/${god}/a.jpg`;
  return {
    account: crypto.randomUUID(),
    session: "first",
    god,
    element: "Fire",
    image,
    name: null,
    gods: [{ id: god, image }],
    held: 1,
    official: false,
    covered: false,
    ...about,
  };
};

export const request = (path: string, who: Visitor, init: RequestInit = {}) =>
  hall().fetch(`https://api.gaia.cc/valhalla/${path}`, {
    ...init,
    headers: withCaller(new Headers(init.headers), who),
  });

type Heard = News | Answer;
type Kind<T extends Heard["t"]> = Extract<Heard, { t: T }>;
const TOO_LONG = 2_000;

/** The app of someone, open on one device. */
export class Phone {
  /** Everything that ever came in, as it came. */
  readonly raw: string[] = [];
  closedWith: number | undefined;
  welcome!: Welcome;
  private heard: Heard[] = [];
  private wake = () => {};
  private n = 0;

  private constructor(
    readonly who: Visitor,
    private readonly socket: WebSocket,
  ) {
    socket.addEventListener("message", ({ data }) => {
      if (data === "pong") return;
      this.raw.push(String(data));
      this.heard.push(JSON.parse(String(data)) as Heard);
      this.wake();
    });
    socket.addEventListener("close", ({ code }) => {
      this.closedWith = code;
      this.wake();
    });
    socket.accept();
  }

  /** `known` is the welcome of an earlier time, for an app that comes back. */
  static async open(about: Partial<Visitor> = {}, known?: Pick<Welcome, "hall" | "rev">) {
    const who = visitor(about);
    const query = known ? `?hall=${known.hall}&since=${known.rev}` : "";
    const { webSocket } = await request(`socket${query}`, who, {
      headers: { Upgrade: "websocket" },
    });
    if (!webSocket) throw new Error("There was no socket");
    const phone = new Phone(who, webSocket);
    phone.welcome = await phone.hear("welcome");
    return phone;
  }

  get id() {
    return this.welcome.me.id;
  }

  tell = (command: Extract<Command, { t: "read" | "typing" | "away" }>) =>
    this.socket.send(JSON.stringify(command));
  sendRaw = (frame: string) => this.socket.send(frame);
  close = () => this.socket.close(1000);

  async ask<T extends keyof Asks>(t: T, fields: Asks[T]): Promise<Answers[T]> {
    const n = ++this.n;
    this.socket.send(JSON.stringify({ t, n, ...fields }));
    const answer = await this.hear("answer", (one) => one.n === n);
    if (!answer.ok) throw new Error(answer.error);
    return answer.value as Answers[T];
  }

  /** Waits for some news and takes it out of what was heard. */
  async hear<T extends Heard["t"]>(
    t: T,
    test: (news: Kind<T>) => boolean = () => true,
  ): Promise<Kind<T>> {
    const until = performance.now() + TOO_LONG;
    for (;;) {
      const at = this.heard.findIndex((news) => news.t === t && test(news as Kind<T>));
      if (at >= 0) return this.heard.splice(at, 1)[0] as Kind<T>;
      if (this.closedWith !== undefined) throw new Error(`Closed with ${this.closedWith}`);
      if (performance.now() > until) throw new Error(`Never heard ${t}`);
      await this.something();
    }
  }

  /** Waits until something happens, or for a short while. */
  private something = () =>
    new Promise<void>((resolve) => {
      this.wake = resolve;
      setTimeout(resolve, 50);
    });

  /**
   * What was heard so far and nobody waited for. Without kinds, it leaves out who came in: that
   * is in the way of most tests.
   */
  async rest(...kinds: Heard["t"][]): Promise<Heard[]> {
    // The answer comes after everything that was sent before it.
    await this.ask("history", { room: 1 });
    return this.heard
      .splice(0)
      .filter(({ t }) => (kinds.length ? kinds.includes(t) : t !== "came" && t !== "person"));
  }

  async closing(): Promise<number> {
    const until = performance.now() + TOO_LONG;
    while (this.closedWith === undefined) {
      if (performance.now() > until) throw new Error("It was never closed");
      await this.something();
    }
    return this.closedWith;
  }

  say = (room: number, text: string, more: { reply?: number } = {}) =>
    this.ask("send", { room, draft: { id: crypto.randomUUID(), text, ...more } });
  write = (to: number, text: string) =>
    this.ask("send", { to, draft: { id: crypto.randomUUID(), text } });
}
