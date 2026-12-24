/** "January 21, 2025" */
export const longDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en", { dateStyle: "long" });

/** "3:05 PM", where the person is */
export const timeOfDay = (iso: string) =>
  new Date(iso).toLocaleTimeString("en", { timeStyle: "short" });

/** What went wrong, in words for the person who pressed the button. */
export const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "That did not work. Try again.";
