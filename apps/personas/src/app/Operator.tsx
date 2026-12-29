import { useQuery } from "@tanstack/react-query";
import { ChevronRight, EyeOff } from "lucide-react";
import { useState } from "react";
import { ask } from "../lib/api.ts";
import { attempt, say } from "../lib/personas.ts";
import { client, numbersQuery } from "../lib/queries.ts";
import { sizeOf } from "../lib/words.ts";
import { closeSheet, openSheet, Question } from "./Sheet.tsx";

/** For those who run Gaia: why there is nothing to read, and how much there is. */
export function Masked() {
  const { data } = useQuery(numbersQuery);
  const numbers = [
    ["Posts today", data?.posts],
    ["Writers", data?.writers],
    ["Hidden", data?.hidden],
  ] as const;
  return (
    <section className="box bg-[linear-gradient(160deg,rgb(143_69_214/0.26),transparent_75%)] px-4 pt-3.75 pb-4">
      <h2 className="flex items-center gap-2.25 text-[1.1875rem] leading-6 tracking-[-0.02em]">
        <EyeOff className="size-6" strokeWidth={1.9} aria-hidden="true" />
        Masked for you
      </h2>
      <p className="mt-1.75 text-[#cabfd6]">
        What others write, their names and their photos are never sent to you. There is no button
        that turns this off.
      </p>
      <dl className="mt-3.5 grid grid-cols-3">
        {numbers.map(([name, value]) => (
          <div key={name}>
            <dt className="text-[0.84375rem] text-muted">{name}</dt>
            <dd className="text-2xl font-bold tracking-[-0.02em] tabular-nums">
              {value?.toLocaleString("en") ?? "–"}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function Toggle({
  title,
  children,
  on,
  onChange,
}: {
  title: string;
  children: string;
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className="row"
      onClick={() => onChange(!on)}
    >
      <span className="flex-1 leading-snug">
        <span className="block font-semibold">{title}</span>
        <small className="block text-sm text-muted">{children}</small>
      </span>
      <span
        className={`relative h-6.5 w-11 flex-none rounded-full transition-colors duration-200 after:absolute after:top-0.75 after:left-0.75 after:size-5 after:rounded-full after:bg-white after:transition-[translate] after:duration-250 ${
          on ? "bg-action after:translate-x-4.5" : "bg-[#3a3247]"
        }`}
      />
    </button>
  );
}

async function flip(which: "reading" | "writing", on: boolean) {
  const { queryKey } = numbersQuery;
  const before = client.getQueryData(queryKey);
  if (!before) return;
  client.setQueryData(queryKey, { ...before, switches: { ...before.switches, [which]: on } });
  const done = await attempt(ask(`/personas/switches/${which}`, { as: on ? "PUT" : "DELETE" }));
  if (!done) client.setQueryData(queryKey, before);
}

/** What those who run Gaia can turn off, without having read anything. */
export function Switches() {
  const { data } = useQuery(numbersQuery);
  const { reading, writing } = data?.switches ?? { reading: true, writing: true };
  return (
    <section className="box pb-1.5">
      <h2 className="px-4 pt-3.25 pb-2 text-[1.1875rem] leading-6 tracking-[-0.02em]">
        Your switches
      </h2>
      <Toggle title="Reading" on={reading} onChange={(on) => void flip("reading", on)}>
        People without a god can read
      </Toggle>
      <Toggle title="Posting" on={writing} onChange={(on) => void flip("writing", on)}>
        People can write new posts
      </Toggle>
      <button type="button" className="row" onClick={() => openSheet(<HideByAddress />)}>
        <span className="flex-1 font-semibold">Hide a post by its address</span>
        <ChevronRight className="size-5 text-muted" aria-hidden="true" />
      </button>
    </section>
  );
}

const codeIn = (address: string) => /(?:\/p\/|^)([a-z\d]{10})(?:[/?#]|$)/.exec(address.trim())?.[1];

function HideByAddress() {
  const [address, setAddress] = useState("");
  const change = async (on: boolean) => {
    const code = codeIn(address);
    if (!code) throw new Error("This is not the address of a post.");
    await ask(`/personas/hidden/${code}`, { as: on ? "PUT" : "DELETE" });
    say(on ? "The post is hidden." : "The post is there again.");
  };
  return (
    <Question title="Hide a post by its address" yes="Hide it" onYes={() => change(true)}>
      Paste the address that someone gave you. You do not have to open it.
      <input
        value={address}
        aria-label="The address of the post"
        placeholder="https://personas.gaia.cc/p/…"
        autoComplete="off"
        spellCheck={false}
        className="field mt-4 h-11 px-4.5 text-fg"
        onChange={(event) => setAddress(event.target.value)}
      />
      <button
        type="button"
        className="mt-3 font-semibold text-accent hover:underline"
        onClick={() => void attempt(change(false)).then((done) => done && closeSheet())}
      >
        Show it again instead
      </button>
    </Question>
  );
}

const percent = (part: number) => `${Math.round(part * 100)}%`;

/** How much there is of everything, and whom they shut out. */
export function Numbers() {
  const { data } = useQuery(numbersQuery);
  if (!data) return null;
  const { people, photos, used, shutOut } = data;
  const rows = [
    ["People who ever did something here", people.toLocaleString("en")],
    ["Photos", `${sizeOf(photos.bytes)} of ${sizeOf(photos.most)}`],
    ["Today's share of rows written", percent(used.rows)],
    ["Today's share of rows read", percent(used.reads)],
    ["Today's share of the AI", percent(used.ai)],
  ];
  return (
    <>
      <dl>
        {rows.map(([name, value]) => (
          <div key={name} className="flex justify-between gap-4 px-4 py-2.25">
            <dt className="text-muted">{name}</dt>
            <dd className="font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {shutOut.map(({ id, god }) => (
        <div key={id} className="flex items-center justify-between gap-4 px-4 py-2">
          <span>God #{god} is shut out</span>
          <button
            type="button"
            className="pill pill-line"
            onClick={() =>
              void attempt(ask(`/personas/shut-out/${id}`, { as: "DELETE" })).then((done) => {
                if (!done) return;
                say("They can come in again.");
                void client.invalidateQueries({ queryKey: numbersQuery.queryKey });
              })
            }
          >
            Let them in
          </button>
        </div>
      ))}
    </>
  );
}
