import { PreviewCard } from "@base-ui/react/preview-card";
import type { God, Person } from "@gaiaprotocol/personas";
import { BadgeCheck, VenetianMask } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { type Aim, eyes, portrait, useAlive } from "../lib/living.ts";
import type { Route } from "../lib/route.ts";
import { nameOf } from "../lib/words.ts";
import { Link } from "./Link.tsx";

const RINGS = { Fire: "ring-fire", Water: "ring-water", Stone: "ring-stone" } as const;

interface FaceProps {
  /** Null for someone who holds no god any more. */
  god: God | null;
  /** In pixels. */
  size?: number;
  className?: string;
  /** It only shows its picture. */
  asleep?: boolean;
}

/** The face of someone: a living god in a ring of light. It puts its mask on when touched. */
export function Face({ god, size = 44, className = "", asleep = false }: FaceProps) {
  const style = { "--s": `${size}px` } as CSSProperties;
  return god ? (
    <LivingFace god={god} style={style} className={className} asleep={asleep} />
  ) : (
    <span className={`face ring-nobody ${className}`} style={style}>
      <span>
        <VenetianMask
          className="absolute inset-0 m-auto size-3/5 text-accent/75"
          strokeWidth={1.4}
          aria-hidden="true"
        />
      </span>
    </span>
  );
}

interface LivingFaceProps {
  god: God;
  style: CSSProperties;
  className: string;
  asleep: boolean;
}

function LivingFace({ god, style, className, asleep }: LivingFaceProps) {
  const { canvas, face } = useAlive(god, portrait, { asleep });
  return (
    <span
      className={`face ${RINGS[god.type]} ${className}`}
      style={style}
      onPointerEnter={() => face.current?.wear(true)}
      onPointerLeave={() => face.current?.wear(false)}
    >
      <span>
        <img src={god.image} alt="" decoding="async" />
        <canvas ref={canvas} aria-hidden="true" />
      </span>
    </span>
  );
}

/** What opens over a face or a name. See `Cards`. */
export const cards = PreviewCard.createHandle<Person>();

export const pageOf = ({ god }: Pick<Person, "god">): Route | undefined =>
  god ? { at: "god", god: god.id } : undefined;

/** The way to someone's page, around their face or their name. */
export function PersonLink({
  person,
  children,
  ...rest
}: {
  person: Person;
  children: ReactNode;
  className?: string;
  tabIndex?: number;
  "aria-hidden"?: true;
}) {
  const to = pageOf(person);
  if (!to) return <span className={rest.className}>{children}</span>;
  return (
    <PreviewCard.Trigger
      handle={cards}
      payload={person}
      delay={420}
      closeDelay={160}
      render={<Link to={to} {...rest} />}
    >
      {children}
    </PreviewCard.Trigger>
  );
}

/** Next to a name that leads to the same place, so only one of them is for the keyboard. */
export const FaceLink = ({ person, ...rest }: { person: Person } & Omit<FaceProps, "god">) => (
  <PersonLink person={person} tabIndex={-1} aria-hidden={true} className="block self-start">
    <Face god={person.god} {...rest} />
  </PersonLink>
);

export function Name({ person }: { person: Person }) {
  return (
    <>
      <b className="truncate">
        {person.name === null ? (
          nameOf(person)
        ) : (
          <>
            {person.name}
            <span className="font-normal text-muted">.gaia</span>
          </>
        )}
      </b>
      {person.official && (
        <BadgeCheck
          className="size-4.5 flex-none text-accent"
          strokeWidth={2.2}
          aria-label="An account of Gaia"
        />
      )}
    </>
  );
}

const WIDE = eyes(640, 0.5, 0.36);
const WAITING = eyes(860, 0.5, 0.32);

/**
 * The eyes of a god over the whole width of something, behind half a mask that comes off while
 * someone points at it. The god notices when it is touched.
 */
export function Eyes({
  god,
  aim = WIDE,
  className = "",
  masked = true,
  children,
}: {
  god: God;
  aim?: Aim;
  className?: string;
  masked?: boolean;
  children?: ReactNode;
}) {
  const { canvas, face, isDrawn } = useAlive(god, aim, { masked, still: true });
  return (
    <div
      className={`stage ${className}`}
      onPointerEnter={() => face.current?.wear(!masked)}
      onPointerLeave={() => face.current?.wear(masked)}
      onClick={() => face.current?.touch()}
    >
      <canvas
        ref={canvas}
        role="img"
        aria-label={`God #${god.id}`}
        data-drawn={isDrawn || undefined}
      />
      {children}
    </div>
  );
}

/** What stands on a page as long as there is nothing else on it: a god, and why. */
export function QuietStage({
  god,
  title,
  why,
  className = "",
  children,
}: {
  god: God;
  title: string;
  why: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <Eyes god={god} aim={WAITING} className={`stage-whole ${className}`}>
      <div className="shade" />
      <div className="absolute inset-x-6 bottom-[max(2rem,9%)] z-2 text-center text-balance">
        <p className="font-display text-[2.125rem] leading-[1.1] font-semibold rail:text-[2.75rem]">
          {title}
        </p>
        <p className="mt-3 text-white/72 rail:text-[1.0625rem]">{why}</p>
        {children}
      </div>
    </Eyes>
  );
}
