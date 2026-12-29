import { DurableObject } from "cloudflare:workers";
import {
  type AlertsWanted,
  AUDIENCES,
  type Audience,
  type Claim,
  type ClaimReason,
  type Draft,
  type Feed,
  LIMITS,
  type Live,
  type Mark,
  type Numbers,
  type PageOf,
  type ReportReason,
  type Shelf,
  type Trend,
} from "@gaiaprotocol/personas";
import {
  type Actor,
  type Answer,
  type Backstage,
  type BareAlert,
  type BareConversation,
  type BareEntry,
  type BarePost,
  type Census,
  type Circle,
  type Dossier,
  type Ref,
  type Standing,
  type Switch,
  type Viewer,
} from "@gaiaprotocol/personas/backstage";
import { nameOfTag, tagsIn } from "@gaiaprotocol/personas/words";
import { measureJpeg } from "@gaiaprotocol/social/jpeg";
import { judgeWith } from "@gaiaprotocol/social/judge";
import { Pace } from "@gaiaprotocol/social/pace";
import { problem, readUpTo } from "@gaiaprotocol/social/upload";
import { lengthOf } from "@gaiaprotocol/social/words";
import type { Env } from "./env.ts";
import { Meter } from "./meter.ts";
import { Photos } from "./photos.ts";
import { rank } from "./rank.ts";
import { Secrets } from "./secrets.ts";
import {
  type Allowance,
  type CaseRow,
  DAY,
  HOUR,
  type LineRow,
  MINUTE,
  type PersonRow,
  type PostRow,
  SECOND,
  Store,
  today,
} from "./store.ts";
import {
  type Body,
  bodyPlace,
  logFailure,
  photoPlace,
  type Reader,
  refOf,
  Viewing,
} from "./viewing.ts";
import { cleanAbout, cleanPost, Problem } from "./words.ts";

const WEEK = 7 * DAY;
const MONTH = 30 * DAY;

/** What one person can do in a day. */
const A_DAY: Record<Allowance, number> = {
  posts: 60,
  photos: 10,
  laurels: 300,
  encores: 50,
  follows: 100,
};
/** Laurels are many, so they are written down in tens, every tenth time or so. */
const LAUREL_STEP = 10;

/** R2 stores 10 GB for free. The pictures of the gods take 4.5 of them, and Valhalla has 2. */
const MOST_PHOTO_BYTES = 3_000_000_000;
const MOST_PHOTO_BYTES_EACH = 100_000_000;
/** A photo takes up several times its size while it comes in, and the timeline has 128 MB in all. */
const PHOTOS_AT_ONCE = 4;
const UPLOAD_PATIENCE = 60 * SECOND;
/** Whoever posts photos has been here for a day. Those who come to do harm rarely wait. */
const BEFORE_PHOTOS = DAY;

/** So many people hide a post, whatever the AI says. */
const REPORTS_TO_HIDE = 3;
/** So many posts that the AI hides in a week, and their writer cannot write for a week. */
const STRIKES_TO_MUTE = 3;
const CASES_AT_ONCE = 5;
const CASE_TRIES = 6;
/** So much of our share of the AI is there for reports by just anyone. The rest is for posts. */
const FOR_ANYONE = 0.5;

/** Claims a day from one place, and from everywhere. Past that the AI looks at the post first. */
const CLAIMS_EACH = 3;
const CLAIMS_IN_ALL = 20;

/** The order of the timeline for everyone is made anew after so long. */
const BOARD_AGE = 90 * SECOND;
/** Out of so many of the newest posts. */
const BOARD_SIZE = 150;
/** A tag trends once so many people have used it. */
const TREND_PEOPLE = 3;
const TREND_TIME = 3 * DAY;
const TRENDS = 10;

/**
 * With so few that someone follows, each of them is asked for their newest. With more, one of them
 * wrote every few posts, so a page looks through the posts of everyone, but only so far.
 */
const FEW = 20;
const SCAN_STEP = 100;
const MOST_SCANNED = 800;
const MOST_POPULAR = 60;
/** How many posts of someone who left are deleted at once, and as many of the marks they gave. */
const CLEARED_AT_ONCE = 100;
/** So many posts above a post are shown with it. */
const ABOVE = 12;
/** How many of each kind one page of alerts is made of. */
const ALERTS_READ = 40;
const ALERTS_COUNTED = 100;
/** Many can give the same post a laurel, and they make one notification. */
const LAURELS_READ = 400;
const MISSED_COUNTED = 100;
const FACES = 5;

const MOST_SOCKETS = 8;
const MOST_SOCKETS_IN_ALL = 1_500;
const FAR_FUTURE = Number.MAX_SAFE_INTEGER;

/** Someone's connection. It is kept while the timeline sleeps. */
interface Seat {
  account: string;
  person: number;
  session: string;
  covered: boolean;
  since: number;
}

interface Board {
  at: number;
  posts: number[];
}

const RESTING = "Personas has used up what it has for one day. It opens again at midnight UTC.";
const NOT_THERE = "This post is not there any more.";
const seatOf = (socket: WebSocket) => socket.deserializeAttachment() as Seat;
const tagOf = (person: number) => `person:${person}`;
const accountTag = (account: string) => `account:${account}`;
const midnight = () => Date.parse(today()) + DAY;
/** The id that a page goes on from. */
const idIn = (after: string | null) => {
  const id = Number(after);
  return Number.isSafeInteger(id) && id > 0 ? id : FAR_FUTURE;
};
const countIn = (after: string | null) => {
  const count = Number(after);
  return Number.isSafeInteger(count) && count > 0 && count < 10_000 ? count : 0;
};

function send(socket: WebSocket, news: Live) {
  try {
    socket.send(JSON.stringify(news));
  } catch {
    // It has just closed.
  }
}

/**
 * All of Personas: who writes, what they write, and what others do with it. There is one of it,
 * and it does one thing at a time.
 *
 * What people write is sealed before it is stored. It goes out through `Viewing` alone, which
 * leaves the words of others out for whoever is covered. The AI gets one post at a time to look
 * at, and nobody else gets anything.
 *
 * It falls asleep whenever nothing happens, and forgets all that is not in the database. So it has
 * no timers: they would keep it awake, and our plan has only one such object awake all day, which
 * Valhalla needs.
 */
export class Timeline extends DurableObject<Env> implements Backstage {
  private readonly store: Store;
  private readonly secrets: Secrets;
  private readonly photos: Photos;
  /** Tests put in their own. */
  meter: Meter;
  judge = judgeWith(this.env.AI, {
    // Without the game, it took "we burn their castle tomorrow" for a threat.
    text: "You keep a public social site for adults safe. People there talk as gods, and play a war game over castles. Someone wants to post the text below.",
    photo:
      "You keep a public social site for adults safe. People there talk as gods. Someone wants to post the photo below.",
  });
  /** Whether nobody was ever here but the people who run Gaia. */
  private rehearsal: boolean;

  // How fast one person can do things. Nobody taps this fast for long.
  private readonly posting = new Pace(6, 15 * SECOND);
  private readonly tapping = new Pace(60, SECOND);
  private readonly reporting = new Pace(10, 10 * MINUTE);
  private uploading = 0;
  /** Whether the alarm is known to be set since the timeline woke up. */
  private isWatched = false;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Without its key there is no timeline: everything that people write has to be sealed.
    this.secrets = new Secrets(env.POST_KEY);
    this.photos = new Photos(env.PHOTOS);
    this.store = new Store(ctx.storage);
    this.meter = new Meter(this.store);
    this.rehearsal = this.store.recall("opened") === undefined;
    if (this.store.recall("day") === undefined) this.store.keep("day", today());
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  // Asking and answering

