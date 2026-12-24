import { ELEMENTS, GENDERS, type Element, type Gender } from "@gaiaprotocol/gods";
import { sameAddress, shortAddress, useSession } from "@gaiaprotocol/wallet";
import { useQuery } from "@tanstack/react-query";
import { Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type GodSummary } from "../lib/api.ts";
import { holds } from "../lib/session.ts";
import { ElementMark } from "./ElementMark.tsx";
import { GodCard } from "./GodCard.tsx";
import { Providers } from "./Providers.tsx";

const PAGE = 48;

interface Filters {
  type: Element | null;
  gender: Gender | null;
  /** "Category:Part" */
  trait: string | null;
  query: string;
  mine: boolean;
}

function readFilters(): Filters {
  const params = new URLSearchParams(window.location.search);
  const type = params.get("element");
  const gender = params.get("gender");
  return {
    type: ELEMENTS.find((e) => e === type) ?? null,
    gender: GENDERS.find((g) => g === gender) ?? null,
    trait: params.get("trait"),
    query: params.get("q") ?? "",
    mine: params.get("mine") === "1",
  };
}

function writeFilters(filters: Filters) {
  const params = new URLSearchParams();
  if (filters.type) params.set("element", filters.type);
  if (filters.gender) params.set("gender", filters.gender);
  if (filters.trait) params.set("trait", filters.trait);
  if (filters.query) params.set("q", filters.query);
  if (filters.mine) params.set("mine", "1");
  const search = params.toString();
  history.replaceState(
    null,
    "",
    `${window.location.pathname}${search ? `?${search}` : ""}#gallery`,
  );
}

export default function Gallery() {
  return (
    <Providers>
      <GalleryInner />
    </Providers>
  );
}

