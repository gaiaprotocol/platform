import { AUDIENCES, type Audience, LIMITS } from "@gaiaprotocol/personas";
import { lengthOf } from "@gaiaprotocol/social/words";
import { call, send } from "@gaiaprotocol/wallet/api";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, LogOut, Trash2, VenetianMask, Wallet } from "lucide-react";
import { type ReactNode, useState } from "react";
import { askToComeIn } from "../lib/acts.ts";
import { ask } from "../lib/api.ts";
import {
  attempt,
  look,
  putMaskOn,
  say,
  setUp,
  signOut,
  useCovered,
  useYou,
} from "../lib/personas.ts";
import { blocksQuery, client } from "../lib/queries.ts";
import { languageOf, nameOf } from "../lib/words.ts";
import { Columns, PhoneTop, Title } from "./Frame.tsx";
import { GodPicker } from "./GodPicker.tsx";
import { Face } from "./Gods.tsx";
import { useSide, useTitle } from "./hooks.ts";
import { Masked, Numbers, Switches } from "./Operator.tsx";
import { closeSheet, openSheet, Question } from "./Sheet.tsx";
import { Legal, Side } from "./Side.tsx";

export function Settings() {
  const you = useYou();
  const covered = useCovered();
  const isWide = useSide();
  useTitle("Settings");
  return (
    <Columns side={<Side />}>
      <div className="bar">
        <PhoneTop />
        <Title isTab>Settings</Title>
      </div>
      {you?.official && (
        <Group title="Personas in numbers">
          {/* On a wide screen these stand on the right already. */}
          {!isWide && (
            <div className="grid gap-4 px-4 pb-3">
              {covered && <Masked />}
              <Switches />
            </div>
          )}
          <Numbers />
        </Group>
      )}
      {you?.person && (
        <>
          <Group title="Your face">
            <YourFace />
          </Group>
          <Group title="About you">
            <About key={you.person.id} />
          </Group>
          {!you.official && (
            <Group title="Who can answer you">
              <WhoAnswers />
            </Group>
          )}
          <Blocks />
        </>
      )}
      <Group title="The mask">
        {covered ? (
          <p className="px-4 pb-3 text-muted">
            What others write is never sent to this browser, because an account of Gaia was signed
            in here. That stays so whoever signs in here.
          </p>
        ) : (
          <>
            <Line icon={<VenetianMask />} onClick={() => void putMaskOn("on")}>
              Put it on again
              <small>
                Nothing shows until someone lifts it. That happens by itself after 30 days.
              </small>
            </Line>
            <Line icon={<VenetianMask />} onClick={() => openSheet(<Never />)}>
              Never lift it on this browser
              <small>For a device on which nobody should come across what people write.</small>
            </Line>
          </>
        )}
      </Group>
      <Group title="Your account">
        {you ? (
          <>
            <Line icon={<LogOut />} onClick={() => void signOut()}>
              Sign out
            </Line>
            <Line icon={<Trash2 />} isGrave onClick={() => openSheet(<TakeAllBack />)}>
              Take everything back
              <small>Deletes all that you ever wrote here, for everyone.</small>
            </Line>
          </>
        ) : (
          <Line icon={<Wallet />} onClick={askToComeIn}>
            Connect wallet
          </Line>
        )}
      </Group>
      <Legal className="px-4 py-6 side:hidden" />
    </Columns>
  );
}

const Group = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="border-b border-line pt-4 pb-2">
    <h2 className="px-4 pb-2 text-lg tracking-[-0.015em]">{title}</h2>
    {children}
  </section>
);

function Line({
  icon,
  children,
  isGrave,
  onClick,
}: {
  icon: ReactNode;
  children: ReactNode;
  isGrave?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`row min-h-13 font-semibold [&_small]:block [&_small]:text-sm [&_small]:font-normal [&_small]:text-muted [&>svg]:size-5.5 [&>svg]:flex-none [&>svg]:stroke-[1.7] ${
        isGrave ? "text-error" : ""
      }`}
      onClick={onClick}
    >
      {icon}
      <span className="flex-1 leading-snug">{children}</span>
      <ChevronRight className="text-muted" aria-hidden="true" />
    </button>
  );
}

