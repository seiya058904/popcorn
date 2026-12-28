import * as THREE from 'three';
import { Postbird } from './postbird.ts';
import { ovenGlove } from './oven.ts';
import { nimbus, weatherStation } from './orbit.ts';
import { endingCamera, FINALE_END, GRAB_AT, HAND_IN, HEAT_START, PLANET_RADIUS, POP_AT, standOnMoon } from './ending.ts';
import { clamp01, easeInOutCubic, easeOutBack, easeOutCubic, lerp, Spring } from '../../motion/ease.ts';
import type { Stage } from '../core/stage.ts';
import { PopcornSnow } from '../fx/snow.ts';
import { SpriteKind } from '../fx/sprites.ts';
import { addLightBeam } from '../fx/beam.ts';
import { addToy, at, Kit, P, smoothLatheSeam } from '../geometry/kit.ts';
import { crest } from '../geometry/insignia.ts';
import { M } from '../machines/common.ts';
import { globals, lightGroup } from '../core/globals.ts';
import { GLSL_LIGHT_PARS, GLSL_UTIL } from '../materials/glsl.ts';
import { POPCORN_SHADING, popcornUniforms } from '../materials/popcorn.ts';
import { toyMaterials } from '../materials/toy.ts';
import { PieceBatches } from '../popcorn/batches.ts';
import { seedDrifts } from '../popcorn/drifts.ts';
import type { PileShape } from '../popcorn/pile.ts';
import { planetRingPath, planetUp } from './paths.ts';
import { Cues, gag, Pulse, Wobble, type EggSpot } from './eggs.ts';
import { NEON_PINK, neonPop, SetPieces, toyFigure } from './pieces.ts';
import { LightBank, storyWeights } from './story.ts';
import type { FinalePlan, SceneContext, SceneBuild, SceneSpec, UnitSlot } from './types.ts';

const R = PLANET_RADIUS;
const K = 3.5;
const CRATER = { floorY: 2.4, rimY: 5.2, innerR: 4.6, outerR: 5.5, skirtR: 13 };
const MOON_R = 12.5;
/**
 * Clear of the machines, the interface and the camera's climb out of the town: a satellite off the
 * planet's lower right limb, a cloud above its left side.
 */
const SATELLITE_AT = new THREE.Vector3(25, -11, 38);
const CLOUD_AT = new THREE.Vector3(-15.12, 8.28, 13.8);
const shutterColor = new THREE.Color(3, 3, 3);
const heatColor = new THREE.Color(2.6, 1.1, 0.35);
const rainColor = new THREE.Color('#fff1cf');
const MOON_HOME = new THREE.Vector3(-64, 40, -56);

const ORBITAL_SLOTS: UnitSlot[] = [
  { x: -41, y: -3, z: -6, rotation: 0.4, scale: 1.8 },
  { x: 40, y: 0, z: -8, rotation: -0.4, scale: 1.8 },
  { x: -40, y: -32, z: 4, rotation: 0.2, scale: 1.7 },
];

const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export const sphereY = (r: number): number => Math.sqrt(Math.max(0, R * R - r * r)) - R;
// A vacant slope between the railway and the hillside lots. Set the skid
// just into the surface so the outer corners meet the curved ground.
const cannonAt = new THREE.Vector3(18.2, sphereY(Math.hypot(18.2, 2.9)) - 0.19, -2.9);

const coneY = (r: number): number => lerp(CRATER.rimY, sphereY(CRATER.skirtR), smooth(CRATER.outerR, CRATER.skirtR, r) ** 0.8);

function groundAt(r: number): number {
  return r < CRATER.skirtR ? Math.max(sphereY(r), coneY(r)) : sphereY(r);
}

const peakAt = (level: number): number => lerp(CRATER.floorY + 0.35, 11.5, level ** 0.85);
const slopeAt = (level: number): number => lerp(1.15, 0.5, level);
const craterMound = (r: number, level: number): number => peakAt(level) - K * slopeAt(level) * (r / K) ** 1.35;
/**
 * How far the heap spreads over the planet. It stops where the globe still slopes gently: farther
 * out the grid can only bridge the steep curve, and the heap broke into square steps there.
 * Beyond it the popcorn is painted on the globe as drifts.
 */
const capRadius = (level: number): number => lerp(CRATER.outerR, 26, level ** 1.15);

/**
 * The drifts cover the globe above this height (on a unit globe). The line keeps a little ahead
 * of the heap, so the continents stay in sight for most of the stage, then rushes south in the
 * last stretch to bury the whole planet before the moon goes off.
 */
const snowLine = (level: number): number => {
  const cap = capRadius(level);
  return Math.sqrt(R * R - cap * cap) / R - 0.12 - 1.4 * smooth(0.72, 1, level);
};

export const earthPile: PileShape = {
  centerX: 0,
  centerZ: 0,
  size: 66,
  k: K,
  flakeScale: 0.62,
  wallHeight: CRATER.rimY,
  floor(x, z) {
    const r = Math.hypot(x, z);
    if (r < CRATER.innerR) return CRATER.floorY;
    if (r < CRATER.outerR + 0.15) return CRATER.rimY;
    return groundAt(r);
  },
  moundAtLevel(level) {
    const crest = craterMound(CRATER.innerR, level) - CRATER.rimY;
    const radius = capRadius(level);
    const thickness = 0.5 * K + Math.min(crest, 3.2);
    return (r, wobble) => {
      if (r < CRATER.outerR + 0.15) return craterMound(r, level);
      if (crest <= 0) return groundAt(r) - K;
      // The popcorn settles over the planet as a thickening ice cap.
      const u = r / (radius * (1 + wobble * 0.12));
      if (u >= 1) return groundAt(r) - K;
      return groundAt(r) + thickness * (1 - u * u) ** 0.6 - 0.1;
    };
  },
  landingRadius(level) {
    const crest = craterMound(CRATER.innerR, level) - CRATER.rimY;
    return crest > 0 ? Math.min(CRATER.innerR + crest * 2.2, capRadius(level) * 0.75) : CRATER.innerR * 0.9;
  },
  density(x, z) {
    const r = Math.hypot(x, z);
    return r < 5 ? 0.7 : lerp(1, 0.3, smooth(8, 28, r));
  },
  clearance(x, z) {
    const r = Math.hypot(x, z);
    if (r < CRATER.innerR) return smooth(CRATER.innerR - 0.15, CRATER.innerR - 0.8, r);
    return smooth(CRATER.outerR + 0.3, CRATER.outerR + 1, r);
  },
};

const cubeBakeVertex = /* glsl */ `
varying vec2 vNdc;
void main() {
  vNdc = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// Exact OpenGL / WebGL cubemap face projection so textureCube(tMap, d) recovers direction d seamlessly.
const cubeBakePars = /* glsl */ `
uniform int uFace;
varying vec2 vNdc;

vec3 cubeDir(int face, vec2 uv) {
  float u = uv.x, v = uv.y;
  if (face == 0) return normalize(vec3( 1.0, -v, -u));
  if (face == 1) return normalize(vec3(-1.0, -v,  u));
  if (face == 2) return normalize(vec3(   u,  1.0,  v));
  if (face == 3) return normalize(vec3(   u, -1.0, -v));
  if (face == 4) return normalize(vec3(   u, -v,  1.0));
  return normalize(vec3(-u, -v, -1.0));
}

float gnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float a = mix(mix(hash31(i), hash31(i + vec3(1, 0, 0)), u.x), mix(hash31(i + vec3(0, 1, 0)), hash31(i + vec3(1, 1, 0)), u.x), u.y);
  float b = mix(mix(hash31(i + vec3(0, 0, 1)), hash31(i + vec3(1, 0, 1)), u.x), mix(hash31(i + vec3(0, 1, 1)), hash31(i + vec3(1, 1, 1)), u.x), u.y);
  return mix(a, b, u.z);
}
float fbm(vec3 p) { return gnoise(p) * 0.55 + gnoise(p * 2.1 + 3.1) * 0.3 + gnoise(p * 4.3 + 7.7) * 0.15; }
float fbmFine(vec3 p) {
  float sum = 0.0, amp = 0.5;
  for (int i = 0; i < 4; i++) {
    sum += gnoise(p) * amp;
    p = p * 2.07 + vec3(1.7, 9.2, 4.4);
    amp *= 0.5;
  }
  return sum / 0.94;
}
`;

// Baked once into RGBA16F cubemap: r=height, g=peaksHeight, b=desertBase, a=meadow.
const planetGeoBakeFragment = /* glsl */ `
${cubeBakePars}
void main() {
  vec3 d = cubeDir(uFace, vNdc);
  vec3 q = d * 2.4 + 11.0;
  vec3 warp = vec3(gnoise(q * 0.9 + 1.3), gnoise(q * 0.9 + 7.9), gnoise(q * 0.9 + 3.1)) - 0.5;
  float height = fbmFine(q + warp * 1.25) * 1.06 - 0.03;
  float peaksHeight = height + gnoise(d * 22.0) * 0.04;
  float lat = abs(d.y);
  float dryness = smoothstep(0.12, 0.3, lat) * (1.0 - smoothstep(0.34, 0.48, lat));
  float desertBase = smoothstep(0.35, 0.65, dryness + (gnoise(d * 6.0 + 2.0) - 0.5) * 0.8);
  float meadow = smoothstep(0.3, 0.7, gnoise(d * 9.0 + 4.0));
  gl_FragColor = vec4(height, peaksHeight, desertBase, meadow);
}
`;

// Baked once into RGBA8. The red channel is a cloud field, sampled in
// its own rotating coordinate frame. Ice uses the same elevation as snow.
const planetAuxBakeFragment = /* glsl */ `
${cubeBakePars}
void main() {
  vec3 d = cubeDir(uFace, vNdc);
  vec2 grid = vec2(atan(d.z, d.x) * 6.0, asin(clamp(d.y, -1.0, 1.0)) * 12.0);
  float big = 1.0 - smoothstep(0.045, 0.193, worley(grid).x);
  float small = (1.0 - smoothstep(0.028, 0.164, worley(grid * 3.3 + 7.0).x)) * 0.778;
  float cityPattern = max(big, small);
  float snowEdge = fbm(d * 5.0);
  float relief = fbm(d * 38.0 + 11.2);
  vec3 cloudP = d * vec3(4.2, 6.5, 4.2) + 3.0;
  float clouds = fbmFine(cloudP + snowEdge * 1.04) + 0.097 * (relief - 0.5);
  gl_FragColor = vec4(clouds, cityPattern, snowEdge, relief);
}
`;

const globeVertex = /* glsl */ `
attribute vec4 aMat;
varying vec3 vWorld, vNormal, vDir;
void main() {
  vDir = normalize(position);
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const globeFragment = /* glsl */ `
uniform float uSnowLine, uSpin, uCities;
uniform samplerCube tPlanetGeo, tPlanetAux;
varying vec3 vWorld, vNormal, vDir;

// Screen-space bump from continuous HalfFloat terrain elevation or sea waves.
vec3 bumpBy(vec3 N, float h) {
  vec3 dpx = dFdx(vWorld), dpy = dFdy(vWorld);
  vec3 r1 = cross(dpy, N), r2 = cross(N, dpx);
  float det = dot(dpx, r1);
  vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * N - grad);
}

void main() {
  vec3 dir0 = normalize(vDir);
  float c = cos(uSpin), s = sin(uSpin);
  vec3 d = vec3(dir0.x * c - dir0.z * s, dir0.y, dir0.x * s + dir0.z * c);

  // Seamless cubemap lookup replaces ~16 static 3D gnoise + 2 static Worley calls per pixel.
  vec4 geo = textureCube(tPlanetGeo, d);
  vec4 aux = textureCube(tPlanetAux, d);
  float relief = aux.a - 0.5;
  float height = geo.r + relief * 0.042;
  float inland = smoothstep(0.53, 0.62, height);
  float ice = smoothstep(0.856, 0.93, abs(d.y) + aux.b * 0.061);
  float cityPattern = aux.g;

  // Latitudinal shear carries the clouds east. Evaluate cloud & snow cover early so fully
  // snow-buried, cloud-free fragments skip ground/ocean/graticule shading and toyLight completely.
  float angle = uSpin * 0.56 + 0.079 * sin(uTime * 0.086 + d.y * 5.4);
  float cc = cos(angle), sc = sin(angle);
  vec3 cloudP = vec3(d.x * cc - d.z * sc, d.y, d.x * sc + d.z * cc);
  float cloudShape = textureCube(tPlanetAux, cloudP).r;
  float cw = max(fwidth(cloudShape) * 0.5, 0.001);
  float cloud = smoothstep(0.553 - cw, 0.619 + cw, cloudShape);

  // Popcorn drifts advance from the pole, breaking up smoothly at their edge with fwidth AA.
  // Edge noise is sampled at unrotated dir0 from tPlanetAux.b, matching original fbm(vDir * 5.0).
  float edge = textureCube(tPlanetAux, dir0).b * 0.26;
  float snowMetric = dir0.y + edge - 0.13;
  float sw = max(fwidth(snowMetric) * 0.75, 0.035);
  float snow = smoothstep(uSnowLine + 0.015 - sw, uSnowLine + 0.015 + sw, snowMetric);
  float driftWeight = snow * (1.0 - cloud * 0.085);

  // Keep fwidth derivatives outside non-uniform branches so screen-space AA stays uniform-safe.
  float hw = max(fwidth(height) * 0.6, 0.004);
  vec2 atlas = vec2(atan(d.z, d.x), asin(clamp(d.y, -1.0, 1.0))) * 3.8197186;
  vec2 lineWidth = max(fwidth(atlas), vec2(0.001));
  vec3 Ng = normalize(vNormal);
  vec3 toCam = cameraPosition - vWorld;
  float dist = length(toCam);
  vec3 V = toCam / dist;

  vec3 N = Ng;
  float land = smoothstep(0.504 - hw, 0.504 + hw, height);
  float bumpLand = (max(0.0, height - 0.487) * 1.93 + relief * 0.072) * land * (1.0 - cloud) * (1.0 - ice);
  float wet = smoothstep(0.15, 0.55, dot(Ng, V)) * (1.0 - land) * (1.0 - cloud) * (1.0 - ice);
  float waves = textureCube(tPlanetAux, d + vec3(0.023 * sin(uTime * 0.237), 0.0, 0.047 * cos(uTime * 0.192))).a;
  waves += 0.116 * sin(d.y * 391.0 + d.x * 71.0 + waves * 33.0 - uTime * 2.24);
  N = bumpBy(N, bumpLand);
  N = bumpBy(N, waves * 0.0096 * wet);

  float shadow = sunShadow(vWorld, N);
  vec3 albedo = vec3(0.0);
  vec3 col = vec3(0.0);
  if (driftWeight < 0.999) {
    float peaksHeight = geo.g;
    float desertBase = geo.b;
    float meadow = geo.a;
    float beach = smoothstep(0.5, 0.505, height) * (1.0 - smoothstep(0.505, 0.52, height));
    float peaks = smoothstep(0.61, 0.69, peaksHeight);

    // Deep blue water, turquoise over the shelves along every coast.
    vec3 ocean = mix(vec3(0.015, 0.09, 0.34), vec3(0.03, 0.3, 0.62), smoothstep(0.3, 0.47, height));
    ocean = mix(ocean, vec3(0.08, 0.62, 0.66), smoothstep(0.455, 0.5, height) * 0.8);
    // Land by climate: forest and meadow, a belt of dry country either side of the tropics.
    float desert = desertBase * inland;
    // Thin bands of breaking waves over the continental shelf.
    float surf = smoothstep(0.45, 0.489, height) * (1.0 - smoothstep(0.49, 0.503, height));
    ocean += vec3(0.22, 0.36, 0.32) * surf * (0.5 + 0.5 * cos(height * 346.0 - uTime * 1.5)) * (1.0 - smoothstep(0.003, 0.012, hw));
    vec3 ground = mix(vec3(0.036, 0.23, 0.145), vec3(0.33, 0.61, 0.19), meadow + relief * 0.32);
    ground = mix(ground, vec3(0.8, 0.64, 0.36), desert);
    ground = mix(ground, vec3(0.48, 0.4, 0.38), peaks * 0.8);
    ground = mix(ground, vec3(0.95, 0.96, 1.0), smoothstep(0.69, 0.74, height) * 0.9);
    ground = mix(ground, vec3(0.96, 0.87, 0.64), beach);
    albedo = mix(mix(ocean, ground, land), vec3(0.92, 0.96, 1.0), ice);
    // Painted graticule: meridians converge around the miniature city at the pole.
    vec2 grid = 1.0 - smoothstep(vec2(0.0), lineWidth * 1.25 + 0.003, abs(fract(atlas + 0.5) - 0.5));
    grid *= 1.0 - smoothstep(vec2(0.024), vec2(0.09), lineWidth);
    albedo += vec3(0.14, 0.23, 0.28) * max(grid.x, grid.y) * (1.0 - land) * (1.0 - ice);
    albedo *= 1.0 + relief * 0.5 * land;
    float gloss = mix(0.632, 0.1, max(land, ice));

    vec3 sun = vec3(uSunDir.x * c - uSunDir.z * s, uSunDir.y, uSunDir.x * s + uSunDir.z * c);
    vec3 cloudSun = vec3(sun.x * cc - sun.z * sc, sun.y, sun.x * sc + sun.z * cc);
    float cloudShade = smoothstep(0.54, 0.64, textureCube(tPlanetAux, cloudP + cloudSun * 0.032).r);
    albedo *= 1.0 - cloudShade * 0.257;
    vec3 vapor = mix(vec3(0.337, 0.529, 0.775), vec3(0.939, 0.917, 0.831), smoothstep(0.538, 0.697, cloudShape - cloudShade * 0.061));
    albedo = mix(albedo, vapor, cloud * 0.76);
    gloss = mix(gloss, 0.07, cloud);

    col = toyLight(albedo, N, V, vWorld, gloss, 1.0, shadow);
    // Keep the engraved coasts readable where the glossy globe catches the studio lights.
    float peak = max(max(col.r, col.g), col.b);
    col *= 0.934 / (1.0 + max(0.0, peak - 0.837) * 0.334);
  }

  vec2 flat_ = dir0.xz / (1.0 + abs(dir0.y));
  float px = length(fwidth(flat_));
  if (snow > 0.0) {
    // Seen from above the planet this projection stays even, so the drifts never smear into lines.
    vec2 bestR;
    vec2 cell = worleyGrad(flat_ * 30.0, bestR);
    float puff = sat(1.0 - cell.x * 1.1);
    float gap = smoothstep(0.0, 0.34, cell.y - cell.x);
    vec2 bestR2;
    vec2 cell2 = worleyGrad(flat_ * 84.0 + 3.0, bestR2);
    // Neighbouring drifts meet in a crease where their slopes flip. Within about two pixels of it
    // the slope eases off, so the crease reads as a soft valley instead of a stair-stepped line, and
    // the small drifts fade out once they shrink to a couple of pixels and could only shimmer.
    float seam = smoothstep(0.0, max(px * 30.0 * 2.0, 0.02), cell.y - cell.x);
    float seam2 = smoothstep(0.0, max(px * 84.0 * 2.0, 0.02), cell2.y - cell2.x);
    float small = 1.0 - smoothstep(0.3, 0.7, px * 84.0);
    // Exact unit-length orthonormal tangent basis of flat_ = dir0.xz / (1 + |dir0.y|) on S^2 (zero dFdx/dFdy!).
    float sig = dir0.y >= 0.0 ? 1.0 : -1.0;
    vec3 dFlatU = vec3(1.0, -sig * flat_.x, 0.0) - flat_.x * dir0;
    vec3 dFlatV = vec3(0.0, -sig * flat_.y, 1.0) - flat_.y * dir0;
    vec2 slopeXZ = -bestR / max(cell.x, 0.08) * (0.5 * seam) - bestR2 / max(length(bestR2), 0.08) * (0.14 * seam2 * small);
    vec3 Nd = normalize(Ng + (dFlatU * slopeXZ.x + dFlatV * slopeXZ.y) * 0.72);
    float crease = 0.176 + (1.0 - gap) * 0.276 + (1.0 - puff) * 0.26 + (1.0 - seam2) * 0.159;
    vec3 drift = popcornShade(Nd, V, vWorld, sat(crease), 0.0, 1.0, 0.0, shadow, mix(0.09, 0.565, puff));
    // Thin cloud over the drifts: full white cloud read as holes torn in the popcorn.
    col = mix(col, drift, driftWeight);
  }

  // City lights come out on the night side as the planet turns: static pattern pre-baked in tPlanetAux.g.
  if (uCities > 0.0) {
    float night = 1.0 - smoothstep(-0.22, 0.12, dot(Ng, uSunDir));
    // The painted light is soft all round; the night side needs to go properly dark to read.
    col *= 1.0 - 0.59 * (1.0 - smoothstep(-0.32, 0.1, dot(Ng, uSunDir))) * uCities;
    // Under the popcorn the lights still glow, softened, as if through snow.
    float city = cityPattern * inland * (1.0 - ice) * (1.0 - snow * 0.55) * (1.0 - cloud * 0.75);
    if (city > 0.001) {
      col += vec3(1.6, 1.05, 0.42) * city * night * uCities * (0.85 + 0.15 * sin(uTime * 3.0 + atan(d.z, d.x) * 54.0));
    }
  }
  // The air glows blue on the day side and warm along the line where night begins.
  float atmosphere = pow(1.0 - sat(dot(Ng, V)), 3.0);
  float sunward = dot(Ng, uSunDir);
  float dusk = smoothstep(-0.3, 0.0, sunward) * (1.0 - smoothstep(0.0, 0.35, sunward));
  col += (vec3(0.32, 0.56, 1.0) * mix(0.35, 1.0, smoothstep(-0.25, 0.4, sunward)) + vec3(1.0, 0.45, 0.2) * dusk * 0.6) * atmosphere * 0.85;
  // The same warm band lies on the ground where the sun is setting.
  col += albedo * vec3(1.0, 0.42, 0.18) * dusk * 0.18 * (1.0 - snow);
  gl_FragColor = vec4(applyFog(col, dist), 1.0);
}
`;

function* craterGeometry(): Generator<void, THREE.BufferGeometry, void> {
  const { floorY: f, rimY: r, innerR: i, outerR: o, skirtR: s } = CRATER;
  const kit = new Kit();
  // Clean stratified basalt caldera terraces descending smoothly onto the planet crust.
  const profile: Array<[number, number]> = [[s + 1, sphereY(s + 1) - 0.8]];
  for (let n = 0; n <= 20; n += 1) {
    const u = n / 20;
    const radius = lerp(s, o, u);
    const terrace = Math.sin(u * Math.PI * 8) * 0.09 * smooth(0.08, 0.25, u) * (1 - smooth(0.85, 1, u));
    profile.push([radius, coneY(radius) + 0.05 + terrace]);
  }
  profile.push([o - 0.3, r + 0.3], [i + 0.25, r + 0.25], [i, r - 0.2], [i - 0.15, f + 0.3], [i - 0.7, f], [0, f]);
  const rock = new THREE.Color('#473240');
  const ridge = new THREE.Color('#745766');
  const glow = new THREE.Color('#ff6e24');
  const glowHot = new THREE.Color('#ffcf5c');
  const inner = new THREE.Color('#25151d');
  // Broad radial basalt ribs and carved magma channels — no high-frequency foil crumple.
  const cone = P.lathe(profile, 96, 0.14, 2);
  const river = (a: number, rr: number): number =>
    Math.pow(Math.max(0, Math.cos(a * 5 + 0.8 + Math.sin(rr * 0.55) * 0.38)), 22) * (1 - smooth(s - 3, s, rr));
  const position = cone.getAttribute('position') as THREE.BufferAttribute;
  for (let n = 0; n < position.count; n += 1) {
    const x = position.getX(n);
    const y = position.getY(n);
    const z = position.getZ(n);
    const rr = Math.hypot(x, z);
    if (rr < o + 0.2 || rr > s - 0.2) continue;
    const a = Math.atan2(z, x);
    const buttress = Math.cos(a * 5 + 0.8 + Math.PI) * 0.28 + Math.cos(a * 10 - 0.4) * 0.1;
    const carve = river(a, rr) * 0.22;
    const blend = smooth(o, o + 1.8, rr) * (1 - smooth(s - 2.2, s, rr));
    position.setXYZ(n, x, y + (buttress - carve) * blend, z);
  }
  cone.computeVertexNormals();
  smoothLatheSeam(cone, 96);
  const lavaAt = (p: THREE.Vector3): number => {
    const rr = Math.hypot(p.x, p.z);
    const a = Math.atan2(p.z, p.x);
    return rr < i + 0.08 ? 0 : Math.min(1, Math.max(smooth(o + 0.9, o - 0.15, rr) * 0.88, river(a, rr) * 1.35));
  };
  yield;
  let lava = 0;
  kit.add(cone, {
    color: rock,
    gloss: 0.12,
    colorFn: (p, n, out) => {
      const rr = Math.hypot(p.x, p.z);
      lava = lavaAt(p);
      const shelf = smooth(0.35, 0.88, n.y);
      const band = 0.5 + 0.5 * Math.sin(p.y * 2.4);
      out.lerpColors(rock, ridge, shelf * 0.52 + smooth(0.5, 0.85, band) * 0.26);
      if (rr < i + 0.08) out.copy(inner);
      else {
        out.lerp(glow, smooth(0.08, 0.72, lava));
        out.lerp(glowHot, smooth(0.68, 1.0, lava) * 0.55);
      }
    },
    emissiveFn: () => lava * 0.82,
    ao: (p) => 0.74 + 0.26 * smooth(sphereY(s), r, p.y),
  });
  // At planetary scale the very first saucepan returns as a caldera.
  for (const radius of [6.12, 6.58]) {
    kit.add(P.torus(radius, 0.126, 8, 96), { ...M.brass, matrix: at(0, coneY(radius) + 0.18, 0, [Math.PI / 2, 0, 0]) });
  }
  for (let n = 0; n < 20; ++n) {
    const a = n * Math.PI * 0.1;
    const anchor = at(Math.sin(a) * 6.36, coneY(6.36) + 0.2, Math.cos(a) * 6.36, [0, a, 0]);
    kit.add(P.box(0.46, 0.29, 0.94, 0.12, 2), { ...M.iron, matrix: anchor.clone().multiply(at(0, 0, 0, [0.57, 0, 0])) });
    kit.add(P.sphere(0.132, 8, 6), { ...M.coal, matrix: anchor.multiply(at(0, 0.16, 0)) });
  }
  yield;
  crest(kit, at(0, coneY(8.1) + 0.42, 8.1, [-0.625, 0, 0], 1.36));
  for (const side of [-1, 1]) {
    const pipes = [6.42, 7.96, 9.8, 10.8, 12.35].map((radius, j) => {
      const a = side * (0.5 + 0.035 * j);
      return new THREE.Vector3(Math.sin(a) * radius, coneY(radius) + 0.26, Math.cos(a) * radius);
    });
    kit.add(P.tube(pipes, 0.134, 22, 8), M.copper);
    for (const p of pipes) kit.add(P.sphere(0.228, 10, 8), { ...M.brass, matrix: at(...p.toArray()) });
  }
  // Scattered angular basalt boulders resting around the caldera base skirt.
  for (let b = 0; b < 14; b += 1) {
    const a = (b / 14) * Math.PI * 2 + 0.22;
    const rr = s - 0.5 + (b % 3) * 0.27;
    const sz = 0.42 + (b % 3) * 0.16;
    kit.add(P.box(sz * 1.4, sz * 0.8, sz, 0.06, 1), {
      color: b % 2 ? '#4d3645' : '#644a58',
      gloss: 0.1,
      detail: 1,
      matrix: at(Math.cos(a) * rr, groundAt(rr) + sz * 0.2, Math.sin(a) * rr, [0.15, -a + 0.4, -0.18]),
    });
  }
  return kit.build();
}

const impacts = [
  [0.28, 0.32, 0.27], [-0.34, -0.14, 0.205], [0.16, -0.46, 0.146], [0.59, -0.13, 0.12],
  [-0.43, 0.42, 0.105], [-0.076, 0.064, 0.08], [-0.134, 0.682, 0.083], [-0.68, 0.151, 0.146],
  [0.582, 0.623, 0.067], [0.436, -0.486, 0.061], [-0.391, -0.655, 0.107], [0.04, -0.77, 0.047],
  [-0.504, 0.622, 0.067], [-0.55, 0.702, 0.037], [-0.052, 0.783, 0.073],
] as const;

function lunarRadius(nx: number, ny: number): number {
  let depth = 0;
  for (const [x, y, size] of impacts) {
    const d = Math.hypot(nx - x, ny - y) / size;
    const rim = 1 - smooth(0.04, 0.25, Math.abs(d - 0.93));
    depth += size * (0.303 * (1 - smooth(0.42, 0.95, d)) - 0.097 * rim);
  }
  return MOON_R * (1 - depth);
}

function moonGeometry(): THREE.BufferGeometry {
  const kit = new Kit();
  const moon = new THREE.SphereGeometry(MOON_R, 128, 78);
  const position = moon.getAttribute('position');
  const point = new THREE.Vector3();
  for (let j = 0; j < position.count; ++j) {
    point.fromBufferAttribute(position, j).divideScalar(MOON_R);
    if (point.z < 0.348) continue;
    position.setXYZ(j, ...point.multiplyScalar(lunarRadius(point.x, point.y)).toArray());
  }
  moon.computeVertexNormals();
  const shadow = new THREE.Color('#c68451');
  kit.add(moon, {
    color: '#fff1c4', gloss: 0.136, soft: 0.413, light: lightGroup(4, LIT.lunar), lightKeepsPaint: true,
    emissiveFn: (p) => 0.038 + 0.296 * smooth(0.966, 1.006, p.length() / MOON_R),
    ao: (p) => 0.562 + 0.438 * smooth(0.957, 1, p.length() / MOON_R),
    colorFn: (p, _n, out) => {
      const r = p.length() / MOON_R;
      const baked = Math.sin(p.x * 3.1 + p.z * 1.2) * Math.sin(p.y * 2.2 + p.x);
      out.lerp(shadow, 0.827 * (1 - smooth(0.965, 1, r))).multiplyScalar(0.906 + baked * 0.057);
    },
  });
  // Two soft impressions per boot, alternating down a curved path. Mount
  // each on its own tangent plane so the last pair hugs the horizon.
  const trail = new THREE.Vector3(0.41, -0.21, 1).projectOnPlane(ASTRONAUT_ON).normalize();
  const side = new THREE.Vector3().crossVectors(ASTRONAUT_ON, trail);
  for (let i = 0; i < 10; ++i) {
    const stride = 0.62 + i * 0.59;
    const bend = 0.17 * (i % 2 ? 1 : -1) + 0.033 * stride * stride;
    const normal = ASTRONAUT_ON.clone().multiplyScalar(MOON_R).addScaledVector(trail, stride).addScaledVector(side, bend).normalize();
    const centre = normal.clone().multiplyScalar(lunarRadius(normal.x, normal.y));
    const forward = trail.clone().addScaledVector(side, 0.066 * stride).projectOnPlane(normal).normalize();
    const matrix = new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(normal, forward), normal, forward).setPosition(centre);
    for (const toe of [true, false]) {
      kit.add(P.sphere(0.142, 8, 4), {
        color: '#ce8b55', gloss: 0.08, outline: 0, light: lightGroup(4, LIT.lunar), lightKeepsPaint: true,
        matrix: matrix.clone().multiply(at(0, -0.014, toe ? -0.086 : 0.124, [0, 0, 0], [toe ? 1 : 0.8, 0.16, toe ? 0.96 : 0.53])),
      });
    }
  }
  return kit.build();
}

