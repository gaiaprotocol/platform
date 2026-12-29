import { Menu } from "@base-ui/react/menu";
import type { Person, Post } from "@gaiaprotocol/personas";
import { Ellipsis, EyeOff, Pin, Repeat2, Scale } from "lucide-react";
import type { MouseEvent, ReactNode } from "react";
import { attempt } from "../lib/personas.ts";
import { object } from "../lib/acts.ts";
import { usePost } from "../lib/posts.ts";
import { go } from "../lib/route.ts";
import { endOf, momentOf, shortNameOf, whenOf } from "../lib/words.ts";
import { Acts } from "./Acts.tsx";
import { FaceLink, Name, PersonLink } from "./Gods.tsx";
import { isForBrowser, Link } from "./Link.tsx";
import { CoveredPhoto, GodCard, Photo, Proclaimed, Quote } from "./Media.tsx";
import { Bars, Words } from "./Words.tsx";

/** What the menu of a post needs to know. See `Menus`. */
export interface About {
  code: string;
  /** Whether it stands at the top of their page. */
  pinned?: boolean;
  /** The post of theirs that it answers, if this is on the page of that one. */
  below?: string;
}
export const more = Menu.createHandle<About>();

export const More = (about: About) => (
  <Menu.Trigger
    handle={more}
    payload={about}
    className="round -my-2 -mr-2.75 ml-auto text-muted hover:text-accent"
    aria-label="More"
    onClick={(event) => event.stopPropagation()}
  >
    <Ellipsis className="size-4.75" strokeWidth={1.9} aria-hidden="true" />
  </Menu.Trigger>
);

/** What a post has in it, whoever may see it. */
export function Body({ post, large }: { post: Post; large?: boolean }) {
  const { text, proclaimed, by, covered, photo, god, quote } = post;
  const size = large ? "mt-3.25 text-lg" : "mt-0.5 text-base";
  return (
    <>
      {proclaimed && by.god ? (
        <Proclaimed god={by.god} post={post} {...(large ? { large } : {})} />
      ) : covered ? (
        covered.length > 0 && <Bars length={covered.length} />
      ) : (
        text && <Words text={text} className={size} />
      )}
      {photo && <Photo photo={photo} />}
      {covered?.photo && <CoveredPhoto />}
      {god && <GodCard god={god} />}
      {quote && <Quote post={quote} />}
      <Held post={post} />
    </>
  );
}

/** Only whoever wrote a post sees this. */
function Held({ post }: { post: Post }) {
  const { held, gone, code, text } = post;
  if (gone === "hidden" && text !== undefined)
    return (
      <Notice icon={<EyeOff />}>
        This post is hidden, because it breaks the house rules. Only you see it.
      </Notice>
    );
  if (!held) return null;
  return (
    <Notice icon={<Scale />}>
      Someone says that this post violates their rights, so only you see it until{" "}
      {endOf(held.until)}.{" "}
      {held.objected ? (
        "You objected. An AI looks at it again."
      ) : (
        <button
          type="button"
          className="font-semibold text-accent hover:underline"
          onClick={(event) => {
            event.stopPropagation();
            void attempt(object(code));
          }}
        >
          Object to that
        </button>
      )}
    </Notice>
  );
}

const Notice = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => (
  <p className="mt-2.75 flex gap-2.5 rounded-2xl bg-raised px-3.5 py-3 text-sm text-muted [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:flex-none">
    {icon}
    <span>{children}</span>
  </p>
);

const WHY = {
  "taken back": "This post was taken back.",
  hidden: "This post is hidden, because it broke the house rules.",
  blocked: "You blocked whoever wrote this.",
};

/** Whether there is nothing to see of a post but that it was there. */
export const isGone = ({ gone, text }: Post) => gone !== undefined && text === undefined;

export const Gone = ({ post, thread }: { post: Post; thread?: boolean }) => (
  <div className={`px-4 py-3.5 ${thread ? "" : "border-b border-line"}`}>
    <p className="rounded-2xl bg-surface px-4 py-3 text-muted">{post.gone && WHY[post.gone]}</p>
  </div>
);

