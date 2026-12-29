import type { God, Photo as PhotoInPost, Post } from "@gaiaprotocol/personas";
import { Store } from "@gaiaprotocol/social/store";
import { X } from "lucide-react";
import { useEffect, useRef } from "react";
import { onForget } from "../lib/forget.ts";
import { eyes } from "../lib/living.ts";
import { usePhoto } from "../lib/photo.ts";
import { languageOf, roomFor, whenOf } from "../lib/words.ts";
import { Eyes, Face, Name } from "./Gods.tsx";
import { Link } from "./Link.tsx";
import { Bars } from "./Words.tsx";

/** The most that fits over the face of a god in large letters. */
const LARGE_UP_TO = 90;
/** How large words stand over it. Eighty letters of Korean or Japanese take twice as much room. */
export const sizeOver = (text: string, usual: string) =>
  roomFor(text) > LARGE_UP_TO ? "text-[length:5.6cqi] rail:text-[length:4.4cqi]" : usual;

/** A god says it: the words go over its eyes, like the subtitles of a film. */
export function Proclaimed({ god, post, large }: { god: God; post: Post; large?: boolean }) {
  const { text = "", covered } = post;
  return (
    <Eyes
      god={god}
      className={`media @container ${
        large
          ? "max-rail:-mx-4 max-rail:aspect-390/230 max-rail:rounded-none rail:aspect-560/262"
          : "aspect-300/176 rail:aspect-560/262"
      }`}
    >
      <div className="shade" />
      <p
        lang={languageOf(text)}
        className={`proclaimed inset-x-4 bottom-3.5 rail:inset-x-6.5 rail:bottom-5 ${sizeOver(
          text,
          large
            ? "text-[1.6875rem] rail:text-[1.9375rem]"
            : "text-[1.3125rem] rail:text-[1.6875rem]",
        )}`}
      >
        {covered ? <Bars length={covered.length} isShort /> : text}
      </p>
    </Eyes>
  );
}

const FIGURE = eyes(920, 0.46, 0.4);
/** What a god wears that nobody would call a detail. */
const TELLING = ["Accessory", "Front Accessory", "Head", "Background Accessory", "Outer", "Hair"];

const wornBy = ({ parts, type }: God) => {
  const worn = TELLING.flatMap((category) => parts[category] ?? []).filter(
    (part) => !["None", "Background"].includes(part),
  );
  const [first, second] = worn;
  return [`${type}.`, [first, second?.toLowerCase()].filter(Boolean).join(", ")].join(" ").trim();
};

/** A god that someone shows, with no mask on. */
export function GodCard({ god }: { god: God }) {
  return (
    <Eyes
      god={god}
      aim={FIGURE}
      masked={false}
      className="media aspect-300/210 rail:aspect-560/300"
    >
      <div className="shade" />
      <button
        type="button"
        className="absolute inset-0 z-2 flex w-full items-end justify-between px-4.5 pb-3.5 text-left"
      >
        <span>
          <span className="block font-display text-[1.5625rem] leading-[1.15] font-medium">
            God #{god.id}
          </span>
          <span className="text-sm text-[#e4dbe9]">{wornBy(god)}</span>
        </span>
        <span className="rounded-full bg-white/17 px-3.75 text-sm leading-8.5 font-semibold backdrop-blur-[10px]">
          Tap {god.gender === "Man" ? "him" : "her"}
        </span>
      </button>
    </Eyes>
  );
}

const viewer = new Store<{ photo?: PhotoInPost | undefined }>({});
onForget(() => viewer.set({ photo: undefined }));

/** No taller than this for its width, so that one photo does not take the whole screen. */
const TALLEST = 0.8;

export function Photo({ photo }: { photo: PhotoInPost }) {
  const { address, failed } = usePhoto(photo);
  const shape = Math.max(TALLEST, photo.width / photo.height);
  return (
    <button
      type="button"
      className="media w-full"
      style={{ aspectRatio: shape }}
      aria-label="Look at the photo"
      disabled={!address}
      onClick={(event) => {
        event.stopPropagation();
        viewer.set({ photo });
      }}
    >
      {address ? (
        <img
          src={address}
          alt="Added by the writer"
          className="size-full animate-[rise_200ms] object-cover"
        />
      ) : failed ? (
        <span className="grid size-full place-items-center text-muted">
          The photo did not come through.
        </span>
      ) : (
        <span className="block size-full animate-breathe bg-raised" />
      )}
    </button>
  );
}

/** Where a photo is that was not sent here. */
export const CoveredPhoto = () => (
  <div className="media grid h-32 place-items-center bg-[repeating-linear-gradient(115deg,#1a1026_0_16px,#150c1f_16px_32px)] text-sm text-[#b79bd8]">
    Photo
  </div>
);

/** One photo over the whole screen. */
export function Viewer() {
  const photo = viewer.use((now) => now.photo);
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => viewer.set({ photo: undefined });
  useEffect(() => {
    if (photo) dialog.current?.showModal();
    else dialog.current?.close();
  }, [photo]);
  useEffect(() => {
    addEventListener("popstate", close);
    return () => removeEventListener("popstate", close);
  }, []);
  return (
    <dialog ref={dialog} className="viewer" aria-label="Photo" onClose={close} onClick={close}>
      {photo && <Large photo={photo} />}
      <button
        type="button"
        className="round fixed top-[max(0.75rem,env(safe-area-inset-top))] left-3 size-11 bg-black/50"
        aria-label="Close"
      >
        <X className="size-5.5" />
      </button>
    </dialog>
  );
}

function Large({ photo }: { photo: PhotoInPost }) {
  const { address } = usePhoto(photo);
  return address ? (
    <img src={address} alt="Added by the writer" className="size-full object-contain" />
  ) : null;
}

/** The post that another one is about. It is one link, so nothing in it is a link of its own. */
export function Quote({ post, isLink = true }: { post: Post; isLink?: boolean }) {
  const { by, text, covered, gone, photo, god, proclaimed } = post;
  if (gone)
    return (
      <p className="mt-2.75 rounded-2xl px-3.5 py-3 text-muted ring-1 ring-white/14 ring-inset">
        This post is not there any more.
      </p>
    );
  const look = "mt-2.75 block rounded-2xl px-3.5 pt-2.75 pb-3 ring-1 ring-white/14 ring-inset";
  const inside = (
    <>
      <span className="flex items-center gap-1.5">
        <Face god={by.god} size={22} />
        <Name person={by} />
        <span className="flex-none text-muted">· {whenOf(post.at)}</span>
      </span>
      {covered ? (
        <Bars length={covered.length} />
      ) : (
        text && (
          <span
            lang={languageOf(text)}
            className={`mt-1.25 line-clamp-6 text-base whitespace-pre-line wrap-anywhere ${
              proclaimed ? "font-semibold" : ""
            }`}
          >
            {text}
          </span>
        )
      )}
      {(photo || covered?.photo) && <span className="mt-1 block text-muted">Photo</span>}
      {god && <span className="mt-1 block text-muted">Shows God #{god.id}</span>}
    </>
  );
  return isLink ? (
    <Link
      to={{ at: "post", code: post.code }}
      className={`${look} transition-colors hover:bg-white/3`}
    >
      {inside}
    </Link>
  ) : (
    <blockquote className={look}>{inside}</blockquote>
  );
}