/** The lunar crust splits along the basins that the camera just visited. The
 * seams come up through the ground from the centre to the rim, in five waves. */
function cracks(pieces: SetPieces, moon: THREE.Group): (heat: number) => void {
  const layers = Array.from({ length: 5 }, () => new Kit());
  const angular = (x: number, y: number, fade: number): THREE.Vector3 => {
    const n = new THREE.Vector3(x, y, Math.sqrt(Math.max(0, 1 - x * x - y * y))).normalize();
    return n.multiplyScalar(lunarRadius(n.x, n.y) - fade);
  };
  for (const [index, arc] of [
    [[-0.04, 0.02], [-0.16, 0.185], [-0.106, 0.264], [-0.348, 0.437], [-0.263, 0.561], [-0.431, 0.756]],
    [[-0.04, 0.02], [0.123, -0.103], [0.254, -0.046], [0.412, -0.21], [0.62, -0.132], [0.826, -0.337]],
    [[0.123, -0.103], [0.098, -0.246], [0.226, -0.373], [0.065, -0.65], [0.161, -0.918]],
    [[-0.04, 0.02], [-0.22, -0.14], [-0.477, -0.188], [-0.536, -0.331], [-0.763, -0.396]],
    [[-0.16, 0.185], [0.105, 0.269], [0.238, 0.551], [0.367, 0.52], [0.512, 0.75]],
    [[-0.22, -0.14], [-0.478, 0.015], [-0.721, 0.102], [-0.778, 0.238]],
  ].entries()) {
    for (let i = 1; i < arc.length; ++i) {
      const a = arc[i - 1]!, b = arc[i]!;
      const points = Array.from({ length: 9 }, (_, j) => {
        const u = j / 8;
        return angular(lerp(a[0]!, b[0]!, u), lerp(a[1]!, b[1]!, u), 0.027 * u);
      });
      const r = 0.156 - i * 0.016;
      const layer = Math.min(layers.length - 1, i - 1 + Math.floor(index / 3));
      const fissure = layers[layer]!;
      // A darker split in the biscuit crust keeps the hot core readable against the glow.
      const path = points.map((p) => p.clone().setLength(p.length() - r * 1.2));
      fissure.add(P.tube(path, r * 1.69, 9, 6), { ...M.coal, color: '#bb4611', emissive: 0.396 });
      fissure.add(P.tube(points, r * 0.749, 9, 6), { ...M.coal, color: i > 3 ? '#ff641c' : '#ff9919', emissive: 1.16 });
    }
  }
  const lines = layers.map((seams) => {
    const glow = pieces.part(seams.build(), moon, { shadow: false, ink: false });
    glow.visible = false;
    return glow;
  });
  return (heat) => {
    for (let i = 0; i < lines.length; ++i) {
      const start = 0.182 + 0.119 * i;
      lines[i]!.visible = heat > start;
      lines[i]!.scale.setScalar(0.972 + 0.034 * smooth(start, start + 0.18, heat));
    }
  };
}

