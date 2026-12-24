/** What Vite fills in when it builds an app. */
interface ImportMetaEnv {
  readonly PUBLIC_GAIA_API?: string;
  readonly PUBLIC_ETHEREUM_RPC_URL?: string;
}

interface ImportMeta {
  readonly env?: ImportMetaEnv;
}
