# Gaia Platform

The monorepo behind [Gaia Protocol](https://gaiaprotocol.com): its apps, shared packages and contract addresses. We are rebuilding everything here from the ground up.

## What is here

| Path                  | What it is                                                              |
| --------------------- | ----------------------------------------------------------------------- |
| `apps/site`           | [gaiaprotocol.com](https://gaiaprotocol.com), a static Astro site       |
| `apps/gods`           | gods.gaia.cc: gallery, god pages and the marketplace viewer of The Gods |
| `apps/names`          | names.gaia.cc: `.gaia` names for everyone in God Mode                   |
| `apps/valhalla`       | The messenger of The Gods' holders: a web app and its server            |
| `apps/personas`       | Where The Gods' holders post and everyone can read: a site, its server  |
| `apps/api`            | api.gaia.cc on Cloudflare Workers, D1 and Hono                          |
| `apps/closed`         | Notice on the addresses of apps we are rebuilding                       |
| `apps/sigor-nfts`     | app-server.gaia.cc: metadata and pictures of the Sigor NFTs on Kaia     |
| `contracts`           | Smart contracts: the ENS resolver behind `.gaia` names                  |
| `packages/ui`         | Design tokens and shared styles for every Gaia app (Tailwind CSS 4)     |
| `packages/wallet`     | Signing in to Gaia apps with a wallet, and sending transactions         |
| `packages/chains`     | Networks and deployed contract addresses, with checks on every address  |
| `packages/gods`       | The Gods' parts catalog and the rules for changing a god's look         |
| `packages/god-player` | Our own WebGL player for the animated gods                              |
| `packages/social`     | What Valhalla and Personas share, such as sealing what people write     |
| `packages/valhalla`   | What the Valhalla app, its server and the API say to each other         |
| `packages/personas`   | The same for Personas                                                   |

Valhalla and Personas are here but not open yet.

## Getting started

You need Node 24 or later. pnpm comes through Corepack, pinned to the version in `package.json`.

```bash
corepack enable
pnpm install
pnpm dev        # site at http://localhost:4321
pnpm check      # format, lint, types, tests and build: the same as CI
```

## Deploying the site

`apps/site` is served by a Cloudflare Worker with static assets. Upload a version first, check its preview URL, then send traffic to it:

```bash
pnpm build
cd apps/site
pnpm wrangler versions upload
pnpm wrangler versions deploy
```

Leave the site as it is until Valhalla opens. The policies in here already describe Valhalla as open, and [its README](apps/valhalla/README.md#opening-it) says when they go up.

## Working here

Read [AGENTS.md](AGENTS.md) first. It applies to people and coding agents alike.

## License

[MIT](LICENSE)
