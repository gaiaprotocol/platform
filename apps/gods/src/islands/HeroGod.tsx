import type { God } from "../lib/api.ts";
import { Player } from "./Player.tsx";

/** The animated god at the top of the home page. */
export default function HeroGod({ god }: { god: God }) {
  return (
    <Player
      type={god.type}
      gender={god.gender}
      parts={god.parts}
      image={god.thumbnail}
      label={`God #${god.id}, a Fire god, animated. Click to make it react.`}
      className="rounded-full border border-fire/40"
    />
  );
}
