import type { ComponentProps } from "react";

const LEAVES =
  "M7.6 19.3Q5.38 18.12 3.6 19.9Q5.82 21.08 7.6 19.3ZM5.6 16.4Q4.01 14.39 1.7 15.5Q3.29 17.51 5.6 16.4ZM5 12.7Q4.22 10.19 1.6 10.3Q2.38 12.81 5 12.7ZM5.6 9Q5.72 6.35 3.2 5.5Q3.08 8.15 5.6 9ZM7.5 6Q8.9 3.88 7.3 1.9Q5.9 4.02 7.5 6Z";

/** A laurel wreath, in the manner of Lucide. */
export function Laurel({ strokeWidth = 1.6, ...rest }: ComponentProps<"svg">) {
  const half = (
    <>
      <path d="M11.1 20.7C7.4 19.6 5 16.4 5 12.6c0-2.6.9-4.9 2.5-6.6" />
      <path stroke="none" fill="currentColor" d={LEAVES} />
    </>
  );
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {half}
      <g transform="matrix(-1 0 0 1 24 0)">{half}</g>
    </svg>
  );
}
