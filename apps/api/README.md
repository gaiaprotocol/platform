# Gaia API

[api.gaia.cc](https://api.gaia.cc): accounts, The Gods data and `.gaia` names for every Gaia app, and the door of Valhalla. Hono on Cloudflare Workers with a D1 database.

## Signing in

People sign in with a wallet and nothing else. There is no email and no password, and we store no personal data: an account is a random id and the wallets that belong to it.

[`@gaiaprotocol/wallet`](../../packages/wallet) does this for our apps:

1. Connect a wallet (browser wallets, WalletConnect, Base Account).
2. `POST /auth/nonce` and put the `nonce` and `statement` from the answer into a [Sign-In with Ethereum](https://eips.ethereum.org/EIPS/eip-4361) message. `domain` and `uri` are the app's own, `chainId` is 1 or 8453.
3. Have the wallet sign it, then `POST /auth/sign-in` with `{ message, signature }`.

Send every request with `credentials: "include"`. The session is a cookie that only this API can read, and because all apps live under gaia.cc, one sign-in covers them all. A message works once, for ten minutes, and only in the browser that asked for it. Contract wallets work too (ERC-1271, ERC-6492).

Apps can read a second cookie, `gaia_seat`. It says which sign-in the browser has, by a name that opens nothing, and it changes when someone else signs in. An app that keeps something on the device looks at it before it shows that to anyone (`MARK` in `packages/valhalla`).

| Request                          | What it does                                                            |
| -------------------------------- | ----------------------------------------------------------------------- |
| `POST /auth/nonce`               | Starts a sign-in. `{ "purpose": "link-wallet" }` starts adding a wallet |
| `POST /auth/sign-in`             | Signs in. A wallet we have not seen before opens a new account          |
| `POST /auth/sign-out`            | Signs this browser out                                                  |
| `POST /auth/sign-out-everywhere` | Signs every device out                                                  |
| `GET /me`                        | `{ id, wallets, godMode }`, or 401                                      |
| `POST /me/wallets`               | Adds a wallet that signed a `link-wallet` message, up to 20             |
| `DELETE /me/wallets/{address}`   | Removes a wallet, unless it is the last one                             |

`godMode` is true when the account's wallets hold at least one of The Gods. It is at most five minutes old, and `null` when the chain could not be reached.

Apps that may call these are listed in `APP_ORIGINS` in `wrangler.jsonc`. An app that is tried before it opens can be at an address that nobody knows: the secret `PREVIEW_ORIGIN` lets it in too. For local development put your origin in `.dev.vars`, for example `APP_ORIGINS=http://localhost:5173`.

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

`owner` is the holder's address in lowercase. A cron job copies holders from Ethereum every ten minutes by reading Transfer events 12 blocks behind the head; `ownersAt` says when it last ran. Public nodes turn it away at times, so it asks one after another and never waits for one (`src/chain.ts`). What it did not get to read, it reads in its next run. Changing a look asks the chain itself, so only the current holder can do it, and only with parts the catalog in `packages/gods` allows.

Images live in the `god-images` bucket, served at god-images.gaia.cc:

- `{id}/{uuid}.png`: a god's 1024×1024 image. A new look gets a new key; earlier images stay, because marketplaces and people may still link to them.
- `{id}/{uuid}.jpg`: its 400×400 thumbnail.
- `parts/{element}/…`: the layers that images are stacked from.

Cloudflare Images stacks the layers, through the Worker's Images binding. The Workers Free plan gives a Worker 10 ms of CPU a request, far too little to do it in the Worker. Each new look costs two transformations, the image and its thumbnail. 5,000 are free a month; past them new ones fail with error 9422 until the month ends, and nothing is charged. So that they last, a god's look can change 10 times a UTC day, and all gods together 2,400 times a UTC month; `look_counts` keeps the counts. Locally and in tests the binding cannot stack layers, so tests use a stand-in.

## Names

Someone in God Mode can register one `.gaia` name, for Gaia apps to show in place of a wallet address.

| Request                     | What it does                                                                                                                                                                                                                 |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /names/{name}`         | `{ name, available, reason, freeAt, ens, holder }`: who holds a name, and whether it can be registered                                                                                                                       |
| `GET /names?q={text}`       | `{ names }`: up to 20 names with this text in them                                                                                                                                                                           |
| `GET /me/names`             | `{ names, givenUp, makesWay, claiming }`: the signed-in person's names, those kept for them after they gave them up, the one of these that is free as soon as they give up another, and those they may be taking over on ENS |
| `PUT /me/names/{name}`      | Registers a name in place of the one they have. `{ "address": "0x…" }` points it at another wallet on their account                                                                                                          |
| `DELETE /me/names/{name}`   | Gives a name up                                                                                                                                                                                                              |
| `POST /me/names/{name}/ens` | A voucher to put a name on ENS: `{ "wallet": "0x…" }` is the wallet that will send the transaction                                                                                                                           |

- **Letters.** Names follow the rules of ENS (ENSIP-15): capitals become small, and look-alike letters from different scripts do not mix. A name has no dots and at most 32 characters.
- **Reserved.** Nobody can register a name that would pass for Gaia itself (`src/names/rules.ts`): one with "gaia" anywhere in it, or one of nothing but words for our apps and staff, such as `support-team`. Accents, hyphens, emoji and digits for letters do not get around that. A wallet of ours can have such a name if someone puts it in `names` by hand, in place of the one that wallet has. It then works like any other, on ENS too, and nobody else can have it even when that wallet has no god. When the wallet takes another name, it is nobody's again.
- **One each.** A new name replaces the one someone has. An account has more than one only when wallets that already had names joined it.
- **Without a god.** A name is safe while any wallet on its holder's account has a god. When none does, anyone in God Mode can take the name at once. The API asks Ethereum at that moment, and if Ethereum does not answer, the name stays where it is.
- **Given up.** A name that was given up or replaced rests for 30 days. Until then only the person who had it can take it back, for as long as they have a god. Only the last five names of a person rest. Otherwise one god could keep any number of names from everyone.
- **Wallets.** A name belongs to a wallet, not to an account, because the names of the first Gaia Names came with a wallet and nothing else. When its wallet leaves the account, the name moves to another wallet there that has none. If all of them have names, it goes with the wallet, and so does a name that the wallet has on ENS.

### On ENS

Other wallets and apps can find `athena.gaia` as `athena.gaiaprotocol.eth`, if its holder puts it there. What a name answers on ENS stands in a [contract on Ethereum](../../contracts/README.md#gaia-names), and only the wallet that put it there can change it. This API cannot. It signs a voucher (EIP-712) that lets one wallet claim one name within the hour, and the wallet sends that to the contract itself.

A wallet can have vouchers for three names at a time. Names of more than 63 bytes, such as 22 Korean letters, get none: many apps cannot find them on ENS.

A name should never mean one person here and another on ENS. So before anyone gets a name, the API asks Ethereum:

- **Someone with a god has it there.** Then nobody else can have it here either, even after its holder gave it up here.
- **Someone without a god left it there.** Then it has to be taken over on ENS first, with a voucher and a transaction. Any wallet with a god can get a voucher, and the name goes to whoever is first to use one, there and then here. We keep it for nobody in the meantime. Otherwise someone could keep it from everyone by asking for vouchers and never using them.
- **Nobody has it there, but someone may be putting it there.** While a voucher can still be used, only the person who got it can have the name. `ens_vouchers` has a row for every name and wallet with a voucher.

Names also change hands on ENS without anyone telling us. A job that runs every ten minutes looks at what became of the vouchers, and our names follow:

- **Someone took a name over**, but their browser did not come back to say so. The name is theirs here now.
- **A wallet left its account** and has the name on ENS. The name goes with the wallet, usually five to fifteen minutes later. Whoever wants to keep the name on the account takes it off ENS before. If the wallet is on another account by then, the name comes on top of the one there. It takes the place of that one only when every wallet there has a name.
- **A name is on ENS without a voucher from us.** Nothing changes here, but the job logs an error, because someone else must have the key that signs.

The job has a time of its own in `wrangler.jsonc`, because a run on the Workers Free plan may use 10 ms of CPU and make 50 queries. For the same reason it looks at five names at a time, those that have waited longest first.

Answers from Ethereum that are more than three minutes old do not count (`src/chain.ts`): the public nodes that we ask fall behind at times. `test/random-names.ts` plays people who do all of this in any order and at once.

The key that signs is the secret `NAMES_SIGNER_KEY`. Without it the API gives no vouchers, and everything else works. For local development put any key in `.dev.vars`. What to do when it gets out is in the [contracts README](../../contracts/README.md#when-the-apis-key-gets-out).

## Valhalla

The messenger itself is in [apps/valhalla](../valhalla/README.md), and this API is the only way into it. It finds out who someone is and whether they hold a god, and passes their request on to the Worker `gaia-valhalla`, without their cookie.

| Request                     | What it does                                                                                          |
| --------------------------- | ----------------------------------------------------------------------------------------------------- |
| `GET /valhalla/socket`      | The WebSocket of the app. Whoever cannot come in gets one that closes with the reason (`CLOSED`)      |
| `POST /valhalla/photos`     | Keeps a JPEG of up to 1.5 MB and 1600 pixels for a message: `{ id, width, height }`                   |
| `GET /valhalla/photos/{id}` | A photo, for those who can see its message                                                            |
| `DELETE /valhalla/me`       | Takes back everything that the signed-in person wrote. It works without a god too                     |
| `PUT /me/face`              | Which of their gods others see: `{ "god": 46 }`. Until then it is the first one in a wallet of theirs |

- **What others see.** One god, and the name and up to twelve other gods of the wallet that holds it. Nobody learns there which other wallets belong to the same account.
- **Operators.** `OPERATOR_WALLETS` is a secret with the wallets of the people who run Gaia, separated by commas. Valhalla never sends what others write to an account that has one of them, nor to a browser that such an account was ever signed in on. While the secret is missing or not a list of addresses, Valhalla stays closed for everyone.
- **Guests.** Until Valhalla opens, only the operators come in, and the wallets in the secret `VALHALLA_GUESTS`. A wallet with `=1234` behind it comes in as god #1234, as long as an operator holds that god, so nobody has to buy or send one for the trial. `ours:` in front of it marks another wallet of someone who runs Gaia, which is covered like the operators' are. While there are no guests but those, this API tells the hall that it is a rehearsal, and then nothing is covered (see [Trying it first](../valhalla/README.md#trying-it-first)). The word `everyone` opens Valhalla for all who hold a god.
- **Seats.** A job tells the hall every ten minutes which accounts hold a god, which sign-ins there are, and which accounts are Gaia's own. The hall closes the seats of the others. Signing out closes Valhalla on that browser at once, and so does signing in as someone else.

This Worker cannot be deployed before `gaia-valhalla` is there.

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
