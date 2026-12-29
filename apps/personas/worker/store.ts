import type { Audience, Claim, ClaimReason, ReportReason } from "@gaiaprotocol/personas";
import type { Actor } from "@gaiaprotocol/personas/backstage";

/*
 * The tables. A list of steps, each of which runs once in every database, so never change one
 * that has been deployed: add another.
 *
 * The Workers Free plan has a hundred thousand rows a day to write, for all of our apps, and every
 * index of a table counts as one more. So there are only those that are read all the time.
 */
const STEPS = [
  `
CREATE TABLE people (
  id INTEGER PRIMARY KEY,
  account TEXT UNIQUE,                 -- the account in gaia-api; null once nothing leads back to them
  god INTEGER NOT NULL,                -- their face when they last did something, for link previews
  official INTEGER NOT NULL,
  covered INTEGER NOT NULL,            -- never gets what others write
  since INTEGER NOT NULL,              -- when they first did something here, or came back after leaving
  wrote_at INTEGER,                    -- when they first posted
  about BLOB,                          -- sealed
  about_length INTEGER NOT NULL DEFAULT 0,
  audience TEXT NOT NULL DEFAULT 'all',
  pinned INTEGER,
  posts INTEGER NOT NULL DEFAULT 0,
  laurels INTEGER NOT NULL DEFAULT 0,  -- on those posts of theirs that everyone sees
  following INTEGER NOT NULL DEFAULT 0,
  followers INTEGER NOT NULL DEFAULT 0,
  seen INTEGER NOT NULL DEFAULT 0,     -- the alerts up to here
  muted_until INTEGER NOT NULL DEFAULT 0,
  erased_at INTEGER                    -- when they took back everything; null again once they return
);

-- Accounts that never get what others write, also those that have done nothing here so far.
CREATE TABLE covered (account TEXT PRIMARY KEY) WITHOUT ROWID;

-- The wallets that people came in with, under the names gaia-api has for them, and who was the
-- last to have each.
CREATE TABLE wallets (
  wallet TEXT PRIMARY KEY,
  person INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX wallets_person ON wallets (person);

CREATE TABLE posts (
  id INTEGER PRIMARY KEY,              -- when it was written, in milliseconds, or right after the one before
  code TEXT NOT NULL UNIQUE,           -- what its address ends with
  person INTEGER NOT NULL,
  body BLOB,                           -- sealed JSON; null when it was taken back
  length INTEGER NOT NULL,             -- in characters
  proclaimed INTEGER NOT NULL,
  photo TEXT,
  parent INTEGER,                      -- the post that it answers
  quote INTEGER,
  audience TEXT NOT NULL,
  replies INTEGER NOT NULL DEFAULT 0,
  laurels INTEGER NOT NULL DEFAULT 0,
  encores INTEGER NOT NULL DEFAULT 0,  -- quotes included
  swept INTEGER NOT NULL DEFAULT 0,    -- put away by whoever wrote the post that it answers
  state TEXT NOT NULL DEFAULT ''       -- gone, hidden or held
);
-- Someone may write thousands of answers and two posts, or the other way around. Their page reads
-- one kind without going through the other.
CREATE INDEX posts_person_tops ON posts (person) WHERE parent IS NULL;
CREATE INDEX posts_person_answers ON posts (person) WHERE parent IS NOT NULL;
CREATE INDEX posts_top ON posts (id) WHERE parent IS NULL;
CREATE INDEX posts_parent ON posts (parent) WHERE parent IS NOT NULL;

CREATE TABLE laurels (
  person INTEGER NOT NULL,
  post INTEGER NOT NULL,
  at INTEGER NOT NULL,
  owner INTEGER NOT NULL,              -- who wrote the post
  PRIMARY KEY (person, post)
) WITHOUT ROWID;
CREATE INDEX laurels_owner ON laurels (owner, at);

-- Their ids come from the same row of numbers as those of posts, so timelines can put both in order.
CREATE TABLE encores (
  id INTEGER PRIMARY KEY,
  person INTEGER NOT NULL,
  post INTEGER NOT NULL,
  owner INTEGER NOT NULL
);
CREATE UNIQUE INDEX encores_post ON encores (person, post);
CREATE INDEX encores_person ON encores (person);
CREATE INDEX encores_owner ON encores (owner);

CREATE TABLE bookmarks (
  person INTEGER NOT NULL,
  post INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (person, post)
) WITHOUT ROWID;
CREATE INDEX bookmarks_at ON bookmarks (person, at);

CREATE TABLE follows (
  person INTEGER NOT NULL,
  followed INTEGER NOT NULL,
  at INTEGER NOT NULL,
  PRIMARY KEY (person, followed)
) WITHOUT ROWID;
CREATE INDEX follows_followed ON follows (followed, at);

CREATE TABLE blocks (
  person INTEGER NOT NULL,
  blocked INTEGER NOT NULL,
  PRIMARY KEY (person, blocked)
) WITHOUT ROWID;
CREATE INDEX blocks_blocked ON blocks (blocked);

-- Posts that someone should hear of: they were answered, quoted or called by name, or something
-- became of a post of their own.
CREATE TABLE calls (
  person INTEGER NOT NULL,
  at INTEGER NOT NULL,
  post INTEGER NOT NULL,
  why TEXT NOT NULL,
  PRIMARY KEY (person, at)
) WITHOUT ROWID;

-- Tags are words too. A tag is found by a fingerprint of it that only we can make.
CREATE TABLE tags (
  tag TEXT NOT NULL,
  post INTEGER NOT NULL,
  PRIMARY KEY (tag, post)
) WITHOUT ROWID;
CREATE INDEX tags_post ON tags (post);
CREATE TABLE tag_names (
  tag TEXT PRIMARY KEY,
  name BLOB NOT NULL                   -- sealed
) WITHOUT ROWID;

CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  person INTEGER NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  bytes INTEGER NOT NULL,
  at INTEGER NOT NULL,
  key BLOB NOT NULL,                   -- what opens the file, sealed
  post INTEGER                         -- null until it is in one
) WITHOUT ROWID;
CREATE INDEX photos_person ON photos (person, post, bytes);

-- Whoever reports may never have done anything else here. They are a fingerprint of a god that they
-- hold, because a wallet can go from one account to the next.
CREATE TABLE reports (
  post INTEGER NOT NULL,
  reporter TEXT NOT NULL,
  why TEXT NOT NULL,
  counts INTEGER NOT NULL DEFAULT 1,   -- 0 once Gaia showed the post again
  PRIMARY KEY (post, reporter)
) WITHOUT ROWID;

-- Posts that wait for the AI to look at them again.
CREATE TABLE cases (
  post INTEGER PRIMARY KEY,
  why TEXT NOT NULL,
  tries INTEGER NOT NULL,
  due INTEGER NOT NULL
);

-- One for every post that was hidden in the last week. It counts against its writer only when the
-- AI agreed: otherwise three people could silence anyone.
CREATE TABLE strikes (
  post INTEGER PRIMARY KEY,
  person INTEGER NOT NULL,
  at INTEGER NOT NULL,
  counts INTEGER NOT NULL
);

-- What people say violates their rights. Nobody writes why in words, and nobody says who they are.
CREATE TABLE claims (
  code TEXT PRIMARY KEY,
  post INTEGER NOT NULL,
  why TEXT NOT NULL,
  at INTEGER NOT NULL,
  until INTEGER,
  state TEXT NOT NULL,                 -- waiting, held, kept or gone
  objected INTEGER NOT NULL DEFAULT 0
) WITHOUT ROWID;
CREATE INDEX claims_post ON claims (post);
CREATE INDEX claims_until ON claims (until) WHERE state = 'held' AND NOT objected;

-- Those whom Gaia shut out, and the god that was their face.
CREATE TABLE shut_out (
  person INTEGER PRIMARY KEY,
  god INTEGER NOT NULL,
  at INTEGER NOT NULL
);

-- What someone did on their last day here.
CREATE TABLE spending (
  person INTEGER PRIMARY KEY,
  day TEXT NOT NULL,
  posts INTEGER NOT NULL,
  photos INTEGER NOT NULL,
  laurels INTEGER NOT NULL,
  encores INTEGER NOT NULL,
  follows INTEGER NOT NULL
);

CREATE TABLE kept (key TEXT PRIMARY KEY, value) WITHOUT ROWID;
`,
];

