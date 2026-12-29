import { afterEach, describe, expect, it, vi } from "vitest";
import { ask, onChanged, Outdated, Refusal } from "../../src/lib/api.ts";
import { forgetAll } from "../../src/lib/forget.ts";

afterEach(() => vi.unstubAllGlobals());

/** Answers once the test says so. */
function slow(body: unknown, status = 200) {
  let answer = () => {};
  const asked: [URL, RequestInit][] = [];
  vi.stubGlobal("fetch", (url: URL, init: RequestInit) => {
    asked.push([url, init]);
    return new Promise((done) => {
      answer = () =>
        done(status === 204 ? new Response(null, { status }) : Response.json(body, { status }));
    });
  });
  return { asked, answer: () => answer() };
}

describe("asking the API", () => {
  it("sends nothing before which a browser asks whether it may", async () => {
    const { asked, answer } = slow(null, 204);
    const done = ask("/personas/posts/aaaaaaaaaa/laurel", { as: "PUT", body: { to: "x" } });
    answer();
    await done;
    const [[url, init] = []] = asked;
    expect(url?.search).toBe("?as=PUT");
    expect(init).toMatchObject({ method: "POST", credentials: "include", body: '{"to":"x"}' });
    expect(init?.headers).toBeUndefined();
  });

  it("does not hand on an answer once someone else sits there", async () => {
    for (const status of [200, 204, 403]) {
      const { answer } = slow({ text: "Secret words", error: "Secret words" }, status);
      const done = ask("/personas/posts").then(
        (value) => JSON.stringify(value),
        (error: unknown) => error,
      );
      forgetAll();
      answer();
      expect(await done).toBeInstanceOf(Outdated);
    }
    // Who sits there is what this is about.
    const { answer } = slow({ mask: "on" });
    const done = ask("/personas/start", { isAboutWho: true });
    forgetAll();
    answer();
    expect(await done).toEqual({ mask: "on" });
  });

  it("notices when the API knows better who is there", async () => {
    let times = 0;
    onChanged(() => void times++);
    for (const [status, body] of [
      [401, { error: "Sign in first" }],
      [403, { error: "Lift the mask first", masked: true }],
      [404, { error: "Not there" }],
    ] as const) {
      const { answer } = slow(body, status);
      const done = ask("/personas/posts");
      answer();
      await expect(done).rejects.toMatchObject({ status, message: body.error });
      await expect(done).rejects.toBeInstanceOf(Refusal);
    }
    expect(times).toBe(2);
  });
});
