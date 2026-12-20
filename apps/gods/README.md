# The Gods

[gods.gaia.cc](https://gods.gaia.cc): the home of The Gods, Gaia Protocol's 3,333 animated NFTs on Ethereum.

- **Gallery**: every god, filtered by element, gender, trait, number or holder.
- **God pages** (`/god/{id}`): the god animated, its traits with rarity, its holder. Anyone can try other parts on; the holder can save a new look, which becomes the NFT's image.
- **Viewer** (`/god-viewer/{id}`): only the animated god. Every token's `animation_url` points here, so marketplaces show it in a frame. Keep the path.
- **My gods** (`/my`): the gods held by the signed-in wallets.

People sign in with a wallet (browser wallets through EIP-6963, or Base Account); see [apps/api](../api/README.md).

## How it is built

Astro builds static pages; React islands do the interactive parts. A small Worker (`worker/index.ts`) serves `/god/{id}` and `/god-viewer/{id}` from one static page each, with the god's own title, preview image and data filled in. It reads the god from `gaia-api` through a service binding.

The animation is drawn by [`@gaiaprotocol/god-player`](../../packages/god-player), our own WebGL player, from the files in `public/animations`. Their texture pages were converted from PNG to WebP (quality 90, lossless alpha), 40 MB down to 7.6 MB. `public/parts` holds 128 px previews of every part layer, also in WebP.

Pages carry a Content Security Policy with hashes for every inline script (`astro.config.mjs`); only `/god-viewer/*` may be framed by other sites.

## Working on it

```bash
pnpm dev     # astro dev; god pages work as /god/?id=42 there, since no Worker runs
pnpm build   # static pages, then a dry run of the Worker
pnpm wrangler deploy
```

Signing in only works on a gaia.cc address listed in the API's `APP_ORIGINS`, because the session cookie belongs to api.gaia.cc.
