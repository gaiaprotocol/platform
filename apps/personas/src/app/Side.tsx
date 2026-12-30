import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useCovered, useYou } from "../lib/personas.ts";
import { suggestionsQuery, trendsQuery } from "../lib/queries.ts";
import { aboutOf, count } from "../lib/words.ts";
import { FollowButton } from "./FollowButton.tsx";
import { FaceLink, Name, PersonLink } from "./Gods.tsx";
import { useSide } from "./hooks.ts";
import { Link } from "./Link.tsx";
import { Masked, Switches } from "./Operator.tsx";
import { Search } from "./Search.tsx";

export const Box = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="box">
    <h2 className="px-4 pt-3.25 pb-2 text-[1.1875rem] leading-6 tracking-[-0.02em]">{title}</h2>
    {children}
  </section>
);

export const Legal = ({ className = "" }: { className?: string }) => (
  <p className={`text-[0.8125rem] leading-[1.7] text-faint ${className}`}>
    <a href="/rules/" className="hover:underline">
      Rules
    </a>{" "}
    ·{" "}
    <a href="https://gaiaprotocol.com/privacy" className="hover:underline">
      Privacy
    </a>{" "}
    ·{" "}
    <a href="https://gaiaprotocol.com/child-safety-policy" className="hover:underline">
      Child safety
    </a>{" "}
    ·{" "}
    <a href="https://gaiaprotocol.com" className="hover:underline">
      Gaia Protocol
    </a>
  </p>
);

/**
 * What stands to the right of a page, when there is room. `isAlone` is for the page that has the
 * search and the gods to follow in its middle already. `isQuiet` has no words of people in it.
 */
export function Side({
  children,
  isAlone = false,
  isQuiet = false,
}: {
  children?: ReactNode;
  isAlone?: boolean;
  isQuiet?: boolean;
}) {
  const isThere = useSide();
  const covered = useCovered();
  const you = useYou();
  if (!isThere) return null;
  return (
    <aside className="sticky top-0 ml-[30px] flex max-h-dvh w-[350px] flex-col gap-4 self-start overflow-y-auto pt-1.25 pb-5 [scrollbar-width:none] *:flex-none">
      {!isAlone && <Search isOver />}
      {children}
      {covered && you?.official ? (
        <>
          <Masked />
          <Switches />
        </>
      ) : (
        !covered && !isQuiet && <Trends />
      )}
      {!isAlone && !isQuiet && <Suggestions />}
      <Legal className="px-4" />
    </aside>
  );
}

function Trends() {
  const { data = [] } = useQuery(trendsQuery);
  if (!data.length) return null;
  return (
    <Box title="What people talk about">
      <ul className="pb-1.5">
        {data.slice(0, 5).map(({ tag, posts }) => (
          <li key={tag}>
            <Link to={{ at: "tag", tag }} className="row">
              <span className="min-w-0 leading-snug">
                <b className="block truncate text-[0.96875rem]">#{tag}</b>
                <small className="text-[0.84375rem] text-muted">{count(posts, "post")}</small>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </Box>
  );
}

function Suggestions() {
  const { data = [] } = useQuery(suggestionsQuery);
  if (!data.length) return null;
  return (
    <Box title="Gods to follow">
      <ul className="pb-1.5">
        {data.map((person) => (
          <li key={person.id} className="row">
            <FaceLink person={person} size={42} />
            <span className="min-w-0 flex-1 leading-snug">
              <PersonLink person={person} className="flex items-center gap-1.25 hover:underline">
                <Name person={person} />
              </PersonLink>
              <small className="block text-sm text-muted">{aboutOf(person)}</small>
            </span>
            <FollowButton person={person} />
          </li>
        ))}
      </ul>
    </Box>
  );
}
