import { animate, stagger } from "animejs";

export const calm = matchMedia("(prefers-reduced-motion: reduce)");

/** Bring elements in one after another. */
export function reveal(elements: Iterable<Element>, { gap = 28, delay = 0, distance = 18 } = {}) {
  const list = [...elements] as HTMLElement[];
  if (!list.length || calm.matches) return;
  animate(list, {
    opacity: [0, 1],
    translateY: [distance, 0],
    duration: 520,
    delay: stagger(gap, { start: delay }),
    ease: "outQuint",
  });
}
