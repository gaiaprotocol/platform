/** 0x1234…abcd */
export const shortAddress = (address: string) => `${address.slice(0, 6)}…${address.slice(-4)}`;

export const sameAddress = (a: string | null | undefined, b: string | null | undefined) =>
  !!a && !!b && a.toLowerCase() === b.toLowerCase();

const percent = new Intl.NumberFormat("en", { style: "percent", maximumFractionDigits: 1 });

/** Share of the collection, as "4.2%" or "<0.1%". */
export const share = (count: number, total: number) =>
  count / total < 0.001 ? "<0.1%" : percent.format(count / total);

/** The god id in the address of a god page: /god/42, or /god/?id=42 where no Worker runs (astro dev). */
export function godIdFromLocation(location: Location): number | null {
  const match = /^\/god(?:-viewer)?\/(\d{1,4})\/?$/.exec(location.pathname);
  const id = match?.[1] ?? new URLSearchParams(location.search).get("id");
  return id && /^\d{1,4}$/.test(id) ? Number(id) : null;
}
