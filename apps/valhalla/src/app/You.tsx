import {
  AtSign,
  Ban,
  Bell,
  BellOff,
  ChevronRight,
  LogOut,
  ScrollText,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Undo2,
} from "lucide-react";
import { useState } from "react";
import { chooseFace } from "../lib/gods.ts";
import { install, isAndroid, isApple } from "../lib/install.ts";
import { push, type Push, turnOffPush, turnOnPush } from "../lib/push.ts";
import { ask, attempt, comeIn, say, signOut, useKnown } from "../lib/valhalla.ts";
import { aboutOf, nameOf } from "../lib/words.ts";
import { Face } from "./Face.tsx";
import { GodPicker } from "./GodPicker.tsx";
import { showInstall } from "./Invites.tsx";
import { closeSheet, confirm, openSheet, Row, SheetText } from "./Sheet.tsx";

const onward = <ChevronRight className="size-5 text-faint" strokeWidth={1.75} aria-hidden="true" />;

/** What someone can set up for themselves. */
export function You() {
  const me = useKnown((known) => known.me);
  const person = useKnown((known) => known.people.get(known.me.id));
  const { installed, prompt } = install.use((now) => now);
  const canInstall = !installed && (Boolean(prompt) || isApple || isAndroid);

  return (
    <div className="scroll min-h-0 flex-1 px-4.5 pb-6">
      <header className="grid justify-items-center pt-[calc(env(safe-area-inset-top)+1.5rem)] pb-6 text-center">
        <button type="button" aria-label="Choose another god" onClick={openFaces}>
          <Face person={me.id} className="h-36 w-30" />
        </button>
        <h1 className="mt-4 text-2xl font-semibold">{nameOf(person)}</h1>
        {person && <p className="mt-1 text-[0.9375rem] text-muted">{aboutOf(person)}</p>}
      </header>
      <div className="grid gap-4">
        <div className="rows">
          {person && person.held > 1 && (
            <Row icon={Sparkles} end={onward} onClick={openFaces}>
              Show another god
            </Row>
          )}
          <a href="https://names.gaia.cc/my/" target="_blank" rel="noopener noreferrer">
            <AtSign className="size-5" strokeWidth={1.75} aria-hidden="true" />
            <span className="flex-1">
              {person?.name ? "Change your .gaia name" : "Get your .gaia name"}
            </span>
            {onward}
          </a>
        </div>
        <div className="rows">
          {!me.covered && <Notifications />}
          {canInstall && (
            <Row icon={Smartphone} end={onward} onClick={showInstall}>
              Put it on your home screen
            </Row>
          )}
          <Row icon={Ban} end={me.blocked.length} onClick={() => openSheet(<Blocked />)}>
            People you blocked
          </Row>
        </div>
        <div className="rows">
          <a href="/rules/">
            <ScrollText className="size-5" strokeWidth={1.75} aria-hidden="true" />
            <span className="flex-1">Terms and house rules</span>
            {onward}
          </a>
          <a href="https://gaiaprotocol.com/privacy" target="_blank" rel="noopener noreferrer">
            <ShieldCheck className="size-5" strokeWidth={1.75} aria-hidden="true" />
            <span className="flex-1">Privacy</span>
            {onward}
          </a>
        </div>
        <div className="rows">
          <Row icon={LogOut} onClick={askToSignOut}>
            Sign out
          </Row>
          <Row icon={Undo2} red onClick={askToErase}>
            Take everything back and leave
          </Row>
        </div>
      </div>
    </div>
  );
}

const openFaces = () => openSheet(<Faces />);

function Faces() {
  const god = useKnown((known) => known.people.get(known.me.id)?.god);
  return (
    <GodPicker
      title="Which god are you?"
      {...(god === undefined ? {} : { current: god })}
      choose={(chosen) => {
        closeSheet();
        if (chosen === god) return;
        // The hall hears of it at the door.
        void attempt(chooseFace(chosen)).then((done) => done && comeIn());
      }}
    />
  );
}

const PUSH_WORDS: Record<Push, string> = {
  impossible: "Not here",
  "install-first": "Home screen first",
  denied: "Not allowed",
  off: "Off",
  on: "On",
};

function Notifications() {
  const { state, busy } = push.use((now) => now);
  const change = () => {
    switch (state) {
      case "on":
        return void turnOffPush();
      case "off":
        return void turnOnPush();
      case "install-first":
        return showInstall();
      default:
        openSheet(
          <SheetText
            title={state === "denied" ? "Your browser blocks them" : "This browser has none"}
          >
            <p>
              {state === "denied"
                ? "Someone told it not to show notifications of Valhalla. You can change that in the settings of your browser or phone, for valhalla.gaia.cc."
                : "It cannot show notifications of apps like this one. Safari, Chrome, Edge and Firefox can."}
            </p>
          </SheetText>,
        );
    }
  };
  return (
    <Row
      icon={state === "on" ? Bell : BellOff}
      end={busy ? "One moment…" : PUSH_WORDS[state]}
      onClick={() => !busy && change()}
    >
      Notifications
    </Row>
  );
}

function Blocked() {
  // Those who are not blocked any more stay on the list until it is closed, to be blocked again.
  const now = useKnown((known) => known.me.blocked);
  const people = useKnown((known) => known.people);
  const [all] = useState(now);
  return (
    <>
      <SheetText title="People you blocked">
        <p>
          {all.length
            ? "You do not see what they write, and they cannot write to you."
            : "Nobody. To block someone, tap their god."}
        </p>
      </SheetText>
      <ul className="pb-2">
        {all.map((id) => (
          <li key={id} className="flex items-center gap-3.5 px-5 py-1.5">
            <Face person={id} className="h-12 w-10" />
            <span className="min-w-0 flex-1 truncate font-semibold">{nameOf(people.get(id))}</span>
            <button
              type="button"
              className="dark-button min-h-10 px-3.5 text-sm"
              onClick={() => void ask("block", { who: id, on: !now.includes(id) })}
            >
              {now.includes(id) ? "Unblock" : "Block"}
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}

const askToSignOut = () =>
  confirm({
    title: "Sign out?",
    body: "Your chats go from this device. They come back when you sign in again, but only what was said in the last 90 days.",
    yes: "Sign out",
    onYes: () => void signOut(),
  });

const askToErase = () =>
  confirm({
    title: "Take everything back and leave?",
    body: "Every message and photo you ever sent goes away for everyone, in all chats, and you leave your groups. Others see that something was taken back.",
    yes: "Go on",
    onYes: () =>
      confirm({
        title: "This cannot be undone",
        body: "Nobody can bring it back, and neither can we.",
        yes: "Take it all back",
        onYes: () =>
          void ask("erase", {}).then((done) => done && say("Everything was taken back.")),
      }),
  });