function YourFace() {
  const person = useYou()?.person;
  if (!person?.god) return null;
  return (
    <div className="px-4 pb-3">
      <p className="mb-3 text-muted">
        Others see this god, here and in Valhalla, and the .gaia name of the wallet that holds it.
      </p>
      <GodPicker
        chosen={person.god.id}
        onPick={(god) =>
          void attempt(call("/me/face", send("PUT", { god: god.id }))).then((done) => {
            if (!done) return;
            say(`You are God #${god.id} now.`);
            void client.invalidateQueries();
            void look();
          })
        }
      />
    </div>
  );
}

function About() {
  const you = useYou();
  const [text, setText] = useState(you?.about ?? "");
  const [busy, setBusy] = useState(false);
  const length = lengthOf(text.trim());
  const isSame = text.trim() === (you?.about ?? "");
  return (
    <form
      className="px-4 pb-3"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        if (await attempt(setUp({ about: text.trim() }))) {
          say("That is what others read about you now.");
          void client.invalidateQueries({ queryKey: ["profile"] });
        }
        setBusy(false);
      }}
    >
      <textarea
        rows={2}
        value={text}
        lang={languageOf(text)}
        aria-label="About you"
        placeholder="A line or two about you"
        className="field resize-none px-4.5 py-3"
        onChange={(event) => setText(event.target.value)}
      />
      <div className="mt-2 flex items-center justify-end gap-4">
        <span
          className={`text-sm tabular-nums ${length > LIMITS.about ? "text-error" : "text-muted"}`}
        >
          {length} / {LIMITS.about}
        </span>
        <button type="submit" className="pill" disabled={busy || isSame || length > LIMITS.about}>
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}

const WHO: Record<Audience, string> = {
  all: "Everyone who holds a god",
  followed: "Only those whom you follow",
  nobody: "Nobody",
};

function WhoAnswers() {
  const you = useYou();
  return (
    <div role="radiogroup" aria-label="Who can answer you">
      {AUDIENCES.map((audience) => (
        <label key={audience} className="row min-h-11 cursor-pointer hover:bg-white/3.5">
          <input
            type="radio"
            name="audience"
            className="size-4.5 accent-action"
            checked={you?.audience === audience}
            onChange={() => void attempt(setUp({ audience }))}
          />
          {WHO[audience]}
        </label>
      ))}
      <p className="px-4 pt-1 pb-3 text-sm text-muted">
        For posts that you write from now on. You can choose for each of them, too.
      </p>
    </div>
  );
}

function Blocks() {
  const { data = [] } = useQuery(blocksQuery);
  if (!data.length) return null;
  return (
    <Group title="Whom you blocked">
      <ul>
        {data.map((person) => (
          <li key={person.id} className="row">
            <Face god={person.god} size={42} />
            <b className="min-w-0 flex-1 truncate">{nameOf(person)}</b>
            <button
              type="button"
              className="pill pill-line"
              onClick={() =>
                void attempt(ask(`/me/persona/blocks/${person.id}`, { as: "DELETE" })).then(
                  (done) => done && client.resetQueries(),
                )
              }
            >
              Stop blocking
            </button>
          </li>
        ))}
      </ul>
    </Group>
  );
}

const Never = () => (
  <Question
    title="Never lift the mask here?"
    yes="Leave it on for good"
    onYes={async () => {
      closeSheet();
      await putMaskOn("left");
    }}
  >
    Nothing that people write shows on this browser any more, and there is no button that brings it
    back. You can still connect a wallet. To change your mind, delete the cookies of gaia.cc in the
    settings of your browser.
  </Question>
);

const TakeAllBack = () => (
  <Question
    title="Take everything back?"
    yes="Delete all that I wrote"
    onYes={async () => {
      await ask("/me/persona", { as: "DELETE" });
      say("What you wrote is gone for everyone.");
      await client.resetQueries();
      await look();
    }}
  >
    All of your posts, answers and photos go away for everyone, and so do your laurels, encores,
    bookmarks and followers. This cannot be undone. Your gods and your name are not touched.
  </Question>
);
