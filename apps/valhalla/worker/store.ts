import { HALL, type Notify, type ShutOut } from "@gaiaprotocol/valhalla";
import type { Visitor } from "@gaiaprotocol/valhalla/visitor";

/*
 * The tables. A list of steps, each of which runs once in every database, so never change one
 * that has been deployed: add another.
 */
const STEPS = [
  `
CREATE TABLE people (
  id INTEGER PRIMARY KEY,
  account TEXT UNIQUE,                 -- the account in gaia-api; null once nothing leads back to them
  god INTEGER NOT NULL,
  element TEXT NOT NULL,
  image TEXT NOT NULL,
  name TEXT,
  gods TEXT NOT NULL,                  -- JSON
  held INTEGER NOT NULL,
  official INTEGER NOT NULL,
  covered INTEGER NOT NULL,            -- never gets what others write, on any device
  inside INTEGER NOT NULL,             -- whether they have a seat
  checked_at INTEGER NOT NULL,         -- when gaia-api let them in, or when they lost their seat
  muted_until INTEGER NOT NULL DEFAULT 0,
  erased INTEGER NOT NULL DEFAULT 0,   -- nothing is left of them but this row
  erased_at INTEGER NOT NULL DEFAULT 0, -- when they last took back everything they had written
  rev INTEGER NOT NULL
);
CREATE INDEX people_rev ON people (rev);

-- The wallets that people came in with, under the names gaia-api has for them, and who was the
-- last to have each.
CREATE TABLE wallets (
  wallet TEXT PRIMARY KEY,
  person INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX wallets_person ON wallets (person);

-- Numbers are never used again, or a phone could take a new room for one that is gone.
CREATE TABLE rooms (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  pair TEXT UNIQUE,                    -- the two people of a conversation, lower id first
  title BLOB,                          -- sealed
  owner INTEGER,
  made_by INTEGER,
  made_at INTEGER NOT NULL,
  last INTEGER NOT NULL DEFAULT 0,     -- the newest message
  purged INTEGER NOT NULL DEFAULT 0,   -- messages up to here were deleted for their age
  dawn INTEGER NOT NULL DEFAULT 0,     -- the newest message when the day began
  agreed INTEGER NOT NULL DEFAULT 0,   -- who said yes to the other: 1 the first of the pair, 2 the second
  rev INTEGER NOT NULL                 -- of its newest change
);

CREATE TABLE members (
  room INTEGER NOT NULL,
  person INTEGER NOT NULL,
  invited INTEGER NOT NULL,
  first INTEGER NOT NULL,
  read INTEGER NOT NULL,
  notify TEXT NOT NULL,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (room, person)
) WITHOUT ROWID;
CREATE INDEX members_person ON members (person);
CREATE INDEX members_loud ON members (person) WHERE room = 1 AND notify = 'all';

CREATE TABLE messages (
  room INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  rev INTEGER NOT NULL,
  sender INTEGER NOT NULL,
  at INTEGER NOT NULL,
  id TEXT NOT NULL,                    -- what the sender's app calls it
  body BLOB,                           -- sealed JSON; null when it was taken back
  lines INTEGER NOT NULL,
  reply INTEGER,
  event TEXT,                          -- JSON, in place of a body
  state TEXT NOT NULL DEFAULT '',      -- unsent or hidden
  PRIMARY KEY (room, seq)
) WITHOUT ROWID;
CREATE UNIQUE INDEX messages_id ON messages (sender, id);
CREATE INDEX messages_rev ON messages (room, rev);

CREATE TABLE reactions (
  room INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  person INTEGER NOT NULL,
  reaction INTEGER NOT NULL,           -- the position in REACTIONS
  PRIMARY KEY (room, seq, person)
) WITHOUT ROWID;

CREATE TABLE reports (
  room INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  person INTEGER NOT NULL,
  PRIMARY KEY (room, seq, person)
) WITHOUT ROWID;

-- Reported messages that wait for the AI to look at them.
CREATE TABLE cases (
  room INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  tries INTEGER NOT NULL,
  due INTEGER NOT NULL,
  PRIMARY KEY (room, seq)
) WITHOUT ROWID;

-- One for every message that was hidden in the last week. It counts against its sender only
-- when the AI agreed: otherwise three people could silence anyone.
CREATE TABLE strikes (
  room INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  person INTEGER NOT NULL,
  at INTEGER NOT NULL,
  counts INTEGER NOT NULL,
  PRIMARY KEY (room, seq)
) WITHOUT ROWID;

CREATE TABLE blocks (
  person INTEGER NOT NULL,
  blocked INTEGER NOT NULL,
  PRIMARY KEY (person, blocked)
) WITHOUT ROWID;
CREATE INDEX blocks_blocked ON blocks (blocked);

-- Those whom Gaia shut out, and the god that was their face.
CREATE TABLE shut_out (
  person INTEGER PRIMARY KEY,
  god INTEGER NOT NULL,
  at INTEGER NOT NULL
);

-- What someone used up on their last day here, and how many photos and rooms they made on it.
CREATE TABLE spending (
  person INTEGER PRIMARY KEY,
  day TEXT NOT NULL,
  used INTEGER NOT NULL,
  photos INTEGER NOT NULL,
  rooms INTEGER NOT NULL
);

CREATE TABLE devices (
  endpoint TEXT PRIMARY KEY,
  person INTEGER NOT NULL,
  session TEXT NOT NULL,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  at INTEGER NOT NULL                  -- when the app last said that it is still there
) WITHOUT ROWID;
CREATE INDEX devices_person ON devices (person);

CREATE TABLE photos (
  id TEXT PRIMARY KEY,
  person INTEGER NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  bytes INTEGER NOT NULL,
  at INTEGER NOT NULL,
  room INTEGER,                        -- null until it is in a message
  seq INTEGER
) WITHOUT ROWID;
CREATE INDEX photos_message ON photos (room, seq);
CREATE INDEX photos_person ON photos (person, bytes);

CREATE TABLE kept (key TEXT PRIMARY KEY, value) WITHOUT ROWID;
`,
];

