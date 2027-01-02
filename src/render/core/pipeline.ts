import * as THREE from 'three';
import type { QualitySettings } from './quality.ts';

export interface PostParams {
  exposure: number;
  contrast: number;
  saturation: number;
  shadowTint: THREE.Color;
  highlightTint: THREE.Color;
  vignette: number;
  grain: number;
  bloom: number;
  focusDistance: number;
  focusRange: number;
  maxBlurPx: number;
  aoRadius: number;
  aoStrength: number;
  /** How far reflections search, in world units. */
  reflectionRange: number;
  aoTint: THREE.Color;
  flash: number;
  flashColor: THREE.Color;
  chroma: number;
  /** Radial screen distortion: uv center, ring radius, strength. */
  shock: THREE.Vector4;
  /**
   * Miniature-photography focus band: strength 0 to 1, the band's height on screen (0 bottom,
   * 1 top) and its half width. Above and below it, anything off the focus distance goes soft.
   */
  tilt: THREE.Vector3;
  /**
   * Camera motion blur, 0 to 1 of a frame's travel. Only the fastest camera moves use it, such as
   * the climb out of a breakout; at 0 it costs nothing.
   */
  motion: number;
  /**
   * Shafts of light in the air: where their source is on screen (uv), their strength, and how far
   * toward the source each ray reaches. Strength 0 skips the pass.
   */
  shafts: THREE.Vector4;
  /** How bright a pixel has to be to send out a shaft. */
  shaftThreshold: number;
  /** Only light within this distance of the source (in picture heights) sends out shafts; 0 is no limit. */
  shaftRadius: number;
  /** Light added round the edges of the picture, as during a frenzy. Black adds nothing. */
  edgeGlow: THREE.Color;
  /** Contrast-adaptive sharpening where the picture is in focus, 0 to 1. */
  sharpen: number;
  /** Film halation: a warm red fringe the bloom leaves round bright things. */
  halation: number;
}

export function defaultPostParams(): PostParams {
  return {
    exposure: 1,
    contrast: 1.04,
    saturation: 1.08,
    shadowTint: new THREE.Color(1, 1, 1),
    highlightTint: new THREE.Color(1, 1, 1),
    vignette: 0.32,
    grain: 0.012,
    bloom: 0.55,
    focusDistance: 10,
    focusRange: 3.2,
    maxBlurPx: 8,
    aoRadius: 0.42,
    aoStrength: 1,
    reflectionRange: 6,
    aoTint: new THREE.Color('#1c0f22'),
    flash: 0,
    flashColor: new THREE.Color(1, 0.95, 0.85),
    chroma: 0,
    shock: new THREE.Vector4(0.5, 0.5, 0, 0),
    tilt: new THREE.Vector3(0, 0.45, 0.2),
    motion: 0,
    shafts: new THREE.Vector4(0.5, 0.5, 0, 0.6),
    shaftThreshold: 0.9,
    shaftRadius: 0,
    edgeGlow: new THREE.Color(0, 0, 0),
    sharpen: 0.4,
    halation: 0.05,
  };
}

