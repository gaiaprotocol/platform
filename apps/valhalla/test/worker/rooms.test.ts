import { reset } from "cloudflare:test";
import { HALL, LIMITS } from "@gaiaprotocol/valhalla";
import { afterEach, describe, expect, it } from "vitest";
import { compare, hall, Phone, phones } from "./phone.ts";

afterEach(reset);

const roomsOf = async (phone: Phone) => (await Phone.open(phone.who)).welcome.rooms;
const textsIn = async (phone: Phone, room: number) =>
  (await phone.ask("history", { room })).messages.flatMap(({ text }) => text ?? []);

/** Two people who said yes to each other, and their room. */
async function friends(aboutAna = {}, aboutBen = {}) {
  const [ana, ben] = [await Phone.open(aboutAna), await Phone.open(aboutBen)];
  const { message } = await ana.write(ben.id, "Hi");
  await ben.ask("accept", { room: message.room });
  await ana.rest();
  await ben.rest();
  return { ana, ben, room: message.room };
}

describe("a conversation", () => {
  it("starts as a request, and opens with a yes", async () => {
    const [ana, ben, eve] = [await Phone.open(), await Phone.open(), await Phone.open()];
    const { message, room } = await ana.write(ben.id, "Hi, nice god");
    expect(room).toMatchObject({ kind: "direct", invited: false, waiting: true, last: 1, read: 1 });
    expect(room?.people.sort()).toEqual([ana.id, ben.id].sort());

    const forBen = (await ben.hear("room")).room;
    expect(forBen).toMatchObject({ id: room?.id, invited: true, waiting: false, read: 0 });
    expect((await ben.hear("message")).message.text).toBe("Hi, nice god");

    // Before the yes, nobody hears that they read it.
    ben.tell({ t: "read", room: message.room, seq: 1 });
    ben.tell({ t: "typing", room: message.room });
    await ben.ask("history", { room: message.room });
    expect(await ana.rest()).toEqual([]);

    expect(await ben.ask("accept", { room: message.room })).toMatchObject({ invited: false });
    expect((await ana.hear("room")).room).toMatchObject({ waiting: false, seen: 1 });
    ben.tell({ t: "typing", room: message.room });
    expect(await ana.hear("typing")).toMatchObject({ who: ben.id });
    expect(await eve.rest()).toEqual([]);
  });

  it("takes an answer for a yes", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    const { message } = await ana.write(ben.id, "Hi");
    const { room } = await ben.say(message.room, "Hello!");
    expect(room).toMatchObject({ invited: false });
    expect((await ana.hear("message")).message.text).toBe("Hello!");
  });

  it("is one room, whoever writes first", async () => {
    const { ana, ben, room } = await friends();
    expect((await ben.write(ana.id, "Me too")).message.room).toBe(room);
    expect((await ana.write(ben.id, "Yes")).message.room).toBe(room);
  });

  it("lets someone wait with few messages only", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    for (let i = 0; i < LIMITS.unanswered; i++) await ana.write(ben.id, `Hello ${i}`);
    await expect(ana.write(ben.id, "Hello?!")).rejects.toThrow("not said yes");
    // Closing the request does not give them more.
    const { room } = await ben.hear("room");
    await ben.ask("leave", { room: room.id });
    await expect(ana.write(ben.id, "Hello?!")).rejects.toThrow("not said yes");
    expect(await ben.rest("room")).toEqual([]);
  });

  it("tells the other one what was read", async () => {
    const { ana, ben, room } = await friends();
    await ana.say(room, "Did you see this?");
    ben.tell({ t: "read", room, seq: 2 });
    expect(await ana.hear("seen")).toEqual({ t: "seen", room, seq: 2 });
  });

  it("is closed for one, and comes back with something new", async () => {
    const { ana, ben, room } = await friends();
    await ben.ask("leave", { room });
    expect(await ben.hear("left-room")).toEqual({ t: "left-room", room });
    expect((await roomsOf(ben)).map(({ id }) => id)).toEqual([HALL]);
    await expect(ben.say(room, "Still here?")).rejects.toThrow("not in this chat");
    // For the one who kept it, it is still a conversation with the other.
    const kept = (await roomsOf(ana)).find(({ id }) => id === room);
    expect(kept?.people.toSorted()).toEqual([ana.id, ben.id].toSorted());

    // They said yes once, so it does not ask again, however much there was before.
    for (const text of ["Are you there?", "Hello?", "Hm", "Well"]) await ana.say(room, text);
    expect((await ben.hear("room")).room).toMatchObject({ id: room, invited: false, first: 1 });
    expect(await textsIn(ben, room)).toEqual(["Are you there?", "Hello?", "Hm", "Well"]);
    expect(await textsIn(ana, room)).toEqual(["Hi", "Are you there?", "Hello?", "Hm", "Well"]);
  });

  it("asks again when it was closed without a yes", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    const { room } = (await ana.write(ben.id, "Hi")).message;
    await ben.ask("leave", { room });
    await ben.hear("left-room");
    await ana.say(room, "Hello?");
    expect((await ben.hear("room", (news) => news.room.first === 1)).room.invited).toBe(true);
  });

  it("is deleted when both closed it", async () => {
    const { ana, ben, room } = await friends();
    await ana.ask("leave", { room });
    await ben.ask("leave", { room });
    const again = await ana.write(ben.id, "A new start");
    expect(again.message).toMatchObject({ seq: 1 });
    expect(again.room).toMatchObject({ waiting: true });
    // A phone that was away still knows the old one, and must not take this one for it.
    expect(again.message.room).not.toBe(room);
  });

  it("is out of reach for others", async () => {
    const { ana, room } = await friends();
    const eve = await Phone.open();
    const { seq } = (await ana.say(room, "Between us")).message;
    await expect(eve.ask("history", { room })).rejects.toThrow("not in this chat");
    await expect(eve.say(room, "I am here too")).rejects.toThrow("not in this chat");
    await expect(eve.ask("react", { room, seq, emoji: "👍" })).rejects.toThrow("not in this chat");
    await expect(eve.ask("report", { room, seq })).rejects.toThrow("not in this chat");
    await expect(eve.ask("accept", { room })).rejects.toThrow("not in this chat");
    await expect(eve.ask("add", { room, people: [eve.id] })).rejects.toThrow("not in this chat");
    eve.tell({ t: "read", room, seq: 1 });
    eve.tell({ t: "typing", room });
    await eve.rest();
    expect(await ana.rest()).toEqual([]);
    expect(eve.raw.join()).not.toContain("Between us");
  });

  it("ends when one blocks the other", async () => {
    const { ana, ben, room } = await friends();
    await ana.say(HALL, "Before the block");
    await ben.ask("block", { who: ana.id, on: true });
    expect((await ben.hear("me")).me.blocked).toEqual([ana.id]);
    await expect(ana.say(room, "Why?")).rejects.toThrow("cannot write to them");
    await expect(ben.say(room, "Because")).rejects.toThrow("You blocked them");

    // In the hall both go on, but the one never gets to read the other.
    await ben.rest();
    await ana.say(HALL, "After the block");
    expect((await ben.hear("message")).message).toMatchObject({ from: ana.id, gone: "blocked" });
    expect(ben.raw.join()).not.toContain("After the block");
    await expect(ana.makeGroup("Come", [ben.id])).rejects.toThrow("can join");

    await ben.ask("block", { who: ana.id, on: false });
    expect(await textsIn(ben, HALL)).toEqual(["Before the block", "After the block"]);
    await ana.say(room, "Thank you");
  });

  it("is not possible with oneself or with nobody", async () => {
    const ana = await Phone.open();
    await expect(ana.write(ana.id, "Me")).rejects.toThrow("yourself");
    await expect(ana.write(900, "Anyone?")).rejects.toThrow("not in Valhalla");
  });

  it("stops when the other one has no god any more", async () => {
    const { ana, ben, room } = await friends();
    await compare({ holders: [ana.who.account], madeAt: Date.now() + 60 * 60_000 });
    expect(await ben.closing()).toBe(4403);
    expect((await ana.hear("person")).person).toMatchObject({ id: ben.id, inside: false });
    await expect(ana.say(room, "Hello?")).rejects.toThrow("not in Valhalla any more");
    // With a new god, everything is where it was.
    const back = await Phone.open({ ...ben.who, god: 7 });
    expect(back.id).toBe(ben.id);
    expect((await ana.hear("person")).person).toMatchObject({ inside: true, god: 7 });
    await ana.say(room, "You are back!");
  });
});

