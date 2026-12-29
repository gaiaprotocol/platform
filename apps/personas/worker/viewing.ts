import type { Mark } from "@gaiaprotocol/personas";
import { Buffer } from "node:buffer";
import type { BareEntry, BarePost, Ref } from "@gaiaprotocol/personas/backstage";
import type { Secrets } from "./secrets.ts";
import type { LineRow, PersonRow, PhotoRow, PostRow, Store } from "./store.ts";

/** Whoever looks, as far as it decides what they get. */
export interface Reader {
  /** Undefined when they never did anything here, or when nobody is signed in. */
  person: PersonRow | undefined;
  /** Gets nothing that others write. */
  covered: boolean;
  blocked: ReadonlySet<number>;
  /** Everyone here runs Gaia so far, so their accounts are like any other. */
  rehearsal: boolean;
}

/** What is sealed in the body of a post. */
export interface Body {
  text?: string;
  god?: number;
}

/** Stands in for words that were sealed with a key that we no longer have. */
const LOST = "This post cannot be read any more.";

export const bodyPlace = (id: number) => `post:${id}`;
export const photoPlace = (id: string) => `photo:${id}`;

export const refOf = (person: Pick<PersonRow, "id" | "account" | "erased_at">): Ref => ({
  id: person.id,
  account: person.erased_at === null ? person.account : null,
});

/** Logs that something failed, never with what: an error can quote what people wrote. */
export const logFailure = (where: string, error: unknown) =>
  console.error(`${where}: ${error instanceof Error ? error.name : "failed"}`);

/**
 * Turns posts into what one reader may see of them. Nothing that people wrote leaves the server in
 * any other way, except to the AI. Covered readers get how long a post of someone else is, and no
 * word of it.
 */
export class Viewing {
  private readonly posts = new Map<number, PostRow>();
  /** Those that can be shown with all there is to them. Others only stand around one of these. */
  private readonly loaded = new Set<number>();
  private readonly people = new Map<number, PersonRow>();
  private readonly photos = new Map<string, PhotoRow>();
  private readonly marks: Record<Mark, Set<number>> = {
    laurel: new Set(),
    encore: new Set(),
    bookmark: new Set(),
  };
  /** Writers who follow the reader, among those whose posts only such people may answer. */
  private readonly followers = new Set<number>();

  constructor(
    private readonly store: Store,
    private readonly secrets: Secrets,
    private readonly photosUrl: string,
    readonly reader: Reader,
  ) {}

  /** Reads all that is needed to show these posts, in a few queries. */
  load(ids: Iterable<number>): this {
    const wanted = new Set([...ids].filter((id) => !this.loaded.has(id)));
    if (!wanted.size) return this;
    const unread = [...wanted].filter((id) => !this.posts.has(id));
    if (unread.length) for (const row of this.store.posts(unread)) this.posts.set(row.id, row);
    const rows = [...wanted].flatMap((id) => this.posts.get(id) ?? []);
    for (const id of wanted) this.loaded.add(id);
    const around = new Set(rows.flatMap(({ quote, parent }) => [quote ?? [], parent ?? []].flat()));
    const missing = [...around].filter((id) => !this.posts.has(id));
    if (missing.length) for (const row of this.store.posts(missing)) this.posts.set(row.id, row);

    this.meet([...this.posts.values()].map(({ person }) => person));
    const { person } = this.reader;
    if (person) {
      const marks = this.store.marksOf(person.id, wanted);
      for (const mark of ["laurel", "encore", "bookmark"] as const)
        for (const id of marks[mark]) this.marks[mark].add(id);
      for (const row of rows)
        if (row.audience === "followed" && this.store.follows(row.person, person.id))
          this.followers.add(row.person);
    }
    const photos = [...this.posts.values()].flatMap((row) =>
      row.photo && !this.photos.has(row.photo) && this.getsWords(row) ? [row.photo] : [],
    );
    if (photos.length)
      for (const photo of this.store.photos(photos)) this.photos.set(photo.id, photo);
    return this;
  }

  /** Reads who some people are. */
  meet(ids: Iterable<number>): this {
    const missing = new Set([...ids].filter((id) => !this.people.has(id)));
    if (missing.size)
      for (const person of this.store.people(missing)) this.people.set(person.id, person);
    return this;
  }

  ref(id: number): Ref {
    const person = this.people.get(id);
    return person ? refOf(person) : { id, account: null };
  }

  private isMine = (row: PostRow) => row.person === this.reader.person?.id;

  /** Why there is nothing to see of a post, if so. */
  private goneFrom(row: PostRow): BarePost["gone"] {
    if (row.state === "gone" || this.people.get(row.person)?.erased_at !== null)
      return "taken back";
    if (row.state !== "" && !this.isMine(row)) return "hidden";
    if (this.reader.blocked.has(row.person)) return "blocked";
    return undefined;
  }

