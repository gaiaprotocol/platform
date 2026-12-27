import { reset } from "cloudflare:test";
import { HALL } from "@gaiaprotocol/valhalla";
import { afterEach, describe, expect, it } from "vitest";
import { hall, Phone, request } from "./phone.ts";

afterEach(reset);

const openGaia = () => Phone.open({ official: true, covered: true });

describe("shutting someone out", () => {
  it("deletes what they wrote and keeps their account out", async () => {
    const gaia = await openGaia();
    const [ana, ben] = [await Phone.open({ god: 127 }), await Phone.open()];
    const { seq } = (await ana.say(HALL, "Words in the hall")).message;
    const { room } = await ana.write(ben.id, "Words to one");
    await ben.rest();

    const list = await gaia.ask("shut-out", { who: ana.id, on: true });
    expect(list).toEqual([{ id: ana.id, god: 127, at: expect.any(Number) }]);
    expect(await ana.closing()).toBe(4423);
    const { person } = await ben.hear("person", (news) => news.person.id === ana.id);
    expect(person).toMatchObject({ inside: false, erased: true, name: null });
    for (const id of [HALL, room?.id ?? 0]) {
      const { messages } = await ben.ask("history", { room: id });
      expect(messages).toHaveLength(1);
      expect(messages[0]).toMatchObject({ from: ana.id, gone: "unsent" });
    }
    expect(seq).toBe(1);

    // Neither from another device, nor after taking everything back.
    await hall().erase(ana.who.account);
    const again = Phone.open({ ...ana.who, session: "second" });
    await expect(again).rejects.toThrow("Closed with 4423");
    const upload = await request("photos", ana.who, { method: "POST", body: "a photo" });
    expect(upload.status).toBe(403);
    expect((await openGaia()).welcome.stats?.shutOut).toEqual(list);
  });

  it("can be taken back, and what they wrote stays deleted", async () => {
    const gaia = await openGaia();
    const ana = await Phone.open();
    await ana.say(HALL, "Words in the hall");
    await gaia.ask("shut-out", { who: ana.id, on: true });
    expect(await gaia.ask("shut-out", { who: ana.id, on: false })).toEqual([]);
    const back = await Phone.open(ana.who);
    expect(back.id).toBe(ana.id);
    expect(back.raw.join()).not.toContain("Words");
    await back.say(HALL, "Hello again");
  });

  it("holds for every account that has one of their wallets", async () => {
    const gaia = await openGaia();
    const ana = await Phone.open({ wallets: ["one", "two"] });
    await gaia.ask("shut-out", { who: ana.id, on: true });
    const another = Phone.open({ wallets: ["three", "two"] });
    await expect(another).rejects.toThrow("Closed with 4423");
    await Phone.open({ wallets: ["three"] });
    await gaia.ask("shut-out", { who: ana.id, on: false });
    await Phone.open({ wallets: ["three", "two"] });
  });

  it("is for accounts of Gaia, and not against them", async () => {
    const gaia = await openGaia();
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    // A browser that Gaia once used is covered, but whoever uses it now is not Gaia.
    const covered = await Phone.open({ covered: true });
    for (const one of [ana, covered])
      for (const on of [true, false])
        await expect(one.ask("shut-out", { who: ben.id, on })).rejects.toThrow("Only Gaia");
    const other = await openGaia();
    for (const { id } of [gaia, other])
      await expect(gaia.ask("shut-out", { who: id, on: true })).rejects.toThrow("Gaia itself");
    await expect(gaia.ask("shut-out", { who: 99, on: true })).rejects.toThrow("not in Valhalla");
    await hall().erase(ana.who.account);
    const gone = gaia.ask("shut-out", { who: ana.id, on: true });
    await expect(gone).rejects.toThrow("not in Valhalla any more");
    await ben.rest();
  });
});