export interface PersonRow {
  id: number;
  account: string | null;
  god: number;
  official: number;
  covered: number;
  since: number;
  wrote_at: number | null;
  about: ArrayBuffer | null;
  about_length: number;
  audience: Audience;
  pinned: number | null;
  posts: number;
  laurels: number;
  following: number;
  followers: number;
  seen: number;
  muted_until: number;
  erased_at: number | null;
}

export interface PostRow {
  id: number;
  code: string;
  person: number;
  body: ArrayBuffer | null;
  length: number;
  proclaimed: number;
  photo: string | null;
  parent: number | null;
  quote: number | null;
  audience: Audience;
  replies: number;
  laurels: number;
  encores: number;
  swept: number;
  state: "" | "gone" | "hidden" | "held";
}

export interface PhotoRow {
  id: string;
  person: number;
  width: number;
  height: number;
  bytes: number;
  at: number;
  key: ArrayBuffer;
  post: number | null;
}

/** A line of a timeline: a post, or the encore that someone gave one. */
export interface LineRow {
  id: number;
  person: number;
  post: number;
  encore: number;
}

export type CallReason = "reply" | "quote" | "name" | "hidden" | "held";
export interface CallRow {
  at: number;
  post: number;
  why: CallReason;
}
/** Someone did something with a post of someone else. */
export interface DeedRow {
  person: number;
  post: number;
  at: number;
}

export interface CaseRow {
  post: number;
  why: string;
  tries: number;
}

export interface ClaimRow {
  code: string;
  post: number;
  why: ClaimReason;
  at: number;
  until: number | null;
  state: Claim["state"];
  objected: number;
}

const ALLOWANCES = ["posts", "photos", "laurels", "encores", "follows"] as const;
export type Allowance = (typeof ALLOWANCES)[number];
type SpendingRow = { day: string } & Record<Allowance, number>;

type Value = string | number | null | ArrayBuffer | Uint8Array;
/** For a list of words in a query, with `listOf` them. */
const ONE_OF = "IN (SELECT value FROM json_each(?))";
const listOf = (words: Iterable<string>) => JSON.stringify([...words]);
/**
 * The same for our own numbers. They go into the query itself: what comes out of a list like the
 * one above counts as rows that were read, and timelines read many.
 */
const among = (ids: Iterable<number>) => `IN (${[...ids].map(Number).join(", ")})`;

export const SECOND = 1_000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;
export const today = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);

/** Everything Personas keeps, in the SQLite database of the timeline. */
export class Store {
  private readonly sql: SqlStorage;
  /** The number of the newest post or encore. */
  private last = 0;
  /** Rows read and written since the timeline woke up. */
  readonly used = { read: 0, written: 0 };

  constructor(private readonly storage: DurableObjectStorage) {
    this.sql = storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS steps (done_at INTEGER NOT NULL)");
    const done = this.count("SELECT count(*) AS n FROM steps");
    for (const step of STEPS.slice(done))
      this.together(() => {
        this.sql.exec(step);
        this.run("INSERT INTO steps VALUES (?)", Date.now());
      });
    this.last = Math.max(
      this.count("SELECT max(id) AS n FROM posts"),
      this.count("SELECT max(id) AS n FROM encores"),
    );
  }

