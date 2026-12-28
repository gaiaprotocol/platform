import { LIMITS, type Message, type Room } from "@gaiaprotocol/valhalla";
import { ArrowUp, ImagePlus, Plus, Smile, Sparkles, X } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { isApple } from "../lib/install.ts";
import { placeOf } from "../lib/known.ts";
import { keepDraft, send, tellTyping } from "../lib/outbox.ts";
import type { Outgoing } from "../lib/outgoing.ts";
import { shrink, useOwnPhoto } from "../lib/photo.ts";
import { app, say, useKnown } from "../lib/valhalla.ts";
import { lineOf, nameOf } from "../lib/words.ts";
import { GodPicker } from "./GodPicker.tsx";
import { useTouch } from "./hooks.ts";
import { replying, stopAnswering } from "./replying.ts";
import { closeSheet, openSheet, Row, SheetRows } from "./Sheet.tsx";

type Picture = NonNullable<Outgoing["photo"]>;

const MOST_AT_ONCE = 6;
/** Letters that are left, once there are only a few. */
const FEW = 200;

const EMOJI = [
  ..."😀😄😁😆😅😂🙂😉😊😇🥰😍😘😜🤗🤔",
  ..."🤫😐🙄😏😴🤤😎🥳😢😭😤😡🤯😱🥶🤡",
  ..."👍👎👏🙌🙏🤝💪👋✌🤞👀🧠🔥✨⚡🌊",
  ..."❤💛💚💙💜🖤🎉🏆👑🏛🗿🌙🌞🍷🍕☕",
].map((emoji) => (/^[✌❤🏛]$/u.test(emoji) ? `${emoji}\uFE0F` : emoji));

