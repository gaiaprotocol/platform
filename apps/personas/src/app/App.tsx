import { QueryClientProvider } from "@tanstack/react-query";
import { Activity, lazy, Suspense, useEffect, useRef } from "react";
import { useDoor } from "../lib/acts.ts";
import { app, begin, look, type Place, say } from "../lib/personas.ts";
import { client } from "../lib/queries.ts";
import { followHistory, pathOf, useRoute } from "../lib/route.ts";
import { Claims } from "./Claims.tsx";
import { Fence } from "./Fence.tsx";
import { Inside } from "./Frame.tsx";
import { Front } from "./Front.tsx";
import { Viewer } from "./Media.tsx";
import { SheetHost } from "./Sheet.tsx";
import { Threshold } from "./Threshold.tsx";

const Wallets = lazy(() => import("./Wallets.tsx"));

let hasBegun = false;
function start() {
  if (hasBegun) return;
  hasBegun = true;
  followHistory();
  begin();
}

export function App() {
  useEffect(start, []);
  return (
    <QueryClientProvider client={client}>
      <Fence instead={<Broken />}>
        <Shown />
        <SheetHost />
        <Viewer />
        <Door />
        <Notice />
      </Fence>
    </QueryClientProvider>
  );
}

const Broken = () => (
  <Threshold>
    <p className="text-muted">Something in the app broke.</p>
    <button type="button" className="pill" onClick={() => location.assign("/")}>
      Open it again
    </button>
  </Threshold>
);

function Shown() {
  const place = app.use((now) => now.place);
  const life = app.use((now) => now.life);
  const route = useRoute();
  // Someone whose rights are hurt does not have to lift the mask.
  const isClaim = route.at === "claims";
  return (
    <>
      {place === "inside" && (
        // Whoever comes back from there finds everything where it was.
        <Activity mode={isClaim ? "hidden" : "visible"}>
          <Inside key={life} />
        </Activity>
      )}
      {isClaim ? (
        <Claims key={pathOf(route)} code={route.code} post={route.post} />
      ) : (
        <Outside place={place} />
      )}
    </>
  );
}

function Outside({ place }: { place: Place }) {
  switch (place) {
    case "inside":
      return null;
    case "front":
      return <Front />;
    case "away":
      return (
        <Threshold>
          <p className="max-w-80 text-muted">
            {navigator.onLine
              ? "Personas does not answer at the moment. We keep trying."
              : "There is no connection at the moment."}
          </p>
          <button type="button" className="pill pill-line" onClick={() => void look()}>
            Try again
          </button>
        </Threshold>
      );
    default:
      return <Threshold />;
  }
}

function Door() {
  const { asked } = useDoor();
  return asked ? (
    <Fence
      key={asked}
      instead={null}
      onBreak={() => say("That did not load. Open the page again.")}
    >
      <Suspense>
        <Wallets />
      </Suspense>
    </Fence>
  ) : null;
}

/** Whether something can show over a dialog. On iPhones that is so since iOS 17. */
const CAN_POP = "popover" in (globalThis.HTMLElement?.prototype ?? {});

/** Something to tell the person, for a moment. It shows over everything, dialogs included. */
function Notice() {
  const notice = app.use((now) => now.notice);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => app.set({ notice: undefined }), 4_000);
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
      className="visible fixed inset-x-4 top-auto bottom-[calc(5rem+env(safe-area-inset-bottom))] z-95 m-auto w-fit max-w-md animate-rise rounded-full bg-action px-5 py-2.75 text-center font-semibold text-white shadow-[0_12px_40px_#000c] rail:bottom-8"
    >
      {notice?.text}
    </div>
  );
}
