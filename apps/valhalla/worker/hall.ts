import type { Buffer } from "node:buffer";
import { DurableObject } from "cloudflare:workers";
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
  type Visitor,
} from "@gaiaprotocol/valhalla/visitor";
import type { Env } from "./env.ts";
import { judgeWith } from "./judge.ts";
import { Pace } from "./pace.ts";
import { numberOf, parseCommand } from "./parse.ts";
import { measureJpeg } from "./picture.ts";
import { isDevice, type Notice, Push } from "./push.ts";
import { Seal } from "./seal.ts";
import {
  bothIn,
  type Listener,
  type MemberRow,
  type MessageRow,
  pairOf,
  type PersonRow,
  type RoomRow,
  Store,
} from "./store.ts";
import { cleanText, cleanTitle, linesOf, Refused } from "./words.ts";

const APP = "https://valhalla.gaia.cc";

const SECOND = 1_000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The app says "ping" every 30 seconds. One that says nothing for this long has lost its connection. */
const SILENCE = 100 * SECOND;
/** Reading is written down this much later, once for all that was read in between. */
const READ_DELAY = 20 * SECOND;
/** A room makes someone's phone ring at most this often. */
const PUSH_GAP = MINUTE;
/** A Worker may call out 50 times per event. The rest waits for the next one. */
const PUSHES_AT_ONCE = 40;
const CASES_AT_ONCE = 5;
const CASE_TRIES = 6;

const MOST_SOCKETS = 8;
const MOST_DEVICES = 8;
/** What an app that comes for the first time gets of every room. The rest comes when it scrolls. */
const FIRST_PAGE = 20;
const NEW_ROOMS_A_DAY = 30;
const PHOTOS_AN_HOUR = 30;
/** R2 stores 10 GB for free. */
const MOST_PHOTO_BYTES = 9_000_000_000;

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
const photoPlace = (id: string) => `photo:${id}`;
const nameOf = (person: PersonRow | undefined) =>
  person?.name ? `${person.name}.gaia` : `God #${person?.god ?? "?"}`;
const newMessages = (count: number) => (count === 1 ? "1 new message" : `${count} new messages`);
const today = () => new Date().toISOString().slice(0, 10);
/** When the day ends. */
const midnight = () => Date.parse(today()) + DAY;
const problem = (error: string, status: number) => Response.json({ error }, { status });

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
 * or the names of their groups. `view`, `personView`, `roomView` and `showPhoto` see to that, and
 * nothing that people wrote leaves the hall in any other way, except in push messages, which
 * covered people do not get, and to the AI, one reported message or new photo at a time.
 */
export class Hall extends DurableObject<Env> implements Doorkeeper {
  private readonly store: Store;
  private readonly seal: Seal;
  private readonly push: Push;
  /** Tests put another one here. */
  judge = judgeWith(this.env.AI);

  // What one person can ask for. Nobody taps this fast for long, and everything that the hall reads
  // and writes comes out of what the Workers Free plan has for a day.
  private readonly frames = new Pace(120, SECOND);
  private readonly messages = new Pace(10, 1.5 * SECOND);
  private readonly pages = new Pace(40, 3 * SECOND);
  private readonly typings = new Pace(2, 2 * SECOND);
  private readonly reports = new Pace(10, 10 * MINUTE);
  private readonly uploads = new Pace(PHOTOS_AN_HOUR, HOUR / PHOTOS_AN_HOUR);
  private readonly newRooms = new Pace(NEW_ROOMS_A_DAY, DAY / NEW_ROOMS_A_DAY);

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
    this.seal = new Seal(env.MESSAGE_KEY);
    this.push = new Push(env.PUSH_KEY, APP);
    this.store = new Store(ctx.storage);
    if (this.store.recall("day") === undefined) {
      this.store.keep("day", today());
      void ctx.storage.setAlarm(midnight());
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
    const photo = /^\/valhalla\/photos\/([\w-]+)$/.exec(pathname)?.[1];
    if (photo && request.method === "GET") return this.showPhoto(photo, callerOf(request));
    return problem("Not found", 404);
  }

