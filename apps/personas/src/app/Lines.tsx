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
  <div className="mx-auto max-w-90 px-6 py-14 text-center">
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
  isFetchingNextPage: boolean;
  fetchNextPage: () => unknown;
  refetch: () => unknown;
}

/** Asks for more once the end of a list comes near. */
export function Further<Page>({ going, isEnd }: { going: Going<Page>; isEnd?: ReactNode }) {
  const { error, hasNextPage, isFetching, fetchNextPage } = going;
  const box = useNear(() => {
    if (hasNextPage && !isFetching && !error) fetchNextPage();
  });
  return (
    // Each page moves it, so it has to look again.
    <div ref={box} key={going.data?.pages.length ?? 0}>
      {error ? (
        <Trouble error={error} again={() => fetchNextPage()} />
      ) : hasNextPage ? (
        <Waiting count={2} />
      ) : (
        isEnd
      )}
    </div>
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