  private all<Row>(query: string, ...values: Value[]): Row[] {
    const cursor = this.sql.exec(query, ...(values as SqlStorageValue[]));
    const rows = cursor.toArray() as Row[];
    this.used.read += cursor.rowsRead;
    this.used.written += cursor.rowsWritten;
    return rows;
  }

  private one = <Row>(query: string, ...values: Value[]): Row | undefined =>
    this.all<Row>(query, ...values)[0];

  /** The number that a query calls n, or 0 when there is none. */
  private count = (query: string, ...values: Value[]) =>
    this.one<{ n: number | null }>(query, ...values)?.n ?? 0;

  private run = (query: string, ...values: Value[]) => void this.all(query, ...values);

  /** Does all of it or, when something throws, nothing. */
  together = <T>(work: () => T): T => this.storage.transactionSync(work);

  /** A number after all others, which is also the time. */
  nextId(): number {
    this.last = Math.max(this.last + 1, Date.now());
    return this.last;
  }

  recall = (key: string) =>
    this.one<{ value: string | number }>("SELECT value FROM kept WHERE key = ?", key)?.value;
  keep = (key: string, value: string | number) =>
    this.run("INSERT OR REPLACE INTO kept (key, value) VALUES (?, ?)", key, value);
  /** Adds to a number that is kept. */
  add = (key: string, more: number) =>
    this.run(
      "INSERT INTO kept (key, value) VALUES (?, ?) ON CONFLICT DO UPDATE SET value = value + excluded.value",
      key,
      more,
    );
  forget = (key: string) => this.run("DELETE FROM kept WHERE key = ?", key);

  // People

  person = (id: number) => this.one<PersonRow>("SELECT * FROM people WHERE id = ?", id);
  personWith = (account: string) =>
    this.one<PersonRow>("SELECT * FROM people WHERE account = ?", account);
  people = (ids: Iterable<number>) =>
    this.all<PersonRow>(`SELECT * FROM people WHERE id ${among(ids)}`);
  peopleWith = (accounts: string[]) =>
    accounts.length
      ? this.all<PersonRow>(`SELECT * FROM people WHERE account ${ONE_OF}`, listOf(accounts))
      : [];
  countPeople = () => this.count("SELECT count(*) AS n FROM people WHERE erased_at IS NULL");

  /**
   * Someone does something here, maybe for the first time. Whoever had another account with one of
   * their wallets before is still the same human: what was decided about them holds all the same,
   * or a new account would be the way around it.
   */
  arrive(actor: Actor, now: number): PersonRow {
    const known = this.personWith(actor.account);
    const wallets = actor.wallets.map((wallet) => ({ wallet, before: this.lastWith(wallet) }));
    const fresh = wallets.filter(({ before }) => before === undefined || before !== known?.id);
    const covered = Number(actor.covered || this.isCovered(actor.account));
    const isSame =
      known &&
      known.erased_at === null &&
      known.god === actor.god.id &&
      known.official === Number(actor.official) &&
      known.covered >= covered;
    if (isSame && !fresh.length) return known;
    return this.together(() => {
      const [arrived] = this.all<PersonRow>(
        `INSERT INTO people (account, god, official, covered, since) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT (account) DO UPDATE SET
           god = excluded.god, official = excluded.official,
           covered = max(covered, excluded.covered),
           since = iif(erased_at IS NULL, since, excluded.since), erased_at = NULL
         RETURNING *`,
        actor.account,
        actor.god.id,
        Number(actor.official),
        covered,
        now,
      );
      if (!arrived) throw new Error("A person was not kept");
      const { id } = arrived;
      for (const { wallet } of fresh)
        this.run("INSERT OR REPLACE INTO wallets (wallet, person) VALUES (?, ?)", wallet, id);
      const earlier = new Set(fresh.flatMap(({ before }) => before ?? []));
      for (const one of earlier) this.takeAfter(id, one);
      return (earlier.size ? this.person(id) : undefined) ?? arrived;
    });
  }

  private lastWith = (wallet: string) =>
    this.one<{ person: number }>("SELECT person FROM wallets WHERE wallet = ?", wallet)?.person;

  private takeAfter(person: number, earlier: number) {
    this.run(
      `INSERT OR IGNORE INTO blocks (person, blocked)
       SELECT person, ? FROM blocks WHERE blocked = ? AND person <> ?`,
      person,
      earlier,
      person,
    );
    this.run(
      `UPDATE people SET covered = max(people.covered, was.covered),
         muted_until = max(people.muted_until, was.muted_until)
       FROM people AS was WHERE was.id = ? AND people.id = ?`,
      earlier,
      person,
    );
    this.run("UPDATE strikes SET person = ? WHERE person = ?", person, earlier);
    // What one of them did today, the other did too.
    const most = ALLOWANCES.map(
      (one) => `${one} = max(excluded.${one}, iif(day = excluded.day, ${one}, 0))`,
    );
    this.run(
      `INSERT INTO spending SELECT ?, day, ${ALLOWANCES.join(", ")} FROM spending WHERE person = ?
       ON CONFLICT DO UPDATE SET ${most.join(", ")}, day = excluded.day WHERE excluded.day >= day`,
      person,
      earlier,
    );
  }

  /** Whether an account is covered that may never have done anything here. */
  isCovered = (account: string) =>
    this.count("SELECT count(*) AS n FROM covered WHERE account = ?", account) > 0;
  /** From now on. Says whether that is news. */
  cover(account: string): boolean {
    const isNew = !this.isCovered(account);
    if (isNew) this.run("INSERT INTO covered (account) VALUES (?)", account);
    if (this.personWith(account)?.covered !== 0) return isNew;
    this.run("UPDATE people SET covered = 1 WHERE account = ?", account);
    return true;
  }
  mute = (person: number, until: number) =>
    this.run("UPDATE people SET muted_until = ? WHERE id = ?", until, person);
  setAbout = (person: number, about: Uint8Array | null, length: number) =>
    this.run("UPDATE people SET about = ?, about_length = ? WHERE id = ?", about, length, person);
  setAudience = (person: number, audience: Audience) =>
    this.run("UPDATE people SET audience = ? WHERE id = ?", audience, person);
  setPinned = (person: number, post: number | null) =>
    this.run("UPDATE people SET pinned = ? WHERE id = ?", post, person);
  setSeen = (person: number, upTo: number) =>
    this.run("UPDATE people SET seen = ? WHERE id = ? AND seen < ?", upTo, person, upTo);

