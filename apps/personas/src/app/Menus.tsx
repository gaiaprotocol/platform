import { Menu } from "@base-ui/react/menu";
import { PreviewCard } from "@base-ui/react/preview-card";
import { type Person, REPORTS, type ReportReason } from "@gaiaprotocol/personas";
import { useQuery } from "@tanstack/react-query";
import {
  Ban,
  EyeOff,
  Flag,
  Link2,
  type LucideIcon,
  PenLine,
  Pin,
  PinOff,
  Repeat2,
  Scale,
  Trash2,
  UserPlus,
  UserX,
} from "lucide-react";
import { useState } from "react";
import {
  block,
  canSpeak,
  follow,
  mark,
  pin,
  report,
  share,
  sweep,
  takeBack,
  useFollows,
} from "../lib/acts.ts";
import { ask } from "../lib/api.ts";
import { eyes } from "../lib/living.ts";
import { attempt, say, useYou } from "../lib/personas.ts";
import { usePost } from "../lib/posts.ts";
import { profileQuery } from "../lib/queries.ts";
import { go, pathOf } from "../lib/route.ts";
import { aboutOf, count, shortNameOf } from "../lib/words.ts";
import { encores } from "./Acts.tsx";
import { quote } from "./Composer.tsx";
import { FollowButton } from "./FollowButton.tsx";
import { cards, Eyes, Face, Name } from "./Gods.tsx";
import { type About, more } from "./PostRow.tsx";
import { openSheet, Question } from "./Sheet.tsx";
import { Bars, Words } from "./Words.tsx";

const ITEM =
  "flex min-h-11 cursor-pointer items-center gap-3 px-4 py-2 font-semibold outline-hidden select-none data-highlighted:bg-white/6";

export function Item({
  icon: Icon,
  children,
  isGrave,
  onClick,
}: {
  icon: LucideIcon;
  children: string;
  /** It cannot be undone, or it is against someone. */
  isGrave?: boolean;
  onClick: () => void;
}) {
  return (
    <Menu.Item className={`${ITEM} ${isGrave ? "text-error" : ""}`} onClick={onClick}>
      <Icon className="size-4.75 flex-none" strokeWidth={1.9} aria-hidden="true" />
      {children}
    </Menu.Item>
  );
}

/** The menus and the card that open next to posts. There is one of each for all of them. */
export function Menus() {
  return (
    <>
      <Menu.Root handle={encores}>
        {({ payload: post }) => (
          <Menu.Portal>
            <Menu.Positioner className="z-90 outline-hidden" align="start" sideOffset={2}>
              <Menu.Popup className="float w-44 py-1.5">
                {post && <EncoreItems code={post.code} />}
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        )}
      </Menu.Root>
      <Menu.Root handle={more}>
        {({ payload: about }) => (
          <Menu.Portal>
            <Menu.Positioner className="z-90 outline-hidden" align="end" sideOffset={2}>
              <Menu.Popup className="float w-68 py-1.5">
                {about && <MoreItems {...about} />}
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        )}
      </Menu.Root>
      <PreviewCard.Root handle={cards}>
        {({ payload: person }) => (
          <PreviewCard.Portal>
            <PreviewCard.Positioner
              className="z-30 outline-hidden"
              align="start"
              alignOffset={-14}
              sideOffset={8}
              collisionPadding={12}
            >
              <PreviewCard.Popup className="float w-76 overflow-hidden rounded-[20px]">
                {person?.god && <Card person={person} god={person.god} />}
              </PreviewCard.Popup>
            </PreviewCard.Positioner>
          </PreviewCard.Portal>
        )}
      </PreviewCard.Root>
    </>
  );
}

function EncoreItems({ code }: { code: string }) {
  const post = usePost(code);
  const on = Boolean(post?.yours?.encore);
  return (
    <>
      <Item icon={Repeat2} onClick={() => mark(code, "encore", !on)}>
        {on ? "Take back" : "Encore"}
      </Item>
      <Item icon={PenLine} onClick={() => canSpeak() && quote(code)}>
        Quote
      </Item>
    </>
  );
}

function MoreItems({ code, pinned = false, below }: About) {
  const post = usePost(code);
  const you = useYou();
  if (!post) return null;
  const { by } = post;
  // Also once they hold no god any more.
  const isYours = Boolean(you?.id) && you?.id === by.id;
  const name = shortNameOf(by);
  return (
    <>
      <Item icon={Link2} onClick={() => void share(pathOf({ at: "post", code }))}>
        Share the link
      </Item>
      {isYours ? (
        <>
          {you?.person && (
            <Item
              icon={pinned ? PinOff : Pin}
              onClick={() =>
                void attempt(pin(code, !pinned)).then(
                  (done) =>
                    done &&
                    say(pinned ? "It is not pinned any more." : "It is at the top of your page."),
                )
              }
            >
              {pinned ? "Take it off the top" : "Pin it to your page"}
            </Item>
          )}
          <Item icon={Trash2} isGrave onClick={() => openSheet(<TakeBack code={code} />)}>
            Take it back
          </Item>
        </>
      ) : (
        <>
          {by.god && <FollowItem person={by} />}
          {below && (
            <Item
              icon={EyeOff}
              onClick={() =>
                void attempt(sweep(code, below)).then(
                  (done) => done && say("It is put away for everyone."),
                )
              }
            >
              Put this answer away
            </Item>
          )}
          {by.god && you?.person && (
            <Item icon={Ban} onClick={() => openSheet(<Block person={by} />)}>
              {`Block ${name}`}
            </Item>
          )}
          {you?.official ? (
            <>
              <Item icon={EyeOff} isGrave onClick={() => openSheet(<Hide code={code} />)}>
                Hide this post
              </Item>
              <Item icon={UserX} isGrave onClick={() => openSheet(<ShutOut person={by} />)}>
                Shut them out
              </Item>
            </>
          ) : (
            <>
              <Item icon={Flag} isGrave onClick={() => openSheet(<Report code={code} />)}>
                Report it
              </Item>
              <Item
                icon={Scale}
                onClick={() => {
                  go({ at: "claims" });
                  history.replaceState(history.state, "", `/claims?post=${code}`);
                }}
              >
                It violates my rights
              </Item>
            </>
          )}
        </>
      )}
    </>
  );
}