export interface PersonRow {
  id: number;
  account: string | null;
  god: number;
  element: string;
  image: string;
  name: string | null;
  gods: string;
  held: number;
  official: number;
  covered: number;
  inside: number;
  checked_at: number;
  muted_until: number;
  erased: number;
  erased_at: number;
  rev: number;
}

export interface RoomRow {
  id: number;
  kind: "hall" | "direct" | "group";
  pair: string | null;
  title: ArrayBuffer | null;
  owner: number | null;
  made_by: number | null;
  made_at: number;
  last: number;
  purged: number;
  dawn: number;
  agreed: number;
  rev: number;
}

export interface MemberRow {
  room: number;
  person: number;
  invited: number;
  first: number;
  read: number;
  notify: Notify;
  joined_at: number;
}

/** Someone in a room, and whether they never get what others write there. */
export type Listener = MemberRow & Pick<PersonRow, "covered">;

export interface MessageRow {
  room: number;
  seq: number;
  rev: number;
  sender: number;
  at: number;
  id: string;
  body: ArrayBuffer | null;
  lines: number;
  reply: number | null;
  event: string | null;
  state: "" | "unsent" | "hidden";
}

export interface CaseRow {
  room: number;
  seq: number;
  tries: number;
}

export interface DeviceRow {
  endpoint: string;
  person: number;
  session: string;
  p256dh: string;
  auth: string;
  at: number;
}

export interface SpendingRow {
  day: string;
  used: number;
  photos: number;
  rooms: number;
}

export interface PhotoRow {
  id: string;
  person: number;
  width: number;
  height: number;
  bytes: number;
  at: number;
  room: number | null;
  seq: number | null;
}

type Value = string | number | null | ArrayBuffer | Uint8Array;
export const pairOf = (a: number, b: number) => (a < b ? `${a}:${b}` : `${b}:${a}`);
export const bothIn = (pair: string) => pair.split(":").map(Number);

/** The place of someone in `agreed`. */
const sideOf = (pair: string, person: number) => (bothIn(pair)[0] === person ? 1 : 2);
/** Whether someone said yes to the other one in a conversation, be it that they closed it since. */
export const hasAgreed = ({ pair, agreed }: RoomRow, person: number) =>
  pair !== null && Boolean(agreed & sideOf(pair, person));

const SECOND = 1_000;
const HOUR = 60 * 60 * SECOND;

/** The plan has fifty times fewer rows to write than to read. */
const WRITTEN = 50;

/** Everything Valhalla keeps, in the SQLite database of the hall. */
export class Store {
  private readonly sql: SqlStorage;
  /** The number of the newest change. Apps that come back ask for what came after the last one they saw. */
  private rev = 0;
  /** What was read and written since the hall woke up, in rows read. */
  used = 0;
  /*
   * Who is in each room but the hall, and who wants to hear of every message in the hall.
   * Everything that happens in a room needs it, and reading it from the tables each time would use
   * up what the plan has for a day.
   */
  private readonly listeners = new Map<number, Listener[]>();
  private loud: number[] | undefined;
  /** How much room the photos of someone take. */
  private readonly bytesOf = new Map<number, number>();
  /** A name for this database, so that apps notice when they talk to another one. */
  readonly hall: string;

