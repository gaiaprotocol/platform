# Sigor NFTs

The metadata and pictures of the Sigor Sparrows and the Sigor House Deeds, two collections of 8,001 NFTs each on Kaia. They live at `nft.sigor.com`:

| Address                          | What it returns                    |
| -------------------------------- | ---------------------------------- |
| `/metadata/sparrows/{0…8000}`    | Metadata of a sparrow              |
| `/metadata/house-deeds/{0…8000}` | Metadata of a deed                 |
| `/images/sparrows/{0…8000}.png`  | Picture of a sparrow, 1000 by 1000 |
| `/images/house-deed.jpg`         | The picture that every deed shares |

The contracts, however, have another address built in: `app-server.gaia.cc/metadata/standard/shigor-sparrows/{id}` and `…/shigor-house-deeds/{id}`. It returns the same metadata, which names the pictures at `nft.sigor.com`, so wallets and markets find them. Keep it until `setBaseURI` has pointed both contracts at `nft.sigor.com`.

There is no server code, only files. That way nothing here counts towards the daily requests of an account's other Workers. A Worker holds at most 20,000 files on the free plan, so there are three:

| Worker               | Config                     | Cloudflare account | Files                                   |
| -------------------- | -------------------------- | ------------------ | --------------------------------------- |
| `sigor-nfts`         | `wrangler.jsonc`           | sigor.com's        | The metadata                            |
| `sigor-nft-pictures` | `wrangler.pictures.jsonc`  | sigor.com's        | The pictures                            |
| `gaia-sigor-nfts`    | `wrangler.contracts.jsonc` | gaia.cc's          | The metadata, at the contracts' address |

## Where it comes from

- `data/sparrows.csv` lists what each sparrow wears, as its holder left it when the old server closed.
- `data/catalog.json` has every trait and part, from the bottom layer to the top one, and `art/` a picture for each part.
- The speech balloons stay empty. Holders wrote something in them, and we do not publish what people write.

## Deploying

```bash
pnpm build     # the metadata, into dist/metadata and dist/contracts
pnpm pictures  # 8,001 pictures, into dist/pictures: about two minutes and 630 MB
```

Then `pnpm wrangler deploy --config` with each of the three configs, signed in to its account. A deployment replaces every file, so never deploy the pictures from a folder that lacks some of them. `pnpm pictures` ends with an error if one is missing.

For a minute or two after a deployment some requests still get the old files, and a new Worker answers a few with an error.

`wrangler dev` cannot watch this many files at once. To try something locally, copy a few of them to another folder and pass it with `--assets`.