/**
 * Deep space round the planet: indigo above, violet below, faint nebulae and a milky band, and
 * stars of every size that twinkle. Drawn in one pass on the inside of a large sphere.
 */
const spaceFragment = /* glsl */ `
uniform float uTime;
uniform vec3 uTop, uLow;
varying vec3 vDir;
float snoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float a = mix(mix(hash31(i), hash31(i + vec3(1, 0, 0)), u.x), mix(hash31(i + vec3(0, 1, 0)), hash31(i + vec3(1, 1, 0)), u.x), u.y);
  float b = mix(mix(hash31(i + vec3(0, 0, 1)), hash31(i + vec3(1, 0, 1)), u.x), mix(hash31(i + vec3(0, 1, 1)), hash31(i + vec3(1, 1, 1)), u.x), u.y);
  return mix(a, b, u.z);
}
float sfbm(vec3 p) { return snoise(p) * 0.55 + snoise(p * 2.2 + 4.1) * 0.3 + snoise(p * 4.6 + 1.3) * 0.15; }
// One layer of stars: a few cells of a grid round the sky hold a star each.
vec3 starLayer(vec3 d, float scale, float density, float seed) {
  vec3 p = d * scale + seed;
  vec3 cell = floor(p);
  float h = hash31(cell);
  if (h < 1.0 - density) return vec3(0.0);
  vec3 center = vec3(hash31(cell + 1.7), hash31(cell + 5.3), hash31(cell + 9.1)) * 0.6 + 0.2;
  float r = length(fract(p) - center);
  // At least a pixel wide wherever they are, so they never shimmer away to nothing.
  float px = length(fwidth(p));
  float size = max(0.06, px * 0.9);
  float twinkle = 0.75 + 0.25 * sin(uTime * (1.5 + h * 3.0) + h * 40.0);
  float bright = (0.6 + 2.2 * pow(fract(h * 97.0), 3.0)) * twinkle * min(1.0, 0.06 / size);
  vec3 tint = mix(vec3(0.85, 0.9, 1.0), vec3(1.0, 0.88, 0.7), step(0.7, fract(h * 13.0)));
  return tint * bright * (1.0 - smoothstep(0.0, size, r));
}
void main() {
  vec3 d = normalize(vDir);
  vec3 col = mix(uLow, uTop, sat(d.y * 0.65 + 0.5));
  float n = sfbm(d * 2.3 + 1.0);
  float n2 = sfbm(d * 4.2 + 7.0);
  col += vec3(0.32, 0.08, 0.42) * smoothstep(0.48, 0.85, n) * 0.22;
  col += vec3(0.04, 0.2, 0.32) * smoothstep(0.55, 0.9, n2) * 0.16;
  // A tilted galactic plane crosses the play camera and opens out behind the moon.
  float axis = dot(d, normalize(vec3(-0.38, 1.0, -0.11))) + (n2 - 0.5) * 0.18;
  float band = exp(-axis * axis * 59.0);
  col += mix(vec3(0.02, 0.21, 0.53), vec3(0.44, 0.065, 0.27), n) * band * (0.15 + 0.86 * n2);
  // Project the nearby stars onto the dome. A plane of scattered points, unlike
  // a slice through volume noise, stays legible at final camera distance.
  vec2 field = vec2(atan(d.z, d.x), asin(clamp(d.y, -1.0, 1.0))) * 66.845076;
  vec2 id = floor(field);
  vec2 random = hash22(id);
  vec2 uv = abs(fract(field) - (0.22 + random * 0.56));
  float radius = 0.027 + 0.036 * random.y;
  float aa = max(0.012, min(0.12, length(fwidth(field)) * 0.42));
  float point = 1.0 - smoothstep(radius - aa, radius + aa, length(uv));
  float crossStar = 1.0 - smoothstep(0.09, 0.2, max(uv.x, uv.y) + min(uv.x, uv.y) * 5.5);
  float blink = 0.78 + 0.22 * sin(uTime * 1.9 + random.y * 72.0);
  col += mix(vec3(0.58, 0.8, 1.0), vec3(1.0, 0.76, 0.39), random.y)
    * (point + crossStar * step(0.977, random.x) * 1.75) * step(0.78 - 0.32 * band, random.x) * blink * 1.75;
  col += starLayer(d, 70.0, 0.06, 0.0);
  col += starLayer(d, 150.0, 0.05 + band * 0.12, 31.0) * 0.6;
  gl_FragColor = vec4(col, 1.0);
}
`;

function spaceMesh(): THREE.Mesh {
  const hash31 = 'float hash31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }\n';
  const mesh = new THREE.Mesh(
    // The moon starts over 440 units from the centre. Keep its portrait orbit inside the stars too.
    new THREE.SphereGeometry(548, 32, 20),
    new THREE.ShaderMaterial({
      name: 'space',
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `${GLSL_UTIL}\n${hash31}${spaceFragment}`,
      uniforms: { uTime: globals.uTime, uTop: { value: new THREE.Color('#0c0a30') }, uLow: { value: new THREE.Color('#2a1650') } },
      side: THREE.BackSide,
      depthWrite: false,
    }),
  );
  mesh.frustumCulled = false;
  // Let opaque surfaces reject the expensive star field at early depth test.
  mesh.renderOrder = 1;
  return mesh;
}

/** Earth light groups: the neon ad ring once bought, and the lights on the launch tower. */
const LIT = { ring: 0, pad: 1, lunar: 2 } as const;
/**
 * The moon starts far off and small, high in the corner of the picture, and closes in on MOON_PLAY
 * as the planet fills up; the ending then glides it on to MOON_HOME, where its own camera wants it.
 */
const MOON_FAR = new THREE.Vector3(-169, -55, -405);
const MOON_PLAY = new THREE.Vector3(-80, -16, -136);
/** Seconds the ending takes to bring the moon from where play left it. */
const MOON_GLIDE = 2.6;
/** Where the toy astronaut stands on the moon, as a direction from its center. */
const ASTRONAUT_ON = new THREE.Vector3(-0.38, 0.84, 0.39).normalize();
const PAD_AT = new THREE.Vector3(-29.32, 0, -7.137);
const RING_RADIUS = 50;
const UP = new THREE.Vector3(0, 1, 0);