  private enter(visitor: Visitor, since: number): Response {
    if (this.store.isShutOut(visitor.account)) return turnAway(CLOSED.shutOut);
    const now = Date.now();
    this.sweep(now);
    const { person, changed } = this.store.arrive(visitor, now);
    const { id } = person;
    const covered = Boolean(person.covered);
    const before = this.socketsOf(id);
    // An account that is covered from now on is covered on its other devices too.
    if (covered) {
      for (const socket of before)
        if (!seatOf(socket).covered) this.hangUp(socket, CLOSED.startAgain);
      this.store.removeDevicesOf(id);
    }
    for (const socket of before.slice(0, 1 - MOST_SOCKETS)) this.hangUp(socket, CLOSED.tooMany);
    const wasHere = this.isHere(id);

    const { 0: theirs, 1: ours } = new WebSocketPair();
    this.ctx.acceptWebSocket(ours, [tagOf(id)]);
    const seat: Seat = { person: id, covered, session: visitor.session, away: false, since: now };
    ours.serializeAttachment(seat);
    send(ours, this.welcome(seat, since));
    if (changed) this.tellEveryone(this.personNews(person), ours);
    if (!wasHere) this.tellEveryone(() => ({ t: "came", who: id }), ours);
    // In case the alarm of midnight failed.
    if (this.store.recall("day") !== today()) void this.ctx.storage.setAlarm(now);
    return new Response(null, { status: 101, webSocket: theirs });
  }

  private welcome(viewer: Viewer, since: number): Welcome {
    this.writeReading();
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

  async keepOnly(accounts: string[], madeAt: number) {
    // Nobody at all would mean that something went wrong with the list.
    if (!accounts.length) return;
    for (const person of this.store.keepOnly(accounts, madeAt - 15 * MINUTE)) {
      this.hangUpOn(person.id, CLOSED.noGod);
      this.store.removeDevicesOf(person.id);
      this.tellEveryone(this.personNews(person));
    }
  }

  async signOut(account: string, session?: string) {
    const person = this.store.personWith(account);
    if (!person) return;
    this.store.removeDevicesOf(person.id, session);
    for (const socket of this.socketsOf(person.id))
      if (session === undefined || seatOf(socket).session === session)
        this.hangUp(socket, CLOSED.signedOut);
  }

  async erase(account: string) {
    const person = this.store.personWith(account);
    if (!person) return;
    this.forget(person.id);
    this.hangUpOn(person.id, CLOSED.erased);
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
    this.writeReading();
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
    const seat = seatOf(socket);
    const now = Date.now();
    if (!this.frames.allows(seat.person, now)) return this.hangUp(socket, CLOSED.tooFast);
    this.heardAt.set(socket, now);
    this.sweep(now);
    const command = parseCommand(frame);
    const n = command ? ("n" in command ? command.n : undefined) : numberOf(frame);
    const answer = (result: Result) => {
      if (n !== undefined) send(socket, { t: "answer", n, ...result });
    };
    try {
      if (!command) throw new Refused("Your app is out of date. Close it and open it again.");
      answer({ ok: true, value: this.carryOut(command, seat, socket) ?? null });
    } catch (error) {
      if (!(error instanceof Refused)) logFailure(command?.t ?? "unknown command", error);
      answer({
        ok: false,
        error: error instanceof Refused ? error.message : "Something went wrong. Try again.",
      });
    }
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
        return this.makeGroup(seat, command.title, command.people, socket);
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

  private roomView(room: RoomRow, viewer: Viewer, members = this.membersOf(room.id)): Room {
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
      read: me?.read ?? room.last,
      seen: Math.max(
        first,
        ...others.filter(({ invited, covered }) => !invited && !covered).map(({ read }) => read),
      ),
      purged: room.purged,
      notify: me?.notify ?? "all",
    };
  }

  /** Who is in a room. The hall names nobody, because everyone is in it. */
  private membersOf(room: number): Listener[] {
    this.writeReading();
    return room === HALL ? [] : this.store.membersOf(room);
  }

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
    const members = this.membersOf(id);
    return (viewer) => ({ t: "room", room: this.roomView(room, viewer, members) });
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
    if (viewer.covered || me.covered || me.official)
      throw new Refused("Private chats are closed for this account.");
    if (other.covered || other.official)
      throw new Refused("This account does not take private messages.");
    if (!other.inside) throw new Refused("They are not in Valhalla any more.");
    if (this.blockedBy(me.id).has(other.id)) throw new Refused("You blocked them.");
    if (this.blockedBy(other.id).has(me.id)) throw new Refused("You cannot write to them.");
  }

  /** Whether someone has said yes to the other one, in a conversation of the two. */
  private knows(person: number, other: number): boolean {
    const room = this.store.roomOfPair(pairOf(person, other));
    if (!room) return false;
    const member = this.store.member(room.id, person);
    return member ? !member.invited : this.store.countBy(room.id, person, 1) > 0;
  }

  private mayOpenRoom(viewer: Viewer) {
    this.mayWrite(viewer);
    if (!this.newRooms.allows(viewer.person))
      throw new Refused("You started many chats today. Try again tomorrow.");
  }

  private mayWrite(viewer: Viewer) {
    const until = this.store.person(viewer.person)?.muted_until ?? 0;
    if (until > Date.now())
      throw new Refused("You cannot write for now, because several of your messages were hidden.");
  }

