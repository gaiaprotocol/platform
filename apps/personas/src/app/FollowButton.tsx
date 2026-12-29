import type { Person, Profile } from "@gaiaprotocol/personas";
import { useState } from "react";
import { follow } from "../lib/acts.ts";
import { useFollows } from "../lib/follows.ts";
import { useYou } from "../lib/personas.ts";
import { shortNameOf } from "../lib/words.ts";

/** Follows someone, or stops. It is not there for themselves. */
export function FollowButton({
  person,
  profile,
  className = "",
}: {
  person: Person;
  /** When nobody knows whether you follow them, it says that you do not. */
  profile?: Profile | undefined;
  className?: string;
}) {
  const you = useYou();
  const known = useFollows(person.god?.id);
  const [isOver, setOver] = useState(false);
  const follows = known ?? profile?.yours.follows ?? false;
  if (!person.god || profile?.isYou || you?.person?.god?.id === person.god.id) return null;
  if (profile && profile.person.id === 0) return null;
  return (
    <button
      type="button"
      className={`pill ${follows ? "pill-line" : "pill-white"} ${className}`}
      aria-label={`${follows ? "Unfollow" : "Follow"} ${shortNameOf(person)}`}
      onPointerEnter={() => setOver(true)}
      onPointerLeave={() => setOver(false)}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setOver(false);
        follow(person, !follows);
      }}
    >
      {follows ? (isOver ? "Unfollow" : "Following") : "Follow"}
    </button>
  );
}