function rocketGeometry(): THREE.BufferGeometry {
  // A toy rocket on its pad beside a red launch tower; the windows light up after dark.
  const kit = new Kit();
  const white = { color: '#f4f2ee', gloss: 0.8, coat: 0.45 };
  const red = { color: '#d8313a', gloss: 0.85, coat: 0.45 };
  kit.add(P.puck(3.1, 2.9, 0.6, 28, 0.15), { color: '#b7ad9f', gloss: 0.15, pattern: 7.3 });
  kit.add(P.lathe([[0, 0.6], [1.0, 0.6], [1.15, 1.0], [1.15, 4.4], [0.95, 5.5], [0.5, 6.3], [0, 6.7]], 28, 0.12, 3), { ...white, matrix: at(0, 0.3, 0) });
  kit.add(P.lathe([[0.97, 5.42], [0.98, 5.45], [0.55, 6.25], [0.52, 6.25]], 28, 0.05, 2), { ...red, matrix: at(0, 0.3, 0) });
  kit.add(P.torus(1.16, 0.08, 6, 28), { ...red, outline: 0.4, matrix: at(0, 2.2, 0, [Math.PI / 2, 0, 0]) });
  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * Math.PI * 2;
    kit.add(P.box(0.14, 1.6, 1.1, 0.06, 1), { ...red, matrix: at(Math.cos(a) * 1.3, 1.5, Math.sin(a) * 1.3, [0, -a, 0.12]) });
  }
  for (const y of [3.3, 4.3]) {
    kit.add(P.puck(0.34, 0.34, 0.12, 16, 0.04), { color: '#e4b252', gloss: 0.85, metal: 1, matrix: at(0, y, 1.1, [Math.PI / 2, 0, 0]) });
    kit.add(P.puck(0.26, 0.26, 0.14, 16, 0.03), { color: '#ffe9a6', emissive: 0.7, outline: 0, light: lightGroup(4, LIT.pad), matrix: at(0, y, 1.12, [Math.PI / 2, 0, 0]) });
  }
  // The tower: four red legs, cross-braced, with a walkway arm and warning lights on top.
  for (const [x, z] of [[2.2, -0.7], [3.6, -0.7], [2.2, 0.7], [3.6, 0.7]] as const) kit.add(P.box(0.22, 7.6, 0.22, 0.06, 1), { ...red, matrix: at(x, 4.2, z) });
  for (let level = 0; level < 6; level += 1) {
    const y = 1.2 + level * 1.2;
    for (const z of [-0.7, 0.7]) kit.add(P.box(1.4, 0.12, 0.12, 0.04, 1), { ...red, outline: 0.4, matrix: at(2.9, y, z, [0, 0, level % 2 ? 0.6 : -0.6]) });
  }
  kit.add(P.box(1.5, 0.18, 0.5, 0.05, 1), { color: '#5a6478', gloss: 0.5, metal: 0.6, matrix: at(1.6, 4.8, 0) });
  for (const x of [2.2, 3.6]) kit.add(P.sphere(0.18, 8, 6), { color: '#ff4a3f', emissive: 1, outline: 0, light: lightGroup(4, LIT.pad), matrix: at(x, 8.1, 0) });
  return kit.build();
}

function flagGeometry(): THREE.BufferGeometry {
  // A miniature of the stove's badge has made it all the way to the moon.
  const kit = new Kit();
  kit.add(P.puck(0.036, 0.032, 1.95, 10, 0.01), { color: '#d3dce6', gloss: 0.8, metal: 0.86 });
  kit.add(P.sphere(0.067, 10, 6), { ...M.brass, matrix: at(0, 1.95, 0) });
  kit.add(P.box(1.03, 0.685, 0.052, 0.023, 1), { ...M.canvasRed, matrix: at(0.55, 1.49, 0) });
  for (const y of [1.198, 1.782]) {
    kit.add(P.slab(1.04, 0.035, 0.057), { color: '#ffd378', outline: 0, matrix: at(0.55, y, 0) });
    kit.add(P.puck(0.054, 0.054, 0.074, 10, 0.013), { ...M.brass, outline: 0, matrix: at(0, y - 0.037, 0) });
  }
  crest(kit, at(0.55, 1.49, 0.046, [0, 0, 0], 0.245));
  return kit.build();
}

function adRingGeometry(): THREE.BufferGeometry {
  // A great ring round the planet carrying six neon 「砰」, readable from anywhere in orbit.
  const kit = new Kit();
  const steel = { color: '#5a6478', gloss: 0.7, metal: 0.8, wear: 0.3 };
  kit.add(P.torus(RING_RADIUS, 0.55, 6, 120), { ...steel, matrix: at(0, 0, 0, [Math.PI / 2, 0, 0]) });
  kit.add(P.torus(RING_RADIUS, 0.22, 4, 120), { color: '#ffd23f', gloss: 0.6, emissive: 0.6, outline: 0, light: lightGroup(4, LIT.ring), matrix: at(0, 0.62, 0, [Math.PI / 2, 0, 0]) });
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    const x = Math.cos(a) * RING_RADIUS;
    const z = Math.sin(a) * RING_RADIUS;
    const turn = Math.PI / 2 - a;
    kit.add(P.box(0.5, 2.6, 0.5, 0.1, 1), { ...steel, matrix: at(x, 1.3, z, [0, turn, 0]) });
    neonPop(kit, at(x, 4.6, z, [0, turn, 0], 3.2), { ...NEON_PINK, light: lightGroup(4, LIT.ring) });
  }
  return kit.build();
}

const auroraVertex = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld, vNormal;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

// Curtains of buttery light, rippling and drifting round the pole.
const auroraFragment = /* glsl */ `
uniform float uTime, uStrength;
varying vec2 vUv;
varying vec3 vWorld, vNormal;
void main() {
  float around = vUv.x * 6.2831853;
  float streaks = 0.55 + 0.45 * sin(around * 38.0 + sin(around * 5.0 + uTime * 0.6) * 3.0 + uTime * 0.9);
  streaks *= 0.6 + 0.4 * sin(around * 11.0 - uTime * 0.4);
  float height = vUv.y;
  float fade = smoothstep(0.0, 0.18, height) * (1.0 - smoothstep(0.45, 1.0, height));
  vec3 color = mix(vec3(1.0, 0.82, 0.32), vec3(1.0, 0.55, 0.7), smoothstep(0.2, 0.95, height));
  float face = abs(dot(normalize(vNormal), normalize(cameraPosition - vWorld)));
  vec3 veil = mix(color, vec3(0.316, 0.727, 0.936), 0.477 * sin(height * 3.14159));
  float back = smoothstep(-0.4, 0.746, dot(normalize(vWorld.xz), normalize(cameraPosition.xz)));
  gl_FragColor = vec4(veil * streaks * fade * (0.3 + face * 0.64) * (1.0 - 0.712 * back) * uStrength, 0.0);
}
`;

/** The aurora: a wavy band of curtain round the crater, standing clear of the popcorn cap. */
function auroraMesh(): THREE.Mesh {
  const around = 180;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= around; i += 1) {
    const a = (i / around) * Math.PI * 2;
    const r = 19 + Math.sin(a * 3) * 2.2 + Math.sin(a * 7 + 1) * 1.1;
    const base = sphereY(r) + 6;
    const top = base + 9 + Math.sin(a * 5 + 2) * 3;
    for (const [y, v] of [[base, 0], [top, 1]] as const) {
      positions.push(Math.cos(a) * r, y, Math.sin(a) * r);
      uvs.push(i / around, v);
    }
    if (i < around) {
      const k = i * 2;
      indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.ShaderMaterial({
      name: 'aurora',
      vertexShader: auroraVertex,
      fragmentShader: auroraFragment,
      uniforms: { uTime: globals.uTime, uStrength: { value: 0 } },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      // Alpha holds the floor reflection mask, which light in the air must not touch.
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    }),
  );
  mesh.renderOrder = 3;
  return mesh;
}

const steam = new THREE.Color(0.95, 0.92, 0.9);
const lava = new THREE.Color(2.6, 1, 0.25);
const flashColor = new THREE.Color(3, 2.4, 1.5);
const debris = new THREE.Color('#fff2d2');
const m = new THREE.Matrix4();
const q = new THREE.Quaternion();
const v = new THREE.Vector3();
const s = new THREE.Vector3();