  /** Runs what someone asks for, and answers with it or with why it does not work. */
  private async answer<T>(
    viewer: Pick<Viewer, "rehearsal"> & Partial<Viewer>,
    work: () => T | Promise<T>,
  ): Promise<Answer<T>> {
    try {
      if (!viewer.rehearsal) this.endRehearsal();
      // Cloudflare gives up on an alarm that failed several times. Whoever comes next sets it again.
      if (!this.isWatched) this.wake();
      if (this.meter.isUp("read")) throw new Problem(RESTING, 503);
      const value = await work();
      return { ok: true, value, covered: this.isCovered(viewer, this.personOf(viewer)) };
    } catch (error) {
      if (!(error instanceof Problem)) throw error;
      const { message, status, wait } = error;
      return { ok: false, error: message, status, ...(wait === undefined ? {} : { wait }) };
    } finally {
      this.countRows();
    }
  }

  /** On a day whose rows are used up nothing can be written, not even this. */
  private countRows() {
    try {
      this.meter.countRows();
    } catch (error) {
      logFailure("Counting", error);
    }
  }

  /**
   * Someone comes in at a time when others can, and from then on that is how it stays. Everyone who
   * is here starts again, so whoever is to be covered comes back covered. Should it not get written
   * down, then nobody gets anything.
   */
  private endRehearsal() {
    if (!this.rehearsal) return;
    this.store.keep("opened", Date.now());
    this.rehearsal = false;
    for (const socket of this.ctx.getWebSockets()) this.sendAgain(socket);
  }

  private personOf = ({ account }: Partial<Viewer>) =>
    account ? this.store.personWith(account) : undefined;

  /** Also an account that has done nothing here so far may have been covered before. */
  private isCovered = (viewer: Partial<Viewer>, person?: PersonRow) =>
    !this.rehearsal &&
    Boolean(
      viewer.covered ||
      (person ? person.covered : viewer.account && this.store.isCovered(viewer.account)),
    );

  private readerFor(viewer: Viewer): Reader {
    const person = this.personOf(viewer);
    if (!viewer.inside && !this.isOn("reading")) throw new Problem("Personas is closed.", 503);
    return {
      person,
      covered: this.isCovered(viewer, person),
      blocked: new Set(person ? this.store.blockedBy(person.id) : []),
      rehearsal: this.rehearsal,
    };
  }

  private viewing = (viewer: Viewer) =>
    new Viewing(this.store, this.secrets, this.env.PHOTOS_URL, this.readerFor(viewer));

  private isOn = (which: Switch) => this.store.recall(`${which}:off`) === undefined;

  /**
   * Someone who does something. They get a place here with the first thing they do. What keeps
   * people safe works `always`, also once the day's share is used up.
   */
  private actorFor(actor: Actor, always = false): { me: PersonRow; viewing: Viewing } {
    const known = this.store.personWith(actor.account);
    if (known && this.store.recall(`leaving:${known.id}`) !== undefined)
      throw new Problem("What you wrote before is still being deleted. Try again in a while.", 409);
    if (this.store.isShutOut(actor.account, actor.wallets))
      throw new Problem("Gaia shut this account out.", 403);
    if (!always) this.writable();
    const me = this.store.arrive(actor, Date.now());
    if (!known) this.reseat(actor.account);
    return { me, viewing: this.viewing(actor) };
  }

  /** Their sockets do not know who they are here. The app opens new ones by itself. */
  private reseat(account: string) {
    for (const socket of this.ctx.getWebSockets(accountTag(account))) socket.close(1000);
  }

  /**
   * Much can happen while the AI looks at something. Whoever took everything back meanwhile, or was
   * shut out, does not leave this one thing behind.
   */
  private stillHere(me: PersonRow, actor: Actor) {
    const now = this.store.person(me.id);
    if (!now || now.erased_at !== null || now.since !== me.since)
      throw new Problem("You took back everything in the meantime.", 409);
    this.actorFor(actor);
  }

  private writable() {
    if (this.meter.isUp("written")) throw new Problem(RESTING, 503);
  }

  private keepPace(pace: Pace, person: number) {
    const wait = pace.waitFor(person);
    if (wait) throw new Problem("Slow down a little.", 429, wait);
  }

  private spend(person: number, what: Allowance) {
    const day = today();
    if (this.store.spent(person, day)[what] >= A_DAY[what])
      throw new Problem("That was a lot for one day. Try again tomorrow.", 429);
    if (what !== "laurels") return this.store.spend(person, day, what, 1);
    if (Math.random() * LAUREL_STEP < 1) this.store.spend(person, day, what, LAUREL_STEP);
  }

  // Reading

  standing(viewer: Viewer) {
    return this.answer(viewer, (): Standing => {
      // From now on this account is covered in every browser, whatever it was signed in for.
      if (viewer.covered && !this.rehearsal && viewer.account !== null)
        this.store.cover(viewer.account);
      const person = this.personOf(viewer);
      const covered = this.isCovered(viewer, person);
      const standing = {
        reading: this.isOn("reading"),
        writing: this.isOn("writing") && !this.meter.isUp("written") && !this.meter.isUp("ai"),
        covered,
      };
      if (viewer.account === null) return standing;
      const about = person ? this.aboutOf(person) : null;
      return {
        ...standing,
        you: {
          id: person?.id ?? 0,
          about: about ?? "",
          audience: person?.audience ?? "all",
          alerts: person ? this.store.countAlerts(person.id, person.seen, ALERTS_COUNTED) : 0,
          mutedUntil: person?.muted_until ?? 0,
          photosFrom: person ? this.photosFrom(person) : null,
          shutOut: this.store.isShutOut(viewer.account),
        },
      };
    });
  }

  private aboutOf({ id, about }: PersonRow): string | null {
    if (!about) return null;
    try {
      return this.secrets.openText(about, `about:${id}`);
    } catch (error) {
      logFailure("Opening what someone says about themselves", error);
      return null;
    }
  }

  timeline(viewer: Viewer, feed: Feed, after: string | null) {
    return this.answer(viewer, (): PageOf<BareEntry> => {
      const viewing = this.viewing(viewer);
      return feed === "following"
        ? this.following(viewing, idIn(after))
        : this.forYou(viewing, after);
    });
  }

  /** What everyone gets first, in the order of the board, and after that older posts by their time. */
  private forYou(viewing: Viewing, after: string | null): PageOf<BareEntry> {
    const lineOf = (post: number): LineRow => ({ id: post, person: 0, post, encore: 0 });
    if (!after?.startsWith("t")) {
      const { posts } = this.board();
      // The board may be a new one since the last page. It goes on after the post that they saw last.
      const [place = null, last] = after?.split(".") ?? [];
      const seen = posts.indexOf(Number(last));
      const from = seen < 0 ? countIn(place) : seen + 1;
      const page = posts.slice(from, from + LIMITS.page);
      const items = viewing.entries(page.map(lineOf));
      const to = from + LIMITS.page;
      if (to < posts.length) return { items, next: `${to}.${page.at(-1)}` };
      return { items, next: posts.length < BOARD_SIZE ? null : `t${Math.min(...posts)}` };
    }
    const lines = this.store.topsBefore(idIn(after.slice(1)), LIMITS.page);
    const last = lines.length < LIMITS.page ? undefined : lines.at(-1);
    return { items: viewing.entries(lines), next: last ? `t${last.id}` : null };
  }

