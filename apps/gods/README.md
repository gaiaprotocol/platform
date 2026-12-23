# The Gods

[gods.gaia.cc](https://gods.gaia.cc): the home of The Gods, Gaia Protocol's 3,333 animated NFTs on Ethereum.

- **Gallery**: every god, filtered by element, gender, trait, number or holder.
- **God pages** (`/god/{id}`): the god animated, its traits with rarity, its holder. Anyone can try other parts on; the holder can save a new look, which becomes the NFT's image.
- **Viewer** (`/god-viewer/{id}`): only the animated god. Every token's `animation_url` points here, so marketplaces show it in a frame. Keep the path. OpenSea still has the old address, `thegods.gaia.cc/god-viewer/{id}`, for tokens it has not refreshed; a redirect rule on the gaia.cc zone (in the Cloudflare dashboard, not in this repo) sends it here, so keep that too.
- **My gods** (`/my`): the gods held by the signed-in wallets.

People sign in with a wallet: browser wallets through EIP-6963, wallet apps on phones through WalletConnect, or Base Account; see [apps/api](../api/README.md). WalletConnect uses the project the old site used (`src/lib/wallet.ts`). Its SDK and its dialog, AppKit, load only when someone picks it.

## How it is built

Astro builds static pages; React islands do the interactive parts. A small Worker (`worker/index.ts`) serves `/god/{id}` and `/god-viewer/{id}` from one static page each, with the god's own title, preview image and data filled in. It reads the god from `gaia-api` through a service binding.

The animation is drawn by [`@gaiaprotocol/god-player`](../../packages/god-player), our own WebGL player, from the files in `public/animations`. Their texture pages were converted from PNG to WebP (quality 90, lossless alpha), 40 MB down to 7.6 MB. `public/parts` holds 128 px previews of every part layer, also in WebP.

Pages carry a Content Security Policy with hashes for every inline script (`astro.config.mjs`). Inline styles and Reown's fonts are allowed because AppKit needs them. Only `/god-viewer/*` may be framed by other sites.

OpenSea frames the viewer with `sandbox="allow-scripts"`. A page in such a frame has no origin, so the browser treats even our own files as another site's: scripts (`/_astro`) and animation files (`/animations`) need the `Access-Control-Allow-Origin: *` that `public/_headers` gives them, or the viewer stays without its animation. `test/viewer.test.ts` checks this on the built site.

AppKit loads viem with a dynamic import of the whole package, which would put all of viem into the first JS of every page. A small plugin in `astro.config.mjs` points that import at `src/lib/viem-for-appkit.ts`, which exports only the three functions AppKit uses.

## Working on it

```bash
pnpm dev     # astro dev; god pages work as /god/?id=42 there, since no Worker runs
pnpm test    # builds the pages, then checks them through the Worker
pnpm build   # static pages, then a dry run of the Worker
pnpm wrangler deploy
```

Signing in only works on a gaia.cc address listed in the API's `APP_ORIGINS`, because the session cookie belongs to api.gaia.cc.