function GalleryInner() {
  const { data, error, isPending } = useQuery({ queryKey: ["gods"], queryFn: api.gods });
  const session = useSession();
  const [filters, setFilters] = useState<Filters>(readFilters);
  const [shown, setShown] = useState(PAGE);
  const more = useRef<HTMLDivElement>(null);

  const update = (change: Partial<Filters>) => {
    const next = { ...filters, ...change };
    setFilters(next);
    setShown(PAGE);
    writeFilters(next);
  };

  const all = data?.gods ?? [];
  const query = filters.query.trim().replace(/^#/, "");
  const matches = useMemo(() => {
    const [category, part] = filters.trait?.split(":") ?? [];
    return all.filter(
      (god) =>
        (!filters.type || god.type === filters.type) &&
        (!filters.gender || god.gender === filters.gender) &&
        (!category || god.parts[category] === part) &&
        (!filters.mine || holds(session, god.owner)) &&
        (!query ||
          (/^\d+$/.test(query) ? String(god.id).startsWith(query) : sameAddress(god.owner, query))),
    );
  }, [all, filters, query, session]);

  const traitOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const god of all) {
      if (
        (filters.type && god.type !== filters.type) ||
        (filters.gender && god.gender !== filters.gender)
      )
        continue;
      for (const [category, part] of Object.entries(god.parts)) {
        const key = `${category}:${part}`;
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    return [...counts].sort(([a], [b]) => a.localeCompare(b));
  }, [all, filters.type, filters.gender]);

  const counts = useMemo(() => {
    const byType: Record<string, number> = {};
    for (const god of all) byType[god.type] = (byType[god.type] ?? 0) + 1;
    return byType;
  }, [all]);

  useEffect(() => {
    const sentinel = more.current;
    if (!sentinel) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setShown((count) => count + PAGE);
      },
      { rootMargin: "800px" },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [matches.length]);

  const holders = useMemo(() => new Set(all.map((god) => god.owner).filter(Boolean)).size, [all]);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Element">
        <button
          type="button"
          className="chip"
          aria-pressed={!filters.type}
          onClick={() => update({ type: null, trait: null })}
        >
          All
        </button>
        {ELEMENTS.map((type) => (
          <button
            key={type}
            type="button"
            className="chip"
            aria-pressed={filters.type === type}
            onClick={() => update({ type: filters.type === type ? null : type, trait: null })}
          >
            <ElementMark type={type} />
            {type}
            {counts[type] !== undefined && (
              <span className="text-xs text-muted">{counts[type]}</span>
            )}
          </button>
        ))}
        <span className="mx-1 hidden h-6 w-px bg-line sm:block" aria-hidden="true" />
        {GENDERS.map((gender) => (
          <button
            key={gender}
            type="button"
            className="chip"
            aria-pressed={filters.gender === gender}
            onClick={() =>
              update({ gender: filters.gender === gender ? null : gender, trait: null })
            }
          >
            {gender}
          </button>
        ))}
        {session.status === "signed-in" && (
          <button
            type="button"
            className="chip"
            aria-pressed={filters.mine}
            onClick={() => update({ mine: !filters.mine })}
          >
            Mine
          </button>
        )}
      </div>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        <label className="flex min-h-11 flex-1 items-center gap-2 border border-line bg-surface px-3 focus-within:border-accent">
          <Search className="size-4 text-muted" aria-hidden="true" />
          <span className="sr-only">Find a god by number or holder</span>
          <input
            type="search"
            value={filters.query}
            placeholder="God number or holder address"
            className="min-w-0 flex-1 bg-transparent py-2 text-[0.9375rem] outline-none placeholder:text-muted/70"
            onChange={(event) => update({ query: event.target.value })}
          />
        </label>
        <label className="flex min-h-11 items-center border border-line bg-surface px-3 focus-within:border-accent sm:w-72">
          <span className="sr-only">Trait</span>
          <select
            value={filters.trait ?? ""}
            className="w-full bg-transparent py-2 text-[0.9375rem] outline-none"
            onChange={(event) => update({ trait: event.target.value || null })}
          >
            <option value="">Any trait</option>
            {traitOptions.map(([key, count]) => (
              <option key={key} value={key}>
                {key.replace(":", ": ")} ({count})
              </option>
            ))}
          </select>
        </label>
      </div>

      <div
        className="mt-5 flex flex-wrap items-baseline justify-between gap-2 text-sm text-muted"
        aria-live="polite"
      >
        <span>
          {isPending
            ? "Loading the collection…"
            : `${matches.length.toLocaleString("en")} of ${all.length.toLocaleString("en")} gods`}
          {filters.trait && (
            <button
              type="button"
              className="ml-3 inline-flex items-center gap-1 text-accent"
              onClick={() => update({ trait: null })}
            >
              {filters.trait.replace(":", ": ")} <X className="size-3.5" aria-label="Clear trait" />
            </button>
          )}
        </span>
        {data && (
          <span>
            Held by {holders.toLocaleString("en")} wallets
            {data.ownersAt &&
              ` · checked ${new Date(data.ownersAt).toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit" })}`}
          </span>
        )}
      </div>

      {error && (
        <p role="alert" className="mt-8 text-terracotta">
          The collection could not be loaded. Reload the page to try again.
        </p>
      )}

      <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-6">
        {isPending &&
          Array.from({ length: 12 }, (_, i) => (
            <li key={i} className="aspect-[4/5] animate-pulse border border-line bg-surface" />
          ))}
        {matches.slice(0, shown).map((god: GodSummary) => (
          <li key={god.id}>
            <GodCard god={god} badge={holds(session, god.owner) ? "Yours" : undefined} />
          </li>
        ))}
      </ul>
      {!isPending && matches.length === 0 && (
        <p className="mt-10 text-center text-muted">
          No god matches. {/^0x[0-9a-f]{40}$/i.test(query) && `${shortAddress(query)} holds none.`}
        </p>
      )}
      {shown < matches.length && <div ref={more} className="h-10" />}
    </div>
  );
}
