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
  /** What time it was for the server when a line began, and for us. */
  private met: { there: number; here: number } | undefined;
  /** When we last heard anything. */
  private heardAt = 0;
  /** When the last line went down, by the clock of the server. What came after that, we missed. */
  private downSince: number | undefined;
  private leaving: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly hear: (news: Live) => void) {
    globalThis.document?.addEventListener("visibilitychange", () => {
      clearTimeout(this.leaving);
      if (document.hidden) this.leaving = setTimeout(() => this.hangUp(), HIDDEN_FOR);
    });
  }

  open() {
    this.wanted = true;
    if (document.hidden) return;
    // A device that slept may take long to notice that its line is dead.
    if (this.socket && this.met && Date.now() - this.heardAt > 2 * PING_EVERY) this.hangUp();
    if (this.socket) return;
    clearTimeout(this.retrying);
    const since = this.downSince === undefined ? "" : `?since=${this.downSince}`;
    const socket = new WebSocket(`${API.replace(/^http/, "ws")}/personas/live${since}`);
    this.socket = socket;
    socket.addEventListener("open", () => {
      if (socket !== this.socket) return;
      this.proving = setTimeout(() => (this.tries = 0), WORKS_AFTER);
      this.pinging = setInterval(() => socket.send("ping"), PING_EVERY);
    });
    socket.addEventListener("message", ({ data }) => {
      if (socket !== this.socket) return;
      this.heardAt = Date.now();
      if (data === "pong") return;
      const news = JSON.parse(String(data)) as Live;
      if (news.t === "hello") {
        this.met = { there: news.at, here: Date.now() };
        this.downSince = undefined;
      }
      this.hear(news);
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
    const { socket, met } = this;
    if (met) this.downSince = met.there + Math.max(0, this.heardAt - met.here);
    this.met = undefined;
    this.socket = undefined;
    socket?.close();
  }

  close() {
    this.wanted = false;
    clearTimeout(this.retrying);
    this.hangUp();
    // Whoever comes next has missed nothing.
    this.downSince = undefined;
  }
}