  constructor(private readonly storage: DurableObjectStorage) {
    this.sql = storage.sql;
    this.sql.exec("CREATE TABLE IF NOT EXISTS steps (done_at INTEGER NOT NULL)");
    const done = this.count("SELECT count(*) AS n FROM steps");
    for (const step of STEPS.slice(done))
      this.together(() => {
        this.sql.exec(step);
        this.run("INSERT INTO steps VALUES (?)", Date.now());
      });
    /*
     * Revs follow the clock, so nothing has to be written to remember the last one, and not every
     * room has to be read to find it: a second is more than clocks differ, and more changes than
     * there are in a moment.
     */
    this.rev = Math.max(
      Date.now() + SECOND,
      this.room(HALL)?.rev ?? 0,
      this.count("SELECT max(rev) AS n FROM people"),
    );
    if (!this.room(HALL))
      this.together(() => {
        this.keep("hall", crypto.randomUUID());
        this.run(
          "INSERT INTO rooms (id, kind, made_at, rev) VALUES (?, 'hall', ?, ?)",
          HALL,
          Date.now(),
          this.nextRev(),
        );
      });
    this.hall = String(this.recall("hall"));
  }

  private all<Row>(query: string, ...values: Value[]): Row[] {
    const cursor = this.sql.exec(query, ...(values as SqlStorageValue[]));
    const rows = cursor.toArray() as Row[];
    this.used += cursor.rowsRead + WRITTEN * cursor.rowsWritten;
    return rows;
  }

  private one = <Row>(query: string, ...values: Value[]): Row | undefined =>
    this.all<Row>(query, ...values)[0];

  /** The number that a query calls n, or 0 when there is none. */
  private count = (query: string, ...values: Value[]) =>
    this.one<{ n: number | null }>(query, ...values)?.n ?? 0;

  private run = (query: string, ...values: Value[]) => void this.all(query, ...values);

  /** Does all of it or, when something throws, nothing. */
  together<T>(work: () => T): T {
    try {
      return this.storage.transactionSync(work);
    } catch (error) {
      this.forgetListeners();
      throw error;
    }
  }

  private forgetListeners() {
    this.listeners.clear();
    this.loud = undefined;
  }
  private forgetListenersIn(room: number) {
    if (room === HALL) this.loud = undefined;
    else this.listeners.delete(room);
  }

  recall = (key: string) =>
    this.one<{ value: string | number }>("SELECT value FROM kept WHERE key = ?", key)?.value;
  keep = (key: string, value: string | number) =>
    this.run("INSERT OR REPLACE INTO kept (key, value) VALUES (?, ?)", key, value);

  private nextRev(): number {
    this.rev = Math.max(this.rev + 1, Date.now());
    return this.rev;
  }

  get newestRev() {
    return this.rev;
  }

  // People

  person = (id: number) => this.one<PersonRow>("SELECT * FROM people WHERE id = ?", id);
  personWith = (account: string) =>
    this.one<PersonRow>("SELECT * FROM people WHERE account = ?", account);
  peopleSince = (rev: number) =>
    this.all<PersonRow>("SELECT * FROM people WHERE rev > ? ORDER BY id", rev);
  countPeople = () => this.count("SELECT count(*) AS n FROM people WHERE inside");

