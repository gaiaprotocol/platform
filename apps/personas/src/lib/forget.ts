/*
 * Someone else may sit down at this page: they sign in, someone signs out, or the mask goes on
 * again. Then nothing may be left of what the last one saw or began to write. Whatever remembers
 * anything of it says here how to forget it.
 */
const works = new Set<() => void>();
export const onForget = (work: () => void) => void works.add(work);

let life = 0;
/** Changes whenever everything is forgotten. What was asked for in another life is not for this one. */
export const lifeNow = () => life;

export function forgetAll() {
  life++;
  for (const work of works) work();
}
