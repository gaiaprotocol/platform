import { categoriesOf, shownParts } from "@gaiaprotocol/gods";
import { ApiError, askToSignIn, shortAddress, useSession } from "@gaiaprotocol/wallet";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, ExternalLink, Paintbrush } from "lucide-react";
import { useMemo, useState } from "react";
import { api, type God } from "../lib/api.ts";
import { godIdFromLocation, share } from "../lib/format.ts";
import { openseaAccount, openseaItem } from "../lib/links.ts";
import { holds } from "../lib/session.ts";
import { Customizer } from "./Customizer.tsx";
import { ElementMark } from "./ElementMark.tsx";
import { Player } from "./Player.tsx";
import { Providers } from "./Providers.tsx";

/** The Worker puts the god into the page, so that it shows without waiting for the API. */
function godInPage(id: number): God | undefined {
  const text = document.getElementById("god-data")?.textContent;
  if (!text) return;
  const god = JSON.parse(text) as God;
  return god.id === id ? god : undefined;
}

export default function GodPage() {
  return (
    <Providers>
      <GodPageInner />
    </Providers>
  );
}

function GodPageInner() {
  const id = godIdFromLocation(window.location);
  const query = useQuery({
    queryKey: ["god", id],
    queryFn: () => api.god(id ?? -1),
    enabled: id !== null,
    initialData: id === null ? undefined : godInPage(id),
  });
  if (id === null || (query.error instanceof ApiError && query.error.status === 404)) {
    return (
      <p className="py-24 text-center text-muted">
        There is no such god. The Gods run from #0 to #3332.
      </p>
    );
  }
  if (!query.data) {
    return query.error ? (
      <p role="alert" className="py-24 text-center text-terracotta">
        This god could not be loaded. Reload the page to try again.
      </p>
    ) : (
      <div className="mx-auto aspect-square w-full max-w-xl animate-pulse bg-surface" />
    );
  }
  return <Detail god={query.data} />;
}

