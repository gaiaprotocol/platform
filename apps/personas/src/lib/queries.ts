import type {
  Alert,
  Conversation,
  Entry,
  Feed,
  Numbers,
  PageOf,
  Person,
  Post,
  Profile,
  Shelf,
  Trend,
} from "@gaiaprotocol/personas";
import {
  infiniteQueryOptions,
  type InfiniteData,
  QueryClient,
  queryOptions,
} from "@tanstack/react-query";
import { ask, Refusal } from "./api.ts";
import { onForget } from "./forget.ts";
import { keep, keepOnly, postAt } from "./posts.ts";

const MINUTE = 60_000;

/** Everything that the app has from the server, besides the posts themselves. */
export const client = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * MINUTE,
      gcTime: 30 * MINUTE,
      // Each of these costs one of the requests that all of Gaia has for a day.
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      retry: (tries, error) => tries < 2 && error instanceof Refusal && error.status === 0,
    },
  },
});

onForget(() => client.clear());

const CODE = /^[a-z\d]{10}$/;
/** Everything in some data that looks like the code of a post. */
function codesIn(data: unknown, found: Set<string>) {
  if (typeof data === "string") {
    if (CODE.test(data)) found.add(data);
  } else if (typeof data === "object" && data !== null)
    for (const part of Object.values(data)) codesIn(part, found);
}
/** Lists that nobody has looked at for a while are gone, and then their posts can go as well. */
let tidying: ReturnType<typeof setTimeout> | undefined;
client.getQueryCache().subscribe(({ type }) => {
  if (type !== "removed" || tidying) return;
  tidying = setTimeout(() => {
    tidying = undefined;
    const codes = new Set<string>();
    for (const { state } of client.getQueryCache().getAll()) codesIn(state.data, codes);
    keepOnly(codes);
  }, 1_000);
});

/** A line of a timeline, with the codes of its posts. */
export interface Row extends Omit<Entry, "post" | "answer"> {
  post: string;
  answer?: string;
}
export type Rows = PageOf<Row>;

const rowOf = ({ post, answer, ...entry }: Entry): Row => ({
  ...entry,
  post: keep(post),
  ...(answer ? { answer: keep(answer) } : {}),
});
const rowsOf = ({ items, next }: PageOf<Entry>): Rows => ({ items: items.map(rowOf), next });

const withAfter = (path: string, after: string) =>
  after ? `${path}${path.includes("?") ? "&" : "?"}after=${encodeURIComponent(after)}` : path;

/** Something that comes a page at a time. */
const paged = <Item, Shown>(
  key: readonly unknown[],
  path: string,
  shown: (page: PageOf<Item>) => PageOf<Shown>,
) =>
  infiniteQueryOptions({
    queryKey: key,
    initialPageParam: "",
    queryFn: async ({ pageParam, signal }) =>
      shown(await ask<PageOf<Item>>(withAfter(path, pageParam), { signal })),
    getNextPageParam: ({ next }) => next ?? undefined,
  });

const rows = (key: readonly unknown[], path: string) =>
  paged<Entry, Row>(["rows", ...key], path, rowsOf);

export const timelineQuery = (feed: Feed) => ({
  ...rows(["feed", feed], `/personas/posts?feed=${feed}`),
  // Someone reads on where they were. New posts come when they ask for them.
  staleTime: Number.POSITIVE_INFINITY,
});
export const tagQuery = (tag: string) =>
  rows(["tag", tag], `/personas/tags/${encodeURIComponent(tag)}`);
export const shelfQuery = (god: number, shelf: Shelf) =>
  rows(["shelf", god, shelf], `/personas/people/${god}/${shelf}`);
export const bookmarksQuery = rows(["bookmarks"], "/me/persona/bookmarks");

export const peopleQuery = (god: number, circle: "following" | "followers") =>
  paged<Person, Person>(
    ["people", god, circle],
    `/personas/people/${god}/${circle}`,
    (page) => page,
  );

