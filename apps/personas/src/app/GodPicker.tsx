import type { God } from "@gaiaprotocol/personas";
import { useQuery } from "@tanstack/react-query";
import { ask, reasonOf } from "../lib/api.ts";
import { Face } from "./Gods.tsx";

interface OwnGod extends God {
  thumbnail: string;
}

/** The gods in their wallets. */
const ownGodsQuery = {
  queryKey: ["own-gods"],
  queryFn: async (): Promise<God[]> => {
    const { gods } = await ask<{ gods: OwnGod[] }>("/me/gods");
    return gods.map(({ id, type, gender, parts, thumbnail }) => ({
      id,
      type,
      gender,
      parts,
      image: thumbnail,
    }));
  },
};

export function GodPicker({
  onPick,
  chosen,
}: {
  onPick: (god: God) => void;
  chosen?: number | undefined;
}) {
  const { data: gods, error, isPending } = useQuery(ownGodsQuery);
  if (isPending) return <p className="px-1 py-3 text-muted">Looking for your gods…</p>;
  if (error) return <p className="px-1 py-3 text-muted">{reasonOf(error)}</p>;
  return (
    <div className="grid max-h-80 grid-cols-[repeat(auto-fill,minmax(3.75rem,1fr))] gap-2 overflow-y-auto p-1">
      {gods.map((god) => (
        <button
          key={god.id}
          type="button"
          aria-pressed={god.id === chosen}
          aria-label={`God #${god.id}`}
          className={`grid justify-items-center gap-1 rounded-xl p-1.5 text-xs text-muted hover:bg-white/6 ${
            god.id === chosen ? "bg-action/30 text-fg" : ""
          }`}
          onClick={() => onPick(god)}
        >
          <Face god={god} size={48} />#{god.id}
        </button>
      ))}
    </div>
  );
}
