import type { Me, Message, Person, Room, Welcome } from "@gaiaprotocol/valhalla";

/* A hall in which nothing happens, for tests to change. */

export const ME = 1;

export const me: Me = { id: ME, covered: false, mutedUntil: 0, blocked: [], pushKey: "" };

export const person = (id: number, more: Partial<Person> = {}): Person => ({
  id,
  god: id,
  image: "",
  element: "Stone",
  name: null,
  gods: [],
  held: 1,
  official: false,
  inside: true,
  ...more,
});

export const room = (id: number, more: Partial<Room> = {}): Room => ({
  id,
  kind: "group",
  title: "Friends",
  people: [ME, 2],
  owner: ME,
  invited: false,
  waiting: false,
  first: 0,
  last: 0,
  read: 0,
  seen: 0,
  purged: 0,
  notify: "all",
  ...more,
});

export const message = (room: number, seq: number, more: Partial<Message> = {}): Message => ({
  room,
  seq,
  from: 2,
  at: seq * 1_000,
  text: `Message ${seq}`,
  ...more,
});

/** Messages of a room, from one place to another. */
export const messages = (room: number, from: number, to: number): Message[] =>
  Array.from({ length: to - from + 1 }, (_, i) => message(room, from + i));

export const welcome = (more: Partial<Welcome> = {}): Welcome => ({
  t: "welcome",
  hall: "a",
  rev: 1,
  mark: "seat",
  me,
  people: [person(ME), person(2)],
  rooms: [],
  messages: [],
  behind: [],
  here: [ME],
  ...more,
});