  /**
   * Whether Gaia shut someone out, with this account or with another one that had a wallet of
   * theirs. Ask before they arrive: from then on their wallets are those of the new account.
   */
  isShutOut = (account: string, wallets: readonly string[] = []) =>
    this.count(
      `SELECT count(*) AS n FROM shut_out WHERE person IN (
         SELECT id FROM people WHERE account = ?
         UNION SELECT person FROM wallets WHERE wallet ${ONE_OF})`,
      account,
      listOf(wallets),
    ) > 0;
  shutOut = ({ id, god }: PersonRow) =>
    this.run(
      "INSERT OR IGNORE INTO shut_out (person, god, at) VALUES (?, ?, ?)",
      id,
      god,
      Date.now(),
    );
  letIn = (person: number) => this.run("DELETE FROM shut_out WHERE person = ?", person);
  allShutOut = () =>
    this.all<{ id: number; god: number; at: number }>(
      "SELECT person AS id, god, at FROM shut_out ORDER BY at DESC",
    );

  /** What someone did today, or on another day. */
  spent(person: number, day: string): Record<Allowance, number> {
    const row = this.one<SpendingRow>("SELECT * FROM spending WHERE person = ?", person);
    return row?.day === day ? row : { posts: 0, photos: 0, laurels: 0, encores: 0, follows: 0 };
  }
  spend(person: number, day: string, what: Allowance, more: number) {
    const spent = { ...this.spent(person, day) };
    spent[what] += more;
    this.run(
      `INSERT OR REPLACE INTO spending (person, day, ${ALLOWANCES.join(", ")})
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      person,
      day,
      ...ALLOWANCES.map((one) => spent[one]),
    );
  }

  // Posts

  post = (id: number) => this.one<PostRow>("SELECT * FROM posts WHERE id = ?", id);
  postCalled = (code: string) => this.one<PostRow>("SELECT * FROM posts WHERE code = ?", code);
  posts = (ids: Iterable<number>) =>
    this.all<PostRow>(`SELECT * FROM posts WHERE id ${among(ids)}`);

  addPost(post: {
    id: number;
    code: string;
    person: number;
    body: Uint8Array;
    length: number;
    proclaimed: boolean;
    photo: string | null;
    parent: number | null;
    quote: number | null;
    audience: Audience;
  }): PostRow {
    const [row] = this.all<PostRow>(
      `INSERT INTO posts
         (id, code, person, body, length, proclaimed, photo, parent, quote, audience)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      post.id,
      post.code,
      post.person,
      post.body,
      post.length,
      Number(post.proclaimed),
      post.photo,
      post.parent,
      post.quote,
      post.audience,
    );
    if (!row) throw new Error("A post was not kept");
    this.run(
      "UPDATE people SET posts = posts + 1, wrote_at = coalesce(wrote_at, ?) WHERE id = ?",
      post.id,
      post.person,
    );
    this.countOn(row, 1);
    return row;
  }

  /** Counts a post on the ones that it answers and quotes, or takes it off again. */
  private countOn(row: PostRow, by: 1 | -1) {
    if (row.parent !== null)
      this.run("UPDATE posts SET replies = replies + ? WHERE id = ?", by, row.parent);
    if (row.quote !== null)
      this.run("UPDATE posts SET encores = encores + ? WHERE id = ?", by, row.quote);
  }

  /** Nothing of the post stays but its place. Answers the photo that has to go. */
  takeBack(row: PostRow): string[] {
    this.run(
      "UPDATE posts SET body = NULL, length = 0, photo = NULL, quote = NULL, state = 'gone' WHERE id = ?",
      row.id,
    );
    this.run("UPDATE people SET posts = max(0, posts - 1) WHERE id = ?", row.person);
    this.run("UPDATE people SET pinned = NULL WHERE id = ? AND pinned = ?", row.person, row.id);
    if (row.state === "") {
      this.countOn(row, -1);
      this.countLaurels(row, -row.laurels);
    }
    const tags = this.all<{ tag: string }>("DELETE FROM tags WHERE post = ? RETURNING tag", row.id);
    // A tag is what people wrote, so nothing of it stays once nobody uses it.
    for (const { tag } of tags)
      this.run(
        "DELETE FROM tag_names WHERE tag = ? AND NOT EXISTS (SELECT 1 FROM tags WHERE tag = ?)",
        tag,
        tag,
      );
    return this.dropPhotos("id = ?", row.photo ?? "");
  }

  /** Nobody but its writer gets a post any more, or everyone does again. */
  setState(row: PostRow, state: "" | "hidden" | "held") {
    this.run("UPDATE posts SET state = ? WHERE id = ?", state, row.id);
    if ((row.state === "") === (state === "")) return;
    const by = state === "" ? 1 : -1;
    this.countOn(row, by);
    this.countLaurels(row, by * row.laurels);
  }

  private countLaurels({ person }: PostRow, by: number) {
    if (by) this.run("UPDATE people SET laurels = max(0, laurels + ?) WHERE id = ?", by, person);
  }

  sweep = (post: number, on: boolean) =>
    this.run("UPDATE posts SET swept = ? WHERE id = ?", Number(on), post);

  /** Everything that someone wrote, some at a time. */
  postsBy = (person: number, count: number) =>
    this.all<PostRow>(
      `SELECT * FROM posts WHERE person = ? AND parent IS NULL AND state <> 'gone'
       UNION ALL SELECT * FROM posts WHERE person = ? AND parent IS NOT NULL AND state <> 'gone'
       LIMIT ?`,
      person,
      person,
      count,
    );

