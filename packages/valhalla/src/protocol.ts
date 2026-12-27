/*
 * What the app and the server say to each other over the socket, as JSON. The app sends
 * commands, and the server answers each one that has a number. Everything else the server
 * sends is news.
 */

/** The room that everyone is in. */
export const HALL = 1;

export const LIMITS = {
  /** Characters in a message. */
  text: 2_000,
  /** Characters in the name of a group. */
  title: 40,
  /** People in a group, whoever made it included. */
  group: 100,
  /** Messages in one page of history. */
  page: 50,
  /** Bytes of a photo, which is always a JPEG. The app makes photos smaller before it sends them. */
  photo: 1_500_000,
  /** Pixels on the longer side of a photo. */
  photoSide: 1_600,
  /** Messages to someone who has not accepted you yet. */
  unanswered: 3,
} as const;

/**
 * One sign-in covers all of our apps, and none of them can read its cookie. This is the name of a
 * cookie that they can read. It says which sign-in this browser has, and whether Valhalla covers
 * what others write there. It changes when either of them does, so an app that keeps something on
 * the device can tell whether that still belongs to whoever opens it. It gives nobody anything.
 */
export const MARK = "gaia_seat";
export const markOf = (session: string, covered: boolean) =>
  covered ? `${session}-covered` : session;

/** How long the server keeps a message. The phones of the people in the room keep it longer. */
export const KEEP_DAYS = 90;

/** What people can answer a message with. The server stores the position, so only add at the end. */
export const REACTIONS = ["❤️", "👍", "😂", "😍", "🔥", "👏", "😮", "😢"] as const;
export type Reaction = (typeof REACTIONS)[number];

export interface GodCard {
  id: number;
  /** The address of its thumbnail. */
  image: string;
}

/** Someone with a seat in Valhalla. */
export interface Person {
  id: number;
  /** The god they show as their face. */
  god: number;
  image: string;
  element: string;
  /** Their .gaia name without the ending. Null when they have none, or when it is covered. */
  name: string | null;
  /** Some gods in the same wallet, and how many it holds. */
  gods: GodCard[];
  held: number;
  /** An account of Gaia itself. */
  official: boolean;
  /** Whether they have a seat now: they hold a god, and did not erase themselves. */
  inside: boolean;
  /** They took back everything and left. */
  erased?: true;
  /**
   * When they last took back everything they had written, in milliseconds. Apps that still have
   * some of it delete it. They may have come back since.
   */
  erasedAt?: number;
}

export type Notify = "all" | "replies" | "none";
export const NOTIFY: readonly Notify[] = ["all", "replies", "none"];

export interface Room {
  id: number;
  kind: "hall" | "direct" | "group";
  /** Of groups. Null for other rooms, and when it is covered. */
  title: string | null;
  /**
   * Everyone in it, you included. Empty for the hall, where everyone is. A conversation has both,
   * even after one of them closed it.
   */
  people: number[];
  /** Who can rename a group and take people out of it. */
  owner: number | null;
  /** Someone you did not know wrote to you or added you. It waits for your yes. */
  invited: boolean;
  /** Of conversations: the other one has not said yes to you so far. */
  waiting: boolean;
  /** You see what came after this message. */
  first: number;
  last: number;
  /** The last message you have read. */
  read: number;
  /** The last message that someone else in it has read. Always 0 for the hall. */
  seen: number;
  /** The server has nothing up to and including this one any more. */
  purged: number;
  notify: Notify;
}

export interface Photo {
  id: string;
  width: number;
  height: number;
}

export type RoomEvent =
  | { kind: "created" | "left" | "renamed" }
  | { kind: "added" | "removed"; who: number };

export interface ReactionCount {
  emoji: Reaction;
  count: number;
  mine: boolean;
}

export interface Message {
  room: number;
  /** Its place in the room. The first one is 1, and none is ever left out. */
  seq: number;
  from: number;
  /** When the server got it, in milliseconds. */
  at: number;
  text?: string;
  photo?: Photo;
  /** Someone shows a god. */
  god?: number;
  /** The message that this one answers. */
  reply?: number;
  /** Something that happened in a group, in place of words. */
  event?: RoomEvent;
  reactions?: ReactionCount[];
  /** Why there is nothing to read. */
  gone?: "unsent" | "hidden" | "blocked";
  /** The words of someone else, which this account does not get. Only how long they are. */
  covered?: { lines: number };
  /** The name that its sender's app gave it. Only the sender gets it. */
  id?: string;
}

export interface Me {
  id: number;
  /** What others write is not sent to this account or this device. */
  covered: boolean;
  /** Cannot write until then, in milliseconds. 0 when they can. */
  mutedUntil: number;
  blocked: number[];
  /** The key that push messages are signed with, for the browser to subscribe with. */
  pushKey: string;
}

