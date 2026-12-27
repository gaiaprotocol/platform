# @gaiaprotocol/wallet

Signing in to Gaia apps with a wallet: the account button and its dialog, the session, and adding wallets to an account. The other side of it is [apps/api](../../apps/api/README.md). It also sends transactions.

Wallets are browser wallets through EIP-6963, wallet apps on phones through WalletConnect, and Base Account. The SDKs of the last two are large, so they load only when someone picks them.

## Using it in an app

1. Make a config with `createWalletConfig` (see `apps/names/src/lib/wallet.ts`) and wrap every island in `Providers`. Islands share one session and one query client.
2. Put `AccountButton` in the header. Other islands call `askToSignIn()` to open its dialog, and read the session with `useSession()`. An app without a header, such as Valhalla, opens `SignInDialog` itself.
3. Import `@gaiaprotocol/wallet/styles.css` after Tailwind, so that it finds the classes used here.
4. In `astro.config.mjs`, add `appkitViem` to the Vite plugins and `contentSecurityPolicy()` to `security.csp`, both from `@gaiaprotocol/wallet/astro`.
5. Add the app's origin to `APP_ORIGINS` in `apps/api/wrangler.jsonc`. The session cookie belongs to api.gaia.cc, so signing in works only on addresses under gaia.cc.

Why `appkitViem`: AppKit, the dialog that WalletConnect opens, loads viem with a dynamic import of the whole package, which would put all of viem into the first JS of every page. The plugin points that import at `src/viem-for-appkit.ts`, which exports only the three functions AppKit uses.

`PUBLIC_GAIA_API` points a build at another API, such as `http://localhost:8787`, and `PUBLIC_ETHEREUM_RPC_URL` at another Ethereum, such as a copy that runs on your machine.

## Sending a transaction

A session says whose wallet it is, but does not keep that wallet connected. So get the wallet ready first:

1. `const { ready, dialog } = useWallet()`, and put `dialog` somewhere on the page.
2. `await ready(wallet)` connects this one wallet of the account. It opens the dialog only when the wallet app does not come back by itself, and answers false when the person closes it.
3. `await transact(config, wallet, call)` tries the call out, has the wallet send it on Ethereum, and waits until it is in a block. Once it is sent, it waits for as long as the page is open, even when the connection is gone for a while.
4. When that throws, `whyNot(error, reasons)` says why, in words for the person. `reasons` has yours for the contract's own errors.

`apps/names/src/islands/useEns.ts` does all of this.
