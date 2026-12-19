import { type Address, type Hex, verifyMessage } from "viem";
import { parseSiweMessage, validateSiweMessage } from "viem/siwe";
import { type ChainReader, isLoginChain } from "../chain.ts";

export type Purpose = "sign-in" | "link-wallet";

/** The sentence people read in their wallet. It must match what they are doing. */
export const STATEMENTS: Record<Purpose, string> = {
  "sign-in": "Sign in to Gaia. This costs nothing and sends no transaction.",
  "link-wallet": "Add this wallet to my Gaia account. This costs nothing and sends no transaction.",
};

export const NONCE_LIFETIME_MS = 10 * 60 * 1000;
const CLOCK_SKEW_MS = 60 * 1000;

/**
 * Returns the wallet that signed an ERC-4361 message, or undefined when anything
 * about the message is off. Callers do not learn which check failed.
 */
export async function verifySignedMessage(args: {
  message: string;
  signature: Hex;
  purpose: Purpose;
  nonce: string;
  origins: string[];
  chain: ChainReader;
  now: Date;
}): Promise<Address | undefined> {
  const { message, signature, purpose, nonce, origins, chain, now } = args;
  const fields = parseSiweMessage(message);
  const { address, chainId, domain, issuedAt, statement, uri, version } = fields;

  if (!address || !domain || !uri || version !== "1" || !isLoginChain(chainId)) return;
  if (statement !== STATEMENTS[purpose]) return;

  // The app that asked for the signature must be one of ours, and the same one throughout.
  const origin = origins.find((candidate) => new URL(candidate).host === domain);
  if (!origin || !URL.canParse(uri) || new URL(uri).origin !== origin) return;

  // Checks the nonce, expiry and not-before fields.
  if (!validateSiweMessage({ message: fields, domain, nonce, time: now })) return;
  if (!issuedAt) return;
  const age = now.getTime() - issuedAt.getTime();
  if (!(age > -CLOCK_SKEW_MS && age < NONCE_LIFETIME_MS)) return;

  // Ordinary wallets verify right here. Only contract wallets need a call to the chain.
  const signed = await verifyMessage({ address, message, signature }).catch(() => false);
  if (signed) return address;
  const signedByContract = await chain
    .verifyContractSignature({ chainId, address, message, signature })
    .catch(() => false);
  return signedByContract ? address : undefined;
}
