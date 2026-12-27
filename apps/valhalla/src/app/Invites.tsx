import { Bell, Smartphone, X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { install, installNow, isAndroid, isApple } from "../lib/install.ts";
import { push, turnOnPush } from "../lib/push.ts";
import { useKnown } from "../lib/valhalla.ts";
import { openSheet, SheetText } from "./Sheet.tsx";

const LATER = "valhalla:later";

/** What someone put off. It says nothing about them, so it may stay in the browser. */
const isLater = (what: string) => localStorage.getItem(`${LATER}:${what}`) !== null;

/** Offers what makes this an app like any other: a place on the home screen, and notifications. */
export function Invites() {
  const covered = useKnown((known) => known.me.covered);
  const { installed, prompt } = install.use((now) => now);
  const { state, busy } = push.use((now) => now);
  const [, look] = useState(0);
  const later = (what: string) => {
    localStorage.setItem(`${LATER}:${what}`, "1");
    look((n) => n + 1);
  };

  const canInstall = !installed && (Boolean(prompt) || isApple || isAndroid);
  if (canInstall && !isLater("install"))
    return (
      <Invite
        icon={<Smartphone className="size-6" strokeWidth={1.75} aria-hidden="true" />}
        title="Put Valhalla on your home screen"
        body={
          isApple
            ? "It opens like any other app, and your iPhone can tell you when someone writes."
            : "It opens like any other app."
        }
        action="Show me how"
        onAction={showInstall}
        onLater={() => later("install")}
      />
    );
  if (!covered && state === "off" && !isLater("push"))
    return (
      <Invite
        icon={<Bell className="size-6" strokeWidth={1.75} aria-hidden="true" />}
        title="Hear when someone writes to you"
        body="Notifications say who wrote, never what."
        action="Turn on"
        busy={busy}
        onAction={() => void turnOnPush()}
        onLater={() => later("push")}
      />
    );
  return null;
}

function Invite({
  icon,
  title,
  body,
  action,
  busy = false,
  onAction,
  onLater,
}: {
  icon: ReactNode;
  title: string;
  body: string;
  action: string;
  busy?: boolean;
  onAction: () => void;
  onLater: () => void;
}) {
  return (
    <section className="mx-3.5 my-3 grid grid-cols-[1.5rem_1fr_auto] gap-x-3 rounded-[14px] bg-surface py-3.25 pr-1.5 pl-3.75 shadow-[inset_0_0_0_1px_rgb(200_164_93/0.28)]">
      <span className="pt-0.5 text-accent">{icon}</span>
      <div>
        <h2 className="text-[0.96875rem] font-semibold">{title}</h2>
        <p className="mt-0.5 text-sm text-muted">{body}</p>
        <button
          type="button"
          disabled={busy}
          onClick={onAction}
          className="-ml-2 px-2 pt-2 pb-1 text-[0.9375rem] font-semibold text-accent disabled:opacity-50"
        >
          {action}
        </button>
      </div>
      <button
        type="button"
        aria-label="Not now"
        onClick={onLater}
        className="grid size-9 place-items-center text-faint"
      >
        <X className="size-5" strokeWidth={1.75} aria-hidden="true" />
      </button>
    </section>
  );
}

/** Installs the app where the browser can do it, and says how where only the person can. */
export function showInstall() {
  if (install.get().prompt) return void installNow();
  const steps = isApple
    ? [
        "Open valhalla.gaia.cc in Safari.",
        "Tap the share button, the square with an arrow that points up.",
        "Choose “Add to Home Screen”, then “Add”.",
        "Open Valhalla from there and sign in once more. iPhones keep apps apart from the browser.",
      ]
    : [
        "Open valhalla.gaia.cc in Chrome.",
        "Open its menu, the three dots.",
        "Choose “Add to home screen” or “Install app”.",
      ];
  openSheet(
    <SheetText title="Put Valhalla on your home screen">
      <ol className="ml-5 grid list-decimal gap-2 pb-3 marker:text-accent">
        {steps.map((step) => (
          <li key={step} className="pl-1">
            {step}
          </li>
        ))}
      </ol>
    </SheetText>,
  );
}