  private made: Board | undefined;
  private board(): Board {
    const now = Date.now();
    const isFresh = (board: Board | undefined) => board && now - board.at < BOARD_AGE;
    if (!isFresh(this.made)) {
      const kept = this.store.recall("board");
      this.made = kept === undefined ? undefined : (JSON.parse(String(kept)) as Board);
    }
    if (this.made && isFresh(this.made)) return this.made;
    this.made = { at: now, posts: rank(this.store.newest(BOARD_SIZE), now) };
    if (!this.meter.isUp("written")) this.store.keep("board", JSON.stringify(this.made));
    return this.made;
  }

  /** Someone's own post shows at the top for them at once, and for everyone else soon. */
  private forgetBoard() {
    this.made = undefined;
    this.store.forget("board");
  }

  /** What those whom someone follows wrote and passed on. */
  private following(viewing: Viewing, before: number): PageOf<BareEntry> {
    const { person } = viewing.reader;
    if (!person) return { items: [], next: null };
    const theirs = new Set([person.id, ...this.store.followedBy(person.id)]);
    if (theirs.size <= FEW) {
      const newest = [...theirs]
        .flatMap((one) => this.store.linesOf(one, before, LIMITS.page + 1))
        .sort((a, b) => b.id - a.id);
      return this.pageOf(viewing, newest);
    }
    const found: LineRow[] = [];
    let at = before;
    for (let read = 0; read < MOST_SCANNED; read += SCAN_STEP) {
      const lines = this.store.linesBefore(at, SCAN_STEP);
      for (const line of lines) {
        at = line.id;
        if (!theirs.has(line.person)) continue;
        found.push(line);
        if (found.length === LIMITS.page)
          return { items: viewing.entries(found), next: String(at) };
      }
      if (lines.length < SCAN_STEP) return { items: viewing.entries(found), next: null };
    }
    return { items: viewing.entries(found), next: String(at) };
  }

  /** A page of lines that were asked for with one more than fits. */
  private pageOf(viewing: Viewing, lines: LineRow[]): PageOf<BareEntry> {
    const shown = lines.slice(0, LIMITS.page);
    const last = lines.length > LIMITS.page ? shown.at(-1) : undefined;
    return { items: viewing.entries(shown), next: last ? String(last.id) : null };
  }

  conversation(viewer: Viewer, code: string, after: string | null) {
    return this.answer(viewer, (): BareConversation => {
      const viewing = this.viewing(viewer);
      const row = this.store.postCalled(code);
      if (!row) throw new Problem(NOT_THERE, 404);
      viewing.load([row.id]);
      const from = countIn(after);
      const answers = this.store.answersTo(row, from, LIMITS.page + 1);
      const shown = answers.slice(0, LIMITS.page);
      const next = answers.length > LIMITS.page ? String(from + LIMITS.page) : null;
      const below = { items: this.answersIn(viewing, row, shown), next };
      const { person } = viewing.reader;
      const follows = Boolean(person && this.store.follows(person.id, row.person));
      // More of the answers was all they asked for.
      if (from) return { above: [], post: viewing.show(row.id), below, follows };
      const above: number[] = [];
      for (let id = row.parent; id !== null && above.length < ABOVE;) {
        above.unshift(id);
        id = this.store.post(id)?.parent ?? null;
      }
      viewing.load(above);
      const show = (id: number) => viewing.show(id);
      return { above: above.map(show), post: show(row.id), below, follows };
    });
  }

  /** Answers to a post, each with what its writer or they themselves said to it. */
  private answersIn(viewing: Viewing, post: PostRow, ids: number[]): BareEntry[] {
    const rows = new Map(this.store.posts(ids).map((row) => [row.id, row]));
    const further = new Map(
      [...rows.values()].flatMap((row) => {
        const answer = row.replies
          ? this.store.answerBy(row.id, post.person, row.person)
          : undefined;
        return answer === undefined ? [] : [[row.id, answer] as const];
      }),
    );
    viewing.load([...ids, ...further.values()]);
    return ids.flatMap((id): BareEntry[] => {
      const answer = further.get(id);
      const isThere = answer !== undefined && viewing.shows(answer);
      // One that is gone still holds together what was said below it.
      if (!viewing.shows(id) && !isThere) return [];
      return [{ post: viewing.show(id), ...(isThere ? { answer: viewing.show(answer) } : {}) }];
    });
  }

  tagged(viewer: Viewer, tag: string, after: string | null) {
    return this.answer(viewer, (): PageOf<BareEntry> => {
      const viewing = this.viewing(viewer);
      // A tag is a word that someone wrote. Whoever is covered has no way to know one.
      if (viewing.reader.covered) return { items: [], next: null };
      const found = this.store.tagged(
        this.secrets.tagFor(nameOfTag(tag)),
        idIn(after),
        LIMITS.page + 1,
      );
      return this.pageOf(
        viewing,
        found.map((post) => ({ id: post, person: 0, post, encore: 0 })),
      );
    });
  }

  /**
   * Something that is the same for everyone, and kept for longer the more rows it took to find out:
   * all day long, each of these reads about one row a second, however much there is.
   */
  private kept<T>(key: string, make: () => T): T {
    const now = Date.now();
    const before = this.store.recall(key);
    if (before !== undefined) {
      const { until, value } = JSON.parse(String(before)) as { until: number; value: T };
      if (now < until) return value;
    }
    const { read } = this.store.used;
    const value = make();
    const took = (this.store.used.read - read) * SECOND;
    const until = now + Math.min(Math.max(took, MINUTE), 2 * HOUR);
    if (!this.meter.isUp("written")) this.store.keep(key, JSON.stringify({ until, value }));
    return value;
  }

  trends(viewer: Viewer) {
    return this.answer(viewer, (): Trend[] => {
      if (this.viewing(viewer).reader.covered) return [];
      const tags = this.kept("trends", () =>
        this.store.usedTags(Date.now() - TREND_TIME, TREND_PEOPLE, TRENDS),
      );
      return tags.flatMap(({ tag, posts }) => {
        const name = this.store.tagName(tag);
        return name ? [{ tag: this.secrets.openText(name, `tag:${tag}`), posts }] : [];
      });
    });
  }

  bookmarks(viewer: Viewer, after: string | null) {
    return this.answer(viewer, (): PageOf<BareEntry> => {
      const viewing = this.viewing(viewer);
      const { person } = viewing.reader;
      if (!person) return { items: [], next: null };
      const rows = this.store.bookmarksOf(person.id, idIn(after), LIMITS.page + 1);
      return this.pageOf(
        viewing,
        rows.map(({ post, at }) => ({ id: at, person: 0, post, encore: 0 })),
      );
    });
  }

  dossier(viewer: Viewer, account: string) {
    return this.answer(viewer, (): Dossier => {
      const { person: me, covered } = this.readerFor(viewer);
      const person = this.store.personWith(account);
      const isYou = viewer.account === account;
      if (!person || person.erased_at !== null)
        return {
          ref: { id: 0, account },
          about: null,
          since: null,
          following: 0,
          followers: 0,
          posts: 0,
          laurels: 0,
          yours: { follows: false, blocked: false },
          isYou,
        };
      const { since, following, followers, posts, about_length } = person;
      const hides = covered && !isYou;
      const isBlocked = Boolean(me && this.store.hasBlocked(me.id, person.id));
      return {
        ref: refOf(person),
        about: hides || isBlocked ? null : this.aboutOf(person),
        ...(hides && about_length ? { aboutLength: about_length } : {}),
        since,
        following,
        followers,
        posts,
        laurels: person.laurels,
        yours: {
          follows: Boolean(me && this.store.follows(me.id, person.id)),
          blocked: isBlocked,
        },
        isYou,
      };
    });
  }

