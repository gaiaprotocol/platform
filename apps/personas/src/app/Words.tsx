import { Dialog } from "@base-ui/react/dialog";
import { addressIn, partsOf } from "@gaiaprotocol/personas/words";
import { languageOf } from "../lib/words.ts";
import { Link } from "./Link.tsx";
import { closeSheet, openSheet } from "./Sheet.tsx";

const LINK = "text-accent hover:underline";
const LONGEST = 42;

/** A link without what every link has, and not longer than it is worth. */
function shortened(link: string): string {
  const bare = link.replace(/^https?:\/\/(?:www\.)?/i, "").replace(/\/$/, "");
  return bare.length > LONGEST ? `${bare.slice(0, LONGEST)}…` : bare;
}

/** What someone wrote, with the links, #tags and @names in it. */
export function Words({ text, className }: { text: string; className?: string }) {
  return (
    <p
      lang={languageOf(text)}
      className={`wrap-anywhere whitespace-pre-line ${className ?? ""}`}
      dir="auto"
    >
      {partsOf(text).map((part, at) => {
        switch (part.kind) {
          case "tag":
            return (
              <Link key={at} to={{ at: "tag", tag: part.tag }} className={LINK}>
                {part.text}
              </Link>
            );
          case "name":
            return (
              <Link key={at} to={{ at: "name", name: part.name }} className={LINK}>
                {part.text}
              </Link>
            );
          case "link":
            return (
              <a
                key={at}
                href={part.text}
                target="_blank"
                rel="noopener noreferrer nofollow ugc"
                className={LINK}
                onClick={(event) => {
                  event.preventDefault();
                  openSheet(<Leaving link={part.text} />);
                }}
              >
                {shortened(part.text)}
              </a>
            );
          default:
            return part.text;
        }
      })}
    </p>
  );
}

/** Someone else wrote this link, so people see where it leads before they go there. */
function Leaving({ link }: { link: string }) {
  const address = addressIn(link);
  return (
    <div className="p-6">
      <Dialog.Title className="text-xl tracking-[-0.015em]">You are leaving Personas</Dialog.Title>
      <p className="mt-2 text-muted">This link leads to</p>
      <p className="mt-1 text-lg font-semibold wrap-anywhere">{address?.host}</p>
      <p className="mt-1 max-h-32 overflow-y-auto text-sm wrap-anywhere text-muted">{link}</p>
      <p className="mt-4 text-sm text-muted">
        Nobody at Gaia ever asks for your seed phrase, and no page needs it.
      </p>
      <div className="mt-6 grid gap-2.5">
        <a
          href={link}
          target="_blank"
          rel="noopener noreferrer nofollow ugc"
          className="pill min-h-11"
          onClick={closeSheet}
        >
          Open it
        </a>
        <button type="button" className="pill pill-line min-h-11" onClick={closeSheet}>
          Stay here
        </button>
      </div>
    </div>
  );
}

const A_LINE = 58;

/** As long as words that were not sent to this browser. */
export function Bars({ length, isShort = false }: { length: number; isShort?: boolean }) {
  const lines = Math.min(5, Math.max(1, Math.ceil(length / A_LINE)));
  const last = Math.max(12, Math.min(100, ((length - (lines - 1) * A_LINE) / A_LINE) * 100));
  return (
    <span
      className={`bars ${isShort ? "bars-light mx-auto w-3/5" : ""}`}
      role="img"
      aria-label={`${length} characters that are not sent to you`}
    >
      {Array.from({ length: lines }, (_, line) => (
        <i
          key={line}
          style={{ width: line === lines - 1 ? `${last}%` : `${94 + ((line * 5) % 7)}%` }}
        />
      ))}
    </span>
  );
}