describe("a group", () => {
  it("has a name, and the people that its maker chose", async () => {
    const { ana, ben } = await friends();
    const cat = await Phone.open();
    const group = await ana.makeGroup("  Fire   gods ", [ben.id, cat.id]);
    expect(group).toMatchObject({ kind: "group", title: "Fire gods", owner: ana.id, last: 1 });
    // Ben knows Ana, so he is in at once. Cat does not.
    expect((await ben.hear("room")).room).toMatchObject({ title: "Fire gods", invited: false });
    expect((await cat.hear("room")).room).toMatchObject({ title: "Fire gods", invited: true });
    expect((await cat.hear("message")).message.event).toEqual({ kind: "created" });
    await cat.ask("accept", { room: group.id });
    await cat.say(group.id, "Hi all");
    expect((await ben.hear("message", (news) => !news.message.event)).message.text).toBe("Hi all");
  });

  it("is made once, also for an app that did not hear the answer", async () => {
    const { ana, ben } = await friends();
    const id = crypto.randomUUID();
    const group = await ana.makeGroup("Once", [ben.id], id);
    expect(await ana.makeGroup("Once", [ben.id], id)).toEqual(group);
    expect((await Phone.open(ana.who)).welcome.rooms).toHaveLength(3);
    await ana.ask("leave", { room: group.id });
    await expect(ana.makeGroup("Once", [ben.id], id)).rejects.toThrow("not in this chat");
  });

  it("needs a name and people", async () => {
    const { ana, ben } = await friends();
    await expect(ana.makeGroup(" ", [ben.id])).rejects.toThrow("a name");
    const long = "a".repeat(LIMITS.title + 1);
    await expect(ana.makeGroup(long, [ben.id])).rejects.toThrow("at most 40");
    await expect(ana.makeGroup("Me", [ana.id])).rejects.toThrow("can join");
  });

  it("shows people who come later only what comes after them", async () => {
    const { ana, ben } = await friends();
    const cat = await Phone.open();
    const { id: room } = await ana.makeGroup("Old friends", [ben.id]);
    const { seq } = (await ana.say(room, "Before Cat")).message;
    await ben.ask("add", { room, people: [cat.id, cat.id, ben.id] });
    const { room: forCat } = await cat.hear("room");
    expect(forCat).toMatchObject({ first: seq, last: seq + 1, invited: true });
    expect((await cat.hear("message")).message.event).toEqual({ kind: "added", who: cat.id });
    await ana.ask("react", { room, seq, emoji: "🔥" });
    await expect(cat.ask("react", { room, seq, emoji: "👍" })).rejects.toThrow("not there");
    await ana.say(room, "After Cat");
    expect(await textsIn(cat, room)).toEqual(["After Cat"]);
    expect((await Phone.open(cat.who)).raw.join()).not.toContain("Before Cat");
    expect(cat.raw.join()).not.toContain("Before Cat");
  });

  it("is led by one person", async () => {
    const { ana, ben } = await friends();
    const cat = await Phone.open();
    const { id: room } = await ana.makeGroup("One", [ben.id, cat.id]);
    await expect(ben.ask("rename", { room, title: "Two" })).rejects.toThrow("who leads");
    await expect(ben.ask("remove", { room, who: cat.id })).rejects.toThrow("who leads");
    await expect(cat.ask("add", { room, people: [ben.id] })).rejects.toThrow("Say yes");
    await ana.ask("rename", { room, title: "Two" });
    expect((await ben.hear("room", (news) => news.room.title === "Two")).room.id).toBe(room);

    await ana.ask("remove", { room, who: ben.id });
    await ben.hear("left-room");
    await ana.say(room, "Without Ben");
    await expect(ben.ask("history", { room })).rejects.toThrow("not in this chat");
    expect(ben.raw.join()).not.toContain("Without Ben");

    // When the leader goes, someone else leads.
    await cat.ask("accept", { room });
    await ana.ask("leave", { room });
    const forCat = await cat.hear("room", (news) => news.room.owner === cat.id);
    expect(forCat.room.people).toEqual([cat.id]);
    expect((await cat.ask("history", { room })).messages.at(-1)?.event).toEqual({ kind: "left" });
  });

  it("is not shown to someone who was removed, whatever their app sends again", async () => {
    const { ana, ben } = await friends();
    const { id: room } = await ana.makeGroup("One", [ben.id]);
    const draft = { id: crypto.randomUUID(), text: "Mine" };
    expect((await ben.ask("send", { room, draft })).message.text).toBe("Mine");
    await ana.ask("remove", { room, who: ben.id });
    await ana.ask("rename", { room, title: "Without Ben" });
    const answer = await ben.ask("send", { room, draft });
    expect(answer).toEqual({ message: expect.objectContaining({ text: "Mine" }) });
    expect(ben.raw.join()).not.toContain("Without Ben");
  });

  it("says yes once, for everyone to hear", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    const { id: room } = await ana.makeGroup("One", [ben.id]);
    await ben.ask("accept", { room });
    await ana.hear("room", (news) => news.room.id === room);
    await ben.ask("accept", { room });
    await ben.ask("accept", { room: HALL });
    expect(await ana.rest("room")).toEqual([]);
  });

  it("has a largest size", async () => {
    const ana = await Phone.open();
    const others = await phones(LIMITS.group);
    const people = others.map(({ id }) => id);
    await expect(ana.makeGroup("All", people)).rejects.toThrow("at most 100");
    const { id: room } = await ana.makeGroup("All", people.slice(1));
    await expect(ana.ask("add", { room, people })).rejects.toThrow("at most 100");
  });

  it("cannot be left in the hall's place", async () => {
    const ana = await Phone.open();
    await expect(ana.ask("leave", { room: HALL })).rejects.toThrow("Everyone");
    await expect(ana.ask("rename", { room: HALL, title: "Mine" })).rejects.toThrow("not a group");
    await expect(ana.ask("remove", { room: HALL, who: 1 })).rejects.toThrow("not a group");
  });
});

