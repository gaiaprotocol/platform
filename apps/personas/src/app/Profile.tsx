import { Menu } from "@base-ui/react/menu";
import type { God, Person, Profile, Shelf } from "@gaiaprotocol/personas";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { ArrowLeft, Ban, CalendarDays, Ellipsis, ExternalLink, Link2 } from "lucide-react";
import { type CSSProperties, useEffect, useRef, useState } from "react";
import { block, share, written } from "../lib/acts.ts";
import { eyes } from "../lib/living.ts";
import { attempt, say, useCovered, useYou } from "../lib/personas.ts";
import { peopleQuery, profileQuery, shelfQuery } from "../lib/queries.ts";
import { goBack, pathOf } from "../lib/route.ts";
import { aboutOf, kindOfGod, monthOf, nameOf, short } from "../lib/words.ts";
import { FollowButton } from "./FollowButton.tsx";
import { Columns, Tabs, Title } from "./Frame.tsx";
import { Eyes, Face, FaceLink, Name, PersonLink } from "./Gods.tsx";
import { useSide, useTitle } from "./hooks.ts";
import { Empty, Further, Lines, Trouble, Waiting } from "./Lines.tsx";
import { Link } from "./Link.tsx";
import { Item } from "./Menus.tsx";
import { Search } from "./Search.tsx";
import { Box, Legal } from "./Side.tsx";
import { Bars, Words } from "./Words.tsx";

const SHELVES = [
  ["posts", "Posts"],
  ["replies", "Answers"],
  ["photos", "Photos"],
] as const satisfies [Shelf, string][];

const COVER = eyes(744, 0.5, 0.42);

/** Whoever holds a god. */
export function ProfilePage({ god }: { god: number }) {
  const { data: profile, error, refetch } = useQuery(profileQuery(god));
  useTitle(`God #${god}`);
  if (!profile)
    return (
      <Columns side={null}>
        <div className="bar">
          <Title>God #{god}</Title>
        </div>
        {error ? <Trouble error={error} again={() => void refetch()} /> : <Waiting />}
      </Columns>
    );
  // Whoever has this page has a god: it is the one that led here.
  const face = profile.person.god as God;
  return (
    <div className="relative min-h-dvh">
      <Above person={profile.person} />
      <Cover god={face} />
      <div className="side:grid side:grid-cols-[minmax(0,619px)_380px]">
        <main
          tabIndex={-1}
          className="min-h-[calc(100dvh-12.5rem)] min-w-0 rail:min-h-[calc(100dvh-18.75rem)] border-line pb-24 outline-hidden rail:border-l rail:pb-20 max-side:border-r side:border-r"
        >
          <Who profile={profile} god={face} />
          <Shelves god={face.id} profile={profile} />
        </main>
        <Beside profile={profile} />
      </div>
    </div>
  );
}

/** Who this is and the way back, once the top of the page is out of sight. */
function Above({ person }: { person: Person }) {
  const top = useRef<HTMLDivElement>(null);
  const [isGone, setGone] = useState(false);
  useEffect(() => {
    if (!top.current) return;
    const watch = new IntersectionObserver(([entry]) => entry && setGone(!entry.isIntersecting));
    watch.observe(top.current);
    return () => watch.disconnect();
  }, []);
  return (
    <>
      <div ref={top} className="absolute top-0 h-60 w-px rail:h-90" />
      <div className="sticky top-0 z-9 h-0">
        <div
          inert={!isGone}
          className={`bar border-line transition-[opacity,translate] duration-200 rail:border-l side:mr-[381px] side:border-r ${
            isGone ? "" : "-translate-y-2 opacity-0"
          }`}
        >
          <Title>
            <Name person={person} />
          </Title>
        </div>
      </div>
    </>
  );
}