function FollowItem({ person }: { person: Person }) {
  // Few people open this menu, so it can ask how things are.
  const { data } = useQuery(profileQuery(person.god?.id ?? 0));
  const follows = useFollows(person.god?.id) ?? data?.yours.follows ?? false;
  return (
    <Item icon={follows ? UserX : UserPlus} onClick={() => follow(person, !follows)}>
      {`${follows ? "Unfollow" : "Follow"} ${shortNameOf(person)}`}
    </Item>
  );
}

const TakeBack = ({ code }: { code: string }) => (
  <Question
    title="Take this post back?"
    yes="Take it back"
    onYes={async () => {
      await takeBack(code);
      say("Your post is gone.");
    }}
  >
    It goes away for everyone, with its photo, and cannot come back. Answers to it stay.
  </Question>
);

const Block = ({ person }: { person: Person }) => (
  <Question
    title={`Block ${shortNameOf(person)}?`}
    yes="Block"
    onYes={async () => {
      await block(person, true);
      say(`You blocked ${shortNameOf(person)}. Your settings can undo it.`);
    }}
  >
    You do not see what they write any more, and they cannot answer or follow you. They are not
    told.
  </Question>
);

const Hide = ({ code }: { code: string }) => (
  <Question
    title="Hide this post?"
    yes="Hide it"
    onYes={async () => {
      await ask(`/personas/hidden/${code}`, { as: "PUT" });
      say("Nobody but its writer sees it any more.");
    }}
  >
    You decide this without having read it. It can be shown again in your settings, by its address.
  </Question>
);

const ShutOut = ({ person }: { person: Person }) => (
  <Question
    title={`Shut out God #${person.god?.id ?? "?"}?`}
    yes="Shut them out"
    onYes={async () => {
      await ask(`/personas/shut-out/${person.id}`, { as: "PUT" });
      say("They are shut out, and what they wrote is being deleted.");
    }}
  >
    Everything that they wrote is deleted for good, and none of their wallets can post again. Your
    settings can let them in again, but not bring back what they wrote.
  </Question>
);

const REASONS: Record<ReportReason, string> = {
  threat: "It threatens someone, or calls for violence",
  hate: "It attacks people for who they are",
  sexual: "It is sexual",
  child: "It harms or sexualizes children",
  private: "It shows someone's private details",
  scam: "It is a scam",
  other: "It breaks the house rules in another way",
};

function Report({ code }: { code: string }) {
  const [why, setWhy] = useState<ReportReason>();
  return (
    <Question
      title="What is wrong with it?"
      yes="Report it"
      isOpen={why === undefined}
      onYes={async () => {
        if (!why) return;
        await report(code, why);
        say("Thank you. An AI looks at it now, and nobody at Gaia reads it.");
      }}
    >
      <div role="radiogroup" className="-mx-2 mt-1 grid text-fg">
        {REPORTS.map((reason) => (
          <label
            key={reason}
            className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-2 hover:bg-white/5"
          >
            <input
              type="radio"
              name="why"
              className="size-4.5 flex-none accent-action"
              checked={why === reason}
              onChange={() => setWhy(reason)}
            />
            {REASONS[reason]}
          </label>
        ))}
      </div>
    </Question>
  );
}

const CARD = eyes(560, 0.55, 0.45);

/** Who someone is, over their face or their name. */
function Card({ person, god }: { person: Person; god: NonNullable<Person["god"]> }) {
  const { data: profile } = useQuery(profileQuery(god.id));
  return (
    <>
      <Eyes god={god} aim={CARD} className="h-26" />
      <div className="relative px-4 pt-11 pb-3.75">
        <Face
          god={god}
          size={68}
          className="absolute! -top-8 left-3.25 z-3 [--gap:var(--color-sheet)]"
        />
        <span className="absolute top-2.5 right-3.5">
          <FollowButton person={person} profile={profile} />
        </span>
        <p className="flex items-center gap-1.5 text-lg leading-6 tracking-[-0.015em]">
          <Name person={profile?.person ?? person} />
        </p>
        <p className="text-sm text-muted">{aboutOf(person)}</p>
        {profile?.about && <Words text={profile.about} className="mt-2" />}
        {profile?.aboutLength && <Bars length={profile.aboutLength} />}
        <p className="mt-2 min-h-5.5 text-sm text-muted tabular-nums">
          {profile && (
            <>
              <b className="text-fg">{profile.followers.toLocaleString("en")}</b>{" "}
              {count(profile.followers, "Follower").replace(/^[\d,]+ /, "")}
            </>
          )}
        </p>
      </div>
    </>
  );
}
