import type { ReactNode } from "react";
import logo from "../assets/logo.svg";

/** What there is to see before anything else is known. It is in the page itself. */
export function Threshold({ children }: { children?: ReactNode }) {
  return (
    <main className="fixed inset-0 grid place-content-center justify-items-center gap-6 p-6 text-center">
      <img
        src={logo.src}
        alt="Personas"
        width="547"
        height="817"
        className="h-24 w-auto animate-breathe"
      />
      {children}
    </main>
  );
}