  shelf(viewer: Viewer, account: string, shelf: Shelf, after: string | null) {
    return this.answer(viewer, (): PageOf<BareEntry> => {
      const viewing = this.viewing(viewer);
      const person = this.store.personWith(account);
      if (!person || person.erased_at !== null) return { items: [], next: null };
      const read = {
        posts: this.store.linesOf,
        replies: this.store.repliesOf,
        photos: this.store.photosOf,
      }[shelf];
      const page = this.pageOf(viewing, read(person.id, idIn(after), LIMITS.page + 1));
      const { pinned } = person;
      if (shelf !== "posts" || after !== null || pinned === null) return page;
      if (!viewing.load([pinned]).shows(pinned)) return page;
      const { code } = viewing.show(pinned);
      const rest = page.items.filter(({ post, encoredBy }) => post.code !== code || encoredBy);
      return { ...page, items: [{ post: viewing.show(pinned), pinned: true }, ...rest] };
    });
  }

  circle(viewer: Viewer, account: string, which: Circle, after: string | null) {
    return this.answer(viewer, (): PageOf<Ref> => {
      const viewing = this.viewing(viewer);
      const person = this.store.personWith(account);
      if (!person) return { items: [], next: null };
      const count = 2 * LIMITS.page;
      if (which === "following") {
        const found = this.store.followingOf(person.id, countAfter(after), count);
        viewing.meet(found);
        const last = found.length < count ? undefined : found.at(-1);
        return {
          items: found.map((id) => viewing.ref(id)),
          next: last === undefined ? null : String(last),
        };
      }
      const found = this.store.followersOf(person.id, idIn(after), count);
      viewing.meet(found.map((row) => row.person));
      const last = found.length < count ? undefined : found.at(-1);
      return {
        items: found.map((row) => viewing.ref(row.person)),
        next: last ? String(last.at) : null,
      };
    });
  }

  suggestions(viewer: Viewer) {
    return this.answer(viewer, (): Ref[] => {
      const viewing = this.viewing(viewer);
      const { person, blocked } = viewing.reader;
      const known = new Set(person ? [person.id, ...this.store.followedBy(person.id)] : []);
      const some = this.kept("popular", () => this.store.popular(MOST_POPULAR))
        .filter((id) => !known.has(id) && !blocked.has(id))
        .slice(0, 6);
      viewing.meet(some);
      // One or two may have left since the list was made.
      return some
        .map((id) => viewing.ref(id))
        .filter(({ account }) => account !== null)
        .slice(0, 3);
    });
  }

  blocked(viewer: Viewer) {
    return this.answer(viewer, (): Ref[] => {
      const viewing = this.viewing(viewer);
      const ids = [...viewing.reader.blocked];
      viewing.meet(ids);
      return ids.map((id) => viewing.ref(id));
    });
  }

  alerts(viewer: Viewer, which: AlertsWanted, after: string | null) {
    return this.answer(viewer, (): PageOf<BareAlert> => {
      const viewing = this.viewing(viewer);
      const { person, blocked } = viewing.reader;
      if (!person) return { items: [], next: null };
      const before = idIn(after);
      const isAll = which === "all";
      const read = [
        this.store.callsFor(person.id, before, ALERTS_READ, isAll),
        isAll ? this.store.laurelsFor(person.id, before, LAURELS_READ) : [],
        isAll ? this.store.encoresFor(person.id, before, ALERTS_READ) : [],
        isAll ? this.store.followersOf(person.id, before, ALERTS_READ) : [],
      ] as const;
      // Where one kind goes on, the others must not go past it: those would be missing below.
      const until = Math.max(
        0,
        ...read.map((rows, n) =>
          rows.length < (n === 1 ? LAURELS_READ : ALERTS_READ) ? 0 : (rows.at(-1)?.at ?? 0),
        ),
      );
      const above = <Row extends { at: number }>(rows: Row[]) =>
        rows.filter(({ at }) => at > until);
      const [calls, laurels] = [above(read[0]), above(read[1])];
      const [encores, follows] = [above(read[2]), above(read[3])];

      viewing.load([...calls, ...laurels, ...encores].map(({ post }) => post));
      viewing.meet([...laurels, ...encores, ...follows].map((row) => row.person));
      const { seen } = person;
      const alerts: BareAlert[] = calls.flatMap(({ at, post, why }) =>
        viewing.shows(post) || why === "hidden"
          ? [{ kind: why, post: viewing.show(post), at, fresh: at > seen }]
          : [],
      );
      const gather = (
        kind: "laurel" | "encore" | "follow",
        rows: readonly { person: number; at: number; post?: number }[],
      ) => {
        // Together what belongs to one post, and those who began to follow on one day.
        const groups = new Map<string, typeof rows>();
        for (const row of rows) {
          // Whoever left takes back what they did here, but that may take a moment.
          if (blocked.has(row.person) || viewing.ref(row.person).account === null) continue;
          if (row.post !== undefined && !viewing.shows(row.post)) continue;
          const isFresh = row.at > seen;
          const key = `${row.post ?? today(row.at)}:${isFresh}`;
          groups.set(key, [...(groups.get(key) ?? []), row]);
        }
        for (const [newest, ...more] of groups.values()) {
          if (!newest) continue;
          const people = [newest, ...more].slice(0, FACES).map((row) => viewing.ref(row.person));
          alerts.push({
            kind,
            people,
            count: more.length + 1,
            ...(newest.post === undefined ? {} : { post: viewing.show(newest.post) }),
            at: newest.at,
            fresh: newest.at > seen,
          });
        }
      };
      gather("laurel", laurels);
      gather("encore", encores);
      gather("follow", follows);
      alerts.sort((a, b) => b.at - a.at);
      return { items: alerts, next: until ? String(until + 1) : null };
    });
  }

  sawAlerts(viewer: Viewer) {
    return this.answer(viewer, () => {
      const person = this.personOf(viewer);
      if (person && !this.meter.isUp("written")) this.store.setSeen(person.id, this.store.nextId());
      return null;
    });
  }

  // Writing

  write(actor: Actor, draft: Draft, names: string[]) {
    return this.answer(actor, async (): Promise<BarePost> => {
      const { me } = this.actorFor(actor);
      const code = this.secrets.codeFor("post", me.id, draft.id);
      const show = (row: PostRow) => this.viewing(actor).load([row.id]).show(row.id);
      // An app that did not hear our answer sends the same post again.
      const known = this.store.postCalled(code);
      if (known) return show(known);

      this.mayWrite(me);
      const { body, photo } = this.bodyFrom(draft, me);
      const { parent, quote } = this.aroundOf(draft, actor);
      this.keepPace(this.posting, me.id);
      this.spend(me.id, "posts");
      if (body.text !== undefined) await this.judged("text", body.text);

      const again = this.store.postCalled(code);
      if (again) return show(again);
      this.stillHere(me, actor);
      this.mayWrite(this.store.person(me.id) ?? me);
      this.aroundOf(draft, actor);
      if (photo && this.store.photo(photo)?.post !== null)
        throw new Problem("This photo is not there any more. Add it again.", 409);

      const row = this.store.together(() => {
        const id = this.store.nextId();
        const added = this.store.addPost({
          id,
          code,
          person: me.id,
          body: this.secrets.close(JSON.stringify(body), bodyPlace(id)),
          length: lengthOf(body.text ?? ""),
          proclaimed: Boolean(draft.proclaimed),
          photo,
          parent: parent?.id ?? null,
          quote: quote?.id ?? null,
          audience: this.audienceFor(draft, me),
        });
        if (photo) this.store.putPhotoIn(photo, id);
        for (const tag of tagsIn(body.text ?? "", LIMITS.tags)) {
          const found = this.secrets.tagFor(tag);
          this.store.addTag(found, id, this.secrets.close(tag, `tag:${found}`));
        }
        return added;
      });
      this.callFor(row, parent, quote, names);
      if (!parent) {
        this.forgetBoard();
        this.tellOfPost(me, actor.god);
      }
      return show(row);
    });
  }

