import { Component, lazy, type ReactNode, Suspense, useEffect, useRef, useState } from "react";
import { followHistory, go, routeAt } from "../lib/route.ts";
import { keepAppHere } from "../lib/update.ts";
import { app, start, startOver } from "../lib/valhalla.ts";
import { followKeyboard } from "../lib/viewport.ts";
import { Inside } from "./Inside.tsx";
import { SheetHost } from "./Sheet.tsx";
import { Threshold } from "./Threshold.tsx";

const Door = lazy(() => import("./Door.tsx"));

let hasBegun = false;

function begin() {
  if (hasBegun) return;
  hasBegun = true;
  followHistory();
  followKeyboard();
  void keepAppHere();
  void start();
  // Someone tapped a notification while the app was open.
  navigator.serviceWorker?.addEventListener("message", ({ data }: MessageEvent<unknown>) => {
    const { open } = (data ?? {}) as { open?: unknown };
    if (typeof open === "string") go(routeAt(open));
  });
}

export function App() {
  const place = app.use((now) => now.place);
  useEffect(begin, []);
  return (
    <Guard>
      {place === "inside" ? (
        <Inside />
      ) : place === "opening" ? (
        <Opening />
      ) : (
        <Suspense fallback={<Threshold />}>
          <Door />
        </Suspense>
      )}
      <SheetHost />
      <Notice />
    </Guard>
  );
}

function Opening() {
  const [isLate, setLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), 2_500);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Threshold>
      <p role="status" className="mt-6 text-muted">
        {isLate && (navigator.onLine ? "Connecting…" : "There is no connection at the moment.")}
      </p>
    </Threshold>
  );
}

/** Whether something can show over a sheet. On iPhones that is so since iOS 17. */
const CAN_POP = "popover" in (globalThis.HTMLElement?.prototype ?? {});

/** Something to tell the person, for a moment. It shows over everything, sheets included. */
function Notice() {
  const notice = app.use((now) => now.notice);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => app.set({ notice: undefined }), 4_500);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    const { current: shown } = box;
    if (!notice || !shown || !CAN_POP) return;
    // Whatever opened last is on top, so it has to open again each time.
    shown.showPopover();
    return () => {
      if (shown.matches(":popover-open")) shown.hidePopover();
    };
  }, [notice]);
  if (!notice && !CAN_POP) return null;
  return (
    <div
      ref={box}
      popover="manual"
      role="status"
      className="fixed inset-x-4 top-[calc(env(safe-area-inset-top)+0.75rem)] bottom-auto m-auto w-fit max-w-md animate-rise rounded-2xl bg-raised px-4.5 py-3 text-[0.9375rem] text-fg shadow-[inset_0_0_0_1px_rgb(200_164_93/0.35),0_12px_40px_#000c]"
    >
      {notice?.text}
    </div>
  );
}

const FAILED = "valhalla:failed";
/** When it breaks again within this time, opening it again has not helped. */
const SOON = 10 * 60 * 1_000;

/** When the app broke lately. */
function failures(): number[] {
  const all = JSON.parse(sessionStorage.getItem(FAILED) ?? "[]") as number[];
  return all.filter((at) => Date.now() - at < SOON);
}

/** Shows a way on when something in the app breaks. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError = () => ({ failed: true });

  private readonly again = async () => {
    const before = failures();
    sessionStorage.setItem(FAILED, JSON.stringify([...before, Date.now()]));
    if (before.length)
      await startOver(before.length === 1 ? "with what they wrote" : "with nothing");
    location.assign("/");
  };

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Threshold>
        <p className="mt-10 mb-5 text-muted">Something in the app broke.</p>
        <button type="button" className="gold-button" onClick={() => void this.again()}>
          Open it again
        </button>
      </Threshold>
    );
  }
}
