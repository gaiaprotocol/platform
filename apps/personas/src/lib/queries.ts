import type {
  Alert,
  AlertsWanted,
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
import { heardFollows } from "./follows.ts";
import { onForget } from "./forget.ts";
import { keep, keepOnly, postAt, withoutWords } from "./posts.ts";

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
export const alertsQuery = (which: AlertsWanted) =>
  paged<Alert, Note>(
    ["alerts", which],
    `/me/persona/alerts${which === "words" ? "?only=words" : ""}`,
    (page) => ({
      ...page,
      items: page.items.map(
        (alert) => ({ ...alert, ...(alert.post ? { post: keep(alert.post) } : {}) }) as Note,
      ),
    }),
  );

export interface Talk {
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
      const askedAt = performance.now();
      const { above, post, below, follows } = await ask<Conversation>(path, { signal });
      heardFollows(post.by.god?.id, follows, askedAt);
      const answers = rowsOf(below);
      return { above: above.map(keep), post: keep(post), below: answers, ...answers };
    },
    getNextPageParam: ({ next }) => next ?? undefined,
    staleTime: MINUTE / 2,
  });

export const profileQuery = (god: number) =>
  queryOptions({
    queryKey: ["profile", god],
    queryFn: async ({ signal }) => {
      const askedAt = performance.now();
      const profile = await ask<Profile>(`/personas/people/${god}`, { signal });
      heardFollows(profile.person.god?.id, profile.yours.follows, askedAt);
      return profile;
    },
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
type List = InfiniteData<Rows, string>;

/**
 * Puts something else into a list that is here. A further page of it may be on its way, and would
 * bring back what was there before, so that one is not waited for.
 */
async function putInto(queryKey: readonly unknown[], change: (list?: List) => List | undefined) {
  // The first page is still on its way, and has it in it.
  if (!change(client.getQueryData<List>(queryKey))) return;
  await client.cancelQueries({ queryKey });
  client.setQueryData<List>(queryKey, change);
}

/**
 * Gets a timeline anew, and leaves the posts that are there in place until then. Whoever asks for
 * what is new gets that first, whatever the order for everyone is.
 */
export async function refreshTimeline(feed: Feed) {
  const { items, next } = rowsOf(await ask<PageOf<Entry>>(`/personas/posts?feed=${feed}`));
  await putInto(timelineQuery(feed).queryKey, (list) => {
    const newest = Math.max(0, ...(list?.pages.flatMap((page) => page.items.map(timeOf)) ?? []));
    const isNew = (row: Row) => list !== undefined && timeOf(row) > newest;
    const fresh = items.filter(isNew).sort((a, b) => timeOf(b) - timeOf(a));
    const page = { items: [...fresh, ...items.filter((row) => !isNew(row))], next };
    return { pages: [page], pageParams: [""] };
  });
}

/** Puts a post of their own at the top of the lists that are here, without asking again. */
export const putFirst = (code: string, keys: (readonly unknown[])[]) =>
  Promise.all(
    keys.map((key) =>
      putInto(key, (list) => {
        const [first, ...rest] = list?.pages ?? [];
        if (!list || !first) return list;
        const page = { ...first, items: [{ post: code }, ...first.items] };
        return { ...list, pages: [page, ...rest] };
      }),
    ),
  );

const isBy = (god: number, code: string | undefined) =>
  code !== undefined && postAt(code)?.by.god?.id === god;

/** Takes the lines of someone out of the timeline of those whom people follow. */
export const unfollowed = (god: number) =>
  putInto(timelineQuery("following").queryKey, (list) =>
    withRows(list, (row) => {
      const by = row.encoredBy ?? postAt(row.post)?.by;
      return by?.god?.id === god ? [] : [row];
    }),
  );

/** Takes what someone wrote off the whole app, and leaves everything else where it is. */
export async function shutOutHere(god: number) {
  const leaveOut = (list?: List) =>
    withRows(list, ({ answer, ...row }) =>
      isBy(god, row.post) || row.encoredBy?.god?.id === god
        ? []
        : [{ ...row, ...(answer === undefined || isBy(god, answer) ? {} : { answer }) }],
    );
  const lists = client
    .getQueryCache()
    .findAll({ predicate: ({ queryKey: [kind] }) => kind === "rows" || kind === "talk" });
  await Promise.all(lists.map(({ queryKey }) => putInto(queryKey, leaveOut)));
  withoutWords((post) => post.by.god?.id === god, "blocked");
}

function withRows(list: List | undefined, change: (row: Row) => Row[]): List | undefined {
  return (
    list && {
      ...list,
      pages: list.pages.map((page) => ({ ...page, items: page.items.flatMap(change) })),
    }
  );
}
