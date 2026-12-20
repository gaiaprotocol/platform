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

| Request                            | What it does                                                                     |
| ---------------------------------- | -------------------------------------------------------------------------------- |
| `GET /god-metadata/{id}`           | NFT metadata. **The contract's token URI**                                       |
| `GET /nft/gaia-protocol-gods/{id}` | The same god in the format the old viewer read                                   |
| `GET /gods`                        | Every god: `{ gods: [{ id, type, gender, parts, thumbnail, owner }], ownersAt }` |
| `GET /gods/traits`                 | `{ total, traits }`: how many gods carry each trait value, for rarity            |
| `GET /gods/{id}`                   | One god, with its full image and when its look last changed                      |
| `GET /me/gods`                     | The gods held by the signed-in person's wallets                                  |
| `PUT /me/gods/{id}`                | Changes a god's look: `{ "parts": { "Hair": "Pontiff", … } }`                    |

The contract points at `/god-metadata/{id}` for good. Never move or remove it.

`owner` is the holder's address in lowercase. A cron job copies holders from Ethereum every ten minutes by reading Transfer events 12 blocks behind the head; `ownersAt` says when it last ran. Changing a look asks the chain itself, so only the current holder can do it, and only with parts the catalog in `packages/gods` allows.

Images live in the `god-images` bucket, served at god-images.gaia.cc:

- `{id}/{uuid}.png`: a god's 1024×1024 image. A new look gets a new key; earlier images stay, because marketplaces and people may still link to them.
- `{id}/{uuid}.jpg`: its 400×400 thumbnail.
- `parts/{element}/…`: the layers that images are stacked from.

Cloudflare Images stacks the layers, through the Worker's Images binding. The Workers Free plan gives a Worker 10 ms of CPU a request, far too little to do it in the Worker. Each new look costs two transformations, the image and its thumbnail. 5,000 are free a month; past them new ones fail with error 9422 until the month ends, and nothing is charged. So that they last, a god's look can change 10 times a UTC day, and all gods together 2,400 times a UTC month; `look_counts` keeps the counts. Locally and in tests the binding cannot stack layers, so tests use a stand-in.

## Working on it

```bash
pnpm test                         # runs inside the Workers runtime with a fresh database
pnpm db:generate --name <change>  # after editing src/db/schema.ts
pnpm wrangler d1 migrations apply gaia --remote   # before deploying code that needs it
```

The holder job needs a starting point. For a new database, take one from the chain:

```bash
node scripts/snapshot-owners.ts > owners.sql
pnpm wrangler d1 execute gaia --remote --file owners.sql
```