const fullscreenVertex = /* glsl */ `
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const depthHelpers = /* glsl */ `
uniform sampler2D tDepth;
uniform vec2 uNearFar, uProjScale, uProjShift;
uniform vec3 uDepthParams;
float linearDepth(vec2 uv) {
  return uDepthParams.x / (uDepthParams.y - textureLod(tDepth, uv, 0.0).r * uDepthParams.z);
}
vec3 viewPosition(vec2 uv) {
  float z = linearDepth(uv);
  return vec3((uv * 2.0 - 1.0 + uProjShift) / uProjScale * z, -z);
}
`;

/** Pre-linearized half-resolution depth shared by AO, DOF, SSR and composite bilateral upsample. */
const halfDepthHelpers = /* glsl */ `
uniform sampler2D tHalfDepth;
uniform vec2 uNearFar, uProjScale, uProjShift;
float linearDepth(vec2 uv) {
  return textureLod(tHalfDepth, uv, 0.0).r;
}
vec3 viewPosition(vec2 uv) {
  float z = linearDepth(uv);
  return vec3((uv * 2.0 - 1.0 + uProjShift) / uProjScale * z, -z);
}
`;

const halfDepthFragment = /* glsl */ `
${depthHelpers}
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(linearDepth(vUv), 0.0, 0.0, 1.0);
}
`;

const halfColorFragment = /* glsl */ `
uniform sampler2D tSource;
varying vec2 vUv;
void main() {
  gl_FragColor = textureLod(tSource, vUv, 0.0);
}
`;

/**
 * Ground-truth-style ambient occlusion (after Jimenez et al. 2016, as in XeGTAO): in a few
 * vertical slices through the view, the highest horizon on each side of the pixel is found and
 * the visible arc between them is integrated against the surface normal. Worked out at half size
 * directly from pre-linearized tHalfDepth (4x smaller than 4K D32, zero depth divisions).
 */
const aoFragment = /* glsl */ `
${halfDepthHelpers}
uniform float uRadius;
uniform vec2 uPixel;
varying vec2 vUv;
const int SLICES = 2;
const int STEPS = 5;
const float PI = 3.14159265;
const float HALF_PI = 1.5707963;
float fastAcos(float x) {
  float a = abs(x);
  float r = (-0.156583 * a + HALF_PI) * sqrt(1.0 - a);
  return x >= 0.0 ? r : PI - r;
}
void main() {
  vec3 P = viewPosition(vUv);
  if (-P.z > uNearFar.y * 0.95) { gl_FragColor = vec4(1.0); return; }
  vec3 N = normalize(cross(dFdx(P), dFdy(P)));
  vec3 V = normalize(-P);
  float pxRadius = min(uRadius * uProjScale.y * 0.5 / -P.z / uPixel.y, 90.0);
  if (pxRadius < 1.0) { gl_FragColor = vec4(1.0); return; }
  // A different slice angle and step offset in every pixel of a small tile; the blur evens it out.
  float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float jitter = fract(noise * 5.3 + 0.37);
  float invFadeSpan = 1.0 / (0.62 * uRadius);
  float visibility = 0.0;
  for (int slice = 0; slice < SLICES; slice++) {
    float phi = (float(slice) + noise) * (PI / float(SLICES));
    vec2 omega = vec2(cos(phi), sin(phi));
    vec3 direction = vec3(omega, 0.0);
    vec3 ortho = direction - dot(direction, V) * V;
    vec3 axis = normalize(cross(ortho, V));
    vec3 projected = N - axis * dot(N, axis);
    float projectedLength = length(projected);
    float cosN = clamp(dot(projected, V) / max(projectedLength, 1e-4), 0.0, 1.0);
    float n = sign(dot(ortho, projected)) * fastAcos(cosN);
    // Until something rises above it, the horizon on each side is the surface itself.
    float low0 = cos(n + HALF_PI), low1 = cos(n - HALF_PI);
    float h0 = low0, h1 = low1;
    vec2 stepPixel = omega * uPixel;
    for (int s = 0; s < STEPS; s++) {
      float t = (float(s) + jitter) * (1.0 / float(STEPS));
      // Steps bunch up near the pixel, where contact shadows live.
      vec2 offset = stepPixel * (t * t * pxRadius + 1.0);
      vec3 d0 = viewPosition(vUv + offset) - P;
      vec3 d1 = viewPosition(vUv - offset) - P;
      float l0 = length(d0), l1 = length(d1);
      // Far-off geometry fades back to the open horizon instead of darkening everything.
      float w0 = clamp((uRadius - l0) * invFadeSpan, 0.0, 1.0);
      float w1 = clamp((uRadius - l1) * invFadeSpan, 0.0, 1.0);
      h0 = max(h0, mix(low0, dot(d0, V) / max(l0, 1e-4), w0));
      h1 = max(h1, mix(low1, dot(d1, V) / max(l1, 1e-4), w1));
    }
    float a0 = n + clamp(-fastAcos(h1) - n, -HALF_PI, HALF_PI);
    float a1 = n + clamp(fastAcos(h0) - n, -HALF_PI, HALF_PI);
    float sinN = sin(n);
    float arc0 = (cosN + 2.0 * a0 * sinN - cos(2.0 * a0 - n)) * 0.25;
    float arc1 = (cosN + 2.0 * a1 * sinN - cos(2.0 * a1 - n)) * 0.25;
    visibility += mix(projectedLength, 1.0, 0.05) * (arc0 + arc1);
  }
  float v = clamp(visibility * (1.0 / float(SLICES)), 0.0, 1.0);
  float ao = v * sqrt(v);
  gl_FragColor = vec4(vec3(ao), 1.0);
}
`;

/** Focus falloff shared by the blur pass and the composite. */
const focusHelpers = /* glsl */ `
uniform float uFocus, uRange;
uniform vec3 uTilt;
// How far out of focus a point at distance z is, 0 to 1. Things nearer than the focus stay sharper:
// the player's machines live there. Above and below a band across the picture, whatever is off the
// focus distance goes soft sooner, the way a tilted lens makes a real place look like a model.
float cocAt(float z, vec2 uv) {
  // A depthless backdrop (the star field) has no surface to defocus.
  if (z >= uNearFar.y * 0.999) return 0.0;
  float d = z - uFocus;
  float depth = clamp(((d > 0.0 ? d : -d * 0.45) - uRange * 0.35) / uRange, 0.0, 1.0);
  if (uTilt.x <= 0.0) return depth;
  float band = smoothstep(uTilt.z, uTilt.z + 0.3, abs(uv.y - uTilt.y));
  float away = smoothstep(0.15, 0.85, abs(d) / uRange);
  return max(depth, band * away * uTilt.x);
}
`;

const aoBlurFragment = /* glsl */ `
${halfDepthHelpers}
uniform sampler2D tSource;
uniform vec2 uDirection;
varying vec2 vUv;
const float DEPTH_SCALE_LOG2 = -9.0 * 1.44269504;
void main() {
  float z = linearDepth(vUv);
  if (z > uNearFar.y * 0.95) { gl_FragColor = vec4(1.0); return; }
  float sum = textureLod(tSource, vUv, 0.0).r, weight = 1.0;
  for (int i = 1; i <= 3; i++) {
    float fi = float(i);
    vec2 off = uDirection * fi;
    float sp = 1.0 - fi * (1.0 / 4.5);
    vec2 uvP = vUv + off;
    vec2 uvN = vUv - off;
    float wP = exp2(abs(linearDepth(uvP) - z) * DEPTH_SCALE_LOG2) * sp;
    float wN = exp2(abs(linearDepth(uvN) - z) * DEPTH_SCALE_LOG2) * sp;
    sum += textureLod(tSource, uvP, 0.0).r * wP + textureLod(tSource, uvN, 0.0).r * wN;
    weight += wP + wN;
  }
  gl_FragColor = vec4(vec3(sum / weight), 1.0);
}
`;

const dofFragment = /* glsl */ `
${halfDepthHelpers}
${focusHelpers}
uniform sampler2D tColor;
uniform vec2 uPixel;
uniform float uMaxBlur;
varying vec2 vUv;
const int TAPS = 26;
const vec2 DOF_DISK[TAPS] = vec2[TAPS](
  vec2(-0.14461,  0.13247), vec2( 0.02425, -0.27629), vec2( 0.20668,  0.26957), vec2(-0.38624, -0.06832),
  vec2( 0.37001, -0.23537), vec2(-0.12471,  0.46391), vec2(-0.23915, -0.46047), vec2( 0.52104,  0.19028),
  vec2(-0.54384,  0.22449), vec2( 0.26286, -0.56171), vec2( 0.19467,  0.62063), vec2(-0.58780, -0.34064),
  vec2( 0.69061, -0.15183), vec2(-0.42203,  0.60029), vec2(-0.09761, -0.75326), vec2( 0.59984,  0.50555),
  vec2(-0.80792,  0.03341), vec2( 0.58978, -0.58691), vec2(-0.03949,  0.85394), vec2(-0.56194, -0.67339),
  vec2( 0.89069,  0.11984), vec2(-0.75508,  0.52536), vec2( 0.20643, -0.91761), vec2( 0.47768,  0.83361),
  vec2(-0.93419, -0.29803), vec2( 0.90779, -0.41942)
);
void main() {
  float zCenter = linearDepth(vUv);
  float center = cocAt(zCenter, vUv);
  vec3 sum = textureLod(tColor, vUv, 0.0).rgb;
  // In-focus regions are blended at 0 weight in composite; skip all 26x2 taps safely.
  if (center < 0.005) {
    gl_FragColor = vec4(sum, 0.0);
    return;
  }
  float weight = 1.0;
  vec2 spread = max(center * uMaxBlur, 1.0) * uPixel;
  for (int i = 0; i < TAPS; i++) {
    vec2 uv = vUv + DOF_DISK[i] * spread;
    float z = linearDepth(uv);
    // Something sharp in front must not bleed into the blurred background behind it.
    float w = z < zCenter - 0.15 ? cocAt(z, uv) : 1.0;
    vec3 c = min(textureLod(tColor, uv, 0.0).rgb, vec3(6.0));
    sum += c * w;
    weight += w;
  }
  gl_FragColor = vec4(sum / weight, center);
}
`;

const reflectFragment = /* glsl */ `
${halfDepthHelpers}
uniform sampler2D tColor;
uniform float uRange;
uniform vec3 uUp;
varying vec2 vUv;
const int STEPS = 26;
vec2 toUv(vec3 q) { return (q.xy / -q.z * uProjScale - uProjShift) * 0.5 + 0.5; }
void main() {
  float mask = 1.0 - textureLod(tColor, vUv, 0.0).a;
  if (mask < 0.02) { gl_FragColor = vec4(0.0); return; }
  vec3 P = viewPosition(vUv);
  // Only floors ask for reflections, so the surface normal is simply "up".
  vec3 N = uUp;
  vec3 V = normalize(P);
  vec3 R = reflect(V, N);
  float stride = uRange / float(STEPS);
  vec3 q = P + N * stride * 0.25;
  float found = 0.0;
  vec2 uv = vUv;
  float travelled = 0.0;
  for (int i = 0; i < STEPS; i++) {
    float grow = stride * (1.0 + float(i) * 0.07);
    q += R * grow;
    travelled += grow;
    if (q.z > -0.02) break;
    uv = toUv(q);
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
    float gap = -q.z - linearDepth(uv);
    if (gap > 0.0 && gap < grow * 2.5) {
      vec3 a = q - R * grow, b = q;
      for (int k = 0; k < 4; k++) {
        vec3 m = (a + b) * 0.5;
        if (-m.z - linearDepth(toUv(m)) > 0.0) b = m; else a = m;
      }
      uv = toUv(b);
      found = 1.0;
      break;
    }
  }
  vec2 border = min(uv, 1.0 - uv);
  float fade = found * smoothstep(0.0, 0.07, min(border.x, border.y)) * (1.0 - smoothstep(0.55, 1.0, travelled / (uRange * 1.9)));
  // Premultiply before bilinear filtering. Misses must not leak the ray's last sample.
  float weight = mask * fade;
  gl_FragColor = vec4(min(textureLod(tColor, uv, 0.0).rgb, vec3(6.0)) * weight, weight);
}
`;

/**
 * Light shafts, worked out at quarter size in one pass. Bright pixels (a window, the projector's
 * screen, a low sun) are smeared toward the source's place on screen and fade with every step, the
 * way dust in the air shows a beam. Whatever stands in front is dark there, so it cuts the rays.
 */
const shaftsFragment = /* glsl */ `
uniform sampler2D tColor;
uniform vec3 uShafts;
uniform float uThreshold, uRadius, uAspect;
varying vec2 vUv;
const int STEPS = 20;
void main() {
  vec2 toward = (uShafts.xy - vUv) * uShafts.z / float(STEPS);
  // A different start in every pixel of a small tile trades banding for grain the blur hides.
  float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec2 uv = vUv + toward * jitter;
  vec3 sum = vec3(0.0);
  float weight = 1.0;
  for (int i = 0; i < STEPS; i++) {
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
    vec3 c = min(textureLod(tColor, uv, 0.0).rgb, vec3(6.0));
    float luma = max(c.r, max(c.g, c.b));
    float near = uRadius > 0.0 ? smoothstep(uRadius, uRadius * 0.4, length((uv - uShafts.xy) * vec2(uAspect, 1.0))) : 1.0;
    sum += c * (max(luma - uThreshold, 0.0) / max(luma, 1e-3)) * weight * near;
    weight *= 0.92;
    uv += toward;
  }
  gl_FragColor = vec4(sum / float(STEPS), 1.0);
}
`;

const prefilterFragment = /* glsl */ `
uniform sampler2D tSource;
uniform vec2 uPixel;
varying vec2 vUv;
void main() {
  vec3 c = vec3(0.0);
  c += texture2D(tSource, vUv + uPixel * vec2(-1.0, -1.0)).rgb;
  c += texture2D(tSource, vUv + uPixel * vec2( 1.0, -1.0)).rgb;
  c += texture2D(tSource, vUv + uPixel * vec2(-1.0,  1.0)).rgb;
  c += texture2D(tSource, vUv + uPixel * vec2( 1.0,  1.0)).rgb;
  c = min(c * 0.25, vec3(8.0));
  float luma = max(c.r, max(c.g, c.b));
  float knee = 0.22, threshold = 1.02;
  float soft = clamp(luma - threshold + knee, 0.0, 2.0 * knee);
  soft = soft * soft / (4.0 * knee + 1e-4);
  gl_FragColor = vec4(c * max(soft, luma - threshold) / max(luma, 1e-4), 1.0);
}
`;

const downFragment = /* glsl */ `
uniform sampler2D tSource;
uniform vec2 uPixel;
varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSource, vUv).rgb * 4.0;
  c += texture2D(tSource, vUv + uPixel * vec2(-1.0, -1.0)).rgb;
  c += texture2D(tSource, vUv + uPixel * vec2( 1.0, -1.0)).rgb;
  c += texture2D(tSource, vUv + uPixel * vec2(-1.0,  1.0)).rgb;
  c += texture2D(tSource, vUv + uPixel * vec2( 1.0,  1.0)).rgb;
  gl_FragColor = vec4(c / 8.0, 1.0);
}
`;

const upFragment = /* glsl */ `
uniform sampler2D tSource;
uniform vec2 uPixel;
varying vec2 vUv;
void main() {
  vec3 c = vec3(0.0);
  c += texture2D(tSource, vUv + uPixel * vec2(-2.0, 0.0)).rgb;
  c += texture2D(tSource, vUv + uPixel * vec2( 2.0, 0.0)).rgb;
  c += texture2D(tSource, vUv + uPixel * vec2(0.0, -2.0)).rgb;
  c += texture2D(tSource, vUv + uPixel * vec2(0.0,  2.0)).rgb;
  c += texture2D(tSource, vUv + uPixel * vec2(-1.0, -1.0)).rgb * 2.0;
  c += texture2D(tSource, vUv + uPixel * vec2( 1.0, -1.0)).rgb * 2.0;
  c += texture2D(tSource, vUv + uPixel * vec2(-1.0,  1.0)).rgb * 2.0;
  c += texture2D(tSource, vUv + uPixel * vec2( 1.0,  1.0)).rgb * 2.0;
  gl_FragColor = vec4(c / 12.0 * 0.82, 0.0);
}
`;

const compositeFragment = /* glsl */ `
${depthHelpers}
${focusHelpers}
uniform sampler2D tColor, tBloom, tAo, tBlur, tReflect, tShafts, tHalfDepth;
uniform float uShaftStrength;
uniform float uExposure, uContrast, uSaturation, uVignette, uGrain, uBloom, uTime, uFlash, uChroma, uAoStrength, uAspect;
uniform float uHasBlur, uHasAo, uHasReflect, uMotion, uSharpen, uHalation;
uniform vec2 uScenePixel;
uniform mat4 uReproject;
uniform vec2 uMirrorPixel, uAoSize;
uniform vec3 uShadowTint, uHighlightTint, uFlashColor, uAoTint, uEdgeGlow;
uniform vec4 uShock;
varying vec2 vUv;

