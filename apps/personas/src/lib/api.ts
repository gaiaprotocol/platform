import { API } from "@gaiaprotocol/wallet/api";

/** Something did not work, in words for the person. */
export class Refusal extends Error {
  constructor(
    message: string,
    /** 0 when there was no answer at all. */
    readonly status: number,
    /** It only came too soon, and works after so many milliseconds. */
    readonly wait?: number,
  ) {
    super(message);
  }
}

export const reasonOf = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong. Try again.";

/** Runs when the API knows whoever is here differently than the app: signed out, or masked. */
let whenChanged = () => {};
export const onChanged = (work: () => void) => void (whenChanged = work);

interface Asking {
  /** What to do there. Without it this only reads, or posts when there is a body. */
  as?: "PUT" | "DELETE" | "POST";
  body?: object | ArrayBuffer | undefined;
  signal?: AbortSignal | undefined;
}

/**
 * Asks gaia-api. Everything goes as something that browsers send without asking first whether they
 * may, because that would count as a request of its own. See `standIn` in apps/api.
 */
export async function ask<T = void>(path: string, { as, body, signal }: Asking = {}): Promise<T> {
  const address = new URL(`${API}${path}`);
  if (as && as !== "POST") address.searchParams.set("as", as);
  let response: Response;
  try {
    response = await fetch(address, {
      method: as || body ? "POST" : "GET",
      credentials: "include",
      signal: signal ?? null,
      ...(body ? { body: body instanceof ArrayBuffer ? body : JSON.stringify(body) } : {}),
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new Refusal("There is no connection at the moment. Try again.", 0);
  }
  if (response.status === 204) return undefined as T;
  const answer = (await response.json().catch(() => ({}))) as object;
  if (response.ok) return answer as T;
  const { error, wait, masked } = answer as { error?: string; wait?: number; masked?: boolean };
  if (masked || response.status === 401) whenChanged();
  throw new Refusal(error ?? "Something went wrong. Try again.", response.status, wait);
}
