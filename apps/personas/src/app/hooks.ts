import { type RefCallback, useCallback, useEffect, useRef, useState } from "react";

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

/** Whether there is a column on the right. What only shows there is not asked for otherwise. */
export const useSide = () => useMedia("(min-width: 1089px)");
/** Whether the menu is along the bottom of the screen. */
export const usePhone = () => useMedia("(max-width: 600px)");

/** Runs whenever something comes near the screen, for lists that go on. */
export function useNear(near: () => void): RefCallback<HTMLElement> {
  const run = useRef(near);
  useEffect(() => {
    run.current = near;
  });
  // Each page of a list has an end of its own, and each of them has to be watched.
  return useCallback((box) => {
    if (!box) return;
    const watch = new IntersectionObserver(([entry]) => entry?.isIntersecting && run.current(), {
      rootMargin: "1200px",
    });
    watch.observe(box);
    return () => watch.disconnect();
  }, []);
}

/** What it says in the tab of the browser. Never with anything that people wrote. */
export function useTitle(title: string) {
  useEffect(() => {
    document.title = title === "" ? "Personas" : `${title} · Personas`;
  }, [title]);
}
