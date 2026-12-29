import type { LucideIcon } from "lucide-react";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Store } from "@gaiaprotocol/social/store";
import { app } from "../lib/valhalla.ts";

interface Sheet {
  content: ReactNode;
  /** It was opened inside, and may show what only those inside know. */
  inside: boolean;
}

const sheet = new Store<{ open?: Sheet | undefined }>({});

/** Shows something over the screen. There is only one at a time. */
export const openSheet = (content: ReactNode) =>
  sheet.set({ open: { content, inside: app.get().place === "inside" } });
export const closeSheet = () => sheet.set({ open: undefined });

export function SheetHost() {
  const open = sheet.use((now) => now.open);
  const isInside = app.use((now) => now.place === "inside");
  const dialog = useRef<HTMLDialogElement>(null);
  /** Stays in sight while it slides away. */
  const [last, setLast] = useState<Sheet>();
  const pressed = useRef(false);
  const shown = open ?? last;
  const isLost = Boolean(shown?.inside) && !isInside;

  // Before what comes next wants the keyboard. Nothing gets it while the sheet is open.
  useLayoutEffect(() => {
    if (!open || isLost) return dialog.current?.close();
    setLast(open);
    if (!dialog.current?.open) dialog.current?.showModal();
  }, [open, isLost]);
  // It belongs to the screen under it, and whoever swipes back leaves that.
  useEffect(() => {
    addEventListener("popstate", closeSheet);
    return () => removeEventListener("popstate", closeSheet);
  }, []);

  return (
    <dialog
      ref={dialog}
      className="sheet"
      onClose={closeSheet}
      onPointerDown={(event) => {
        pressed.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        // Selecting words can also end beside the sheet, and that is not a tap there.
        if (pressed.current && event.target === event.currentTarget) closeSheet();
      }}
    >
      {!isLost && shown?.content}
    </dialog>
  );
}

/** A question, or something to read. */
export function SheetText({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="px-5 pt-6 pb-4">
      <h2 className="text-lg font-semibold text-balance">{title}</h2>
      {children && (
        <div className="mt-2 grid gap-2 text-[0.9375rem] leading-relaxed text-muted">
          {children}
        </div>
      )}
    </div>
  );
}

export const SheetButtons = ({ children }: { children: ReactNode }) => (
  <div className="grid gap-2.5 px-5 pt-1 pb-3">{children}</div>
);

/** Things to do. */
export const SheetRows = ({ children }: { children: ReactNode }) => (
  <div className="rows mx-3 mt-3 bg-surface">{children}</div>
);

export function Row({
  icon: Icon,
  children,
  end,
  red = false,
  onClick,
}: {
  icon?: LucideIcon;
  children: ReactNode;
  end?: ReactNode;
  red?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className={red ? "text-error" : ""}>
      {Icon && <Icon className="size-5 flex-none" strokeWidth={1.75} aria-hidden="true" />}
      <span className="min-w-0 flex-1">{children}</span>
      {end !== undefined && <span className="flex-none text-muted">{end}</span>}
    </button>
  );
}

/** Asks before something that cannot be undone, or that others will notice. */
export function confirm({
  title,
  body,
  yes,
  onYes,
}: {
  title: string;
  body: ReactNode;
  yes: string;
  onYes: () => void;
}) {
  openSheet(
    <>
      <SheetText title={title}>{body}</SheetText>
      <SheetButtons>
        <button
          type="button"
          className="dark-button text-error"
          onClick={() => {
            closeSheet();
            onYes();
          }}
        >
          {yes}
        </button>
        <button type="button" className="dark-button" onClick={closeSheet}>
          Cancel
        </button>
      </SheetButtons>
    </>,
  );
}
