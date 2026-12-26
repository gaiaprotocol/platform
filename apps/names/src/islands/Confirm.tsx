import type { ReactNode } from "react";

/** Asks once more, in place. */
export function Confirm({
  question,
  children,
  yes,
  no = "Keep it",
  busy,
  wait = false,
  onYes,
  onNo,
}: {
  question: string;
  children: ReactNode;
  yes: string;
  no?: string;
  busy: boolean;
  /** Whether it is too early for a yes. */
  wait?: boolean;
  onYes: () => void;
  onNo: () => void;
}) {
  return (
    <div className="mt-6 border border-line bg-surface p-5 text-left">
      <p className="font-medium">{question}</p>
      <div className="mt-1 max-w-prose text-sm leading-relaxed text-muted">{children}</div>
      <div className="mt-4 flex flex-wrap gap-3">
        <button type="button" className="btn btn-action" disabled={busy || wait} onClick={onYes}>
          {yes}
        </button>
        <button type="button" className="btn btn-line" disabled={busy} onClick={onNo}>
          {no}
        </button>
      </div>
    </div>
  );
}
