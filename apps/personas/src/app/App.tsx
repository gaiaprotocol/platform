import { QueryClientProvider } from "@tanstack/react-query";
import { Component, lazy, type ReactNode, Suspense, useEffect, useRef } from "react";
import { useDoor } from "../lib/acts.ts";
import { app, begin, look } from "../lib/personas.ts";
import { client } from "../lib/queries.ts";
import { followHistory, useRoute } from "../lib/route.ts";
import { Claims } from "./Claims.tsx";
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
      <Guard>
        <Shown />
        <SheetHost />
        <Viewer />
        <Door />
        <Notice />
      </Guard>
    </QueryClientProvider>
  );
}

function Shown() {
  const place = app.use((now) => now.place);
  const life = app.use((now) => now.life);
  const route = useRoute();
  // Someone whose rights are hurt does not have to lift the mask.
  if (route.at === "claims") return <Claims key={route.code} code={route.code} />;
  switch (place) {
    case "inside":
      return <Inside key={life} />;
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
    <Suspense>
      <Wallets />
    </Suspense>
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
      className="fixed inset-x-4 top-auto bottom-[calc(5rem+env(safe-area-inset-bottom))] z-95 m-auto w-fit max-w-md animate-rise rounded-full bg-action px-5 py-2.75 text-center font-semibold text-white shadow-[0_12px_40px_#000c] rail:bottom-8"
    >
      {notice?.text}
    </div>
  );
}

/** Shows a way on when something in the app breaks. */
class Guard extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError = () => ({ failed: true });

  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Threshold>
        <p className="text-muted">Something in the app broke.</p>
        <button type="button" className="pill" onClick={() => location.assign("/")}>
          Open it again
        </button>
      </Threshold>
    );
  }
}
