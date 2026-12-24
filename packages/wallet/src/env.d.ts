/** What Vite fills in when it builds an app. */
interface ImportMetaEnv {
  readonly PUBLIC_GAIA_API?: string;
}

interface ImportMeta {
  readonly env?: ImportMetaEnv;
}
