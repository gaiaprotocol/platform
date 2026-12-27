import type { ReactNode } from "react";
import emblem from "../assets/emblem.webp";
import hall from "../assets/hall.webp";

/** The way into the hall. The page itself shows it too, until the app has loaded. */
export function Threshold({ children }: { children?: ReactNode }) {
  return (
    <div className="app">
      <div
        aria-hidden="true"
        className="absolute inset-0"
        style={{
          background: `linear-gradient(rgb(11 10 8 / 0.1), transparent 30%, rgb(11 10 8 / 0.5) 62%, var(--color-bg) 82%), url(${hall.src}) 50% 0 / cover no-repeat`,
        }}
      />
      <div className="scroll relative h-full">
        <main className="mx-auto flex min-h-full max-w-104 flex-col px-5.5 pt-[calc(env(safe-area-inset-top)+clamp(1rem,7.5dvh,5rem))] pb-[max(1.5rem,calc(env(safe-area-inset-bottom)+0.75rem))] text-center">
          <img src={emblem.src} alt="" className="emblem mx-auto w-23" />
          <h1 className="mt-2 pl-[0.14em] font-display text-[min(1.9375rem,12vw)] font-medium tracking-[0.14em]">
            VALHALLA
          </h1>
          {children}
        </main>
      </div>
    </div>
  );
}
