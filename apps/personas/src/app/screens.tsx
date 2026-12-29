import { lazy, Suspense } from "react";
import { say } from "../lib/personas.ts";
import type { Route } from "../lib/route.ts";
import { Fence } from "./Fence.tsx";
import { Home } from "./Home.tsx";
import { Waiting } from "./Lines.tsx";

// Most people come for the timeline, so the rest of the app loads after it.
const load = () => import("./Around.tsx");
const Around = lazy(load);

/** Gets the rest of the app before anyone needs it, so that it is there without a connection. */
export function loadTheRest() {
  // What does not come now is asked for when someone goes there.
  const get = () => void load().catch(() => undefined);
  if ("requestIdleCallback" in globalThis) requestIdleCallback(get, { timeout: 4_000 });
  else setTimeout(get, 2_000);
}

const FRAME = "min-h-dvh outline-hidden max-w-[620px] border-line pt-13.25 rail:border-x";

/**
 * After we put a new version of the app online, the files of the one before are gone. The page has
 * to come anew then, at the same address.
 */
const again = () =>
  navigator.onLine ? location.reload() : say("There is no connection at the moment.");

const NotThere = () => (
  <main
    tabIndex={-1}
    className={`${FRAME} grid content-start justify-items-center gap-4 px-6 text-center`}
  >
    <p className="pt-14 text-muted">This part of Personas did not load.</p>
    <button type="button" className="pill pill-line" onClick={again}>
      Try again
    </button>
  </main>
);

export function ScreenFor({ route }: { route: Route }) {
  if (route.at === "home") return <Home />;
  return (
    <Fence instead={<NotThere />}>
      <Suspense
        fallback={
          <main className={FRAME}>
            <Waiting />
          </main>
        }
      >
        <Around route={route} />
      </Suspense>
    </Fence>
  );
}
