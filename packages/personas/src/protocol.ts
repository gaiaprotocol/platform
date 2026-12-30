import type { Look } from "@gaiaprotocol/gods";

/*
 * What gaia-api answers the app, as JSON. Whoever runs Gaia gets what people wrote covered: see
 * `Post.covered`. A browser where someone put the mask on gets nothing of it at all.
 */

export const LIMITS = {
  /** Characters in a post. */
  text: 280,
  /** Characters in a post that a god says over its own face. */
  proclaim: 80,
  /** Characters in what people say about themselves. */
  about: 160,
  /** Posts in one page of a timeline. */
  page: 20,
  /** Bytes of a photo, which is always a JPEG. The app makes photos smaller before it sends them. */
  photo: 600_000,
  /** Pixels on the longer side of a photo. */
  photoSide: 1_280,
  /** So many #tags and @names of one post count. */
  tags: 5,
  names: 5,
} as const;

/** One of The Gods, with all that it takes to draw it alive. */
export interface God extends Look {
  id: number;
  /** The address of its thumbnail. */
  image: string;
}

/** Someone who speaks through a god. */
export interface Person {
  id: number;
  /** The god that is their face. Null once they hold none any more. */
  god: God | null;
  /** Their .gaia name without the ending. Null when they have none, or when it is covered. */
  name: string | null;
  /** An account of Gaia itself. */
  official: boolean;
}

/**
 * A photo is a file that anyone can download but nobody can open without its key, which only comes
 * with the post. So it does not have to pass through a Worker each time.
 */
export interface Photo {
  url: string;
  /** For AES-256-GCM, in base64url. The file begins with the 12 bytes of its IV. */
  key: string;
  width: number;
  height: number;
}

/** Who can answer a post. Everyone who can write, those whom its writer follows, or nobody. */
export const AUDIENCES = ["all", "followed", "nobody"] as const;
export type Audience = (typeof AUDIENCES)[number];

/** What people can do with a post. */
export const MARKS = ["laurel", "encore", "bookmark"] as const;
export type Mark = (typeof MARKS)[number];

/** `Who` and `Shown` are what stands for people and for gods. The app gets them in full. */
export interface PostOf<Who, Shown> {
  /** What its address ends with. It says nothing about the post. */
  code: string;
  by: Who;
  /** In milliseconds. */
  at: number;
  text?: string;
  /** Their god says it: the words go over its face. */
  proclaimed?: true;
  /** A god that they show. */
  god?: Shown;
  photo?: Photo;
  /** The post they say something about. It has none of its own. */
  quote?: PostOf<Who, Shown>;
  /** The post that this one answers. */
  answers?: { code: string; by: Who };
  replies: number;
  laurels: number;
  /** Encores and quotes together. */
  encores: number;
  yours?: Partial<Record<Mark, true>>;
  audience: Audience;
  /** Whether you may answer it. */
  answerable: boolean;
  /** Why there is nothing to read. */
  gone?: "taken back" | "hidden" | "blocked";
  /**
   * You wrote it, and someone said that it violates their rights. Nobody else sees it until then,
   * in milliseconds. You can object once.
   */
  held?: { until: number; objected: boolean };
  /** The words of someone else, which are not sent to this browser. Only how many there are. */
  covered?: { length: number; photo?: true };
}
export type Post = PostOf<Person, God>;

/** A line of a timeline. */
export interface EntryOf<Who, Shown> {
  post: PostOf<Who, Shown>;
  /** Who gave the encore that brought it here. */
  encoredBy?: Who;
  pinned?: true;
  /** The answer below it that is worth showing along with it. */
  answer?: PostOf<Who, Shown>;
}
export type Entry = EntryOf<Person, God>;

export interface PageOf<Item> {
  items: Item[];
  /** Ask for what comes after it with this. Null at the end. */
  next: string | null;
}
export type Page = PageOf<Entry>;

export type Feed = "for-you" | "following";

export interface Conversation {
  /** What the post answers, and what that answers, from the top. */
  above: Post[];
  post: Post;
  below: Page;
  /** Whether you follow whoever wrote it. */
  follows: boolean;
}

export interface Trend {
  /** Without the #. */
  tag: string;
  posts: number;
}

/** Someone's own page. */
export interface Profile {
  /** Its id is 0 when they never did anything here. */
  person: Person;
  about: string | null;
  /** How long it is, when it is covered. */
  aboutLength?: number;
  /** When they first did something here, in milliseconds. */
  since: number | null;
  following: number;
  followers: number;
  posts: number;
  laurels: number;
  /** Other gods in the same wallet, and how many it holds. */
  gods: God[];
  held: number;
  /** What you decided about them. */
  yours: { follows: boolean; blocked: boolean };
  isYou: boolean;
}

