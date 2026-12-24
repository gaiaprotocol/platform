/** "January 21, 2025" */
export const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en", { dateStyle: "long" });

/** What went wrong, in words for the person who pressed the button. */
export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "That did not work. Try again.";
