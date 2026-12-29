import type { Message } from "@gaiaprotocol/valhalla";
import { Store } from "@gaiaprotocol/social/store";

/** The message that someone is about to answer. */
export const replying = new Store<{ to?: Message | undefined }>({});

export const answer = (message: Message) => replying.set({ to: message });
export const stopAnswering = () => replying.set({ to: undefined });