  // Timelines

  /** The newest posts that are no answers, with what tells how much people like them. */
  newest = (count: number) =>
    this.all<Pick<PostRow, "id" | "person" | "laurels" | "encores" | "replies">>(
      `SELECT id, person, laurels, encores, replies FROM posts
       WHERE parent IS NULL AND state = '' ORDER BY id DESC LIMIT ?`,
      count,
    );
  topsBefore = (before: number, count: number) =>
    this.all<LineRow>(
      `SELECT id, person, id AS post, 0 AS encore FROM posts
       WHERE parent IS NULL AND state = '' AND id < ? ORDER BY id DESC LIMIT ?`,
      before,
      count,
    );
  /** Posts and encores of everyone, newest first. */
  linesBefore = (before: number, count: number) =>
    this.all<LineRow>(
      `SELECT id, person, id AS post, 0 AS encore FROM posts
       WHERE parent IS NULL AND state = '' AND id < ?
       UNION ALL SELECT id, person, post, 1 FROM encores WHERE id < ?
       ORDER BY id DESC LIMIT ?`,
      before,
      before,
      count,
    );
  linesOf = (person: number, before: number, count: number) =>
    this.all<LineRow>(
      `SELECT id, person, id AS post, 0 AS encore FROM posts
       WHERE person = ? AND parent IS NULL AND state <> 'gone' AND id < ?
       UNION ALL SELECT id, person, post, 1 FROM encores WHERE person = ? AND id < ?
       ORDER BY id DESC LIMIT ?`,
      person,
      before,
      person,
      before,
      count,
    );
  repliesOf = (person: number, before: number, count: number) =>
    this.all<LineRow>(
      `SELECT id, person, id AS post, 0 AS encore FROM posts
       WHERE person = ? AND parent IS NOT NULL AND state <> 'gone' AND id < ?
       ORDER BY id DESC LIMIT ?`,
      person,
      before,
      count,
    );
  photosOf = (person: number, before: number, count: number) =>
    this.all<LineRow>(
      `SELECT post AS id, person, post, 0 AS encore FROM photos
       WHERE person = ? AND post < ? ORDER BY post DESC LIMIT ?`,
      person,
      before,
      count,
    );
  /** Who wrote each of the posts since a moment, up to a number of them. */
  writersSince = (since: number, count: number) =>
    this.all<{ person: number }>(
      `SELECT person FROM posts WHERE parent IS NULL AND state = '' AND id > ?
       ORDER BY id DESC LIMIT ?`,
      since,
      count,
    ).map(({ person }) => person);
  /** Answers to a post: those of its writer first, then those that people like. */
  answersTo = (post: Pick<PostRow, "id" | "person">, from: number, count: number) =>
    this.all<{ id: number }>(
      `SELECT id FROM posts WHERE parent = ? AND NOT swept AND (state = '' OR replies > 0)
       ORDER BY person <> ?, laurels + 2 * encores + replies DESC, id LIMIT ? OFFSET ?`,
      post.id,
      post.person,
      count,
      from,
    ).map(({ id }) => id);
  /** The first answer to a post by one of two people. */
  answerBy = (post: number, one: number, other: number) =>
    this.one<{ id: number }>(
      `SELECT id FROM posts WHERE parent = ? AND person IN (?, ?) AND state = '' AND NOT swept
       ORDER BY id LIMIT 1`,
      post,
      one,
      other,
    )?.id;

  // What people do with posts

  /** The posts among these with a laurel, an encore or a bookmark of someone. */
  marksOf(person: number, posts: Iterable<number>) {
    const theirs = among(posts);
    const those = (table: "laurels" | "encores" | "bookmarks") =>
      new Set(
        this.all<{ post: number }>(
          `SELECT post FROM ${table} WHERE person = ? AND post ${theirs}`,
          person,
        ).map(({ post }) => post),
      );
    return { laurel: those("laurels"), encore: those("encores"), bookmark: those("bookmarks") };
  }

  /** Each of these says whether it changed anything. */
  giveLaurel(person: number, post: PostRow, on: boolean): boolean {
    const { id, person: owner } = post;
    const changed = on
      ? this.all(
          `INSERT OR IGNORE INTO laurels (person, post, at, owner) VALUES (?, ?, ?, ?)
           RETURNING post`,
          person,
          id,
          Date.now(),
          owner,
        )
      : this.all("DELETE FROM laurels WHERE person = ? AND post = ? RETURNING post", person, id);
    if (!changed.length) return false;
    this.run("UPDATE posts SET laurels = laurels + ? WHERE id = ?", on ? 1 : -1, id);
    if (post.state === "") this.countLaurels(post, on ? 1 : -1);
    return true;
  }
  giveEncore(person: number, { id, person: owner }: PostRow, on: boolean): boolean {
    const changed = on
      ? this.all(
          `INSERT OR IGNORE INTO encores (id, person, post, owner) VALUES (?, ?, ?, ?)
           RETURNING post`,
          this.nextId(),
          person,
          id,
          owner,
        )
      : this.all("DELETE FROM encores WHERE person = ? AND post = ? RETURNING post", person, id);
    if (!changed.length) return false;
    this.run("UPDATE posts SET encores = encores + ? WHERE id = ?", on ? 1 : -1, id);
    return true;
  }
  bookmark = (person: number, post: number, on: boolean) =>
    on
      ? this.run(
          "INSERT OR IGNORE INTO bookmarks (person, post, at) VALUES (?, ?, ?)",
          person,
          post,
          Date.now(),
        )
      : this.run("DELETE FROM bookmarks WHERE person = ? AND post = ?", person, post);
  bookmarksOf = (person: number, before: number, count: number) =>
    this.all<{ post: number; at: number }>(
      "SELECT post, at FROM bookmarks WHERE person = ? AND at < ? ORDER BY at DESC LIMIT ?",
      person,
      before,
      count,
    );

