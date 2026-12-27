import { type Message, type Reaction, REACTIONS } from "@gaiaprotocol/valhalla";
import { Ban, Copy, Flag, Reply, Undo2 } from "lucide-react";
import { ask, react, say, useKnown } from "../lib/valhalla.ts";
import { nameOf } from "../lib/words.ts";
import { answer } from "./replying.ts";
import {
  closeSheet,
  confirm,
  openSheet,
  Row,
  SheetButtons,
  SheetRows,
  SheetText,
} from "./Sheet.tsx";

export function ReactionRow({
  message,
  give,
}: {
  message: Message;
  give: (emoji: Reaction | null) => void;
}) {
  const given = message.reactions?.find(({ mine }) => mine)?.emoji;
  return (
    <div className="grid grid-cols-8 gap-1 px-3 pt-4 pb-1">
      {REACTIONS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          aria-label={`React with ${emoji}`}
          aria-pressed={given === emoji}
          onClick={() => give(given === emoji ? null : emoji)}
          className={`grid aspect-square place-items-center rounded-full text-[min(1.75rem,8.75vw)] leading-none active:scale-125 ${given === emoji ? "bg-accent/25" : ""} transition-transform`}
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}

/** Everything that can be done with a message. */
export function MessageMenu({ message }: { message: Message }) {
  const { room, seq, from, text } = message;
  const mine = useKnown((known) => known.me.id === from);
  const from_ = useKnown((known) => known.people.get(from));

  const then = (work: () => void) => () => {
    closeSheet();
    work();
  };
  return (
    <>
      <ReactionRow message={message} give={(emoji) => then(() => void react(message, emoji))()} />
      <SheetRows>
        <Row icon={Reply} onClick={then(() => answer(message))}>
          Reply
        </Row>
        {text !== undefined && (
          <Row icon={Copy} onClick={then(() => void copy(text))}>
            Copy
          </Row>
        )}
        {mine && (
          <Row
            icon={Undo2}
            red
            onClick={() =>
              confirm({
                title: "Take this message back?",
                body: "It goes away for everyone in the chat. They see that something was taken back.",
                yes: "Take it back",
                onYes: () => void ask("unsend", { room, seq }),
              })
            }
          >
            Take back
          </Row>
        )}
        {!mine && (
          <Row icon={Flag} red onClick={() => askToReport(message, nameOf(from_))}>
            Report
          </Row>
        )}
        {!mine && (
          <Row icon={Ban} red onClick={() => askToBlock(from, nameOf(from_))}>
            {`Block ${nameOf(from_)}`}
          </Row>
        )}
      </SheetRows>
    </>
  );
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    say("Copied.");
  } catch {
    say("This browser did not let us copy it.");
  }
}

export function askToReport({ room, seq, from }: Message, name: string) {
  const report = async (block: boolean) => {
    closeSheet();
    const reported = await ask("report", { room, seq });
    if (block) await ask("block", { who: from, on: true });
    if (reported) say("Thank you. It is being looked at.");
  };
  openSheet(
    <>
      <SheetText title="Report this message?">
        <p>
          An AI checks it against the house rules, and hides it if it breaks them. If three people
          report it, it is hidden right away.
        </p>
        <p>{`Nobody at Gaia reads it, and ${name} does not learn who reported it.`}</p>
      </SheetText>
      <SheetButtons>
        <button type="button" className="dark-button text-error" onClick={() => void report(false)}>
          Report
        </button>
        <button type="button" className="dark-button text-error" onClick={() => void report(true)}>
          {`Report and block ${name}`}
        </button>
        <button type="button" className="dark-button" onClick={closeSheet}>
          Cancel
        </button>
      </SheetButtons>
    </>,
  );
}

export const askToBlock = (who: number, name: string) =>
  confirm({
    title: `Block ${name}?`,
    body: "You no longer see what they write, in any chat, and they cannot write to you. Nobody tells them.",
    yes: "Block",
    onYes: () => void ask("block", { who, on: true }),
  });

/** Our own pages open without a question. */
export function isOurs(link: string): boolean {
  const { protocol, hostname } = new URL(link);
  return (
    protocol === "https:" &&
    ["gaia.cc", "gaiaprotocol.com"].some(
      (ours) => hostname === ours || hostname.endsWith(`.${ours}`),
    )
  );
}

/** Says where a link leads before it opens: many who write to NFT holders want their wallets. */
export function askAboutLink(link: string) {
  // As the browser understands it, so that letters from other alphabets show for what they are.
  const { href, hostname } = new URL(link);
  openSheet(
    <>
      <SheetText title={`Open ${hostname}?`}>
        <p className="rounded-lg bg-bg px-3 py-2 text-[0.8125rem] break-all text-fg">{href}</p>
        <p>
          This is not one of our pages. Never enter your seed phrase anywhere, and sign only what
          you understand.
        </p>
      </SheetText>
      <SheetButtons>
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="dark-button"
          onClick={closeSheet}
        >
          Open it
        </a>
        <button
          type="button"
          className="dark-button"
          onClick={() => {
            closeSheet();
            void copy(href);
          }}
        >
          Copy the link
        </button>
        <button type="button" className="dark-button" onClick={closeSheet}>
          Cancel
        </button>
      </SheetButtons>
    </>,
  );
}