function Cover({ god }: { god: God }) {
  return (
    <div className="relative border-line rail:border-l max-side:rail:border-r">
      <Eyes god={god} aim={COVER} className="h-50 rail:h-75">
        <div className="pointer-events-none absolute inset-0 z-2 bg-[linear-gradient(rgb(8_6_11/0.3),transparent_30%,transparent_62%,rgb(8_6_11/0.7))]" />
      </Eyes>
      <button
        type="button"
        className="round absolute top-[max(0.75rem,env(safe-area-inset-top))] left-3.5 z-3 size-9.5 bg-bg/55 backdrop-blur-sm"
        aria-label="Back"
        onClick={goBack}
      >
        <ArrowLeft className="size-5" strokeWidth={1.9} aria-hidden="true" />
      </button>
    </div>
  );
}

const Fact = ({ count, name }: { count: number; name: string }) => (
  <span>
    <b className="text-fg">{short(count)}</b> {name}
  </span>
);

function Who({ profile, god }: { profile: Profile; god: God }) {
  const { person, about, aboutLength, since, following, followers, laurels, isYou } = profile;
  const isWide = useSide();
  return (
    <section className="relative px-4 pt-2.75 rail:pt-3.5">
      <Face
        god={god}
        size={isWide ? 142 : 98}
        className="absolute! -top-13 left-3 z-4 side:-top-19.5 side:left-3.5"
      />
      <div className="flex h-13 justify-end gap-2.25 rail:h-15.5">
        <PersonMenu profile={profile} />
        {isYou ? (
          <Link to={{ at: "settings" }} className="pill pill-line h-9 rail:h-10">
            Change your page
          </Link>
        ) : (
          <FollowButton person={person} profile={profile} className="h-9 rail:h-10 rail:px-5" />
        )}
      </div>
      <h1 className="flex items-center gap-1.5 text-[1.625rem] leading-[1.15] tracking-[-0.03em] rail:text-[1.9375rem]">
        <Name person={person} />
      </h1>
      <p className="mt-0.75 text-muted">{aboutOf(person)}</p>
      {about && <Words text={about} className="mt-3.25 text-base" />}
      {aboutLength && <Bars length={aboutLength} />}
      {since !== null && (
        <p className="mt-3 flex items-center gap-1.5 text-muted">
          <CalendarDays className="size-4.25" strokeWidth={1.9} aria-hidden="true" />
          Speaks here since {monthOf(since)}
        </p>
      )}
      <p className="mt-3 flex flex-wrap gap-x-4.5 gap-y-1 text-muted tabular-nums">
        <Link to={{ at: "god", god: god.id, circle: "following" }} className="hover:underline">
          <Fact count={following} name="Following" />
        </Link>
        <Link to={{ at: "god", god: god.id, circle: "followers" }} className="hover:underline">
          <Fact count={followers} name={followers === 1 ? "Follower" : "Followers"} />
        </Link>
        <Fact count={laurels} name={laurels === 1 ? "Laurel" : "Laurels"} />
      </p>
    </section>
  );
}

