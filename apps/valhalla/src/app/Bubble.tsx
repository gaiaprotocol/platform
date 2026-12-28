import type { Message, Photo, Reaction, ReactionCount, Room } from "@gaiaprotocol/valhalla";
import {
  Check,
  CheckCheck,
  CircleAlert,
  Clock3,
  Ellipsis,
  EyeOff,
  Reply,
  SmilePlus,
  X,
} from "lucide-react";
import { memo, type ReactNode, type SyntheticEvent, useRef } from "react";
import type { Shown } from "../lib/arrange.ts";
import { useGod } from "../lib/gods.ts";
import { messageAt } from "../lib/known.ts";
import { dropFromOutbox, editAgain, sendAgain } from "../lib/outbox.ts";
import type { Outgoing } from "../lib/outgoing.ts";
import { useOwnPhoto, usePhoto } from "../lib/photo.ts";
import { app, react, useKnown } from "../lib/valhalla.ts";
import { isOnlyEmoji, lineOf, nameOf, partsOf, timeOf } from "../lib/words.ts";
import { useTouches } from "./hooks.ts";
import { askAboutLink, isOurs, MessageMenu, ReactionRow } from "./MessageMenu.tsx";
import { RemoteImage } from "./RemoteImage.tsx";
import { answer } from "./replying.ts";
import { closeSheet, openSheet } from "./Sheet.tsx";

/** Links from someone new lead nowhere until this person says yes to them. */
function Words({ text, room }: { text: string; room: Room["id"] }) {
  const isInvited = useKnown((known) => known.rooms.get(room)?.invited);
  if (isInvited) return text;
  return partsOf(text).map((part, i) =>
    "link" in part ? (
      <a
        key={i}
        href={part.link}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="underline decoration-accent/60 underline-offset-3"
        onClick={(event) => {
          if (isOurs(part.link)) return;
          event.preventDefault();
          askAboutLink(part.link);
        }}
      >
        {part.link}
      </a>
    ) : (
      part.text
    ),
  );
}

/** How far a message of one's own has come. */
function Way({ message, seen }: { message: Shown; seen: boolean }) {
  const { outgoing } = message;
  const [Icon, label] = outgoing?.error
    ? ([CircleAlert, "Not sent"] as const)
    : outgoing
      ? ([Clock3, "On its way"] as const)
      : seen
        ? ([CheckCheck, "Read"] as const)
        : ([Check, "Sent"] as const);
  return <Icon className="size-3.75 text-accent" strokeWidth={2} aria-label={label} />;
}

function When({
  message,
  mine,
  seen,
  className,
}: {
  message: Shown;
  mine: boolean;
  seen: boolean;
  className: string;
}) {
  return (
    <time
      dateTime={new Date(message.at).toISOString()}
      className={`inline-flex items-center gap-0.75 text-[0.6875rem] leading-4 whitespace-nowrap tabular-nums ${mine ? "text-[#d8c69c]" : "text-faint"} ${className}`}
    >
      {timeOf(message.at)}
      {mine && <Way message={message} seen={seen} />}
    </time>
  );
}

function Quote({ room, seq, jump }: { room: number; seq: number; jump: (seq: number) => void }) {
  const quoted = useKnown((known) => messageAt(known.messages.get(room), seq));
  const name = useKnown((known) =>
    !quoted ? "" : quoted.from === known.me.id ? "You" : nameOf(known.people.get(quoted.from)),
  );
  const blocked = useKnown((known) => known.me.blocked.includes(quoted?.from ?? 0));
  const line = blocked ? lineOf({ gone: "blocked" }) : quoted ? lineOf(quoted) : "Earlier message";
  return (
    <button
      type="button"
      onClick={() => jump(seq)}
      className="-mx-1 mb-1.5 block w-[calc(100%+0.5rem)] max-w-[16.375rem] rounded-[5px] border-l-[2.5px] border-accent bg-accent/10 px-2.5 pt-1.25 pb-1.5 text-left text-[0.84375rem] text-muted"
    >
      {name && <b className="block text-[0.78125rem] font-semibold text-accent">{name}</b>}
      <span className="block truncate">{line}</span>
    </button>
  );
}

function GodCard({ id, mine }: { id: number; mine: boolean }) {
  const on = app.use((now) => now.on);
  const god = useGod(id, on);
  return (
    <a
      href={`https://gods.gaia.cc/god/${id}`}
      target="_blank"
      rel="noopener noreferrer"
      className="block w-[13.375rem]"
    >
      <RemoteImage
        address={god?.thumbnail}
        isAsking={on && god === undefined}
        className="relative h-[8.375rem] bg-raised"
        fit="object-cover object-[50%_11%]"
      />
      <span className="block px-3.25 pt-2 pb-2.25 text-[0.90625rem] font-semibold">
        {`God #${id}`}
        <small
          className={`block text-[0.78125rem] font-normal ${mine ? "text-[#d9c79f]" : "text-muted"}`}
        >
          {god?.type ?? (god === null ? "Not found" : "…")}
        </small>
      </span>
    </a>
  );
}

