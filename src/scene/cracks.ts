// How the sphere is broken. A break is some ground (mountains, shifted plates, hairlines) and up to four layers
// of damage, each of a different kind. The CARVE shader turns it into stone.

type Vec = [number, number, number];

const PATH = 0; // forking fractures, grown here step by step
const RIFT = 1; // winding canyons with tributaries
const PLATES = 2; // gaps between drifting plates
const GONE = 3; // whole plates missing
const TORN = 4; // the crust peeled away over a region
const PITS = 5; // holes and craters of every size
const IMPACT = 6; // one great crater with fractures flying out of it
const SLASH = 7; // claw marks
const VALLEY = 8; // gold lying in the low ground between mountains

interface Layer {
  kind: number;
  scale: number; // how many features fit around the sphere
  width: number; // of a crack; for GONE and PITS the share of cells, for TORN and VALLEY how much is taken
  depth: number;
  warp: number; // how crooked
  gold: number; // 0 bare stone, about 0.5 patches, 1 filled
  steps: number; // terraced walls, 0 to 1
  rim: number; // height of the lip thrown up around it
  slab: number; // how unevenly the plates of this layer stand
  centre: Vec;
  cover: number; // the share of the planet it reaches
}
interface Break {
  layers: Layer[];
  mountains: number; peaks: number; // height and scale
  shift: number; // how far plates have moved up and down
  tilt: number; // and tipped over
  rough: number; // coarseness of the broken stone
  crumple: number; // of the gold
  hair: number; hairScale: number; // hairline cracks
  stretch: number; twist: number; axis: Vec; // pull and wring the whole pattern
  seed: Vec;
  paths: number[][]; // [x, y, z, width] at each end
}

export const MAX_LAYERS = 4, MAX_PATHS = 72;

export interface Cracks {
  layer: Float32Array; style: Float32Array; centre: Float32Array;
  from: Float32Array; to: Float32Array; paths: number;
  slab: Float32Array; cover: Float32Array; body: number[]; lean: number[]; ground: number[]; pull: number[]; feel: number[]; axis: Vec; seed: Vec;
}

/* ---------- chance ---------- */

let random = Math.random;
const between = (low: number, high: number) => low + random() * (high - low);
const maybe = (chance: number) => random() < chance;
const either = <T>(...options: T[]) => options[Math.floor(random() * options.length)];

const unit = (v: Vec): Vec => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const dot = (u: Vec, v: Vec) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
const cross = (u: Vec, v: Vec): Vec => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
const blend = (u: Vec, a: number, v: Vec, b: number): Vec => [u[0] * a + v[0] * b, u[1] * a + v[1] * b, u[2] * a + v[2] * b];
export function anywhere(): Vec {
  const z = between(-1, 1), turn = between(0, 2 * Math.PI), r = Math.sqrt(1 - z * z);
  return [r * Math.cos(turn), r * Math.sin(turn), z];
}
const near = (v: Vec, spread: number) => unit(blend(v, 1, anywhere(), spread));
const level = (v: Vec, up: Vec) => unit(blend(v, 1, up, -dot(v, up))); // the part of v that lies along the ground

/* ---------- fractures that wander, thin out and fork ---------- */

function grow(paths: number[][], start: Vec, heading: Vec, length: number, width: number, wander: number, fork: number) {
  let at = start, way = level(heading, start), now = width;
  const steps = Math.max(2, Math.round(length / 0.1));
  for (let i = 0; i < steps && paths.length < MAX_PATHS; i++) {
    way = unit(blend(way, 1, cross(at, way), between(-wander, wander)));
    const stride = between(0.06, 0.14), next = unit(blend(at, Math.cos(stride), way, Math.sin(stride)));
    const after = width * Math.pow(1 - (i + 1) / steps, 0.7) * between(0.55, 1.35) + 0.004;
    paths.push([...at, now, ...next, after]);
    way = level(way, next);
    if (maybe(fork)) {
      const side = either(-1, 1) * between(0.5, 1.5);
      grow(paths, next, blend(way, 1, cross(next, way), side), (length * (1 - i / steps)) * between(0.35, 0.8), after * between(0.4, 0.85), wander, fork * 0.6);
    }
    at = next;
    now = after;
  }
}

/* ---------- the kinds of break ---------- */

const layer = (kind: number, more: Partial<Layer>): Layer => ({
  kind, scale: 2, width: 0.05, depth: 0.1, warp: between(0.2, 0.8), gold: between(0.85, 1.2), steps: 0, rim: between(0, 0.02),
  slab: between(0.02, 0.07), centre: anywhere(), cover: 1, ...more,
});
/** Thick slabs with gold between them: the look most of these are built on. */
const slabs = (more: Partial<Layer> = {}) => layer(PLATES, {
  scale: between(1, 1.8), width: between(0.07, 0.13), depth: between(0.18, 0.34), gold: between(0.95, 1.25), ...more,
});

type Recipe = (struck: Vec) => Partial<Break> & { layers: Layer[] };

const drifting: Recipe = () => ({ layers: [slabs()], shift: between(0.05, 0.1), hair: between(0.3, 1) });

