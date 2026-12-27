import { CircleUserRound, MessageCircle, UsersRound } from "lucide-react";
import { type ReactNode, useEffect, useRef } from "react";
import emblem from "../assets/emblem.webp";
import { unreadInAll } from "../lib/known.ts";
import { lookAtPush } from "../lib/push.ts";
import { goToTab, isTab, type Route, screen, type Tab } from "../lib/route.ts";
import { app, useKnown } from "../lib/valhalla.ts";
import { About } from "./About.tsx";
import { Chat, FirstChat } from "./Chat.tsx";
import { Chats } from "./Chats.tsx";
import { Gods } from "./Gods.tsx";
import { useWide } from "./hooks.ts";
import { Count } from "./Messages.tsx";
import { NewChat } from "./NewChat.tsx";
import { Profile } from "./Profile.tsx";
import { You } from "./You.tsx";

/**
 * The app for those who have a seat: three tabs, and what was opened from them. On a phone that
 * lies over the tabs, and on a wide screen it stands next to them.
 */
export function Inside() {
  const { here, tab, chat } = screen.use((now) => now);
  const isWide = useWide();
  usePush();
  const opened = !isTab(here);
  const isUnder = opened && !isWide;
  return (
    <div className="app wide:grid wide:grid-cols-[23.75rem_1fr]">
      <div
        inert={isUnder}
        className={`flex h-full min-h-0 flex-col wide:border-r wide:border-line ${isUnder ? "invisible" : ""}`}
      >
        {/* It stays, so that it is where it was when someone comes back to it. */}
        <div className={tab === "chats" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
          <Chats />
        </div>
        {tab === "gods" && <Gods />}
        {tab === "you" && <You />}
        <Tabs />
      </div>
      <main className={opened ? "absolute inset-0 wide:relative" : "relative hidden wide:block"}>
        {!opened && <Nothing />}
        {chat && (
          <Layer key={keyOf(chat)} under={here !== chat}>
            {chat.at === "chat" ? <Chat id={chat.room} /> : <FirstChat id={chat.person} />}
          </Layer>
        )}
        {opened && here !== chat && <Layer key={keyOf(here)}>{show(here)}</Layer>}
      </main>
    </div>
  );
}

const keyOf = (route: Route) => JSON.stringify(route);

function show(route: Route): ReactNode {
  switch (route.at) {
    case "new":
      return <NewChat />;
    case "person":
      return <Profile id={route.person} />;
    case "about":
      return <About id={route.room} />;
    default:
      return null;
  }
}

/** One screen that was opened, over the ones before it. */
function Layer({ under = false, children }: { under?: boolean; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const { current: layer } = box;
    // Whoever uses a keyboard goes on from here.
    if (!under && !layer?.contains(document.activeElement)) layer?.focus({ preventScroll: true });
  }, [under]);
  return (
    <div
      ref={box}
      tabIndex={-1}
      inert={under}
      className={`absolute inset-0 bg-bg outline-none ${under ? "invisible" : ""}`}
    >
      {children}
    </div>
  );
}

function Nothing() {
  return (
    <div className="grid h-full place-content-center justify-items-center gap-4 text-faint">
      <img src={emblem.src} alt="" className="emblem w-28 opacity-60" />
      <p>Choose a chat to read it here.</p>
    </div>
  );
}

const TABS = [
  { name: "chats", label: "Chats", Icon: MessageCircle },
  { name: "gods", label: "Gods", Icon: UsersRound },
  { name: "you", label: "You", Icon: CircleUserRound },
] as const satisfies { name: Tab; label: string; Icon: unknown }[];

function Tabs() {
  const tab = screen.use((now) => now.tab);
  const unread = useKnown(unreadInAll);
  return (
    <nav
      aria-label="Valhalla"
      className="grid flex-none grid-cols-3 border-t border-line bg-bar pb-[max(0.375rem,env(safe-area-inset-bottom))] text-[0.6875rem] font-medium text-faint in-data-keyboard:hidden"
    >
      {TABS.map(({ name, label, Icon }) => (
        <button
          key={name}
          type="button"
          aria-current={name === tab ? "page" : undefined}
          onClick={() => goToTab(name)}
          className="relative grid justify-items-center gap-1 pt-2.5 pb-1.5 aria-[current]:text-accent aria-[current]:before:absolute aria-[current]:before:-top-px aria-[current]:before:h-0.5 aria-[current]:before:w-11 aria-[current]:before:bg-accent"
        >
          <Icon className="size-6" strokeWidth={1.75} aria-hidden="true" />
          {label}
          {name === "chats" && unread > 0 && (
            <Count number={unread} className="absolute top-1 left-[calc(50%+0.375rem)] scale-85" />
          )}
        </button>
      ))}
    </nav>
  );
}

let hasLooked = false;

/** Tells the hall where this phone can be reached, once each time the app is opened. */
function usePush() {
  const on = app.use((now) => now.on);
  const covered = useKnown((known) => known.me.covered);
  useEffect(() => {
    if (!on || covered || hasLooked) return;
    hasLooked = true;
    void lookAtPush();
  }, [on, covered]);
}
