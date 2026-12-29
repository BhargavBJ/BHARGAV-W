import { animate } from "animejs";
import { anywhere, firstCracks, randomCracks, type Cracks } from "./cracks";
import { BACKDROP, CARVE, CHUNKS, FULLSCREEN, LEAF_TILE, SPHERE, VEINS } from "./shaders";

/** Everything here is a plain number, so anime.js can animate it directly. */
export interface Pose {
  x: number; y: number; r: number; // centre and radius in CSS pixels
  mix: number; // 0 marble and gold, 1 black stone and gold
  grow: number; // how far the cracks have run
  open: number; // how wide they gape
  heat: number;
  yaw: number; // turn it by changing this
  quiet: number; // 1 the full pattern in the slab, less while someone is reading
}

export interface Stage {
  pose: Pose;
  /** Eased pointer position, -0.5 to 0.5 from the middle of the window. */
  sway: { x: number; y: number };
  onFrame: (() => void) | null;
  /** Whether gold has crept over this point of the page. */
  gilded(x: number, y: number): boolean;
  /** Whether any gold is on the screen at all. */
  golden(): boolean;
  /** Morph the sphere into a new break. */
  strike(): void;
  destroy(): void;
}

const SPIN = 0.085; // radians per second at rest

// Left alone, the screen slowly turns to gold, starting from the pointer.
const GILD_AFTER = 60; // seconds
const GILD_FOR = 150;
const DRAIN = 2.6;

let sessionQuality = 1; // kept if the page is left and opened again
const PIXELS = 3e6; // the most the canvas ever draws
const LEAST = 0.45; // of the full resolution
const STRIPS = 8; // each face of a new stone is carved in this many goes, so no frame is held up

interface Stone { texture: WebGLTexture | null; unit: number; lean: number[] }
type Matrix = number[][];
const times = (a: Matrix, b: Matrix) => a.map((row) => [0, 1, 2].map((j) => row[0] * b[0][j] + row[1] * b[1][j] + row[2] * b[2][j]));
/** Roll the sphere as if a finger moved x to the right and y down across its front, in radians. */
function roll(m: Matrix, x: number, y: number): Matrix {
  const angle = Math.hypot(x, y);
  if (!angle) return m;
  const [a, b] = [y / angle, x / angle], c = Math.cos(angle), s = Math.sin(angle), t = 1 - c; // about the axis (a, b, 0)
  return times([[t * a * a + c, t * a * b, s * b], [t * a * b, t * b * b + c, -s * a], [-s * b, s * a, c]], m);
}
/** Stop rounding errors from skewing it. */
function tidy([u, v]: Matrix): Matrix {
  const unit = (w: number[]) => { const l = Math.hypot(...w); return w.map((n) => n / l); };
  const a = unit(u), d = a[0] * v[0] + a[1] * v[1] + a[2] * v[2], b = unit(v.map((n, i) => n - d * a[i]));
  return [a, b, [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]];
}

