/**
 * One sign-in covers all of our apps, and none of them can read its cookie. This is the name of a
 * cookie that they can read. It says which sign-in this browser has, and whether our apps cover what
 * others write there. It changes when either of them does, so an app that shows or keeps something
 * can tell whether that still belongs to whoever looks at it. It gives nobody anything.
 */
export const MARK = "gaia_seat";
export const markOf = (session: string, covered: boolean) =>
  covered ? `${session}-covered` : session;

/** Which sign-in a browser has, by the cookies that its pages can read. */
export const markIn = (cookies: string): string | undefined =>
  cookies
    .split("; ")
    .find((cookie) => cookie.startsWith(`${MARK}=`))
    ?.slice(MARK.length + 1);
