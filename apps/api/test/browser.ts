import { env } from "cloudflare:test";
import { type Address, type LocalAccount } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createSiweMessage } from "viem/siwe";
import { createApp } from "../src/app.ts";
import type { ChainReader, Now } from "../src/chain.ts";
import type { ImageMaker } from "../src/gods/images.ts";

export const APP = "https://valhalla.gaia.cc";
export const newWallet = () => privateKeyToAccount(generatePrivateKey());

/** A stand-in for the chain: nobody holds a god and no contract wallet signed, unless a test says so. */
export const fakeChain = ({
  countGods = async () => 0,
  ensRecords = async (names) => names.map(() => null),
  ...overrides
}: Partial<ChainReader> & {
  countGods?: (wallets: Address[]) => Promise<number>;
  ensRecords?: (names: string[]) => Promise<Now["records"]>;
} = {}): ChainReader => ({
  readNow: async ({ people = [], names = [] }) => ({
    gods: await Promise.all(people.map(countGods)),
    records: await ensRecords(names),
  }),
  verifyContractSignature: async () => false,
  ownerOf: async () => null,
  transfersAfter: async (block) => ({ transfers: [], block }),
  ...overrides,
});

/**
 * A stand-in for the compositor: the "image" is the layers joined by "|", so a
 * test can read which layers went in and in what order.
 */
export const fakeImages = () => {
  const calls: string[][] = [];
  const maker: ImageMaker = {
    async compose(layers) {
      const names = layers.map((layer) => new TextDecoder().decode(layer));
      calls.push(names);
      return {
        png: new TextEncoder().encode(names.join("|")),
        thumbnail: new TextEncoder().encode(`small ${names.join("|")}`),
      };
    },
  };
  return { maker, calls };
};

type MessageOverrides = Partial<Parameters<typeof createSiweMessage>[0]>;

const newIp = () =>
  `2001:db8::${crypto.randomUUID().slice(0, 4)}:${crypto.randomUUID().slice(0, 4)}`;

/** Behaves like a browser tab on one of our apps: keeps cookies and sends its origin. */
export class Browser {
  readonly cookies = new Map<string, string>();
  /** Attempts are limited per client address, so every browser gets its own. */
  private ip = newIp();
  readonly app;
  constructor(
    chain: ChainReader = fakeChain(),
    readonly origin: string = APP,
    images: ImageMaker = fakeImages().maker,
  ) {
    this.app = createApp(chain, () => images);
  }

  /** To another network, where attempts are counted afresh. */
  moveOn() {
    this.ip = newIp();
  }

  async fetch(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const response = await this.app.request(
      path,
      {
        method,
        headers: {
          origin: this.origin,
          "cf-connecting-ip": this.ip,
          "content-type": "application/json",
          cookie: [...this.cookies].map(([name, value]) => `${name}=${value}`).join("; "),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      },
      env,
    );
    for (const cookie of response.headers.getSetCookie()) {
      const [pair = "", ...attributes] = cookie.split("; ");
      const [name = "", value = ""] = pair.split("=");
      if (attributes.includes("Max-Age=0")) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return response;
  }

  async sign(
    wallet: LocalAccount,
    purpose: "sign-in" | "link-wallet",
    overrides: MessageOverrides = {},
  ) {
    const response = await this.fetch("POST", "/auth/nonce", { purpose });
    const { nonce, statement } = (await response.json()) as { nonce: string; statement: string };
    const message = createSiweMessage({
      address: wallet.address,
      chainId: 8453,
      domain: new URL(this.origin).host,
      uri: this.origin,
      version: "1",
      nonce,
      statement,
      ...overrides,
    });
    return { message, signature: await wallet.signMessage({ message }) };
  }

  async signIn(wallet: LocalAccount, overrides?: MessageOverrides) {
    return this.fetch("POST", "/auth/sign-in", await this.sign(wallet, "sign-in", overrides));
  }

  async linkWallet(wallet: LocalAccount, overrides?: MessageOverrides) {
    return this.fetch("POST", "/me/wallets", await this.sign(wallet, "link-wallet", overrides));
  }

  async me() {
    const response = await this.fetch("GET", "/me");
    return response.ok
      ? ((await response.json()) as { id: string; wallets: Address[]; godMode: boolean | null })
      : null;
  }
}