// Occlusion is worked out at half size. On smooth interiors all four nearest depths match z,
// so a single hardware bilinear fetch suffices; near silhouettes, full 4-tap bilateral weights
// prevent dark rims from bleeding across edges.
float aoAt(vec2 uv, float z) {
  vec2 invSize = 1.0 / uAoSize;
  vec2 t = uv * uAoSize - 0.5;
  vec2 base = floor(t);
  vec2 f = t - base;
  vec2 uv00 = (base + 0.5) * invSize;
  vec4 zs = vec4(
    textureLod(tHalfDepth, uv00, 0.0).r,
    textureLod(tHalfDepth, uv00 + vec2(invSize.x, 0.0), 0.0).r,
    textureLod(tHalfDepth, uv00 + vec2(0.0, invSize.y), 0.0).r,
    textureLod(tHalfDepth, uv00 + invSize, 0.0).r
  );
  vec4 dz = abs(zs - z);
  float result = 1.0;
  if (max(max(dz.x, dz.y), max(dz.z, dz.w)) < z * 0.004) {
    result = textureLod(tAo, uv, 0.0).r;
  } else {
    vec4 aos = vec4(
      textureLod(tAo, uv00, 0.0).r,
      textureLod(tAo, uv00 + vec2(invSize.x, 0.0), 0.0).r,
      textureLod(tAo, uv00 + vec2(0.0, invSize.y), 0.0).r,
      textureLod(tAo, uv00 + invSize, 0.0).r
    );
    vec4 bw = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
    vec4 w = bw * exp2(dz * (-1.44269504 / (z * 0.03))) + 1e-4;
    result = dot(aos, w) / dot(w, vec4(1.0));
  }
  return result;
}

