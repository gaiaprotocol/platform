import { Buffer } from "node:buffer";
import { createCipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";
import type { PushDevice } from "@gaiaprotocol/valhalla";

export interface Notice {
  title: string;
  body: string;
  /** The page of the app that it opens. */
  navigate: string;
  /** A newer notice with the same tag takes the place of this one. */
  tag: string;
  /** The number on the icon of the app. */
  badge: number;
  urgent: boolean;
}

/** The hosts that browsers get push messages from. We send nothing anywhere else. */
const HOSTS = [
  /^fcm\.googleapis\.com$/,
  /\.push\.services\.mozilla\.com$/,
  /\.push\.apple\.com$/,
  /\.notify\.windows\.com$/,
];
const DAY = 24 * 60 * 60;
/** Push services take a signature for up to a day. A new one every hour is plenty. */
const SIGNATURE_LASTS = 2 * 60 * 60;
/** The size of a record. A notice always fits in one. */
const RECORD = 4_096;

const url64 = (bytes: Uint8Array | string) => Buffer.from(bytes).toString("base64url");
const text = (value: string) => Buffer.from(value, "latin1");

const derive = (secret: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number) =>
  Buffer.from(hkdfSync("sha256", secret, salt, info, length));

export function isDevice({ endpoint, p256dh, auth }: PushDevice): boolean {
  const key = Buffer.from(p256dh, "base64url");
  if (key.length !== 65 || key[0] !== 4 || Buffer.from(auth, "base64url").length !== 16)
    return false;
  try {
    const { protocol, hostname, port, username } = new URL(endpoint);
    return protocol === "https:" && !port && !username && HOSTS.some((host) => host.test(hostname));
  } catch {
    return false;
  }
}

/** Encrypts for one browser alone, so that the push service cannot read it (RFC 8291). */
export function encrypt(content: string, { p256dh, auth }: PushDevice): Uint8Array {
  const theirs = Buffer.from(p256dh, "base64url");
  const pair = createECDH("prime256v1");
  const ours = pair.generateKeys();
  const secret = derive(
    pair.computeSecret(theirs),
    Buffer.from(auth, "base64url"),
    Buffer.concat([text("WebPush: info\0"), theirs, ours]),
    32,
  );
  const salt = randomBytes(16);
  const key = derive(secret, salt, text("Content-Encoding: aes128gcm\0"), 16);
  const nonce = derive(secret, salt, text("Content-Encoding: nonce\0"), 12);
  const cipher = createCipheriv("aes-128-gcm", key, nonce);
  const size = Buffer.alloc(4);
  size.writeUInt32BE(RECORD);
  return Buffer.concat([
    salt,
    size,
    Uint8Array.of(ours.length),
    ours,
    cipher.update(content, "utf8"),
    // Marks the last record.
    cipher.update(Uint8Array.of(2)),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
}

/**
 * What the browser gets. Safari shows it by itself, and the service worker of the app shows it
 * everywhere else (https://webkit.org/blog/16535/meet-declarative-web-push/).
 */
export const messageOf = ({ title, body, navigate, tag, badge }: Notice) =>
  JSON.stringify({
    web_push: 8030,
    notification: {
      title,
      body,
      navigate,
      tag,
      lang: "en",
      dir: "auto",
      app_badge: String(badge),
    },
  });

/** Sends push messages, signed with our key so that only we can reach our apps (RFC 8292). */
export class Push {
  /** For browsers to subscribe with. */
  readonly publicKey: string;
  private readonly key: Promise<CryptoKey>;
  private readonly signatures = new Map<string, { until: number; value: Promise<string> }>();

  constructor(
    jwk: string | undefined,
    private readonly app: string,
  ) {
    const { kty, crv, x, y, d } = JSON.parse(jwk ?? "{}") as JsonWebKey;
    if (kty !== "EC" || crv !== "P-256" || !x || !y || !d)
      throw new Error("PUSH_KEY has to be a private P-256 key as JWK");
    this.publicKey = url64(
      Buffer.concat([Uint8Array.of(4), Buffer.from(x, "base64url"), Buffer.from(y, "base64url")]),
    );
    this.key = crypto.subtle.importKey(
      "jwk",
      { kty, crv, x, y, d },
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["sign"],
    );
  }

  private signature(service: string): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    const known = this.signatures.get(service);
    if (known && known.until > now + SIGNATURE_LASTS / 2) return known.value;
    const until = now + SIGNATURE_LASTS;
    const value = this.sign({ aud: service, exp: until, sub: this.app });
    this.signatures.set(service, { until, value });
    return value;
  }

  private async sign(claims: object): Promise<string> {
    const signed = `${url64('{"typ":"JWT","alg":"ES256"}')}.${url64(JSON.stringify(claims))}`;
    const signature = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      await this.key,
      Buffer.from(signed),
    );
    return `${signed}.${url64(new Uint8Array(signature))}`;
  }

  /** Answers "gone" when the browser no longer wants any. */
  async send(device: PushDevice, notice: Notice): Promise<"sent" | "gone" | "failed"> {
    try {
      const signature = await this.signature(new URL(device.endpoint).origin);
      const { status } = await fetch(device.endpoint, {
        method: "POST",
        headers: {
          Authorization: `vapid t=${signature}, k=${this.publicKey}`,
          "Content-Encoding": "aes128gcm",
          "Content-Type": "application/octet-stream",
          TTL: String(DAY),
          Topic: notice.tag,
          Urgency: notice.urgent ? "high" : "normal",
        },
        body: encrypt(messageOf(notice), device),
        signal: AbortSignal.timeout(10_000),
      });
      if (status === 404 || status === 410) return "gone";
      if (status >= 200 && status < 300) return "sent";
      console.error(`Push: ${new URL(device.endpoint).host} answered ${status}`);
    } catch (error) {
      console.error(`Push: ${error instanceof Error ? error.name : "failed"}`);
    }
    return "failed";
  }
}
