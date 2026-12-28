import { useEffect, useReducer, useState } from "react";
import { app } from "../lib/valhalla.ts";

/** What was shown since the app was opened. The browser has it at hand, so nobody waits for it. */
const shown = new Set<string>();

/** A picture from our servers. A light moves over its place until it is there. */
export function RemoteImage({
  address,
  isAsking = false,
  className,
  fit,
}: {
  address: string | undefined;
  /** The address itself is still on its way. */
  isAsking?: boolean;
  /** For the place of the picture, which has to be positioned. */
  className: string;
  /** For the picture in it. */
  fit: string;
}) {
  const on = app.use((now) => now.on);
  const [lost, setLost] = useState<string>();
  const [, look] = useReducer((times: number) => times + 1, 0);
  // What did not come may come with the next connection.
  useEffect(() => setLost(undefined), [on]);

  const isShown = address !== undefined && shown.has(address);
  const isComing = address === undefined ? isAsking : !isShown && address !== lost;
  return (
    <span className={`block overflow-hidden ${isComing ? "loading" : ""} ${className}`}>
      {address !== undefined && address !== lost && (
        <img
          key={address}
          src={address}
          alt=""
          decoding="async"
          draggable={false}
          onLoad={() => {
            shown.add(address);
            look();
          }}
          onError={() => setLost(address)}
          className={`block size-full transition-opacity duration-300 ${fit} ${isShown ? "" : "opacity-0"}`}
        />
      )}
    </span>
  );
}
