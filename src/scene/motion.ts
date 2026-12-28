import { animate, stagger } from "animejs";

export const calm = matchMedia("(prefers-reduced-motion: reduce)");

/** Bring elements in one after another. */
export function reveal(elements: Iterable<Element>, { gap = 45, delay = 0, distance = 22 } = {}) {
  const list = [...elements] as HTMLElement[];
  if (!list.length || calm.matches) return;
  animate(list, {
    opacity: [0, 1],
    translateY: [distance, 0],
    duration: 800,
    delay: stagger(gap, { start: delay }),
    ease: "outQuint",
  });
}