  /**
   * Gives a visitor their seat. Says whether others see them differently than before, and who
   * they were earlier, if they had another account with one of their wallets.
   */
  arrive(
    visitor: Visitor,
    now: number,
  ): { person: PersonRow; changed: boolean; earlier: number[] } {
    const known = this.personWith(visitor.account);
    const looks = {
      god: visitor.god,
      element: visitor.element,
      image: visitor.image,
      name: visitor.name,
      gods: JSON.stringify(visitor.gods),
      held: visitor.held,
      official: Number(visitor.official),
    };
    const changed =
      !known?.inside ||
      Object.entries(looks).some(([look, value]) => known[look as keyof typeof looks] !== value);
    const wallets = visitor.wallets.map((wallet) => ({ wallet, before: this.lastWith(wallet) }));
    const fresh = wallets.filter(({ before }) => before === undefined || before !== known?.id);
    // Phones connect all the time. That is nothing new, and only now and then worth a row.
    const isNews = changed || fresh.length > 0 || known.covered < Number(visitor.covered);
    if (known && !isNews && now - known.checked_at < HOUR)
      return { person: known, changed, earlier: [] };

    const [arrived] = this.all<PersonRow>(
      `INSERT INTO people
         (account, god, element, image, name, gods, held, official, covered, inside, checked_at, rev)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
       ON CONFLICT (account) DO UPDATE SET
         god = excluded.god, element = excluded.element, image = excluded.image,
         name = excluded.name, gods = excluded.gods, held = excluded.held,
         official = excluded.official, covered = max(covered, excluded.covered),
         inside = 1, erased = 0, checked_at = excluded.checked_at, rev = excluded.rev
       RETURNING *`,
      visitor.account,
      ...Object.values(looks),
      Number(visitor.covered),
      now,
      changed ? this.nextRev() : known.rev,
    );
    if (!arrived) throw new Error("A person was not kept");
    const { id } = arrived;
    if (!known || known.erased) {
      const read = this.room(HALL)?.last ?? 0;
      this.addMember({ room: HALL, person: id, invited: false, first: 0, read, notify: "replies" });
    }
    for (const { wallet } of fresh)
      this.run("INSERT OR REPLACE INTO wallets (wallet, person) VALUES (?, ?)", wallet, id);
    const earlier = [...new Set(fresh.flatMap(({ before }) => before ?? []))];
    for (const one of earlier) this.takeAfter(id, one);
    const person = (earlier.length ? this.person(id) : undefined) ?? arrived;
    if (known && known.covered < person.covered) this.forgetListeners();
    return { person, changed, earlier };
  }

  /** Who came in last with a wallet. */
  private lastWith = (wallet: string) =>
    this.one<{ person: number }>("SELECT person FROM wallets WHERE wallet = ?", wallet)?.person;

