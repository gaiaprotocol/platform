# Gaia API

[api.gaia.cc](https://api.gaia.cc): accounts and The Gods data for every Gaia app. Hono on Cloudflare Workers with a D1 database.

## Signing in

People sign in with a wallet and nothing else. There is no email and no password, and we store no personal data: an account is a random id and the wallets that belong to it.

1. Connect a wallet in the app (wagmi: browser wallets, WalletConnect, Coinbase Wallet).
2. `POST /auth/nonce` and put the `nonce` and `statement` from the answer into a [Sign-In with Ethereum](https://eips.ethereum.org/EIPS/eip-4361) message. `domain` and `uri` are the app's own, `chainId` is 1 or 8453.
3. Have the wallet sign it, then `POST /auth/sign-in` with `{ message, signature }`.

Send every request with `credentials: "include"`. The session is a cookie that only this API can read, and because all apps live under gaia.cc, one sign-in covers them all. A message works once, for ten minutes, and only in the browser that asked for it. Contract wallets work too (ERC-1271, ERC-6492).

| Request                          | What it does                                                            |
| -------------------------------- | ----------------------------------------------------------------------- |
| `POST /auth/nonce`               | Starts a sign-in. `{ "purpose": "link-wallet" }` starts adding a wallet |
| `POST /auth/sign-in`             | Signs in. A wallet we have not seen before opens a new account          |
| `POST /auth/sign-out`            | Signs this browser out                                                  |
| `POST /auth/sign-out-everywhere` | Signs every device out                                                  |
| `GET /me`                        | `{ id, wallets, godMode }`, or 401                                      |
| `POST /me/wallets`               | Adds a wallet that signed a `link-wallet` message                       |
| `DELETE /me/wallets/{address}`   | Removes a wallet, unless it is the last one                             |

`godMode` is true when the account's wallets hold at least one of The Gods. It is at most five minutes old, and `null` when the chain could not be reached.

Apps that may call these are listed in `APP_ORIGINS` in `wrangler.jsonc`. For local development put your origin in `.dev.vars`, for example `APP_ORIGINS=http://localhost:5173`.

## The Gods data

| Request                            | What it does                                |
| ---------------------------------- | ------------------------------------------- |
| `GET /god-metadata/{id}`           | NFT metadata. **The contract's token URI**  |
| `GET /nft/gaia-protocol-gods/{id}` | The same god for the viewer on gods.gaia.cc |

The contract points at `/god-metadata/{id}` for good. Never move or remove it.

## Working on it

```bash
pnpm test                         # runs inside the Workers runtime with a fresh database
pnpm db:generate --name <change>  # after editing src/db/schema.ts
pnpm wrangler d1 migrations apply gaia --remote   # before deploying code that needs it
```
