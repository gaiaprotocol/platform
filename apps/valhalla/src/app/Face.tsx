import type { Room } from "@gaiaprotocol/valhalla";
import emblem from "../assets/emblem.webp";
import hall from "../assets/hall.webp";
import { otherIn } from "../lib/known.ts";
import { useKnown } from "../lib/valhalla.ts";

/** A god in an arch. Its size comes with the class names. */
export function God({
  image,
  className = "h-15 w-[3.125rem]",
  here = false,
  gold = false,
}: {
  image: string | undefined;
  className?: string;
  /** Marks those who have Valhalla in front of them. */
  here?: boolean;
  gold?: boolean;
}) {
  return (
    <span className={`relative block flex-none ${className}`}>
      {image ? (
        <img
          src={image}
          alt=""
          decoding="async"
          draggable={false}
          className={`arch head block size-full ${gold ? "arch-gold" : ""}`}
        />
      ) : (
        <span className="arch block size-full" />
      )}
      {here && (
        <span className="absolute -right-0.75 -bottom-0.75 size-3.25 rounded-full border-[2.5px] border-bg bg-accent" />
      )}
    </span>
  );
}

export function Face({
  person,
  className,
  showHere = false,
}: {
  person: number | undefined;
  className?: string;
  showHere?: boolean;
}) {
  const image = useKnown(({ people }) => people.get(person ?? 0)?.image);
  const here = useKnown((known) => showHere && known.here.has(person ?? 0));
  return <God image={image} here={here} {...(className ? { className } : {})} />;
}

const HALL = `linear-gradient(rgb(200 164 93 / 0.1), rgb(200 164 93 / 0.22)), url(${hall.src})`;

function HallFace({ className }: { className: string }) {
  return (
    <span
      className={`arch relative grid flex-none place-items-center overflow-hidden ${className}`}
      style={{
        background: `${HALL} 50% 62% / 300%`,
        boxShadow: "0 0 0 1px var(--color-accent), 0 0 18px rgb(200 164 93 / 0.25)",
      }}
    >
      <img src={emblem.src} alt="" className="emblem w-2/3" />
    </span>
  );
}

/** The face of a room: the hall itself, the other one, or two of a group. */
export function RoomFace({
  room,
  className = "h-15 w-[3.125rem]",
  showHere = false,
}: {
  room: Room;
  className?: string;
  showHere?: boolean;
}) {
  const me = useKnown((known) => known.me.id);
  if (room.kind === "hall") return <HallFace className={className} />;
  if (room.kind === "direct")
    return <Face person={otherIn(room, me)} className={className} showHere={showHere} />;
  const [first = me, second] = room.people.filter((id) => id !== me);
  return (
    <span className={`relative block flex-none ${className}`}>
      <Face person={first} className="absolute top-0 left-0 h-[68%] w-[68%]" />
      <span className="absolute right-0 bottom-0 h-[68%] w-[68%] rounded-t-full bg-bg p-0 shadow-[0_0_0_3.5px_var(--color-bg)]">
        <Face person={second ?? me} className="size-full" />
      </span>
    </span>
  );
}