/** Returns null where there is no graphics chip to draw with, and calls giveUp if the one there is cannot keep up. */
export function createStage(canvas: HTMLCanvasElement, pose: Pose, calm: MediaQueryList, giveUp: () => void): Stage | null {
  const context = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance", failIfMajorPerformanceCaveat: true });
  if (!context?.getExtension("EXT_color_buffer_float")) return null;
  const gl = context;
  const named = gl.getExtension("WEBGL_debug_renderer_info"); // some browsers draw in software without saying so
  if (/swiftshader|llvmpipe|basic render|software/i.test(String(gl.getParameter(named ? named.UNMASKED_RENDERER_WEBGL : gl.RENDERER)))) return null;

  function begin(fragment: string) {
    const made = gl.createProgram()!;
    for (const [type, source] of [[gl.VERTEX_SHADER, FULLSCREEN], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(made, shader);
    }
    gl.linkProgram(made);
    return made;
  }
  function program(made: WebGLProgram) {
    if (!gl.getProgramParameter(made, gl.LINK_STATUS)) {
      const logs = gl.getAttachedShaders(made)!.map((shader) => gl.getShaderInfoLog(shader)).join("\n");
      throw new Error(`Shader failed: ${logs}`);
    }
    const places = new Map<string, WebGLUniformLocation | null>();
    return { made, at: (name: string) => {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(made, name));
      return places.get(name)!;
    } };
  }

  type Program = ReturnType<typeof program>;
  let carve: Program, chunks: Program, leaf: Program, veins: Program, backdrop: Program, sphere: Program;
  try {
    [carve, chunks, leaf, veins, backdrop, sphere] = [CARVE, CHUNKS, LEAF_TILE, VEINS, BACKDROP, SPHERE].map(begin).map(program); // begin them all first, so they compile side by side
  } catch (error) {
    console.error(error);
    return null;
  }
  gl.bindVertexArray(gl.createVertexArray());

  // The stone is carved and the gold leaf crumpled once; every frame only reads them.
  const target = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);

  const pieces = gl.createTexture();
  gl.activeTexture(gl.TEXTURE4);
  gl.bindTexture(gl.TEXTURE_CUBE_MAP, pieces);
  gl.texStorage2D(gl.TEXTURE_CUBE_MAP, 1, gl.RGBA16F, 512, 512);
  gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  let size = 512;
  function carveFace(stone: Stone, cracks: Cracks, face: number, strip = 0, strips = 1) {
    stone.lean = cracks.lean;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, stone.texture, 0);
    gl.viewport(0, 0, size, size);
    gl.useProgram(carve.made);
    gl.uniform1f(carve.at("uSize"), size);
    gl.uniform1i(carve.at("uFace"), face);
    gl.uniform4fv(carve.at("uLayer"), cracks.layer);
    gl.uniform4fv(carve.at("uStyle"), cracks.style);
    gl.uniform3fv(carve.at("uCentre"), cracks.centre);
    gl.uniform1fv(carve.at("uSlab"), cracks.slab);
    gl.uniform1fv(carve.at("uCover"), cracks.cover);
    gl.uniform4fv(carve.at("uBody"), cracks.body);
    gl.uniform3fv(carve.at("uFeel"), cracks.feel);
    gl.uniform4fv(carve.at("uFrom"), cracks.from);
    gl.uniform4fv(carve.at("uTo"), cracks.to);
    gl.uniform1i(carve.at("uPaths"), cracks.paths);
    gl.uniform4fv(carve.at("uGround"), cracks.ground);
    gl.uniform3fv(carve.at("uPull"), cracks.pull);
    gl.uniform3fv(carve.at("uAxis"), cracks.axis);
    gl.uniform3fv(carve.at("uSeed"), cracks.seed);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, (size / strips) * strip, size, size / strips);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (face < 5 || strip < strips - 1) return;
    gl.activeTexture(gl.TEXTURE0 + stone.unit);
    gl.generateMipmap(gl.TEXTURE_CUBE_MAP);
  }
  /** Decide in which order the crust gives way: by pure chance, region by region, as a rough sweep, or a mixture. */
  function breakUp() {
    const share = [Math.random(), Math.random() ** 2, Math.random() ** 3], sum = share[0] + share[1] + share[2];
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, 512, 512);
    gl.useProgram(chunks.made);
    gl.uniform1f(chunks.at("uSize"), 512);
    gl.uniform4f(chunks.at("uPlan"), 1 + 3.2 * Math.random() ** 1.5, share[0] / sum, share[1] / sum, share[2] / sum);
    gl.uniform3fv(chunks.at("uWay"), anywhere());
    gl.uniform3fv(chunks.at("uSeed"), anywhere().map((n) => n * 30));
    for (let face = 0; face < 6; face++) {
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + face, pieces, 0);
      gl.uniform1i(chunks.at("uFace"), face);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  const first = firstCracks();
  // Carve a sliver to see how fast this device is. The first go includes warming up, so time the second.
  const sliver = (strip: number) => {
    const from = performance.now();
    carveFace({ texture: pieces, unit: 4, lean: [] }, first, 0, strip, 8);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, new Float32Array(4)); // waits until it is done
    return performance.now() - from;
  };
  sliver(0);
  const pace = sliver(1);
  if (pace > 25) return null;
  size = pace > 6 || Math.min(innerWidth, innerHeight) < 700 ? 512 : 1024;
  const stones: Stone[] = [0, 2].map((unit) => { // the one on show, and a spare to carve the next break into
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, texture);
    gl.texStorage2D(gl.TEXTURE_CUBE_MAP, Math.log2(size) + 1, gl.RGBA16F, size, size);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    return { texture, unit, lean: [0, 0, 0, 0] };
  });
  for (let face = 0; face < 6; face++) carveFace(stones[0], first, face);

  function flatTexture(unit: number, format: number, width: number, height: number, wrap: number) {
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return texture;
  }
  const tile = flatTexture(3, gl.RGBA16F, 1024, 1024, gl.MIRRORED_REPEAT);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tile, 0);
  gl.useProgram(leaf.made);
  gl.uniform1f(leaf.at("uSize"), 1024);
  gl.viewport(0, 0, 1024, 1024);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  let slab: WebGLTexture | null = null, slabWidth = 0, slabHeight = 0, slabAt = -1;
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const pointer = { x: 0, y: 0 };
  const sway = { x: 0, y: 0 };
  const spin = { x: SPIN, y: 0 }; // radians per second, to the right and down
  const dragged = { x: 0, y: 0 };
  let facing: Matrix = roll([[1, 0, 0], [0, 1, 0], [0, 0, 1]], -0.3, 0.1), lastYaw = pose.yaw;
  let toward = pose.mix < 0.5 ? 1 : 0; // the theme the next change goes to
  let quality = sessionQuality, scale = 1;
  let drag: { x: number; y: number; far: number } | null = null;
  let turn = [1, 0, 0, 0, 1, 0, 0, 0, 1]; // view to stone, in columns

  function resize() {
    const enough = Math.max(1, Math.sqrt(PIXELS / (innerWidth * innerHeight)));
    scale = Math.min(Math.max(devicePixelRatio, 1.5), 1.75, enough) * quality; // more than the screen has, where that is cheap, for clean edges
    canvas.width = Math.round(innerWidth * scale);
    canvas.height = Math.round(innerHeight * scale);
    drawn = "";
    const fit = Math.min(1, Math.sqrt(620000 / (innerWidth * innerHeight))); // the pattern needs no more than this
    const width = Math.round(innerWidth * fit), height = Math.round(innerHeight * fit);
    if (width === slabWidth && height === slabHeight) return;
    gl.deleteTexture(slab);
    [slabWidth, slabHeight] = [width, height];
    slab = flatTexture(1, gl.RGBA16F, width, height, gl.CLAMP_TO_EDGE);
    slabAt = -1;
  }

  const BUSY = "a, button, input, textarea, .scroll";
  const over = (event: PointerEvent) => Math.hypot(event.clientX - pose.x, event.clientY - pose.y) < pose.r;
  const down = (event: PointerEvent) => {
    if (event.button || !over(event) || (event.target as Element).closest(BUSY)) return;
    drag = { x: event.clientX, y: event.clientY, far: 0 };
  };
  const move = (event: PointerEvent) => {
    if (event.clientX === hand.x && event.clientY === hand.y) return; // browsers repeat this when the page moves
    hand.x = event.clientX;
    hand.y = event.clientY;
    pointer.x = event.clientX / innerWidth - 0.5;
    pointer.y = event.clientY / innerHeight - 0.5;
    document.documentElement.classList.toggle("over-sphere", Boolean(drag) || (over(event) && !(event.target as Element).closest?.(BUSY)));
    if (!drag) return;
    const far = Math.max(drag.far, Math.hypot(event.clientX - drag.x, event.clientY - drag.y));
    if (far < 6) return; // a click can wobble a little
    dragged.x += (event.clientX - drag.x) / pose.r;
    dragged.y += (event.clientY - drag.y) / pose.r;
    drag = { x: event.clientX, y: event.clientY, far };
  };
  const up = (event: PointerEvent) => {
    if (drag && drag.far < 6 && event.type === "pointerup") strike();
    drag = null;
  };
  canvas.addEventListener("webglcontextlost", giveUp);
  addEventListener("resize", resize);
  addEventListener("pointerdown", down);
  addEventListener("pointermove", move);
  addEventListener("pointerup", up);
  addEventListener("pointercancel", up);

  /* ---------- turning to gold when nobody is there ---------- */

  const hand = { x: innerWidth / 2, y: innerHeight / 2 }; // the pointer, in CSS pixels
  const rest = { x: 0, y: 0 };
  const spread = { x: 0, y: 0, r: 0 }, drain = { x: 0, y: 0, r: 0, since: 0 };
  let active = Date.now(), returned = 0; // the wall clock, so time in another tab or asleep counts too
  const wake = (event: Event) => {
    if (event.type === "pointermove") { // a mouse trembling on the desk is not a person
      if (Math.hypot(hand.x - rest.x, hand.y - rest.y) < 4) return;
      Object.assign(rest, { x: hand.x, y: hand.y });
    }
    if (spread.r > 0 && Date.now() - returned < 1200) return; // let someone coming back see it first
    active = Date.now();
    if (spread.r > 0 && !drain.since) Object.assign(drain, { x: hand.x, y: hand.y, since: active });
  };
  const seen = () => { if (!document.hidden) returned = Date.now(); };
  const WAKING = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"];
  WAKING.forEach((name) => addEventListener(name, wake, { passive: true }));
  document.addEventListener("visibilitychange", seen);

  function gild() {
    const now = Date.now();
    if (drain.since) {
      const t = (now - drain.since) / 1000 / DRAIN;
      drain.r = 1.3 * t * t * (3 - 2 * Math.min(1, t));
      if (t >= 1) { spread.r = drain.r = drain.since = 0; active = Math.max(active, now - 1000); }
      return;
    }
    const t = Math.min(1, Math.max(0, (now - active) / 1000 - GILD_AFTER) / GILD_FOR);
    if (t > 0 && spread.r === 0) Object.assign(spread, { x: hand.x, y: hand.y });
    // so that wherever it starts, it takes the whole time to reach the furthest corner
    const far = Math.hypot(Math.max(spread.x, innerWidth - spread.x), Math.max(spread.y, innerHeight - spread.y)) / Math.hypot(innerWidth, innerHeight);
    spread.r = (far + 0.3) * Math.pow(t, 1.15);
  }
  function gilded(x: number, y: number) {
    const across = Math.hypot(innerWidth, innerHeight);
    return Math.hypot(x - spread.x, y - spread.y) / across < spread.r - 0.02
      && !(drain.r > 0 && Math.hypot(x - drain.x, y - drain.y) / across < drain.r);
  }

  const stage: Stage = { pose, sway, onFrame: null, gilded, golden: () => spread.r > 0, strike, destroy };

  /* ---------- breaking it again ---------- */

  // The next stone is carved ahead of time, a strip a frame, so a click is answered at once.
  const wave = { at: 0 };
  let next: { cracks: Cracks; done: number } | null = null, ready = false, wanted = false;
  let running: ReturnType<typeof animate> | null = null;

  function strike() {
    if (pose.grow < 1) return; // still opening for the first time
    if (wave.at > 0 || !ready) { // hurry what is under way, then go again
      wanted = true;
      if (running) running.speed = 4;
      return;
    }
    wanted = false;
    if (calm.matches) { settle(); return; }
    spin.x += (Math.random() - 0.5) * 2.4; // the blow sets it turning
    spin.y += (Math.random() - 0.5) * 2.4;
    animate(pose, { heat: [{ to: 1.5, duration: 260 }, { to: 0, duration: 4200 }], ease: "outQuad" });
    running = animate(wave, { at: [0.001, 1], duration: 5200 + Math.random() * 1400, ease: "linear", onComplete: settle });
  }
  function carveNext() {
    if (ready || wave.at > 0 || pose.grow < 1) return;
    next ??= { cracks: randomCracks(anywhere()), done: 0 };
    for (let i = wanted ? 3 : 1; i > 0 && next.done < 6 * STRIPS; i--, next.done++) {
      carveFace(stones[1], next.cracks, Math.floor(next.done / STRIPS), next.done % STRIPS, STRIPS);
    }
    if (next.done < 6 * STRIPS) return;
    breakUp();
    next = null;
    ready = true;
    if (wanted) strike();
  }
  function settle() {
    stones.reverse();
    wave.at = 0;
    running = null;
    ready = false;
    drawn = "";
  }

  let frame = 0, last = performance.now(), spent = 0, counted = 0, drawn = "";

  function draw(now: number) {
    frame = requestAnimationFrame(draw);
    const wait = now - last;
    if (wait < 9.5 && !drag) return; // on fast screens every other frame is plenty, unless it is in someone's hand
    const dt = Math.min(0.05, wait / 1000);
    last = now;
    const still = calm.matches;

    // Draw less on machines that cannot keep up, and stop altogether if even that is too much for them.
    if (wait < 1000 && !still) { // longer means the tab was away
      spent += wait;
      counted++;
      if (spent > 700 && counted > 2) {
        const each = spent / counted;
        spent = counted = 0;
        if (each > 45 && quality <= LEAST) { giveUp(); return; }
        if (each > 24 && quality > LEAST) {
          quality = sessionQuality = each > 60 ? LEAST : Math.max(LEAST, quality * 0.75);
          resize();
        }
      }
    }

    if (!still) {
      const ease = 1 - Math.exp(-dt * 6);
      sway.x += (pointer.x - sway.x) * ease;
      sway.y += (pointer.y - sway.y) * ease;
      gild();
    }
    if (dragged.x || dragged.y || drag) {
      facing = roll(facing, dragged.x, dragged.y);
      spin.x += (dragged.x / Math.max(dt, 0.008) - spin.x) * 0.35;
      spin.y += (dragged.y / Math.max(dt, 0.008) - spin.y) * 0.35;
      dragged.x = dragged.y = 0;
    } else if (!still) {
      facing = roll(facing, spin.x * dt, spin.y * dt);
      // it slows to a drift, but keeps going the way it was sent
      const speed = Math.hypot(spin.x, spin.y) || 1e-4, calmer = speed + (SPIN - speed) * (1 - Math.exp(-dt * 1.5));
      spin.x *= calmer / speed;
      spin.y *= calmer / speed;
    }
    facing = tidy(roll(facing, pose.yaw - lastYaw, 0));
    lastYaw = pose.yaw;
    if (pose.mix <= 0) toward = 1; else if (pose.mix >= 1) toward = 0;
    stage.onFrame?.();

    carveNext();

    if (still) { // nothing moves on its own, so only draw when something changed
      const now = JSON.stringify([pose, facing]);
      if (now === drawn) return;
      drawn = now;
    }

    const cx = (pose.x + sway.x * 22) * scale, cy = canvas.height - (pose.y + sway.y * 16) * scale, r = pose.r * scale;
    const time = still ? 40 : now / 1000 + 40;

    if (slabAt < 0 || time - slabAt > 0.066) { // it changes too slowly to need every frame
      slabAt = time;
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, slab, 0);
      gl.viewport(0, 0, slabWidth, slabHeight);
      gl.useProgram(veins.made);
      gl.uniform2f(veins.at("uSize"), slabWidth, slabHeight);
      gl.uniform2f(veins.at("uSpan"), (innerWidth / innerHeight) * 3, 3);
      gl.uniform1f(veins.at("uTime"), time);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    const creep = ({ at }: Program) => { // the same gold covers the slab and the sphere
      gl.uniform1i(at("uVeins"), 1);
      gl.uniform2f(at("uRes"), canvas.width, canvas.height);
      gl.uniform3f(at("uSpread"), spread.x * scale, canvas.height - spread.y * scale, spread.r);
      gl.uniform3f(at("uDrain"), drain.x * scale, canvas.height - drain.y * scale, drain.r);
      gl.uniform1f(at("uMix"), pose.mix);
      gl.uniform1f(at("uToward"), toward);
    };
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(backdrop.made);
    creep(backdrop);
    gl.uniform1i(backdrop.at("uTile"), 3);
    gl.uniform2f(backdrop.at("uCentre"), cx, cy);
    gl.uniform2f(backdrop.at("uLamp"), (sway.x + 0.5) * canvas.width, (0.5 - sway.y) * canvas.height);
    gl.uniform1f(backdrop.at("uScale"), scale);
    gl.uniform1f(backdrop.at("uQuiet"), pose.quiet);
    gl.uniform1f(backdrop.at("uRadius"), r);
    gl.uniform1f(backdrop.at("uGrow"), Math.min(1, pose.grow * 2));
    gl.uniform1f(backdrop.at("uHeat"), pose.heat);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.enable(gl.BLEND);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(cx - r * 1.22, cy - r * 1.22, r * 2.44, r * 2.44);
    gl.useProgram(sphere.made);
    creep(sphere);
    gl.uniform1i(sphere.at("uStone"), stones[0].unit);
    gl.uniform1i(sphere.at("uNext"), stones[1].unit);
    gl.uniform4fv(sphere.at("uLean"), stones[0].lean);
    gl.uniform4fv(sphere.at("uNextLean"), stones[1].lean);
    gl.uniform1f(sphere.at("uWave"), wave.at);
    gl.uniform1i(sphere.at("uChunks"), 4);
    gl.uniform2f(sphere.at("uCentre"), cx, cy);
    gl.uniform1f(sphere.at("uRadius"), r);
    gl.uniform1f(sphere.at("uGrow"), pose.grow);
    gl.uniform1f(sphere.at("uOpen"), pose.open);
    gl.uniform1f(sphere.at("uHeat"), pose.heat);
    gl.uniform1f(sphere.at("uTime"), still ? 0 : now / 1000);
    turn = roll(facing, 0, sway.y * 0.25).flat(); // rows of the turn are the columns of its inverse
    gl.uniformMatrix3fv(sphere.at("uTurn"), false, turn);
    const lx = -0.48 + sway.x * 0.7, ly = 0.66 - sway.y * 0.6, lz = 0.62, l = Math.hypot(lx, ly, lz);
    gl.uniform3f(sphere.at("uLight"), lx / l, ly / l, lz / l);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
  }

  function destroy() {
    cancelAnimationFrame(frame);
    running?.cancel();
    document.documentElement.classList.remove("over-sphere");
    canvas.removeEventListener("webglcontextlost", giveUp);
    removeEventListener("resize", resize);
    removeEventListener("pointerdown", down);
    removeEventListener("pointermove", move);
    removeEventListener("pointerup", up);
    removeEventListener("pointercancel", up);
    WAKING.forEach((name) => removeEventListener(name, wake));
    document.removeEventListener("visibilitychange", seen);
    for (const { made } of [carve, chunks, leaf, veins, backdrop, sphere]) gl.deleteProgram(made);
    for (const { texture } of stones) gl.deleteTexture(texture);
    gl.deleteTexture(slab);
    gl.deleteTexture(tile);
    gl.deleteTexture(pieces);
    gl.deleteFramebuffer(target);
  }

  resize();
  frame = requestAnimationFrame(draw);
  return stage;
}
