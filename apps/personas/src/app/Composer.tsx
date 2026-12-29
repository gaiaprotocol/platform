import { Menu } from "@base-ui/react/menu";
import {
  AUDIENCES,
  type Audience,
  type Draft,
  type God,
  LIMITS,
  type Post,
} from "@gaiaprotocol/personas";
import type { Shrunk } from "@gaiaprotocol/social/shrink";
import { lengthOf } from "@gaiaprotocol/social/words";
import { Check, Drama, Earth, Image, UserRound, X } from "lucide-react";
import { type ClipboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { reasonOf } from "../lib/api.ts";
import { onForget } from "../lib/forget.ts";
import { canSpeak, write } from "../lib/acts.ts";
import { say, useYou } from "../lib/personas.ts";
import { sendPhoto, shrink, useOwnPhoto } from "../lib/photo.ts";
import { postAt, usePost } from "../lib/posts.ts";
import { endOf, languageOf, shortNameOf } from "../lib/words.ts";
import { GodPicker } from "./GodPicker.tsx";
import { Eyes, Face } from "./Gods.tsx";
import { Quote } from "./Media.tsx";
import { closeSheet, openSheet } from "./Sheet.tsx";
import { Bars } from "./Words.tsx";

/** What someone is about to post. */
interface Sketch {
  text: string;
  proclaimed: boolean;
  god?: God | undefined;
  photo?: Shrunk | undefined;
  audience?: Audience | undefined;
}
const EMPTY: Sketch = { text: "", proclaimed: false };

/** What someone began to write and closed. It is only kept for as long as this page is open. */
const begun = new Map<string, Sketch>();
onForget(() => begun.clear());

/** Opens the place where people write. */
export const compose = (sketch?: Partial<Sketch>) => {
  if (sketch) begun.set("", { ...EMPTY, ...begun.get(""), ...sketch });
  openSheet(<Writer isAlone />, "writer");
};
export const answer = (code: string) =>
  openSheet(<Writer key={code} answers={code} isAlone />, "writer");
export const quote = (code: string) =>
  openSheet(<Writer key={code} quotes={code} isAlone />, "writer");

const WHO: Record<Audience, string> = {
  all: "Everyone can answer",
  followed: "Those you follow can answer",
  nobody: "Nobody can answer",
};

interface WriterProps {
  /** The codes of the posts that this answers or is about. */
  answers?: string;
  quotes?: string;
  /** It is all there is in the sheet over the screen. */
  isAlone?: boolean;
  children?: ReactNode;
}

export function Writer({ answers, quotes, isAlone = false }: WriterProps) {
  const you = useYou();
  const place = `${answers ? `answers ${answers}` : ""}${quotes ? `quotes ${quotes}` : ""}`;
  const [sketch, setSketch] = useState<Sketch>(() => (isAlone && begun.get(place)) || EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  /** The same for as long as it is the same post, so that sending it twice makes one. */
  const id = useRef<string>(undefined);
  const sentPhoto = useRef<{ photo: Shrunk; id: string }>(undefined);
  const area = useRef<HTMLTextAreaElement>(null);

  const { text, proclaimed, god, photo, audience } = sketch;
  const change = (by: Partial<Sketch>) => {
    const next = { ...sketch, ...by };
    setSketch(next);
    setError(undefined);
    id.current = undefined;
    if (isAlone) begun.set(place, next);
  };
  const forget = () => {
    begun.delete(place);
    id.current = undefined;
    setSketch(EMPTY);
  };

  useGrowing(area, text);
  const most = proclaimed ? LIMITS.proclaim : LIMITS.text;
  const length = lengthOf(text.trim());
  const hasMore = Boolean(photo || god || quotes);
  const canPost = !busy && length <= most && (length > 0 || (hasMore && !proclaimed));

  const post = async () => {
    if (!canSpeak()) return;
    setBusy(true);
    setError(undefined);
    try {
      if (photo && sentPhoto.current?.photo !== photo)
        sentPhoto.current = { photo, id: (await sendPhoto(photo.jpeg)).id };
      id.current ??= crypto.randomUUID();
      const draft: Draft = {
        id: id.current,
        text,
        ...(proclaimed ? { proclaimed } : {}),
        ...(god ? { god: god.id } : {}),
        ...(photo && sentPhoto.current ? { photo: sentPhoto.current.id } : {}),
        ...(audience ? { audience } : {}),
        ...(answers ? { answers } : {}),
        ...(quotes ? { quotes } : {}),
      };
      await write(draft);
      forget();
      if (isAlone) closeSheet();
      say(answers ? "Your answer is there." : "Your post is there.");
    } catch (failure) {
      setError(reasonOf(failure));
    } finally {
      setBusy(false);
    }
  };

  const person = you?.person;
  if (!person?.god) return null;
  const label = answers
    ? "Post your answer"
    : quotes
      ? "Say something about it"
      : "What does your god say?";
  const mutedUntil = you && you.mutedUntil > Date.now() ? you.mutedUntil : 0;
  const send = (className: string) => (
    <button
      type="button"
      className={`pill ${className}`}
      disabled={!canPost || mutedUntil > 0}
      onClick={() => void post()}
    >
      {busy ? "Posting…" : answers ? "Answer" : "Post"}
    </button>
  );
  return (
    <div className={isAlone ? "" : "border-b border-line"}>
      {isAlone && (
        <button
          type="button"
          className="round absolute top-[max(0.625rem,env(safe-area-inset-top))] left-3 z-5 bg-bg/50 backdrop-blur-sm"
          aria-label="Close"
          onClick={closeSheet}
        >
          <X className="size-5" aria-hidden="true" />
        </button>
      )}
      {/* Next to the keyboard of a phone there is no room for it. */}
      {isAlone &&
        send("absolute top-[max(0.625rem,env(safe-area-inset-top))] right-3 z-5 rail:hidden")}
      {isAlone && (
        <div
          className={`overflow-hidden transition-[height] duration-500 ease-soft ${
            proclaimed
              ? "h-62.5 rail:h-70"
              : "h-[calc(3.5rem+max(0px,env(safe-area-inset-top)-0.625rem))]"
          }`}
        >
          {proclaimed && (
            <Eyes god={person.god} className="h-62.5 animate-[rise_300ms] rail:h-70">
              <div className="shade" />
              <p
                lang={languageOf(text)}
                className={`proclaimed inset-x-7 bottom-5.5 ${
                  text
                    ? "text-[1.5625rem] rail:text-[1.8125rem]"
                    : "text-[1.375rem] font-medium text-white/55"
                }`}
              >
                {text || "Type, and your god says it"}
              </p>
            </Eyes>
          )}
        </div>
      )}
      {answers && isAlone && <Answered code={answers} />}
      <div className="grid grid-cols-[44px_minmax(0,1fr)] gap-3 px-4 pt-3.25 pb-2.75">
        <Face god={person.god} />
        <div>
          <textarea
            ref={area}
            rows={isAlone ? 2 : 1}
            value={text}
            placeholder={label}
            aria-label={label}
            // It is what they came for.
            autoFocus={isAlone}
            disabled={busy}
            lang={languageOf(text)}
            className={`mt-2 block max-h-65 w-full resize-none bg-transparent text-xl leading-7 tracking-[-0.01em] placeholder:text-[#81778d] focus:outline-none ${isAlone ? "min-h-14" : ""}`}
            onChange={(event) => change({ text: event.target.value })}
            onKeyDown={(event) => {
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && canPost) void post();
            }}
            onPaste={(event) => void takePasted(event, (found) => change({ photo: found }))}
          />
          {photo && <OwnPhoto photo={photo} onRemove={() => change({ photo: undefined })} />}
          {god && (
            <div className="relative mt-3 flex items-center gap-3 rounded-2xl bg-raised p-3">
              <Face god={god} size={48} className="[--gap:var(--color-raised)]" />
              <b>God #{god.id}</b>
              <Remove label="Do not show this god" onClick={() => change({ god: undefined })} />
            </div>
          )}
          {quotes && <Quoted code={quotes} />}
          {error && (
            <p role="alert" className="mt-3 text-error">
              {error}
            </p>
          )}
          {mutedUntil > 0 && (
            <p className="mt-3 text-error">
              Several of your posts were hidden, so you cannot post until {endOf(mutedUntil)}.
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-y-2">
            <button
              type="button"
              aria-pressed={proclaimed}
              title="Your god says it: up to 80 characters over its face"
              className={
                isAlone
                  ? `mr-2 flex h-8.5 flex-none items-center gap-1.75 rounded-full pr-3.5 pl-2.5 text-sm max-[359px]:pr-2.5 font-semibold ring-1 transition-colors ring-inset ${
                      proclaimed
                        ? "bg-action/34 text-[#ead9ff] ring-accent/55"
                        : "text-muted ring-white/22"
                    }`
                  : `${TOOL} -ml-2`
              }
              onClick={() => {
                if (!isAlone) {
                  setSketch(EMPTY);
                  return compose({ text, proclaimed: true, photo: undefined, god: undefined });
                }
                change({ proclaimed: !proclaimed, photo: undefined, god: undefined });
              }}
            >
              <Drama className="size-5" strokeWidth={1.9} aria-hidden="true" />
              <span className={isAlone ? "max-[359px]:sr-only" : "sr-only"}>Proclaim</span>
            </button>
            <PhotoTool
              disabled={proclaimed || busy}
              onPhoto={(found) => change({ photo: found })}
              onError={setError}
            />
            <GodTool disabled={proclaimed || busy} onGod={(found) => change({ god: found })} />
            {isAlone && !answers && you && !you.official && (
              <AudienceTool
                audience={audience ?? you.audience}
                onChange={(chosen) => change({ audience: chosen })}
              />
            )}
            <Left length={length} most={most} isLast={isAlone} />
            {send(isAlone ? "max-rail:hidden" : "")}
          </div>
        </div>
      </div>
    </div>
  );
}

const TOOL =
  "round flex-none text-accent disabled:opacity-40 disabled:hover:bg-transparent [&>svg]:size-5";

/** Makes a field as tall as what is in it, where browsers do not do that by themselves. */
function useGrowing(area: { current: HTMLTextAreaElement | null }, text: string) {
  useEffect(() => {
    const { current: field } = area;
    if (!field) return;
    if (CSS.supports("field-sizing", "content")) {
      field.style.setProperty("field-sizing", "content");
      return;
    }
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight}px`;
  }, [area, text]);
}

/** Fills up as someone writes, and says how much is left when it is little. */
function Left({
  length,
  most,
  isLast,
}: {
  length: number;
  most: number;
  /** On a phone, nothing comes after it. */
  isLast: boolean;
}) {
  const left = most - length;
  const isOver = left < 0;
  return (
    <span
      className={`ml-auto flex items-center gap-2 rail:mr-3.5 ${isLast ? "" : "max-rail:mr-3.5"}`}
    >
      {left <= 20 && (
        <span className={`text-sm tabular-nums ${isOver ? "text-error" : "text-muted"}`}>
          {left}
        </span>
      )}
      <span
        role="img"
        aria-label={`${left} characters left`}
        className="size-6 rounded-full mask-[radial-gradient(circle_closest-side,transparent_71%,#000_75%)]"
        style={{
          background: `conic-gradient(${isOver ? "var(--color-error)" : "var(--color-accent)"} ${
            Math.min(1, length / most) * 100
          }%, #2b2338 0)`,
        }}
      />
    </span>
  );
}

const Remove = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button
    type="button"
    className="round absolute top-2 right-2 z-5 size-8 bg-black/60"
    aria-label={label}
    onClick={onClick}
  >
    <X className="size-4.5" aria-hidden="true" />
  </button>
);

function OwnPhoto({ photo, onRemove }: { photo: Shrunk; onRemove: () => void }) {
  const address = useOwnPhoto(photo.jpeg);
  return (
    <div className="media" style={{ aspectRatio: Math.max(0.8, photo.width / photo.height) }}>
      {address && <img src={address} alt="Your own" className="size-full object-cover" />}
      <Remove label="Take the photo away" onClick={onRemove} />
    </div>
  );
}

/** Whether they can post photos so far. If not, they hear from when on. */
function mayPostPhotos(from: number | null | undefined): boolean {
  if (from === null) say("You can post photos a day after your first post.");
  else if (from !== undefined && from > Date.now())
    say(`You can post photos from ${endOf(from)} on.`);
  else return true;
  return false;
}

function PhotoTool({
  disabled,
  onPhoto,
  onError,
}: {
  disabled: boolean;
  onPhoto: (photo: Shrunk) => void;
  onError: (error: string) => void;
}) {
  const you = useYou();
  const file = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className={TOOL}
        disabled={disabled}
        aria-label="Add a photo"
        title="Photo"
        onClick={() => mayPostPhotos(you?.photosFrom) && file.current?.click()}
      >
        <Image strokeWidth={1.9} aria-hidden="true" />
      </button>
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        onChange={async ({ target }) => {
          const [chosen] = target.files ?? [];
          // The same one can be chosen again after it was taken away.
          target.value = "";
          if (!chosen) return;
          await shrink(chosen).then(onPhoto, (failure: unknown) => onError(reasonOf(failure)));
        }}
      />
    </>
  );
}