  // Who follows whom

  follow(person: number, followed: number, on: boolean): boolean {
    const changed = on
      ? this.all(
          `INSERT OR IGNORE INTO follows (person, followed, at) VALUES (?, ?, ?)
           RETURNING followed`,
          person,
          followed,
          Date.now(),
        )
      : this.all(
          "DELETE FROM follows WHERE person = ? AND followed = ? RETURNING followed",
          person,
          followed,
        );
    if (!changed.length) return false;
    const by = on ? 1 : -1;
    this.run("UPDATE people SET following = following + ? WHERE id = ?", by, person);
    this.run("UPDATE people SET followers = followers + ? WHERE id = ?", by, followed);
    return true;
  }
  follows = (person: number, followed: number) =>
    this.count(
      "SELECT count(*) AS n FROM follows WHERE person = ? AND followed = ?",
      person,
      followed,
    ) > 0;
  followedBy = (person: number) =>
    this.all<{ followed: number }>("SELECT followed FROM follows WHERE person = ?", person).map(
      ({ followed }) => followed,
    );
  /** Those of these people whom someone follows. */
  followedAmong = (person: number, people: Iterable<number>) =>
    this.all<{ followed: number }>(
      `SELECT followed FROM follows WHERE person = ? AND followed ${among(people)}`,
      person,
    ).map(({ followed }) => followed);
  /** Those of these people who follow someone. */
  followersAmong = (followed: number, people: Iterable<number>) =>
    this.all<{ person: number }>(
      `SELECT person FROM follows WHERE followed = ? AND person ${among(people)}`,
      followed,
    ).map(({ person }) => person);
  followersOf = (person: number, before: number, count: number) =>
    this.all<{ person: number; at: number }>(
      "SELECT person, at FROM follows WHERE followed = ? AND at < ? ORDER BY at DESC LIMIT ?",
      person,
      before,
      count,
    );
  followingOf = (person: number, after: number, count: number) =>
    this.all<{ person: number }>(
      "SELECT followed AS person FROM follows WHERE person = ? AND followed > ? ORDER BY followed LIMIT ?",
      person,
      after,
      count,
    ).map((row) => row.person);
  /** Those with the most followers who wrote something lately. */
  popular = (count: number) =>
    this.all<{ id: number }>(
      `SELECT id FROM people WHERE posts > 0 AND erased_at IS NULL AND NOT covered
       ORDER BY followers DESC, posts DESC LIMIT ?`,
      count,
    ).map(({ id }) => id);

  setBlock = (person: number, blocked: number, on: boolean) =>
    this.run(
      on
        ? "INSERT OR IGNORE INTO blocks (person, blocked) VALUES (?, ?)"
        : "DELETE FROM blocks WHERE person = ? AND blocked = ?",
      person,
      blocked,
    );
  blockedBy = (person: number) =>
    this.all<{ blocked: number }>("SELECT blocked FROM blocks WHERE person = ?", person).map(
      ({ blocked }) => blocked,
    );
  blockersOf = (blocked: number) =>
    this.all<{ person: number }>("SELECT person FROM blocks WHERE blocked = ?", blocked).map(
      ({ person }) => person,
    );
  hasBlocked = (person: number, blocked: number) =>
    this.count(
      "SELECT count(*) AS n FROM blocks WHERE person = ? AND blocked = ?",
      person,
      blocked,
    ) > 0;

  // Alerts

  call = (person: number, at: number, post: number, why: CallReason) =>
    this.run(
      "INSERT OR IGNORE INTO calls (person, at, post, why) VALUES (?, ?, ?, ?)",
      person,
      at,
      post,
      why,
    );
  /** `isAll`: also those about what became of a post of their own. */
  callsFor = (person: number, before: number, count: number, isAll: boolean) =>
    this.all<CallRow>(
      `SELECT at, post, why FROM calls WHERE person = ? AND at < ?
       ${isAll ? "" : "AND why IN ('reply', 'quote', 'name')"} ORDER BY at DESC LIMIT ?`,
      person,
      before,
      count,
    );
  laurelsFor = (person: number, before: number, count: number) =>
    this.all<DeedRow>(
      `SELECT person, post, at FROM laurels WHERE owner = ? AND at < ? AND person <> owner
       ORDER BY at DESC LIMIT ?`,
      person,
      before,
      count,
    );
  encoresFor = (person: number, before: number, count: number) =>
    this.all<DeedRow>(
      `SELECT person, post, id AS at FROM encores WHERE owner = ? AND id < ? AND person <> owner
       ORDER BY id DESC LIMIT ?`,
      person,
      before,
      count,
    );
  /**
   * How many things someone has not seen, counted up to a number for each kind. What is gone by now
   * does not count: they would look for it in vain.
   */
  countAlerts(person: number, seen: number, most: number): number {
    const upTo = (from: string, where: string) =>
      this.count(
        `SELECT count(*) AS n FROM (SELECT 1 FROM ${from} WHERE ${where} LIMIT ?)`,
        person,
        seen,
        most,
      );
    const onPost = (table: string) => `${table} AS one JOIN posts ON posts.id = one.post`;
    return (
      upTo(
        onPost("calls"),
        "one.person = ? AND one.at > ? AND (posts.state = '' OR one.why IN ('hidden', 'held'))",
      ) +
      upTo(
        onPost("laurels"),
        "one.owner = ? AND one.at > ? AND one.person <> one.owner AND posts.state <> 'gone'",
      ) +
      upTo(
        onPost("encores"),
        "one.owner = ? AND one.id > ? AND one.person <> one.owner AND posts.state <> 'gone'",
      ) +
      upTo("follows", "followed = ? AND at > ?")
    );
  }

  // Tags