/** Someone whom Gaia shut out. */
export interface ShutOut {
  /** The number they had as a person. */
  id: number;
  /** The god that was their face. */
  god: number;
  at: number;
}

/** Numbers for Gaia's own accounts, which never see words. */
export interface Stats {
  messagesToday: number;
  hiddenToday: number;
  people: number;
  /** The newest first. */
  shutOut: ShutOut[];
}

export interface Welcome {
  t: "welcome";
  /** Which hall this is. If it is not the one your app remembers, forget all that it has. */
  hall: string;
  /** Send it back when you connect again, to get only what changed since. */
  rev: number;
  /** What the cookie MARK says for as long as this sign-in lasts and gets the same. */
  mark: string;
  me: Me;
  people: Person[];
  /** All of your rooms. */
  rooms: Room[];
  /** What changed in them, oldest first. */
  messages: Message[];
  /** Rooms in which more has changed than the messages above say. */
  behind: number[];
  /** Who is in Valhalla at the moment. */
  here: number[];
  stats?: Stats;
}

export type News =
  | Welcome
  /** A message that is new or has changed. */
  | { t: "message"; rev: number; message: Message }
  /** A room that is new to you or has changed. */
  | { t: "room"; room: Room }
  | { t: "left-room"; room: number }
  | { t: "person"; rev: number; person: Person }
  | { t: "came" | "went"; who: number }
  | { t: "typing"; room: number; who: number }
  /** Someone else has read up to here. */
  | { t: "seen"; room: number; seq: number }
  /** You have read up to here, on another device. */
  | { t: "read"; room: number; seq: number }
  | { t: "me"; me: Me };

export interface Page {
  messages: Message[];
  purged: number;
}

/** What each command that gets an answer is answered with. */
export interface Answers {
  /** With the room, if it is new to you. */
  send: { message: Message; room?: Room };
  history: Page;
  react: null;
  unsend: null;
  report: null;
  accept: Room;
  leave: null;
  group: Room;
  add: null;
  remove: null;
  rename: null;
  notify: null;
  block: null;
  "shut-out": ShutOut[];
  push: null;
  unpush: null;
}

export type Result =
  | { ok: true; value: Answers[keyof Answers] }
  /** With `wait` it only came too soon: the same works after so many milliseconds. */
  | { ok: false; error: string; wait?: number };
export type Answer = { t: "answer"; n: number } & Result;

export interface PushDevice {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface Draft {
  /** A name for the message that nothing else has, so that sending it twice makes one. */
  id: string;
  text?: string;
  photo?: string;
  god?: number;
  reply?: number;
}

/** Commands that get an answer, each under the name it has in Answers. */
export interface Asks {
  /** To a room, or to someone you have no room with yet. */
  send: { room: number; draft: Draft } | { to: number; draft: Draft };
  /** What came before this message, or the newest messages without one. */
  history: { room: number; before?: number };
  react: { room: number; seq: number; emoji: Reaction | null };
  unsend: { room: number; seq: number };
  report: { room: number; seq: number };
  accept: { room: number };
  /** Leaves a group, or closes a conversation until something new comes. */
  leave: { room: number };
  /** The id is a name like that of a message: asking twice makes one group. */
  group: { id: string; title: string; people: number[] };
  add: { room: number; people: number[] };
  remove: { room: number; who: number };
  rename: { room: number; title: string };
  notify: { room: number; to: Notify };
  block: { who: number; on: boolean };
  /**
   * For accounts of Gaia itself: deletes everything someone wrote and keeps their account out, or
   * lets it come in again.
   */
  "shut-out": { who: number; on: boolean };
  push: { device: PushDevice };
  unpush: { endpoint: string };
}

export type Command =
  | { [T in keyof Asks]: { t: T; n: number } & Asks[T] }[keyof Asks]
  | { t: "read"; room: number; seq: number }
  | { t: "typing"; room: number }
  /** The app went to the background or came back. Someone who is away gets push messages. */
  | { t: "away"; on: boolean };

/** Why the server closed the socket. Other codes mean that the connection broke. */
export const CLOSED = {
  /** Too many commands at once. */
  tooFast: 4_290,
  /** They used up what one person has for a day. */
  usedUp: 4_429,
  /** Nothing was heard from the app for too long. */
  silent: 4_408,
  /** Valhalla is open on too many devices, and this was the oldest one. */
  tooMany: 4_409,
  /** What this account gets has changed. The app has to forget what it has and connect again. */
  startAgain: 4_205,
  signedOut: 4_401,
  /** None of their wallets holds a god. */
  noGod: 4_403,
  /** Ethereum says that they hold a god, but our own list does not have it so far. */
  godOnItsWay: 4_404,
  /** They erased themselves. */
  erased: 4_410,
  /** Gaia shut them out. */
  shutOut: 4_423,
  /** Ethereum did not answer, or Valhalla is not set up. */
  notNow: 4_503,
} as const;
