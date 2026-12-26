import { BaseError } from "viem";

/** Whether the person said no in their wallet. */
export function declined(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  // viem's whole message repeats what was sent, such as a name with "cancel" in it.
  const said =
    error instanceof BaseError ? `${error.shortMessage} ${error.details}` : error.message;
  return /reject|denied|cancel/i.test(`${error.name} ${said}`);
}
