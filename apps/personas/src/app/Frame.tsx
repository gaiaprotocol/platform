import { Menu } from "@base-ui/react/menu";
import {
  ArrowLeft,
  Bell,
  Bookmark,
  Ellipsis,
  Feather,
  House,
  LogOut,
  type LucideIcon,
  Search as Glass,
  Settings,
  UserRound,
  VenetianMask,
  Wallet,
} from "lucide-react";
import { Activity, type ReactNode, useEffect, useLayoutEffect } from "react";
import logo from "../assets/logo.svg";
import { askToComeIn, canSpeak } from "../lib/acts.ts";
import { putMaskOn, signOut, useCovered, useYou } from "../lib/personas.ts";
import { comeBack, goBack, place, type Route, type Tab, useRoute } from "../lib/route.ts";
import { shortNameOf } from "../lib/words.ts";
import { compose } from "./Composer.tsx";
import { Face } from "./Gods.tsx";
import { Link } from "./Link.tsx";
import { Item, Menus } from "./Menus.tsx";
import { loadTheRest, ScreenFor } from "./screens.tsx";

interface Way {
  to: Route;
  icon: LucideIcon;
  name: string;
  /** Only for those who are signed in. */
  own?: true;
}

const HOME: Way = { to: { at: "home" }, icon: House, name: "Home" };
const EXPLORE: Way = { to: { at: "explore" }, icon: Glass, name: "Explore" };
const ALERTS: Way = { to: { at: "alerts" }, icon: Bell, name: "Notifications", own: true };
const BOOKMARKS: Way = { to: { at: "bookmarks" }, icon: Bookmark, name: "Bookmarks", own: true };
const SETTINGS: Way = { to: { at: "settings" }, icon: Settings, name: "Settings" };

const write = () => canSpeak() && compose();

const Alerts = ({ className }: { className: string }) => {
  const count = useYou()?.alerts ?? 0;
  return count ? (
    <em
      className={`absolute h-4.5 min-w-4.5 rounded-full bg-action px-1.25 text-center text-[0.6875rem] leading-4.5 font-bold not-italic tabular-nums ${className}`}
      aria-hidden="true"
    >
      {count > 99 ? "99+" : count}
    </em>
  ) : null;
};

/** What a way is called, for those who do not see the number next to it. */
function useNames() {
  const count = useYou()?.alerts ?? 0;
  return ({ to, name }: Way) => (to.at === "alerts" && count ? `${name}, ${count} new` : name);
}

/** All of the app for whoever is inside: the menu, and the screens that they went through. */
export function Inside() {
  const { here, screens } = place.use((now) => now);
  // Before the browser draws, or people would see the top of the page for a moment.
  useLayoutEffect(comeBack, [here]);
  useEffect(loadTheRest, []);
  return (
    <>
      <div className="mx-auto w-full max-w-[1276px] justify-center rail:grid rail:grid-cols-[72px_minmax(0,1fr)] room:grid-cols-[88px_minmax(0,620px)] side:grid-cols-[88px_minmax(0,1000px)] wide:grid-cols-[276px_1000px]">
        <Rail />
        <div className="min-w-0">
          {screens.map(({ key, route }) =>
            // That one is not in here.
            route.at === "claims" ? null : (
              <Activity key={key} mode={key === here ? "visible" : "hidden"}>
                <ScreenFor route={route} />
              </Activity>
            ),
          )}
        </div>
      </div>
      <Foot />
      <Menus />
    </>
  );
}

function useWays(): Way[] {
  const you = useYou();
  const god = you?.person?.god;
  const own: Way[] = god
    ? [{ to: { at: "god", god: god.id }, icon: UserRound, name: "Profile", own: true }]
    : [];
  return [HOME, EXPLORE, ALERTS, BOOKMARKS, ...own, SETTINGS].filter((way) => you || !way.own);
}

const isAt = (here: Route, to: Route) =>
  here.at === to.at && (here.at !== "god" || (to.at === "god" && here.god === to.god));

