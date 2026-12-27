import type { Answer, News } from "@gaiaprotocol/valhalla";

/** The other end of every connection that the app makes. */
export class FakeSocket extends EventTarget {
  static all: FakeSocket[] = [];
  static get last() {
    const last = FakeSocket.all.at(-1);
    if (!last) throw new Error("There was no connection");
    return last;
  }
  readonly sent: string[] = [];
  isClosed = false;

  constructor(readonly address: string) {
    super();
    FakeSocket.all.push(this);
  }

  send(frame: string) {
    this.sent.push(frame);
  }
  close() {
    this.isClosed = true;
  }

  say(what: News | Answer | "pong") {
    const data = typeof what === "string" ? what : JSON.stringify(what);
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
  hangUp(code = 1006) {
    this.dispatchEvent(Object.assign(new Event("close"), { code }));
  }

  /** Everything that was asked for on this connection. */
  asked<Command extends { t: string; n: number }>(): Command[] {
    return this.sent
      .filter((frame) => frame !== "ping")
      .map((frame) => JSON.parse(frame) as Command);
  }
}
