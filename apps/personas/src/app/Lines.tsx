import type { ReactNode } from "react";
import { useMemo } from "react";
import { reasonOf, Refusal } from "../lib/api.ts";
import type { Row } from "../lib/queries.ts";
import { useNear } from "./hooks.ts";
import { PostRow } from "./PostRow.tsx";

/** What someone sees while posts are on their way. */
export function Waiting({ count = 6 }: { count?: number }) {
  return (
    <div role="status" aria-label="Loading">
      {Array.from({ length: count }, (_, n) => (
        <div
          key={n}
          className="grid animate-breathe grid-cols-[44px_1fr] gap-3 border-b border-line px-4 py-3.5"
          style={{ animationDelay: `${200 + n * 90}ms` }}
        >
          <span className="size-11 rounded-full bg-raised" />
          <span className="grid content-start gap-2.5 pt-1.5">
            <span className="h-3 w-2/5 rounded-full bg-raised" />
            <span className="h-3 w-11/12 rounded-full bg-raised" />
            {n % 3 === 0 && <span className="mt-1 h-40 rounded-[18px] bg-raised" />}
          </span>
        </div>
      ))}
    </div>
  );
}

export function Trouble({ error, again }: { error: unknown; again: () => void }) {
  return (
    <div className="grid justify-items-center gap-4 px-6 py-14 text-center">
      <p className="text-muted">{reasonOf(error)}</p>
      {/* What is not there does not come back. */}
      {!(error instanceof Refusal && error.status === 404) && (
        <button type="button" className="pill pill-line" onClick={again}>
          Try again
        </button>
      )}
    </div>
  );
}

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="mx-auto max-w-90 px-6 py-14 text-center text-balance">
    <p className="font-display text-2xl leading-tight font-semibold">{title}</p>
    {children && <div className="mt-3 text-muted">{children}</div>}
  </div>
);

/** The part of an infinite query that a list needs. */
export interface Going<Page> {
  data: { pages: Page[] } | undefined;
  error: unknown;
  hasNextPage: boolean;
  isFetching: boolean;
  /** What did not come was a further page, and not the list itself. */
  isFetchNextPageError: boolean;
  fetchNextPage: () => unknown;
  refetch: () => unknown;
}

/**
 * Pages can come with little in them, although there is more: those whom someone follows may have
 * been quiet for long, or what was there is gone. When so many in a row have fewer lines than this
 * together, it does not go on by itself, because each costs one of the requests that all of Gaia
 * has for a day.
 */
const PATIENCE = 2;
const WORTH_IT = 3;

/** Asks for more once the end of a list comes near. */
export function Further<Page extends { items: readonly unknown[] }>({
  going,
}: {
  going: Going<Page>;
}) {
  const { data, error, hasNextPage, isFetching, fetchNextPage, refetch } = going;
  const pages = data?.pages ?? [];
  const last = pages.slice(-PATIENCE);
  const isTired =
    last.length === PATIENCE && last.reduce((sum, { items }) => sum + items.length, 0) < WORTH_IT;
  const box = useNear(() => {
    if (hasNextPage && !isFetching && !error && !isTired) fetchNextPage();
  });
  return (
    <>
      {/* Each page moves it, and it may have been near while something else came. So it looks again. */}
      <div ref={box} key={`${pages.length} ${isFetching}`} />
      {error ? (
        <Trouble
          error={error}
          again={() => (going.isFetchNextPageError ? fetchNextPage() : refetch())}
        />
      ) : hasNextPage && isTired && !isFetching ? (
        <div className="grid justify-items-center gap-4 px-6 py-14 text-center">
          <p className="text-muted">There is little here for a while.</p>
          <button type="button" className="pill pill-line" onClick={() => fetchNextPage()}>
            Look further back
          </button>
        </div>
      ) : (
        hasNextPage && <Waiting count={2} />
      )}
    </>
  );
}

/** The posts of a timeline can move while someone reads it. Each shows once. */
const rowsIn = (pages: { items: Row[] }[]): Row[] => {
  const seen = new Set<string>();
  return pages.flatMap(({ items }) =>
    items.filter(({ post }) => !seen.has(post) && Boolean(seen.add(post))),
  );
};

export function Lines({
  going,
  empty,
  below,
  isInTalk = false,
  fresh,
}: {
  going: Going<{ items: Row[] }>;
  empty: ReactNode;
  /** The post on whose page these are the answers, if it is their own. */
  below?: string | undefined;
  /** They are the answers on the page of a post. */
  isInTalk?: boolean;
  /** Those that they have just written. */
  fresh?: ReadonlySet<string>;
}) {
  const { data, error, refetch } = going;
  const rows = useMemo(() => rowsIn(data?.pages ?? []), [data]);
  if (!data) return error ? <Trouble error={error} again={() => refetch()} /> : <Waiting />;
  if (!rows.length && !going.hasNextPage) return empty;
  return (
    <>
      {rows.map(({ post, answer, encoredBy, pinned }) => (
        <div key={`${post}${pinned ? " pinned" : ""}`}>
          <PostRow
            code={post}
            encoredBy={encoredBy}
            pinned={pinned}
            thread={Boolean(answer)}
            below={below}
            isInTalk={isInTalk}
            isNew={fresh?.has(post) ?? false}
          />
          {answer && <PostRow code={answer} below={below} isInTalk={isInTalk} />}
        </div>
      ))}
      <Further going={going} />
    </>
  );
}