/** Where people write. */
export function Composer({ to, room }: { to: Outgoing["to"]; room: Room }) {
  const place = useKnown((known) => placeOf(to, known));
  const covered = useKnown((known) => known.me.covered);
  const answering = replying.use((now) => now.to);
  const reply = answering?.room === room.id ? answering : undefined;
  const isTouch = useTouch();
  const text = app.use((now) => now.drafts[place] ?? "");
  const [pictures, setPictures] = useState<Picture[]>([]);
  const [isPicking, setPicking] = useState(false);
  const [isOpen, setOpen] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const aside = useRef<HTMLTextAreaElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const write = (words: string) => keepDraft(place, words);

  // React does not listen for this one.
  useEffect(() => {
    const { current: input } = files;
    const picked = () => setPicking(false);
    input?.addEventListener("cancel", picked);
    return () => input?.removeEventListener("cancel", picked);
  }, []);

  // As tall as what is in it, up to six lines.
  useLayoutEffect(() => {
    const { current: area } = field;
    if (!area) return;
    area.style.height = "0";
    area.style.height = `${Math.min(area.scrollHeight, 148)}px`;
  }, [text]);

  useEffect(() => {
    if (reply) field.current?.focus();
  }, [reply]);
  useEffect(() => stopAnswering, []);
  useEffect(() => {
    if (!isTouch) field.current?.focus();
  }, [isTouch, place]);

  const words = text.trim();
  const left = LIMITS.text - [...words].length;
  const isEmpty = !words && !pictures.length;

  const go = () => {
    if (isEmpty) return;
    if (left < 0)
      return say(`A message has at most ${LIMITS.text.toLocaleString("en")} characters.`);
    const answered = reply ? { reply: reply.seq } : {};
    const [first, ...others] = pictures;
    send(to, {
      ...answered,
      ...(words ? { text: words } : {}),
      ...(first ? { photo: first } : {}),
    });
    for (const photo of others) send(to, { photo });
    flushSync(() => {
      write("");
      setPictures([]);
      setOpen(false);
      stopAnswering();
    });
    dropLetter();
  };

  /**
   * The Korean keyboard of iPhones remembers the letter that it is putting together, also when the
   * field is empty again, and it puts the next one onto it: "ㄴ" after "가" becomes "간". In another
   * field it begins anew, so the focus goes there and comes straight back. The keyboard stays open.
   */
  const dropLetter = () => {
    if (!aside.current || document.activeElement !== field.current) return;
    aside.current.focus({ preventScroll: true });
    field.current?.focus({ preventScroll: true });
  };

  const take = async (chosen: Iterable<File> | null | undefined) => {
    const images = [...(chosen ?? [])].filter(({ type }) => type.startsWith("image/"));
    if (pictures.length + images.length > MOST_AT_ONCE)
      say(`You can send ${MOST_AT_ONCE} photos at a time.`);
    for (const file of images.slice(0, MOST_AT_ONCE)) {
      try {
        const picture = await shrink(file);
        setPictures((all) => (all.length < MOST_AT_ONCE ? [...all, picture] : all));
      } catch (error) {
        say(error instanceof Error ? error.message : "This picture cannot be sent.");
      }
    }
  };

  const insert = (emoji: string) => {
    const { selectionStart = text.length, selectionEnd = text.length } = field.current ?? {};
    write(text.slice(0, selectionStart) + emoji + text.slice(selectionEnd));
    requestAnimationFrame(() => {
      const at = selectionStart + emoji.length;
      field.current?.setSelectionRange(at, at);
    });
  };

  const showGod = () =>
    openSheet(
      <GodPicker
        title="Show one of your gods"
        choose={(god) => {
          closeSheet();
          send(to, { god, ...(reply ? { reply: reply.seq } : {}) });
          stopAnswering();
        }}
      />,
    );

  return (
    <form
      data-busy={isPicking || pictures.length > 0 || reply ? "" : undefined}
      onSubmit={(event) => {
        event.preventDefault();
        go();
      }}
      onDragOver={(event) => event.preventDefault()}
      onDrop={(event) => {
        event.preventDefault();
        void take(event.dataTransfer.files);
      }}
      // On a wide screen, with one line in it, it is as tall as the tabs next to it.
      className="foot gutter relative z-2 overflow-hidden pt-2.25 pb-[max(0.5625rem,env(safe-area-inset-bottom))] in-data-keyboard:pb-2.25 wide:pt-3 wide:pb-[calc(0.375rem+var(--below))]"
    >
      <div className="column px-3 wide:px-4">
        {reply && <Answering message={reply} />}
        {pictures.length > 0 && (
          <ul className="flex gap-2.5 overflow-x-auto pb-2.5">
            {pictures.map((picture, i) => (
              <Preview
                key={i}
                picture={picture}
                drop={() => setPictures((all) => all.filter((_, at) => at !== i))}
              />
            ))}
          </ul>
        )}
        {/* The first button stands below the faces, and the field below the messages. */}
        <div className="flex items-end gap-2.5">
          <button
            type="button"
            aria-label="Send something else"
            className="-mx-0.5 grid h-10 w-9 flex-none place-items-center text-accent"
            onClick={() =>
              openSheet(
                <SheetRows>
                  <Row
                    icon={ImagePlus}
                    onClick={() => {
                      closeSheet();
                      setPicking(true);
                      files.current?.click();
                    }}
                  >
                    Photo
                  </Row>
                  <Row icon={Sparkles} onClick={showGod}>
                    One of your gods
                  </Row>
                </SheetRows>,
              )
            }
          >
            <Plus className="size-6" strokeWidth={1.75} aria-hidden="true" />
          </button>
          <div className="field flex flex-1 items-end">
            <textarea
              ref={field}
              value={text}
              rows={1}
              placeholder="Message"
              aria-label="Message"
              enterKeyHint={isTouch ? "enter" : "send"}
              autoCapitalize="sentences"
              className="scroll max-h-37 min-h-10 min-w-0 flex-1 resize-none bg-transparent py-2.25 pl-3.75 leading-5.5 outline-none wide:pl-3.25 placeholder:text-faint"
              onChange={(event) => {
                write(event.target.value);
                if ("room" in to && event.target.value && !covered) tellTyping(to.room);
              }}
              onFocus={() => {
                if (isTouch) setOpen(false);
              }}
              onPaste={(event) => {
                if (!event.clipboardData.files.length) return;
                event.preventDefault();
                void take(event.clipboardData.files);
              }}
              onKeyDown={(event) => {
                // While someone puts together a letter, as in Korean, Enter is part of that.
                const isComposing = event.nativeEvent.isComposing || event.keyCode === 229;
                if (event.key === "Escape") stopAnswering();
                if (event.key !== "Enter" || event.shiftKey || isTouch || isComposing) return;
                event.preventDefault();
                go();
              }}
            />
            {isApple && (
              <textarea
                ref={aside}
                tabIndex={-1}
                aria-hidden="true"
                className="pointer-events-none absolute size-px resize-none opacity-0"
              />
            )}
            {left < FEW && (
              <span
                className={`self-center text-xs tabular-nums ${left < 0 ? "text-error" : "text-faint"}`}
              >
                {left}
              </span>
            )}
            <button
              type="button"
              aria-label="Emoji"
              aria-expanded={isOpen}
              className={`grid size-10 flex-none place-items-center ${isOpen ? "text-accent" : "text-muted"}`}
              onClick={() => {
                if (isTouch) field.current?.blur();
                setOpen(!isOpen);
              }}
            >
              <Smile className="size-6" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
          <button
            type="submit"
            aria-label="Send"
            disabled={isEmpty}
            // The keyboard stays open for the next message.
            onPointerDown={(event) => event.preventDefault()}
            className="my-px grid size-9.5 flex-none place-items-center rounded-full bg-accent text-ink transition-opacity active:brightness-90 disabled:opacity-40"
          >
            <ArrowUp className="size-5.25" strokeWidth={2.4} aria-hidden="true" />
          </button>
        </div>
        {isOpen && (
          <div className="scroll mt-2.25 grid max-h-52 grid-cols-8 gap-0.5 sm:grid-cols-16">
            {EMOJI.map((emoji) => (
              <button
                key={emoji}
                type="button"
                aria-label={emoji}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => insert(emoji)}
                className="grid h-11 place-items-center rounded-lg text-2xl leading-none hover:bg-raised active:bg-raised"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}
      </div>
      <input
        ref={files}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(event) => {
          setPicking(false);
          void take(event.target.files);
          event.target.value = "";
        }}
      />
    </form>
  );
}

function Answering({ message }: { message: Message }) {
  const name = useKnown(({ me, people }) =>
    message.from === me.id ? "yourself" : nameOf(people.get(message.from)),
  );
  return (
    <div className="mb-2 flex animate-rise items-center gap-2 pl-1">
      <div className="min-w-0 flex-1 rounded-[5px] border-l-[2.5px] border-accent bg-accent/10 px-2.5 py-1 text-[0.84375rem] text-muted">
        <b className="block text-[0.78125rem] font-semibold text-accent">{`Answer to ${name}`}</b>
        <span className="block truncate">{lineOf(message)}</span>
      </div>
      <Close label="Do not answer this" onClick={stopAnswering} />
    </div>
  );
}

function Preview({ picture, drop }: { picture: Picture; drop: () => void }) {
  return (
    <li className="relative flex-none">
      <img
        src={useOwnPhoto(picture.jpeg)}
        alt="Goes along with your message"
        className="h-24 max-w-40 rounded-lg object-cover"
      />
      <span className="absolute -top-1 -right-1">
        <Close label="Leave this photo out" onClick={drop} />
      </span>
    </li>
  );
}

function Close({ label, onClick }: { label: string; onClick: () => void }): ReactNode {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="grid size-8 place-items-center rounded-full bg-raised text-muted"
    >
      <X className="size-4.5" strokeWidth={2} aria-hidden="true" />
    </button>
  );
}
