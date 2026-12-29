import type {
  AlertOf,
  AlertsWanted,
  Audience,
  Claim,
  ClaimReason,
  Draft,
  EntryOf,
  Feed,
  Mark,
  Numbers,
  PageOf,
  PostOf,
  ReportReason,
  Shelf,
  Trend,
} from "./protocol.ts";

/*
 * What gaia-api and the server of Personas say to each other. gaia-api knows accounts, wallets,
 * names and gods, and the server knows posts. Neither tells the other more than it needs: the
 * server gets no addresses and no names, and gaia-api keeps nothing that people write.
 */

/** Someone, before gaia-api puts a face on them. Their account is null once they are forgotten. */
export interface Ref {
  id: number;
  account: string | null;
}
export type BarePost = PostOf<Ref, number>;
export type BareEntry = EntryOf<Ref, number>;
export type BareAlert = AlertOf<Ref, number>;

/** Whoever looks. gaia-api checked all of it, and nobody else can say it. */
export interface Viewer {
  /** The id of their account, or null when nobody is signed in. */
  account: string | null;
  /** Gets nothing that others write: they run Gaia, or someone who does was signed in there. */
  covered: boolean;
  /**
   * Nobody can come in at the moment but the people who run Gaia. Until the first other one does,
   * everything here is their own, and it covers nothing.
   */
  rehearsal: boolean;
  /** They hold a god, or borrow one. When reading is off, nobody else can read. */
  inside: boolean;
}

/** Someone who does something. They hold a god, or borrow one. */
export interface Actor extends Viewer {
  account: string;
  /**
   * All of their wallets, hashed. Whoever comes back with one of them under another account is
   * still who they were.
   */
  wallets: string[];
  /** Their face. */
  god: { id: number; image: string };
  /** An account of Gaia itself. */
  official: boolean;
}

/** Why something did not work, in words for the person, and the status to answer with. */
export interface Refusal {
  ok: false;
  error: string;
  status: 400 | 403 | 404 | 409 | 413 | 415 | 422 | 429 | 503 | 507;
  /** It only came too soon, by so many milliseconds. */
  wait?: number;
}
/**
 * With every answer comes whether whoever asked is covered. The server also remembers those whom
 * gaia-api does not know as such any more, and gaia-api must not add the names of others for them.
 */
export type Answer<T> = { ok: true; value: T; covered: boolean } | Refusal;

export interface BareConversation {
  above: BarePost[];
  post: BarePost;
  below: PageOf<BareEntry>;
  follows: boolean;
}

export type Circle = "following" | "followers";
/** What Gaia can turn off: reading for those who hold no god, and new posts. */
export type Switch = "reading" | "writing";

/** What the server knows about someone. Their id is 0 when they never did anything here. */
export interface Dossier {
  ref: Ref;
  about: string | null;
  aboutLength?: number;
  since: number | null;
  following: number;
  followers: number;
  posts: number;
  laurels: number;
  yours: { follows: boolean; blocked: boolean };
  isYou: boolean;
}

/** How things stand for whoever opens the app. */
export interface Standing {
  reading: boolean;
  writing: boolean;
  /** Whether the server covers what others write for them, whatever gaia-api thinks. */
  covered: boolean;
  you?: {
    id: number;
    about: string;
    audience: Audience;
    alerts: number;
    mutedUntil: number;
    photosFrom: number | null;
    shutOut: boolean;
  };
}

/** What gaia-api knows about everyone at once. */
export interface Census {
  /** When it was put together, in milliseconds. */
  madeAt: number;
  /** The accounts of those who run Gaia. */
  ours: string[];
  /** The sign-ins that have not ended. */
  sessions: string[];
  rehearsal: boolean;
}

/**
 * Everything that gaia-api can ask for. What a viewer may not see is not in any answer: the server
 * decides that, and gaia-api only adds faces and names.
 */