interface PostRowProps {
  code: string;
  encoredBy?: Person | undefined;
  pinned?: boolean | undefined;
  /** What comes right below answers it. */
  thread?: boolean;
  /** It stands right below what it answers, so it does not have to say whom. */
  isInTalk?: boolean;
  /** It has just come. */
  isNew?: boolean;
  /** The post on whose page this one is an answer, if that is theirs. */
  below?: string | undefined;
}

const LARGE_UP_TO = 100;
const isPlain = ({ photo, god, quote, covered, proclaimed }: Post) =>
  !photo && !god && !quote && !covered && !proclaimed;

/** A post in a list. */
export function PostRow({ code, encoredBy, pinned, thread, isInTalk, isNew, below }: PostRowProps) {
  const post = usePost(code);
  if (!post) return null;
  if (isGone(post)) return <Gone post={post} {...(thread ? { thread } : {})} />;
  const { by, answers } = post;
  const open = (event: MouseEvent) => {
    if (isForBrowser(event) || getSelection()?.toString()) return;
    if ((event.target as Element).closest("a, button")) return;
    go({ at: "post", code });
  };
  const isLarge = pinned && isPlain(post) && (post.text?.length ?? 0) <= LARGE_UP_TO;
  return (
    <article
      className={`relative grid cursor-pointer grid-cols-[44px_minmax(0,1fr)] gap-x-3 px-4 pt-3.25 pb-1.75 transition-colors duration-150 hover:bg-white/2 ${
        thread ? "" : "skipped border-b border-line"
      } ${isNew ? "animate-enter" : ""}`}
      aria-label={`Post by ${shortNameOf(by)}`}
      data-post={code}
      onClick={open}
    >
      {thread && (
        <span className="absolute top-15.25 -bottom-2.25 left-9.25 w-0.5 rounded-px bg-action" />
      )}
      {(encoredBy || pinned) && (
        <p className="col-span-full -mt-0.5 mb-1.25 ml-7 flex items-center gap-3 text-[0.84375rem] font-semibold text-muted">
          {encoredBy ? (
            <>
              <Repeat2 className="size-4" strokeWidth={2.3} aria-hidden="true" />
              <PersonLink person={encoredBy} className="truncate hover:underline">
                {shortNameOf(encoredBy)} gave an encore
              </PersonLink>
            </>
          ) : (
            <>
              <Pin className="size-4" strokeWidth={2.3} aria-hidden="true" />
              Pinned
            </>
          )}
        </p>
      )}
      <FaceLink person={by} />
      <div className="min-w-0">
        <div className="flex h-5 items-center gap-1.25 leading-5 whitespace-nowrap">
          <PersonLink
            person={by}
            className="flex min-w-0 items-center gap-1.25 text-[0.96875rem] hover:underline"
          >
            <Name person={by} />
          </PersonLink>
          <Link
            to={{ at: "post", code }}
            className="flex-none text-muted hover:underline"
            title={momentOf(post.at)}
          >
            · <time dateTime={new Date(post.at).toISOString()}>{whenOf(post.at)}</time>
          </Link>
          <More
            code={code}
            {...(pinned ? { pinned } : {})}
            {...(below === undefined ? {} : { below })}
          />
        </div>
        {answers && !isInTalk && (
          <p className="truncate text-muted">
            Answers{" "}
            <PersonLink person={answers.by} className="text-accent hover:underline">
              {shortNameOf(answers.by)}
            </PersonLink>
          </p>
        )}
        <div
          className={
            isLarge
              ? "[&>p]:mt-1 [&>p]:text-[1.375rem] [&>p]:leading-[1.38] [&>p]:tracking-[-0.018em]"
              : ""
          }
        >
          <Body post={post} />
        </div>
        <Acts post={post} />
      </div>
    </article>
  );
}