  private mayWrite(me: PersonRow) {
    if (!this.isOn("writing")) throw new Problem("Personas takes no new posts at the moment.", 503);
    if (me.muted_until > Date.now())
      throw new Problem("You cannot post for now, because several of your posts were hidden.", 403);
  }

  private audienceFor({ audience }: Draft, me: PersonRow): Audience {
    // What others answer would not reach the people who run Gaia.
    if (!this.rehearsal && (me.official || me.covered)) return "nobody";
    return audience && AUDIENCES.includes(audience) ? audience : me.audience;
  }

  private bodyFrom(draft: Draft, me: PersonRow): { body: Body; photo: string | null } {
    const proclaimed = Boolean(draft.proclaimed);
    const text = cleanPost(draft.text, proclaimed);
    const photo = draft.photo === undefined ? undefined : this.store.photo(draft.photo);
    if (draft.photo !== undefined && (photo?.person !== me.id || photo.post !== null))
      throw new Problem("This photo is not there any more. Add it again.", 409);
    if (proclaimed && (!text || photo || draft.god !== undefined))
      throw new Problem("A god proclaims words, and nothing else.");
    if (!text && !photo && draft.god === undefined && draft.quotes === undefined)
      throw new Problem("There is nothing in this post.");
    return {
      body: {
        ...(text ? { text } : {}),
        ...(draft.god === undefined ? {} : { god: draft.god }),
      },
      photo: photo?.id ?? null,
    };
  }

  /** The posts that a new one answers and quotes. Says no when it may not. */
  private aroundOf(draft: Draft, actor: Actor): { parent?: PostRow; quote?: PostRow } {
    const viewing = this.viewing(actor);
    const { person: me, covered } = viewing.reader;
    const find = (code: string) => {
      const row = viewing.find(code);
      if (row?.state !== "") throw new Problem(NOT_THERE, 404);
      if (me && row.person !== me.id && (covered || this.store.hasBlocked(row.person, me.id)))
        throw new Problem("You cannot do this with their posts.", 403);
      return row;
    };
    const parent = draft.answers === undefined ? undefined : find(draft.answers);
    if (parent && !viewing.mayAnswer(parent))
      throw new Problem("They do not take answers to this post from you.", 403);
    const quote = draft.quotes === undefined ? undefined : find(draft.quotes);
    // The same words as for someone who blocked them: that we cover someone is nobody's business.
    if (quote && quote.person !== me?.id && !viewing.takesAnswers(quote.person))
      throw new Problem("You cannot do this with their posts.", 403);
    return { ...(parent ? { parent } : {}), ...(quote ? { quote } : {}) };
  }

  /** Lets the AI look at something before anyone else does. */
  private async judged(what: "text" | "photo", content: string | Uint8Array) {
    if (this.meter.isUp("ai")) throw new Problem(RESTING, 503);
    this.meter.countAi(what);
    let verdict;
    try {
      verdict =
        typeof content === "string"
          ? await this.judge.text(content)
          : await this.judge.photo(content);
    } catch (error) {
      // What nobody looked at could be anything, so without the AI there is nothing new.
      logFailure(`The AI, about a ${what}`, error);
      throw new Problem("Posting does not work at the moment. Try again in a few minutes.", 503);
    }
    if (verdict === "bad")
      throw new Problem("This breaks the house rules, so it cannot be posted.", 422);
  }

  /** Those who should hear of a new post, each for one reason. */
  private callFor(row: PostRow, parent?: PostRow, quote?: PostRow, names: string[] = []) {
    const why = new Map<number, "reply" | "quote" | "name">();
    if (parent) why.set(parent.person, "reply");
    if (quote && !why.has(quote.person)) why.set(quote.person, "quote");
    for (const { id } of this.store.peopleWith(names.slice(0, LIMITS.names)))
      if (!why.has(id)) why.set(id, "name");
    why.delete(row.person);
    for (const [person, reason] of why) {
      if (this.store.hasBlocked(person, row.person)) continue;
      this.store.call(person, row.id, row.id, reason);
      this.tellAlert(person);
    }
  }

  takeBack(viewer: Viewer, code: string) {
    return this.answer(viewer, () => {
      const person = this.personOf(viewer);
      const row = this.store.postCalled(code);
      if (!row || row.person !== person?.id) throw new Problem(NOT_THERE, 404);
      if (row.state === "gone") return null;
      this.removePost(row);
      return null;
    });
  }

  private removePost(row: PostRow) {
    const photos = this.store.together(() => {
      this.store.closeCase(row.id);
      this.store.settleClaims(row.id, "gone");
      return this.store.takeBack(row);
    });
    this.deletePhotos(photos);
    if (row.parent === null) this.forgetBoard();
  }

  /** A post that someone can see, for doing something with it. */
  private visible(viewing: Viewing, code: string): PostRow {
    const row = viewing.find(code);
    if (!row || (viewing.reader.covered && row.person !== viewing.reader.person?.id))
      throw new Problem(NOT_THERE, 404);
    return row;
  }

  mark(actor: Actor, code: string, mark: Mark, on: boolean) {
    return this.answer(actor, () => {
      const { me, viewing } = this.actorFor(actor);
      this.keepPace(this.tapping, me.id);
      const row = this.visible(viewing, code);
      if (mark === "bookmark") {
        this.store.bookmark(me.id, row.id, on);
        return null;
      }
      // Someone may have done it on another device already.
      if (this.store.marksOf(me.id, [row.id])[mark].has(row.id) === on) return null;
      if (on && row.state !== "") throw new Problem(NOT_THERE, 404);
      if (on && row.person !== me.id && this.store.hasBlocked(row.person, me.id))
        throw new Problem("You cannot do this with their posts.", 403);
      if (mark === "laurel" && on && row.person === me.id)
        throw new Problem("Nobody crowns themselves. Someone else has to give you this one.", 403);
      if (on) this.spend(me.id, mark === "laurel" ? "laurels" : "encores");
      const changed = this.store.together(() =>
        mark === "laurel"
          ? this.store.giveLaurel(me.id, row, on)
          : this.store.giveEncore(me.id, row, on),
      );
      if (changed && on && row.person !== me.id) this.tellAlert(row.person);
      return null;
    });
  }

  pin(actor: Actor, code: string, on: boolean) {
    return this.answer(actor, () => {
      const { me, viewing } = this.actorFor(actor);
      const row = this.visible(viewing, code);
      if (row.person !== me.id) throw new Problem("This is not your post.", 403);
      if (on || me.pinned === row.id) this.store.setPinned(me.id, on ? row.id : null);
      return null;
    });
  }

  sweep(actor: Actor, code: string, on: boolean) {
    return this.answer(actor, () => {
      const { me, viewing } = this.actorFor(actor, true);
      const row = this.visible(viewing, code);
      const parent = row.parent === null ? undefined : this.store.post(row.parent);
      if (parent?.person !== me.id)
        throw new Problem("Only whoever wrote the post above it can put this away.", 403);
      this.store.sweep(row.id, on);
      return null;
    });
  }

  /** Someone else, who may never have done anything here. */
  private other(me: PersonRow, account: string): PersonRow {
    const known = this.store.personWith(account);
    if (!known || known.erased_at !== null)
      throw new Problem("They have not said anything here so far.", 404);
    if (known.id === me.id) throw new Problem("This is you.");
    return known;
  }

