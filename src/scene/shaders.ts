// The sphere is carved once into a cubemap (CARVE), then ray-marched every frame (SPHERE).
// Cubemap channels: r = the unbroken stone, g = how far breaking lowers it, b = gold, a = hairline cracks.

const NOISE = `
vec3 hash3(vec3 p) {
  p = fract(p * vec3(.1031, .1030, .0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float hash1(vec3 p) { p = fract(p * .1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float noise(vec3 p) { // -1..1
  vec3 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  vec2 e = vec2(0, 1);
  return 2. * mix(
    mix(mix(hash1(i), hash1(i + e.yxx), f.x), mix(hash1(i + e.xyx), hash1(i + e.yyx), f.x), f.y),
    mix(mix(hash1(i + e.xxy), hash1(i + e.yxy), f.x), mix(hash1(i + e.xyy), hash1(i + 1.), f.x), f.y), f.z) - 1.;
}
float fbm(vec3 p) {
  float sum = 0., a = .5;
  for (int i = 0; i < 5; i++) { sum += a * noise(p); p = p * 2.03 + 17.1; a *= .5; }
  return sum;
}
`;

export const FULLSCREEN = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2. - 1., 0, 1);
}`;

export const CARVE = `#version 300 es
precision highp float;
precision highp int;
uniform int uFace, uPaths;
uniform float uSize;
uniform vec4 uLayer[4]; // kind, scale, width, depth
uniform vec4 uStyle[4]; // warp, gold, steps, rim
uniform vec3 uCentre[4];
uniform float uSlab[4], uCover[4]; // how unevenly plates stand; how much of the planet a layer reaches
uniform vec4 uFrom[72], uTo[72]; // where each piece of a fracture starts and ends, and how wide it is there
uniform vec4 uGround; // mountains, peaks, shift, hairlines
uniform vec3 uPull; // stretch, twist, scale of the hairlines
uniform vec4 uBody; // lumpiness, uneven sizes, and how much of the gold is nuggets or crystals
uniform vec3 uFeel; // roughness of the stone, crumpling of the gold, tilt of the plates
uniform vec3 uAxis, uSeed;
out vec4 o;
${NOISE}
float ridges(vec3 x) { // mountain ranges, about 0..1
  float sum = 0., a = .55, last = 1.;
  for (int i = 0; i < 6; i++) {
    float n = 1. - abs(noise(x));
    n *= n;
    sum += a * n * last;
    last = n;
    x = x * 2.07 + 11.3;
    a *= .5;
  }
  return sum;
}
// distance to the nearest edge between plates, and that plate's random values
vec4 plates(vec3 x) {
  vec3 n = floor(x), f = fract(x), mg, mr, id;
  float best = 8.;
  for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec3 g = vec3(i, j, k), r = g + hash3(n + g) - f;
    float d = dot(r, r);
    if (d < best) { best = d; mr = r; mg = g; id = n + g; }
  }
  float edge = 8.;
  for (int k = -2; k <= 2; k++) for (int j = -2; j <= 2; j++) for (int i = -2; i <= 2; i++) {
    vec3 g = mg + vec3(i, j, k), r = g + hash3(n + g) - f;
    if (dot(mr - r, mr - r) > 1e-5) edge = min(edge, dot(.5 * (mr + r), normalize(r - mr)));
  }
  return vec4(edge, hash3(id + 7.));
}