function* buildEarth(stage: Stage, root: THREE.Group): SceneBuild {
  const sky = new THREE.Group();
  root.add(sky);
  sky.add(spaceMesh());
  yield;

  const hash31 = 'float hash31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }\n';
  // Pre-bake static planetary elevation, climate, ice, city clusters and snow-edge noise into seamless cubemaps.
  const bakeSize = stage.quality.tier === 'low' || stage.quality.tier === 'medium' ? 256 : 512;
  const planetGeo = new THREE.WebGLCubeRenderTarget(bakeSize, {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false,
    depthBuffer: false,
  });
  const planetAux = new THREE.WebGLCubeRenderTarget(bakeSize, {
    type: THREE.UnsignedByteType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    generateMipmaps: false,
    depthBuffer: false,
  });
  const bakeGeo = new THREE.BufferGeometry();
  bakeGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const geoFace = { value: 0 };
  const auxFace = { value: 0 };
  const geoBakeMat = new THREE.ShaderMaterial({
    name: 'planet-geo-bake',
    vertexShader: cubeBakeVertex,
    fragmentShader: `${GLSL_UTIL}\n${hash31}${planetGeoBakeFragment}`,
    uniforms: { uFace: geoFace },
    depthTest: false,
    depthWrite: false,
  });
  const auxBakeMat = new THREE.ShaderMaterial({
    name: 'planet-aux-bake',
    vertexShader: cubeBakeVertex,
    fragmentShader: `${GLSL_UTIL}\n${hash31}${planetAuxBakeFragment}`,
    uniforms: { uFace: auxFace },
    depthTest: false,
    depthWrite: false,
  });
  const bakeQuad = new THREE.Mesh(bakeGeo, geoBakeMat);
  bakeQuad.frustumCulled = false;
  const bakeScene = new THREE.Scene();
  bakeScene.add(bakeQuad);
  const bakeCamera = new THREE.Camera();
  const savedClear = new THREE.Color();
  const renderer = stage.renderer;
  // Both bake shaders are compiled by the driver in parallel before the first face is drawn: drawing
  // with them straight away blocked that frame until they were done, about 0.3 s in the town. They
  // are compiled against a cube target, as they will be drawn, since the target decides their output.
  const auxQuad = new THREE.Mesh(bakeGeo, auxBakeMat);
  auxQuad.frustumCulled = false;
  bakeScene.add(auxQuad);
  const compileTarget = renderer.getRenderTarget();
  renderer.setRenderTarget(planetGeo, 0);
  renderer.compile(bakeScene, bakeCamera);
  renderer.setRenderTarget(compileTarget);
  bakeScene.remove(auxQuad);
  // Building the set needs only the texture handles. Let both climate
  // shaders link while the globe, clouds, glove and characters take shape.

  const globeUniforms = {
    ...globals,
    ...popcornUniforms,
    uSnowLine: { value: 2 },
    uSpin: { value: 0 },
    uCities: { value: 0 },
    tPlanetGeo: { value: planetGeo.texture },
    tPlanetAux: { value: planetAux.texture },
  };
  const globeKit = new Kit();
  globeKit.add(new THREE.SphereGeometry(R, 128, 88), { color: '#ffffff', outline: 1.4 });
  const globeGeometry = globeKit.build();
  globeGeometry.addEventListener('dispose', () => {
    planetGeo.dispose();
    planetAux.dispose();
  });
  yield;
  const globe = new THREE.Mesh(
    globeGeometry,
    new THREE.ShaderMaterial({
      name: 'globe',
      vertexShader: globeVertex,
      fragmentShader: `${GLSL_UTIL}\n${hash31}${GLSL_LIGHT_PARS}\n${POPCORN_SHADING}\n${globeFragment}`,
      uniforms: globeUniforms,
    }),
  );
  globe.position.y = -R;
  root.add(globe);
  const globeInk = new THREE.Mesh(globeGeometry, toyMaterials().outline);
  globeInk.position.y = -R;
  root.add(globeInk);
  stage.shadow.add(globe, toyMaterials().depth);
  yield;
  const cover = yield* seedDrifts(stage, root, R);
  // A thin blue shell of air around the planet.
  const air = new THREE.Mesh(
    new THREE.SphereGeometry(R * 1.055, 64, 40),
    new THREE.ShaderMaterial({
      name: 'atmosphere',
      vertexShader: 'varying vec3 vN, vP; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `
        uniform vec3 uSunDir, uCenter;
        varying vec3 vN, vP;
        void main() {
          float g = pow(smoothstep(0.0, 0.321, abs(dot(normalize(vN), normalize(cameraPosition - vP)))), 2.39);
          float sunward = dot(normalize(vP - uCenter), uSunDir);
          float dusk = smoothstep(-0.3, 0.0, sunward) * (1.0 - smoothstep(0.0, 0.35, sunward));
          vec3 glow = vec3(0.3, 0.55, 1.0) * mix(0.3, 1.0, smoothstep(-0.25, 0.4, sunward)) + vec3(1.0, 0.45, 0.2) * dusk * 0.7;
          gl_FragColor = vec4(glow * g * 0.549, 0.0);
        }`,
      uniforms: { uSunDir: globals.uSunDir, uCenter: { value: new THREE.Vector3(0, -R, 0) } },
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    }),
  );
  air.position.y = -R;
  root.add(air);
  // Start the expensive per-pixel program before the cut, without sampling
  // either texture. The six faces finish before this generator returns.
  stage.requestCompile(root);
  yield;

  const crater = addToy(stage, root, yield* craterGeometry());
  yield;

  const moon = new THREE.Group();
  moon.position.copy(MOON_HOME);
  sky.add(moon);
  addToy(stage, moon, moonGeometry());
  yield;

  // The moon's true form: a kernel the size of a moon.
  const moonFlake = new PieceBatches(stage, sky, 1);
  const initialFlake = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.5, 1.3, 0.2));
  const flakeQuat = initialFlake.clone();
  const snow = new PopcornSnow(root, { count: 560, size: 0.4, height: 86, radius: 50, center: [0, -14, -4] });
  yield;

  const hand = yield* ovenGlove(stage, sky);

  // Every orbital mirror turns on the moon for the finale.
  const moonBeams = ORBITAL_SLOTS.map((slot) => {
    const beam = addLightBeam(root, new THREE.Vector3(slot.x, slot.y + 2.6, slot.z), MOON_HOME, 0.5, MOON_R * 0.55, '#ffd28a', 0);
    beam.visible = false;
    return beam;
  });
  let orbitals = 0;
  const setBeams = (strength: number): void => {
    moonBeams.forEach((beam, index) => {
      beam.visible = strength > 0 && index < orbitals;
      (beam.material as THREE.ShaderMaterial).uniforms.uStrength!.value = strength;
    });
  };
  yield;

  // The astronaut, the launch pad and the ad ring share one rig; the aurora is a light of its own.
  const pieces = new SetPieces(root);
  const splitMoon = cracks(pieces, moon);
  yield;
  const astronaut = toyFigure(pieces, sky, { skin: '#f4f6fa', shirt: '#f4f6fa', pants: '#e3e6ec', hat: 'helmet' });
  astronaut.root.scale.setScalar(2.5);
  const flag = pieces.group(sky);
  flag.scale.setScalar(2.5);
  pieces.part(flagGeometry(), flag);
  // The figure, the rocket and the ring in one step took 13-14 ms of a frame in the town.
  yield;
  const pad = pieces.group(root, PAD_AT.x, sphereY(Math.hypot(PAD_AT.x, PAD_AT.z)) - 0.15, PAD_AT.z);
  pad.quaternion.setFromUnitVectors(UP, planetUp(R, pad.position.x, pad.position.y, pad.position.z));
  pad.scale.setScalar(1.25);
  pieces.part(rocketGeometry(), pad);
  yield;
  const ringTilt = pieces.group(root, 0, -R, 0);
  ringTilt.rotation.set(0.3, 0, -0.2);
  const ring = pieces.group(ringTilt);
  pieces.part(adRingGeometry(), ring, { shadow: false });
  pieces.decoration('decor-ring', ringTilt, 14);
  yield;
  // Hidden things to find (src/content/props.ts): a satellite with a camera, a cloud. The moon is the third.
  const satellite = pieces.group(root, SATELLITE_AT.x, SATELLITE_AT.y, SATELLITE_AT.z);
  satellite.rotation.set(0.25, 0.9, 0.15);
  const focusSatellite = weatherStation(pieces, satellite);
  yield;
  const cloud = pieces.group(root, CLOUD_AT.x, CLOUD_AT.y, CLOUD_AT.z);
  const puff = nimbus(pieces, cloud);
  yield;
  const courier = new Postbird(pieces, 4);
  yield;
  yield* pieces.build(stage);
  const aurora = auroraMesh();
  aurora.visible = false;
  root.add(aurora);
  const auroraStrength = (aurora.material as THREE.ShaderMaterial).uniforms.uStrength!;
  let auroraWanted = 0;
  const bank = new LightBank(4, [{ style: 'neon' }, { at: 0.42, style: 'bulb' }, { style: 'bulb' }]);
  yield;

  // The asynchronous driver polls once per slice. A synchronous capture can go
  // straight to a blocking draw after a bounded number of polls.
  const bakePrograms = [geoBakeMat.name, auxBakeMat.name];
  try {
    for (let i = 0; i < 240 && !stage.programsReady(bakePrograms); i++) {
      stage.waitingForBake = true;
      yield;
    }
  } finally {
    stage.waitingForBake = false;
  }
  for (let face = 0; face < 6; face += 1) {
    const prevTarget = renderer.getRenderTarget();
    const prevCubeFace = renderer.getActiveCubeFace();
    const prevMip = renderer.getActiveMipmapLevel();
    renderer.getClearColor(savedClear);
    const prevClearAlpha = renderer.getClearAlpha();
    const prevAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    geoFace.value = face;
    bakeQuad.material = geoBakeMat;
    renderer.setRenderTarget(planetGeo, face);
    renderer.render(bakeScene, bakeCamera);
    auxFace.value = face;
    bakeQuad.material = auxBakeMat;
    renderer.setRenderTarget(planetAux, face);
    renderer.render(bakeScene, bakeCamera);
    renderer.autoClear = prevAutoClear;
    renderer.setClearColor(savedClear, prevClearAlpha);
    renderer.setRenderTarget(prevTarget, prevCubeFace, prevMip);
    yield;
  }
  bakeGeo.dispose();
  geoBakeMat.dispose();
  auxBakeMat.dispose();

  const craterKick = new Spring(0, 420, 15);
  const astronautHop = new Spring(0, 60, 6);
  let time = 0;
  let steamTimer = 0;
  let spin = 0;
  let finaleTime = -1;
  let popped = false;

  const cues = new Cues();
  const selfie = new Pulse(1.6);
  const cloudWobble = new Wobble(cloud, { axis: 'z', squash: 0.3, turn: 0.08, stiffness: 160, damping: 5 });
  const moonSquish = new Spring(0, 140, 6);
  let rain = 0;
  const lens = new THREE.Vector3();
  const satelliteSpot = SATELLITE_AT.clone();
  const cloudSpot = CLOUD_AT.clone();
  const moonSpot = new THREE.Vector3();
  const lookAtCamera = new THREE.Matrix4();
  const lensRotation = new THREE.Quaternion();
  const snap = (ctx: SceneContext) => {
    selfie.start();
    cues.after(0.75, () => {
      satellite.updateMatrixWorld();
      root.worldToLocal(satellite.localToWorld(lens.set(0, 0.1, 2.115)));
      ctx.sprites.spawn({ x: lens.x, y: lens.y, z: lens.z, sizeStart: 2, sizeEnd: ctx.director.calm ? 4 : 16, life: 0.32, color: shutterColor, alpha: 0.85, additive: 1, kind: SpriteKind.Puff });
      gag.sparkle(ctx, lens, 2.5, 6);
    });
  };
  const eggs: EggSpot[] = [
    {
      id: 'egg-satellite',
      position: satelliteSpot,
      radius: 4.5,
      active: () => finaleTime < 0 && !selfie.busy,
      play: snap,
    },
    {
      id: 'egg-cloud',
      position: cloudSpot,
      radius: 4,
      active: () => finaleTime < 0,
      play() {
        // A squeeze, and down comes popcorn rain.
        cloudWobble.kick(1);
        rain = 1.6;
      },
    },
    {
      id: 'egg-moon',
      position: moonSpot,
      radius: MOON_R,
      active: () => finaleTime < 0 && !popped,
      play(ctx) {
        // It wobbles like a poked jelly and gives off heat; the astronaut jumps.
        moonSquish.kick(-9);
        astronautHop.kick(5);
        for (let i = 0; i < 3; i += 1) cues.after(i * 0.18, () => ctx.sprites.spawn({ x: moon.position.x, y: moon.position.y, z: moon.position.z, sizeStart: MOON_R * moon.scale.x * 1.8, sizeEnd: MOON_R * moon.scale.x * 3.4, life: 0.6, color: heatColor, alpha: 0.45, additive: 1, kind: SpriteKind.Ring }));
        gag.puff(ctx, v.copy(moon.position).addScaledVector(UP, MOON_R * moon.scale.x), 4, steam, 8);
      },
    },
  ];
  let lavaTimer = 0;
  let story = 0;
  const carried = new THREE.Vector3();
  const astronautVelocity = new THREE.Vector3();
  const flagOn = ASTRONAUT_ON.clone().applyAxisAngle(UP, 0.32);
  const placeCrew = (): void => {
    standOnMoon(astronaut.root, moon, ASTRONAUT_ON, MOON_R - 0.1, Math.max(0, astronautHop.value) * 1.4);
    standOnMoon(flag, moon, flagOn, MOON_R - 0.15, 0);
  };

  const tell = (u: number, dt: number, instant: boolean, calm: boolean): void => {
    story = u;
    bank.update(u, dt, instant, calm);
    const [toMid, toLate] = storyWeights(u);
    globeUniforms.uCities.value = lerp(lerp(0, 0.55, toMid), 1, toLate);
    auroraStrength.value += (auroraWanted - auroraStrength.value) * (instant ? 1 : Math.min(1, dt * 1.5));
    aurora.visible = auroraStrength.value > 0.01;
  };

  /** The astronaut keeps to the moon, hops in the low gravity, and waves now and then. */
  const updateAstronaut = (dt: number): void => {
    const hop = Math.max(0, astronautHop.update(dt));
    if (!popped) {
      // The finale moves the moon *after* this update. Pose its passengers there.
      if (finaleTime < 0) placeCrew();
      if (Math.floor(time / 6.5) !== Math.floor((time - dt) / 6.5)) astronautHop.kick(4);
    } else {
      // Thrown clear when the moon goes pop, tumbling off into space.
      astronautVelocity.y -= 3 * dt;
      astronaut.root.position.addScaledVector(astronautVelocity, dt);
      astronaut.root.rotateX(dt * 2.2);
      astronaut.root.rotateZ(dt * 1.3);
    }
    const wave = smooth(0, 0.2, (time % 9) - 6) * (1 - smooth(1.6, 1.9, (time % 9) - 6));
    astronaut.armR.rotation.set(0, 0, lerp(0.15, 2.7 + Math.sin(time * 10) * 0.3, wave));
    astronaut.armL.rotation.set(0, 0, -0.15 - hop * 0.6);
    astronaut.head.rotation.y = Math.sin(time * 0.5) * 0.4;
  };

  const showMoonFlake = (scale: number, pop: number, glow: number): void => {
    moonFlake.begin();
    m.compose(MOON_HOME, q.copy(flakeQuat), s.setScalar(scale));
    moonFlake.push(0, m, pop, glow);
    moonFlake.end();
  };

  const placeHand = (t: number): void => {
    hand.move(t, carried);
    root.position.copy(carried);
    sky.position.copy(carried).negate();
  };

  const finale: FinalePlan = {
    duration: FINALE_END,
    beats: [
      [HEAT_START, 'moon-heat'],
      [POP_AT - 0.75, 'moon-silence'],
      [POP_AT, 'moon-pop'],
      [HAND_IN, 'hand'],
      [GRAB_AT, 'grab'],
    ],
    camera: endingCamera,
    update(t, dt, ctx) {
      if (finaleTime < 10.441 && t >= 10.441) snap(ctx);
      finaleTime = t;
      cover(-2);
      // One last postcard. Retract the ring and sail out of the glove's way.
      const clear = smooth(11.693, 14.07, t);
      satellite.position.copy(SATELLITE_AT);
      satellite.position.x -= 78 * clear;
      satellite.position.y += 17 * clear + 8 * Math.sin(clear * Math.PI);
      satellite.position.z += Math.sin(clear * Math.PI) * 9 - clear * 19;
      ring.scale.setScalar(1 - 0.476 * smooth(11.828, 12.826, t));
      ring.visible = t < 12.85;
      globeUniforms.uSnowLine.value = -2;
      snow.setAmount(1);
      const heat = smooth(HEAT_START, POP_AT - 0.75, t);
      splitMoon(heat);
      bank.want(LIT.lunar, !popped);
      bank.dim(LIT.lunar, heat * 0.852);
      setBeams(popped ? 0 : heat * 0.5);
      if (!popped) {
        // Hold the moon still for the silence in the score before it bursts.
        const tremble = heat * heat * (ctx.director.calm ? 0.093 : 0.619) * (1 - smooth(POP_AT - 0.75, POP_AT - 0.45, t));
        const swell = 1 + heat * heat * 0.42;
        moon.position.lerpVectors(MOON_PLAY, MOON_HOME, easeInOutCubic(clamp01(t / MOON_GLIDE)));
        moon.position.x += Math.sin(t * 61) * tremble;
        moon.position.y += Math.cos(t * 53) * tremble;
        const squeeze = 0.16 * smooth(POP_AT - 0.32, POP_AT - 0.09, t);
        moon.scale.set(swell / Math.sqrt(1 - squeeze), swell * (1 - squeeze), swell / Math.sqrt(1 - squeeze));
        placeCrew();
        if (t >= POP_AT) {
          popped = true;
          moon.visible = flag.visible = false;
          astronautVelocity.copy(ASTRONAUT_ON).multiplyScalar(26).add(v.set(6, 4, 8));
          for (let i = 0; i < 50; i += 1) {
            const a = ctx.rng.range(0, 6.28);
            const b = ctx.rng.range(-1, 1);
            const r = Math.sqrt(1 - b * b);
            const speed = ctx.rng.range(8, 34);
            ctx.sprites.spawn({ x: MOON_HOME.x, y: MOON_HOME.y, z: MOON_HOME.z, vx: Math.cos(a) * r * speed, vy: b * speed, vz: Math.sin(a) * r * speed, drag: 0.5, sizeStart: ctx.rng.range(0.6, 1.8), sizeEnd: 0.4, life: ctx.rng.range(1.6, 3.2), color: debris, alpha: 1, kind: SpriteKind.Fleck, spin: ctx.rng.range(-4, 4) });
          }
          ctx.sprites.spawn({ x: MOON_HOME.x, y: MOON_HOME.y, z: MOON_HOME.z, sizeStart: 34, sizeEnd: 70, life: 0.5, color: flashColor, alpha: 1, additive: 1, kind: SpriteKind.Star, spin: 0.5 });
          ctx.sprites.spawn({ x: MOON_HOME.x, y: MOON_HOME.y, z: MOON_HOME.z, sizeStart: 14, sizeEnd: 90, life: 0.9, color: flashColor, alpha: 0.5, additive: 1, kind: SpriteKind.Ring });
        }
      }
      if (popped) {
        const age = t - POP_AT;
        const pop = age < 0.16 ? lerp(0.1, 1.28, easeOutCubic(age / 0.16)) : 1 + 0.28 * Math.exp(-(age - 0.16) * 7) * Math.cos((age - 0.16) * 22);
        flakeQuat.premultiply(q.setFromAxisAngle(v.set(0.3, 1, 0.2).normalize(), dt * 0.1));
        showMoonFlake(MOON_R * 1.5 * easeOutBack(clamp01(age / 0.2), 1.4), pop, 0.85 * Math.exp(-age * 4.4));
      }
      if (t >= HAND_IN - 0.1) {
        placeHand(t);
      }
    },
    showFinal() {
      finaleTime = FINALE_END;
      cover(-2);
      hand.hide();
      splitMoon(0);
      ring.visible = true;
      ring.scale.setScalar(1);
      satellite.position.copy(SATELLITE_AT);
      root.position.set(0, 0, 0);
      sky.position.set(0, 0, 0);
      globeUniforms.uSnowLine.value = -2;
      snow.setAmount(1);
      popped = true;
      moon.visible = false;
      astronaut.root.visible = false;
      flag.visible = false;
      setBeams(0);
      showMoonFlake(MOON_R * 1.5, 1, 0);
    },
    reset() {
      // showFinal has returned the planet and sky to their original transforms.
      // Empty the one-piece batch too, including its depth pass.
      moonFlake.begin();
      moonFlake.end();
      flakeQuat.copy(initialFlake);
      finaleTime = -1;
      popped = false;
      moon.visible = astronaut.root.visible = flag.visible = true;
      moon.position.copy(MOON_PLAY);
      moon.scale.setScalar(1);
      astronautHop.value = astronautHop.velocity = 0;
      astronautVelocity.setScalar(0);
      updateAstronaut(0);
      bank.dim(LIT.lunar, 0);
      bank.want(LIT.lunar, true);
    },
  };

  return {
    finale,
    portrait: moon,
    eggs: [...eggs, courier.spot],
    progress: tell,
    upgradesChanged(owned, animate) {
      pieces.sync(owned, animate);
      bank.want(LIT.ring, pieces.owns('decor-ring'));
      auroraWanted = owned.includes('decor-aurora') ? 1 : 0;
      if (!animate) auroraStrength.value = auroraWanted;
    },
    unitsChanged(kind, count) {
      if (kind === 'orbital') orbitals = count;
    },
    kick(strength) {
      craterKick.kick(-0.14 - 0.12 * strength);
    },
    update(dt, ctx: SceneContext) {
      time += dt;
      spin += dt * 0.022;
      globeUniforms.uSpin.value = spin;
      const k = craterKick.update(dt);
      crater.scale.set(1 - k * 0.008, 1 + k * 0.016, 1 - k * 0.008);
      if (finaleTime < 0) {
        globeUniforms.uSnowLine.value = snowLine(ctx.level);
        cover(globeUniforms.uSnowLine.value);
        snow.setAmount(0.25 + ctx.level * 0.75);
        // The moon draws in as the planet fills up, until it hangs where the ending needs it.
        const approach = smooth(0, 1, story);
        const tremble = 0.28 + ctx.level * ctx.level * 1.1;
        moon.position.lerpVectors(MOON_FAR, MOON_PLAY, approach);
        moon.position.x += Math.sin(time * 49) * 0.13 * tremble;
        moon.position.y += Math.cos(time * 43) * 0.11 * tremble;
        moon.scale.setScalar(lerp(0.55, 1, approach));
        const squish = moonSquish.update(dt) * 0.08;
        moon.scale.multiply(v.set(1 - squish * 0.5, 1 + squish, 1 - squish * 0.5));
        moonSpot.copy(moon.position);
      }
      cues.update(dt);
      cloudWobble.update(dt);
      cloud.position.y = CLOUD_AT.y + Math.sin(time * 0.5) * 0.5;
      cloudSpot.copy(cloud.position);
      puff(time, rain);
      const look = selfie.update(dt);
      satellite.rotation.set(0.068 + Math.sin(time * 0.3) * 0.102, 0.409 * Math.sin(time * 0.421) - 0.244, 0.197 + 0.126 * Math.sin(time * 0.728));
      if (look > 0) {
        // Slerp takes the short arc, even after hours in orbit or a full photo-mode turn.
        lookAtCamera.lookAt(stage.camera.position, satellite.position, UP);
        satellite.quaternion.slerp(lensRotation.setFromRotationMatrix(lookAtCamera), look);
      }
      focusSatellite(time, look);
      if (rain > 0) {
        rain -= dt;
        const r = ctx.rng;
        for (let i = 0; i < 3; i += 1) {
          ctx.sprites.spawn({ x: cloud.position.x + r.range(-2.6, 2.6), y: cloud.position.y - 1.2, z: cloud.position.z + r.range(-1.2, 1.2), vy: -r.range(2, 4), gravity: 14, sizeStart: 0.45, sizeEnd: 0.35, life: 0.9, color: rainColor, alpha: 1, kind: SpriteKind.Fleck, spin: r.range(-6, 6) });
        }
      }
      moon.rotation.y = 0.491 * Math.sin(time * 0.083) * (1 - smooth(0, 3.42, finaleTime));
      ring.rotation.y = time * 0.035;
      if (astronaut.root.visible) updateAstronaut(dt);
      pieces.update(dt, ctx);
      courier.update(dt, ctx);

      steamTimer -= dt;
      if (steamTimer <= 0) {
        steamTimer = 0.2;
        const r = ctx.rng;
        const a = r.range(0, 6.28);
        ctx.sprites.spawn({ x: Math.cos(a) * r.range(0.5, 3.2), y: CRATER.rimY + (ctx.level > 0.4 ? 5 : 0), z: Math.sin(a) * r.range(0.5, 3.2), vy: r.range(1.6, 2.8), drag: 0.25, sizeStart: 0.7, sizeEnd: r.range(2.2, 3.2), life: r.range(1.6, 2.4), color: steam, alpha: 0.06, kind: SpriteKind.Puff });
      }
      lavaTimer -= dt;
      if (lavaTimer <= 0) {
        lavaTimer = 0.09;
        const r = ctx.rng;
        const a = r.range(0, 6.28);
        ctx.sprites.spawn({ x: Math.cos(a) * r.range(4.8, 5.4), y: CRATER.rimY + 0.2, z: Math.sin(a) * r.range(4.8, 5.4), vx: r.range(-1, 1), vy: r.range(2, 5), vz: r.range(-1, 1), gravity: 7, sizeStart: 0.2, sizeEnd: 0.05, life: 0.65, color: lava, alpha: 1, additive: 1, kind: SpriteKind.Drop });
      }
    },
  };
}

/** Twelve lots around the railway. Lot one is the nested town. Recess the
 * foundations into the sphere so even the outer corners touch the ground. */
function hillside(lot: number, rotation: number, scale: number): UnitSlot {
  const a = (lot * 30 + 7) * Math.PI / 180;
  const r = 23.81 + 0.619 * Math.sin(4.438 * lot);
  const x = Math.cos(a) * r;
  const z = Math.sin(a) * r;
  const y = sphereY(r);
  const up = planetUp(R, x, y, z);
  return { x: x - up.x * 0.531, y: y - up.y * 0.531, z: z - up.z * 0.531, up, rotation, scale };
}
/** Storms lean with the sea under them, so they lie flat on the curve of the planet. */
const overSea = (x: number, z: number, rotation: number, scale: number): UnitSlot => {
  const y = sphereY(Math.hypot(x, z));
  return { x, y, z, rotation, scale, up: planetUp(R, x, y, z) };
};

export const earthSpec: SceneSpec = {
  id: 4,
  light: {
    sunDir: [0.62, 0.62, 0.48],
    sunColor: '#fff4e2',
    sunIntensity: 1.42,
    shadeTint: '#27306e',
    sky: '#6f86d8',
    skyIntensity: 0.2,
    ground: '#34407f',
    groundIntensity: 0.12,
    rim: '#8fb8ff',
    rimIntensity: 0.7,
    rimDir: [-0.7, 0.25, -0.65],
    fog: '#0c0a30',
    fogRange: [400, 900],
    pool: [0, 0, 0, 400],
    poolFloor: 1,
  },
  // The planet turns away from the sun: night creeps over its left side and the cities light up.
  story: {
    mid: {
      light: { sunDir: [0.76, 0.48, 0.36], sunColor: '#fff4e2', sunIntensity: 1.42, shadeTint: '#26306e', sky: '#6a80d4', skyIntensity: 0.19, ground: '#323e7c', groundIntensity: 0.11, rim: '#94bcff', rimIntensity: 0.75, rimDir: [-0.7, 0.25, -0.65], fog: '#0c0a30', fogRange: [400, 900], pool: [0, 0, 0, 400], poolFloor: 1 },
      grade: { exposure: 1.02, contrast: 1.08, saturation: 1.08, vignette: 0.39, bloom: 0.85, shadowTint: '#eef0ff', highlightTint: '#fff9f0', aoTint: '#0a0a2c' },
    },
    late: {
      light: { sunDir: [0.88, 0.3, 0.3], sunColor: '#fff0dc', sunIntensity: 1.42, shadeTint: '#222a68', sky: '#5f74cc', skyIntensity: 0.23, ground: '#2c346a', groundIntensity: 0.1, rim: '#a0c0ff', rimIntensity: 0.82, rimDir: [-0.7, 0.25, -0.65], fog: '#0a0828', fogRange: [400, 900], pool: [0, 0, 0, 400], poolFloor: 1 },
      grade: { exposure: 1.03, contrast: 1.09, saturation: 1.08, vignette: 0.42, bloom: 0.92, shadowTint: '#eaeeff', highlightTint: '#fff8ee', aoTint: '#08082a' },
    },
  },
  tiltShift: 0.19,
  grade: {
    exposure: 1.02,
    contrast: 1.08,
    saturation: 1.08,
    vignette: 0.38,
    bloom: 0.8,
    shadowTint: '#f0f2ff',
    highlightTint: '#fff9f0',
    aoTint: '#0a0a2c',
  },
  // The saturated globe is also the first frame of the closing shot.
  camera: { ...endingCamera(0, false), fov: 27 },
  close: { target: new THREE.Vector3(0, 3, 0), distance: 0.294, lift: 12 },
  focusPoint: new THREE.Vector3(0, 0, 8),
  focusRange: 90,
  aoRadius: 2,
  // No reflective floor in space: disable SSR completely on Earth.
  reflections: false,
  // Now and then a meteor across the stars.
  ambience: [{ look: 'meteor', center: [0, 70, -120], half: [140, 30, 10], rate: 0.25 }],
  // One capture above the crater sees the bright planet below it, which is wrong for its far sides.
  envDiffuse: 0.15,
  shadow: { center: new THREE.Vector3(0, -12, 0), radius: 60 },
  pile: earthPile,
  debris: ['#5b4150', '#ff7a2f', '#84606e'],
  homeRadius: CRATER.innerR * 0.72,
  vesselRadius: CRATER.skirtR,
  steamY: CRATER.rimY,
  spreadRadius: 46,
  nest: null,
  lamps: [{ position: [0, CRATER.rimY + 1, 0], color: '#ff7a30', intensity: 1.3, radius: 26, flicker: 0.1 }],
  slots: {
    airship: [
      { x: -25.7, y: 7.2, z: -13, rotation: 0.2, scale: 1.5 },
      { x: 29.55, y: 10, z: -24, rotation: 2.9, scale: 1.5 },
      { x: 34, y: 11, z: 10, rotation: -0.55, scale: 1.34 },
    ],
    orbital: ORBITAL_SLOTS,
    factory: [hillside(6, 0.52, 2), hillside(11, -1.104, 2), hillside(3, 0.036, 2)],
    volcano: [hillside(8, 0.7, 2.055), hillside(10, -0.7, 2.16), hillside(7, 1.2, 2.08), hillside(0, -1.4, 2.072), hillside(9, 0.1, 2.149), hillside(5, 1.1, 1.98), hillside(2, -0.7, 1.995), hillside(4, -0.3, 2.049)],
    typhoon: [overSea(-16, 25.4, 0.3, 1.35), overSea(29.69, -5.6, 1.1, 1.3), overSea(-7, -29.18, 2, 1.25)],
  },
  // Round the crater's skirt, leaning with the planet as it goes.
  paths: { train: planetRingPath(R, 14.4, 0, { spacing: 4.4, speed: 2.2, scale: 1.4, capacity: 10 }) },
  cannon: { position: cannonAt, up: planetUp(R, cannonAt.x, cannonAt.y, cannonAt.z), rotation: Math.PI + 0.16, scale: 2.25 },
  perches: [],
  build: buildEarth,
};