/** Tabs of someone's page. */
export const SHELVES = ["posts", "replies", "photos"] as const;
export type Shelf = (typeof SHELVES)[number];

/** What the app has to know about whoever opens it. */
export interface Start {
  /** Whether they can come in at all, if only to read. */
  open: boolean;
  /**
   * on: someone put it on in this browser. Nothing that people wrote is sent here until it is off.
   * covered: that is never sent here, because of who is or was signed in.
   */
  mask: "off" | "on" | "covered";
  /** Whether there is a way to lift it. */
  liftable: boolean;
  /** Undefined when nobody is signed in. */
  you?: You;
  /** Whether they can read at the moment, and whether anyone can post. */
  reading: boolean;
  writing: boolean;
}

export interface You {
  /** Their number here, also once they hold no god any more. 0 when they never did anything. */
  id: number;
  /** Null when they hold no god, or when we have not heard which. Then they can only read. */
  person: Person | null;
  /** Whether Ethereum says that they hold one all the same. */
  godOnItsWay: boolean;
  /** They came before Personas opened. Whatever they hold, they can only read so far. */
  early: boolean;
  /** An account of Gaia itself, which has the switches. */
  official: boolean;
  about: string;
  audience: Audience;
  /** Things they have not seen yet. */
  alerts: number;
  /** Cannot write until then, in milliseconds. 0 when they can. */
  mutedUntil: number;
  /** From when on they can post photos, in milliseconds. Null before their first post. */
  photosFrom: number | null;
  /** Gaia shut them out. They can read, and nothing else. */
  shutOut: boolean;
}

/** Everything that happened, or only what others said to them. */
export type AlertsWanted = "all" | "words";
export type AlertOf<Who, Shown> = { at: number; fresh: boolean } & (
  | {
      /** People did something with your post, or began to follow you. */
      kind: "laurel" | "encore" | "follow";
      /** The last few of them, and how many there were. */
      people: Who[];
      count: number;
      post?: PostOf<Who, Shown>;
    }
  | { kind: "reply" | "quote" | "name"; post: PostOf<Who, Shown> }
  /** Gaia hid your post, or keeps it hidden for a while. */
  | { kind: "hidden" | "held"; post: PostOf<Who, Shown> }
);
export type Alert = AlertOf<Person, God>;

/** What the server says over the socket. It never has words in it. */
export type Live =
  /**
   * The first thing on every line: what time it is here, how many notifications there are, and how
   * many posts came since the moment that the app named, if it did, and how many of them are by
   * those whom they follow.
   */
  | { t: "hello"; at: number; alerts: number; posts: number; followed: number }
  /** Someone wrote a post that is not an answer. */
  | { t: "post"; god: { id: number; image: string } | null; followed: boolean }
  /** Someone did something that you may want to know. */
  | { t: "alert" }
  /** What this browser gets has changed. Load the page again. */
  | { t: "again" };

export interface Draft {
  /** A name for the post that nothing else has, so that sending it twice makes one. */
  id: string;
  text: string;
  proclaimed?: boolean;
  /** A god to show. */
  god?: number;
  /** What the server called a photo that was sent before. */
  photo?: string;
  /** The codes of the posts that this one answers and quotes. */
  answers?: string;
  quotes?: string;
  audience?: Audience;
}

/** Why someone reports a post. There is no room for words of their own. */
export const REPORTS = ["threat", "hate", "sexual", "child", "private", "scam", "other"] as const;
export type ReportReason = (typeof REPORTS)[number];

/** Why someone says that a post violates their rights. */
export const CLAIMS = ["defames", "private", "image", "copyright"] as const;
export type ClaimReason = (typeof CLAIMS)[number];

export interface Claim {
  /**
   * waiting: the AI looks at the post first. held: nobody sees the post until then.
   * kept: the post is back, or it stayed. gone: it is hidden for good, or its writer took it back.
   */
  state: "waiting" | "held" | "kept" | "gone";
  at: number;
  until?: number;
}

/** Numbers for Gaia's own accounts, which never see words. */
export interface Numbers {
  posts: number;
  writers: number;
  hidden: number;
  people: number;
  /** Bytes of all photos, and the most there can be. */
  photos: { bytes: number; most: number };
  /** How much of its share of the day Personas has used, from 0 to 1. */
  used: { rows: number; reads: number; ai: number };
  /** Those whom Gaia shut out: their number, and the god that was their face. The newest first. */
  shutOut: { id: number; god: number; at: number }[];
  /** What Gaia can turn off: reading for those who hold no god, and new posts. */
  switches: { reading: boolean; writing: boolean };
}