  follow(actor: Actor, account: string, on: boolean) {
    return this.answer(actor, () => {
      const { me } = this.actorFor(actor);
      const other = this.other(me, account);
      if (this.store.follows(me.id, other.id) === on) return null;
      if (on) {
        if (this.store.hasBlocked(other.id, me.id) || this.store.hasBlocked(me.id, other.id))
          throw new Problem("You cannot follow them.", 403);
        this.spend(me.id, "follows");
      }
      const changed = this.store.together(() => this.store.follow(me.id, other.id, on));
      if (changed && on) this.tellAlert(other.id);
      return null;
    });
  }

  block(actor: Actor, account: string, on: boolean) {
    return this.answer(actor, () => {
      const { me } = this.actorFor(actor, true);
      const other = this.other(me, account);
      this.store.together(() => {
        this.store.setBlock(me.id, other.id, on);
        if (!on) return;
        this.store.follow(me.id, other.id, false);
        this.store.follow(other.id, me.id, false);
      });
      return null;
    });
  }

  /** By their number here, because someone who left has no account any more. It needs no god. */
  unblock(viewer: Viewer, id: number) {
    return this.answer(viewer, () => {
      const person = this.personOf(viewer);
      if (person) this.store.setBlock(person.id, id, false);
      return null;
    });
  }

  setUp(actor: Actor, wishes: { about?: string; audience?: Audience }) {
    return this.answer(actor, async () => {
      const { me } = this.actorFor(actor);
      const { about, audience } = wishes;
      if (audience !== undefined && AUDIENCES.includes(audience))
        this.store.setAudience(me.id, audience);
      if (about === undefined) return null;
      const clean = cleanAbout(about);
      if (clean) {
        this.mayWrite(me);
        this.spend(me.id, "posts");
        await this.judged("text", clean);
        this.stillHere(me, actor);
      }
      const sealed = clean ? this.secrets.close(clean, `about:${me.id}`) : null;
      this.store.setAbout(me.id, sealed, lengthOf(clean));
      return null;
    });
  }

  // Photos and the socket come as requests

  override async fetch(request: Request): Promise<Response> {
    const { pathname, searchParams } = new URL(request.url);
    const said = request.headers.get("x-caller");
    if (!said) return problem("Nobody said who this is", 400);
    const caller = JSON.parse(decodeURIComponent(said)) as Actor & { session: string };
    if (pathname === "/personas/live") {
      const since = Number(searchParams.get("since") ?? Number.NaN);
      return this.listen(caller, Number.isSafeInteger(since) && since > 0 ? since : undefined);
    }
    if (pathname === "/personas/photos" && request.method === "POST") {
      const answer = await this.answer(caller, () => this.takePhoto(request, caller));
      if (answer.ok) return Response.json(answer.value);
      return problem(answer.error, answer.status, answer.wait);
    }
    return problem("Not found", 404);
  }

  /** From when on someone can post photos. Null before their first post. */
  private photosFrom({ official, wrote_at }: PersonRow): number | null {
    if (this.rehearsal || official) return 0;
    return wrote_at === null ? null : wrote_at + BEFORE_PHOTOS;
  }

  private async takePhoto(request: Request, actor: Actor) {
    const { me } = this.actorFor(actor);
    this.mayWrite(me);
    if ((this.photosFrom(me) ?? FAR_FUTURE) > Date.now())
      throw new Problem("You can post photos a day after your first post.", 403);
    if (this.uploading >= PHOTOS_AT_ONCE)
      throw new Problem("Many photos are coming in at the moment.", 503, 2 * SECOND);
    if (this.store.photoBytes() > MOST_PHOTO_BYTES)
      throw new Problem("Personas has no room for more photos at the moment.", 507);
    if (this.store.photoBytesOf(me.id) > MOST_PHOTO_BYTES_EACH)
      throw new Problem("Your photos take up all the room you have. Take some of them back.", 507);
    // Those that are refused count too, because the AI looks at each.
    this.spend(me.id, "photos");
    this.uploading++;
    try {
      const jpeg = await readUpTo(request, LIMITS.photo, UPLOAD_PATIENCE);
      if (jpeg === 413) throw new Problem("This photo is too large.", 413);
      if (jpeg === 408) throw new Problem("The photo did not get through in time. Try again.");
      const size = measureJpeg(jpeg);
      if (!size || Math.max(size.width, size.height) > LIMITS.photoSide)
        throw new Problem("This is not a photo that Personas can show.", 415);
      await this.judged("photo", jpeg);
      this.stillHere(me, actor);
      const id = crypto.randomUUID();
      const key = await this.photos.put(id, jpeg);
      this.store.addPhoto({
        id,
        person: me.id,
        ...size,
        bytes: jpeg.length,
        at: Date.now(),
        key: this.secrets.close(key, photoPlace(id)),
      });
      this.wake();
      return { id, ...size };
    } finally {
      this.uploading--;
    }
  }

  /** They are written down until they are gone. What the bucket does not delete now goes at night. */
  private deletePhotos(ids: string[]) {
    if (!ids.length) return;
    const key = `undeleted:${crypto.randomUUID()}`;
    this.store.keep(key, ids.join(" "));
    const gone = this.photos.delete(ids).then(() => this.store.forget(key));
    this.ctx.waitUntil(gone.catch((error: unknown) => logFailure("Deleting photos", error)));
  }
  private async deleteLeftovers() {
    for (const { key, ids } of this.store.undeleted()) {
      await this.photos.delete(ids);
      this.store.forget(key);
    }
  }

  /** `since`: when their line went down, by our clock. */
  private listen(caller: Viewer & { session: string }, since?: number): Response {
    if (!caller.rehearsal) this.endRehearsal();
    const person = this.personOf(caller);
    const { 0: theirs, 1: ours } = new WebSocketPair();
    if (caller.account === null || this.ctx.getWebSockets().length >= MOST_SOCKETS_IN_ALL) {
      ours.accept();
      ours.close(1000);
      return new Response(null, { status: 101, webSocket: theirs });
    }
    const id = person?.id ?? 0;
    const { account, session } = caller;
    // Nobody needs more than a few, and one who opens many would leave none for the others.
    const theirsBefore = this.ctx.getWebSockets(accountTag(account));
    for (const socket of theirsBefore.slice(0, 1 - MOST_SOCKETS)) socket.close(1000);
    this.ctx.acceptWebSocket(ours, [accountTag(account), ...(id ? [tagOf(id)] : [])]);
    const covered = this.isCovered(caller, person);
    ours.serializeAttachment({
      account,
      session,
      person: id,
      covered,
      since: Date.now(),
    } satisfies Seat);
    send(ours, { t: "hello", at: Date.now(), ...this.missedBy(person, since) });
    this.countRows();
    return new Response(null, { status: 101, webSocket: theirs });
  }

  /** What happened while someone had no line. Without this the app would have to ask for it. */
  private missedBy(person: PersonRow | undefined, since: number | undefined) {
    const blocked = new Set(person ? this.store.blockedBy(person.id) : []);
    const writers = since === undefined ? [] : this.store.writersSince(since, MISSED_COUNTED);
    const others = writers.filter((one) => one !== person?.id && !blocked.has(one));
    const followed = new Set(person ? this.store.followedAmong(person.id, new Set(others)) : []);
    return {
      alerts: person ? this.store.countAlerts(person.id, person.seen, ALERTS_COUNTED) : 0,
      posts: others.length,
      followed: others.filter((one) => followed.has(one)).length,
    };
  }

