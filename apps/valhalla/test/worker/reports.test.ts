import { reset, runDurableObjectAlarm } from "cloudflare:test";
import { HALL } from "@gaiaprotocol/valhalla";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { judgeWith, verdictIn } from "../../worker/judge.ts";
import { sendPhoto } from "./photo.ts";
import { hall, Phone, setJudge } from "./phone.ts";

let asked: string[] = [];
const bad = async (text: string) => {
  asked.push(text);
  return text.includes("cruel") ? ("bad" as const) : ("ok" as const);
};
beforeEach(async () => {
  asked = [];
  await setJudge({ text: bad });
});
afterEach(async () => {
  vi.useRealTimers();
  await reset();
});

const many = (count: number) => Promise.all(Array.from({ length: count }, () => Phone.open()));

describe("a reported message", () => {
  it("is hidden when the AI agrees", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    const { seq } = (await ana.say(HALL, "Something cruel")).message;
    await ben.hear("message");
    await ben.ask("report", { room: HALL, seq });
    const { message } = await ben.hear("message");
    expect(message).toMatchObject({ seq, gone: "hidden" });
    expect(message).not.toHaveProperty("text");
    expect((await ana.hear("message")).message).toMatchObject({ seq, gone: "hidden" });
    expect(asked).toEqual(["Something cruel"]);
  });

  it("stays when the AI does not agree, and is looked at once", async () => {
    const [ana, ben, cat] = [await Phone.open(), await Phone.open(), await Phone.open()];
    const { seq } = (await ana.say(HALL, "I do not like this god")).message;
    await ben.ask("report", { room: HALL, seq });
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    await cat.ask("report", { room: HALL, seq });
    await cat.ask("report", { room: HALL, seq });
    expect((await ben.ask("history", { room: HALL })).messages[0]?.gone).toBeUndefined();
    expect(asked).toHaveLength(1);
  });

  it("is hidden by three people whatever the AI says", async () => {
    const ana = await Phone.open();
    const { seq } = (await ana.say(HALL, "Meh")).message;
    for (const phone of await many(3)) await phone.ask("report", { room: HALL, seq });
    expect((await ana.hear("message")).message).toMatchObject({ gone: "hidden" });
    // Three people alone cannot silence someone.
    expect((await Phone.open(ana.who)).welcome.me.mutedUntil).toBe(0);
  });

  it("may have a photo, which the AI looks at too", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    await sendPhoto(ana, HALL, "Look");
    const { seq } = (await ben.hear("message")).message;
    await setJudge({ text: bad, photo: async () => "bad" });
    await ben.ask("report", { room: HALL, seq });
    expect((await ben.hear("message")).message.gone).toBe("hidden");
  });

  it("waits for an AI that is not there", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    const { seq } = (await ana.say(HALL, "Something cruel")).message;
    let tries = 0;
    await setJudge({
      text: async () => {
        tries++;
        throw new Error("down");
      },
    });
    await ben.ask("report", { room: HALL, seq });
    await vi.waitFor(() => expect(tries).toBe(1));
    await setJudge({ text: bad });
    await runDurableObjectAlarm(hall());
    expect(asked).toEqual([]);
    vi.setSystemTime(Date.now() + 6 * 60_000);
    await runDurableObjectAlarm(hall());
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    expect((await ben.ask("history", { room: HALL })).messages[0]?.gone).toBe("hidden");
  });

  it("cannot be one's own", async () => {
    const ana = await Phone.open();
    const { seq } = (await ana.say(HALL, "Mine")).message;
    await expect(ana.ask("report", { room: HALL, seq })).rejects.toThrow("your own");
  });
});

describe("someone whose messages are hidden again and again", () => {
  it("cannot write for a week", async () => {
    const [ana, ben] = [await Phone.open(), await Phone.open()];
    for (let i = 0; i < 3; i++) {
      const { seq } = (await ana.say(HALL, `Something cruel ${i}`)).message;
      await ben.ask("report", { room: HALL, seq });
      await ana.hear("message", ({ message }) => message.seq === seq && message.gone === "hidden");
    }
    const week = Date.now() + 7 * 24 * 60 * 60_000;
    expect((await ana.hear("me")).me.mutedUntil).toBeGreaterThan(week - 60_000);
    await expect(ana.say(HALL, "Sorry")).rejects.toThrow("cannot write for now");
    await expect(ana.write(ben.id, "Sorry")).rejects.toThrow("cannot write for now");
    const { seq } = (await ben.say(HALL, "Peace")).message;
    await expect(ana.ask("react", { room: HALL, seq, emoji: "👍" })).rejects.toThrow("for now");
  });
});

describe("the AI", () => {
  it("sees a photo as it is, and has to answer at once", async () => {
    const inputs: unknown[] = [];
    const run = async (_model: string, input: unknown) => {
      inputs.push(input);
      return { choices: [{ message: { content: "BAD" } }] };
    };
    const judge = judgeWith({ run } as unknown as Ai);
    expect(await judge.photo(new Uint8Array([255, 216, 255, 217]))).toBe("bad");
    expect(inputs[0]).toMatchObject({
      messages: [
        { role: "system" },
        { content: [{ image_url: { url: "data:image/jpeg;base64,/9j/2Q==" } }] },
      ],
      chat_template_kwargs: { enable_thinking: false },
    });
  });

  it("is taken at its last word", () => {
    expect(verdictIn("OK")).toBe("ok");
    expect(verdictIn(" bad.\n")).toBe("bad");
    expect(verdictIn("Is it OK? It threatens someone, so BAD")).toBe("bad");
    expect(() => verdictIn("I cannot help with that")).toThrow("no verdict");
    expect(() => verdictIn("")).toThrow("no verdict");
  });
});
