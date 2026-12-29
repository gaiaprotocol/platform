import { lazy, Suspense } from "react";
import type { Route } from "../lib/route.ts";
import { Waiting } from "./Lines.tsx";
import { Home } from "./Home.tsx";

// Most people come for the timeline. The rest of the app loads when they go there.
const Around = lazy(() => import("./Around.tsx"));

export function ScreenFor({ route }: { route: Route }) {
  if (route.at === "home") return <Home />;
  return (
    <Suspense
      fallback={
        <main className="min-h-dvh max-w-[620px] border-line pt-13.25 rail:border-x">
          <Waiting />
        </main>
      }
    >
      <Around route={route} />
    </Suspense>
  );
}