describe("someone who erases themselves", () => {
  it("takes along everything they wrote", async () => {
    const { ana, ben, room } = await friends({ name: "ana" });
    const cat = await Phone.open();
    const { id: group } = await ana.makeGroup("Ours", [ben.id]);
    await ana.say(HALL, "Words in the hall");
    await ana.say(room, "Words for Ben");
    await ana.say(group, "Words for all");
    await ben.say(HALL, "Mine stay");
    await hall().erase(ana.who.account);
    expect(await ana.closing()).toBe(4410);

    const { person } = await cat.hear("person", (news) => news.person.id === ana.id);
    expect(person).toMatchObject({ erased: true, inside: false, name: null, god: 0, gods: [] });
    const back = await Phone.open(ben.who);
    for (const words of ["Words in the hall", "Words for Ben", "Words for all"])
      expect(back.raw.join()).not.toContain(words);
    expect(back.raw.join()).toContain("Mine stay");
    expect(back.welcome.rooms.find(({ id }) => id === group)?.owner).toBe(ben.id);
  });

  it("can still do it after selling their god", async () => {
    const { ana, ben, room } = await friends();
    await ana.say(room, "Words for Ben");
    await compare({ holders: [ben.who.account], madeAt: Date.now() + 60 * 60 * 1_000 });
    expect(await ana.closing()).toBe(4403);
    await hall().erase(ana.who.account);
    const { person } = await ben.hear("person", (news) => Boolean(news.person.erased));
    expect(person.id).toBe(ana.id);
    expect((await Phone.open(ben.who)).raw.join()).not.toContain("Words for Ben");
    // Someone who never was here has nothing to take back.
    await hall().erase("nobody");
  });
});
