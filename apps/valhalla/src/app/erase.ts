import { takeAllBack } from "../lib/valhalla.ts";
import { confirm } from "./Sheet.tsx";

/** Asks twice, because nobody can undo it. */
export const askToTakeAllBack = () =>
  confirm({
    title: "Take everything back and leave?",
    body: "Every message and photo you ever sent goes away for everyone, in all chats, and you leave your groups. Others see that something was taken back.",
    yes: "Go on",
    onYes: () =>
      confirm({
        title: "This cannot be undone",
        body: "Nobody can bring it back, and neither can we.",
        yes: "Take it all back",
        onYes: () => void takeAllBack(),
      }),
  });
