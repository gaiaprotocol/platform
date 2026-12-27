import { disconnectWallet, Providers, SignInDialog } from "@gaiaprotocol/wallet";
import { Smartphone, Wallet } from "lucide-react";
import { useRef } from "react";
import left from "../assets/god-111.webp";
import right from "../assets/god-110.webp";
import { install, isApple, isInsideApp } from "../lib/install.ts";
import { app, comeIn, type Place, signOut } from "../lib/valhalla.ts";
import { wagmiConfig } from "../lib/wallet.ts";
import { askToTakeAllBack } from "./erase.ts";
import { showInstall } from "./Invites.tsx";
import { Threshold } from "./Threshold.tsx";

/** What those who are not inside see. It brings the wallets along, so it loads only for them. */
export default function Door() {
  const place = app.use((now) => now.place);
  return (
    <Providers config={wagmiConfig}>
      <Threshold>
        <Seats />
        <section className="mt-auto pt-9">
          <Asking place={place} />
        </section>
      </Threshold>
    </Providers>
  );
}

/** Two who are there, and a seat between them. */
function Seats() {
  const god = "arch h-[7em] w-[5.5em] object-cover brightness-80 sepia-[0.26]";
  return (
    <div
      aria-hidden="true"
      className="mt-9 flex items-end justify-center gap-[1.25em] text-[min(1rem,4vw)]"
    >
      <img src={left.src} alt="" className={god} />
      <span className="h-[10.5em] w-[7.75em] rounded-[999px_999px_3px_3px] bg-linear-to-b from-accent/35 to-accent/5 shadow-[0_0_0_1.5px_var(--color-accent),0_0_0_6px_var(--color-bg),0_0_0_7px_var(--color-accent),0_0_60px_rgb(200_164_93/0.36)]" />
      <img src={right.src} alt="" className={god} />
    </div>
  );
}

const WORDS: Record<Exclude<Place, "opening" | "inside">, { title: string; body: string }> = {
  "signed-out": {
    title: "The messenger of the gods",
    body: "Connect the wallet that holds your god, and take your seat.",
  },
  "no-god": {
    title: "This seat waits for a god",
    body: "None of your wallets holds one of The Gods. If you have only just got yours, look again in a few minutes.",
  },
  "god-on-its-way": {
    title: "Your god is on its way",
    body: "Ethereum says that you hold one. Our own list gets it within a few minutes, and then this opens by itself.",
  },
  erased: {
    title: "You took everything back",
    body: "What you wrote is gone for everyone. If you come again, you start anew.",
  },
  "shut-out": {
    title: "Your seat was taken away",
    body: "Gaia shut this account out for breaking the house rules, and what it wrote is deleted. Do you think that this is a mistake? The house rules say how to reach us.",
  },
  "used-up": {
    title: "That was a lot for one day",
    body: "This account did more today than one person can, so Valhalla stays closed for it until tomorrow. What it wrote is still there.",
  },
  closed: {
    title: "Valhalla does not open right now",
    body: "We keep trying, and it opens by itself as soon as it can.",
  },
};

/** Where another wallet may lead inside. */
const isTheirs = (place: Place) =>
  place === "no-god" || place === "god-on-its-way" || place === "shut-out" || place === "used-up";

const LARGE = "min-h-13.5 w-full rounded-[15px] text-[1.0625rem]";

function Asking({ place }: { place: Place }) {
  if (place === "opening" || place === "inside") return null;
  const { title, body } = WORDS[place];
  return (
    <>
      <h2 className="text-[1.375rem] font-semibold tracking-[-0.01em] text-balance">{title}</h2>
      <p className="mx-auto mt-2 mb-5 max-w-[34ch] text-[0.96875rem] leading-normal text-balance text-muted">
        {body}
      </p>
      <div className="grid gap-2.5">
        {place === "signed-out" || place === "erased" ? (
          <SignIn />
        ) : (
          <button type="button" className={`gold-button ${LARGE}`} onClick={comeIn}>
            Look again
          </button>
        )}
        {place === "no-god" && (
          <a href="https://gods.gaia.cc" className={`dark-button ${LARGE}`}>
            Meet The Gods
          </a>
        )}
        {place === "shut-out" && (
          <a href="/rules" className={`dark-button ${LARGE}`}>
            Read the house rules
          </a>
        )}
      </div>
      {isTheirs(place) && (
        <button
          type="button"
          className="mt-3 px-4 py-2 text-[0.9375rem] font-semibold text-accent"
          onClick={() => void useAnotherWallet()}
        >
          Use another wallet
        </button>
      )}
      {place === "no-god" && (
        <p className="mt-3 text-[0.78125rem] text-balance text-faint">
          Were you here before? You can still{" "}
          <button type="button" className="underline underline-offset-3" onClick={askToTakeAllBack}>
            take back what you wrote
          </button>
          .
        </p>
      )}
    </>
  );
}

/** Valhalla needs the wallet only to know whose it is. */
const letGoOfWallet = () => disconnectWallet(wagmiConfig).catch(() => undefined);

async function useAnotherWallet() {
  if (await signOut()) await letGoOfWallet();
}

function signedIn() {
  void letGoOfWallet();
  comeIn();
}

function SignIn() {
  const dialog = useRef<HTMLDialogElement>(null);
  const installed = install.use((now) => now.installed);
  // An app on the home screen of an iPhone knows nothing of what someone did in Safari, so whoever
  // signs in there has to do it again. It is better to begin with the home screen.
  const isEarly = isApple && !installed && !isInsideApp;
  return (
    <>
      {isEarly && (
        <button type="button" className={`gold-button ${LARGE}`} onClick={showInstall}>
          <Smartphone className="size-5.5" strokeWidth={1.75} aria-hidden="true" />
          Put it on your home screen
        </button>
      )}
      <button
        type="button"
        className={`${isEarly ? "dark-button" : "gold-button"} ${LARGE}`}
        onClick={() => dialog.current?.showModal()}
      >
        <Wallet className="size-5.5" strokeWidth={1.75} aria-hidden="true" />
        {isEarly ? "Stay in the browser" : "Connect wallet"}
      </button>
      <p className="mt-1 text-[0.78125rem] text-balance text-faint">
        By continuing you accept the{" "}
        <a href="/rules/" className="underline underline-offset-3">
          terms and the house rules
        </a>
        .
      </p>
      <SignInDialog dialog={dialog} onSignedIn={signedIn} />
    </>
  );
}
