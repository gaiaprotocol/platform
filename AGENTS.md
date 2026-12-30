# Working in this repository

These rules apply to everyone who changes this repository, people and coding agents alike.

## People's words stay private

Gaia runs messengers and social apps. Never open, print, log, quote, sample or summarize what users write: chat messages, posts, comments, direct messages.

- Query only counts, schemas and aggregates that contain no content. No `SELECT *` on tables that hold messages or posts.
- Strip or mask content columns before any dump, export or debug output.
- Use made-up data in tests, fixtures, examples and screenshots.
- Design admin tools so that operators see numbers and states, never text.

## Secrets and releases

- No keys, tokens, seed phrases or private keys in the repository, not even for testnets. Use Worker secrets or local `.dev.vars` files, which are ignored by git.
- Contract deployments are signed by hand with a hardware wallet. CI only tests.
- Agents do not publish packages or send production traffic to a new version unless a maintainer asks for it in that session.

## Commits

- Write commit messages in English, in the imperative: `Add contract registry`.
- Commit as `Gaia Protocol <noreply@gaiaprotocol.github.io>`, not with a personal name or email.
- Commit straight to `main`. We keep no other branches.
- `pnpm check` passes before you push.

## Code

- TypeScript everywhere, strict. Dependency versions live in the catalogs in `pnpm-workspace.yaml`.
- A contract address appears only in `packages/chains`. Apps import it from there.
- Colors, fonts and shared component styles come from `packages/ui`. Use the semantic tokens (`bg`, `fg`, `muted`, `line`, `accent`, `action`) instead of raw palette colors.
- Say only what is true on public pages: what is live, what is on a testnet, what is planned. No promises about prices, returns or dates.
- Keep `/privacy` and `/child-safety-policy` working on gaiaprotocol.com. App store listings link to them.
