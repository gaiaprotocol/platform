import type { Draft, Message, Room } from "@gaiaprotocol/valhalla";
import { dropOutgoing, keepDrafts, keepOutgoing } from "./kept.ts";
import { type Known, otherIn, placeOf } from "./known.ts";
import { Lost, Refusal } from "./link.ts";
import type { Outgoing } from "./outgoing.ts";
import { rememberPhoto, upload } from "./photo.ts";
import { app, hearNews, link, reasonOf, say } from "./valhalla.ts";

/* What people write, from the first letter until the hall has it. */

const SECOND = 1_000;
const HOUR = 60 * 60 * SECOND;

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

// Drafts

/** What has changed since the drafts were last written down, and whose drafts these are. */
let unsaved: { of: Known; drafts: Record<string, string> } | undefined;
let saving: ReturnType<typeof setTimeout> | undefined;

export function keepDraft(place: string, text: string) {
  const { known, drafts } = app.get();
  if (!known) return;
  const { [place]: _, ...rest } = drafts;
  app.set({ drafts: text ? { ...rest, [place]: text } : rest });
  unsaved ??= { of: known, drafts: {} };
  unsaved.drafts[place] = text;
  saving ??= setTimeout(saveDrafts, SECOND / 2);
}

/** Writes them down at once, for when the app may be closed any moment. */
export function saveDrafts() {
  clearTimeout(saving);
  saving = undefined;
  if (unsaved) void keepDrafts(unsaved.of, unsaved.drafts);
  unsaved = undefined;
}

let typedAt = 0;

export function tellTyping(room: number) {
  const now = Date.now();
  if (now - typedAt < 3 * SECOND) return;
  typedAt = now;
  link.tell({ t: "typing", room });
}

// The outbox

export type Words = Pick<Outgoing, "text" | "god" | "reply" | "photo">;

/** Sends something, now or as soon as there is a connection. */
export function send(to: Outgoing["to"], words: Words) {
  const { known, outbox } = app.get();
  if (!known) return;
  const outgoing: Outgoing = { ...words, id: crypto.randomUUID(), to, at: Date.now() };
  app.set({ outbox: [...outbox, outgoing] });
  void keepOutgoing(known, outgoing);
  typedAt = 0;
  void deliver(placeOf(to, known));
}

function change(id: string, how: (outgoing: Outgoing) => Outgoing) {
  const { known, outbox } = app.get();
  const changed = outbox.map((one) => (one.id === id ? how(one) : one));
  app.set({ outbox: changed });
  const it = changed.find((one) => one.id === id);
  if (known && it) void keepOutgoing(known, it);
}

export function dropFromOutbox(id: string) {
  const { known, outbox } = app.get();
  app.set({ outbox: outbox.filter((one) => one.id !== id) });
  if (known) void dropOutgoing(known, id);
}

export function sendAgain(outgoing: Outgoing) {
  change(outgoing.id, (one) => {
    const { error: _, photo, ...rest } = one;
    if (!photo) return rest;
    const { id, ...own } = photo;
    // The hall lets go of photos that are in no message after a day.
    const there = id !== undefined && Date.now() - outgoing.at < 20 * HOUR;
    return { ...rest, photo: there ? photo : own };
  });
  const { known } = app.get();
  if (known) void deliver(placeOf(outgoing.to, known));
}

/** Puts the words of a message that was not sent back to where they were written. */
export function editAgain({ id, to, text }: Outgoing) {
  const { known, drafts } = app.get();
  if (!known || text === undefined) return;
  const place = placeOf(to, known);
  dropFromOutbox(id);
  keepDraft(place, [text, drafts[place]].filter(Boolean).join("\n"));
}

/** Takes out what has arrived. The hall may have got it although its answer was lost. */
export function dropArrived(messages: readonly Message[]) {
  const waiting = new Set(app.get().outbox.map(({ id }) => id));
  for (const { id } of messages) if (id !== undefined && waiting.has(id)) dropFromOutbox(id);
}

/** Takes out what was written to chats that are not there any more. It would show nowhere. */
export function dropStranded() {
  const { known, outbox } = app.get();
  const stranded = outbox.filter(({ to }) => {
    if ("room" in to) return !known?.rooms.has(to.room);
    const person = known?.people.get(to.person);
    return !person || Boolean(person.erased);
  });
  for (const { id } of stranded) dropFromOutbox(id);
  if (stranded.length)
    say("One of your chats is not there any more, so what you wrote there last was not sent.");
}

/** What waits to be sent in a room, or to someone there is no room with so far. */
export const waitingIn = (outbox: readonly Outgoing[], room: Room, me: number) =>
  outbox.filter(({ to }) => ("room" in to ? to.room === room.id : to.person === otherIn(room, me)));

/** A message that gets lost so often while there is a connection has something wrong with it. */
const MOST_LOST = 3;
/** By then it is certain whether the connection works. */
const TIME_TO_TELL = 5 * SECOND;

/** Messages to one place arrive in the order they were written in. Others do not wait for them. */
const busy = new Set<string>();

export function deliverAll() {
  const { known, outbox } = app.get();
  if (!known) return;
  for (const place of new Set(outbox.map(({ to }) => placeOf(to, known)))) void deliver(place);
}

async function deliver(place: string) {
  if (busy.has(place)) return;
  busy.add(place);
  let lost = 0;
  try {
    for (;;) {
      const { on, known, outbox } = app.get();
      const next = known && outbox.find((one) => !one.error && placeOf(one.to, known) === place);
      // It goes on when there is a connection again.
      if (!on || !next) return;
      try {
        await deliverOne(next);
        lost = 0;
      } catch (error) {
        if (error instanceof Refusal && error.wait !== undefined) await pause(error.wait);
        else if (error instanceof Lost && ++lost < MOST_LOST) {
          link.test();
          await pause(TIME_TO_TELL);
        } else {
          const reason = error instanceof Lost ? "It did not get through." : reasonOf(error);
          change(next.id, (one) => ({ ...one, error: reason }));
          lost = 0;
        }
      }
    }
  } finally {
    busy.delete(place);
  }
}

async function deliverOne({ id, to, text, god, reply, photo }: Outgoing) {
  // It can be taken back while its photo is on the way, and someone else can sign in.
  const isWanted = () => app.get().outbox.some((one) => one.id === id);
  let sent = photo?.id;
  if (photo && !sent) {
    sent = await upload(photo.jpeg);
    if (!isWanted()) return;
    await rememberPhoto(sent, photo.jpeg);
    const known = { ...photo, id: sent };
    change(id, (one) => ({ ...one, photo: known }));
  }
  if (!isWanted()) return;
  const draft: Draft = {
    id,
    ...(text === undefined ? {} : { text }),
    ...(god === undefined ? {} : { god }),
    ...(reply === undefined ? {} : { reply }),
    ...(sent === undefined ? {} : { photo: sent }),
  };
  const { message, room } = await link.ask(
    "send",
    "room" in to ? { room: to.room, draft } : { to: to.person, draft },
  );
  const { known } = app.get();
  if (!known) return;
  if (room) hearNews({ t: "room", room });
  hearNews({ t: "message", rev: known.rev, message });
}
