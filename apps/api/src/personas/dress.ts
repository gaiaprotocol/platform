import type { Alert, Entry, PageOf, Person, Post } from "@gaiaprotocol/personas";
import type { BareAlert, BareEntry, BarePost, Ref } from "@gaiaprotocol/personas/backstage";
import type { Env } from "../env.ts";
import { type Face, facesOf, godsCalled, personFrom } from "./faces.ts";

/** Whoever gets what is dressed here. */
export interface Reader {
  account: string | null;
  /** Names are words of others too, so covered readers do not get them. */
  covered: boolean;
}

const refsIn = (post: BarePost): Ref[] => [
  post.by,
  ...(post.answers ? [post.answers.by] : []),
  ...(post.quote ? refsIn(post.quote) : []),
];
const godsIn = (post: BarePost): number[] => [
  ...(post.god === undefined ? [] : [post.god]),
  ...(post.quote ? godsIn(post.quote) : []),
];

/**
 * Puts faces and names on what the server of Personas answers. It knows people by their accounts
 * alone, and those never leave this API.
 */
export class Wardrobe {
  private constructor(
    private readonly faces: ReadonlyMap<string, Face>,
    private readonly gods: Awaited<ReturnType<typeof godsCalled>>,
    private readonly reader: Reader,
  ) {}

  static async for(
    env: Env,
    reader: Reader,
    { posts = [], refs = [] }: { posts?: BarePost[]; refs?: Ref[] },
  ): Promise<Wardrobe> {
    const accounts = [...refs, ...posts.flatMap(refsIn)].flatMap(({ account }) => account ?? []);
    const [faces, gods] = await Promise.all([
      facesOf(env, new Set(accounts)),
      godsCalled(env, posts.flatMap(godsIn)),
    ]);
    return new Wardrobe(faces, gods, reader);
  }

  person = (ref: Ref): Person =>
    personFrom(
      ref,
      this.faces,
      (account) => this.reader.covered && account !== this.reader.account,
    );

  post = ({ by, god, quote, answers, ...post }: BarePost): Post => {
    const shown = god === undefined ? undefined : this.gods.get(god);
    return {
      ...post,
      by: this.person(by),
      ...(shown ? { god: shown } : {}),
      ...(quote ? { quote: this.post(quote) } : {}),
      ...(answers ? { answers: { code: answers.code, by: this.person(answers.by) } } : {}),
    };
  };

  entry = ({ post, answer, encoredBy, pinned }: BareEntry): Entry => ({
    post: this.post(post),
    ...(answer ? { answer: this.post(answer) } : {}),
    ...(encoredBy ? { encoredBy: this.person(encoredBy) } : {}),
    ...(pinned ? { pinned } : {}),
  });

  alert = (alert: BareAlert): Alert => {
    if (!("people" in alert)) return { ...alert, post: this.post(alert.post) };
    const { post, people, ...rest } = alert;
    return {
      ...rest,
      people: people.map(this.person),
      ...(post ? { post: this.post(post) } : {}),
    };
  };
}

const postsOf = ({ post, answer }: BareEntry) => (answer ? [post, answer] : [post]);

export async function dressPage(
  env: Env,
  reader: Reader,
  { items, next }: PageOf<BareEntry>,
): Promise<PageOf<Entry>> {
  const wardrobe = await Wardrobe.for(env, reader, {
    posts: items.flatMap(postsOf),
    refs: items.flatMap(({ encoredBy }) => encoredBy ?? []),
  });
  return { items: items.map(wardrobe.entry), next };
}

export async function dressPeople(env: Env, reader: Reader, refs: Ref[]): Promise<Person[]> {
  const wardrobe = await Wardrobe.for(env, reader, { refs });
  // Whoever has no god any more has no page to go to.
  return refs.map(wardrobe.person).filter(({ god }) => god !== null);
}

export async function dressAlerts(
  env: Env,
  reader: Reader,
  { items, next }: PageOf<BareAlert>,
): Promise<PageOf<Alert>> {
  const wardrobe = await Wardrobe.for(env, reader, {
    posts: items.flatMap(({ post }) => post ?? []),
    refs: items.flatMap((alert) => ("people" in alert ? alert.people : [])),
  });
  return { items: items.map(wardrobe.alert), next };
}

/** Posts that belong together, dressed at once. */
export async function dressAll(env: Env, reader: Reader, posts: BarePost[]): Promise<Post[]> {
  const wardrobe = await Wardrobe.for(env, reader, { posts });
  return posts.map(wardrobe.post);
}