/** The menu on the left. */
function Rail() {
  const nameOf = useNames();
  const here = useRoute();
  const ways = useWays();
  const you = useYou();
  return (
    <header className="sticky top-0 flex h-dvh flex-col items-center pr-2 pb-3.5 [scrollbar-width:none] [view-transition-name:rail] *:flex-none max-rail:hidden room:pr-4 wide:items-stretch wide:pr-5 [@media(max-height:600px)]:overflow-y-auto">
      <Link
        to={{ at: "home" }}
        className="group mb-2 grid h-13.25 w-14 place-items-center rounded-full"
        aria-label="Personas"
      >
        <img
          src={logo.src}
          alt=""
          width="547"
          height="817"
          className="h-10.5 w-auto transition-[rotate,scale] duration-500 ease-soft group-hover:scale-108 group-hover:-rotate-6"
        />
      </Link>
      <nav aria-label="Main">
        {ways.map((way) => {
          const { to, icon: Icon, name } = way;
          const isHere = isAt(here, to);
          return (
            <Link
              key={name}
              to={to}
              aria-label={nameOf(way)}
              aria-current={isHere ? "page" : undefined}
              className={`relative flex h-13 w-fit items-center gap-5 rounded-full px-3.25 text-xl tracking-[-0.012em] transition-colors duration-150 hover:bg-white/8 wide:pr-6 wide:pl-3.75 ${
                isHere ? "font-bold" : ""
              }`}
            >
              <Icon
                className={`size-6.5 ${isHere ? "text-accent" : ""}`}
                strokeWidth={isHere ? 2.6 : 1.9}
                aria-hidden="true"
              />
              <span className="max-wide:hidden">{name}</span>
              {to.at === "alerts" && <Alerts className="top-1.75 left-7 wide:left-7.5" />}
            </Link>
          );
        })}
      </nav>
      <button
        type="button"
        className="pill mt-4 h-13 text-[1.0625rem] max-wide:w-13 max-wide:px-0 wide:w-[232px]"
        aria-label={you ? "Post" : "Connect wallet"}
        onClick={you ? write : askToComeIn}
      >
        {you ? (
          <Feather className="size-6" strokeWidth={1.9} aria-hidden="true" />
        ) : (
          <Wallet className="size-6" strokeWidth={1.9} aria-hidden="true" />
        )}
        <span className="max-wide:hidden">{you ? "Post" : "Connect wallet"}</span>
      </button>
      <Me />
    </header>
  );
}

