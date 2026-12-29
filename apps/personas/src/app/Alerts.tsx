import type { Person } from "@gaiaprotocol/personas";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Repeat2, UserRound } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { sawAlerts, useYou } from "../lib/personas.ts";
import { usePost } from "../lib/posts.ts";
import { alertsQuery, type Note } from "../lib/queries.ts";
import { shortNameOf, whenOf } from "../lib/words.ts";
import { Columns, PhoneTop, Tabs, Title } from "./Frame.tsx";
import { FaceLink, PersonLink } from "./Gods.tsx";
import { useTitle } from "./hooks.ts";
import { Laurel } from "./icons.tsx";
import { Empty, Further, Trouble, Waiting } from "./Lines.tsx";
import { Link } from "./Link.tsx";
import { PostRow } from "./PostRow.tsx";
import { Side } from "./Side.tsx";
import { SignInFirst } from "./SignInFirst.tsx";
import { Bars } from "./Words.tsx";

const KINDS = [
  ["all", "All"],
  ["words", "Mentions"],
] as const;
type Kind = (typeof KINDS)[number][0];

export function Alerts() {
  const [kind, setKind] = useState<Kind>("all");
  const you = useYou();
  useTitle("Notifications");
  return (
    <Columns side={<Side />}>
      <div className="bar">
        <PhoneTop />
        <Title isTab>Notifications</Title>
        <Tabs names={KINDS} open={kind} onOpen={setKind} label="Kinds of notifications" />
      </div>
      {you ? <Notes kind={kind} /> : <SignInFirst />}
    </Columns>
  );
}

/** Whether someone said something to them, and not only did something. */
const hasWords = ({ kind }: Note) => kind === "reply" || kind === "quote" || kind === "name";

function Notes({ kind }: { kind: Kind }) {
  const going = useInfiniteQuery(alertsQuery);
  const count = useYou()?.alerts ?? 0;
  const { data, error, refetch, isStale, isFetching } = going;
  // There is something new, and they are here to see it.
  useEffect(() => {
    if (count && isStale && !isFetching) void refetch();
  }, [count, isStale, isFetching, refetch]);
  // They have seen it once it was on the screen.
  useEffect(() => {
    if (data && !isFetching) void sawAlerts();
  }, [data, isFetching]);
  if (!data) return error ? <Trouble error={error} again={() => void refetch()} /> : <Waiting />;
  const notes = data.pages
    .flatMap(({ items }) => items)
    .filter((note) => kind === "all" || hasWords(note));
  if (!notes.length && !going.hasNextPage)
    return (
      <Empty title="Nothing so far">
        Answers, encores, laurels and new followers show up here.
      </Empty>
    );
  return (
    <>
      {notes.map((note) => (
        <Shown key={`${note.kind} ${note.at}`} note={note} />
      ))}
      <Further going={going} />
    </>
  );
}

const Mark = ({ fresh }: { fresh: boolean }) =>
  fresh ? <span className="absolute inset-y-0 left-0 w-0.75 bg-action" aria-label="New" /> : null;

function Shown({ note }: { note: Note }) {
  switch (note.kind) {
    case "laurel":
      return (
        <Done
          note={note}
          icon={<Laurel className="size-7.5 text-gold" />}
          did={(others) => `gave ${others ? "you" : "your post"} a laurel`}
        />
      );
    case "encore":
      return (
        <Done
          note={note}
          icon={<Repeat2 className="size-7.5 text-green" strokeWidth={1.9} />}
          did={() => "gave your post an encore"}
        />
      );
    case "follow":
      return (
        <Done
          note={note}
          icon={<UserRound className="size-7.5 text-accent" strokeWidth={1.9} />}
          did={(others) => (others ? "follow you" : "follows you")}
        />
      );
    default:
      return note.post ? (
        <div className="relative">
          <Mark fresh={note.fresh} />
          <PostRow code={note.post} />
        </div>
      ) : null;
  }
}

/** Something that people did, those of one post or of one day together. */
function Done({
  note,
  icon,
  did,
}: {
  note: Extract<Note, { people: unknown }>;
  icon: ReactNode;
  did: (others: boolean) => string;
}) {
  const { people, count, fresh, at, post } = note;
  const [first, second] = people;
  const others = count - Math.min(2, people.length);
  const nameOf = (person: Person | undefined) =>
    person && (
      <PersonLink person={person} className="font-bold hover:underline">
        {shortNameOf(person)}
      </PersonLink>
    );
  return (
    <div className="relative grid grid-cols-[44px_minmax(0,1fr)] gap-3 border-b border-line px-4 pt-3.5 pb-3.25 hover:bg-white/2">
      <Mark fresh={fresh} />
      <span className="mt-0.5 justify-self-end" aria-hidden="true">
        {icon}
      </span>
      <div className="min-w-0">
        <div className="flex gap-1.5">
          {people.map((person) => (
            <FaceLink key={person.id} person={person} size={34} />
          ))}
        </div>
        <p className="mt-2.25 text-base">
          {nameOf(first)}
          {others > 0 ? (
            <>
              {second && <>, {nameOf(second)}</>} and {others.toLocaleString("en")}{" "}
              {others === 1 ? "other" : "others"}
            </>
          ) : (
            second && <> and {nameOf(second)}</>
          )}{" "}
          {did(count > 1)} <span className="text-muted">· {whenOf(at)}</span>
        </p>
        {post && <About code={post} />}
      </div>
    </div>
  );
}

/** Which post it was about. */
function About({ code }: { code: string }) {
  const post = usePost(code);
  if (!post) return null;
  return (
    <Link to={{ at: "post", code }} className="mt-1 line-clamp-2 text-muted hover:underline">
      {post.covered ? (
        <Bars length={post.covered.length} />
      ) : (
        (post.text ?? (post.photo ? "Your photo" : "Your post"))
      )}
    </Link>
  );
}