// How far inside the damage a point is: positive inside, negative outside, in radians or nearly.
// p is the point itself, w the stretched and twisted copy, bend a slow crooked offset, ground the height of the hills.
float damage(int kind, vec3 p, vec3 w, vec3 bend, vec3 c, float scale, float width, float warp, float ground, out float part, out float cell) {
  part = 1.; // of the full depth
  cell = .5; // which plate this is, as a random number
  vec3 q = w + warp * bend;
  float vary = .5 + .5 * noise(w * 2.1 + 31.), s = -1.;
  vary = mix(.12, 1.7, vary * vary);
  if (kind == 0) {
    vec3 at = normalize(p + .05 * bend + .022 * vec3(noise(p * 13. + uSeed), noise(p * 13. + uSeed + 7.), noise(p * 13. + uSeed + 13.)));
    for (int i = 0; i < uPaths; i++) {
      vec3 a = uFrom[i].xyz, ab = uTo[i].xyz - a;
      float t = clamp(dot(at - a, ab) / dot(ab, ab), 0., 1.), wide = mix(uFrom[i].w, uTo[i].w, t);
      float inside = wide - length(at - a - ab * t);
      if (inside > s) { s = inside; part = clamp(wide * 11., .10, 1.); }
    }
  } else if (kind == 1) {
    float n = noise(q * scale) + .42 * noise(q * scale * 2.3 + 9.) + .16 * noise(q * scale * 5.1 + 19.);
    float m = noise(q * scale * 2.4 + 50.) + .4 * noise(q * scale * 5.6 + 70.);
    float river = width * vary - abs(n) / (scale * 1.5);
    float stream = width * .5 * vary - abs(m) / (scale * 3.6) - abs(n) * .07 / scale;
    s = max(river, stream);
    part = river > stream ? 1. : .55;
  } else if (kind == 2) {
    vec4 v = plates(q * scale);
    s = width * mix(1., vary, .7) - v.x / scale;
    cell = v.w;
  } else if (kind == 3) {
    vec4 v = plates(q * scale);
    s = v.x / scale * (v.y < width ? 1. : -1.);
    part = .45 + .55 * v.z;
    cell = v.w;
  } else if (kind == 4) {
    s = (fbm(q * scale) * 1.1 + .75 * (dot(p, c) - 1. + width * .62)) * .32;
    part = .7 + .6 * fbm(q * scale * 1.7 + 5.);
  } else if (kind == 5) {
    vec3 x = (w + .07 * bend) * scale, n = floor(x), f = fract(x);
    for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec3 g = vec3(i, j, k), h = hash3(n + g), e = hash3(n + g + 91.);
      if (e.x > width) continue;
      float size = mix(.12, .62, e.y * e.y), inside = (size - length(g + h - f)) / scale;
      if (inside > s) { s = inside; part = .3 + .7 * e.y; }
    }
  } else if (kind == 6) {
    float r = acos(clamp(dot(p, c), -1., 1.)) + .08 * bend.x;
    vec3 way = normalize(p - c * dot(p, c) + 1e-4);
    float n = noise(way * scale + uSeed + bend * .5 + r * .8) + .35 * noise(way * scale * 2.7 + uSeed + r * 2.5);
    float ray = width * .34 * exp(-r / (width * 1.9)) - abs(n) * sin(min(r, 1.57)) / (scale * 1.3);
    float bowl = width - r;
    s = max(bowl, r > width * .5 ? ray : -1.);
    part = bowl > ray ? 1. : .6;
  } else if (kind == 7) {
    vec3 side = normalize(cross(c, uAxis));
    float x = dot(p + warp * .5 * bend, side) * scale, line = floor(x + .5);
    float r = acos(clamp(dot(p, c), -1., 1.)), reach = .55 + .55 * hash1(vec3(line, uSeed.xy));
    s = width * mix(.5, 1.4, hash1(vec3(line + 5., uSeed.yz))) * sqrt(max(0., 1. - r * r / (reach * reach))) - abs(x - line) / scale;
    if (r > reach) s = -abs(r - reach) - .01;
  } else if (kind == 8) {
    s = (width - ground) * .3;
  }
  return s;
}

