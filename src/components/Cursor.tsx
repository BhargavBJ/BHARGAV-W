import { useEffect, useRef } from "react";

/** A bead of gold in place of the arrow, for mouse users only. */
const Cursor = () => {
  const bead = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = bead.current!;
    const root = document.documentElement;
    const move = (event: PointerEvent) => {
      const mouse = event.pointerType === "mouse";
      root.classList.toggle("beaded", mouse);
      if (!mouse) return;
      const over = event.target instanceof Element ? event.target : null;
      node.style.translate = `${event.clientX}px ${event.clientY}px`;
      node.classList.toggle("link", Boolean(over?.closest("a, button")));
      node.classList.toggle("text", Boolean(over?.closest("input, textarea")));
    };
    const leave = () => root.classList.remove("beaded");
    addEventListener("pointermove", move);
    root.addEventListener("pointerleave", leave);
    return () => {
      removeEventListener("pointermove", move);
      root.removeEventListener("pointerleave", leave);
      leave();
    };
  }, []);

  return <div className="bead" ref={bead} aria-hidden="true"><i /></div>;
};

export default Cursor;
