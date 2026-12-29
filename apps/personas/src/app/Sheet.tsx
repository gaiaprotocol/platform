import { Dialog } from "@base-ui/react/dialog";
import { Store } from "@gaiaprotocol/social/store";
import { type ReactNode, useEffect, useState } from "react";
import { reasonOf } from "../lib/api.ts";
import { app } from "../lib/personas.ts";

interface Sheet {
  content: ReactNode;
  /** For writing, it takes more room. */
  kind?: "writer";
}

const sheet = new Store<{ open?: Sheet | undefined }>({});

/** Shows something over the screen. There is only one at a time. */
export const openSheet = (content: ReactNode, kind?: Sheet["kind"]) =>
  sheet.set({ open: { content, ...(kind ? { kind } : {}) } });
export const closeSheet = () => sheet.set({ open: undefined });

export function SheetHost() {
  const open = sheet.use((now) => now.open);
  const isInside = app.use((now) => now.place === "inside");
  /** Stays in sight while it goes away. */
  const [last, setLast] = useState<Sheet>();
  const shown = open ?? last;

  useEffect(() => {
    if (open) setLast(open);
  }, [open]);
  // It may have something of others in it, and it belongs to the screen under it.
  const life = app.use((now) => now.life);
  useEffect(() => {
    closeSheet();
    setLast(undefined);
  }, [isInside, life]);
  useEffect(() => {
    addEventListener("popstate", closeSheet);
    return () => removeEventListener("popstate", closeSheet);
  }, []);

  return (
    <Dialog.Root open={open !== undefined} onOpenChange={(isOpen) => isOpen || closeSheet()}>
      <Dialog.Portal>
        <Dialog.Backdrop className="backdrop" />
        <Dialog.Popup className={`sheet ${shown?.kind ?? ""}`}>{shown?.content}</Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Asks before something that cannot be undone, or says something that needs a moment. */
export function Question({
  title,
  children,
  yes,
  no = "Cancel",
  isOpen = false,
  onYes,
}: {
  title: string;
  children?: ReactNode;
  yes: string;
  no?: string;
  /** Something has to be chosen first. */
  isOpen?: boolean;
  /** Does it. The sheet closes once that has worked, and says so when it has not. */
  onYes: () => Promise<unknown> | void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await onYes();
      closeSheet();
    } catch (failure) {
      setError(reasonOf(failure));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="p-6">
      <Dialog.Title className="text-xl tracking-[-0.015em]">{title}</Dialog.Title>
      <div className="mt-2 text-muted">{children}</div>
      {error && (
        <p role="alert" className="mt-3 text-error">
          {error}
        </p>
      )}
      <div className="mt-6 grid gap-2.5">
        <button
          type="button"
          className="pill min-h-11"
          disabled={busy || isOpen}
          onClick={() => void run()}
        >
          {yes}
        </button>
        <button type="button" className="pill pill-line min-h-11" onClick={closeSheet}>
          {no}
        </button>
      </div>
    </div>
  );
}