  override webSocketMessage() {
    // The app only listens. Pings are answered without waking anyone.
  }
  override webSocketClose(socket: WebSocket) {
    try {
      socket.close();
    } catch {
      // It was closed already.
    }
  }

  private tellAlert(person: number) {
    for (const socket of this.ctx.getWebSockets(tagOf(person))) send(socket, { t: "alert" });
  }

  /** Everyone who is here hears that there is a new post, and by which god. Never what it says. */
  private tellOfPost(writer: PersonRow, god: Actor["god"]) {
    const sockets = this.ctx.getWebSockets();
    const here = new Set(sockets.map((socket) => seatOf(socket).person));
    here.delete(writer.id);
    if (!here.size) return;
    const followers = new Set(this.store.followersAmong(writer.id, here));
    const blockers = new Set(this.store.blockersOf(writer.id));
    for (const socket of sockets) {
      const { person } = seatOf(socket);
      if (person === writer.id || blockers.has(person)) continue;
      send(socket, { t: "post", god, followed: followers.has(person) });
    }
  }

  private sendAgain(socket: WebSocket) {
    send(socket, { t: "again" });
    socket.close(1000);
  }

  // Reports

  report(viewer: Viewer, code: string, why: ReportReason, voice: number | null) {
    return this.answer(viewer, () => {
      const viewing = this.viewing(viewer);
      const { person } = viewing.reader;
      const row = this.visible(viewing, code);
      if (row.person === person?.id) throw new Problem("This is your own post.");
      if (row.state !== "") return null;
      const { account } = viewer;
      if (account !== null && !this.reporting.allows(account))
        throw new Problem("You reported a lot in a short time. Try again later.", 429);
      const now = Date.now();
      // Only those who hold a god count, and each god once. Anyone could be many without one.
      const counts = account !== null && voice !== null && !this.store.isShutOut(account);
      const count = counts ? this.store.report(row.id, this.secrets.reporter(voice), why) : 0;
      if (count >= REPORTS_TO_HIDE) {
        this.hidePost(row, now, false);
        return null;
      }
      const isCleared = this.store.recall(`cleared:${row.id}`) !== undefined;
      if (isCleared) return null;
      const isLater = !counts && this.meter.used("ai") > FOR_ANYONE;
      this.store.openCase(row.id, why, isLater ? midnight() : now);
      // A photo can do more harm than words, so it waits out of sight.
      if (row.photo && !isLater) {
        this.store.setState(row, "held");
        this.forgetBoard();
      }
      this.wake();
      return null;
    });
  }

  /** Nobody gets a post any more. `counts` says whether that is held against its writer. */
  private hidePost(row: PostRow, now: number, counts: boolean) {
    this.store.together(() => {
      this.store.strike(row, now, counts);
      if (row.state !== "hidden") this.store.setState(row, "hidden");
      this.store.closeCase(row.id);
      this.store.settleClaims(row.id, "gone");
      this.store.call(row.person, this.store.nextId(), row.id, "hidden");
      if (counts && this.store.strikesAgainst(row.person, now - WEEK) >= STRIKES_TO_MUTE)
        this.store.mute(row.person, now + WEEK);
    });
    this.tellAlert(row.person);
    if (row.parent === null) this.forgetBoard();
  }

  /** Everyone gets a post again. */
  private showPost(row: PostRow) {
    this.store.setState(row, "");
    if (row.parent === null) this.forgetBoard();
  }

  /** Lets the AI look at a post again. Nobody else reads it. */
  private async settle({ post, why, tries }: CaseRow, now: number) {
    const before = this.store.post(post);
    if (!before || before.state === "gone") return this.store.closeCase(post);
    let verdict;
    try {
      verdict = await this.verdictOn(before);
    } catch (error) {
      logFailure("A report", error);
      if (tries + 1 < CASE_TRIES)
        return this.store.postponeCase(post, now + 5 * MINUTE * 4 ** tries);
      verdict = "ok";
    }
    const row = this.store.post(post);
    if (!row || row.state === "gone" || row.state === "hidden") return this.store.closeCase(post);
    if (verdict === "bad") return this.hidePost(row, now, why !== "claim");
    this.store.closeCase(post);
    // Whoever reports it now again gets nowhere, unless it is several.
    this.store.keep(`cleared:${post}`, now);
    // A claim that holds the post does so until its writer objects, maybe while the AI looked at it
    // for another reason. Those that only waited for the AI have their answer.
    const held = this.store.claimsOn(post).filter(({ state }) => state === "held");
    if (held.length && !held.some(({ objected }) => objected))
      return this.store.settleWaiting(post);
    this.store.settleClaims(post, "kept");
    if (row.state === "held") this.showPost(row);
  }

  private async verdictOn(row: PostRow) {
    const { text } = new Viewing(this.store, this.secrets, "", NOBODY).bodyOf(row);
    if (text !== undefined) {
      this.meter.countAi("text");
      if ((await this.judge.text(text)) === "bad") return "bad";
    }
    const photo = row.photo ? this.store.photo(row.photo) : undefined;
    if (!photo) return "ok";
    const jpeg = await this.photos.open(
      photo.id,
      this.secrets.open(photo.key, photoPlace(photo.id)),
    );
    if (!jpeg) return "ok";
    this.meter.countAi("photo");
    return this.judge.photo(jpeg);
  }

  // Claims

  claim(code: string, why: ClaimReason, place: string) {
    return this.answer({ rehearsal: this.rehearsal }, (): string => {
      const row = this.store.postCalled(code);
      if (!row || row.state === "gone" || row.state === "hidden")
        throw new Problem("There is no such post. It may be gone already.", 404);
      const now = Date.now();
      const day = today(now);
      const [here, all] = [`claims:${day}:${this.secrets.placeOn(day, place)}`, `claims:${day}`];
      if (Number(this.store.recall(here) ?? 0) >= CLAIMS_EACH)
        throw new Problem("That was a lot for one day. Try again tomorrow.", 429);
      const before = this.store.claimsOn(row.id);
      const isHeld = before.some(({ state }) => state === "held");
      const isMany = !isHeld && Number(this.store.recall(all) ?? 0) >= CLAIMS_IN_ALL;
      // The AI already found that it is fine, after its writer objected or because so many came.
      const isSettled =
        before.some(({ state, objected }) => state === "kept" && objected) ||
        (isMany && this.store.recall(`cleared:${row.id}`) !== undefined);
      const state = isSettled ? "kept" : isMany ? "waiting" : "held";
      const claim = this.secrets.codeFor("claim", row.id, now, crypto.randomUUID());
      const until = state === "held" ? now + MONTH : null;
      this.store.together(() => {
        this.store.add(here, 1);
        this.store.add(all, 1);
        this.store.addClaim({ code: claim, post: row.id, why, at: now, until, state });
        const isLater = this.meter.used("ai") > FOR_ANYONE;
        if (state === "waiting") this.store.openCase(row.id, "claim", isLater ? midnight() : now);
        if (state !== "held" || row.state !== "") return;
        this.store.setState(row, "held");
        this.store.call(row.person, this.store.nextId(), row.id, "held");
      });
      this.wake();
      if (state === "held") {
        this.tellAlert(row.person);
        if (row.parent === null) this.forgetBoard();
      }
      return claim;
    });
  }

  claimed(claim: string) {
    return this.answer({ rehearsal: this.rehearsal }, (): Claim => {
      const row = this.store.claim(claim);
      if (!row) throw new Problem("There is no such claim.", 404);
      const { state, at, until } = row;
      return { state, at, ...(until === null ? {} : { until }) };
    });
  }

