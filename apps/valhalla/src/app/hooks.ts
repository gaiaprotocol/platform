import { type MouseEvent, type PointerEvent, useEffect, useRef, useState } from "react";

export function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const look = () => setMatches(media.matches);
    media.addEventListener("change", look);
    look();
    return () => media.removeEventListener("change", look);
  }, [query]);
  return matches;
}

/** Whether there is room for a chat next to the list. */
export const useWide = () => useMedia("(min-width: 900px)");
/** Whether people type with their fingers on the screen. */
export const useTouch = () => useMedia("(pointer: coarse)");

/** The time, for what changes with it. */
export function useMinutes(): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

const HOLD_MS = 420;
/** So far to the left, and letting go answers the message. */
const SWIPE = 56;

/**
 * Browsers can make a click of a held finger too, once it comes up. That would land on whatever the
 * hold has opened under the finger, so it is left out. The next touch counts again.
 */
function skipClick() {
  const over = new AbortController();
  const options = { capture: true, signal: over.signal };
  addEventListener(
    "click",
    (event) => {
      event.preventDefault();
      event.stopPropagation();
    },
    options,
  );
  addEventListener("pointerdown", () => over.abort(), options);
}

/** Holding a message, and pulling it to the left. A mouse has its right button for the first. */
export function useTouches({
  held,
  swiped,
}: {
  held: () => void;
  swiped?: (() => void) | undefined;
}) {
  const touch = useRef<{ x: number; y: number; pulling: boolean }>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const end = (event: PointerEvent<HTMLElement>, finished: boolean) => {
    clearTimeout(timer.current);
    const { current: from } = touch;
    touch.current = undefined;
    if (!from?.pulling) return;
    const { style } = event.currentTarget;
    style.transition = "translate 180ms ease-out";
    style.translate = "";
    if (finished && event.clientX - from.x < -SWIPE) swiped?.();
  };

  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.pointerType === "mouse" || !event.isPrimary) return;
      touch.current = { x: event.clientX, y: event.clientY, pulling: false };
      event.currentTarget.style.transition = "";
      timer.current = setTimeout(() => {
        if (touch.current?.pulling) return;
        touch.current = undefined;
        navigator.vibrate?.(8);
        skipClick();
        held();
      }, HOLD_MS);
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const { current: from } = touch;
      if (!from) return;
      const x = event.clientX - from.x;
      const y = event.clientY - from.y;
      if (Math.hypot(x, y) > 9) clearTimeout(timer.current);
      if (!from.pulling && swiped && x < -14 && Math.abs(x) > Math.abs(y) * 2) {
        from.pulling = true;
        event.currentTarget.setPointerCapture(event.pointerId);
      }
      if (from.pulling)
        event.currentTarget.style.translate = `${Math.max(Math.min(x, 0), -SWIPE * 1.3)}px 0`;
    },
    onPointerUp: (event: PointerEvent<HTMLElement>) => end(event, true),
    onPointerCancel: (event: PointerEvent<HTMLElement>) => end(event, false),
    onContextMenu: (event: MouseEvent) => {
      const { pointerType } = event.nativeEvent as globalThis.PointerEvent;
      // Someone has selected words with the mouse, and wants the menu of the browser for them.
      if (pointerType !== "touch" && getSelection()?.toString()) return;
      event.preventDefault();
      // Android sends this for a held finger too, and that is counted already.
      if (pointerType !== "touch") held();
    },
  };
}
