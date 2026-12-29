import { useInfiniteQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useCovered } from "../lib/personas.ts";
import { tagQuery } from "../lib/queries.ts";
import { go } from "../lib/route.ts";
import { Columns, Title } from "./Frame.tsx";
import { useTitle } from "./hooks.ts";
import { Empty, Lines } from "./Lines.tsx";
import { Side } from "./Side.tsx";

/** All posts with a #tag. */
export function Tagged({ tag }: { tag: string }) {
  const covered = useCovered();
  const going = useInfiniteQuery({ ...tagQuery(tag), enabled: !covered });
  useTitle("Tag");
  // Someone wrote it, so it does not even stay in the address.
  useEffect(() => {
    if (covered) go({ at: "home" }, "replace");
  }, [covered]);
  if (covered) return null;
  return (
    <Columns side={<Side />}>
      <div className="bar">
        <Title>#{tag}</Title>
      </div>
      <Lines going={going} empty={<Empty title="Nobody has used this tag" />} />
    </Columns>
  );
}