void main() {
  vec2 uv = gl_FragCoord.xy / uSize * 2. - 1.;
  vec3 p = normalize(uFace == 0 ? vec3(1, -uv.y, -uv.x) : uFace == 1 ? vec3(-1, -uv.y, uv.x)
    : uFace == 2 ? vec3(uv.x, 1, uv.y) : uFace == 3 ? vec3(uv.x, -1, -uv.y)
    : uFace == 4 ? vec3(uv.x, -uv.y, 1) : vec3(-uv.x, -uv.y, -1));

  // the grain of the stone, the same however it is broken
  float relief = fbm(p * 4.) * .014 + (1. - abs(fbm(p * 9.))) * .012 + fbm(p * 24.) * .0042;

  float up = dot(p, uAxis), turn = uPull.y * up;
  vec3 w = p * cos(turn) + cross(uAxis, p) * sin(turn) + uAxis * up * (1. - cos(turn)); // wring
  w += uAxis * up * uPull.x + uSeed; // stretch, and move to new ground
  w += uBody.y * vec3(noise(w * .9 + 5.), noise(w * .9 + 25.), noise(w * .9 + 45.)); // crowded here, open there
  vec3 bend = vec3(fbm(w * 1.9 + 1.), fbm(w * 1.9 + 41.), fbm(w * 1.9 + 83.));
  vec3 rough = vec3(noise(w * 19.), noise(w * 19. + 9.), noise(w * 19. + 19.));

  float ground = ridges((w + .22 * bend) * uGround.y);
  vec3 q = w + .22 * bend + .010 * rough;
  vec4 big = plates(q * uPull.z);
  float raise = uGround.x * (ground - .32) * 1.5 + (big.y - .5) * uGround.z;
  raise += dot(big.yzw - .5, p) * uFeel.z * 2.;
  float body = uBody.x * (noise(p * 1.3 + uSeed) + .5 * noise(p * 2.9 + uSeed + 7.)); // not quite a ball
  float grit = (fbm(w * 11.) * .016 + (.5 - abs(fbm(w * 23. + 8.))) * .010 - .005) * uFeel.x;

  float thick = .5 + .5 * noise(w * 6. + 70.); // hairlines swell and thin out
  float hair = (1. - smoothstep(.002, .005 + .008 * thick * uPull.z, big.x)) * uGround.w;

  float depth = 0., gold = 0., lip = 0., open = 0.;
  for (int i = 0; i < 4; i++) {
    int kind = int(uLayer[i].x);
    if (kind < 0) break;
    float width = uLayer[i].z, full = uLayer[i].w, part, cell;
    float s = damage(kind, p, w, bend, uCentre[i], uLayer[i].y, width, uStyle[i].x, ground, part, cell);
    if (uCover[i] < 1.) { // different damage in different regions
      float zone = noise(w * 1.05 + float(i) * 17.) + .35 * noise(w * 2.9 + float(i) * 31.);
      s = min(s, (zone - mix(.75, -.85, uCover[i])) * .35);
    }
    raise += (cell - .5) * uSlab[i] * (1. - smoothstep(-.004, .004, s));
    float fine = kind == 2 || kind == 1 || kind == 7 ? clamp(width * 14., .12, 1.) : kind == 0 ? clamp(part * 1.2, .15, 1.) : 1.;
    s += (.034 * fbm(w * 10. + 3.) + .008 * fbm(w * 31.)) * fine; // broken stone never has a clean edge

    // walls: a slope, or worn into ledges
    float room = kind == 0 ? part * .075 : kind == 1 || kind == 2 || kind == 7 ? width * .85 : 1.; // a narrow crack has to be steep
    float wall = max(.016, min(room, full * part * .72)), x = clamp(s / wall, 0., 1.);
    float y = x * 4. + .9 * fbm(w * 7. + 60.) * x;
    float ledges = clamp((floor(y) + smoothstep(.45, .95, fract(y))) * .25, 0., 1.);
    x = mix(x * x * (3. - 2. * x), ledges, uStyle[i].z);
    float cut = full * part * x * (1. + .30 * fbm(w * 5. + 90.));

    float inside = smoothstep(-.003, .009, s);
    float edge = smoothstep(0., .02, s) * smoothstep(.09, .04, s);
    float leaf = uStyle[i].y;
    leaf = inside * smoothstep(0., .10, leaf - .5 + .95 * fbm(w * 6. + 23.) + .30 * edge) * step(.01, leaf);

    if (cut > depth) gold *= 1. - inside * smoothstep(0., .02, cut - depth); // the deeper damage shows
    gold = max(gold, leaf);
    depth = max(depth, cut);
    open = max(open, inside);
    float out_ = min(s, 0.) / .055;
    lip = max(lip, uStyle[i].w * exp(-out_ * out_) * (.6 + .9 * fbm(w * 8. + 40.)));
  }

  // the gold itself: crumpled leaf, rounded nuggets, or crystals
  float foil = abs(fbm(w * 11. + 31.)) * .050 + abs(fbm(w * 33. + 3.)) * .005;
  vec4 lump = plates(q * 6. + 5.);
  float nugget = .062 * sqrt(clamp(lump.x * 2.4, 0., 1.)) * (.35 + .65 * lump.y) + .005 * abs(fbm(w * 30.));
  float crystal = .016 * lump.y + dot(lump.yzw - .5, p) * .10 + dot(lump.wyz - .5, fract(q * .5) - .5) * .07;
  float crumple = mix(mix(foil, nugget, uBody.z), crystal, uBody.w) * uFeel.y * (.75 + .35 * noise(w * 3.1 + 77.)) - .012;
  hair *= 1. - open;
  float up_ = (raise + lip) * (1. - .75 * open);
  o = vec4(relief, max(-.15, depth - up_ - body + mix(hair * .010 - grit, relief - crumple, gold)), gold, hair);
}`;

/**
 * How one shape gives way to the next: the crust is split into chunks, and each has its own moment.
 * r = when it starts, g = how long it takes, ba = which way it slides.
 */
export const CHUNKS = `#version 300 es
precision highp float;
uniform int uFace;
uniform float uSize;
uniform vec4 uPlan; // size of the chunks, and how much their order is by chance, by region, and as a sweep
uniform vec3 uWay, uSeed;
out vec4 o;
${NOISE}
vec4 chunk(vec3 x, out vec3 middle) {
  vec3 n = floor(x), f = fract(x), id;
  float best = 8.;
  for (int k = -1; k <= 1; k++) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec3 g = vec3(i, j, k), h = hash3(n + g), r = g + h - f;
    float d = dot(r, r) * (.55 + .9 * hash1(n + g + 3.)); // some much larger than others
    if (d < best) { best = d; id = n + g; middle = id + h; }
  }
  return vec4(hash3(id + 7.), hash1(id + 19.));
}
void main() {
  vec2 uv = gl_FragCoord.xy / uSize * 2. - 1.;
  vec3 p = normalize(uFace == 0 ? vec3(1, -uv.y, -uv.x) : uFace == 1 ? vec3(-1, -uv.y, uv.x)
    : uFace == 2 ? vec3(uv.x, 1, uv.y) : uFace == 3 ? vec3(uv.x, -1, -uv.y)
    : uFace == 4 ? vec3(uv.x, -uv.y, 1) : vec3(-uv.x, -uv.y, -1));
  vec3 w = p + uSeed, middle, unused;
  w += .30 * vec3(noise(w * 1.6), noise(w * 1.6 + 9.), noise(w * 1.6 + 19.)) + .075 * vec3(fbm(w * 4.), fbm(w * 4. + 9.), fbm(w * 4. + 19.));
  vec4 c = chunk(w * uPlan.x, middle), small = chunk(w * uPlan.x * 2.7, unused);
  middle = middle / uPlan.x - uSeed;
  float region = .5 + .6 * noise(middle * 1.7 + uSeed), sweep = .5 + .5 * dot(middle, uWay);
  float when = c.x * uPlan.y + region * uPlan.z + sweep * uPlan.w + (small.x - .5) * .08; // big pieces break up as they go
  o = vec4(clamp((when - .5) * 1.25 + .5, 0., 1.) * .60, .20 + .20 * c.y, mix(c.zw, small.zw, .06));
}`;

/** A tile of crumpled gold leaf: slope in rg, height in b. Drawn once. */
export const LEAF_TILE = `#version 300 es
precision highp float;
uniform float uSize;
out vec4 o;
${NOISE}
float crumple(vec2 p) { // sheets of foil: broad soft folds, sharp creases, a little grain
  vec2 q = p + .06 * vec2(fbm(vec3(p * 4., 1.)), fbm(vec3(p * 4., 21.)));
  float fold = fbm(vec3(q * 5., 3.)) * .9;
  float crease = abs(noise(vec3(q * 7., 9.))) * .30 + abs(noise(vec3(q * 17., 13.))) * .13;
  return fold + crease + abs(noise(vec3(p * 46., 5.))) * .035 + noise(vec3(p * 110., 6.)) * .008;
}
void main() {
  vec2 p = gl_FragCoord.xy / uSize;
  float e = 1. / uSize, h = crumple(p);
  o = vec4(vec2(h - crumple(p + vec2(e, 0)), h - crumple(p + vec2(0, e))) / e * .085, h, 1.);
}`;

/**
 * The marble of the slab, drawn small every frame. r is how grey it is; g says how far inside a gold crack a point is, so
 * the edge stays sharp when enlarged, and b how strongly that crack shows; a is the noise that makes spreading edges ragged.
 */
export const VEINS = `#version 300 es
precision highp float;
uniform vec2 uSize, uSpan;
uniform float uTime;
out vec4 o;
${NOISE}
// a long slanted vein: x is the pattern whose zero line it follows, y how strongly it shows here and now
vec2 vein(vec2 p, float seed, float pace) {
  vec2 q = vec2(p.x * .55 + p.y * 1.5, p.x * .3 - p.y * .4);
  float n = noise(vec3(q * .8, seed + uTime * .006)) + .20 * noise(vec3(p * 2.1, seed + 4. + uTime * .008)) + .10 * fbm(vec3(p * 7., seed));
  return vec2(n, noise(vec3(p * .95, seed + 9. + uTime * pace)));
}
void main() {
  vec2 p = gl_FragCoord.xy / uSize * uSpan;
  float cloud = .5 + .5 * fbm(vec3(p * .7 + fbm(vec3(p * .6, 2.)), 1. + uTime * .006));
  vec2 a = vein(p, 1., .016), b = vein(p + 5., 12., .012), c = vein(p * .9 + 2., 27., .03);
  // where the pattern is nearly level a line would swell into a blob, so measure the true distance, and leave out the levels
  float e = .012, slope = length(vec2(vein((p + vec2(e, 0)) * .9 + 2., 27., .03).x, vein((p + vec2(0, e)) * .9 + 2., 27., .03).x) - c.x) / e;
  float grey = max((1. - smoothstep(0., .055, abs(a.x))) * smoothstep(-.05, .6, a.y) * .62,
                   (1. - smoothstep(0., .16, abs(b.x))) * smoothstep(0., .6, b.y) * .10);
  float shows = smoothstep(.13, .42, c.y) * smoothstep(.35, .9, slope); // each stretch opens, stays a while and heals
  float line = .0095 * smoothstep(.0, .5, c.y) - abs(c.x) / max(slope, .5);
  o = vec4(grey + .27 * cloud, line, shows, .5 + .5 * fbm(vec3(p * 3., 8.)));
}`;

// Gold that has crept over the screen, from uSpread outwards, less what has drained away from uDrain.
const GILD = `
uniform vec3 uSpread, uDrain; // centre in pixels, and radius as a share of the screen's diagonal
float gilded(vec2 px, vec4 slab, vec2 res) {
  if (uSpread.z <= 0.) return 0.;
  float l = length(res), rag = (slab.a - .5) * .62 + clamp(slab.g * 2.2 + .02, -.05, .03);
  float on = smoothstep(0., .006, uSpread.z - length(px - uSpread.xy) / l + rag * min(1., uSpread.z * 5.));
  float off = uDrain.z <= 0. ? 0. : smoothstep(0., .03, uDrain.z - length(px - uDrain.xy) / l + rag * min(1., uDrain.z * 5.));
  return on * (1. - off);
}
`;

export const BACKDROP = `#version 300 es
precision highp float;
uniform sampler2D uVeins, uTile;
uniform vec2 uRes, uCentre, uLamp;
uniform float uRadius, uMix, uGrow, uHeat, uQuiet, uScale, uToward;
out vec4 o;
${GILD}
void main() {
  vec2 px = gl_FragCoord.xy;
  vec4 v = texture(uVeins, px / uRes);
  vec2 d = (px - uCentre) / uRadius;

  // the other theme takes the sphere first, then closes in on it from the edges
  float reach = length(px - uCentre) / length(uRes) + (v.a - .5) * .5;
  float to = uToward > .5 ? 1. - uMix : uMix;
  float m = smoothstep(0., .22, to * 1.75 - reach - .28), burn = smoothstep(0., .5, m) * smoothstep(1., .5, m);
  if (uToward > .5) m = 1. - m;

  vec3 light = vec3(.962, .955, .945) - .150 * v.r, dark = vec3(.056, .055, .054) + vec3(.050) * v.r;
  float soft = fwidth(v.g) + .0015, crack = smoothstep(-soft, soft, v.g) * v.b * uQuiet; // matt, and nothing left once it heals
  vec3 c = mix(mix(light, vec3(.79, .63, .32), crack * .85), mix(dark, vec3(.66, .47, .17), crack * .85), m);

  // gold leaf, catching a lamp that follows the pointer
  float gild = gilded(px, v, uRes);
  vec2 at = px / (uScale * 680.);
  vec4 leaf = mix(texture(uTile, at), texture(uTile, mat2(.72, .69, -.69, .72) * at * 1.17 + .37), smoothstep(.38, .62, v.a)); // two sheets, so no repeat shows
  vec3 N = normalize(vec3(leaf.xy * .95, 1.));
  vec3 R = reflect(vec3(0, 0, -1), N);
  vec3 lamp = normalize(vec3((uLamp - px) / uRes.y * 1.1, .75)), sky = normalize(vec3(-.45, .6, .65));
  float shine = .42 + .40 * smoothstep(-.7, .8, R.y) + .80 * smoothstep(.62, 1., dot(R, sky)) + .60 * smoothstep(.55, 1., dot(R, lamp));
  c = mix(c, sqrt(vec3(.95, .62, .17) * shine), gild);

  // the sphere rests on the slab: a tight contact shadow and a wide soft one
  vec2 s = d - vec2(.16, -.30);
  float shade = .34 * exp(-2.6 * max(0., length(s * vec2(1., 1.12)) - .72) * 2.2) + .10 * exp(-dot(s, s) * .42);
  c *= 1. - shade * mix(vec3(.86, .92, 1.), vec3(1.6), m) * uGrow;
  c += vec3(1., .5, .075) * (.06 + .05 * uHeat) * exp(-max(0., length(d) - .9) * 1.5) * uGrow * m * (1. - gild);
  c += vec3(1., .71, .27) * burn * .5 * (1. - gild); // its burning edge
  o = vec4(c + (fract(sin(dot(px, vec2(12.9898, 78.233))) * 43758.5) - .5) / 255., 1.);
}`;

export const SPHERE = `#version 300 es
precision highp float;
uniform sampler2D uVeins;
uniform vec2 uRes;
uniform samplerCube uStone, uNext, uChunks; // how it is broken now, how it will be, and the pieces that change places
uniform vec2 uCentre;
uniform float uRadius, uMix, uGrow, uWave, uOpen, uHeat, uTime, uToward;
uniform mat3 uTurn; // view to stone
uniform vec3 uLight;
uniform vec4 uLean, uNextLean; // which ways the walls lean, and how far
const vec3 GLOW = vec3(1., .5, .075), LEAF = vec3(.96, .64, .20);
out vec4 o;
${NOISE}
${GILD}