/** A photo that fills the screen is still a part of its message, but touching it is not. */
const alone = (event: SyntheticEvent) => event.stopPropagation();

const MOST_WIDE = 256;
const MOST_TALL = 320;
/** Words under a photo are as wide as it is, and they need some room. */
const LEAST_WIDE = 180;

function PhotoFrame({
  width,
  height,
  address,
  isComing = false,
  children,
}: Omit<Photo, "id"> & {
  address: string | undefined;
  isComing?: boolean;
  children?: ReactNode;
}) {
  const viewer = useRef<HTMLDialogElement>(null);
  const scale = Math.min(MOST_WIDE / width, MOST_TALL / height);
  return (
    <>
      <button
        type="button"
        aria-label="Look at the photo"
        disabled={!address}
        onClick={() => viewer.current?.showModal()}
        className={`relative grid max-h-80 min-h-20 max-w-full place-items-center overflow-hidden bg-raised text-[0.8125rem] text-muted ${isComing ? "loading" : ""}`}
        style={{ width: Math.max(width * scale, LEAST_WIDE), aspectRatio: `${width} / ${height}` }}
      >
        {address ? (
          <img src={address} alt="" draggable={false} className="size-full object-cover" />
        ) : (
          children
        )}
      </button>
      <dialog
        ref={viewer}
        className="viewer"
        onPointerDown={alone}
        onPointerMove={alone}
        onPointerUp={alone}
        onPointerCancel={alone}
        onContextMenu={alone}
        onClick={() => viewer.current?.close()}
      >
        <img src={address} alt="" className="size-full object-contain" />
        <button
          type="button"
          aria-label="Close"
          className="tap fixed top-[max(0.75rem,env(safe-area-inset-top))] right-3 bg-black/50"
        >
          <X className="size-6" aria-hidden="true" />
        </button>
      </dialog>
    </>
  );
}

function SentPhoto({ photo }: { photo: Photo }) {
  const on = app.use((now) => now.on);
  const shown = usePhoto(photo.id, on);
  return (
    <PhotoFrame
      {...photo}
      address={shown.state === "there" ? shown.address : undefined}
      isComing={shown.state === "loading"}
    >
      {shown.state === "gone" && "Not there any more"}
      {shown.state === "failed" && "No connection"}
    </PhotoFrame>
  );
}

function OwnPhoto({ photo }: { photo: NonNullable<Outgoing["photo"]> }) {
  return <PhotoFrame {...photo} address={useOwnPhoto(photo.jpeg)} />;
}

function Reactions({ message, mine }: { message: Message; mine: boolean }) {
  const toggle = ({ emoji, mine: given }: ReactionCount) =>
    void react(message, given ? null : emoji);
  return (
    <div className={`flex flex-wrap gap-1.25 pt-px pb-0.5 ${mine ? "mr-2 justify-end" : "ml-2"}`}>
      {message.reactions?.map((one) => (
        <button
          key={one.emoji}
          type="button"
          aria-pressed={one.mine}
          aria-label={`${one.emoji} ${one.count}`}
          onClick={() => toggle(one)}
          className={`rounded-full px-2.25 py-0.75 text-[0.78125rem] tabular-nums shadow-[inset_0_0_0_1px_rgb(200_164_93/0.22)] ${one.mine ? "bg-accent/20 text-fg" : "bg-raised text-muted"}`}
        >
          {`${one.emoji} ${one.count}`}
        </button>
      ))}
    </div>
  );
}

function NotSent({ outgoing }: { outgoing: Outgoing }) {
  return (
    <p className="mr-2 flex flex-wrap items-center justify-end gap-x-3 text-[0.8125rem] text-error">
      <span>{outgoing.error}</span>
      <button type="button" className="py-1 font-semibold" onClick={() => sendAgain(outgoing)}>
        Try again
      </button>
      {outgoing.text !== undefined && (
        <button type="button" className="py-1 font-semibold" onClick={() => editAgain(outgoing)}>
          {outgoing.photo ? "Without the photo" : "Edit"}
        </button>
      )}
      <button
        type="button"
        className="py-1 font-semibold"
        onClick={() => dropFromOutbox(outgoing.id)}
      >
        Delete
      </button>
    </p>
  );
}

/**
 * Bars about as long as the words that this account does not get. The eye says that nothing is on
 * its way.
 */
function Covered({ seq, lines }: { seq: number; lines: number }) {
  return (
    <span className="flex w-56 max-w-full gap-2 py-0.75" role="img" aria-label="Covered for you">
      <EyeOff className="mt-1 size-3.75 flex-none text-accent" strokeWidth={1.75} />
      <span className="flex-1">
        {Array.from({ length: lines }, (_, i) => (
          <span
            key={i}
            className="bar my-1.5"
            style={{ width: `${((seq * 37 + i * 53) % 45) + (i === lines - 1 ? 30 : 55)}%` }}
          />
        ))}
      </span>
    </span>
  );
}

