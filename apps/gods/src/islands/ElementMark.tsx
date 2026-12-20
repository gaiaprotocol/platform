import type { Element } from "@gaiaprotocol/gods";
import { Droplet, Flame, Mountain } from "lucide-react";

const marks = {
  Fire: { Icon: Flame, color: "text-fire" },
  Water: { Icon: Droplet, color: "text-water" },
  Stone: { Icon: Mountain, color: "text-stone" },
} as const;

export function ElementMark({ type, className = "size-4" }: { type: Element; className?: string }) {
  const { Icon, color } = marks[type];
  return <Icon className={`${className} ${color}`} aria-hidden="true" />;
}