  addTag(tag: string, post: number, name: Uint8Array) {
    this.run("INSERT OR IGNORE INTO tag_names (tag, name) VALUES (?, ?)", tag, name);
    this.run("INSERT OR IGNORE INTO tags (tag, post) VALUES (?, ?)", tag, post);
  }
  tagged = (tag: string, before: number, count: number) =>
    this.all<{ post: number }>(
      "SELECT post FROM tags WHERE tag = ? AND post < ? ORDER BY post DESC LIMIT ?",
      tag,
      before,
      count,
    ).map(({ post }) => post);
  /** The tags that enough people have used since a moment, and in how many posts. */
  usedTags = (since: number, people: number, count: number) =>
    this.all<{ tag: string; posts: number }>(
      `SELECT tag, count(*) AS posts FROM tags JOIN posts ON posts.id = tags.post
       WHERE tags.post > ? AND posts.state = ''
       GROUP BY tag HAVING count(DISTINCT posts.person) >= ? ORDER BY posts DESC, tag LIMIT ?`,
      since,
      people,
      count,
    );
  tagName = (tag: string) =>
    this.one<{ name: ArrayBuffer }>("SELECT name FROM tag_names WHERE tag = ?", tag)?.name;

  // Photos. Functions that take some away answer their ids, for the bucket to delete them too.

  photo = (id: string) => this.one<PhotoRow>("SELECT * FROM photos WHERE id = ?", id);
  photos = (ids: Iterable<string>) =>
    this.all<PhotoRow>(`SELECT * FROM photos WHERE id ${ONE_OF}`, listOf(ids));
  addPhoto(photo: Omit<PhotoRow, "post" | "key"> & { key: Uint8Array }) {
    this.run(
      "INSERT INTO photos (id, person, width, height, bytes, at, key) VALUES (?, ?, ?, ?, ?, ?, ?)",
      photo.id,
      photo.person,
      photo.width,
      photo.height,
      photo.bytes,
      photo.at,
      photo.key,
    );
    this.add(PHOTO_BYTES, photo.bytes);
  }
  putPhotoIn = (id: string, post: number) =>
    this.run("UPDATE photos SET post = ? WHERE id = ?", post, id);
  photoBytes = () => Number(this.recall(PHOTO_BYTES) ?? 0);
  photoBytesOf = (person: number) =>
    this.count("SELECT sum(bytes) AS n FROM photos WHERE person = ?", person);
  dropPhotos(which: string, ...values: Value[]): string[] {
    const photos = this.all<{ id: string; bytes: number }>(
      `DELETE FROM photos WHERE ${which} RETURNING id, bytes`,
      ...values,
    );
    if (photos.length) this.add(PHOTO_BYTES, -photos.reduce((sum, { bytes }) => sum + bytes, 0));
    return photos.map(({ id }) => id);
  }

  // Reports

  /** Answers how many people count who have reported the post, this one included. */
  report(post: number, reporter: string, why: ReportReason): number {
    this.run(
      "INSERT OR IGNORE INTO reports (post, reporter, why) VALUES (?, ?, ?)",
      post,
      reporter,
      why,
    );
    return this.count("SELECT sum(counts) AS n FROM reports WHERE post = ?", post);
  }
  /** Gaia found that a post was hidden wrongly: from here on it is as if it never was. */
  absolve(post: number) {
    this.closeCase(post);
    this.run("DELETE FROM strikes WHERE post = ?", post);
    this.run("UPDATE reports SET counts = 0 WHERE post = ?", post);
    this.run("UPDATE claims SET state = 'kept', until = NULL WHERE post = ?", post);
  }
  openCase = (post: number, why: string, due: number) =>
    this.run(
      `INSERT INTO cases (post, why, tries, due) VALUES (?, ?, 0, ?)
       ON CONFLICT DO UPDATE SET due = min(due, excluded.due)`,
      post,
      why,
      due,
    );
  closeCase = (post: number) => this.run("DELETE FROM cases WHERE post = ?", post);
  postponeCase = (post: number, due: number) =>
    this.run("UPDATE cases SET tries = tries + 1, due = ? WHERE post = ?", due, post);
  postponeAll = (now: number, due: number) =>
    this.run("UPDATE cases SET due = ? WHERE due <= ?", due, now);
  casesDue = (now: number, count: number) =>
    this.all<CaseRow>(
      "SELECT post, why, tries FROM cases WHERE due <= ? ORDER BY due LIMIT ?",
      now,
      count,
    );
  nextCase = () =>
    this.one<{ due: number | null }>("SELECT min(due) AS due FROM cases")?.due ?? undefined;

  /** Writes down that a post was hidden, and whether that counts against its writer. */
  strike = (post: PostRow, now: number, counts: boolean) =>
    this.run(
      `INSERT INTO strikes (post, person, at, counts) VALUES (?, ?, ?, ?)
       ON CONFLICT DO UPDATE SET counts = max(counts, excluded.counts)`,
      post.id,
      post.person,
      now,
      Number(counts),
    );
  strikesAgainst = (person: number, since: number) =>
    this.count(
      "SELECT count(*) AS n FROM strikes WHERE counts AND person = ? AND at > ?",
      person,
      since,
    );
  countHidden = (since: number) =>
    this.count("SELECT count(*) AS n FROM strikes WHERE at > ?", since);

  // Claims