/** For those who listen to the screen. They cannot hold a message like others do. */
const MoreForListeners = ({ menu }: { menu: () => void }) => (
  <button type="button" className="sr-only [@media(hover:hover)]:hidden" onClick={menu}>
    More
  </button>
);

/** What a mouse finds next to a message. */
function Tools({ message, menu }: { message: Message; menu: () => void }) {
  const give = (emoji: Reaction | null) => {
    closeSheet();
    void react(message, emoji);
  };
  const tools = [
    {
      label: "React",
      Icon: SmilePlus,
      use: () => openSheet(<ReactionRow message={message} give={give} />),
    },
    { label: "Reply", Icon: Reply, use: () => answer(message) },
    { label: "More", Icon: Ellipsis, use: menu },
  ];
  return (
    <span className="hidden items-center self-center opacity-0 group-hover:opacity-100 focus-within:opacity-100 [@media(hover:hover)]:flex">
      {tools.map(({ label, Icon, use }) => (
        <button
          key={label}
          type="button"
          aria-label={label}
          title={label}
          onClick={use}
          className="grid size-8 place-items-center rounded-full text-faint hover:bg-raised hover:text-fg"
        >
          <Icon className="size-4.5" strokeWidth={1.75} aria-hidden="true" />
        </button>
      ))}
    </span>
  );
}

interface Props {
  message: Shown;
  room: Room["id"];
  mine: boolean;
  /** Someone else has read it. */
  seen: boolean;
  /** The last one of a turn points to who said it. */
  last: boolean;
  jump: (seq: number) => void;
}

/** One message. */
export const Bubble = memo(function Bubble({ message, room, mine, seen, last, jump }: Props) {
  const { seq, text, photo, god, reply, reactions, covered, outgoing } = message;
  const isOpen = !covered && !outgoing;
  const menu = () => isOpen && openSheet(<MessageMenu message={message} />);
  const touches = useTouches({ held: menu, swiped: isOpen ? () => answer(message) : undefined });
  const isLarge = text !== undefined && !photo && god === undefined && isOnlyEmoji(text);
  const isPicture = Boolean(photo ?? outgoing?.photo) || god !== undefined;
  const when = (className: string) => (
    <When message={message} mine={mine} seen={seen} className={className} />
  );

  const corner = last ? (mine ? "rounded-br-[5px]" : "rounded-bl-[5px]") : "";
  const look = isLarge ? "" : `bubble ${mine ? "bubble-mine" : ""} ${corner}`;
  return (
    <div
      data-seq={outgoing ? undefined : seq}
      className={`group flex w-full flex-col gap-0.75 rounded-lg ${mine ? "items-end" : "items-start"}`}
    >
      <div className={`flex max-w-full gap-1 ${mine ? "flex-row-reverse" : ""}`}>
        <div
          {...touches}
          className={`holdable touch-pan-y ${look} ${isPicture ? "overflow-hidden" : isLarge ? "py-1" : "px-3.25 pt-2 pb-2.25"}`}
        >
          {reply !== undefined && (
            <div className={isPicture ? "px-3.25 pt-2" : ""}>
              <Quote room={room} seq={reply} jump={jump} />
            </div>
          )}
          {photo && <SentPhoto photo={photo} />}
          {outgoing?.photo && !photo && <OwnPhoto photo={outgoing.photo} />}
          {god !== undefined && <GodCard id={god} mine={mine} />}
          {covered && <Covered seq={seq} lines={covered.lines} />}
          {text !== undefined && (
            <div
              className={
                isLarge
                  ? "text-[2.75rem] leading-none"
                  : `text-base leading-[1.34] whitespace-pre-wrap ${isPicture ? "flow-root w-0 min-w-full px-3.25 pt-2 pb-2.25" : ""}`
              }
            >
              {isLarge ? text : <Words text={text} room={room} />}
              {!isLarge && when("float-right mt-1.75 -mr-0.75 -mb-1 ml-2.5")}
            </div>
          )}
          {text === undefined && isPicture && !covered && (
            <span className="absolute right-2 bottom-2 rounded-full bg-black/55 px-2 py-0.5">
              {when("!text-fg")}
            </span>
          )}
          {covered && when("float-right -mt-1")}
          {isLarge && <span className="flex justify-end pt-1">{when("")}</span>}
        </div>
        {isOpen && <Tools message={message} menu={menu} />}
        {isOpen && <MoreForListeners menu={menu} />}
      </div>
      {reactions && <Reactions message={message} mine={mine} />}
      {outgoing?.error && <NotSent outgoing={outgoing} />}
    </div>
  );
});