  /**
   * The same human with another account. What was decided about them holds all the same, or a new
   * account would be the way around it.
   */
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
  }

  /** From now on they get nothing that others write, or once the rehearsal is over. */
  cover(person: number) {
    this.run("UPDATE people SET covered = 1 WHERE id = ?", person);
    this.forgetListeners();
  }

  /**
   * Takes the seats of those who are not on the list of accounts, unless they are among the people
   * given or came in after the moment given.
   */
  keepOnly = (accounts: string[], people: number[], before: number) =>
    this.all<PersonRow>(
      `UPDATE people SET inside = 0, checked_at = ?, rev = ?
       WHERE inside AND checked_at < ? AND account NOT IN (SELECT value FROM json_each(?))
         AND id NOT IN (SELECT value FROM json_each(?))
       RETURNING *`,
      Date.now(),
      this.nextRev(),
      before,
      JSON.stringify(accounts),
      JSON.stringify(people),
    );

  /** People who lost their seat so long ago that nothing they wrote is left. */
  longGone = (before: number, count: number) =>
    this.all<{ id: number }>(
      "SELECT id FROM people WHERE NOT inside AND NOT erased AND checked_at < ? LIMIT ?",
      before,
      count,
    ).map(({ id }) => id);

  /** Whether Gaia shut them out, with this account or with another one that had a wallet of theirs. */
  isShutOut = ({ account, wallets }: Pick<Visitor, "account" | "wallets">) =>
    this.count(
      `SELECT count(*) AS n FROM shut_out WHERE person IN (
         SELECT id FROM people WHERE account = ?
         UNION SELECT person FROM wallets WHERE wallet IN (SELECT value FROM json_each(?)))`,
      account,
      JSON.stringify(wallets),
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
    this.all<ShutOut>("SELECT person AS id, god, at FROM shut_out ORDER BY at DESC");

  mute = (person: number, until: number) =>
    this.run("UPDATE people SET muted_until = ? WHERE id = ?", until, person);

  spendingOf = (person: number) =>
    this.one<SpendingRow>("SELECT day, used, photos, rooms FROM spending WHERE person = ?", person);
  keepSpending = (person: number, { day, used, photos, rooms }: SpendingRow) =>
    this.run(
      "INSERT OR REPLACE INTO spending (person, day, used, photos, rooms) VALUES (?, ?, ?, ?, ?)",
      person,
      day,
      used,
      photos,
      rooms,
    );

  /**
   * Forgets who someone was, and everything they wrote. They have to leave their rooms before.
   * What stays is that they were here, so that the places of their messages still belong to
   * somebody, and what was decided about them: otherwise leaving and coming back would undo it.
   */
  erase(person: number): { row: PersonRow | undefined; photos: string[] } {
    const photos = this.dropPhotos("person = ?", person);
    this.run(
      `UPDATE messages SET body = NULL, lines = 0, reply = NULL, state = 'unsent'
       WHERE sender = ? AND event IS NULL AND state <> 'unsent'`,
      person,
    );
    // Whoever they said yes to asks again, should they come back.
    this.run(
      "UPDATE rooms SET agreed = agreed & 2 WHERE pair GLOB ? AND agreed & 1",
      `${person}:*`,
    );
    this.run(
      "UPDATE rooms SET agreed = agreed & 1 WHERE pair GLOB ? AND agreed & 2",
      `*:${person}`,
    );
    for (const table of ["reactions", "reports", "blocks", "devices", "members"])
      this.run(`DELETE FROM ${table} WHERE person = ?`, person);
    this.forgetListeners();
    const [row] = this.all<PersonRow>(
      `UPDATE people SET erased = 1, erased_at = ?, god = 0, element = '', image = '', name = NULL,
         gods = '[]', held = 0, official = 0, inside = 0, rev = ? WHERE id = ? RETURNING *`,
      Date.now(),
      this.nextRev(),
      person,
    );
    return { row, photos };
  }

  /**
   * Lets go of what leads back to those who left before a moment: their account and their wallets.
   * Those about whom something was decided stay known, for as long as it holds.
   */
  loseTrack(before: number) {
    const gone = this.all<{ id: number }>(
      `UPDATE people SET account = NULL
       WHERE erased AND erased_at < ? AND account IS NOT NULL AND NOT covered
         AND id NOT IN (SELECT blocked FROM blocks) AND id NOT IN (SELECT person FROM shut_out)
       RETURNING id`,
      before,
    );
    for (const { id } of gone)
      for (const table of ["wallets", "spending"])
        this.run(`DELETE FROM ${table} WHERE person = ?`, id);
  }

  // Rooms

  room = (id: number) => this.one<RoomRow>("SELECT * FROM rooms WHERE id = ?", id);
  roomOfPair = (pair: string) => this.one<RoomRow>("SELECT * FROM rooms WHERE pair = ?", pair);
  roomsOf = (person: number) =>
    this.all<RoomRow>(
      `SELECT rooms.* FROM members JOIN rooms ON rooms.id = members.room
       WHERE members.person = ? ORDER BY rooms.rev DESC`,
      person,
    );

  makeRoom(room: { by: number; pair: string } | { by: number; title: Uint8Array }): RoomRow {
    const direct = "pair" in room;
    const [made] = this.all<RoomRow>(
      `INSERT INTO rooms (kind, pair, title, owner, made_by, made_at, rev)
       VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      direct ? "direct" : "group",
      direct ? room.pair : null,
      direct ? null : room.title,
      direct ? null : room.by,
      room.by,
      Date.now(),
      this.nextRev(),
    );
    if (!made) throw new Error("A room was not kept");
    return made;
  }

  setTitle = (room: number, title: Uint8Array) =>
    this.run("UPDATE rooms SET title = ? WHERE id = ?", title, room);
  setOwner = (room: number, owner: number) =>
    this.run("UPDATE rooms SET owner = ? WHERE id = ?", owner, room);

  /** Deletes a room with everything in it. Answers the ids of its photos. */
  dropRoom(room: number): string[] {
    const photos = this.dropPhotos("room = ?", room);
    for (const table of ["messages", "reactions", "reports", "cases", "members"])
      this.run(`DELETE FROM ${table} WHERE room = ?`, room);
    this.run("DELETE FROM rooms WHERE id = ?", room);
    this.forgetListenersIn(room);
    return photos;
  }

  // Who is in which room

  member = (room: number, person: number) =>
    this.one<MemberRow>("SELECT * FROM members WHERE room = ? AND person = ?", room, person);
  /** Everyone in a room, oldest first. Not for the hall, which has everyone in it. */
  membersOf(room: number): readonly Listener[] {
    let those = this.listeners.get(room);
    if (!those) {
      those = this.all<Listener>(
        `SELECT members.*, people.covered FROM members JOIN people ON people.id = members.person
         WHERE room = ? ORDER BY joined_at, person`,
        room,
      );
      this.listeners.set(room, those);
    }
    return those;
  }
  /** Those in the hall who want to hear of every message there. */
  loudInHall = (): readonly number[] =>
    (this.loud ??= this.all<{ person: number }>(
      "SELECT person FROM members WHERE room = 1 AND notify = 'all'",
    ).map(({ person }) => person));

  addMember(member: {
    room: number;
    person: number;
    invited: boolean;
    first: number;
    read?: number;
    notify?: Notify;
  }) {
    this.run(
      `INSERT INTO members (room, person, invited, first, read, notify, joined_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      member.room,
      member.person,
      Number(member.invited),
      member.first,
      member.read ?? member.first,
      member.notify ?? "all",
      Date.now(),
    );
    this.forgetListenersIn(member.room);
  }
  /** Someone says yes to a room. In a conversation that still holds after they closed it. */
  accept(room: RoomRow, person: number) {
    this.run(
      "UPDATE members SET invited = 0 WHERE room = ? AND person = ? AND invited",
      room.id,
      person,
    );
    if (room.pair && !hasAgreed(room, person)) {
      room.agreed |= sideOf(room.pair, person);
      this.run("UPDATE rooms SET agreed = ? WHERE id = ?", room.agreed, room.id);
    }
    this.forgetListenersIn(room.id);
  }
  removeMember(room: number, person: number) {
    this.run("DELETE FROM members WHERE room = ? AND person = ?", room, person);
    this.forgetListenersIn(room);
  }
  setRead(room: number, person: number, seq: number) {
    this.run(
      "UPDATE members SET read = ? WHERE room = ? AND person = ? AND read < ?",
      seq,
      room,
      person,
      seq,
    );
    const known = this.listeners.get(room)?.find((one) => one.person === person);
    if (known) known.read = Math.max(known.read, seq);
  }
  setNotify(room: number, person: number, notify: Notify) {
    this.run("UPDATE members SET notify = ? WHERE room = ? AND person = ?", notify, room, person);
    this.forgetListenersIn(room);
  }

  /** Messages that wait for someone, in all rooms but those they muted. The app counts the same way. */
  unreadBy = (person: number) =>
    this.count(
      `SELECT sum(rooms.last - members.read) AS n
       FROM members JOIN rooms ON rooms.id = members.room
       WHERE members.person = ? AND members.notify <> 'none'`,
      person,
    );

  // Messages

  message = (room: number, seq: number) =>
    this.one<MessageRow>("SELECT * FROM messages WHERE room = ? AND seq = ?", room, seq);
  messageCalled = (sender: number, id: string) =>
    this.one<MessageRow>("SELECT * FROM messages WHERE sender = ? AND id = ?", sender, id);
  /** The messages between two places in a room, newest first. */
  messagesBefore = (room: number, before: number, after: number, count: number) =>
    this.all<MessageRow>(
      "SELECT * FROM messages WHERE room = ? AND seq < ? AND seq > ? ORDER BY seq DESC LIMIT ?",
      room,
      before,
      after,
      count,
    );
  /** What is new or has changed in a room since a rev, oldest change first. */
  changesSince = (room: number, rev: number, after: number, count: number) =>
    this.all<MessageRow>(
      "SELECT * FROM messages WHERE room = ? AND rev > ? AND seq > ? ORDER BY rev LIMIT ?",
      room,
      rev,
      after,
      count,
    );
  /** How many messages someone has in a room, counted up to a number. */
  countBy = (room: number, sender: number, count: number) =>
    this.count(
      `SELECT count(*) AS n
       FROM (SELECT seq FROM messages WHERE room = ? AND sender = ? AND event IS NULL LIMIT ?)`,
      room,
      sender,
      count,
    );

  addMessage(message: {
    room: number;
    sender: number;
    id: string;
    body?: Uint8Array;
    lines?: number;
    reply?: number;
    event?: string;
  }): MessageRow {
    const rev = this.nextRev();
    const last = this.count(
      "UPDATE rooms SET last = last + 1, rev = ? WHERE id = ? RETURNING last AS n",
      rev,
      message.room,
    );
    const [row] = this.all<MessageRow>(
      `INSERT INTO messages (room, seq, rev, sender, at, id, body, lines, reply, event)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`,
      message.room,
      last,
      rev,
      message.sender,
      Date.now(),
      message.id,
      message.body ?? null,
      message.lines ?? 0,
      message.reply ?? null,
      message.event ?? null,
    );
    if (!row) throw new Error("A message was not kept");
    return row;
  }

  /** Gives a message a new rev, so that apps that are away hear of the change when they return. */
  private touch(room: number, seq: number, change = ""): MessageRow | undefined {
    const rev = this.nextRev();
    this.run("UPDATE rooms SET rev = ? WHERE id = ?", rev, room);
    return this.one<MessageRow>(
      `UPDATE messages SET rev = ?${change} WHERE room = ? AND seq = ? RETURNING *`,
      rev,
      room,
      seq,
    );
  }

  /** Nothing of the message stays but its place. */
  unsend(room: number, seq: number): { row: MessageRow | undefined; photos: string[] } {
    this.run("DELETE FROM reactions WHERE room = ? AND seq = ?", room, seq);
    return {
      photos: this.dropPhotos("room = ? AND seq = ?", room, seq),
      row: this.touch(room, seq, ", state = 'unsent', body = NULL, lines = 0, reply = NULL"),
    };
  }

  /** Nobody gets the message any more. It stays sealed until its time is up. */
  hide = (room: number, seq: number) => this.touch(room, seq, ", state = 'hidden'");

  // Reactions

  /** Answers the message when that changed anything. */
  react(room: number, seq: number, person: number, reaction: number | null) {
    const before = this.one<{ reaction: number }>(
      "SELECT reaction FROM reactions WHERE room = ? AND seq = ? AND person = ?",
      room,
      seq,
      person,
    );
    if ((before?.reaction ?? null) === reaction) return;
    if (reaction === null)
      this.run(
        "DELETE FROM reactions WHERE room = ? AND seq = ? AND person = ?",
        room,
        seq,
        person,
      );
    else
      this.run(
        "INSERT OR REPLACE INTO reactions (room, seq, person, reaction) VALUES (?, ?, ?, ?)",
        room,
        seq,
        person,
        reaction,
      );
    return this.touch(room, seq);
  }

  reactionsTo = (room: number, seq: number) =>
    this.all<{ person: number; reaction: number }>(
      "SELECT person, reaction FROM reactions WHERE room = ? AND seq = ?",
      room,
      seq,
    );

  // Reports

  /** Answers how many people have reported the message, this one included. */
  report(room: number, seq: number, person: number): number {
    this.run(
      "INSERT OR IGNORE INTO reports (room, seq, person) VALUES (?, ?, ?)",
      room,
      seq,
      person,
    );
    return this.count("SELECT count(*) AS n FROM reports WHERE room = ? AND seq = ?", room, seq);
  }

  openCase = (room: number, seq: number, due: number) =>
    this.run(
      "INSERT OR IGNORE INTO cases (room, seq, tries, due) VALUES (?, ?, 0, ?)",
      room,
      seq,
      due,
    );
  closeCase = (room: number, seq: number) =>
    this.run("DELETE FROM cases WHERE room = ? AND seq = ?", room, seq);
  postponeCase = (room: number, seq: number, due: number) =>
    this.run(
      "UPDATE cases SET tries = tries + 1, due = ? WHERE room = ? AND seq = ?",
      due,
      room,
      seq,
    );
  casesDue = (now: number, count: number) =>
    this.all<CaseRow>(
      "SELECT room, seq, tries FROM cases WHERE due <= ? ORDER BY due LIMIT ?",
      now,
      count,
    );
  nextCase = () =>
    this.one<{ due: number | null }>("SELECT min(due) AS due FROM cases")?.due ?? undefined;

  /** Writes down that a message was hidden, and whether that counts against its sender. */
  strike = (message: MessageRow, now: number, counts: boolean) =>
    this.run(
      `INSERT INTO strikes (room, seq, person, at, counts) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT DO UPDATE SET counts = max(counts, excluded.counts)`,
      message.room,
      message.seq,
      message.sender,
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

  // Blocks

  setBlock = (person: number, blocked: number, on: boolean) =>
    this.run(
      on
        ? "INSERT OR IGNORE INTO blocks (person, blocked) VALUES (?, ?)"
        : "DELETE FROM blocks WHERE person = ? AND blocked = ?",
      person,
      blocked,
    );
  blockersOf = (person: number) =>
    this.all<{ person: number }>("SELECT person FROM blocks WHERE blocked = ?", person).map(
      (block) => block.person,
    );
  blockedBy = (person: number) =>
    this.all<{ blocked: number }>("SELECT blocked FROM blocks WHERE person = ?", person).map(
      ({ blocked }) => blocked,
    );

  // Devices that get push messages

  devicesOf = (person: number) =>
    this.all<DeviceRow>("SELECT * FROM devices WHERE person = ? ORDER BY at", person);
  addDevice(device: Omit<DeviceRow, "at">, most: number) {
    this.run(
      `INSERT OR REPLACE INTO devices (endpoint, person, session, p256dh, auth, at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      device.endpoint,
      device.person,
      device.session,
      device.p256dh,
      device.auth,
      Date.now(),
    );
    for (const { endpoint } of this.devicesOf(device.person).slice(0, -most))
      this.removeDevice(endpoint);
  }
  removeDevice = (endpoint: string) => this.run("DELETE FROM devices WHERE endpoint = ?", endpoint);
  removeDevicesOf = (person: number, session?: string) =>
    session === undefined
      ? this.run("DELETE FROM devices WHERE person = ?", person)
      : this.run("DELETE FROM devices WHERE person = ? AND session = ?", person, session);
  removeDevicesOfCovered = () =>
    this.run("DELETE FROM devices WHERE person IN (SELECT id FROM people WHERE covered)");
  /** Lets go of the devices of sign-ins that are not on the list, unless they came after the time given. */
  keepDevicesOf = (sessions: string[], before: number) =>
    this.run(
      "DELETE FROM devices WHERE at < ? AND session NOT IN (SELECT value FROM json_each(?))",
      before,
      JSON.stringify(sessions),
    );

  // Photos. Functions that take some away answer their ids, for the bucket to delete them too.

  photo = (id: string) => this.one<PhotoRow>("SELECT * FROM photos WHERE id = ?", id);
  addPhoto(photo: Omit<PhotoRow, "room" | "seq">) {
    this.run(
      "INSERT INTO photos (id, person, width, height, bytes, at) VALUES (?, ?, ?, ?, ?, ?)",
      photo.id,
      photo.person,
      photo.width,
      photo.height,
      photo.bytes,
      photo.at,
    );
    this.keep(PHOTO_BYTES, this.photoBytes() + photo.bytes);
    const known = this.bytesOf.get(photo.person);
    if (known !== undefined) this.bytesOf.set(photo.person, known + photo.bytes);
  }
  putPhotoIn = (id: string, room: number, seq: number) =>
    this.run("UPDATE photos SET room = ?, seq = ? WHERE id = ?", room, seq, id);
  /** How much room all photos take, and those of one person. */
  photoBytes = () => Number(this.recall(PHOTO_BYTES) ?? 0);
  photoBytesOf(person: number): number {
    const known = this.bytesOf.get(person);
    if (known !== undefined) return known;
    const bytes = this.count("SELECT sum(bytes) AS n FROM photos WHERE person = ?", person);
    this.bytesOf.set(person, bytes);
    return bytes;
  }

  private dropPhotos(which: string, ...values: Value[]): string[] {
    const photos = this.all<{ id: string; bytes: number }>(
      `DELETE FROM photos WHERE ${which} RETURNING id, bytes`,
      ...values,
    );
    this.bytesOf.clear();
    if (photos.length)
      this.keep(
        PHOTO_BYTES,
        photos.reduce((left, { bytes }) => left - bytes, this.photoBytes()),
      );
    return photos.map(({ id }) => id);
  }

  // Time passes

  messagesToday = () => this.count("SELECT sum(last - dawn) AS n FROM rooms");
  startDay = () => this.run("UPDATE rooms SET dawn = last WHERE dawn < last");

  /** Deletes messages from before a moment, some at a time. Says whether there may be more. */
  purge(before: number, count: number): { photos: string[]; more: boolean } {
    const photos: string[] = [];
    let left = count;
    for (const { id } of this.all<{ id: number }>("SELECT id FROM rooms WHERE last > purged")) {
      // Messages are in the order of their time, so the oldest one tells whether any is old.
      const oldest = this.count(
        "SELECT at AS n FROM messages WHERE room = ? ORDER BY seq LIMIT 1",
        id,
      );
      if (!oldest || oldest >= before) continue;
      const upTo = this.count(
        `SELECT max(seq) AS n
         FROM (SELECT seq, at FROM messages WHERE room = ? ORDER BY seq LIMIT ?) WHERE at < ?`,
        id,
        left,
        before,
      );
      photos.push(...this.dropPhotos("room = ? AND seq <= ?", id, upTo));
      left -= this.all(
        "DELETE FROM messages WHERE room = ? AND seq <= ? RETURNING seq",
        id,
        upTo,
      ).length;
      for (const table of ["reactions", "reports", "cases"])
        this.run(`DELETE FROM ${table} WHERE room = ? AND seq <= ?`, id, upTo);
      this.run("UPDATE rooms SET purged = ? WHERE id = ?", upTo, id);
      if (left <= 0) return { photos, more: true };
    }
    return { photos, more: false };
  }

  forgetStrikes = (before: number) => this.run("DELETE FROM strikes WHERE at < ?", before);
  forgetDevices = (before: number) => this.run("DELETE FROM devices WHERE at < ?", before);
  /** Photos that never made it into a message. */
  dropUnusedPhotos = (before: number) => this.dropPhotos("room IS NULL AND at < ?", before);
}

const PHOTO_BYTES = "photo-bytes";