/** A notification, with the code of its post. */
type WithCode<One> = One extends { post?: Post } ? Omit<One, "post"> & { post?: string } : never;
export type Note = WithCode<Alert>;
export const alertsQuery = paged<Alert, Note>(["alerts"], "/me/persona/alerts", (page) => ({
  ...page,
  items: page.items.map(
    (alert) => ({ ...alert, ...(alert.post ? { post: keep(alert.post) } : {}) }) as Note,
  ),
}));

export interface Talk {
  follows: boolean;
  above: string[];
  post: string;
  below: Rows;
}
/** The first page of answers comes with the post, and further ones by themselves. */
export const talkQuery = (code: string) =>
  infiniteQueryOptions({
    queryKey: ["talk", code],
    initialPageParam: "",
    queryFn: async ({ pageParam, signal }): Promise<Talk & Rows> => {
      const path = withAfter(`/personas/posts/${code}`, pageParam);
      const { above, post, below, follows } = await ask<Conversation>(path, { signal });
      const answers = rowsOf(below);
      return { follows, above: above.map(keep), post: keep(post), below: answers, ...answers };
    },
    getNextPageParam: ({ next }) => next ?? undefined,
    staleTime: MINUTE / 2,
  });

export const profileQuery = (god: number) =>
  queryOptions({
    queryKey: ["profile", god],
    queryFn: ({ signal }) => ask<Profile>(`/personas/people/${god}`, { signal }),
  });
export const trendsQuery = queryOptions({
  queryKey: ["trends"],
  queryFn: ({ signal }) => ask<Trend[]>("/personas/tags", { signal }),
  staleTime: 10 * MINUTE,
});
export const suggestionsQuery = queryOptions({
  queryKey: ["suggestions"],
  queryFn: ({ signal }) => ask<Person[]>("/personas/suggestions", { signal }),
  staleTime: 30 * MINUTE,
});
export const findQuery = (typed: string) =>
  queryOptions({
    queryKey: ["find", typed],
    queryFn: ({ signal }) =>
      ask<Person[]>(`/personas/people?find=${encodeURIComponent(typed)}`, { signal }),
    enabled: typed.length > 0,
  });
export const blocksQuery = queryOptions({
  queryKey: ["blocks"],
  queryFn: ({ signal }) => ask<Person[]>("/me/persona/blocks", { signal }),
});
export const numbersQuery = queryOptions({
  queryKey: ["numbers"],
  queryFn: ({ signal }) => ask<Numbers>("/personas/numbers", { signal }),
  staleTime: MINUTE,
});

const timeOf = ({ post }: Row) => postAt(post)?.at ?? 0;

/**
 * Gets a timeline anew, and leaves the posts that are there in place until then. Whoever asks for
 * what is new gets that first, whatever the order for everyone is.
 */
export async function refreshTimeline(feed: Feed) {
  const key = timelineQuery(feed).queryKey;
  const before = client.getQueryData<InfiniteData<Rows, string>>(key);
  const newest = Math.max(0, ...(before?.pages.flatMap(({ items }) => items.map(timeOf)) ?? []));
  const { items, next } = rowsOf(await ask<PageOf<Entry>>(`/personas/posts?feed=${feed}`));
  const isNew = (row: Row) => before !== undefined && timeOf(row) > newest;
  const fresh = items.filter(isNew).sort((a, b) => timeOf(b) - timeOf(a));
  const page = { items: [...fresh, ...items.filter((row) => !isNew(row))], next };
  client.setQueryData<InfiniteData<Rows, string>>(key, { pages: [page], pageParams: [""] });
}

/** Puts a post of their own at the top of the timelines that are here, without asking again. */
export function putFirst(code: string, keys: (readonly unknown[])[]) {
  for (const key of keys)
    client.setQueryData<InfiniteData<Rows, string>>(key, (data) => {
      const [first, ...rest] = data?.pages ?? [];
      if (!data || !first) return data;
      const page = { ...first, items: [{ post: code }, ...first.items] };
      return { ...data, pages: [page, ...rest] };
    });
}
