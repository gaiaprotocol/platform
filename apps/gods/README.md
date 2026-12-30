# The Gods

[gods.gaia.cc](https://gods.gaia.cc): the home of The Gods, Gaia Protocol's 3,333 animated NFTs on Ethereum.

- **Gallery**: every god, filtered by element, gender, trait, number or holder.
- **God pages** (`/god/{id}`): the god animated, its traits with rarity, its holder. Anyone can try other parts on; the holder can save a new look, which becomes the NFT's image.
- **Viewer** (`/god-viewer/{id}`): only the animated god. Every token's `animation_url` points here, so marketplaces show it in a frame. Keep the path. OpenSea still has the old address, `thegods.gaia.cc/god-viewer/{id}`, for tokens it has not refreshed; a redirect rule on the gaia.cc zone (in the Cloudflare dashboard, not in this repo) sends it here, so keep that too.
- **My gods** (`/my`): the gods held by the signed-in wallets.

People sign in with a wallet, through [`@gaiaprotocol/wallet`](../../packages/wallet). WalletConnect uses the project the old site used (`src/lib/wallet.ts`).

## How it is built

Astro builds static pages; React islands do the interactive parts. A small Worker (`worker/index.ts`) serves `/god/{id}` and `/god-viewer/{id}` from one static page each, with the god's own title, preview image and data filled in. It reads the god from `gaia-api` through a service binding.

The animation is drawn by [`@gaiaprotocol/god-player`](../../packages/god-player), our own WebGL player, from the files in `public/animations`. They name the parts on their own, apart from the catalog in `packages/gods` that still images are made from; `test/parts.test.ts` checks that a name means the same picture in both. After changing one of these files, set `CHANGED` in `src/lib/characters.ts`. Their texture pages were converted from PNG to WebP (quality 90, lossless alpha), 40 MB down to 7.8 MB. `public/parts` holds 128 px previews of every part layer, also in WebP.

Some pieces of the Water gods were missing from the exported files or lay in the wrong place, so these gods moved with a mouth, hair or scar that their still image does not have. They were corrected by hand, and a new export would lose that:

- The man's `mouth/2` (Smile) and the woman's `mouth/14` (Gold Evil) and `hair/half/0` (Long Wavy) come from the layers of the still image, at half their size like all other pictures. They lie on the third texture page. That page is lossless now, because storing it like the others once more would have changed every other picture on it a little.
- The woman's back hair Long Wavy lies where the still image has it. Only its lower end hangs up to 20 px further down, to stay behind the shoulders when it swings.
- The woman's Scar lies over her left eye, as in the still image. It is in two slots, because it goes over the eyes and under the hair, but the animation draws the eyes over the hair.

Pages carry a Content Security Policy with hashes for every inline script (`packages/wallet/src/astro.ts`). Only `/god-viewer/*` may be framed by other sites.

OpenSea frames the viewer with `sandbox="allow-scripts"`. A page in such a frame has no origin, so the browser treats even our own files as another site's: scripts (`/_astro`) and animation files (`/animations`) need the `Access-Control-Allow-Origin: *` that `public/_headers` gives them, or the viewer stays without its animation. `test/viewer.test.ts` checks this on the built site.

## Working on it

```bash
pnpm dev     # astro dev; god pages work as /god/?id=42 there, since no Worker runs
pnpm test    # builds the pages, then checks them through the Worker
pnpm build   # static pages, then a dry run of the Worker
pnpm wrangler deploy
```

Signing in only works on a gaia.cc address listed in the API's `APP_ORIGINS`, because the session cookie belongs to api.gaia.cc.