function PersonMenu({ profile: { person, yours, isYou } }: { profile: Profile }) {
  const you = useYou();
  const { god } = person;
  if (!god) return null;
  return (
    <Menu.Root>
      <Menu.Trigger
        className="round size-9 ring-1 ring-white/28 ring-inset rail:size-10"
        aria-label="More"
      >
        <Ellipsis className="size-4.75" strokeWidth={1.9} aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="z-90 outline-hidden" align="end" sideOffset={6}>
          <Menu.Popup className="float w-64 py-1.5">
            <Item icon={Link2} onClick={() => void share(pathOf({ at: "god", god: god.id }))}>
              Share the link
            </Item>
            <Item
              icon={ExternalLink}
              onClick={() => void open(`https://gods.gaia.cc/god/${god.id}`, "_blank", "noopener")}
            >
              {`See all of God #${god.id}`}
            </Item>
            {you?.person && !isYou && person.id > 0 && (
              <Item
                icon={Ban}
                isGrave={!yours.blocked}
                onClick={() =>
                  void attempt(block(person, !yours.blocked)).then(
                    (done) =>
                      done &&
                      say(yours.blocked ? "They are not blocked any more." : "They are blocked."),
                  )
                }
              >
                {yours.blocked ? "Stop blocking them" : "Block them"}
              </Item>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

function Shelves({ god, profile }: { god: number; profile: Profile }) {
  const [shelf, setShelf] = useState<Shelf>("posts");
  const { person, isYou, yours } = profile;
  return (
    <>
      <div className="mt-2.5 border-b border-line">
        <Tabs names={SHELVES} open={shelf} onOpen={setShelf} label="What they wrote" />
      </div>
      {yours.blocked ? (
        <Empty title="You blocked them">You do not see what they write.</Empty>
      ) : person.id === 0 ? (
        <Empty title={isYou ? "Your god has not spoken" : "This god has not spoken"}>
          {isYou
            ? "Your first post makes this your page."
            : "Whoever holds it has not come to Personas so far."}
        </Empty>
      ) : (
        <OnShelf key={shelf} god={god} shelf={shelf} isYou={isYou} />
      )}
    </>
  );
}

const NOTHING: Record<Shelf, string> = {
  posts: "No posts so far",
  replies: "No answers so far",
  photos: "No photos so far",
};

function OnShelf({ god, shelf, isYou }: { god: number; shelf: Shelf; isYou: boolean }) {
  const going = useInfiniteQuery(shelfQuery(god, shelf));
  return (
    <Lines
      going={going}
      empty={<Empty title={NOTHING[shelf]} />}
      {...(isYou ? { fresh: written } : {})}
    />
  );
}

/** To the right of their page: the other gods of the wallet that holds this one. */
function Beside({ profile: { gods, held } }: { profile: Profile }) {
  const isThere = useSide();
  if (!isThere) return null;
  const more = held - 1 - gods.length;
  return (
    <aside className="sticky top-0 ml-[30px] flex max-h-dvh w-[350px] flex-col gap-4 self-start overflow-y-auto pt-3.5 pb-5 [scrollbar-width:none] *:flex-none">
      <Search isOver />
      {gods.length > 0 && (
        <Box title="Also holds">
          <ul className="flex flex-wrap gap-2.5 px-4 pt-1 pb-4">
            {gods.map((god) => (
              <li key={god.id}>
                <Link
                  to={{ at: "god", god: god.id }}
                  aria-label={`God #${god.id}`}
                  title={kindOfGod(god)}
                >
                  <Face god={god} size={44} />
                </Link>
              </li>
            ))}
            {more > 0 && (
              <li className="grid size-11 place-items-center text-sm text-muted">+{short(more)}</li>
            )}
          </ul>
        </Box>
      )}
      <Legal className="px-4" />
    </aside>
  );
}

/** Those whom someone follows, or who follow them. */
export function Circle({ god, circle }: { god: number; circle: "following" | "followers" }) {
  const { data: profile } = useQuery(profileQuery(god));
  const going = useInfiniteQuery(peopleQuery(god, circle));
  const covered = useCovered();
  const people = going.data?.pages.flatMap(({ items }) => items) ?? [];
  useTitle(`God #${god}`);
  const style = { "--gap": "var(--color-bg)" } as CSSProperties;
  return (
    <Columns side={null}>
      <div className="bar">
        <Title>
          {circle === "following" ? "Followed by " : "Followers of "}
          {profile && !covered ? nameOf(profile.person) : `God #${god}`}
        </Title>
      </div>
      {!going.data ? (
        going.error ? (
          <Trouble error={going.error} again={() => void going.refetch()} />
        ) : (
          <Waiting />
        )
      ) : people.length === 0 ? (
        <Empty title={circle === "following" ? "Nobody so far" : "No followers so far"} />
      ) : (
        <ul style={style}>
          {people.map((person) => (
            <li key={person.id} className="row border-b border-line py-3">
              <FaceLink person={person} />
              <span className="min-w-0 flex-1 leading-snug">
                <PersonLink person={person} className="flex items-center gap-1.25 hover:underline">
                  <Name person={person} />
                </PersonLink>
                <small className="block text-sm text-muted">{aboutOf(person)}</small>
              </span>
            </li>
          ))}
        </ul>
      )}
      {going.data && <Further going={going} />}
    </Columns>
  );
}