const RECIPES: Recipe[] = [
  drifting,
  function islands() { // small slabs left standing in a sea of gold
    return { layers: [slabs({ scale: between(1.5, 2.6), width: between(0.12, 0.19), slab: between(0.05, 0.11) })], shift: between(0.03, 0.08), hair: between(0, 0.6) };
  },
  function strata() { // long layered shelves
    return { layers: [slabs({ scale: between(0.9, 1.5), width: between(0.05, 0.1), slab: between(0.05, 0.12) })], stretch: between(1.3, 2.6), shift: between(0.04, 0.09), hair: between(0.3, 1) };
  },
  function crazed() { // broken, and then the pieces broken again
    const scale = between(0.8, 1.3);
    return {
      layers: [slabs({ scale, width: between(0.1, 0.16) }), slabs({ scale: scale * between(2.2, 3.4), width: between(0.022, 0.045), depth: between(0.07, 0.16), slab: between(0.02, 0.06) })],
      shift: between(0.03, 0.07), hair: between(0, 0.5),
    };
  },
  function columns() { // like basalt, each one at its own height
    return {
      layers: [slabs({ scale: between(2.8, 4.6), width: between(0.014, 0.034), depth: between(0.1, 0.2), warp: between(0, 0.15), slab: between(0.12, 0.2) })],
      shift: 0.02, hair: 0, tilt: 0, rough: between(0.2, 0.6),
    };
  },
  function shattered(struck) { // a great hole, and shards all around it
    return {
      layers: [
        layer(IMPACT, { scale: between(1.6, 4), width: between(0.24, 0.5), depth: between(0.2, 0.36), steps: between(0.3, 1), rim: between(0.03, 0.07), centre: struck }),
        slabs({ scale: between(1.6, 2.8), width: between(0.03, 0.07) }),
      ],
      shift: between(0.04, 0.09), hair: between(0, 0.6),
    };
  },
  function continents(struck) { // half the crust gone, the rest coming apart
    return {
      layers: [
        layer(TORN, { scale: between(1.2, 2.6), width: between(0.8, 1.5), depth: between(0.14, 0.28), warp: between(0.4, 1), steps: between(0.3, 1), centre: near(struck, 0.6) }),
        slabs({ scale: between(1.3, 2.4), width: between(0.03, 0.08) }),
      ],
      shift: between(0.04, 0.09),
    };
  },
  function whirled() { // slabs wrung around like cloth
    return {
      layers: [slabs({ width: between(0.06, 0.11), slab: between(0.04, 0.1) })],
      twist: either(-1, 1) * between(1.1, 2.6), stretch: between(-0.3, 0.9), shift: between(0.03, 0.08), hair: between(0, 0.6),
    };
  },
  function missing() { // pieces fallen out of a thick shell
    return {
      layers: [layer(GONE, { scale: between(1, 2.4), width: between(0.42, 0.66), depth: between(0.18, 0.36), warp: between(0.2, 0.7), steps: either(0, between(0.4, 1)), rim: 0 })],
      shift: between(0.04, 0.1), hair: between(0.4, 1),
    };
  },
  function mountains() { // great ranges with seas of gold between them
    return {
      layers: [layer(VALLEY, { width: between(0.2, 0.32), depth: between(0.04, 0.09), gold: 1.2, rim: 0 })],
      mountains: between(0.09, 0.14), peaks: between(1.1, 2.6), stretch: between(-0.4, 1.2), hair: 0,
    };
  },
  function canyons() {
    return {
      layers: [layer(RIFT, { scale: between(0.8, 1.6), width: between(0.08, 0.15), depth: between(0.18, 0.34), warp: between(0.4, 1), steps: between(0.5, 1) }), slabs({ width: between(0.035, 0.07) })],
      mountains: between(0.02, 0.06), stretch: between(-0.4, 1),
    };
  },
  function fractured(struck) { // split from the point of impact, forking as it goes
    const paths: number[][] = [], arms = either(2, 3, 5, 6), way = anywhere();
    for (let i = 0; i < arms; i++) {
      const turn = (i / arms) * 2 * Math.PI + between(-0.5, 0.5), flat = level(way, struck);
      grow(paths, struck, blend(flat, Math.cos(turn), cross(struck, flat), Math.sin(turn)), between(1, 2.6), between(0.08, 0.18), between(0.3, 0.8), between(0.15, 0.4));
    }
    return { paths, layers: [layer(PATH, { depth: between(0.24, 0.36), steps: between(0, 0.8), rim: between(0, 0.04) }), slabs({ scale: between(1.4, 2.4), width: between(0.03, 0.07) })], shift: between(0.05, 0.1) };
  },
  function hollowed() { // eaten through with holes
    return {
      layers: [
        layer(PITS, { scale: between(1.3, 2.4), width: between(0.6, 0.95), depth: between(0.22, 0.36), rim: between(0.02, 0.06), gold: between(0.7, 1.1) }),
        layer(PITS, { scale: between(4, 8), width: between(0.3, 0.7), depth: between(0.06, 0.14), rim: between(0.01, 0.03) }),
      ],
      mountains: between(0, 0.04), stretch: either(0, between(0.3, 1.6)), shift: between(0.02, 0.07),
    };
  },
  function clawed(struck) {
    return {
      layers: [layer(SLASH, { scale: between(2.6, 5), width: between(0.06, 0.12), depth: between(0.2, 0.36), warp: between(0.1, 0.5), rim: between(0.02, 0.06), centre: struck }), slabs({ scale: between(1.4, 2.4), width: between(0.03, 0.07) })],
      shift: between(0.03, 0.08),
    };
  },
  function webbed() { // a dense net of gold
    const scale = between(1.8, 3);
    return {
      layers: [slabs({ scale, width: between(0.025, 0.05), depth: between(0.05, 0.12), warp: between(0.4, 1.2) }), slabs({ scale: scale * between(2, 3), width: between(0.012, 0.02), depth: 0.03, warp: between(0.4, 1.2), slab: 0.02 })],
      shift: between(0.03, 0.08), stretch: between(-0.5, 1.8), hair: 1,
    };
  },
];

