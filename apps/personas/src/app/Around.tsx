import { useLayoutEffect } from "react";
import { keepFocus, type Route } from "../lib/route.ts";
import { Alerts } from "./Alerts.tsx";
import { Bookmarks } from "./Bookmarks.tsx";
import { Explore } from "./Explore.tsx";
import { Columns, Title } from "./Frame.tsx";
import { Link } from "./Link.tsx";
import { Empty } from "./Lines.tsx";
import { Named } from "./Named.tsx";
import { Circle, ProfilePage } from "./Profile.tsx";
import { Settings } from "./Settings.tsx";
import { Side } from "./Side.tsx";
import { Tagged } from "./Tagged.tsx";
import { Talk } from "./Talk.tsx";

/** Every screen but the timeline. */
export default function Around({ route }: { route: Route }) {
  // This may have taken a while to load.
  useLayoutEffect(() => keepFocus(), []);
  switch (route.at) {
    case "post":
      return <Talk code={route.code} />;
    case "god":
      return route.circle ? (
        <Circle god={route.god} circle={route.circle} />
      ) : (
        <ProfilePage god={route.god} />
      );
    case "name":
      return <Named name={route.name} />;
    case "tag":
      return <Tagged tag={route.tag} />;
    case "explore":
      return <Explore />;
    case "alerts":
      return <Alerts />;
    case "bookmarks":
      return <Bookmarks />;
    case "settings":
      return <Settings />;
    default:
      return (
        <Columns side={<Side />}>
          <Title>Nothing here</Title>
          <Empty title="There is nothing at this address">
            <Link to={{ at: "home" }} className="font-semibold text-accent hover:underline">
              To the timeline
            </Link>
          </Empty>
        </Columns>
      );
  }
}
