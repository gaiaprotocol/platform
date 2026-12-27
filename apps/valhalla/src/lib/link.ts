import type { Answer, Answers, Asks, Command, News, Result } from "@gaiaprotocol/valhalla";

/** The hall said no, in words for the person. */
export class Refusal extends Error {
  constructor(
    message: string,
    /** It only came too soon, and works after so many milliseconds. */
    readonly wait?: number,
  ) {
    super(message);
  }
}

/** The connection broke before there was an answer, so nobody knows whether it was done. */
export class Lost extends Error {
  constructor() {
    super("There is no connection at the moment. Try again.");
  }
}

const SECOND = 1_000;
/** The hall hangs up on those it hears nothing from for 100 seconds. */
const PING_EVERY = 30 * SECOND;
/** A connection on which nothing comes back for this long is broken. */
const PATIENCE = 8 * SECOND;
/** Coming in takes longer, because the door asks Ethereum who holds a god. */
const PATIENCE_AT_THE_DOOR = 20 * SECOND;
/** Someone who comes back to the app is looking at it, so a broken connection has to show sooner. */
const PATIENCE_WHEN_BACK = 4 * SECOND;
/** Nobody needs to ask whether a connection still works that something came over just now. */
const FRESH = 10 * SECOND;
/** Coming back to the app often takes a moment. What people ask for in that time waits this long. */
const WAIT_FOR_LINK = 8 * SECOND;
const FIRST_RETRY = SECOND / 2;
const LAST_RETRY = 30 * SECOND;

type Timer = ReturnType<typeof setTimeout>;

interface Asked {
  frame: string;
  /** Undefined when the connection is lost. */
  settle: (result: Result | undefined) => void;
  /** Runs while it waits for a connection. */
  waiting?: Timer | undefined;
}

export interface Ends {
  /** Where to connect to. It says what this app knows already, so it is different every time. */
  address: () => string;
  /** The first news on every connection is the welcome. */
  hear: (news: News) => void;
  /** Whether there is a connection now. */
  turned: (on: boolean) => void;
  /**
   * The hall hung up, and this is why. Answers how many milliseconds later to try again, or
   * undefined to wait until the app is used.
   */
  hungUp: (code: number) => number | undefined;
}

/** The connection to the hall. It comes back by itself for as long as it is wanted. */
export class Link {
  private socket: WebSocket | undefined;
  private wanted = false;
  private on = false;
  private tries = 0;
  private retrying: Timer | undefined;
  private pinging: Timer | undefined;
  private expecting: Timer | undefined;
  private expectedBy = 0;
  private heardAt = 0;
  private notBefore = 0;
  private count = 0;
  private readonly asked = new Map<number, Asked>();

  constructor(private readonly ends: Ends) {}

  /** Connects, and keeps the connection up from now on. */
  open() {
    this.wanted = true;
    clearTimeout(this.retrying);
    if (this.socket) return;
    const socket = new WebSocket(this.ends.address());
    this.socket = socket;
    this.expect(PATIENCE_AT_THE_DOOR);
    socket.addEventListener("message", ({ data }) => {
      if (socket === this.socket) this.receive(String(data));
    });
    socket.addEventListener("close", ({ code }) => {
      if (socket === this.socket) this.lose(code);
    });
  }

  /**
   * Hangs up, and stays that way. Nothing that was asked for is asked later: someone else may be
   * signed in by then.
   */
  close() {
    this.wanted = false;
    this.letGo();
    for (const asked of this.asked.values()) asked.settle(undefined);
  }

  /** For when the app is used again or the network has changed. */
  check() {
    const now = Date.now();
    if (!this.wanted) return;
    // How often it failed says nothing any more. It may be trying right now, and fail once more.
    this.tries = 0;
    if (!this.socket && now >= this.notBefore) this.open();
    else if (this.on && now - this.heardAt > FRESH) this.ping(PATIENCE_WHEN_BACK);
  }

  /** Finds out soon whether the connection still works, for when something else did not. */
  test() {
    if (this.on) this.ping(PATIENCE_WHEN_BACK);
  }

  /** Says something that needs no answer. It is not worth saying later. */
  tell(command: Extract<Command, { t: "read" | "typing" | "away" }>) {
    if (this.on) this.socket?.send(JSON.stringify(command));
  }

  ask<T extends keyof Asks>(t: T, what: Asks[T]): Promise<Answers[T]> {
    const n = ++this.count;
    return new Promise((resolve, reject) => {
      const asked: Asked = {
        frame: JSON.stringify({ t, n, ...what }),
        settle: (result) => {
          clearTimeout(asked.waiting);
          this.asked.delete(n);
          if (!result) reject(new Lost());
          else if (result.ok) resolve(result.value as Answers[T]);
          else reject(new Refusal(result.error, result.wait));
        },
      };
      this.asked.set(n, asked);
      if (this.on) this.put(asked);
      else asked.waiting = setTimeout(() => asked.settle(undefined), WAIT_FOR_LINK);
    });
  }

  private put(asked: Asked) {
    clearTimeout(asked.waiting);
    asked.waiting = undefined;
    this.socket?.send(asked.frame);
    this.expect();
  }

  private receive(data: string) {
    this.heardAt = Date.now();
    clearTimeout(this.expecting);
    this.expecting = undefined;
    if (data === "pong") return;
    const said = JSON.parse(data) as News | Answer;
    if (said.t === "answer") return this.asked.get(said.n)?.settle(said);
    if (said.t !== "welcome") return this.ends.hear(said);
    this.tries = 0;
    this.on = true;
    this.pinging = setInterval(() => this.ping(), PING_EVERY);
    this.ends.hear(said);
    // Hearing the welcome can end the connection, when it is for someone else.
    if (!this.on) return;
    for (const asked of this.asked.values()) this.put(asked);
    this.ends.turned(true);
  }

  private ping(patience?: number) {
    this.socket?.send("ping");
    this.expect(patience);
  }

  /** Something has to come back within this time. */
  private expect(patience = PATIENCE) {
    const by = Date.now() + patience;
    if (this.expecting && this.expectedBy <= by) return;
    clearTimeout(this.expecting);
    this.expectedBy = by;
    this.expecting = setTimeout(() => this.lose(), patience);
  }

  private lose(code = 0) {
    this.letGo();
    // The codes from 4000 on are our own.
    const ours = code >= 4_000;
    const wait = ours ? this.ends.hungUp(code) : this.nextRetry();
    this.notBefore = ours && wait ? Date.now() + wait : 0;
    if (this.wanted && wait !== undefined) this.retrying = setTimeout(() => this.open(), wait);
  }

  private nextRetry() {
    const most = Math.min(LAST_RETRY, FIRST_RETRY * 2 ** this.tries++);
    // Not all at once, when the hall itself was gone.
    return most / 2 + (Math.random() * most) / 2;
  }

  /** Forgets the socket at once. Where there is no network, closing it takes a long time. */
  private letGo() {
    const { socket, on } = this;
    this.socket = undefined;
    this.on = false;
    for (const timer of [this.retrying, this.expecting]) clearTimeout(timer);
    clearInterval(this.pinging);
    this.expecting = undefined;
    socket?.close();
    for (const asked of this.asked.values()) if (!asked.waiting) asked.settle(undefined);
    if (on) this.ends.turned(false);
  }
}