let bag: Recipe[] = [], latest: Recipe | undefined;
function draw() { // every kind comes up once before any comes back, and none twice in a row
  if (!bag.length) {
    bag = RECIPES.map((recipe) => ({ recipe, order: random() })).sort((a, b) => a.order - b.order).map(({ recipe }) => recipe);
    if (bag[bag.length - 1] === latest) bag.reverse();
  }
  latest = bag.pop()!;
  return latest;
}

/** A new break: usually two or three kinds of damage, each in its own part of the planet. */
export function randomCracks(struck: Vec): Cracks {
  const main = draw()(struck);
  const guests = either(0, 1, 1, 1, 2);
  for (let i = 0; i < guests; i++) {
    const other = either(...RECIPES)(maybe(0.3) ? struck : anywhere());
    const layers = other.layers.filter(({ kind }) => kind !== VALLEY && (kind !== PATH || !main.paths));
    if (layers.some(({ kind }) => kind === PATH)) main.paths = other.paths;
    const cover = between(0.3, 0.65);
    if (!i) for (const mine of main.layers) if (mine.kind !== VALLEY && mine.kind !== PATH) mine.cover = between(0.5, 0.9);
    main.layers.push(...layers.map((extra) => ({ ...extra, cover: extra.kind === PATH ? 1 : cover })));
    main.twist ??= maybe(0.3) ? other.twist : undefined;
    main.stretch ??= maybe(0.3) ? other.stretch : undefined;
    main.mountains ??= maybe(0.4) ? other.mountains : undefined;
  }
  return pack(main);
}

/** The first face, always the same: thick slabs drifting apart over gold. */
export function firstCracks(): Cracks {
  let state = 5;
  random = () => { // a repeatable run of chance
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const made = pack(drifting([0, 0, 1]));
  random = Math.random;
  return made;
}

function pack(made: Partial<Break> & { layers: Layer[] }): Cracks {
  const layers = made.layers.slice(0, MAX_LAYERS);
  const fill = (size: number, values: number[]) => { const array = new Float32Array(size); array.set(values); return array; };
  const paths = made.paths ?? [];
  const pad = Array.from({ length: MAX_LAYERS - layers.length }, () => [-1, 1, 0, 0]);
  return {
    layer: fill(MAX_LAYERS * 4, [...layers.map((l) => [l.kind, l.scale, l.width, l.depth]), ...pad].flat()),
    style: fill(MAX_LAYERS * 4, layers.flatMap((l) => [l.warp, l.gold, l.steps, l.rim])),
    slab: fill(MAX_LAYERS, layers.map((l) => l.slab)),
    cover: fill(MAX_LAYERS, layers.map((l) => l.cover)),
    body: [between(0, 0.07), either(0, between(0.2, 0.5), between(0.5, 1.1)), ...either([0, 0], [1, 0], [0, 1], [between(0, 1), 0], [between(0, 0.6), between(0, 0.6)])],
    lean: [between(-3, 3), between(-3, 3), between(-3, 3), between(0.35, 0.8)],
    centre: fill(MAX_LAYERS * 3, layers.flatMap((l) => l.centre)),
    from: fill(MAX_PATHS * 4, paths.flatMap((path) => path.slice(0, 4))),
    to: fill(MAX_PATHS * 4, paths.flatMap((path) => path.slice(4))),
    paths: paths.length,
    ground: [made.mountains ?? between(0, 0.03), made.peaks ?? between(1.4, 3.4), made.shift ?? between(0.02, 0.05), made.hair ?? between(0, 1)],
    pull: [made.stretch ?? 0, made.twist ?? 0, made.hairScale ?? between(1.3, 3)],
    feel: [made.rough ?? between(0.8, 1.9), made.crumple ?? between(1, 2.3), made.tilt ?? between(0, 0.09)],
    axis: made.axis ?? anywhere(),
    seed: made.seed ?? [between(-40, 40), between(-40, 40), between(-40, 40)],
  };
}
