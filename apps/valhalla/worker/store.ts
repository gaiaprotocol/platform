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
  account TEXT UNIQUE,                 -- the account in gaia-api; null once they erased themselves
  god INTEGER NOT NULL,
  element TEXT NOT NULL,
  image TEXT NOT NULL,
  name TEXT,
  gods TEXT NOT NULL,                  -- JSON
  held INTEGER NOT NULL,
  official INTEGER NOT NULL,
  covered INTEGER NOT NULL,            -- never gets what others write, on any device
  inside INTEGER NOT NULL,             -- whether they have a seat
  checked_at INTEGER NOT NULL,         -- when gaia-api last let them in
  muted_until INTEGER NOT NULL DEFAULT 0,
  rev INTEGER NOT NULL
);
CREATE INDEX people_rev ON people (rev);

CREATE TABLE rooms (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL,
  pair TEXT UNIQUE,                    -- the two people of a conversation, lower id first
  title BLOB,                          -- sealed
  owner INTEGER,
  made_by INTEGER,
  made_at INTEGER NOT NULL,
  last INTEGER NOT NULL DEFAULT 0,     -- the newest message
  purged INTEGER NOT NULL DEFAULT 0,   -- messages up to here were deleted for their age
  dawn INTEGER NOT NULL DEFAULT 0,     -- the newest message when the day began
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
CREATE INDEX members_loud ON members (room) WHERE notify = 'all';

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

-- Accounts that Gaia shut out. They stay on this list when nothing else is left of them.
CREATE TABLE shut_out (
  account TEXT PRIMARY KEY,
  person INTEGER NOT NULL,
  god INTEGER NOT NULL,
  at INTEGER NOT NULL
) WITHOUT ROWID;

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
CREATE INDEX photos_person ON photos (person);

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

export interface DeviceRow {
  endpoint: string;
  person: number;
  session: string;
  p256dh: string;
  auth: string;
  at: number;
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

/** Everything Valhalla keeps, in the SQLite database of the hall. */
export class Store {
  private readonly sql: SqlStorage;
  /** The number of the newest change. Apps that come back ask for what came after the last one they saw. */
  private rev = 0;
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
    this.rev = this.count(
      "SELECT max(rev) AS n FROM (SELECT max(rev) AS rev FROM rooms UNION ALL SELECT max(rev) FROM people)",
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
    return this.sql.exec(query, ...(values as SqlStorageValue[])).toArray() as Row[];
  }

  private one = <Row>(query: string, ...values: Value[]): Row | undefined =>
    this.all<Row>(query, ...values)[0];

  /** The number that a query calls n, or 0 when there is none. */
  private count = (query: string, ...values: Value[]) =>
    this.one<{ n: number | null }>(query, ...values)?.n ?? 0;

  private run(query: string, ...values: Value[]) {
    this.sql.exec(query, ...(values as SqlStorageValue[]));
  }

  /** Does all of it or, when something throws, nothing. */
  together = <T>(work: () => T): T => this.storage.transactionSync(work);

  recall = (key: string) =>
    this.one<{ value: string | number }>("SELECT value FROM kept WHERE key = ?", key)?.value;
  keep = (key: string, value: string | number) =>
    this.run("INSERT OR REPLACE INTO kept (key, value) VALUES (?, ?)", key, value);

  /** Revs only grow. They follow the clock, so nothing has to be written to remember them. */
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

  /** Gives a visitor their seat. Says whether others see them differently than before. */
  arrive(visitor: Visitor, now: number): { person: PersonRow; changed: boolean } {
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
    const [person] = this.all<PersonRow>(
      `INSERT INTO people
         (account, god, element, image, name, gods, held, official, covered, inside, checked_at, rev)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
       ON CONFLICT (account) DO UPDATE SET
         god = excluded.god, element = excluded.element, image = excluded.image,
         name = excluded.name, gods = excluded.gods, held = excluded.held,
         official = excluded.official, covered = max(covered, excluded.covered),
         inside = 1, checked_at = excluded.checked_at, rev = excluded.rev
       RETURNING *`,
      visitor.account,
      ...Object.values(looks),
      Number(visitor.covered),
      now,
      changed ? this.nextRev() : known.rev,
    );
    if (!person) throw new Error("A person was not kept");
    if (!known) {
      this.addMember({
        room: HALL,
        person: person.id,
        invited: false,
        first: 0,
        notify: "replies",
      });
      this.setRead(HALL, person.id, this.room(HALL)?.last ?? 0);
    }
    return { person, changed };
  }

  /** Takes the seats of those who are not on the list and came in before the time given. */
  keepOnly = (accounts: string[], before: number) =>
    this.all<PersonRow>(
      `UPDATE people SET inside = 0, rev = ?
       WHERE inside AND checked_at < ? AND account NOT IN (SELECT value FROM json_each(?))
       RETURNING *`,
      this.nextRev(),
      before,
      JSON.stringify(accounts),
    );

  /** People who lost their seat so long ago that nothing they wrote is left. */
  longGone = (before: number, count: number) =>
    this.all<{ id: number }>(
      `SELECT id FROM people WHERE NOT inside AND account IS NOT NULL AND checked_at < ? LIMIT ?`,
      before,
      count,
    ).map(({ id }) => id);

  isShutOut = (account: string) =>
    this.count("SELECT count(*) AS n FROM shut_out WHERE account = ?", account) > 0;
  shutOut = ({ account, id, god }: PersonRow) =>
    this.run(
      "INSERT OR IGNORE INTO shut_out (account, person, god, at) VALUES (?, ?, ?, ?)",
      account,
      id,
      god,
      Date.now(),
    );
  letIn = (person: number) => this.run("DELETE FROM shut_out WHERE person = ?", person);
  allShutOut = () =>
    this.all<ShutOut>("SELECT person AS id, god, at FROM shut_out ORDER BY at DESC");

  mute = (person: number, until: number) =>
    this.run("UPDATE people SET muted_until = ? WHERE id = ?", until, person);

  /**
   * Forgets who someone was, and everything they wrote. Their row stays, so that the places of
   * their messages still belong to somebody. They have to leave their rooms before.
   */
  erase(person: number): { row: PersonRow | undefined; photos: string[] } {
    const photos = this.dropPhotos("person = ?", person);
    this.run(
      `UPDATE messages SET body = NULL, lines = 0, reply = NULL, state = 'unsent'
       WHERE sender = ? AND event IS NULL`,
      person,
    );
    this.run("DELETE FROM reactions WHERE person = ?", person);
    this.run("DELETE FROM reports WHERE person = ?", person);
    this.run("DELETE FROM strikes WHERE person = ?", person);
    this.run("DELETE FROM blocks WHERE person = ?", person);
    this.run("DELETE FROM blocks WHERE blocked = ?", person);
    this.run("DELETE FROM devices WHERE person = ?", person);
    this.run("DELETE FROM members WHERE person = ?", person);
    const [row] = this.all<PersonRow>(
      `UPDATE people SET account = NULL, god = 0, element = '', image = '', name = NULL, gods = '[]',
         held = 0, official = 0, inside = 0, rev = ? WHERE id = ? RETURNING *`,
      this.nextRev(),
      person,
    );
    return { row, photos };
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
    for (const table of ["messages", "reactions", "reports", "cases", "strikes", "members"])
      this.run(`DELETE FROM ${table} WHERE room = ?`, room);
    this.run("DELETE FROM rooms WHERE id = ?", room);
    return photos;
  }

  // Who is in which room

  member = (room: number, person: number) =>
    this.one<MemberRow>("SELECT * FROM members WHERE room = ? AND person = ?", room, person);
  /** Everyone in a room, oldest first. Not for the hall: it would read too much for every message. */
  membersOf = (room: number) =>
    this.all<Listener>(
      `SELECT members.*, people.covered FROM members JOIN people ON people.id = members.person
       WHERE room = ? ORDER BY joined_at, person`,
      room,
    );
  /** Those who want to hear of every message. */
  loudMembersOf = (room: number) =>
    this.all<{ person: number }>(
      "SELECT person FROM members WHERE room = ? AND notify = 'all'",
      room,
    ).map(({ person }) => person);

  addMember = (member: {
    room: number;
    person: number;
    invited: boolean;
    first: number;
    notify?: Notify;
  }) =>
    this.run(
      `INSERT INTO members (room, person, invited, first, read, notify, joined_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      member.room,
      member.person,
      Number(member.invited),
      member.first,
      member.first,
      member.notify ?? "all",
      Date.now(),
    );
  accept = (room: number, person: number) =>
    this.run("UPDATE members SET invited = 0 WHERE room = ? AND person = ?", room, person);
  removeMember = (room: number, person: number) =>
    this.run("DELETE FROM members WHERE room = ? AND person = ?", room, person);
  setRead = (room: number, person: number, seq: number) =>
    this.run(
      "UPDATE members SET read = ? WHERE room = ? AND person = ? AND read < ?",
      seq,
      room,
      person,
      seq,
    );
  setNotify = (room: number, person: number, notify: Notify) =>
    this.run("UPDATE members SET notify = ? WHERE room = ? AND person = ?", notify, room, person);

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

  react(room: number, seq: number, person: number, reaction: number | null) {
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
    this.all<{ room: number; seq: number; tries: number }>(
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
  }
  putPhotoIn = (id: string, room: number, seq: number) =>
    this.run("UPDATE photos SET room = ?, seq = ? WHERE id = ?", room, seq, id);
  photosBy = (person: number, since: number) =>
    this.count("SELECT count(*) AS n FROM photos WHERE person = ? AND at > ?", person, since);
  /** How much room all photos take. */
  photoBytes = () => Number(this.recall(PHOTO_BYTES) ?? 0);

  private dropPhotos(which: string, ...values: Value[]): string[] {
    const photos = this.all<{ id: string; bytes: number }>(
      `DELETE FROM photos WHERE ${which} RETURNING id, bytes`,
      ...values,
    );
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
