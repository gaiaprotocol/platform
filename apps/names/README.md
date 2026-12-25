# Gaia Names

The site where someone in God Mode registers a `.gaia` name, and where anyone can look one up.

- **Home**: type a name on the stone to see whether it is free, and register it.
- **Name pages** (`/{name}.gaia`): the wallet a name points to, since when, and the gods in that wallet. The first Gaia Names had the same addresses, so keep them.
- **My name** (`/my`): change the name or give it up, choose the wallet it points to, put it on ENS, and add or remove wallets.

Who can have which name is decided by [apps/api](../api/README.md#names). People sign in with a wallet, through [`@gaiaprotocol/wallet`](../../packages/wallet).

On ENS, `athena.gaia` is `athena.gaiaprotocol.eth`. A name gets there with a transaction from its holder's wallet to the [GaiaNames contract](../../contracts/README.md#gaia-names). The browser reads from Ethereum itself what a name answers there (`src/lib/ens.ts`). It does not ask the API, which only knows which names may be there.

Some things are not obvious to the person who presses the button, so the site says them first: that only the wallet that puts a name on ENS can change it there, that a name goes with this wallet when it leaves the account, that a name someone left there goes to whoever is first to take it over, that everyone can see which wallets belong together, and that a wallet that is a contract only on Base cannot reach what people send it on Ethereum.

`wrangler.jsonc` puts the site on names-next.gaia.cc, to try it out. names.gaia.cc still shows the notice in `apps/closed`.

## How it is built

Astro builds static pages; React islands do the interactive parts. A small Worker (`worker/index.ts`) serves every `/{name}.gaia` from one static page, with the name, its title, its description and its data filled in. It reads them from `gaia-api` through a service binding. An address with capitals leads to the name as we keep it, and text that cannot be a name gets the 404 page.

Names are written on a marble _tabula ansata_, the plate with two handles that Romans hung on walls (`src/styles/stone.css`). The lettering says where a name stands: drawn between guide lines when it is free, cut and painted red when someone holds it, cut but bare when nobody can have it now. A name that was just registered is cut letter by letter, unless the visitor asked for less motion.

The letters are Cinzel. It has no Hangul, so Gowun Batang fills in, and loads only for names that have some. Other alphabets and emoji use the fonts of the device. The marble (`src/assets/marble.webp`) is computed, not a photo.

`public/firebase-messaging-sw.js` replaces the service worker of the first Gaia Names and removes itself. Without it, browsers that visited the old site would keep running the old one.

## Working on it

```bash
pnpm dev     # astro dev; name pages work as /name/?name=hera there, since no Worker runs
pnpm test    # builds the pages, then checks them through the Worker
pnpm build   # static pages, then a dry run of the Worker
pnpm wrangler deploy
```

`PUBLIC_GAIA_API` points a build at another API, such as `http://localhost:8787`, and `PUBLIC_ETHEREUM_RPC_URL` at another Ethereum, such as a copy that runs on your machine.
