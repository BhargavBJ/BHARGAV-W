import { calm } from "./motion";

interface Flake {
  x: number; y: number; vx: number; vy: number;
  size: number; angle: number; turn: number; flip: number;
  life: number; fade: number; // fade is 0 for the flakes that always drift
}

/** Gold leaf drifting over the slab, shed by the pointer and thrown by a click. */
export function createDust(canvas: HTMLCanvasElement, isDark: () => boolean) {
  const c = canvas.getContext("2d")!;
  const between = (a: number, b: number) => a + Math.random() * (b - a);
  const flake = (x: number, y: number, more: Partial<Flake> = {}): Flake => ({
    x, y, vx: between(-6, 6), vy: between(-14, -4), size: between(1, 3), angle: between(0, 6.3),
    turn: between(-1, 1), flip: between(0, 6.3), life: 1, fade: 0, ...more,
  });

  let flakes: Flake[] = [];
  let frame = 0, last = performance.now(), px = 0, py = 0, travelled = 0;

  function resize() {
    const scale = Math.min(devicePixelRatio, 1.5);
    canvas.width = innerWidth * scale;
    canvas.height = innerHeight * scale;
    c.setTransform(scale, 0, 0, scale, 0, 0);
  }

  const move = (event: PointerEvent) => {
    if (event.pointerType !== "mouse") return;
    const dx = event.clientX - px, dy = event.clientY - py;
    px = event.clientX;
    py = event.clientY;
    travelled += Math.hypot(dx, dy);
    if (travelled < 16 || flakes.length > 160) return;
    travelled = 0;
    flakes.push(flake(px, py, { vx: dx * 1.2 + between(-14, 14), vy: dy * 1.2 + between(-14, 14), size: between(1.2, 3.4), fade: between(0.9, 1.7) }));
  };
  const click = (event: MouseEvent) => {
    if (!event.detail) return; // pressed with the keyboard
    for (let i = 0; i < 16; i++) {
      const angle = (i / 16) * 6.283 + between(-0.2, 0.2), force = between(60, 230);
      flakes.push(flake(event.clientX, event.clientY, {
        vx: Math.cos(angle) * force, vy: Math.sin(angle) * force, size: between(1.5, 4.5), turn: between(-6, 6), fade: between(1, 1.8),
      }));
    }
  };

  function draw(now: number) {
    frame = requestAnimationFrame(draw);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    c.clearRect(0, 0, innerWidth, innerHeight);
    const dark = isDark();
    flakes = flakes.filter((f) => f.life > 0);
    for (const f of flakes) {
      if (f.fade) {
        const drag = Math.exp(-dt * 2.4);
        f.vx *= drag;
        f.vy = f.vy * drag + (dark ? -14 : 22) * dt; // falls by day, rises by night
        f.life -= f.fade * dt;
      }
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.angle += f.turn * dt;
      f.flip += dt * (1 + Math.abs(f.turn));
      if (!f.fade && f.y < -10) { f.y = innerHeight + 10; f.x = between(0, innerWidth); }
      const glint = 0.5 + 0.5 * Math.sin(f.flip * 1.7);
      c.save();
      c.translate(f.x, f.y);
      c.rotate(f.angle);
      c.scale(1, 0.25 + 0.75 * Math.abs(Math.cos(f.flip))); // tumbling
      c.globalAlpha = Math.max(0, f.life) * (f.fade ? 0.95 : 0.35 + 0.4 * glint);
      c.fillStyle = dark ? `hsl(${37 + 10 * glint} 74% ${46 + 18 * glint}%)` : `hsl(${38 + 5 * glint} ${62 + 12 * glint}% ${38 + 24 * glint}%)`;
      c.beginPath(); // a torn scrap, not a square
      c.moveTo(-f.size, -f.size * 0.6);
      c.lineTo(f.size * 0.5, -f.size);
      c.lineTo(f.size, f.size * 0.3);
      c.lineTo(-f.size * 0.3, f.size);
      c.fill();
      c.restore();
    }
  }

  function start() {
    stop();
    if (calm.matches) return;
    resize();
    flakes = Array.from({ length: innerWidth < 800 ? 20 : 42 }, () => flake(between(0, innerWidth), between(0, innerHeight)));
    addEventListener("resize", resize);
    addEventListener("pointermove", move);
    addEventListener("click", click);
    last = performance.now();
    frame = requestAnimationFrame(draw);
  }
  function stop() {
    cancelAnimationFrame(frame);
    removeEventListener("resize", resize);
    removeEventListener("pointermove", move);
    removeEventListener("click", click);
    c.clearRect(0, 0, innerWidth, innerHeight);
  }
  start();
  calm.addEventListener("change", start);
  return () => { stop(); calm.removeEventListener("change", start); };
}
