import { DurableObject } from "cloudflare:workers";
import { markOf } from "@gaiaprotocol/social/mark";
import { measureJpeg } from "@gaiaprotocol/social/jpeg";
import { Pace } from "@gaiaprotocol/social/pace";
import { Seal } from "@gaiaprotocol/social/seal";
import { problem, readUpTo } from "@gaiaprotocol/social/upload";
import { Refused } from "@gaiaprotocol/social/words";
import {
  type Answer,
  type Answers,
  CLOSED,
  type Command,
  type Draft,
  HALL,
  KEEP_DAYS,
  LIMITS,
  type Me,
  type Message,
  type News,
  type Notify,
  type Person,
  type Photo,
  type PushDevice,
  type Reaction,
  REACTIONS,
  type Result,
  type Room,
  type RoomEvent,
  type ShutOut,
  type Stats,
  type Welcome,
} from "@gaiaprotocol/valhalla";
import {
  type Caller,
  callerOf,
  type Doorkeeper,
  type Roster,
  type Visitor,
} from "@gaiaprotocol/valhalla/visitor";
import { Budget, today } from "./budget.ts";
import type { Env } from "./env.ts";
import { judgeWith } from "./judge.ts";
import { numberOf, parseCommand } from "./parse.ts";
import { Photos } from "./photos.ts";
import { isDevice, type Notice, Push } from "./push.ts";
import {
  bothIn,
  type CaseRow,
  hasAgreed,
  type Listener,
  type MemberRow,
  type MessageRow,
  pairOf,
  type PersonRow,
  type RoomRow,
  Store,
} from "./store.ts";
import { cleanText, cleanTitle, linesOf } from "./words.ts";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The app says "ping" every 30 seconds. One that says nothing for this long has lost its connection. */
const SILENCE = 100 * SECOND;
/** What people read and used up is written down this much later, once for all of it. */
const WRITE_DELAY = 20 * SECOND;
/** A room makes someone's phone ring at most this often. */
const PUSH_GAP = MINUTE;
/** A Worker may call out 50 times per event, and the AI may be asked in the same one. */
const PUSHES_AT_ONCE = 30;
const CASES_AT_ONCE = 5;
const CASE_TRIES = 6;

const MOST_SOCKETS = 8;
const MOST_DEVICES = 8;
/** What an app that comes for the first time gets of every room. The rest comes when it scrolls. */
const FIRST_PAGE = 20;
/**
 * What does not work any more when someone has used up their day. The rest, such as taking messages
 * back and blocking people, works until they used it up twice.
 */
const NOT_ALWAYS: ReadonlySet<Command["t"]> = new Set(["send", "react", "group", "add", "rename"]);
const USED_UP = "That was a lot for one day. Try again tomorrow.";
const NEW_ROOMS_A_DAY = 30;

const PHOTOS_AN_HOUR = 30;
const PHOTOS_A_DAY = 100;
/** A photo takes up several times its size while it comes in, and the hall has 128 MB in all. */
const PHOTOS_AT_ONCE = 4;
const PHOTOS_AT_ONCE_EACH = 2;
/** How long a photo may take to get here. */
const UPLOAD_PATIENCE = 90 * SECOND;
/** R2 stores 10 GB for free. The pictures of the gods take 4.5 of them, and Personas has 3. */
const MOST_PHOTO_BYTES = 2_000_000_000;
const MOST_PHOTO_BYTES_EACH = 300_000_000;

/** So many people hide a message, whatever the AI says. */
const REPORTS_TO_HIDE = 3;
/** So many hidden messages in a week, and their sender cannot write for a week. */
const STRIKES_TO_MUTE = 3;
const WEEK = 7 * DAY;

/** Someone's connection. It is kept while the hall sleeps. */
interface Seat {
  person: number;
  covered: boolean;
  session: string;
  /** Their app is in the background. */
  away: boolean;
  since: number;
}

/** Who a message is for, which decides what is in it. */
type Viewer = Pick<Seat, "person" | "covered">;
type NewsFor = (viewer: Viewer) => News;

/** Stands in for words that were sealed with a key that we no longer have. */
const LOST = "This message cannot be read any more.";

/** What is sealed in the body of a message. */
interface Body {
  text?: string;
  photo?: Photo;
  god?: number;
}

/** Someone who may have to hear of a message on their phone. */
interface Ring {
  room: number;
  person: number;
  from: number;
  /** They were answered, or added to the group. */
  why?: "answered" | "added";
  due: number;
}

const seatOf = (socket: WebSocket) => socket.deserializeAttachment() as Seat;
const tagOf = (person: number) => `person:${person}`;
const bodyPlace = (row: Pick<MessageRow, "room" | "sender" | "id">) =>
  `message:${row.room}:${row.sender}:${row.id}`;
const titlePlace = (room: number) => `title:${room}`;
const nameOf = (person: PersonRow | undefined) =>
  person?.name ? `${person.name}.gaia` : `God #${person?.god ?? "?"}`;
const newMessages = (count: number) => (count === 1 ? "1 new message" : `${count} new messages`);
/** When the day ends. */
const midnight = () => Date.parse(today()) + DAY;

function send(socket: WebSocket, news: News | Answer | string) {
  try {
    socket.send(typeof news === "string" ? news : JSON.stringify(news));
  } catch {
    // It has just closed. The app asks for what it missed when it comes back.
  }
}

function close(socket: WebSocket, code: number) {
  try {
    socket.close(code);
  } catch {
    // It was closed already.
  }
}

/** Opens a socket only to close it: that is how an app learns why it cannot come in. */
function turnAway(code: number): Response {
  const { 0: theirs, 1: ours } = new WebSocketPair();
  ours.accept();
  ours.close(code);
  return new Response(null, { status: 101, webSocket: theirs });
}

/** Logs that something failed, never with what: an error can quote what people wrote. */
const logFailure = (where: string, error: unknown) =>
  console.error(`${where}: ${error instanceof Error ? error.name : "failed"}`);

/**
 * All of Valhalla: who is in it, their rooms, and what they say there. There is one of it, and
 * it does one thing at a time.
 *
 * What people write is sealed before it is stored, and it is unsealed for the people in the room
 * alone. Viewers who are covered never get what others write, nor their names, photos, reactions
 * or the names of their groups. `view`, `personView`, `roomView` and `maySee` see to that, and
 * nothing that people wrote leaves the hall in any other way, except in push messages, which
 * covered people do not get, and to the AI, one reported message or new photo at a time.
 *
 * Until someone comes in who does not run Gaia, it is a rehearsal, and nobody is covered.
 */
export class Hall extends DurableObject<Env> implements Doorkeeper {
  private readonly store: Store;
  private readonly budget: Budget;
  private readonly seal: Seal;
  private readonly photos: Photos;
  private readonly push: Push;
  /** Whether nobody was ever in here but the people who run Gaia. */
  private rehearsal: boolean;
  /** Tests put another one here. */
  judge = judgeWith(this.env.AI);

  // How fast one person can ask for things. Nobody taps this fast for long.
  private readonly frames = new Pace(120, SECOND);
  private readonly messages = new Pace(10, 1.5 * SECOND);
  private readonly pages = new Pace(40, 3 * SECOND);
  private readonly typings = new Pace(2, 2 * SECOND);
  private readonly reports = new Pace(10, 10 * MINUTE);
  private readonly uploads = new Pace(PHOTOS_AN_HOUR, HOUR / PHOTOS_AN_HOUR);
  /** Whose photos are coming in at the moment. */
  private readonly uploading: number[] = [];