// Khronos neutral tone mapping keeps candy colors true and only rolls off highlights.
vec3 neutral(vec3 color) {
  const float startCompression = 0.8 - 0.04;
  const float desaturation = 0.15;
  float x = min(color.r, min(color.g, color.b));
  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  color -= offset;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < startCompression) return color;
  float d = 1.0 - startCompression;
  float newPeak = 1.0 - d * d / (peak + d - startCompression);
  color *= newPeak / peak;
  float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
  return mix(color, vec3(newPeak), g);
}

vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

// Contrast-adaptive sharpening (after AMD's CAS): scalar luma weight cuts 2/3 of per-channel ALU
// while preserving edge crispness and avoiding ringing on HDR highlights.
vec3 casSharpen(vec3 c, vec2 uv) {
  vec3 n = textureLod(tColor, uv + vec2(0.0, uScenePixel.y), 0.0).rgb;
  vec3 s = textureLod(tColor, uv - vec2(0.0, uScenePixel.y), 0.0).rgb;
  vec3 e = textureLod(tColor, uv + vec2(uScenePixel.x, 0.0), 0.0).rgb;
  vec3 w = textureLod(tColor, uv - vec2(uScenePixel.x, 0.0), 0.0).rgb;
  c /= 1.0 + c;
  n /= 1.0 + n;
  s /= 1.0 + s;
  e /= 1.0 + e;
  w /= 1.0 + w;
  const vec3 L = vec3(0.25, 0.5, 0.25);
  float lc = dot(c, L), ln = dot(n, L), ls = dot(s, L), le = dot(e, L), lw = dot(w, L);
  float mn = min(lc, min(min(ln, ls), min(le, lw)));
  float mx = max(lc, max(max(ln, ls), max(le, lw)));
  float amp = sqrt(clamp(min(mn, 1.0 - mx) / max(mx, 1e-4), 0.0, 1.0));
  float weight = -amp / mix(8.0, 5.0, uSharpen);
  vec3 t = clamp((c + (n + s + e + w) * weight) / (1.0 + 4.0 * weight), 0.0, 0.998);
  return t / (1.0 - t);
}