// Walls that all pointed at the middle would look like a fan, so below the surface everything drifts sideways,
// one way here and another there. Cliffs lean and overhang.
vec3 lean(vec3 d, float r, vec4 way) {
  vec3 a = sin(d.yzx * 2.7 + way.xyz) + .55 * sin(d.zxy * 6.1 + way.yzx * 2.) + .2 * sin(d.xyz * 13. + way.zxy * 3.);
  return normalize(d + cross(d, a) * (1. - r) * way.w);
}
// The stone along d at the distance r from the middle. While it changes, both shapes are solid: chunk by chunk the old
// ground tips over, gives way and slides off, and the new ground pushes up through it. Whichever stands higher is what we see.
vec4 stone(vec3 d, float r, float lod) {
  vec3 now = lean(d, r, uLean);
  if (uWave <= 0.) {
    vec4 s = textureLod(uStone, now, lod);
    if (uGrow >= 1.) return s;
    float a = .5 + .25 * sin(d.x * 5.3 + d.z * 2.1 + 1.) + .25 * sin(d.y * 6.1 - d.x * 3.7 + 2. * d.z); // the opening: gold floods in
    float g = smoothstep(a * .75, a * .75 + .25, uGrow);
    return vec4(s.r, s.g * mix(.45, 1., g), s.ba * g);
  }
  vec3 mid = normalize(mix(now, lean(d, r, uNextLean), uWave));
  vec4 c = textureLod(uChunks, mid, 0.);
  float k = clamp((uWave - c.r) / c.g, 0., 1.);
  if (k <= 0.) return textureLod(uStone, now, lod);
  vec3 then = lean(d, r, uNextLean);
  if (k >= 1.) return textureLod(uNext, then, lod);
  k = k * k * (3. - 2. * k);
  float back = 1. - k;
  vec3 way = vec3(c.b, c.a, fract(c.b * 7. + c.a * 3.)) * 2. - 1., slide = cross(mid, way) * .24;
  vec4 s = textureLod(uStone, normalize(now + slide * k * k), lod), n = textureLod(uNext, normalize(then - slide * back * back), lod);
  float tip = dot(mid, way.zxy);
  s.g += k * k * .30 + k * .22 * (1. + tip);
  n.g += back * back * .30 + back * .22 * (1. - tip);
  return s.r - s.g > n.r - n.g ? s : n;
}
float fine; // the carving is finer than the screen, so read it at the size it is seen
float height(vec3 v, float r) {
  vec4 s = stone(uTurn * v, r, fine + 1.);
  return min(.18, s.r - s.g * (1. + .3 * uOpen));
}
float above(vec3 p, float lod) {
  float r = length(p);
  vec4 s = stone(uTurn * (p / r), r, lod);
  return r - 1. - s.r + s.g;
}
vec3 studio(vec3 r) { // softboxes for the metal to reflect
  float sky = smoothstep(-.7, 1., r.y);
  float box = smoothstep(.72, .93, dot(r, normalize(vec3(-.55, .62, .56))));
  float strip = smoothstep(.90, .98, dot(r, normalize(vec3(.85, .22, .45))));
  float low = smoothstep(.80, .97, dot(r, normalize(vec3(.15, -.62, .77))));
  return vec3(.10 + .62 * sky + 2.1 * box + 1.5 * strip + .55 * low);
}
void main() {
  vec2 uv = (gl_FragCoord.xy - uCentre) / uRadius;
  if (dot(uv, uv) > 1.48) discard;
  fine = max(0., log2(float(textureSize(uStone, 0).x) * .64 / uRadius));
  const float D = 4.6;
  vec3 ro = vec3(0, 0, D), rd = normalize(vec3(uv / sqrt(D * D - 1.), -1.));
  float outer = 1.19, b = dot(ro, rd), h = b * b - D * D + outer * outer;
  if (h < 0.) discard;
  float t = -b - sqrt(h), end = -b + sqrt(h), gap = 0., nearest = 1., last = t;
  bool hit = false;
  for (int i = 0; i < 120; i++) {
    vec3 p = ro + rd * t;
    float r = length(p);
    gap = r - 1. - height(p / r, r);
    if (gap < .0012) { hit = true; break; }
    nearest = min(nearest, gap);
    last = t;
    t += clamp(gap * .45, .0035, .06);
    if (t > end) break;
  }
  float pixel = 1.4 / uRadius;
  float alpha = hit ? 1. : 1. - smoothstep(0., pixel * 1.6, nearest);
  if (alpha <= 0.) discard;
  if (hit) for (int i = 0; i < 5; i++) {
    float mid = .5 * (last + t);
    vec3 p = ro + rd * mid;
    if (length(p) - 1. - height(normalize(p), length(p)) < .0012) t = mid; else last = mid;
  }

  vec3 p = ro + rd * (hit ? t : -b), n = normalize(p), d = uTurn * n;
  vec3 t1 = normalize(cross(n, abs(n.y) < .9 ? vec3(0, 1, 0) : vec3(1, 0, 0))), t2 = cross(n, t1);
  // steep walls would smear the carving, so read them softly and give them grain of their own
  float deep = length(p), e = max(.0035, pixel * 1.1), far = .012;
  vec2 broad = vec2(above(p + t1 * far, fine + 1.) - above(p - t1 * far, fine + 1.), above(p + t2 * far, fine + 1.) - above(p - t2 * far, fine + 1.)) / (2. * far);
  float wall = smoothstep(.6, 2.2, length(broad)), lod = fine + wall * 1.8;
  e *= 1. + 2. * wall;
  vec3 slope = vec3(above(p + t1 * e, lod) - above(p - t1 * e, lod), above(p + t2 * e, lod) - above(p - t2 * e, lod), above(p + n * e, lod) - above(p - n * e, lod));
  vec3 face = normalize(t1 * slope.x + t2 * slope.y + n * max(slope.z, .3 * e));
  vec3 P = uTurn * p; // the point in the stone itself, so grain runs through it
  vec3 grain = vec3(noise(P * 34.), noise(P * 34. + 9.), noise(P * 34. + 19.)) * .6
    + vec3(noise(P * 83.), noise(P * 83. + 9.), noise(P * 83. + 19.)) * .4;
  vec3 N = normalize(face + grain * mix(.13, .36, wall));
  float layers = noise(vec3(length(P) * 58., d.x * 3., d.z * 3.)) * .6 + noise(vec3(length(P) * 140., d.y * 5., d.x * 5.)) * .4; // beds of rock

  vec4 s = stone(d, deep, lod), near = stone(d, deep, 4.5), wide = stone(d, deep, 6.);
  float depth = max(0., s.g), gold = s.b, hair = s.a;
  float cavity = clamp((s.g - near.g) * 5., 0., 1.);
  float open = exp(-depth * 7.) * (1. - .5 * cavity);
  float lie = (s.r - min(s.g, 0.)) - (near.r - min(near.g, 0.)); // on a peak or in a dip
  float ao = clamp(open * (1. + clamp(lie * 14., -.55, .25)), .04, 1.25);

  // short march to the light for cast shadows
  float lit = 1.;
  for (int i = 1; i <= 10; i++) {
    float k = float(i) * .034;
    vec3 q = p + n * .006 + uLight * k;
    float r = length(q);
    if (r > 1.19) break;
    lit = min(lit, 1. - smoothstep(0., .035, 1. + height(q / r, r) - r));
  }

  // the dark theme spreads out of the cracks
  float from = .55 * clamp(1. - wide.g * 14., 0., 1.);
  float m = smoothstep(from, from + .45, uToward > .5 ? 1. - uMix : uMix), burn = smoothstep(0., .5, m) * smoothstep(1., .5, m);
  if (uToward > .5) m = 1. - m;

  gold = max(gold, gilded(gl_FragCoord.xy, texture(uVeins, gl_FragCoord.xy / uRes), uRes));

  float key = max(0., dot(N, uLight)) * lit;
  float wrap = .5 + .5 * dot(N, normalize(vec3(-.25, .9, .4)));
  float rim = pow(1. - max(0., dot(N, -rd)), 3.);
  vec3 R = reflect(rd, N);
  float gleam = pow(max(0., dot(R, uLight)), 22.) * lit;

  float tone = near.r * 6. + s.r * 5. - clamp(s.g, -.015, .015) * 6.;
  vec3 white = vec3(.86, .845, .815) * (1. + tone);
  white *= (1. + .10 * grain.x) * (1. + .22 * wall * layers);
  white = mix(white, vec3(.30, .235, .165), smoothstep(.05, .20, depth));
  vec3 stoneL = white * (vec3(1.02, .98, .92) * key * .78 + vec3(.90, .90, .93) * wrap * .42 + .10) * ao + .10 * gleam * ao;
  stoneL += white * vec3(1., .74, .32) * near.b * .10;
  vec3 coal = vec3(.0285, .0285, .029) * (1. + tone * 1.6) * (1. + .22 * grain.x) * (1. + .55 * wall * layers);
  vec3 stoneD = coal * (vec3(1., .95, .9) * key * 1.7 + wrap * .55 + .08) * ao + .075 * gleam * ao + (.3 * GLOW + .06) * rim * ao * .4;

  float pulse = .85 + .15 * sin(uTime * 1.1 + d.x * 5. + d.y * 4.);
  float heat = pulse * (.34 + uHeat * .9);
  vec3 env = studio(R) * mix(1., lit, .45) * mix(.45, 1., open);
  env *= 1. + .16 * grain.y + .25 * wall * layers;
  vec3 goldL = vec3(.95, .62, .175) * env * .86 + vec3(.10, .055, .008);
  goldL += vec3(1., .82, .45) * pow(max(0., dot(R, uLight)), 60.) * lit * 1.2;
  vec3 goldD = LEAF * .04 + LEAF * env * .92 + GLOW * heat * (.12 + 1.2 * depth);
  stoneD += GLOW * heat * (smoothstep(.10, .33, depth) * .11 + near.b * .050 + wide.b * .022);

  vec3 line = mix(vec3(.46, .28, .075), vec3(.68, .38, .075) * (.7 + .3 * heat), m);
  vec3 c = mix(mix(stoneL, stoneD, m), mix(goldL, goldD, m), smoothstep(.25, .7, gold));
  c = mix(c, line * mix(ao, 1., m), hair * mix(.78, .18 + .72 * smoothstep(.0, .22, wide.b), m) * (1. - gold));
  c += GLOW * burn * 1.2; // embers at the burning edge

  c = c / (1. + max(vec3(0), c - .75) * .55); // soften highlights
  o = vec4(pow(max(c, 0.), vec3(1. / 2.2)), 1.) * alpha;
}`;
