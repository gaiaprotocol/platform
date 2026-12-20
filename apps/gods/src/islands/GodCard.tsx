import type { GodSummary } from "../lib/api.ts";
import { ElementMark } from "./ElementMark.tsx";

export function GodCard({ god, badge }: { god: GodSummary; badge?: string | undefined }) {
  return (
    <a
      href={`/god/${god.id}`}
      className="group block border border-line bg-surface p-2 transition-colors hover:border-accent/70"
    >
      <div className="relative aspect-square overflow-hidden bg-black">
        <img
          src={god.thumbnail}
          alt={`God #${god.id}, ${god.type} ${god.gender}`}
          width={400}
          height={400}
          loading="lazy"
          decoding="async"
          className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
        {badge && (
          <span className="absolute top-2 left-2 bg-obsidian/85 px-2 py-0.5 text-xs text-accent">
            {badge}
          </span>
        )}
      </div>
      <div className="flex items-center justify-between gap-2 px-1 pt-2.5 pb-1">
        <span className="font-display text-[0.9375rem] tracking-wide">God #{god.id}</span>
        <span className="flex items-center gap-1 text-xs text-muted">
          <ElementMark type={god.type} className="size-3.5" />
          {god.gender}
        </span>
      </div>
    </a>
  );
}
