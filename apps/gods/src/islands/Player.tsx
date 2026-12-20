import { GodPlayer } from "@gaiaprotocol/god-player";
import { type Element, type Gender, skinsOf } from "@gaiaprotocol/gods";
import { useEffect, useRef, useState } from "react";
import { character } from "../lib/characters.ts";

interface Props {
  type: Element;
  gender: Gender;
  parts: Record<string, string>;
  /** Shown until the animation is ready, and instead of it if WebGL is missing. */
  image?: string | undefined;
  label: string;
  className?: string;
}

/** An animated god. Click or tap plays its touch animation. */
export function Player({ type, gender, parts, image, label, className = "" }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const player = useRef<GodPlayer | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  const skins = skinsOf({ type, gender, parts });
  const skinsKey = skins.join("\n");
  const latestSkins = useRef(skins);
  latestSkins.current = skins;

  useEffect(() => {
    let cancelled = false;
    setState("loading");
    character(type, gender).then(
      (loaded) => {
        if (cancelled || !canvas.current) return;
        try {
          player.current = new GodPlayer(canvas.current, loaded, latestSkins.current);
          setState("ready");
        } catch (error) {
          console.error(error);
          setState("failed");
        }
      },
      (error: unknown) => {
        console.error(error);
        if (!cancelled) setState("failed");
      },
    );
    return () => {
      cancelled = true;
      player.current?.dispose();
      player.current = null;
    };
  }, [type, gender]);

  useEffect(() => {
    player.current?.wear(latestSkins.current);
  }, [skinsKey]);

  return (
    <div className={`relative aspect-square overflow-hidden bg-black ${className}`}>
      {image && state !== "ready" && (
        <img src={image} alt="" className="absolute inset-0 size-full object-cover" />
      )}
      <canvas
        ref={canvas}
        role="img"
        aria-label={label}
        className={`absolute inset-0 size-full cursor-pointer transition-opacity duration-500 ${state === "ready" ? "opacity-100" : "opacity-0"}`}
        onClick={() => player.current?.touch()}
      />
      {state === "loading" && (
        <span className="absolute right-3 bottom-3 text-xs text-marble/70">Loading animation…</span>
      )}
    </div>
  );
}
