import type { Audience, Draft, God } from "@gaiaprotocol/personas";
import type { Shrunk } from "@gaiaprotocol/social/shrink";
import { Store } from "@gaiaprotocol/social/store";
import { canSpeak, write } from "./acts.ts";
import { Outdated, reasonOf } from "./api.ts";
import { onForget } from "./forget.ts";
import { say } from "./personas.ts";
import { sendPhoto } from "./photo.ts";

/** What someone is about to post. */
export interface Sketch {
  text: string;
  proclaimed: boolean;
  god?: God | undefined;
  photo?: Shrunk | undefined;
  audience?: Audience | undefined;
}

/** The posts that a new one answers and quotes, by their codes. */
export interface About {
  answers?: string | undefined;
  quotes?: string | undefined;
}

interface Page {
  sketch: Sketch;
  /** The same for as long as it is the same post, so that sending it twice makes one. */
  id?: string | undefined;
  /** What the server called the photo, once it was sent. */
  sent?: { photo: Shrunk; id: string } | undefined;
  busy: boolean;
  error?: string | undefined;
  /** How many posts came out of it. Where it is open, that closes with each. */
  posted: number;
}

const EMPTY: Sketch = { text: "", proclaimed: false };
const BLANK = { sketch: EMPTY, id: undefined, sent: undefined, busy: false, error: undefined };

/**
 * Something that someone writes. It is kept for as long as this page is open, wherever they go in
 * the meantime, and also while it is on its way to the server.
 */
export class Paper {
  private readonly page = new Store<Page>({ ...BLANK, posted: 0 });
  /** In how many places it is open. */
  private open = 0;

  constructor(private readonly about: About) {}

  use = () => this.page.use((now) => now);
  get = () => this.page.get();

  change(by: Partial<Sketch>) {
    const { sketch } = this.page.get();
    this.page.set({ sketch: { ...sketch, ...by }, id: undefined, error: undefined });
  }
  /** A photo takes a while until it is small enough, and by then there may be no room for it. */
  add(photo: Shrunk) {
    if (!this.page.get().sketch.proclaimed) this.change({ photo });
  }
  fail = (error: unknown) => this.page.set({ error: reasonOf(error) });
  clear = () => this.page.set(BLANK);

  /** It shows somewhere, until what this answers is called. */
  show = () => {
    this.open++;
    return () => void this.open--;
  };

  async post() {
    if (this.page.get().busy || !canSpeak()) return;
    this.page.set({ busy: true, error: undefined });
    try {
      const { text, proclaimed, god, photo, audience } = this.page.get().sketch;
      if (photo && this.page.get().sent?.photo !== photo)
        this.page.set({ sent: { photo, id: (await sendPhoto(photo.jpeg)).id } });
      const { sent, id = crypto.randomUUID() } = this.page.get();
      this.page.set({ id });
      const { answers, quotes } = this.about;
      const draft: Draft = {
        id,
        text,
        ...(proclaimed ? { proclaimed } : {}),
        ...(god ? { god: god.id } : {}),
        ...(photo && sent ? { photo: sent.id } : {}),
        ...(audience ? { audience } : {}),
        ...(answers ? { answers } : {}),
        ...(quotes ? { quotes } : {}),
      };
      await write(draft);
      this.page.set({ ...BLANK, posted: this.page.get().posted + 1 });
      say(answers ? "Your answer is there." : "Your post is there.");
    } catch (error) {
      if (error instanceof Outdated) return;
      this.page.set({ busy: false, error: reasonOf(error) });
      // Whoever closed it meanwhile would think that it is there.
      const what = this.about.answers ? "answer" : "post";
      if (!this.open) say(`Your ${what} did not go out. ${reasonOf(error)}`);
    }
  }
}

/** Everything that someone began to write, by what it is about and where they write it. */
const papers = new Map<string, Paper>();
onForget(() => papers.clear());

export function paperFor(about: About, where: "sheet" | "screen"): Paper {
  const key = `${where} ${about.answers ?? ""} ${about.quotes ?? ""}`;
  let paper = papers.get(key);
  if (!paper) papers.set(key, (paper = new Paper(about)));
  return paper;
}