  object(viewer: Viewer, code: string) {
    return this.answer(viewer, () => {
      const person = this.personOf(viewer);
      const row = this.store.postCalled(code);
      if (!row || row.person !== person?.id || row.state !== "held")
        throw new Problem(NOT_THERE, 404);
      this.store.objectTo(row.id);
      this.store.openCase(row.id, "objection", Date.now());
      this.wake();
      return null;
    });
  }

  // Gaia's own accounts

  async numbers(): Promise<Numbers> {
    const day = Date.parse(today());
    const used = (resource: "written" | "read" | "ai") => Math.min(1, this.meter.used(resource));
    return {
      posts: this.store.countPosts(day),
      writers: this.store.countWriters(day),
      hidden: this.store.countHidden(day),
      people: this.store.countPeople(),
      photos: { bytes: this.store.photoBytes(), most: MOST_PHOTO_BYTES },
      used: { rows: used("written"), reads: used("read"), ai: used("ai") },
      shutOut: this.store.allShutOut(),
      switches: { reading: this.isOn("reading"), writing: this.isOn("writing") },
    };
  }

  async setSwitch(which: Switch, on: boolean) {
    if (on) this.store.forget(`${which}:off`);
    else this.store.keep(`${which}:off`, Date.now());
  }

  hide(code: string, on: boolean) {
    return this.answer({ rehearsal: this.rehearsal }, () => {
      const row = this.store.postCalled(code);
      if (!row || row.state === "gone") throw new Problem("There is no such post.", 404);
      const now = Date.now();
      if (on && row.state !== "hidden") this.hidePost(row, now, false);
      if (on || row.state === "") return null;
      this.store.together(() => {
        this.store.absolve(row.id);
        if (this.store.strikesAgainst(row.person, now - WEEK) < STRIKES_TO_MUTE)
          this.store.mute(row.person, 0);
        this.showPost(row);
      });
      return null;
    });
  }

  shutOut(id: number, on: boolean) {
    return this.answer({ rehearsal: this.rehearsal }, () => {
      const person = this.store.person(id);
      if (!person) throw new Problem("There is nobody with this number.", 404);
      if (person.official) throw new Problem("This is an account of Gaia itself.", 409);
      if (on) {
        this.store.shutOut(person);
        this.leave(person);
      } else this.store.letIn(id);
      return null;
    });
  }

  // Who is who

  async cover(account: string) {
    if (this.store.cover(account) && !this.rehearsal) await this.signOut(account);
  }

  /** What someone's browsers show may not be for them any more. */
  private startAgain(person: number) {
    for (const socket of this.ctx.getWebSockets(tagOf(person))) this.sendAgain(socket);
  }

  async signOut(account: string, session?: string) {
    for (const socket of this.ctx.getWebSockets(accountTag(account)))
      if (session === undefined || seatOf(socket).session === session) this.sendAgain(socket);
  }

  async compare({ madeAt, ours, sessions, rehearsal }: Census) {
    if (!rehearsal) this.endRehearsal();
    for (const account of ours) await this.cover(account);
    const live = new Set(sessions);
    for (const socket of this.ctx.getWebSockets()) {
      const { session, since } = seatOf(socket);
      // Whoever came in about when the list was made may be missing from it.
      if (since < madeAt - MINUTE && !live.has(session)) this.sendAgain(socket);
    }
    this.countRows();
  }

  // Leaving, and time

  async erase(account: string) {
    const person = this.store.personWith(account);
    if (person && person.erased_at === null) this.leave(person);
  }

  /**
   * Someone leaves for good, with everything they wrote. From now on nobody gets any of it, and the
   * alarm deletes it piece by piece: a lot at once would use up what everyone has for a day.
   */
  private leave(person: PersonRow) {
    this.store.together(() => {
      this.store.erase(person.id);
      this.store.keep(`leaving:${person.id}`, Date.now());
    });
    this.forgetBoard();
    this.startAgain(person.id);
    this.wake();
  }

  /** Deletes some of what those who left had written and done. The rest comes with the next alarm. */
  private clearAfter() {
    // Nobody can see any of it any more, so it can wait until there is a new share.
    if (this.meter.isUp("written")) return;
    for (const person of this.store.leaving()) {
      const posts = this.store.postsBy(person, CLEARED_AT_ONCE);
      for (const row of posts) this.removePost(row);
      const isAll = this.store.together(() => this.store.clearDeeds(person, CLEARED_AT_ONCE));
      if (posts.length === CLEARED_AT_ONCE || !isAll) return;
      this.deletePhotos(this.store.dropPhotos("person = ?", person));
      this.store.forget(`leaving:${person}`);
    }
  }

  /** When there is something to do that nobody asks for. */
  private nextDue = () =>
    Math.min(
      this.store.leaving().length && !this.meter.isUp("written") ? Date.now() : FAR_FUTURE,
      this.store.nextCase() ?? FAR_FUTURE,
      this.store.nextClaim() ?? FAR_FUTURE,
      midnight(),
    );

  /** Sets the alarm, unless it goes off in time anyway. */
  private wake() {
    const set = async () => {
      const next = await this.ctx.storage.getAlarm();
      const due = this.nextDue();
      if (next === null || next > due) await this.ctx.storage.setAlarm(due);
      this.isWatched = true;
    };
    this.ctx.waitUntil(set().catch((error: unknown) => logFailure("An alarm", error)));
  }

  override async alarm() {
    const now = Date.now();
    this.isWatched = false;
    try {
      // Without a share of the AI, they wait for the next one.
      if (this.meter.isUp("ai")) this.store.postponeAll(now, midnight());
      const cases = this.store.casesDue(now, CASES_AT_ONCE);
      await Promise.all(cases.map((one) => this.settle(one, now)));
      this.endClaims(now);
      this.clearAfter();
      if (this.store.recall("day") !== today(now)) {
        this.startDay(now);
        await this.deleteLeftovers();
      }
    } finally {
      this.countRows();
    }
    await this.ctx.storage.setAlarm(Math.max(now + SECOND, this.nextDue()));
    this.isWatched = true;
  }

  /** Nobody objected for a month, so what was held is hidden for good. */
  private endClaims(now: number) {
    for (const post of new Set(this.store.claimsEnding(now).map((claim) => claim.post))) {
      const row = this.store.post(post);
      if (row?.state === "held") this.hidePost(row, now, false);
      else this.store.settleClaims(post, "gone");
    }
  }

  private startDay(now: number) {
    const before = [1, 2, 3].map((days) => today(now - days * DAY));
    this.meter.tidy(before);
    this.store.forgetDays(before);
    this.deletePhotos(this.store.dropUnusedPhotos(now - DAY));
    // Nobody can have these back any more, so nothing of them stays.
    for (const row of this.store.longHidden(now - MONTH, 200)) this.removePost(row);
    this.store.forgetStrikes(now - MONTH - DAY);
    this.store.forgetCleared(now - MONTH);
    this.store.loseTrack(now - 3 * MONTH);
    this.store.keep("day", today(now));
  }

  /** The god of whoever wrote a post, for the preview of a link to it. */
  async preview(code: string): Promise<number | null> {
    const row = this.store.postCalled(code);
    if (!row || row.state !== "" || !this.isOn("reading")) return null;
    const person = this.store.person(row.person);
    this.countRows();
    return person && person.erased_at === null ? person.god : null;
  }
}

/** For reading a post without anyone looking at it. */
const NOBODY: Reader = {
  person: undefined,
  covered: true,
  blocked: new Set(),
  rehearsal: false,
};

/** Like `idIn`, for lists that go up. */
const countAfter = (after: string | null) => {
  const id = Number(after);
  return Number.isSafeInteger(id) && id > 0 ? id : 0;
};