async function takePasted(event: ClipboardEvent, onPhoto: (photo: Shrunk) => void) {
  const picture = [...event.clipboardData.files].find(({ type }) => type.startsWith("image/"));
  if (!picture) return;
  event.preventDefault();
  await shrink(picture).then(onPhoto, (failure: unknown) => say(reasonOf(failure)));
}

function GodTool({ disabled, onGod }: { disabled: boolean; onGod: (god: God) => void }) {
  const [isOpen, setOpen] = useState(false);
  const label = useId();
  return (
    <Menu.Root open={isOpen} onOpenChange={setOpen}>
      <Menu.Trigger
        className={TOOL}
        disabled={disabled}
        aria-label="Show a god"
        title="Show one of your gods"
      >
        <UserRound strokeWidth={1.9} aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="z-90 outline-hidden" side="bottom" align="start" sideOffset={6}>
          <Menu.Popup className="float w-72 p-3" aria-labelledby={label}>
            <p id={label} className="mb-2 px-1 font-semibold">
              Show one of your gods
            </p>
            <GodPicker
              onPick={(god) => {
                setOpen(false);
                onGod(god);
              }}
            />
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

function AudienceTool({
  audience,
  onChange,
}: {
  audience: Audience;
  onChange: (audience: Audience) => void;
}) {
  return (
    <Menu.Root>
      <Menu.Trigger className={TOOL} aria-label={WHO[audience]} title={WHO[audience]}>
        <Earth strokeWidth={1.9} aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner className="z-90 outline-hidden" side="bottom" align="start" sideOffset={6}>
          <Menu.Popup className="float w-72 py-2">
            <Menu.RadioGroup value={audience} onValueChange={(to: Audience) => onChange(to)}>
              {AUDIENCES.map((one) => (
                <Menu.RadioItem
                  key={one}
                  value={one}
                  closeOnClick
                  className="row cursor-pointer outline-hidden data-highlighted:bg-white/6"
                >
                  <span className="flex-1">{WHO[one]}</span>
                  <Menu.RadioItemIndicator>
                    <Check className="size-4.5 text-accent" aria-hidden="true" />
                  </Menu.RadioItemIndicator>
                </Menu.RadioItem>
              ))}
            </Menu.RadioGroup>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** The post that is being answered, above the answer. */
function Answered({ code }: { code: string }) {
  const post = usePost(code);
  if (!post) return null;
  const { by, text, covered } = post;
  return (
    <div className="relative grid grid-cols-[44px_minmax(0,1fr)] gap-3 px-4 pt-1">
      <span className="absolute top-13 -bottom-2 left-9.25 w-0.5 rounded-px bg-action" />
      <Face god={by.god} />
      <div className="pb-3">
        <b>{shortNameOf(by)}</b>
        {covered ? (
          <Bars length={covered.length} />
        ) : (
          <p
            lang={languageOf(text ?? "")}
            className="line-clamp-4 text-base whitespace-pre-line wrap-anywhere"
          >
            {text ?? "A picture"}
          </p>
        )}
      </div>
    </div>
  );
}

function Quoted({ code }: { code: string }) {
  const post: Post | undefined = postAt(code);
  // It is only there to look at.
  return post ? (
    <div inert>
      <Quote post={post} />
    </div>
  ) : null;
}
