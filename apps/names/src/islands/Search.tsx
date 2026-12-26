import { ApiError } from "@gaiaprotocol/wallet";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { api } from "../lib/api.ts";
import { letteringOf, type MyName, pathOf } from "../lib/names.ts";
import { Claim } from "./Claim.tsx";
import { Stone, StoneField } from "./Stone.tsx";

const PAUSE_MS = 250;

/** The name someone means by what they typed: with or without .gaia, and with spaces around it. */
const meant = (typed: string) =>
  typed
    .trim()
    .replace(/\.gaia$/i, "")
    .toLowerCase();

/** Looks a name up while it is typed on the stone, and registers it. */
export function Search({
  replacing,
  onRegistered,
  focus = false,
}: {
  replacing?: MyName;
  onRegistered?: (name: string) => void;
  focus?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const answerId = useId();
  const [typed, setTyped] = useState("");
  const [asked, setAsked] = useState("");
  const [registered, setRegistered] = useState<string | null>(null);
  const text = meant(typed);
  // The one mistake to catch here: a dot would leave the API's path.
  const dotted = text.includes(".");

  useEffect(() => {
    // Whatever was typed before the page was ready counts too.
    if (input.current?.value) setTyped(input.current.value);
    // On a phone this would open the keyboard over the page.
    if (focus && window.matchMedia("(hover: hover) and (pointer: fine)").matches)
      input.current?.focus({ preventScroll: true });
    if (replacing) input.current?.scrollIntoView({ block: "center" });
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setAsked(text), PAUSE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const ready = asked !== "" && asked === text && !dotted;
  const record = useQuery({
    queryKey: ["name", asked],
    queryFn: () => api.lookUp(asked),
    enabled: ready,
    retry: (failures, error) => failures < 1 && !(error instanceof ApiError && error.status < 500),
  });
  const others = useQuery({
    queryKey: ["search", asked],
    queryFn: async () => (await api.search(asked)).names,
    enabled: ready && record.isSuccess,
  });
  const found = ready ? record.data : undefined;
  const alike = found ? (others.data ?? []).filter((name) => name !== found.name).slice(0, 8) : [];

  if (registered) {
    return (
      <div className="text-center">
        <Stone name={registered} lettering="painted" cutting />
        <div role="status" className="mt-8">
          <p className="text-lg text-muted">
            <strong className="font-medium text-fg">{registered}.gaia</strong> is yours now.
          </p>
          <a href={pathOf(registered)} className="btn btn-line mt-5">
            Open its page
          </a>
          <p className="mt-4 text-sm text-muted">
            In{" "}
            <a href="/my" className="link">
              My name
            </a>
            , you can have it work in other apps too.
          </p>
        </div>
      </div>
    );
  }

  return (
    <form
      className="text-center"
      onSubmit={(event) => {
        event.preventDefault();
        setAsked(text);
      }}
    >
      <StoneField
        label={replacing ? `A new name instead of ${replacing.name}.gaia` : "The name you want"}
        value={typed}
        onChange={(value) => setTyped(value.replace(/\.gaia$/i, ""))}
        lettering={found ? letteringOf(found) : "drawn"}
        input={input}
        describedBy={answerId}
      />
      <div id={answerId} aria-live="polite" className="mt-8 min-h-40">
        {text === "" ? (
          <p className="text-muted">
            Type the name you want. Letters, numbers, hyphens, other alphabets and emoji all work.
          </p>
        ) : dotted ? (
          <p className="text-lg text-muted">A name cannot have a dot in it.</p>
        ) : record.error && ready ? (
          <p className="text-lg text-muted">
            {record.error instanceof ApiError && record.error.status === 400
              ? `${record.error.message}.`
              : "We could not look this name up. Check your connection and try again."}
          </p>
        ) : found ? (
          <Claim
            key={found.name}
            record={found}
            replacing={replacing}
            onRegistered={(name) => {
              setRegistered(name);
              onRegistered?.(name);
            }}
          />
        ) : (
          <p className="text-lg text-muted">Looking…</p>
        )}
      </div>
      {alike.length > 0 && (
        <div className="mt-6">
          <h2 className="font-sans text-sm text-muted">Names with this in them</h2>
          <ul className="mt-3 flex flex-wrap justify-center gap-x-5 gap-y-2">
            {alike.map((name) => (
              <li key={name}>
                <a href={pathOf(name)} className="link text-[0.9375rem]">
                  {name}.gaia
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  );
}
