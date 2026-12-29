import { Store } from "@gaiaprotocol/social/store";

/** What Chrome and Edge give an app that can be installed. */
interface InstallPrompt extends Event {
  prompt(): Promise<{ outcome: "accepted" | "dismissed" }>;
}

export interface Install {
  /** The app runs from the home screen or the dock. */
  installed: boolean;
  /** The browser can install it at a tap. */
  prompt?: InstallPrompt | undefined;
}

const browser = globalThis.navigator?.userAgent ?? "";

/** iPads say that they are Macs, but Macs have no touch screen. */
export const isApple =
  /iPhone|iPad|iPod/.test(browser) ||
  (/Macintosh/.test(browser) && (globalThis.navigator?.maxTouchPoints ?? 0) > 1);
export const isAndroid = /Android/.test(browser);
/** Browsers inside other apps, such as wallets, cannot install anything. */
export const isInsideApp =
  /MetaMask|Trust|CoinbaseWallet|Rainbow|OKApp|TokenPocket|FBAN|FBAV|Instagram|Line\/|KAKAOTALK|; wv\)/i.test(
    browser,
  ) ||
  (/iPhone|iPad/.test(browser) && !/Safari/.test(browser));

const STANDALONE = "(display-mode: standalone)";
const isInstalled = () =>
  globalThis.matchMedia?.(STANDALONE).matches ||
  (globalThis.navigator as { standalone?: boolean } | undefined)?.standalone === true;

export const install = new Store<Install>({ installed: isInstalled() });

// The browser offers this only once, soon after the page has loaded.
globalThis.addEventListener?.("beforeinstallprompt", (event) => {
  event.preventDefault();
  install.set({ prompt: event as InstallPrompt });
});
globalThis.addEventListener?.("appinstalled", () => install.set({ prompt: undefined }));

export async function installNow() {
  const { prompt } = install.get();
  install.set({ prompt: undefined });
  await prompt?.prompt();
}