  /** Reading that is not written down so far, by room and person. */
  private readonly reading = new Map<string, { room: number; person: number; seq: number }>();
  private writing: ReturnType<typeof setTimeout> | undefined;
  private readonly blocks = new Map<number, Set<number>>();
  private readonly rings = new Map<string, Ring>();
  private readonly rang = new Map<string, number>();
  private ringing: ReturnType<typeof setTimeout> | undefined;
  private readonly heardAt = new WeakMap<WebSocket, number>();
  private sweptAt = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Without its keys there is no hall: everything that people write has to be sealed.
    this.seal = new Seal(env.MESSAGE_KEY, "MESSAGE_KEY");
    this.photos = new Photos(env);
    this.push = new Push(env.PUSH_KEY, env.APP_URL);
    this.store = new Store(ctx.storage);
    this.rehearsal = this.store.recall("opened") === undefined;
    this.budget = new Budget(this.store);
    if (this.store.recall("day") === undefined) {
      this.store.keep("day", today());
      this.wakeAt(midnight());
    }
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  // At the door

  override async fetch(request: Request): Promise<Response> {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname === "/valhalla/socket") {
      const known = searchParams.get("hall") === this.store.hall;
      return this.enter(
        callerOf<Visitor>(request),
        known ? Number(searchParams.get("since")) || 0 : 0,
      );
    }
    if (pathname === "/valhalla/photos" && request.method === "POST")
      return this.takePhoto(request, callerOf(request));
    return problem("Not found", 404);
  }

  private enter(visitor: Visitor, since: number): Response {
    const from = this.store.used;
    if (this.store.isShutOut(visitor)) return turnAway(CLOSED.shutOut);
    const known = this.store.personWith(visitor.account);
    if (known && this.budget.isUsedUp(known.id, 2)) return turnAway(CLOSED.usedUp);
    if (!visitor.rehearsal) this.endRehearsal();
    const now = Date.now();
    this.sweep(now);
    const { person, changed, earlier } = this.seat(visitor, now);
    const { id } = person;
    if (earlier.length) this.recognize(id, earlier);
    // An account that is covered from now on is covered on its other devices too.
    const covered = this.isCovered(person, visitor);
    if (covered) this.drawCurtain(id);
    for (const socket of this.socketsOf(id).slice(0, 1 - MOST_SOCKETS))
      this.hangUp(socket, CLOSED.tooMany);
    const wasHere = this.isHere(id);

    const { 0: theirs, 1: ours } = new WebSocketPair();
    this.ctx.acceptWebSocket(ours, [tagOf(id)]);
    const seat: Seat = { person: id, covered, session: visitor.session, away: false, since: now };
    ours.serializeAttachment(seat);
    send(ours, this.welcome(seat, since));
    if (changed) this.tellEveryone(this.personNews(person), ours);
    if (!wasHere) this.tellEveryone(() => ({ t: "came", who: id }), ours);
    // In case the alarm of midnight failed.
    if (this.store.recall("day") !== today()) this.wakeAt(now);
    this.charge(id, from);
    return new Response(null, { status: 101, webSocket: theirs });
  }

  /**
   * Once the day's rows are used up, nothing can be written any more. Those whom the hall knows can
   * still come in then, and read.
   */
  private seat(visitor: Visitor, now: number): ReturnType<Store["arrive"]> {
    // Accounts of Gaia have no private chats, but a rehearsal is for trying everything.
    const official = visitor.official && !this.rehearsal;
    try {
      return this.store.together(() => this.store.arrive({ ...visitor, official }, now));
    } catch (error) {
      const person = this.store.personWith(visitor.account);
      if (!person?.inside) throw error;
      logFailure("An arrival", error);
      return { person, changed: false, earlier: [] };
    }
  }

  /** Someone was here before, with another account. Whoever blocked that one blocks this one too. */
  private recognize(person: number, earlier: number[]) {
    for (const one of earlier) this.budget.carryOver(one, person);
    for (const blocker of this.store.blockersOf(person)) {
      this.blocks.delete(blocker);
      this.tellPerson(blocker, (me) => ({ t: "me", me: this.meView(me) }));
    }
  }

  /**
   * Someone comes in at a time when others can, and from then on that is how it stays. Everyone who
   * is here starts again, so whoever is to be covered comes back covered. Should it not get written
   * down, then nobody comes in.
   */
  private endRehearsal() {
    if (!this.rehearsal) return;
    this.store.together(() => {
      this.store.keep("opened", Date.now());
      this.store.removeDevicesOfCovered();
    });
    this.rehearsal = false;
    for (const socket of this.sockets()) this.hangUp(socket, CLOSED.startAgain);
  }

  /** Whether someone gets nothing of what others write, on the device they call from or on any. */
  private isCovered = (person: Pick<PersonRow, "covered">, caller?: Caller) =>
    !this.rehearsal && Boolean(person.covered || caller?.covered);

  /** Someone gets nothing of what others write any more. What their devices have, they forget. */
  private drawCurtain(person: number) {
    for (const socket of this.socketsOf(person))
      if (!seatOf(socket).covered) this.hangUp(socket, CLOSED.startAgain);
    if (this.store.devicesOf(person).length) this.store.removeDevicesOf(person);
  }

  private welcome(viewer: Seat, since: number): Welcome {
    const rooms: Room[] = [];
    const messages: Message[] = [];
    const behind: number[] = [];
    for (const room of this.store.roomsOf(viewer.person)) {
      const member = this.store.member(room.id, viewer.person);
      if (!member) continue;
      rooms.push(this.roomView(room, viewer));
      if (room.rev <= since) continue;
      const after = Math.max(member.first, room.purged);
      let rows = since ? this.store.changesSince(room.id, since, after, LIMITS.page + 1) : [];
      if (!since || rows.length > LIMITS.page) {
        rows = this.store.messagesBefore(room.id, Infinity, after, FIRST_PAGE).reverse();
        behind.push(room.id);
      }
      messages.push(...rows.map((row) => this.view(row, viewer)));
    }
    return {
      t: "welcome",
      hall: this.store.hall,
      rev: this.store.newestRev,
      mark: markOf(viewer.session, viewer.covered),
      me: this.meView(viewer),
      people: this.store.peopleSince(since).map((person) => personView(person, viewer)),
      rooms,
      messages,
      behind,
      here: [
        ...new Set(
          this.sockets()
            .filter(isPresent)
            .map((socket) => seatOf(socket).person),
        ),
      ],
      ...(viewer.covered ? { stats: this.stats() } : {}),
    };
  }

  private stats = (): Stats => ({
    messagesToday: this.store.messagesToday(),
    hiddenToday: this.store.countHidden(Date.parse(today())),
    people: this.store.countPeople(),
    shutOut: this.store.allShutOut(),
  });

  async compare({ madeAt, holders, sessions, operators, rehearsal }: Roster) {
    // Nobody at all would mean that something went wrong with it.
    if (!holders.length) return;
    // Those who came in about when it was made may be missing from it. So may those whose god was
    // on its way to them.
    const [justNow, lately] = [madeAt - MINUTE, madeAt - 15 * MINUTE];
    const live = new Set(sessions);
    for (const socket of this.sockets()) {
      const { session, since } = seatOf(socket);
      if (since < justNow && !live.has(session)) this.hangUp(socket, CLOSED.signedOut);
    }
    // On a day whose rows are used up, nothing works from here on, and the next one makes up for it.
    if (!rehearsal) this.endRehearsal();
    for (const account of operators) await this.cover(account);
    this.store.keepDevicesOf(sessions, justNow);

    const newcomers = this.sockets()
      .map(seatOf)
      .filter(({ since }) => since >= lately)
      .map(({ person }) => person);
    for (const person of this.store.keepOnly(holders, newcomers, lately)) {
      this.hangUpOn(person.id, CLOSED.noGod);
      this.store.removeDevicesOf(person.id);
      this.tellEveryone(this.personNews(person));
    }
  }

  async cover(account: string) {
    const person = this.store.personWith(account);
    if (!person) return;
    if (!this.rehearsal) this.drawCurtain(person.id);
    if (!person.covered) this.store.cover(person.id);
  }

  async signOut(account: string, session?: string) {
    const person = this.store.personWith(account);
    if (!person) return;
    for (const socket of this.socketsOf(person.id))
      if (session === undefined || seatOf(socket).session === session)
        this.hangUp(socket, CLOSED.signedOut);
    this.store.removeDevicesOf(person.id, session);
  }

  async erase(account: string) {
    const person = this.store.personWith(account);
    if (!person) return;
    const from = this.store.used;
    if (!person.erased) this.forget(person.id);
    this.hangUpOn(person.id, CLOSED.erased);
    this.charge(person.id, from);
  }

  /** Whether someone may look at a photo. */
  async maySee(id: string, caller: Caller): Promise<boolean> {
    const person = this.store.personWith(caller.account);
    const photo = this.store.photo(id);
    if (!person?.inside || !photo) return false;
    const viewer = { person: person.id, covered: this.isCovered(person, caller) };
    if (photo.room === null || photo.seq === null) return photo.person === viewer.person;
    try {
      return Boolean(this.visible(viewer, photo.room, photo.seq));
    } catch {
      return false;
    }
  }

  // Connections

  private sockets = () => this.ctx.getWebSockets().filter(isOpen);
  private socketsOf = (person: number) => this.ctx.getWebSockets(tagOf(person)).filter(isOpen);
  /** Whether someone has Valhalla in front of them. */
  private isHere = (person: number) => this.socketsOf(person).some(isPresent);

  /** Closes a connection from our side, for which the runtime does not call webSocketClose. */
  private hangUp(socket: WebSocket, code: number) {
    const { person } = seatOf(socket);
    const wasHere = this.isHere(person);
    close(socket, code);
    if (wasHere) this.noticeAbsence(person);
  }

  private hangUpOn(person: number, code: number) {
    for (const socket of this.socketsOf(person)) this.hangUp(socket, code);
  }

  /** Hangs up on those whose connection broke without a word, now and then. */
  private sweep(now: number) {
    if (now - this.sweptAt < 30 * SECOND) return;
    this.sweptAt = now;
    for (const socket of this.sockets()) {
      const pinged = this.ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? 0;
      const heard = Math.max(pinged, seatOf(socket).since, this.heardAt.get(socket) ?? 0);
      if (now - heard > SILENCE) this.hangUp(socket, CLOSED.silent);
    }
  }

  private noticeAbsence(person: number) {
    if (!this.isHere(person)) this.tellEveryone(() => ({ t: "went", who: person }));
  }

  override webSocketClose(socket: WebSocket, code: number) {
    // Codes such as "went away" may be received but not sent.
    close(socket, code >= 3_000 || code === 1_000 ? code : 1_000);
    if (!seatOf(socket).away) this.noticeAbsence(seatOf(socket).person);
  }

  override webSocketError(socket: WebSocket) {
    if (!seatOf(socket).away) this.noticeAbsence(seatOf(socket).person);
  }

  override webSocketMessage(socket: WebSocket, frame: string | ArrayBuffer) {
    // It may have been hung up on already. What was on its way then does not count any more.
    if (!isOpen(socket)) return;
    const seat = seatOf(socket);
    const now = Date.now();
    if (!this.frames.allows(seat.person, now)) return this.hangUp(socket, CLOSED.tooFast);
    if (this.budget.isUsedUp(seat.person, 2)) return this.hangUp(socket, CLOSED.usedUp);
    this.heardAt.set(socket, now);
    this.sweep(now);
    const from = this.store.used;
    const command = parseCommand(frame);
    const n = command ? ("n" in command ? command.n : undefined) : numberOf(frame);
    const answer = (result: Result) => {
      if (n !== undefined) send(socket, { t: "answer", n, ...result });
    };
    try {
      if (!command) throw new Refused("Your app is out of date. Close it and open it again.");
      if (NOT_ALWAYS.has(command.t) && this.budget.isUsedUp(seat.person))
        throw new Refused(USED_UP);
      answer({ ok: true, value: this.carryOut(command, seat, socket) ?? null });
    } catch (error) {
      if (!(error instanceof Refused)) {
        logFailure(command?.t ?? "unknown command", error);
        return answer({ ok: false, error: "Something went wrong. Try again." });
      }
      const { message, wait } = error;
      answer({ ok: false, error: message, ...(wait === undefined ? {} : { wait }) });
    } finally {
      // Whoever shuts someone out does not pay for all that has to be deleted then.
      if (command?.t !== "shut-out") this.charge(seat.person, from);
    }
  }

  /** Counts what the store has used since it said `from` as someone's. */
  private charge(person: number, from: number) {
    if (this.budget.charge(person, from)) this.writeLater();
  }

  private carryOut(
    command: Command,
    seat: Seat,
    socket: WebSocket,
  ): Answers[keyof Answers] | undefined {
    switch (command.t) {
      case "send":
        return this.say(seat, command, socket);
      case "history":
        return this.history(seat, command.room, command.before);
      case "react":
        return this.react(seat, command.room, command.seq, command.emoji);
      case "unsend":
        return this.unsend(seat, command.room, command.seq);
      case "report":
        return this.report(seat, command.room, command.seq);
      case "accept":
        return this.accept(seat, command.room, socket);
      case "leave":
        return this.leave(seat, command.room);
      case "group":
        return this.makeGroup(seat, command, socket);
      case "add":
        return this.add(seat, command.room, command.people);
      case "remove":
        return this.remove(seat, command.room, command.who);
      case "rename":
        return this.rename(seat, command.room, command.title);
      case "notify":
        return this.setNotify(seat, command.room, command.to);
      case "block":
        return this.block(seat, command.who, command.on);
      case "shut-out":
        return this.shutOut(seat, command.who, command.on);
      case "push":
        return this.addDevice(seat, command.device);
      case "unpush":
        return this.removeDevice(command.endpoint);
      case "read":
        return this.read(seat, command.room, command.seq, socket);
      case "typing":
        return this.typing(seat, command.room);
      case "away":
        return this.setAway(seat, command.on, socket);
    }
  }

  // What each viewer gets to see

  private view(row: MessageRow, viewer: Viewer): Message {
    const mine = row.sender === viewer.person;
    const message = { room: row.room, seq: row.seq, from: row.sender, at: row.at };
    if (row.event) return { ...message, event: JSON.parse(row.event) as RoomEvent };
    const id = mine ? { id: row.id } : {};
    if (row.state) return { ...message, ...id, gone: row.state };
    if (!mine && viewer.covered) return { ...message, covered: { lines: row.lines } };
    if (this.blockedBy(viewer.person).has(row.sender)) return { ...message, gone: "blocked" };
    const reactions = this.reactionsFor(row, viewer);
    return {
      ...message,
      ...id,
      ...this.bodyOf(row),
      ...(row.reply === null ? {} : { reply: row.reply }),
      ...(reactions.length ? { reactions } : {}),
    };
  }

  /** The same row often goes to many people, so it is opened only once. */
  private readonly opened = new WeakMap<MessageRow, Body>();
  private bodyOf(row: MessageRow): Body {
    const known = this.opened.get(row);
    if (known) return known;
    const words = row.body ? this.tryToOpen(row.body, bodyPlace(row)) : "{}";
    const body = words ? (JSON.parse(words) as Body) : { text: LOST };
    this.opened.set(row, body);
    return body;
  }

  /** One thing that does not open must not keep everyone out of the hall. */
  private tryToOpen(sealed: ArrayBuffer, place: string): string | undefined {
    try {
      return this.seal.openText(sealed, place);
    } catch (error) {
      logFailure("Opening what was written", error);
      return undefined;
    }
  }

  private readonly answered = new WeakMap<MessageRow, { person: number; reaction: number }[]>();
  private reactionsFor(row: MessageRow, viewer: Viewer): NonNullable<Message["reactions"]> {
    let all = this.answered.get(row);
    if (!all) this.answered.set(row, (all = this.store.reactionsTo(row.room, row.seq)));
    const seen = viewer.covered ? all.filter(({ person }) => person === viewer.person) : all;
    return REACTIONS.flatMap((emoji, reaction) => {
      const those = seen.filter((given) => given.reaction === reaction);
      return those.length
        ? [{ emoji, count: those.length, mine: those.some((r) => r.person === viewer.person) }]
        : [];
    });
  }

  private roomView(room: RoomRow, viewer: Viewer): Room {
    const members = this.membersOf(room.id);
    const me =
      members.find(({ person }) => person === viewer.person) ??
      this.store.member(room.id, viewer.person);
    const others = members.filter(({ person }) => person !== viewer.person);
    const first = me?.first ?? room.last;
    return {
      id: room.id,
      kind: room.kind,
      title:
        room.title && !viewer.covered
          ? (this.tryToOpen(room.title, titlePlace(room.id)) ?? null)
          : null,
      // Someone who closed a conversation is still the one it is with.
      people: room.pair ? bothIn(room.pair) : members.map(({ person }) => person),
      owner: room.owner,
      invited: Boolean(me?.invited),
      waiting: room.kind === "direct" && others.some(({ invited }) => invited),
      first,
      last: room.last,
      read: me ? this.readBy(me) : room.last,
      seen: Math.max(
        first,
        ...others
          .filter((member) => !member.invited && !this.isCovered(member))
          .map((member) => this.readBy(member)),
      ),
      purged: room.purged,
      notify: me?.notify ?? "all",
    };
  }

  /** Who is in a room. The hall names nobody, because everyone is in it. */
  private membersOf = (room: number): readonly Listener[] =>
    room === HALL ? [] : this.store.membersOf(room);

  private meView(viewer: Viewer): Me {
    return {
      id: viewer.person,
      covered: viewer.covered,
      mutedUntil: this.store.person(viewer.person)?.muted_until ?? 0,
      blocked: [...this.blockedBy(viewer.person)],
      pushKey: this.push.publicKey,
    };
  }

  // Telling

  private tellEveryone(news: NewsFor, except?: WebSocket) {
    for (const socket of this.sockets()) if (socket !== except) send(socket, news(seatOf(socket)));
  }

  private tellPerson(person: number, news: NewsFor, except?: WebSocket) {
    for (const socket of this.socketsOf(person))
      if (socket !== except) send(socket, news(seatOf(socket)));
  }

  private tellRoom(room: number, news: NewsFor, except?: WebSocket) {
    if (room === HALL) return this.tellEveryone(news, except);
    for (const { person } of this.store.membersOf(room)) this.tellPerson(person, news, except);
  }

  /** Sends a message that is new or has changed to those who may see it. */
  private tellOf(row: MessageRow | undefined, except?: WebSocket) {
    if (!row) return;
    const news: NewsFor = (viewer) => ({
      t: "message",
      rev: row.rev,
      message: this.view(row, viewer),
    });
    if (row.room === HALL) return this.tellEveryone(news, except);
    // People who joined later do not see what was there before them, not even when it changes.
    for (const { person, first } of this.store.membersOf(row.room))
      if (row.seq > first) this.tellPerson(person, news, except);
  }

  private roomNews(id: number): NewsFor {
    const room = this.store.room(id);
    if (!room) throw new Error("There is no such room");
    return (viewer) => ({ t: "room", room: this.roomView(room, viewer) });
  }

  private personNews =
    (person: PersonRow): NewsFor =>
    (viewer) => ({ t: "person", rev: person.rev, person: personView(person, viewer) });

  // Rooms

  private blockedBy(person: number): Set<number> {
    let blocked = this.blocks.get(person);
    if (!blocked) this.blocks.set(person, (blocked = new Set(this.store.blockedBy(person))));
    return blocked;
  }

  /** A room that someone is in. */
  private mine(viewer: Viewer, id: number): { room: RoomRow; member: MemberRow } {
    const room = this.store.room(id);
    const member = this.store.member(id, viewer.person);
    if (!room || !member) throw new Refused("You are not in this chat any more.");
    return { room, member };
  }

  private myGroup(viewer: Viewer, id: number) {
    const found = this.mine(viewer, id);
    if (found.room.kind !== "group") throw new Refused("This is not a group.");
    return found;
  }

  private ownGroup(viewer: Viewer, id: number) {
    const found = this.myGroup(viewer, id);
    if (found.room.owner !== viewer.person)
      throw new Refused("Only the one who leads the group can do this.");
    return found;
  }

  /** A message that someone can see, in a room that they are in. */
  private visible(viewer: Viewer, id: number, seq: number): MessageRow {
    const { member } = this.mine(viewer, id);
    const row = seq > member.first ? this.store.message(id, seq) : undefined;
    const hidden =
      !row ||
      row.state ||
      row.event ||
      (row.sender !== viewer.person &&
        (viewer.covered || this.blockedBy(viewer.person).has(row.sender)));
    if (hidden) throw new Refused("This message is not there any more.");
    return row;
  }

  /** The other one in a conversation. */
  private otherIn(room: RoomRow, viewer: Viewer): PersonRow {
    const id = bothIn(room.pair ?? "").find((one) => one !== viewer.person);
    const person = id === undefined ? undefined : this.store.person(id);
    if (!person) throw new Error("A conversation without the other one");
    return person;
  }

  /** Says no when two people cannot write to each other. */
  private mayTalk(viewer: Viewer, other: PersonRow) {
    const me = this.store.person(viewer.person);
    if (!me || me.id === other.id) throw new Refused("You cannot write to yourself.");
    if (viewer.covered || this.isCovered(me) || me.official)
      throw new Refused("Private chats are closed for this account.");
    if (this.isCovered(other) || other.official)
      throw new Refused("This account does not take private messages.");
    if (!other.inside) throw new Refused("They are not in Valhalla any more.");
    if (this.blockedBy(me.id).has(other.id)) throw new Refused("You blocked them.");
    if (this.blockedBy(other.id).has(me.id)) throw new Refused("You cannot write to them.");
  }

  /** Whether someone has said yes to the other one, in a conversation of the two. */
  private knows(person: number, other: number): boolean {
    const room = this.store.roomOfPair(pairOf(person, other));
    return room ? hasAgreed(room, person) : false;
  }

  private mayOpenRoom(viewer: Viewer) {
    this.mayWrite(viewer);
    if (!this.budget.take("rooms", viewer.person, NEW_ROOMS_A_DAY))
      throw new Refused("You started many chats today. Try again tomorrow.");
  }

  private mayWrite(viewer: Viewer) {
    const me = this.store.person(viewer.person);
    if (!me?.inside) throw new Refused("You are not in Valhalla any more.");
    if (me.muted_until > Date.now())
      throw new Refused("You cannot write for now, because several of your messages were hidden.");
  }

  private keepPace(pace: Pace, viewer: Viewer) {
    const wait = pace.waitFor(viewer.person);
    if (wait) throw new Refused("Slow down a little.", wait);
  }

  /** Makes sure that both are in their conversation. Answers those to whom it is new. */
  private bringTogether(room: RoomRow, viewer: Viewer, other: PersonRow): number[] {
    const fresh: number[] = [];
    const mine = this.store.member(room.id, viewer.person);
    if (!mine) {
      const member = { room: room.id, person: viewer.person, invited: false, first: room.last };
      this.store.addMember(member);
    }
    if (!mine || mine.invited) fresh.push(viewer.person);
    // Whoever writes has said yes.
    if (mine?.invited || !hasAgreed(room, viewer.person)) this.store.accept(room, viewer.person);
    if (!this.store.member(room.id, other.id)) {
      const invited = !this.knows(other.id, viewer.person);
      this.store.addMember({ room: room.id, person: other.id, invited, first: room.last });
      fresh.push(other.id);
    }
    return fresh;
  }

  private say(
    viewer: Viewer,
    command: Extract<Command, { t: "send" }>,
    socket: WebSocket,
  ): Answers["send"] {
    const { draft } = command;
    // An app that did not hear our answer sends the same message again.
    const known = this.store.messageCalled(viewer.person, draft.id);
    if (known) {
      // They may have left since.
      const isThere = this.store.member(known.room, viewer.person);
      const room = isThere && this.store.room(known.room);
      return {
        message: this.view(known, viewer),
        ...(room ? { room: this.roomView(room, viewer) } : {}),
      };
    }
    this.mayWrite(viewer);
    this.keepPace(this.messages, viewer);
    const body = this.bodyFrom(draft, viewer);

    const { row, fresh, kind } = this.store.together(() => {
      const { room, fresh } =
        "to" in command
          ? this.conversationWith(viewer, command.to)
          : this.roomToWriteIn(viewer, command.room);
      const row = this.store.addMessage({
        room: room.id,
        sender: viewer.person,
        id: draft.id,
        body: this.seal.close(
          JSON.stringify(body),
          bodyPlace({ room: room.id, sender: viewer.person, id: draft.id }),
        ),
        lines: linesOf(body.text),
        ...this.replyFrom(draft, viewer, room.id),
      });
      if (body.photo) this.store.putPhotoIn(body.photo.id, room.id, row.seq);
      this.store.setRead(room.id, viewer.person, row.seq);
      return { row, fresh, kind: room.kind };
    });

    if (fresh.length) {
      const news = this.roomNews(row.room);
      for (const person of fresh) this.tellPerson(person, news, socket);
    }
    this.tellOf(row, socket);
    this.ringFor(row, kind);
    const room = fresh.includes(viewer.person) ? this.store.room(row.room) : undefined;
    return {
      message: this.view(row, viewer),
      ...(room ? { room: this.roomView(room, viewer) } : {}),
    };
  }

  private bodyFrom(draft: Draft, viewer: Viewer): Body {
    const text = draft.text === undefined ? undefined : cleanText(draft.text);
    const photo = draft.photo === undefined ? undefined : this.store.photo(draft.photo);
    if (draft.photo !== undefined && (photo?.person !== viewer.person || photo.room !== null))
      throw new Refused("This photo is not there any more. Send it again.");
    if (text === undefined && !photo && draft.god === undefined)
      throw new Refused("There is nothing in this message.");
    return {
      ...(text === undefined ? {} : { text }),
      ...(photo ? { photo: { id: photo.id, width: photo.width, height: photo.height } } : {}),
      ...(draft.god === undefined ? {} : { god: draft.god }),
    };
  }

  private replyFrom(draft: Draft, viewer: Viewer, room: number): { reply?: number } {
    if (draft.reply === undefined) return {};
    try {
      return { reply: this.visible(viewer, room, draft.reply).seq };
    } catch {
      // What they answer was taken back in the meantime. Their own words are still worth sending.
      return {};
    }
  }

  private conversationWith(viewer: Viewer, to: number): { room: RoomRow; fresh: number[] } {
    const other = this.store.person(to);
    if (!other) throw new Refused("They are not in Valhalla any more.");
    this.mayTalk(viewer, other);
    const pair = pairOf(viewer.person, to);
    let room = this.store.roomOfPair(pair);
    if (!room) {
      this.mayOpenRoom(viewer);
      room = this.store.makeRoom({ by: viewer.person, pair });
    }
    return this.talkIn(room, viewer, other);
  }

  private talkIn(room: RoomRow, viewer: Viewer, other: PersonRow) {
    const fresh = this.bringTogether(room, viewer, other);
    const theirs = this.store.member(room.id, other.id);
    if (
      theirs?.invited &&
      this.store.countBy(room.id, viewer.person, LIMITS.unanswered) >= LIMITS.unanswered
    )
      throw new Refused("They have not said yes to you so far. Give them time.");
    return { room, fresh };
  }

  private roomToWriteIn(viewer: Viewer, id: number): { room: RoomRow; fresh: number[] } {
    const { room, member } = this.mine(viewer, id);
    if (room.kind === "direct") {
      const other = this.otherIn(room, viewer);
      this.mayTalk(viewer, other);
      return this.talkIn(room, viewer, other);
    }
    if (!member.invited) return { room, fresh: [] };
    this.store.accept(room, viewer.person);
    return { room, fresh: [viewer.person] };
  }

  private history(viewer: Viewer, id: number, before?: number): Answers["history"] {
    this.keepPace(this.pages, viewer);
    const { room, member } = this.mine(viewer, id);
    const after = Math.max(member.first, room.purged);
    const rows = this.store.messagesBefore(id, before ?? Infinity, after, LIMITS.page);
    return { messages: rows.reverse().map((row) => this.view(row, viewer)), purged: room.purged };
  }

  private react(viewer: Viewer, room: number, seq: number, emoji: Reaction | null): null {
    this.mayWrite(viewer);
    this.visible(viewer, room, seq);
    const reaction = emoji === null ? null : REACTIONS.indexOf(emoji);
    this.tellOf(this.store.together(() => this.store.react(room, seq, viewer.person, reaction)));
    return null;
  }

  private unsend(viewer: Viewer, room: number, seq: number): null {
    const row = this.visible(viewer, room, seq);
    if (row.sender !== viewer.person) throw new Refused("This is not your message.");
    const { row: gone, photos } = this.store.together(() => this.store.unsend(room, seq));
    this.tellOf(gone);
    this.deletePhotos(photos);
    return null;
  }

  private accept(viewer: Viewer, id: number, socket: WebSocket): Room {
    const { room, member } = this.mine(viewer, id);
    if (member.invited) {
      this.store.accept(room, viewer.person);
      this.tellRoom(id, this.roomNews(id), socket);
    }
    return this.roomView(room, viewer);
  }

  private leave(viewer: Viewer, id: number): null {
    const { room } = this.mine(viewer, id);
    if (room.kind === "hall") throw new Refused("Everyone is in the Great Hall. You can mute it.");
    this.takeOut(viewer.person, id);
    this.tellPerson(viewer.person, () => ({ t: "left-room", room: id }));
    return null;
  }

  /** Takes someone out of a conversation or a group, and tells the others. */
  private takeOut(person: number, id: number, by = person) {
    const { photos, row } = this.store.together(() => {
      const room = this.store.room(id);
      const member = this.store.member(id, person);
      this.store.removeMember(id, person);
      const [next] = [...this.store.membersOf(id)].sort((a, b) => a.invited - b.invited);
      if (!room || !member || !next) return { photos: this.store.dropRoom(id) };
      if (room.kind === "direct") return { photos: [] };
      if (room.owner === person) this.store.setOwner(id, next.person);
      // Someone who never said yes was never there for the others.
      if (member.invited) return { photos: [] };
      const event: RoomEvent = by === person ? { kind: "left" } : { kind: "removed", who: person };
      return { photos: [], row: this.addEvent(id, by, event) };
    });
    this.reading.delete(`${id}:${person}`);
    this.deletePhotos(photos);
    if (!this.store.room(id)) return;
    this.tellRoom(id, this.roomNews(id));
    this.tellOf(row);
  }

  private addEvent = (
    room: number,
    sender: number,
    event: RoomEvent,
    id: string = crypto.randomUUID(),
  ) => this.store.addMessage({ room, sender, id, event: JSON.stringify(event) });

  /** Those of a list who can be in a group with someone. */
  private canJoin(viewer: Viewer, people: number[], already: number[] = []): number[] {
    return [...new Set(people)].filter((id) => {
      if (id === viewer.person || already.includes(id)) return false;
      const blocked =
        this.blockedBy(id).has(viewer.person) || this.blockedBy(viewer.person).has(id);
      return !blocked && Boolean(this.store.person(id)?.inside);
    });
  }

  private makeGroup(
    viewer: Viewer,
    command: Extract<Command, { t: "group" }>,
    socket: WebSocket,
  ): Answers["group"] {
    // An app that did not hear our answer asks for the same group again.
    const known = this.store.messageCalled(viewer.person, command.id);
    if (known) return this.roomView(this.mine(viewer, known.room).room, viewer);
    const clean = cleanTitle(command.title);
    const joining = this.canJoin(viewer, command.people);
    if (!joining.length) throw new Refused("Choose at least one person who can join.");
    if (joining.length >= LIMITS.group)
      throw new Refused(`A group has at most ${LIMITS.group} people.`);
    this.mayOpenRoom(viewer);
    const { room, row } = this.store.together(() => {
      const { id } = this.store.makeRoom({ by: viewer.person, title: new Uint8Array() });
      this.store.setTitle(id, this.seal.close(clean, titlePlace(id)));
      this.store.addMember({ room: id, person: viewer.person, invited: false, first: 0 });
      for (const person of joining)
        this.store.addMember({
          room: id,
          person,
          invited: !this.knows(person, viewer.person),
          first: 0,
        });
      const row = this.addEvent(id, viewer.person, { kind: "created" }, command.id);
      this.store.setRead(id, viewer.person, row.seq);
      return { room: this.store.room(id), row };
    });
    if (!room) throw new Error("A group was not kept");
    this.tellRoom(room.id, this.roomNews(room.id), socket);
    this.tellOf(row);
    this.ringAdded(room.id, joining, viewer);
    return this.roomView(room, viewer);
  }

  private add(viewer: Viewer, id: number, people: number[]): null {
    const { room, member } = this.myGroup(viewer, id);
    if (member.invited) throw new Refused("Say yes to the group first.");
    this.mayWrite(viewer);
    const already = this.store.membersOf(id).map(({ person }) => person);
    const joining = this.canJoin(viewer, people, already);
    if (!joining.length) throw new Refused("Choose at least one person who can join.");
    if (already.length + joining.length > LIMITS.group)
      throw new Refused(`A group has at most ${LIMITS.group} people.`);
    const rows = this.store.together(() => {
      for (const person of joining)
        this.store.addMember({
          room: id,
          person,
          invited: !this.knows(person, viewer.person),
          first: room.last,
        });
      return joining.map((who) => this.addEvent(id, viewer.person, { kind: "added", who }));
    });
    this.tellRoom(id, this.roomNews(id));
    for (const row of rows) this.tellOf(row);
    this.ringAdded(id, joining, viewer);
    return null;
  }

  private remove(viewer: Viewer, id: number, who: number): null {
    this.ownGroup(viewer, id);
    if (who === viewer.person) return this.leave(viewer, id);
    if (!this.store.member(id, who)) throw new Refused("They are not in this group.");
    this.takeOut(who, id, viewer.person);
    this.tellPerson(who, () => ({ t: "left-room", room: id }));
    return null;
  }

  private rename(viewer: Viewer, id: number, title: string): null {
    this.ownGroup(viewer, id);
    this.mayWrite(viewer);
    const sealed = this.seal.close(cleanTitle(title), titlePlace(id));
    const row = this.store.together(() => {
      this.store.setTitle(id, sealed);
      return this.addEvent(id, viewer.person, { kind: "renamed" });
    });
    this.tellRoom(id, this.roomNews(id));
    this.tellOf(row);
    return null;
  }

  private setNotify(viewer: Viewer, id: number, to: Notify): null {
    this.mine(viewer, id);
    this.store.setNotify(id, viewer.person, to);
    this.tellPerson(viewer.person, this.roomNews(id));
    return null;
  }

  private block(viewer: Viewer, who: number, on: boolean): null {
    if (who === viewer.person || !this.store.person(who))
      throw new Refused("You cannot block them.");
    this.store.setBlock(viewer.person, who, on);
    this.blocks.delete(viewer.person);
    this.tellPerson(viewer.person, (me) => ({ t: "me", me: this.meView(me) }));
    return null;
  }

  /** Gaia decides this by numbers and by what people tell it. It does not see what someone wrote. */
  private shutOut(viewer: Viewer, who: number, on: boolean): ShutOut[] {
    if (!this.store.person(viewer.person)?.official) throw new Refused("Only Gaia can do this.");
    if (on) {
      const person = this.store.person(who);
      if (!person || person.erased) throw new Refused("They are not in Valhalla any more.");
      if (person.official) throw new Refused("This is an account of Gaia itself.");
      this.store.shutOut(person);
      this.forget(who);
      this.hangUpOn(who, CLOSED.shutOut);
    } else this.store.letIn(who);
    return this.store.allShutOut();
  }

  // Reading, typing, being there

  /** How far someone has read, written down or not. */
  private readBy = ({ room, person, read }: Pick<MemberRow, "room" | "person" | "read">) =>
    Math.max(read, this.reading.get(`${room}:${person}`)?.seq ?? 0);

  private read(seat: Seat, id: number, seq: number, socket: WebSocket): undefined {
    const room = this.store.room(id);
    const member = this.store.member(id, seat.person);
    if (!room || !member) return;
    const upTo = Math.min(seq, room.last);
    if (upTo <= this.readBy(member)) return;
    this.reading.set(`${id}:${seat.person}`, { room: id, person: seat.person, seq: upTo });
    this.writeLater();
    this.tellPerson(seat.person, () => ({ t: "read", room: id, seq: upTo }), socket);
    // In the hall it would be news to everyone about everyone. Covered people did not really read.
    if (id === HALL || member.invited || seat.covered) return;
    for (const { person } of this.store.membersOf(id))
      if (person !== seat.person)
        this.tellPerson(person, () => ({ t: "seen", room: id, seq: upTo }));
  }

  private writeLater() {
    this.writing ??= setTimeout(() => this.writeDown(), WRITE_DELAY);
  }

  private writeDown() {
    clearTimeout(this.writing);
    this.writing = undefined;
    try {
      this.writeReading();
      this.budget.writeDown();
    } catch (error) {
      logFailure("Writing down what was read", error);
    }
  }

  /** Writes down how far everyone has read, or one person. */
  private writeReading(only?: number) {
    for (const [key, { room, person, seq }] of this.reading) {
      if (only !== undefined && person !== only) continue;
      const from = this.store.used;
      this.store.setRead(room, person, seq);
      this.budget.charge(person, from);
      this.reading.delete(key);
    }
  }

  private typing(seat: Seat, id: number): undefined {
    const member = this.store.member(id, seat.person);
    if (!member || member.invited || !this.typings.allows(seat.person)) return;
    const news: News = { t: "typing", room: id, who: seat.person };
    this.tellRoom(id, () => news);
  }

  private setAway(seat: Seat, away: boolean, socket: WebSocket): undefined {
    if (seat.away === away) return;
    const { person } = seat;
    const wasHere = this.isHere(person);
    socket.serializeAttachment({ ...seat, away });
    if (away) this.noticeAbsence(person);
    else if (!wasHere) this.tellEveryone(() => ({ t: "came", who: person }), socket);
  }

  // Reports

  private report(viewer: Viewer, room: number, seq: number): null {
    const row = this.visible(viewer, room, seq);
    if (row.sender === viewer.person) throw new Refused("This is your own message.");
    if (!this.reports.allows(viewer.person))
      throw new Refused("You reported a lot in a short time. Try again later.");
    const now = Date.now();
    const count = this.store.report(room, seq, viewer.person);
    if (count === 1) this.store.openCase(room, seq, now);
    if (count >= REPORTS_TO_HIDE) this.hide(row, now, false);
    this.wakeAt(now);
    return null;
  }

  private hide(row: MessageRow, now: number, counts: boolean) {
    const hidden = this.store.together(() => {
      this.store.strike(row, now, counts);
      if (!counts || this.store.strikesAgainst(row.sender, now - WEEK) < STRIKES_TO_MUTE) return;
      this.store.mute(row.sender, now + WEEK);
      return true;
    });
    if (!row.state) this.tellOf(this.store.together(() => this.store.hide(row.room, row.seq)));
    if (hidden) this.tellPerson(row.sender, (me) => ({ t: "me", me: this.meView(me) }));
  }

  /** Lets the AI look at reported messages. Nobody else reads them. */
  private settleCases = (now: number) =>
    Promise.all(this.store.casesDue(now, CASES_AT_ONCE).map((one) => this.settle(one, now)));

  private async settle({ room, seq, tries }: CaseRow, now: number) {
    const row = this.store.message(room, seq);
    try {
      const verdict = row?.body ? await this.verdictOn(this.bodyOf(row)) : "ok";
      const still = this.store.message(room, seq);
      if (verdict === "bad" && still && still.state !== "unsent") this.hide(still, now, true);
      this.store.closeCase(room, seq);
    } catch (error) {
      logFailure("A report", error);
      if (tries + 1 >= CASE_TRIES) this.store.closeCase(room, seq);
      else this.store.postponeCase(room, seq, now + 5 * MINUTE * 4 ** tries);
    }
  }

  private async verdictOn({ text, photo }: Body) {
    if (text !== undefined && (await this.judge.text(text)) === "bad") return "bad";
    const jpeg = photo ? await this.photos.open(photo.id) : undefined;
    return jpeg ? this.judge.photo(jpeg) : "ok";
  }

  // Photos

  private async takePhoto(request: Request, caller: Caller): Promise<Response> {
    const person = this.store.personWith(caller.account);
    if (!person?.inside) return problem("Open Valhalla first", 403);
    const { id, muted_until: mutedUntil } = person;
    if (mutedUntil > Date.now()) return problem("You cannot send photos for now", 403);
    const theirs = this.uploading.filter((one) => one === id).length;
    if (this.uploading.length >= PHOTOS_AT_ONCE || theirs >= PHOTOS_AT_ONCE_EACH)
      return problem("Many photos are coming in at the moment", 503, 2 * SECOND);
    if (this.store.photoBytes() > MOST_PHOTO_BYTES)
      return problem("Valhalla has no room for more photos at the moment", 507);
    if (this.store.photoBytesOf(id) > MOST_PHOTO_BYTES_EACH)
      return problem("Your photos take up all the room you have. Take some of them back.", 507);
    if (this.budget.isUsedUp(id)) return problem(USED_UP, 429);
    // Those that are refused count too, because the AI looks at each.
    if (!this.uploads.allows(id)) return problem("You sent many photos. Try again later.", 429);
    if (!this.budget.take("photos", id, PHOTOS_A_DAY))
      return problem("You sent many photos today. Try again tomorrow.", 429);
    this.uploading.push(id);
    try {
      return await this.keepPhoto(request, id);
    } finally {
      this.uploading.splice(this.uploading.indexOf(id), 1);
    }
  }

  private async keepPhoto(request: Request, person: number): Promise<Response> {
    const jpeg = await readUpTo(request, LIMITS.photo, UPLOAD_PATIENCE);
    if (jpeg === 413) return problem("This photo is too large", 413);
    if (jpeg === 408) return problem("The photo did not get through in time. Try again.", 408);
    const size = measureJpeg(jpeg);
    if (!size || Math.max(size.width, size.height) > LIMITS.photoSide)
      return problem("This is not a photo that Valhalla can show", 415);
    try {
      if ((await this.judge.photo(jpeg)) === "bad")
        return problem("This photo is not allowed in Valhalla", 422);
    } catch (error) {
      // A photo that nobody looked at could be anything, so without the AI there are none.
      logFailure("A photo", error);
      return problem("Photos are not working at the moment. Try again later.", 503);
    }
    const photo: Photo = { id: crypto.randomUUID(), ...size };
    await this.photos.put(photo.id, jpeg);
    // They may have left while the AI looked at it.
    if (!this.store.person(person)?.inside) {
      this.deletePhotos([photo.id]);
      return problem("Open Valhalla first", 403);
    }
    const from = this.store.used;
    this.store.together(() =>
      this.store.addPhoto({ ...photo, person, bytes: jpeg.length, at: Date.now() }),
    );
    this.charge(person, from);
    return Response.json(photo);
  }

  private deletePhotos(ids: string[]) {
    if (!ids.length) return;
    const gone = this.photos
      .delete(ids)
      .catch((error: unknown) => logFailure("Deleting photos", error));
    this.ctx.waitUntil(gone);
  }

  // Push messages

  private addDevice(seat: Seat, device: PushDevice): null {
    if (seat.covered) throw new Refused("This account gets no notifications.");
    if (!isDevice(device)) throw new Refused("This browser cannot get notifications.");
    const { person, session } = seat;
    this.store.together(() => this.store.addDevice({ ...device, person, session }, MOST_DEVICES));
    return null;
  }

  private removeDevice(endpoint: string): null {
    this.store.removeDevice(endpoint);
    return null;
  }

  /** Finds out whose phone rings for a new message. */
  private ringFor(row: MessageRow, kind: RoomRow["kind"]) {
    const { room, sender: from } = row;
    const loud = new Set(kind === "hall" ? this.store.loudInHall() : this.loudIn(room, kind));
    const answered = row.reply === null ? undefined : this.store.message(room, row.reply)?.sender;
    if (answered !== undefined && answered !== from) {
      const wants = this.store.member(room, answered)?.notify;
      if (wants && wants !== "none") this.ring({ room, person: answered, from, why: "answered" });
      loud.delete(answered);
    }
    loud.delete(from);
    for (const person of loud) this.ring({ room, person, from });
    this.setBell();
  }

  /**
   * Those who did not say yes to a group so far heard that they were added. The rest is for later,
   * or anyone could make their phone ring all day.
   */
  private loudIn = (room: number, kind: RoomRow["kind"]) =>
    this.store
      .membersOf(room)
      .filter(({ notify, invited }) => notify === "all" && !(kind === "group" && invited))
      .map(({ person }) => person);

  private ringAdded(room: number, people: number[], { person: from }: Viewer) {
    for (const person of people) this.ring({ room, person, from, why: "added" });
    this.setBell();
  }

  private ring(ring: Omit<Ring, "due">) {
    if (this.isHere(ring.person) || this.blockedBy(ring.person).has(ring.from)) return;
    const key = `${ring.room}:${ring.person}`;
    const due = Math.max(Date.now(), (this.rang.get(key) ?? 0) + PUSH_GAP);
    this.rings.set(key, { ...ring, due: this.rings.get(key)?.due ?? due });
  }

  /*
   * Rings, and when phones rang last, are only in memory. That is enough, because a timer keeps the
   * hall awake until the last ring is sent and its minute is over, and what a crash loses is one
   * notification. They are sent from the alarm, where the count of calls to the outside starts at
   * zero.
   */
  private setBell() {
    clearTimeout(this.ringing);
    this.ringing = undefined;
    const due = [...this.rings.values()].map((ring) => ring.due);
    const next = due.length ? Math.min(...due) : Math.max(0, ...this.rang.values()) + PUSH_GAP;
    const wait = next - Date.now();
    const ring = () => {
      if (this.rings.size) this.wakeAt(Date.now());
    };
    if (wait > 0) this.ringing = setTimeout(ring, wait);
    else ring();
  }

  private async sendRings(now: number) {
    for (const [key, at] of this.rang) if (at < now - PUSH_GAP) this.rang.delete(key);
    const sending: Promise<void>[] = [];
    for (const [key, ring] of this.rings) {
      if (ring.due > now) continue;
      if (sending.length >= PUSHES_AT_ONCE) break;
      this.rings.delete(key);
      const notice = this.isHere(ring.person) ? undefined : this.noticeFor(ring);
      if (!notice) continue;
      this.rang.set(key, now);
      for (const device of this.store.devicesOf(ring.person))
        sending.push(
          this.push.send(device, notice).then((result) => {
            if (result === "gone") this.store.removeDevice(device.endpoint);
          }),
        );
    }
    await Promise.all(sending);
  }

  /** What a phone shows about a room. It says who wrote, never what. */
  private noticeFor({ room: id, person, from, why }: Ring): Notice | undefined {
    this.writeReading(person);
    const room = this.store.room(id);
    const member = this.store.member(id, person);
    const reader = this.store.person(person);
    if (!room || !member || !reader?.inside || this.isCovered(reader)) return;
    const unread = room.last - member.read;
    if (unread <= 0) return;
    const who = nameOf(this.store.person(from));
    const about = { answered: `${who} answered you`, added: `${who} added you` };
    const words = {
      hall: { title: "Great Hall", body: why ? about[why] : newMessages(unread) },
      direct: {
        title: who,
        body: member.invited
          ? "Wants to write to you"
          : unread === 1
            ? "Sent you a message"
            : newMessages(unread),
      },
      group: {
        title: (room.title && this.tryToOpen(room.title, titlePlace(id))) || "A group",
        body: why ? about[why] : newMessages(unread),
      },
    };
    return {
      ...words[room.kind],
      navigate: `${this.env.PREVIEW_ORIGIN ?? this.env.APP_URL}/chat/${id}`,
      tag: `room-${id}`,
      badge: this.store.unreadBy(person),
      urgent: room.kind === "direct",
    };
  }

  // Time passes

  /** Sets the alarm. On a day whose rows are used up that fails, and whoever comes next tries again. */
  private wakeAt(time: number) {
    this.ctx.storage.setAlarm(time).catch((error: unknown) => logFailure("An alarm", error));
  }

  override async alarm() {
    const now = Date.now();
    await this.sendRings(now);
    await this.settleCases(now);
    const more = this.store.recall("day") === today() ? false : this.startDay(now);
    const next = more ? now : Math.min(midnight(), this.store.nextCase() ?? Infinity);
    await this.ctx.storage.setAlarm(Math.max(now + SECOND, next));
    this.setBell();
  }

  /** Once a day, in several goes when there is a lot: deletes what is old. */
  private startDay(now: number): boolean {
    const keepFrom = now - KEEP_DAYS * DAY;
    const { photos, more } = this.store.together(() => this.store.purge(keepFrom, 2_000));
    this.deletePhotos(photos);
    if (more) return true;
    this.deletePhotos(this.store.together(() => this.store.dropUnusedPhotos(now - DAY)));
    this.store.forgetStrikes(now - WEEK);
    this.store.forgetDevices(now - 60 * DAY);
    this.store.loseTrack(keepFrom);
    const gone = this.store.longGone(keepFrom, 20);
    for (const person of gone) this.forget(person);
    if (gone.length) return true;
    this.store.startDay();
    this.store.keep("day", today());
    return false;
  }

  /** Someone leaves for good, with everything they wrote. */
  private forget(person: number) {
    for (const { id } of this.store.roomsOf(person)) if (id !== HALL) this.takeOut(person, id);
    const { row, photos } = this.store.together(() => this.store.erase(person));
    this.blocks.delete(person);
    this.deletePhotos(photos);
    if (row) this.tellEveryone(this.personNews(row));
  }
}

const isOpen = (socket: WebSocket) => socket.readyState === WebSocket.OPEN;
const isPresent = (socket: WebSocket) => !seatOf(socket).away;

/** Others' names are words too, so covered viewers do not get them. */
function personView(person: PersonRow, viewer: Viewer): Person {
  return {
    id: person.id,
    god: person.god,
    element: person.element,
    image: person.image,
    name: viewer.covered && person.id !== viewer.person ? null : person.name,
    gods: JSON.parse(person.gods) as Person["gods"],
    held: person.held,
    official: Boolean(person.official),
    inside: Boolean(person.inside),
    ...(person.erased ? { erased: true } : {}),
    ...(person.erased_at ? { erasedAt: person.erased_at } : {}),
  };
}
