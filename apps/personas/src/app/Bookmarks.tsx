import { useInfiniteQuery } from "@tanstack/react-query";
import { useYou } from "../lib/personas.ts";
import { bookmarksQuery } from "../lib/queries.ts";
import { Columns, PhoneTop, Title } from "./Frame.tsx";
import { useTitle } from "./hooks.ts";
import { Empty, Lines } from "./Lines.tsx";
import { Side } from "./Side.tsx";
import { SignInFirst } from "./SignInFirst.tsx";

export function Bookmarks() {
  const you = useYou();
  useTitle("Bookmarks");
  return (
    <Columns side={<Side />}>
      <div className="bar">
        <PhoneTop />
        <Title isTab>Bookmarks</Title>
      </div>
      {you ? <Kept /> : <SignInFirst />}
    </Columns>
  );
}

function Kept() {
  const going = useInfiniteQuery(bookmarksQuery);
  return (
    <Lines
      going={going}
      empty={
        <Empty title="Nothing kept so far">
          Bookmark a post to find it here. Nobody else sees what you keep.
        </Empty>
      }
    />
  );
}