  private getsWords = (row: PostRow) =>
    !this.goneFrom(row) && (this.isMine(row) || !this.reader.covered);

  /** Whether a post belongs in a list. One that is not there any more only leaves a gap there. */
  shows(id: number): boolean {
    const row = this.posts.get(id);
    return Boolean(row && !this.goneFrom(row));
  }

  /** A post that this reader can see and do something with, if there is one with this code. */
  find(code: string): PostRow | undefined {
    const row = this.store.postCalled(code);
    if (!row) return;
    this.load([row.id]);
    return this.goneFrom(row) ? undefined : row;
  }

  /** Whether the reader may answer a post, as far as its writer is concerned. */
  mayAnswer(row: PostRow): boolean {
    if (row.state !== "") return false;
    if (this.isMine(row)) return true;
    if (this.reader.covered || !this.takesAnswers(row.person)) return false;
    return (
      row.audience === "all" || (row.audience === "followed" && this.followers.has(row.person))
    );
  }

  /** The people who run Gaia see nothing of what others say to them, so nobody can. */
  takesAnswers(person: number): boolean {
    const writer = this.people.get(person);
    return Boolean(writer && (this.reader.rehearsal || !(writer.official || writer.covered)));
  }

  show(id: number, isQuote = false): BarePost {
    const row = this.posts.get(id);
    if (!row) throw new Error("This post was not loaded");
    const gone = this.goneFrom(row);
    const post: BarePost = {
      code: row.code,
      by: this.ref(row.person),
      at: row.id,
      replies: row.replies,
      laurels: row.laurels,
      encores: row.encores,
      audience: row.audience,
      answerable: !gone && !isQuote && this.mayAnswer(row),
      ...(gone ? { gone } : {}),
    };
    const parent = row.parent === null ? undefined : this.posts.get(row.parent);
    if (parent) post.answers = { code: parent.code, by: this.ref(parent.person) };
    if (gone) return post;

    if (row.proclaimed) post.proclaimed = true;
    const body = this.bodyOf(row);
    if (body.god !== undefined) post.god = body.god;
    if (row.quote !== null && !isQuote && this.posts.has(row.quote))
      post.quote = this.show(row.quote, true);
    if (!isQuote) {
      const yours: BarePost["yours"] = {};
      for (const mark of ["laurel", "encore", "bookmark"] as const)
        if (this.marks[mark].has(row.id)) yours[mark] = true;
      if (Object.keys(yours).length) post.yours = yours;
    }
    if (!this.getsWords(row))
      return {
        ...post,
        covered: { length: row.length, ...(row.photo ? { photo: true as const } : {}) },
      };

    if (body.text !== undefined) post.text = body.text;
    const photo = row.photo ? this.photoOf(row.photo) : undefined;
    if (photo) post.photo = photo;
    if (row.state === "hidden") post.gone = "hidden";
    if (row.state === "held") post.held = this.holdOn(row);
    return post;
  }

  private holdOn(row: PostRow): NonNullable<BarePost["held"]> {
    const claim = this.store.claimsOn(row.id).find(({ state }) => state === "held");
    return { until: claim?.until ?? 0, objected: Boolean(claim?.objected) };
  }

  bodyOf(row: PostRow): Body {
    if (!row.body) return {};
    try {
      return JSON.parse(this.secrets.openText(row.body, bodyPlace(row.id))) as Body;
    } catch (error) {
      // One post that does not open must not take the whole timeline with it.
      logFailure("Opening a post", error);
      return { text: LOST };
    }
  }

  private photoOf(id: string): BarePost["photo"] {
    const photo = this.photos.get(id);
    if (!photo) return;
    try {
      const key = this.secrets.open(photo.key, photoPlace(id));
      return {
        url: `${this.photosUrl}/${id}`,
        key: Buffer.from(key).toString("base64url"),
        width: photo.width,
        height: photo.height,
      };
    } catch (error) {
      logFailure("Opening the key of a photo", error);
      return;
    }
  }

  /** Lines of a timeline, each post once. */
  entries(lines: readonly LineRow[]): BareEntry[] {
    this.load(lines.map(({ post }) => post)).meet(lines.map(({ person }) => person));
    const seen = new Set<number>();
    return lines.flatMap((line) => {
      if (seen.has(line.post) || !this.shows(line.post)) return [];
      if (line.encore && this.reader.blocked.has(line.person)) return [];
      seen.add(line.post);
      const post = this.show(line.post);
      return line.encore ? { post, encoredBy: this.ref(line.person) } : { post };
    });
  }
}
