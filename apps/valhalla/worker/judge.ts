import { type Judge, judgeWith as judgeAt } from "@gaiaprotocol/social/judge";

export { type Judge, verdictIn } from "@gaiaprotocol/social/judge";

/** Looks at reported messages and at every photo. */
export const judgeWith = (ai: Ai): Judge =>
  judgeAt(ai, {
    text: "You keep a chat app for adults safe. Someone reported the message below.",
    photo: "You keep a chat app for adults safe. Someone wants to send the photo below.",
  });
