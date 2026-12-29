import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { useCovered } from "../lib/personas.ts";
import { findQuery } from "../lib/queries.ts";
import { go } from "../lib/route.ts";
import { Columns, Title } from "./Frame.tsx";
import { useTitle } from "./hooks.ts";
import { Empty, Trouble, Waiting } from "./Lines.tsx";
import { Side } from "./Side.tsx";

/** Leads from a name to the page of whoever has it. */
export function Named({ name }: { name: string }) {
  const covered = useCovered();
  const { data, error, refetch } = useQuery({ ...findQuery(name), enabled: !covered });
  const wanted = name.normalize("NFC").toLowerCase();
  const god = data?.find((person) => person.name === wanted)?.god?.id;
  useTitle("");
  useEffect(() => {
    if (god !== undefined) go({ at: "god", god }, "replace");
    // It is a word of someone else, so it does not even stay in the address.
    else if (covered) go({ at: "home" }, "replace");
  }, [god, covered]);
  if (covered) return null;
  return (
    <Columns side={<Side />}>
      <div className="bar">
        <Title>{name}.gaia</Title>
      </div>
      {error ? (
        <Trouble error={error} again={() => void refetch()} />
      ) : data && god === undefined ? (
        <Empty title="Nobody here has this name">Or they hold no god any more.</Empty>
      ) : (
        <Waiting />
      )}
    </Columns>
  );
}
