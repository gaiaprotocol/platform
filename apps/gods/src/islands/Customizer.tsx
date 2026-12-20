import {
  type Category,
  categoriesOf,
  type Element,
  type Gender,
  type Look,
  type Part,
  partsFor,
} from "@gaiaprotocol/gods";
import { Ban } from "lucide-react";
import { useState } from "react";

const icon = (type: Element, path: string) =>
  `/parts/${type.toLowerCase()}/${path.replace(/\.png$/, ".webp")}`;

/**
 * Keeps every choice wearable: when a part stops fitting because another one
 * changed (some hair only goes with some outfits), the first part that fits takes
 * its place.
 */
export function fitParts(look: Look, original: Record<string, string>): Record<string, string> {
  const parts = { ...look.parts };
  for (const category of categoriesOf(look.type, look.gender)) {
    const value = parts[category.name];
    if (value === undefined || value === original[category.name]) continue;
    const fitting = partsFor(category, { ...look, parts });
    if (!fitting.some((part) => part.name === value)) {
      const first = fitting[0];
      if (first) parts[category.name] = first.name;
      else delete parts[category.name];
    }
  }
  return parts;
}

interface Props {
  type: Element;
  gender: Gender;
  original: Record<string, string>;
  draft: Record<string, string>;
  onChange: (parts: Record<string, string>) => void;
}

/** Tabs of categories, each a grid of the parts that fit. */
export function Customizer({ type, gender, original, draft, onChange }: Props) {
  const categories = categoriesOf(type, gender);
  const [open, setOpen] = useState(categories[0]?.name ?? "");
  const category = categories.find((c) => c.name === open) ?? categories[0];
  if (!category) return null;
  const look: Look = { type, gender, parts: draft };

  const choose = (part: string) =>
    onChange(fitParts({ type, gender, parts: { ...draft, [category.name]: part } }, original));

  return (
    <div>
      <div
        role="tablist"
        aria-label="Part categories"
        className="-mx-1 flex gap-1 overflow-x-auto pb-2"
      >
        {categories.map((c) => (
          <button
            key={c.name}
            type="button"
            role="tab"
            aria-selected={c.name === category.name}
            className={`shrink-0 border-b-2 px-3 py-2 text-sm whitespace-nowrap transition-colors ${
              c.name === category.name
                ? "border-accent text-fg"
                : "border-transparent text-muted hover:text-fg"
            } ${draft[c.name] !== original[c.name] ? "italic" : ""}`}
            onClick={() => setOpen(c.name)}
          >
            {c.name}
            {draft[c.name] !== original[c.name] && <span className="ml-1 text-accent">•</span>}
          </button>
        ))}
      </div>
      <PartGrid
        type={type}
        category={category}
        parts={partsFor(category, look)}
        selected={draft[category.name]}
        original={original[category.name]}
        onChoose={choose}
      />
    </div>
  );
}

function PartGrid({
  type,
  category,
  parts,
  selected,
  original,
  onChoose,
}: {
  type: Element;
  category: Category;
  parts: Part[];
  selected: string | undefined;
  original: string | undefined;
  onChoose: (part: string) => void;
}) {
  // A minted part the catalog no longer lists can still be kept.
  const legacy =
    original !== undefined && !parts.some((part) => part.name === original) ? original : null;
  return (
    <ul
      role="tabpanel"
      aria-label={category.name}
      className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4"
    >
      {legacy && (
        <li>
          <Tile
            label={`${legacy} (current)`}
            selected={selected === legacy}
            onClick={() => onChoose(legacy)}
          >
            <span className="text-xs text-muted">Keep</span>
          </Tile>
        </li>
      )}
      {parts.map((part) => (
        <li key={part.name}>
          <Tile
            label={part.name}
            selected={selected === part.name}
            onClick={() => onChoose(part.name)}
          >
            {part.images?.length ? (
              part.images.map((layer) => (
                <img
                  key={layer.path}
                  src={icon(type, layer.path)}
                  alt=""
                  loading="lazy"
                  className="absolute inset-0 size-full object-contain"
                />
              ))
            ) : (
              <Ban className="size-6 text-muted" aria-hidden="true" />
            )}
          </Tile>
        </li>
      ))}
    </ul>
  );
}

function Tile({
  label,
  selected,
  onClick,
  children,
}: {
  label: string;
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      className={`group block w-full border p-1.5 text-left transition-colors ${
        selected ? "border-accent bg-accent/10" : "border-line hover:border-accent/60"
      }`}
      onClick={onClick}
    >
      <span className="relative flex aspect-square items-center justify-center overflow-hidden bg-black/60">
        {children}
      </span>
      <span className="mt-1.5 block truncate px-0.5 text-xs text-muted group-aria-pressed:text-fg">
        {label}
      </span>
    </button>
  );
}