vec3 sampleScene(vec2 uv) {
  vec4 scene = textureLod(tColor, uv, 0.0);
  vec3 col = scene.rgb;
  if (uHasBlur > 0.5) {
    // Full-resolution depth decides the mix, so in-focus silhouettes stay crisp.
    float coc = cocAt(linearDepth(uv), uv);
    // Alpha above 1 marks refracting glass. What it shows no longer lines up with the depth
    // buffer, so it has done its own focus blur already.
    float glass = clamp(scene.a - 1.0, 0.0, 1.0);
    col = mix(col, textureLod(tBlur, uv, 0.0).rgb, smoothstep(0.02, 0.4, coc) * (1.0 - glass));
  }
  return col;
}

void main() {
  vec2 uv = vUv;
  if (uShock.w != 0.0) {
    vec2 d = (uv - uShock.xy) * vec2(uAspect, 1.0);
    float r = length(d);
    float ring = exp(-pow((r - uShock.z) * 9.0, 2.0));
    uv -= normalize(d + 1e-5) / vec2(uAspect, 1.0) * ring * uShock.w;
  }
  vec4 baseScene = textureLod(tColor, uv, 0.0);
  float baseZ = (uHasBlur > 0.5 || uHasAo > 0.5 || uMotion > 0.0) ? linearDepth(uv) : 0.0;
  vec3 col;
  if (uMotion > 0.0 && baseScene.a < 2.5) {
    // Where this point was on screen last frame, from its depth: the camera's own motion, smeared
    // over a share of the frame and capped so a jump never tears the picture apart.
    vec3 P = vec3((uv * 2.0 - 1.0 + uProjShift) / uProjScale * baseZ, -baseZ);
    vec4 before = uReproject * vec4(P, 1.0);
    vec2 velocity = (uv - (before.xy / before.w * 0.5 + 0.5)) * uMotion;
    float speed = length(velocity);
    velocity *= min(1.0, 0.045 / max(speed, 1e-5));
    col = vec3(0.0);
    for (int i = 0; i < 8; i++) col += sampleScene(uv + velocity * (float(i) / 7.0 - 0.5));
    col *= 0.125;
  } else if (uChroma > 0.0) {
    vec2 off = (uv - 0.5) * uChroma;
    col = vec3(sampleScene(uv + off).r, sampleScene(uv).g, sampleScene(uv - off).b);
  } else {
    // Normal path: reuse single tColor + linearDepth read across DOF, CAS sharpen, SSR gate and AO.
    col = baseScene.rgb;
    float coc = uHasBlur > 0.5 ? cocAt(baseZ, uv) : 0.0;
    if (uHasBlur > 0.5 && coc > 0.02) {
      float glass = clamp(baseScene.a - 1.0, 0.0, 1.0);
      if (glass < 0.999) col = mix(col, textureLod(tBlur, uv, 0.0).rgb, smoothstep(0.02, 0.4, coc) * (1.0 - glass));
    }
    if (uSharpen > 0.0) {
      // Only what is in focus: sharpening the blur would bring back the edges it took away.
      float focus = uHasBlur > 0.5 ? 1.0 - smoothstep(0.02, 0.2, coc) : 1.0;
      if (focus > 0.01 && baseScene.a <= 1.0) col = mix(col, casSharpen(baseScene.rgb, uv), focus);
    }
  }
  if (uHasReflect > 0.5 && baseScene.a < 0.995) {
    // Only polished floor pixels carry reflection alpha (< 1); skip 5-tap blur on non-reflective pixels.
    vec4 mirror = textureLod(tReflect, uv, 0.0) * 0.28;
    mirror += textureLod(tReflect, uv + uMirrorPixel * vec2(1.6, 0.7), 0.0) * 0.18;
    mirror += textureLod(tReflect, uv + uMirrorPixel * vec2(-1.6, -0.7), 0.0) * 0.18;
    mirror += textureLod(tReflect, uv + uMirrorPixel * vec2(0.7, -2.4), 0.0) * 0.18;
    mirror += textureLod(tReflect, uv + uMirrorPixel * vec2(-0.7, 2.4), 0.0) * 0.18;
    col = col * (1.0 - mirror.a) + mirror.rgb;
  }
  if (uHasAo > 0.5 && baseZ <= uNearFar.y * 0.95) {
    float ao = mix(1.0, aoAt(uv, baseZ), uAoStrength);
    col *= mix(uAoTint * 2.2, vec3(1.0), ao);
  }
  vec3 glow = textureLod(tBloom, uv, 0.0).rgb;
  col += glow * uBloom;
  // Halation: on film, light spreading through the emulsion leaves a warm red fringe round bright things.
  if (uHalation > 0.0) col += vec3(1.0, 0.32, 0.12) * dot(glow, vec3(0.3, 0.59, 0.11)) * uHalation;
  if (uShaftStrength > 0.0) col += textureLod(tShafts, uv, 0.0).rgb * uShaftStrength;
  col *= uExposure;
  col = neutral(col);

  float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(luma), col, uSaturation);
  col *= mix(uShadowTint, uHighlightTint, smoothstep(0.0, 0.8, luma));
  col = mix(vec3(0.18), col, uContrast);

  vec2 v = (vUv - 0.5) * vec2(uAspect * 0.72, 1.0);
  float vig = smoothstep(0.32, 0.92, length(v));
  col *= 1.0 - vig * uVignette * vec3(0.92, 1.0, 0.94);
  col += uEdgeGlow * vig;
  col = mix(col, uFlashColor, uFlash);

  col = toSrgb(max(col, vec3(0.0)));
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy + fract(uTime) * 91.0, vec2(0.06711056, 0.00583715))));
  col += (n - 0.5) * uGrain;
  gl_FragColor = vec4(col, 1.0);
}
`;

const hdrOptions: THREE.RenderTargetOptions = {
  type: THREE.HalfFloatType,
  format: THREE.RGBAFormat,
  minFilter: THREE.LinearFilter,
  magFilter: THREE.LinearFilter,
  depthBuffer: false,
  generateMipmaps: false,
};

export class PostPipeline {
  readonly params = defaultPostParams();
  private readonly renderer: THREE.WebGLRenderer;
  private quality: QualitySettings;
  private hdr!: THREE.WebGLRenderTarget;
  private halfDepth!: THREE.WebGLRenderTarget;
  private halfColor!: THREE.WebGLRenderTarget;
  private aoA!: THREE.WebGLRenderTarget;
  private aoB!: THREE.WebGLRenderTarget;
  private blur!: THREE.WebGLRenderTarget;
  private mirror!: THREE.WebGLRenderTarget;
  private shaftTarget!: THREE.WebGLRenderTarget;
  private mips: THREE.WebGLRenderTarget[] = [];
  private width = 0;
  private height = 0;
  private shaftsWarmed = false;

  private readonly quadScene = new THREE.Scene();
  private readonly quadCamera = new THREE.Camera();
  private readonly quad: THREE.Mesh;
  private readonly aoPixel = new THREE.Vector2();

  private readonly depthUniforms = {
    tDepth: { value: null as THREE.Texture | null },
    tHalfDepth: { value: null as THREE.Texture | null },
    uNearFar: { value: new THREE.Vector2(0.1, 200) },
    uDepthParams: { value: new THREE.Vector3(20, 200, 199.9) },
    uProjScale: { value: new THREE.Vector2(1, 1) },
    uProjShift: { value: new THREE.Vector2(0, 0) },
  };
  private readonly halfDepthMat = this.pass(halfDepthFragment, {}, true);
  private readonly halfColorMat = this.pass(halfColorFragment, { tSource: { value: null } });
  private readonly aoMat = this.pass(aoFragment, { uRadius: { value: 0.4 }, uPixel: { value: new THREE.Vector2() } }, true);
  private readonly aoBlurMat = this.pass(aoBlurFragment, { tSource: { value: null }, uDirection: { value: new THREE.Vector2() } }, true);
  private readonly dofMat = this.pass(
    dofFragment,
    { tColor: { value: null }, uPixel: { value: new THREE.Vector2() }, uFocus: { value: 10 }, uRange: { value: 3 }, uMaxBlur: { value: 10 }, uTilt: { value: new THREE.Vector3() } },
    true,
  );
  private readonly reflectMat = this.pass(reflectFragment, { tColor: { value: null }, uRange: { value: 6 }, uUp: { value: new THREE.Vector3(0, 1, 0) } }, true);
  private readonly shaftsMat = this.pass(shaftsFragment, { tColor: { value: null }, uShafts: { value: new THREE.Vector3() }, uThreshold: { value: 0.9 }, uRadius: { value: 0 }, uAspect: { value: 1 } });
  private readonly prefilterMat = this.pass(prefilterFragment, { tSource: { value: null }, uPixel: { value: new THREE.Vector2() } });
  private readonly downMat = this.pass(downFragment, { tSource: { value: null }, uPixel: { value: new THREE.Vector2() } });
  private readonly upMat = this.pass(upFragment, { tSource: { value: null }, uPixel: { value: new THREE.Vector2() } });
  private readonly compositeMat = this.pass(
    compositeFragment,
    {
      tColor: { value: null },
      tBloom: { value: null },
      tAo: { value: null },
      tBlur: { value: null },
      tReflect: { value: null },
      tShafts: { value: null },
      uShaftStrength: { value: 0 },
      uHasBlur: { value: 0 },
      uHasAo: { value: 0 },
      uHasReflect: { value: 0 },
      uMotion: { value: 0 },
      uReproject: { value: new THREE.Matrix4() },
      uMirrorPixel: { value: new THREE.Vector2() },
      uAoSize: { value: new THREE.Vector2(1, 1) },
      uTilt: { value: new THREE.Vector3() },
      uFocus: { value: 10 },
      uRange: { value: 3 },
      uExposure: { value: 1 },
      uContrast: { value: 1 },
      uSaturation: { value: 1 },
      uVignette: { value: 0 },
      uGrain: { value: 0 },
      uBloom: { value: 0 },
      uTime: { value: 0 },
      uFlash: { value: 0 },
      uChroma: { value: 0 },
      uAoStrength: { value: 1 },
      uAspect: { value: 1 },
      uShadowTint: { value: new THREE.Color() },
      uHighlightTint: { value: new THREE.Color() },
      uFlashColor: { value: new THREE.Color() },
      uAoTint: { value: new THREE.Color() },
      uEdgeGlow: { value: new THREE.Color() },
      uSharpen: { value: 0 },
      uHalation: { value: 0 },
      uScenePixel: { value: new THREE.Vector2() },
      uShock: { value: new THREE.Vector4() },
    },
    true,
  );

  constructor(renderer: THREE.WebGLRenderer, quality: QualitySettings) {
    this.renderer = renderer;
    this.quality = quality;
    // Accumulate the same tent filter over the existing downsample, keeping its alpha of 1.
    // The source is always a different mip, so no texture is sampled while it is written.
    this.upMat.blending = THREE.CustomBlending;
    this.upMat.blendSrc = THREE.OneFactor;
    this.upMat.blendDst = THREE.OneFactor;
    this.quad = new THREE.Mesh(this.triangle(), this.compositeMat);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  setQuality(quality: QualitySettings): void {
    this.quality = quality;
    this.disposeTargets();
    this.width = 0;
  }

  /** Submit these small programs while the font and the save are still loading.
   * The composite goes to the screen, all other passes use a linear offscreen target. */
  requestCompile(offscreen: THREE.WebGLRenderTarget): void {
    const { renderer, quality } = this;
    const previous = renderer.getRenderTarget();
    const passes = [this.prefilterMat, this.downMat, this.upMat];
    if (quality.ambientOcclusion || quality.depthOfField || quality.reflections) passes.push(this.halfDepthMat);
    if (quality.depthOfField || quality.shafts || quality.reflections) passes.push(this.halfColorMat);
    if (quality.ambientOcclusion) passes.push(this.aoMat, this.aoBlurMat);
    if (quality.depthOfField) passes.push(this.dofMat);
    if (quality.reflections) passes.push(this.reflectMat);
    if (quality.shafts) passes.push(this.shaftsMat);
    try {
      renderer.setRenderTarget(offscreen);
      for (const pass of passes) {
        this.quad.material = pass;
        renderer.compile(this.quadScene, this.quadCamera);
      }
      this.quad.material = this.compositeMat;
      renderer.setRenderTarget(null);
      renderer.compile(this.quadScene, this.quadCamera);
    } finally {
      renderer.setRenderTarget(previous);
    }
  }

  get sceneTarget(): THREE.WebGLRenderTarget {
    return this.hdr;
  }

  private readonly lastViewProjection = new THREE.Matrix4();
  private hasLastFrame = false;

  /** Extra resolution scale chosen at run time by the automatic quality, on top of the tier's own. */
  dynamicScale = 1;

  resize(width: number, height: number): void {
    const scale = this.quality.renderScale * this.dynamicScale;
    const w = Math.max(2, Math.round(width * scale));
    const h = Math.max(2, Math.round(height * scale));
    if (w === this.width && h === this.height) return;
    this.disposeTargets();
    this.width = w;
    this.height = h;
    // The previous projection may be in a different aspect ratio after a turn.
    this.hasLastFrame = false;

    const depth = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    depth.minFilter = THREE.NearestFilter;
    depth.magFilter = THREE.NearestFilter;
    this.hdr = new THREE.WebGLRenderTarget(w, h, {
      ...hdrOptions,
      depthBuffer: true,
      depthTexture: depth,
      samples: this.quality.msaa,
    });
    const hw = Math.max(1, w >> 1);
    const hh = Math.max(1, h >> 1);
    // Half-res linearized depth (4x smaller than 4K D32) shared across AO, DOF, SSR and composite.
    this.halfDepth = new THREE.WebGLRenderTarget(hw, hh, {
      format: THREE.RedFormat,
      type: THREE.FloatType,
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      depthBuffer: false,
      generateMipmaps: false,
    });
    this.halfColor = new THREE.WebGLRenderTarget(hw, hh, hdrOptions);
    // Each AO stage reads one 8-bit channel. Keep the same quantization and filtering.
    const aoOptions: THREE.RenderTargetOptions = { ...hdrOptions, format: THREE.RedFormat, type: THREE.UnsignedByteType };
    this.aoA = new THREE.WebGLRenderTarget(hw, hh, aoOptions);
    this.aoB = new THREE.WebGLRenderTarget(hw, hh, aoOptions);
    this.blur = new THREE.WebGLRenderTarget(hw, hh, hdrOptions);
    this.mirror = new THREE.WebGLRenderTarget(hw, hh, hdrOptions);
    this.shaftTarget = new THREE.WebGLRenderTarget(Math.max(1, w >> 2), Math.max(1, h >> 2), hdrOptions);
    this.shaftsWarmed = false;
    this.mips = [];
    let mw = hw;
    let mh = hh;
    for (let level = 0; level < this.quality.bloomLevels; level += 1) {
      this.mips.push(new THREE.WebGLRenderTarget(mw, mh, hdrOptions));
      mw = Math.max(1, mw >> 1);
      mh = Math.max(1, mh >> 1);
    }
  }

  /** Allocates lazy offscreen targets (e.g. light shafts) during preload rather than mid-show. */
  warmTargets(): void {
    if (this.width === 0 || !this.quality.shafts || this.shaftsWarmed) return;
    this.shaftsWarmed = true;
    const previous = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.shaftTarget);
    this.renderer.clearColor();
    this.renderer.setRenderTarget(previous);
  }

  /** Runs every pass after the scene has been drawn into `sceneTarget`. */
  finish(camera: THREE.PerspectiveCamera, time: number, outputWidth: number, outputHeight: number): void {
    const p = this.params;
    const color = this.hdr.texture;
    const depthUniforms = this.depthUniforms;
    depthUniforms.tDepth.value = this.hdr.depthTexture;
    depthUniforms.tHalfDepth.value = this.halfDepth.texture;
    depthUniforms.uNearFar.value.set(camera.near, camera.far);
    depthUniforms.uDepthParams.value.set(camera.near * camera.far, camera.far, camera.far - camera.near);
    const e = camera.projectionMatrix.elements;
    depthUniforms.uProjScale.value.set(e[0]!, e[5]!);
    depthUniforms.uProjShift.value.set(e[8]!, e[9]!);

    const hasAo = this.quality.ambientOcclusion && p.aoStrength > 0;
    const hasBlur = this.quality.depthOfField && p.maxBlurPx > 0;
    const hasReflect = this.quality.reflections && p.reflectionRange > 0;
    const hasShafts = this.quality.shafts && p.shafts.z > 0.001;

    if (hasAo || hasBlur || hasReflect) {
      this.draw(this.halfDepthMat, this.halfDepth);
    }
    const useHalfColor = hasBlur || hasShafts || hasReflect;
    if (useHalfColor) {
      this.halfColorMat.uniforms.tSource!.value = color;
      this.draw(this.halfColorMat, this.halfColor);
    }

    if (hasAo) {
      const pixel = this.aoPixel.set(1 / this.aoA.width, 1 / this.aoA.height);
      this.aoMat.uniforms.uRadius!.value = p.aoRadius;
      this.aoMat.uniforms.uPixel!.value.copy(pixel);
      this.draw(this.aoMat, this.aoA);
      this.aoBlurMat.uniforms.tSource!.value = this.aoA.texture;
      this.aoBlurMat.uniforms.uDirection!.value.set(pixel.x, 0);
      this.draw(this.aoBlurMat, this.aoB);
      this.aoBlurMat.uniforms.tSource!.value = this.aoB.texture;
      this.aoBlurMat.uniforms.uDirection!.value.set(0, pixel.y);
      this.draw(this.aoBlurMat, this.aoA);
    }

    if (hasBlur) {
      const u = this.dofMat.uniforms;
      u.tColor!.value = this.halfColor.texture;
      u.uPixel!.value.set(1 / this.width, 1 / this.height);
      u.uFocus!.value = p.focusDistance;
      u.uRange!.value = p.focusRange;
      u.uMaxBlur!.value = p.maxBlurPx * (this.height / 1080);
      u.uTilt!.value.copy(p.tilt);
      this.draw(this.dofMat, this.blur);
    }

    if (hasReflect) {
      this.reflectMat.uniforms.tColor!.value = this.halfColor.texture;
      this.reflectMat.uniforms.uRange!.value = p.reflectionRange;
      this.reflectMat.uniforms.uUp!.value.set(0, 1, 0).transformDirection(camera.matrixWorldInverse);
      this.draw(this.reflectMat, this.mirror);
    }

    this.runBloom(useHalfColor ? this.halfColor.texture : color, useHalfColor);

    if (hasShafts) {
      this.shaftsWarmed = true;
      const u = this.shaftsMat.uniforms;
      u.tColor!.value = this.halfColor.texture;
      u.uShafts!.value.set(p.shafts.x, p.shafts.y, p.shafts.w);
      u.uThreshold!.value = p.shaftThreshold;
      u.uRadius!.value = p.shaftRadius;
      u.uAspect!.value = this.shaftTarget.width / Math.max(1, this.shaftTarget.height);
      this.draw(this.shaftsMat, this.shaftTarget);
    }

    const c = this.compositeMat.uniforms;
    c.tColor!.value = color;
    c.tBloom!.value = this.mips[0]!.texture;
    c.tAo!.value = this.aoA.texture;
    c.tBlur!.value = this.blur.texture;
    c.tReflect!.value = this.mirror.texture;
    c.tShafts!.value = this.shaftTarget.texture;
    c.uShaftStrength!.value = hasShafts ? p.shafts.z : 0;
    c.uHasReflect!.value = hasReflect ? 1 : 0;
    c.uMirrorPixel!.value.set(1 / this.mirror.width, 1 / this.mirror.height);
    c.uAoSize!.value.set(this.aoA.width, this.aoA.height);
    c.uTilt!.value.copy(p.tilt);
    c.uHasBlur!.value = hasBlur ? 1 : 0;
    c.uHasAo!.value = hasAo ? 1 : 0;
    c.uFocus!.value = p.focusDistance;
    c.uRange!.value = p.focusRange;
    c.uExposure!.value = p.exposure;
    c.uContrast!.value = p.contrast;
    c.uSaturation!.value = p.saturation;
    c.uVignette!.value = p.vignette;
    c.uGrain!.value = p.grain;
    c.uBloom!.value = p.bloom;
    c.uTime!.value = time;
    c.uFlash!.value = p.flash;
    c.uChroma!.value = p.chroma;
    c.uAoStrength!.value = p.aoStrength;
    c.uAspect!.value = outputWidth / outputHeight;
    c.uShadowTint!.value.copy(p.shadowTint);
    c.uHighlightTint!.value.copy(p.highlightTint);
    c.uFlashColor!.value.copy(p.flashColor);
    c.uAoTint!.value.copy(p.aoTint);
    c.uEdgeGlow!.value.copy(p.edgeGlow);
    c.uSharpen!.value = this.quality.sharpen ? p.sharpen : 0;
    c.uHalation!.value = p.halation;
    c.uScenePixel!.value.set(1 / this.width, 1 / this.height);
    c.uShock!.value.copy(p.shock);
    // Last frame's view and projection, applied to this frame's view space.
    (c.uReproject!.value as THREE.Matrix4).multiplyMatrices(this.lastViewProjection, camera.matrixWorld);
    c.uMotion!.value = this.quality.depthOfField && this.hasLastFrame ? p.motion : 0;
    this.lastViewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.hasLastFrame = true;
    this.draw(this.compositeMat, null);
  }

  private runBloom(color: THREE.Texture, fromHalf = false): void {
    const mips = this.mips;
    this.prefilterMat.uniforms.tSource!.value = color;
    this.prefilterMat.uniforms.uPixel!.value.set(
      fromHalf ? 0.5 / this.halfColor.width : 1 / this.width,
      fromHalf ? 0.5 / this.halfColor.height : 1 / this.height,
    );
    this.draw(this.prefilterMat, mips[0]!);
    for (let level = 1; level < mips.length; level += 1) {
      const source = mips[level - 1]!;
      this.downMat.uniforms.tSource!.value = source.texture;
      this.downMat.uniforms.uPixel!.value.set(1 / source.width, 1 / source.height);
      this.draw(this.downMat, mips[level]!);
    }
    let source = mips[mips.length - 1]!;
    for (let level = mips.length - 2; level >= 0; level -= 1) {
      const target = mips[level]!;
      this.upMat.uniforms.tSource!.value = source.texture;
      this.upMat.uniforms.uPixel!.value.set(0.5 / source.width, 0.5 / source.height);
      this.draw(this.upMat, target);
      source = target;
    }
  }

  private draw(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    // The full-screen triangle covers every pixel, including when an effect returns early.
    const autoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;
    try {
      this.renderer.render(this.quadScene, this.quadCamera);
    } finally {
      this.renderer.autoClear = autoClear;
    }
  }

  private pass(
    fragment: string,
    uniforms: Record<string, THREE.IUniform>,
    useDepth = false,
  ): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      vertexShader: fullscreenVertex,
      fragmentShader: fragment,
      uniforms: {
        ...uniforms,
        ...(useDepth ? this.depthUniforms : {}),
      },
      depthTest: false,
      depthWrite: false,
    });
  }

  private triangle(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    return geometry;
  }

  private disposeTargets(): void {
    if (this.width === 0) return;
    this.hdr.depthTexture?.dispose();
    this.hdr.dispose();
    this.halfDepth.dispose();
    this.halfColor.dispose();
    this.aoA.dispose();
    this.aoB.dispose();
    this.blur.dispose();
    this.mirror.dispose();
    this.shaftTarget.dispose();
    for (const mip of this.mips) mip.dispose();
  }
}
