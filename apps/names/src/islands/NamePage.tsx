import { ApiError, shortAddress } from "@gaiaprotocol/wallet";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { api } from "../lib/api.ts";
import { longDate } from "../lib/format.ts";
import { etherscan, godPage, godsOf } from "../lib/links.ts";
import { letteringOf, nameInPath, type NameRecord } from "../lib/names.ts";
import { Claim } from "./Claim.tsx";
import { Providers } from "./Providers.tsx";
import { Stone } from "./Stone.tsx";

/** The Worker puts the record into the page, so that it shows without waiting for the API. */
function recordInPage(name: string): NameRecord | undefined {
  const text = document.getElementById("name-data")?.textContent;
  if (!text) return;
  const record = JSON.parse(text) as NameRecord;
  return record.name === name ? record : undefined;
}

export default function NamePage() {
  return (
    <Providers>
      <NamePageInner />
    </Providers>
  );
}

function NamePageInner() {
  // ?name= is for astro dev, where no Worker runs.
  const name =
    nameInPath(window.location.pathname) ??
    new URLSearchParams(window.location.search).get("name") ??
    "";
  const [justRegistered, setJustRegistered] = useState(false);
  const { data: record, error } = useQuery({
    queryKey: ["name", name],
    queryFn: () => api.lookUp(name),
    initialData: () => recordInPage(name),
  });

  if (!record) {
    return (
      <>
        <Stone name={name} lettering="bare" heading />
        <p role={error ? "alert" : undefined} className="mt-10 text-center text-lg text-muted">
          {!error
            ? "Looking…"
            : error instanceof ApiError && error.status === 400
              ? `${error.message}.`
              : "We could not look this name up. Reload the page to try again."}
        </p>
      </>
    );
  }
  const { holder } = record;

  function showCutting() {
    setJustRegistered(true);
    window.scrollTo({ top: 0 });
  }

  return (
    <>
      <Stone
        name={record.name}
        lettering={letteringOf(record)}
        cutting={justRegistered && holder !== null}
        heading
      />
      {holder && <Holder holder={holder} />}
      <div aria-live="polite" className="mt-10 text-center empty:hidden">
        <Claim record={record} onRegistered={showCutting} onItsPage />
      </div>
      {holder && <Gods holder={holder} />}
    </>
  );
}

type Holder = NonNullable<NameRecord["holder"]>;

function Holder({ holder }: { holder: Holder }) {
  return (
    <dl className="mt-12 grid divide-line border-y border-line max-sm:divide-y sm:grid-cols-[1.4fr_1fr_1fr] sm:divide-x">
      <Fact label="Wallet">
        <a href={etherscan(holder.address)} className="link font-mono" title={holder.address}>
          {shortAddress(holder.address)}
        </a>
        <CopyButton text={holder.address} />
      </Fact>
      <Fact label="Held since">{longDate(holder.since)}</Fact>
      <Fact label="God Mode">
        <span className={holder.godMode ? "text-accent" : "text-muted"}>
          {holder.godMode ? "On" : "Off"}
        </span>
      </Fact>
    </dl>
  );
}

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="py-5 sm:px-6 sm:first:pl-0">
    <dt className="text-sm text-muted">{label}</dt>
    <dd className="mt-1 flex items-center gap-3 text-lg">{children}</dd>
  </div>
);

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="link text-sm text-muted hover:text-fg"
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        });
      }}
    >
      {copied ? "Copied" : "Copy address"}
    </button>
  );
}

function Gods({ holder }: { holder: Holder }) {
  if (holder.gods.length === 0) return null;
  const more = holder.godCount - holder.gods.length;
  return (
    <section aria-labelledby="gods-title" className="mt-12">
      <h2 id="gods-title" className="text-2xl">
        {holder.godCount === 1 ? "A god in this wallet" : `${holder.godCount} gods in this wallet`}
      </h2>
      <ul className="mt-6 grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        {holder.gods.map((god) => (
          <li key={god.id}>
            <a href={godPage(god.id)} className="group block">
              <img
                src={god.thumbnail}
                alt=""
                width="400"
                height="400"
                loading="lazy"
                className="aspect-square w-full border border-line bg-surface object-cover transition-colors group-hover:border-accent"
              />
              <span className="mt-2 block text-sm text-muted group-hover:text-fg">
                God #{god.id}
              </span>
            </a>
          </li>
        ))}
      </ul>
      {more > 0 && (
        <a href={godsOf(holder.address)} className="link mt-6 inline-block text-[0.9375rem]">
          See the other {more} on The Gods
        </a>
      )}
    </section>
  );
}