export interface Backstage {
  standing(viewer: Viewer): Promise<Answer<Standing>>;
  timeline(viewer: Viewer, feed: Feed, after: string | null): Promise<Answer<PageOf<BareEntry>>>;
  conversation(
    viewer: Viewer,
    code: string,
    after: string | null,
  ): Promise<Answer<BareConversation>>;
  tagged(viewer: Viewer, tag: string, after: string | null): Promise<Answer<PageOf<BareEntry>>>;
  trends(viewer: Viewer): Promise<Answer<Trend[]>>;
  bookmarks(viewer: Viewer, after: string | null): Promise<Answer<PageOf<BareEntry>>>;
  dossier(viewer: Viewer, account: string): Promise<Answer<Dossier>>;
  shelf(
    viewer: Viewer,
    account: string,
    shelf: Shelf,
    after: string | null,
  ): Promise<Answer<PageOf<BareEntry>>>;
  /** Those whom someone follows, or who follow them. */
  circle(
    viewer: Viewer,
    account: string,
    which: Circle,
    after: string | null,
  ): Promise<Answer<PageOf<Ref>>>;
  /** Some whom people like, without those the viewer follows already. */
  suggestions(viewer: Viewer): Promise<Answer<Ref[]>>;
  blocked(viewer: Viewer): Promise<Answer<Ref[]>>;
  /** All of them, or only those where someone said something to them. */
  alerts(
    viewer: Viewer,
    which: AlertsWanted,
    after: string | null,
  ): Promise<Answer<PageOf<BareAlert>>>;

  /** `names` are the accounts of those whom the post calls by name. */
  write(actor: Actor, draft: Draft, names: string[]): Promise<Answer<BarePost>>;
  mark(actor: Actor, code: string, mark: Mark, on: boolean): Promise<Answer<null>>;
  pin(actor: Actor, code: string, on: boolean): Promise<Answer<null>>;
  /** Puts away an answer to a post of theirs, or takes it out again. */
  sweep(actor: Actor, code: string, on: boolean): Promise<Answer<null>>;
  follow(actor: Actor, account: string, on: boolean): Promise<Answer<null>>;
  block(actor: Actor, account: string, on: boolean): Promise<Answer<null>>;
  setUp(actor: Actor, wishes: { about?: string; audience?: Audience }): Promise<Answer<null>>;

  // For these nobody needs a god.
  unblock(viewer: Viewer, person: number): Promise<Answer<null>>;
  takeBack(viewer: Viewer, code: string): Promise<Answer<null>>;
  sawAlerts(viewer: Viewer): Promise<Answer<null>>;
  /** `voice` is a god that they hold: each of them counts once, whoever has it at the moment. */
  report(
    viewer: Viewer,
    code: string,
    why: ReportReason,
    voice: number | null,
  ): Promise<Answer<null>>;
  /** The writer of a post that a claim hides says that it is fine. */
  object(viewer: Viewer, code: string): Promise<Answer<null>>;
  /** Takes back everything that an account wrote. */
  erase(account: string): Promise<void>;

  /** `place` tells apart where claims come from, and only for a day. Answers a code to ask with. */
  claim(code: string, why: ClaimReason, place: string): Promise<Answer<string>>;
  claimed(claim: string): Promise<Answer<Claim>>;

  // For the people who run Gaia, who see numbers and never words.
  numbers(): Promise<Numbers>;
  setSwitch(which: Switch, on: boolean): Promise<void>;
  /** Hides a post, or shows it again. */
  hide(code: string, on: boolean): Promise<Answer<null>>;
  /** Deletes everything someone wrote and keeps them out, or lets them come in again. */
  shutOut(person: number, on: boolean): Promise<Answer<null>>;

  /** From now on the account gets nothing that others write. */
  cover(account: string): Promise<void>;
  /** Hangs up on one sign-in, or on all of the account. */
  signOut(account: string, session?: string): Promise<void>;
  /** Every ten minutes, for what got lost on the way. */
  compare(census: Census): Promise<void>;
}
