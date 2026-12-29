import { type Claim, type ClaimReason, CLAIMS } from "@gaiaprotocol/personas";
import { useQuery } from "@tanstack/react-query";
import { useLayoutEffect, useState } from "react";
import logo from "../assets/logo.svg";
import { ask, reasonOf } from "../lib/api.ts";
import { go } from "../lib/route.ts";
import { dateOf, momentOf } from "../lib/words.ts";
import { useTitle } from "./hooks.ts";
import { Link } from "./Link.tsx";
import { Legal } from "./Side.tsx";

const WHY: Record<ClaimReason, string> = {
  defames: "It says something untrue about me that hurts my name",
  private: "It shows something private about me",
  image: "It shows me, and I did not agree to that",
  copyright: "It shows my work, and I did not agree to that",
};

/** For someone whose rights are hurt by a post. It needs no wallet, and does not show the post. */
export function Claims({ code, post }: { code?: string | undefined; post?: string | undefined }) {
  useTitle("Your rights");
  // In braces: browsers have begun to answer this with a promise, which is no way to clean up.
  useLayoutEffect(() => {
    scrollTo(0, 0);
  }, []);
  return (
    <main className="mx-auto min-h-dvh max-w-150 px-5 pt-[calc(env(safe-area-inset-top)+1.5rem)] pb-16">
      <Link to={{ at: "home" }} className="inline-flex items-center gap-3 font-display text-xl">
        <img src={logo.src} alt="" width="547" height="817" className="h-10 w-auto" />
        Personas
      </Link>
      {code ? <Outcome code={code} /> : <Form about={post} />}
      <Legal className="mt-12" />
    </main>
  );
}

const codeIn = (address: string) => /(?:\/p\/|^)([a-z\d]{10})(?:[/?#]|$)/.exec(address.trim())?.[1];

function Form({ about }: { about: string | undefined }) {
  const [address, setAddress] = useState(about ? `${location.origin}/p/${about}` : "");
  const [why, setWhy] = useState<ClaimReason>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const post = codeIn(address);
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError(undefined);
        try {
          const { claim } = await ask<{ claim: string }>("/personas/claims", {
            body: { post, why },
          });
          go({ at: "claims", code: claim });
        } catch (failure) {
          setError(reasonOf(failure));
        } finally {
          setBusy(false);
        }
      }}
    >
      <h1 className="mt-10 font-display text-3xl leading-tight font-semibold text-balance">
        A post violates your rights
      </h1>
      <p className="mt-4 text-base text-muted">
        Tell us which post it is, and we hide it right away for up to 30 days. Whoever wrote it can
        object. Then an AI looks at both sides, and the post comes back or stays hidden. Nobody at
        Gaia reads it.
      </p>
      <label className="mt-8 block font-semibold" htmlFor="address">
        The address of the post
      </label>
      <input
        id="address"
        value={address}
        autoComplete="off"
        spellCheck={false}
        placeholder="https://personas.gaia.cc/p/…"
        className="field mt-2 h-12 px-4.5"
        onChange={(event) => setAddress(event.target.value)}
      />
      <p className="mt-2 text-sm text-muted">
        “Share” below a post gives it to you. {address && !post && "This is not one."}
      </p>
      <fieldset className="mt-7">
        <legend className="font-semibold">What is wrong with it</legend>
        <div className="mt-2 grid">
          {CLAIMS.map((reason) => (
            <label
              key={reason}
              className="-mx-2 flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-2 hover:bg-white/5"
            >
              <input
                type="radio"
                name="why"
                className="size-4.5 flex-none accent-action"
                checked={why === reason}
                onChange={() => setWhy(reason)}
              />
              {WHY[reason]}
            </label>
          ))}
        </div>
      </fieldset>
      {error && (
        <p role="alert" className="mt-4 text-error">
          {error}
        </p>
      )}
      <button type="submit" className="pill mt-7 h-12 px-7" disabled={!post || !why || busy}>
        {busy ? "Sending…" : "Hide this post"}
      </button>
    </form>
  );
}

const STATES: Record<Claim["state"], (claim: Claim) => { title: string; body: string }> = {
  waiting: () => ({
    title: "An AI looks at the post first",
    body: "Many such reports came in today, so this one takes a little longer. Look here again in an hour.",
  }),
  held: ({ until }) => ({
    title: "The post is hidden",
    body: `Nobody but its writer sees it until ${until ? dateOf(until) : "further notice"}. If they do not object by then, it stays hidden for good.`,
  }),
  kept: () => ({
    title: "The post is there again",
    body: "Its writer objected, and the AI found that it may stay. If you see that differently, a court or the police can decide it, and we follow what they say.",
  }),
  gone: () => ({
    title: "The post is gone",
    body: "It is hidden for good, or its writer took it back.",
  }),
};

function Outcome({ code }: { code: string }) {
  const { data, error } = useQuery({
    queryKey: ["claim", code],
    queryFn: () => ask<Claim>(`/personas/claims/${code}`),
  });
  const shown = data && STATES[data.state](data);
  return (
    <section>
      <h1 className="mt-10 font-display text-3xl leading-tight font-semibold text-balance">
        {shown?.title ?? (error ? "There is nothing here" : "One moment…")}
      </h1>
      <p className="mt-4 text-base text-muted">{shown?.body ?? (error && reasonOf(error))}</p>
      {data && (
        <p className="mt-6 rounded-2xl bg-surface px-4.5 py-4 text-muted">
          You reported it on {momentOf(data.at)}. Keep the address of this page: it is the only way
          to see what became of it, because we did not ask who you are.
          <span className="mt-2 block font-mono text-sm wrap-anywhere text-fg">
            {location.origin}/claims/{code}
          </span>
        </p>
      )}
    </section>
  );
}