  /** Makes sure that both are in their conversation. Answers those to whom it is new. */
  private bringTogether(room: RoomRow, viewer: Viewer, other: PersonRow): number[] {
    const fresh: number[] = [];
    const mine = this.store.member(room.id, viewer.person);
    if (!mine) {
      const member = { room: room.id, person: viewer.person, invited: false, first: room.last };
      this.store.addMember(member);
      fresh.push(viewer.person);
    } else if (mine.invited) {
      // Whoever answers has said yes.
      this.store.accept(room.id, viewer.person);
      fresh.push(viewer.person);
    }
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
      const room = this.store.room(known.room);
      return {
        message: this.view(known, viewer),
        ...(room ? { room: this.roomView(room, viewer) } : {}),
      };
    }
    this.mayWrite(viewer);
    if (!this.messages.allows(viewer.person)) throw new Refused("Slow down a little.");
    const body = this.bodyFrom(draft, viewer);

    const { row, fresh } = this.store.together(() => {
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
      return { row, fresh };
    });

    if (fresh.length) {
      const news = this.roomNews(row.room);
      for (const person of fresh) this.tellPerson(person, news, socket);
    }
    this.tellOf(row, socket);
    this.ringFor(row);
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
    this.store.accept(id, viewer.person);
    return { room, fresh: [viewer.person] };
  }

  private history(viewer: Viewer, id: number, before?: number): Answers["history"] {
    if (!this.pages.allows(viewer.person)) throw new Refused("Slow down a little.");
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
    const { room } = this.mine(viewer, id);
    this.store.accept(id, viewer.person);
    this.tellRoom(id, this.roomNews(id), socket);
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

  private addEvent = (room: number, sender: number, event: RoomEvent) =>
    this.store.addMessage({ room, sender, id: crypto.randomUUID(), event: JSON.stringify(event) });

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
    title: string,
    people: number[],
    socket: WebSocket,
  ): Answers["group"] {
    const clean = cleanTitle(title);
    const joining = this.canJoin(viewer, people);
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
      const row = this.addEvent(id, viewer.person, { kind: "created" });
      this.store.setRead(id, viewer.person, row.seq);
      return { room: this.store.room(id), row };
    });
    if (!room) throw new Error("A group was not kept");
    this.tellRoom(room.id, this.roomNews(room.id), socket);
    this.tellOf(row);
    for (const person of joining)
      this.ring({ room: room.id, person, from: row.sender, why: "added" });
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
    for (const person of joining)
      this.ring({ room: id, person, from: viewer.person, why: "added" });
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
      if (!person?.account) throw new Refused("They are not in Valhalla any more.");
      if (person.official) throw new Refused("This is an account of Gaia itself.");
      this.store.shutOut(person);
      this.forget(who);
      this.hangUpOn(who, CLOSED.shutOut);
    } else this.store.letIn(who);
    return this.store.allShutOut();
  }

  // Reading, typing, being there

  private read(seat: Seat, id: number, seq: number, socket: WebSocket): undefined {
    const room = this.store.room(id);
    const member = this.store.member(id, seat.person);
    if (!room || !member) return;
    const key = `${id}:${seat.person}`;
    const upTo = Math.min(seq, room.last);
    if (upTo <= Math.max(member.read, this.reading.get(key)?.seq ?? 0)) return;
    this.reading.set(key, { room: id, person: seat.person, seq: upTo });
    this.writing ??= setTimeout(() => this.writeReading(), READ_DELAY);
    this.tellPerson(seat.person, () => ({ t: "read", room: id, seq: upTo }), socket);
    // In the hall it would be news to everyone about everyone. Covered people did not really read.
    if (id === HALL || member.invited || seat.covered) return;
    for (const { person } of this.store.membersOf(id))
      if (person !== seat.person)
        this.tellPerson(person, () => ({ t: "seen", room: id, seq: upTo }));
  }

  private writeReading() {
    clearTimeout(this.writing);
    this.writing = undefined;
    for (const { room, person, seq } of this.reading.values())
      this.store.setRead(room, person, seq);
    this.reading.clear();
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
    void this.ctx.storage.setAlarm(now);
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
  private async settleCases(now: number) {
    for (const { room, seq, tries } of this.store.casesDue(now, CASES_AT_ONCE)) {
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
  }

  private async verdictOn({ text, photo }: Body) {
    if (text !== undefined && (await this.judge.text(text)) === "bad") return "bad";
    const jpeg = photo ? await this.openPhoto(photo.id) : undefined;
    return jpeg ? this.judge.photo(jpeg) : "ok";
  }

  // Photos

  private async takePhoto(request: Request, caller: Caller): Promise<Response> {
    const person = this.store.personWith(caller.account);
    if (!person?.inside) return problem("Open Valhalla first", 403);
    const now = Date.now();
    if (person.muted_until > now) return problem("You cannot send photos for now", 403);
    // Those that were refused count too, because the AI looks at each.
    if (
      this.store.photosBy(person.id, now - HOUR) >= PHOTOS_AN_HOUR ||
      !this.uploads.allows(person.id, now)
    )
      return problem("You sent many photos. Try again in an hour.", 429);
    if (this.store.photoBytes() > MOST_PHOTO_BYTES)
      return problem("Valhalla has no room for more photos at the moment", 507);
    const jpeg = await readUpTo(request, LIMITS.photo);
    if (!jpeg) return problem("This photo is too large", 413);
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
    const { id } = photo;
    await this.env.PHOTOS.put(id, this.seal.close(jpeg, photoPlace(id)));
    this.store.together(() =>
      this.store.addPhoto({ ...photo, person: person.id, bytes: jpeg.length, at: now }),
    );
    return Response.json(photo);
  }

  private async openPhoto(id: string): Promise<Buffer<ArrayBuffer> | undefined> {
    const object = await this.env.PHOTOS.get(id);
    return object ? this.seal.open(await object.arrayBuffer(), photoPlace(id)) : undefined;
  }

  private async showPhoto(id: string, caller: Caller): Promise<Response> {
    const notThere = () => problem("This photo is not there any more", 404);
    const person = this.store.personWith(caller.account);
    const photo = this.store.photo(id);
    if (!person?.inside || !photo) return notThere();
    const viewer = { person: person.id, covered: caller.covered || Boolean(person.covered) };
    if (photo.room === null || photo.seq === null) {
      if (photo.person !== viewer.person) return notThere();
    } else {
      try {
        this.visible(viewer, photo.room, photo.seq);
      } catch {
        return notThere();
      }
    }
    const jpeg = await this.openPhoto(id);
    if (!jpeg) return notThere();
    return new Response(jpeg, {
      headers: { "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff" },
    });
  }

  private deletePhotos(ids: string[]) {
    if (!ids.length) return;
    const gone = this.env.PHOTOS.delete(ids).catch((error: unknown) =>
      logFailure("Deleting photos", error),
    );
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
  private ringFor(row: MessageRow) {
    const { room, sender: from } = row;
    const loud = new Set(this.store.loudMembersOf(room));
    const answered = row.reply === null ? undefined : this.store.message(room, row.reply)?.sender;
    if (answered !== undefined && answered !== from) {
      const wants = this.store.member(room, answered)?.notify;
      if (wants && wants !== "none") this.ring({ room, person: answered, from, why: "answered" });
      loud.delete(answered);
    }
    loud.delete(from);
    for (const person of loud) this.ring({ room, person, from });
  }

  private ring(ring: Omit<Ring, "due">) {
    if (this.isHere(ring.person) || this.blockedBy(ring.person).has(ring.from)) return;
    const key = `${ring.room}:${ring.person}`;
    const due = Math.max(Date.now(), (this.rang.get(key) ?? 0) + PUSH_GAP);
    this.rings.set(key, { ...ring, due: this.rings.get(key)?.due ?? due });
    this.setBell();
  }

  /*
   * Rings are only in memory. That is enough, because a timer keeps the hall awake until the last
   * one is due, and what a crash loses is one notification. They are sent from the alarm, where
   * the count of calls to the outside starts at zero.
   */
  private setBell() {
    clearTimeout(this.ringing);
    this.ringing = undefined;
    if (!this.rings.size) return;
    const wait = Math.min(...[...this.rings.values()].map(({ due }) => due)) - Date.now();
    if (wait <= 0) void this.ctx.storage.setAlarm(Date.now());
    else
      this.ringing = setTimeout(() => {
        void this.ctx.storage.setAlarm(Date.now());
      }, wait);
  }

  private async sendRings(now: number) {
    this.writeReading();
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
    const room = this.store.room(id);
    const member = this.store.member(id, person);
    const reader = this.store.person(person);
    if (!room || !member || !reader?.inside || reader.covered) return;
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
      navigate: `${APP}/chat/${id}`,
      tag: `room-${id}`,
      badge: this.store.unreadBy(person),
      urgent: room.kind === "direct",
    };
  }

  // Time passes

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
    this.blocks.clear();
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
    ...(person.account === null ? { erased: true } : {}),
  };
}

/** The body of a request, or undefined when it is larger than allowed. */
async function readUpTo(request: Request, most: number): Promise<Uint8Array | undefined> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.length;
    if (size > most) return;
    chunks.push(chunk);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    all.set(chunk, at);
    at += chunk.length;
  }
  return all;
}
