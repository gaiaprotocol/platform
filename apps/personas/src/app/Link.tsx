import type { ComponentProps, MouseEvent } from "react";
import { go, pathOf, type Route } from "../lib/route.ts";

/** Whether a click is for the browser, such as one that opens a new tab. */
export const isForBrowser = (event: MouseEvent) =>
  event.defaultPrevented ||
  event.metaKey ||
  event.ctrlKey ||
  event.shiftKey ||
  event.altKey ||
  event.button !== 0;

/** A link to another screen of the app. */
export function Link({ to, onClick, ...rest }: ComponentProps<"a"> & { to: Route }) {
  return (
    <a
      {...rest}
      href={pathOf(to)}
      onClick={(event) => {
        onClick?.(event);
        if (isForBrowser(event)) return;
        event.preventDefault();
        go(to);
      }}
    />
  );
}