  addClaim = (claim: Omit<ClaimRow, "objected">) =>
    this.run(
      "INSERT INTO claims (code, post, why, at, until, state) VALUES (?, ?, ?, ?, ?, ?)",
      claim.code,
      claim.post,
      claim.why,
      claim.at,
      claim.until,
      claim.state,
    );
  claim = (code: string) => this.one<ClaimRow>("SELECT * FROM claims WHERE code = ?", code);
  claimsOn = (post: number) =>
    this.all<ClaimRow>("SELECT * FROM claims WHERE post = ? ORDER BY at", post);
  settleClaims = (post: number, state: "kept" | "gone") =>
    this.run(
      "UPDATE claims SET state = ?, until = NULL WHERE post = ? AND state IN ('waiting', 'held')",
      state,
      post,
    );
  /** Those that only wait for the AI, and hold nothing. */
  settleWaiting = (post: number) =>
    this.run("UPDATE claims SET state = 'kept' WHERE post = ? AND state = 'waiting'", post);
  objectTo = (post: number) =>
    this.run("UPDATE claims SET objected = 1 WHERE post = ? AND state = 'held'", post);
  /** Where a writer objected, the AI decides, however long it takes. */
  claimsEnding = (now: number) =>
    this.all<ClaimRow>(
      "SELECT * FROM claims WHERE state = 'held' AND NOT objected AND until <= ?",
      now,
    );
  nextClaim = () =>
    this.one<{ until: number | null }>(
      "SELECT min(until) AS until FROM claims WHERE state = 'held' AND NOT objected",
    )?.until ?? undefined;

  // Leaving, and time

  /**
   * Forgets who someone was. What stays is that they were here, so that the places of their posts
   * still belong to somebody, and what was decided about them: otherwise leaving and coming back
   * would undo it. Their posts and what they did with others' go after this, some at a time.
   */
  erase(person: number) {
    this.run(
      "UPDATE people SET followers = followers - 1 WHERE id IN (SELECT followed FROM follows WHERE person = ?)",
      person,
    );
    this.run(
      "UPDATE people SET following = following - 1 WHERE id IN (SELECT person FROM follows WHERE followed = ?)",
      person,
    );
    this.run("DELETE FROM follows WHERE followed = ?", person);
    for (const table of ["follows", "blocks", "calls"])
      this.run(`DELETE FROM ${table} WHERE person = ?`, person);
    this.run(
      `UPDATE people SET erased_at = ?, god = 0, official = 0, about = NULL, about_length = 0,
         audience = 'all', pinned = NULL, posts = 0, laurels = 0, following = 0, followers = 0,
         wrote_at = NULL
       WHERE id = ?`,
      Date.now(),
      person,
    );
  }

  /** Takes back some of what someone did with posts. Says whether that was all of it. */
  clearDeeds(person: number, count: number): boolean {
    let isAll = true;
    for (const what of ["laurels", "encores", "bookmarks"] as const) {
      const posts = this.all<{ post: number }>(
        `SELECT post FROM ${what} WHERE person = ? LIMIT ?`,
        person,
        count,
      ).map(({ post }) => post);
      if (!posts.length) continue;
      if (posts.length === count) isAll = false;
      if (what === "laurels")
        this.run(
          `UPDATE people SET laurels = max(0, laurels - lost.n) FROM (
             SELECT person, count(*) AS n FROM posts
             WHERE id ${among(posts)} AND state = '' GROUP BY person
           ) AS lost WHERE people.id = lost.person`,
        );
      if (what !== "bookmarks")
        this.run(`UPDATE posts SET ${what} = ${what} - 1 WHERE id ${among(posts)}`);
      this.run(`DELETE FROM ${what} WHERE person = ? AND post ${among(posts)}`, person);
    }
    return isAll;
  }

  /**
   * Lets go of what leads back to those who left before a moment: their account and their wallets.
   * Those about whom something was decided stay known, for as long as it holds.
   */
  loseTrack(before: number) {
    const gone = this.all<{ id: number }>(
      `UPDATE people SET account = NULL
       WHERE erased_at < ? AND account IS NOT NULL AND NOT covered
         AND id NOT IN (SELECT blocked FROM blocks) AND id NOT IN (SELECT person FROM shut_out)
       RETURNING id`,
      before,
    );
    for (const { id } of gone)
      for (const table of ["wallets", "spending"])
        this.run(`DELETE FROM ${table} WHERE person = ?`, id);
  }

  /** Those who left, and whose posts are not all deleted so far. */
  leaving = () =>
    this.all<{ key: string }>("SELECT key FROM kept WHERE key GLOB 'leaving:*'").map(({ key }) =>
      Number(key.slice("leaving:".length)),
    );
  forgetDays(days: readonly string[]) {
    for (const day of days) this.run("DELETE FROM kept WHERE key GLOB ?", `claims:${day}*`);
  }
  forgetCleared = (before: number) =>
    this.run("DELETE FROM kept WHERE key GLOB 'cleared:*' AND value < ?", before);

  countPosts = (since: number) => this.count("SELECT count(*) AS n FROM posts WHERE id > ?", since);
  countWriters = (since: number) =>
    this.count("SELECT count(DISTINCT person) AS n FROM posts WHERE id > ?", since);
  /** A strike leads to a hidden post for as long as that is there. See `longHidden`. */
  forgetStrikes = (before: number) =>
    this.run(
      `DELETE FROM strikes WHERE at < ?
         AND NOT EXISTS (SELECT 1 FROM posts WHERE id = strikes.post AND state = 'hidden')`,
      before,
    );
  /** Files that the bucket has not deleted so far, as they were written down. */
  undeleted = () =>
    this.all<{ key: string; value: string }>(
      "SELECT key, value FROM kept WHERE key GLOB 'undeleted:*'",
    ).map(({ key, value }) => ({ key, ids: value.split(" ") }));
  /** Photos that never made it into a post. */
  dropUnusedPhotos = (before: number) => this.dropPhotos("post IS NULL AND at < ?", before);
  /** Posts that have been hidden since before a moment. Nothing brings them back any more. */
  longHidden = (before: number, count: number) =>
    this.all<PostRow>(
      `SELECT posts.* FROM strikes JOIN posts ON posts.id = strikes.post
       WHERE strikes.at < ? AND posts.state = 'hidden' LIMIT ?`,
      before,
      count,
    );
}

const PHOTO_BYTES = "photo-bytes";
