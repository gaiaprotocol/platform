# Sigor NFTs

`app-server.gaia.cc`: the metadata and pictures of the Sigor Sparrows and the Sigor House Deeds, two collections of 8,001 NFTs each on Kaia. Their contracts have this address built in, so it has to stay:

| Address                                          | What it returns                    |
| ------------------------------------------------ | ---------------------------------- |
| `/metadata/standard/shigor-sparrows/{0…8000}`    | Metadata of a sparrow              |
| `/metadata/standard/shigor-house-deeds/{0…8000}` | Metadata of a deed                 |
| `/images/sigor-sparrows/{0…8000}.png`            | Picture of a sparrow, 1000 by 1000 |
| `/images/sigor-house-deed.jpg`                   | The picture that every deed shares |

There is no server code, only files. That way nothing here counts towards the daily requests of the account's other Workers. A Worker holds at most 20,000 files on the free plan, so there are two: `gaia-sigor-nfts` for the metadata and `gaia-sigor-pictures` for the pictures.

## Where it comes from

- `data/sparrows.csv` lists what each sparrow wears, as its holder left it when the old server closed.
- `data/catalog.json` has every trait and part, from the bottom layer to the top one, and `art/` a picture for each part.
- The speech balloons stay empty. Holders wrote something in them, and we do not publish what people write.

## Deploying

```bash
pnpm build                                          # metadata, into dist/metadata
pnpm pictures                                       # 8,001 pictures, into dist/pictures: about two minutes and 630 MB
pnpm wrangler deploy                                # the metadata
pnpm wrangler deploy --config wrangler.pictures.jsonc # the pictures
```

A deployment replaces every file, so never deploy the pictures from a folder that lacks some of them. `pnpm pictures` ends with an error if one is missing.

`wrangler dev` cannot watch this many files at once. To try something locally, copy a few of them to another folder and pass it with `--assets`.
