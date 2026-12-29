import { useInfiniteQuery } from "@tanstack/react-query";
import { useCovered } from "../lib/personas.ts";
import { tagQuery } from "../lib/queries.ts";
import { Columns, Title } from "./Frame.tsx";
import { useTitle } from "./hooks.ts";
import { Empty, Lines } from "./Lines.tsx";
import { Side } from "./Side.tsx";

/** All posts with a #tag. */
export function Tagged({ tag }: { tag: string }) {
  const covered = useCovered();
  const going = useInfiniteQuery(tagQuery(tag));
  useTitle("Tag");
  return (
    <Columns side={<Side />}>
      <div className="bar">
        <Title>#{tag}</Title>
      </div>
      <Lines
        going={going}
        empty={
          <Empty title={covered ? "Tags are not sent to you" : "Nobody has used this tag"}>
            {covered && "People write them, so they are masked like everything else."}
          </Empty>
        }
      />
    </Columns>
  );
}
