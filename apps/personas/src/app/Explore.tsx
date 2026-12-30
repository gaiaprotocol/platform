import type { Person, Trend } from "@gaiaprotocol/personas";
import { useQuery } from "@tanstack/react-query";
import { eyes } from "../lib/living.ts";
import { useCovered } from "../lib/personas.ts";
import { suggestionsQuery, trendsQuery } from "../lib/queries.ts";
import { aboutOf, count } from "../lib/words.ts";
import { FollowButton } from "./FollowButton.tsx";
import { Columns, PhoneTop } from "./Frame.tsx";
import { Eyes, Name, pageOf, QuietStage } from "./Gods.tsx";
import { useSide, useTitle } from "./hooks.ts";
import { Waiting } from "./Lines.tsx";
import { Link } from "./Link.tsx";
import { Search } from "./Search.tsx";
import { Side } from "./Side.tsx";
import { STAGE_GODS } from "../lib/stage.ts";

/** Whom to meet, and what people talk about. */
export function Explore() {
  const covered = useCovered();
  const { data: trends, isPending } = useQuery(trendsQuery);
  const { data: people = [] } = useQuery(suggestionsQuery);
  const isWide = useSide();
  useTitle("Explore");
  const [first, ...rest] = trends ?? [];
  return (
    <Columns side={<Side isAlone />}>
      <h1 className="sr-only">Explore</h1>
      <div className="bar">
        <PhoneTop />
        <div className="px-4 py-1.25">
          <Search />
        </div>
      </div>
      {first && <Hero trend={first} />}
      {people.length > 0 && (
        <>
          <Heading>Meet the gods</Heading>
          <div className="grid gap-0.75 border-b border-line pb-0.75">
            {people.map((person) => (
              <Strip key={person.id} person={person} />
            ))}
          </div>
        </>
      )}
      {/* On a wide screen all of them stand on the right. */}
      {!isWide && rest.length > 0 && (
        <>
          <Heading>What people talk about</Heading>
          <ul>
            {rest.map(({ tag, posts }) => (
              <li key={tag}>
                <Link to={{ at: "tag", tag }} className="row py-2.5">
                  <span className="min-w-0 leading-snug">
                    <b className="block truncate text-base">#{tag}</b>
                    <small className="text-sm text-muted">{count(posts, "post")}</small>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      {isPending ? (
        <Waiting count={3} />
      ) : (
        !first &&
        !people.length && (
          <QuietStage
            god={STAGE_GODS[1]}
            title="It is quiet here"
            why={
              covered
                ? "Tags are words that people write, so they are not sent to you."
                : "A #tag shows up here once a few people use it."
            }
            className="max-rail:[--above:calc(6.4375rem+1px+env(safe-area-inset-top))]"
          />
        )
      )}
    </Columns>
  );
}

const Heading = ({ children }: { children: string }) => (
  <h2 className="px-4 pt-4.5 pb-3 text-xl tracking-[-0.02em]">{children}</h2>
);

const HERO = eyes(700, 0.62, 0.4);

/** The tag that most people use, before one of our own gods. */
function Hero({ trend: { tag, posts } }: { trend: Trend }) {
  const god = STAGE_GODS[tag.length % STAGE_GODS.length] ?? STAGE_GODS[0];
  return (
    <Link to={{ at: "tag", tag }} className="block border-b border-line">
      <Eyes god={god} aim={HERO} className="h-65 rail:h-75">
        <span className="absolute inset-x-0 bottom-0 z-2 bg-linear-to-b from-transparent to-[rgb(6_3_9/0.9)] px-4 pt-17.5 pb-4">
          <small className="text-sm text-[#dcd3e3]">Trending now · {count(posts, "post")}</small>
          <b className="block truncate text-[2.0625rem] leading-[1.15] tracking-[-0.035em]">
            #{tag}
          </b>
        </span>
      </Eyes>
    </Link>
  );
}

const STRIP = eyes(640, 0.62, 0.46);

function Strip({ person }: { person: Person }) {
  const { god } = person;
  const to = pageOf(person);
  if (!god || !to) return null;
  return (
    <div className="relative">
      <Link to={to} className="block">
        <Eyes god={god} aim={STRIP} className="h-31 rail:h-39.5">
          <span className="absolute inset-0 z-1 bg-linear-to-r from-[rgb(6_3_9/0.78)] to-transparent to-55%" />
          <span className="absolute bottom-3.25 left-4 z-2 max-w-[60%] [text-shadow:0_1px_16px_rgb(6_3_9/0.9)]">
            <span className="flex items-center gap-1.5 text-2xl leading-tight tracking-[-0.02em] [&_b_span]:text-white/75">
              <Name person={person} />
            </span>
            <small className="block text-sm text-[#ece5f0]">{aboutOf(person)}</small>
          </span>
        </Eyes>
      </Link>
      <span className="absolute right-4 bottom-4 z-3">
        <FollowButton person={person} />
      </span>
    </div>
  );
}