/** Who they are, and the way out. */
function Me() {
  const you = useYou();
  const covered = useCovered();
  const person = you?.person;
  return (
    <Menu.Root>
      <Menu.Trigger
        className="mt-auto flex items-center gap-2.75 rounded-full p-1.5 text-left hover:bg-white/7 wide:py-2.5 wide:pr-3.5 wide:pl-1.75"
        aria-label="Your account"
      >
        {you ? (
          <Face god={person?.god ?? null} size={42} />
        ) : (
          <span className="grid size-10.5 place-items-center rounded-full bg-raised text-accent">
            <VenetianMask className="size-5.5" strokeWidth={1.6} aria-hidden="true" />
          </span>
        )}
        <span className="min-w-0 flex-1 leading-[1.3] max-wide:hidden">
          <b className="block truncate">
            {person ? shortNameOf(person) : you && !you.early ? "Without a god" : "Only reading"}
          </b>
          <small className="block text-sm text-muted">
            {person?.god && person.name !== null ? `God #${person.god.id}` : "Your account"}
          </small>
        </span>
        <Ellipsis className="size-5 max-wide:hidden" strokeWidth={1.9} aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="z-90 outline-hidden" side="top" align="start" sideOffset={8}>
          <Menu.Popup className="float w-64 py-1.5">
            <AccountItems covered={covered} signedIn={Boolean(you)} />
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

function AccountItems({ covered, signedIn }: { covered: boolean; signedIn: boolean }) {
  return (
    <>
      {!covered && (
        <Item icon={VenetianMask} onClick={() => void putMaskOn("on")}>
          Put the mask on again
        </Item>
      )}
      {signedIn ? (
        <Item icon={LogOut} onClick={() => void signOut()}>
          Sign out
        </Item>
      ) : (
        <Item icon={Wallet} onClick={askToComeIn}>
          Connect wallet
        </Item>
      )}
    </>
  );
}

/** The menu along the bottom of a phone. */
function Foot() {
  const nameOf = useNames();
  const here = useRoute();
  const you = useYou();
  const god = you?.person?.god ?? null;
  const ways = [HOME, EXPLORE, ...(you ? [ALERTS, BOOKMARKS] : [])];
  const isWriting = here.at === "post" || here.at === "settings";
  return (
    <>
      <nav
        aria-label="Main"
        className="foot fixed inset-x-0 bottom-0 z-20 grid auto-cols-fr grid-flow-col border-t border-line bg-bg/86 pb-[env(safe-area-inset-bottom)] backdrop-blur-[16px] rail:hidden"
      >
        {ways.map((way) => {
          const { to, icon: Icon, name } = way;
          const isHere = isAt(here, to);
          return (
            <Link
              key={name}
              to={to}
              aria-label={nameOf(way)}
              aria-current={isHere ? "page" : undefined}
              className="relative grid h-13.5 place-items-center"
            >
              <Icon
                className={`size-6.25 ${isHere ? "text-accent" : ""}`}
                strokeWidth={isHere ? 2.6 : 1.9}
                aria-hidden="true"
              />
              {to.at === "alerts" && <Alerts className="top-1.75 left-[52%]" />}
            </Link>
          );
        })}
        {god ? (
          <Link
            to={{ at: "god", god: god.id }}
            aria-label="Profile"
            className="grid h-13.5 place-items-center"
          >
            <Face god={god} size={28} />
          </Link>
        ) : (
          !you && (
            <button
              type="button"
              aria-label="Connect wallet"
              className="grid h-13.5 place-items-center"
              onClick={askToComeIn}
            >
              <Wallet className="size-6.25" strokeWidth={1.9} aria-hidden="true" />
            </button>
          )
        )}
      </nav>
      {god && !isWriting && (
        <button
          type="button"
          aria-label="Post"
          className="fixed right-4 bottom-[calc(4.375rem+env(safe-area-inset-bottom))] z-21 grid size-14.5 place-items-center rounded-full bg-action shadow-[0_10px_28px_rgb(70_18_130/0.65)] active:scale-96 rail:hidden"
          onClick={write}
        >
          <Feather className="size-6" strokeWidth={1.9} aria-hidden="true" />
        </button>
      )}
    </>
  );
}

// What screens are made of

/** A screen, with what stands to the right of it. */
export function Columns({ children, side }: { children: ReactNode; side: ReactNode }) {
  return (
    <div className="side:grid side:grid-cols-[minmax(0,620px)_380px]">
      <main
        tabIndex={-1}
        className="min-h-dvh min-w-0 border-line pb-24 outline-hidden rail:border-x rail:pb-20"
      >
        {children}
      </main>
      {side}
    </div>
  );
}

/** The top of the tabs of the app on a phone. */
export function PhoneTop() {
  const you = useYou();
  const god = you?.person?.god ?? null;
  return (
    <div className="grid h-12.5 grid-cols-[44px_1fr_44px] items-center px-4 rail:hidden">
      {god ? (
        <Link to={{ at: "god", god: god.id }} aria-label="Your page">
          <Face god={god} size={34} />
        </Link>
      ) : (
        <span />
      )}
      <Link to={{ at: "home" }} aria-label="Personas" className="justify-self-center">
        <img src={logo.src} alt="" width="547" height="817" className="h-8.5 w-auto" />
      </Link>
      <Link
        to={{ at: "settings" }}
        aria-label="Settings"
        className="-mr-2.25 grid size-9 place-items-center justify-self-end text-muted"
      >
        <Settings className="size-5.5" strokeWidth={1.9} aria-hidden="true" />
      </Link>
    </div>
  );
}

/** The name of a screen, and the way back from it. */
export function Title({ children, isTab = false }: { children: ReactNode; isTab?: boolean }) {
  return (
    <div className="flex h-13.25 items-center gap-4 px-4">
      {!isTab && (
        <button type="button" className="round -ml-2" aria-label="Back" onClick={goBack}>
          <ArrowLeft className="size-5.25" strokeWidth={1.9} aria-hidden="true" />
        </button>
      )}
      <h1 className="min-w-0 truncate text-xl tracking-[-0.015em]">{children}</h1>
    </div>
  );
}

/** Tabs within a screen, with a line that moves below the one that is open. */
export function Tabs<Name extends string>({
  names,
  open,
  onOpen,
  label,
}: {
  names: readonly (readonly [Name, string])[];
  open: Name;
  onOpen: (name: Name) => void;
  label: string;
}) {
  const at = names.findIndex(([name]) => name === open);
  return (
    <div
      role="tablist"
      aria-label={label}
      className="relative flex after:absolute after:bottom-0 after:h-1 after:w-15 after:-translate-x-1/2 after:rounded-xs after:bg-action after:transition-[left] after:duration-320 after:ease-soft after:[left:var(--at)]"
      style={{ ["--at" as string]: `${((at + 0.5) / names.length) * 100}%` }}
    >
      {names.map(([name, words]) => (
        <button
          key={name}
          type="button"
          role="tab"
          aria-selected={name === open}
          className={`h-11.25 flex-1 whitespace-nowrap transition-colors duration-150 hover:bg-white/5 rail:h-13.25 ${
            name === open ? "font-bold" : "font-medium text-muted"
          }`}
          onClick={() => onOpen(name)}
        >
          {words}
        </button>
      ))}
    </div>
  );
}

export type { Tab };
