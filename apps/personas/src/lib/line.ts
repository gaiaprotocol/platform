import type { Live } from "@gaiaprotocol/personas";
import { API } from "@gaiaprotocol/wallet/api";

const SECOND = 1_000;
/** Something in between may hang up on a line on which nothing is said. */
const PING_EVERY = 45 * SECOND;
const FIRST_RETRY = 2 * SECOND;
/** Each try costs one of the requests that all of Gaia has for a day. */
const LAST_RETRY = 600 * SECOND;
/** A line that was open for this long works. One that the server hangs up on at once does not. */
const WORKS_AFTER = 30 * SECOND;
/** A page that nobody looks at does not need its line for longer than this. */
const HIDDEN_FOR = 60 * SECOND;

/** The line over which the server says that there is something new. It never says what. */
export class Line {
  private socket: WebSocket | undefined;
  private wanted = false;
  private tries = 0;
  private retrying: ReturnType<typeof setTimeout> | undefined;
  private pinging: ReturnType<typeof setInterval> | undefined;
  private proving: ReturnType<typeof setTimeout> | undefined;
  private leaving: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly hear: (news: Live) => void) {
    globalThis.document?.addEventListener("visibilitychange", () => {
      clearTimeout(this.leaving);
      if (document.hidden) this.leaving = setTimeout(() => this.hangUp(), HIDDEN_FOR);
    });
  }

  open() {
    this.wanted = true;
    if (this.socket || document.hidden) return;
    clearTimeout(this.retrying);
    const socket = new WebSocket(`${API.replace(/^http/, "ws")}/personas/live`);
    this.socket = socket;
    socket.addEventListener("open", () => {
      if (socket !== this.socket) return;
      this.proving = setTimeout(() => (this.tries = 0), WORKS_AFTER);
      this.pinging = setInterval(() => socket.send("ping"), PING_EVERY);
    });
    socket.addEventListener("message", ({ data }) => {
      if (socket !== this.socket || data === "pong") return;
      this.hear(JSON.parse(String(data)) as Live);
    });
    socket.addEventListener("close", () => {
      if (socket !== this.socket) return;
      this.hangUp();
      // Everyone whom the server hung up on at once should not come back at once.
      const wait = Math.min(LAST_RETRY, FIRST_RETRY * 2 ** this.tries++) * (0.5 + Math.random());
      this.retrying = setTimeout(() => this.wanted && this.open(), wait);
    });
  }

  /** Whoever comes back to the page opens it again. */
  private hangUp() {
    clearInterval(this.pinging);
    clearTimeout(this.proving);
    const { socket } = this;
    this.socket = undefined;
    socket?.close();
  }

  close() {
    this.wanted = false;
    clearTimeout(this.retrying);
    this.hangUp();
  }
}