function Detail({ god }: { god: God }) {
  const session = useSession();
  const queryClient = useQueryClient();
  const traits = useQuery({ queryKey: ["traits"], queryFn: api.traits, staleTime: 5 * 60_000 });
  const [draft, setDraft] = useState<Record<string, string> | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const mine = holds(session, god.owner);
  const parts = draft ?? god.parts;
  const changed = draft !== null && JSON.stringify(draft) !== JSON.stringify(god.parts);

  const rows = useMemo(() => {
    const shown = shownParts({ type: god.type, gender: god.gender, parts: god.parts });
    return categoriesOf(god.type, god.gender)
      .map((category) => category.name)
      .filter((name) => god.parts[name] !== undefined)
      .map((name) => ({ name, value: god.parts[name] ?? "", known: shown.has(name) }));
  }, [god]);

  async function save() {
    if (!draft) return;
    setSaving(true);
    setNotice(null);
    try {
      const saved = await api.saveLook(god.id, draft);
      queryClient.setQueryData(["god", god.id], saved);
      void queryClient.invalidateQueries({ queryKey: ["gods"] });
      setDraft(null);
      setNotice({
        kind: "ok",
        text: "Saved. The new image is live; marketplaces may take a while to show it.",
      });
    } catch (error) {
      setNotice({
        kind: "error",
        text: error instanceof Error ? error.message : "Saving failed. Try again.",
      });
    } finally {
      setSaving(false);
    }
  }

  const total = traits.data?.total ?? 3333;
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-12">
      <div className="lg:sticky lg:top-24 lg:self-start">
        <div className="frame p-3 sm:p-4">
          <Player
            type={god.type}
            gender={god.gender}
            parts={parts}
            image={draft ? undefined : god.thumbnail}
            label={`God #${god.id}, animated. Click to make it react.`}
          />
        </div>
        <p className="mt-3 text-center text-sm text-muted">Click the god to make it react.</p>
      </div>

      <div>
        <p className="flex items-center gap-2 text-sm text-muted">
          <ElementMark type={god.type} />
          {god.type} · {god.gender}
        </p>
        <h1 className="mt-2 text-4xl sm:text-5xl">God #{god.id}</h1>
        <p className="mt-4 text-[0.9375rem] text-muted">
          {god.owner ? (
            <>
              Held by{" "}
              <a
                href={openseaAccount(god.owner)}
                className="font-mono text-fg underline decoration-line underline-offset-4 hover:decoration-accent"
              >
                {shortAddress(god.owner)}
              </a>
              {mine && <span className="ml-2 text-accent">· that is you</span>}
            </>
          ) : (
            "Holder not known yet"
          )}
        </p>

        <div className="mt-6 flex flex-wrap gap-3">
          {!draft && (
            <button
              type="button"
              className={mine ? "btn btn-action" : "btn btn-line"}
              onClick={() => setDraft({ ...god.parts })}
            >
              <Paintbrush className="size-4" aria-hidden="true" />
              {mine ? "Change the look" : "Try other parts"}
            </button>
          )}
          <a href={openseaItem(god.id)} className="btn btn-line">
            OpenSea <ExternalLink className="size-4" aria-hidden="true" />
          </a>
          <a href={god.image} className="btn btn-line" target="_blank" rel="noreferrer">
            <Download className="size-4" aria-hidden="true" />
            Image
          </a>
        </div>

        {notice && (
          <p
            role={notice.kind === "error" ? "alert" : "status"}
            className={`mt-5 text-sm ${notice.kind === "error" ? "text-terracotta" : "text-accent"}`}
          >
            {notice.text}
          </p>
        )}

        {draft ? (
          <section aria-labelledby="customize" className="mt-8 border-t border-line pt-6">
            <h2 id="customize" className="text-xl">
              {mine ? "Change the look" : "Try other parts"}
            </h2>
            <p className="mt-2 text-sm text-muted">
              {mine
                ? "Pick parts and watch your god change. Saving makes a new image for the NFT; the element and gender stay."
                : "Pick parts and watch the god change. Only its holder can save a new look."}
            </p>
            <div className="mt-5">
              <Customizer
                type={god.type}
                gender={god.gender}
                original={god.parts}
                draft={draft}
                onChange={setDraft}
              />
            </div>
            <div className="sticky bottom-0 mt-6 flex flex-wrap items-center gap-3 border-t border-line bg-bg/95 py-4 backdrop-blur">
              {mine ? (
                <>
                  <button
                    type="button"
                    className="btn btn-action"
                    disabled={!changed || saving}
                    onClick={() => void save()}
                  >
                    {saving ? "Making the new image…" : "Save look"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-line"
                    disabled={saving}
                    onClick={() => setDraft(null)}
                  >
                    Cancel
                  </button>
                  {!changed && <span className="text-sm text-muted">Nothing changed yet.</span>}
                </>
              ) : (
                <>
                  <button type="button" className="btn btn-line" onClick={() => setDraft(null)}>
                    Back to traits
                  </button>
                  {session.status === "signed-out" && (
                    <button
                      type="button"
                      className="text-sm text-muted underline underline-offset-4 hover:text-fg"
                      onClick={askToSignIn}
                    >
                      Hold this god? Sign in to save.
                    </button>
                  )}
                </>
              )}
            </div>
          </section>
        ) : (
          <section aria-labelledby="traits" className="mt-8 border-t border-line pt-6">
            <h2 id="traits" className="text-xl">
              Traits
            </h2>
            <dl className="mt-4 divide-y divide-line">
              {rows.map((row) => {
                const count = traits.data?.traits[row.name]?.[row.value];
                return (
                  <div key={row.name} className="flex items-baseline justify-between gap-4 py-2.5">
                    <dt className="text-sm text-muted">{row.name}</dt>
                    <dd className="text-right text-[0.9375rem]">
                      {row.value}
                      {count !== undefined && (
                        <span
                          className="ml-2 text-xs text-muted"
                          title={`${count} of ${total} gods`}
                        >
                          {share(count, total)}
                        </span>
                      )}
                    </dd>
                  </div>
                );
              })}
            </dl>
            {god.changedAt && (
              <p className="mt-4 text-xs text-muted">
                Look last changed{" "}
                {new Date(god.changedAt).toLocaleDateString("en", { dateStyle: "medium" })}.
              </p>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
