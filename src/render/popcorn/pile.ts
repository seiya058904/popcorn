import * as THREE from 'three';
import { Rng } from '../../motion/rng.ts';
import { QUALITY } from '../core/quality.ts';
import type { Stage } from '../core/stage.ts';
import { FLAKE_DETAIL_LOW, FLAKE_SHAPES } from '../geometry/popcorn.ts';
import { createPileMaterials, createPileUniforms, surfaceAtlas } from '../materials/popcorn.ts';
import { flakeAtlas } from './batches.ts';

export interface PileShape {
  centerX: number;
  centerZ: number;
  size: number;
  /** World units per stove unit: everything about the heap scales with this. */
  k: number;
  /** Height of whatever the popcorn rests on. */
  floor(x: number, z: number): number;
  /** Prepares the mound height function for one fill level, before lumps. */
  moundAtLevel(level: number): (radius: number, wobble: number) => number;
  /** Radius within which landing flakes should aim. */
  landingRadius(level: number): number;
  /** Relative flake density, 0..1. */
  density(x: number, z: number): number;
  /** 0 where a flake would poke through a nearby wall, unless the heap is above `wallHeight`. */
  clearance(x: number, z: number): number;
  wallHeight: number;
  flakeScale: number;
}

const STEP = 1 / 60;
const ROW_INTERLACE = 4;
/**
 * How far the fill level moves before the heap is reshaped. The level eases on every frame by about
 * a hundred-thousandth, which used to reshape a quarter of the grid each frame for no visible change;
 * a thousandth of a scene's rise is still well under a pixel.
 */
const LEVEL_STEP = 1e-3;
/** Use the whole shared atlas. Every tier gets the same mix of crinkled caps and wings. */
const SURFACE_SHAPES = FLAKE_SHAPES;
/** Steepest slope the cliff map can store; the heap shaders read it back with the same factor. */
const CLIFF_RANGE = 6;
/** A cell can only bridge a drop when one of its four corners has a slope above 2.2. */
const CLIFF_THRESHOLD = 2.2 / CLIFF_RANGE * 255;

interface SurfaceFlakes {
  mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  zMesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  /** Original scattered order, including flakes waiting for the heap to rise under them. */
  place: Float32Array;
  quat: Float32Array;
  kind: Float32Array;
  /** Inclusive texel rectangle that can contribute to each flake's sampled height. */
  bounds: Uint16Array;
  /** Maps the packed draw slots back to the original order. */
  drawn: Uint16Array;
  count: number;
}

/** Height field with a spring layer on top: the visible mass of popcorn, at a fixed cost. */
export class Pile {
  readonly shape: PileShape;
  readonly group = new THREE.Group();
  private readonly surface = new THREE.Group();
  private readonly res: number;
  private readonly cell: number;
  private readonly minX: number;
  private readonly minZ: number;
  private readonly texels: Float32Array;
  private readonly halfTexels: Uint16Array;
  private readonly floors: Float32Array;
  private readonly wobble: Float32Array;
  private readonly radii: Float64Array;
  private readonly lumps: Float32Array;
  private readonly clear: Float32Array;
  private readonly fills: Float32Array;
  /** Union of cells touched by all spring steps since the last texture write. */
  private readonly changed: Uint16Array;
  private readonly bump: Float32Array;
  private readonly velocity: Float32Array;
  private readonly texture: THREE.DataTexture;
  private readonly rest: Float32Array;
  private readonly cliffs: Uint8Array;
  private readonly cliffTexture: THREE.DataTexture;
  private readonly surfaceMaterial: THREE.ShaderMaterial;
  private readonly surfaceZMaterial: THREE.ShaderMaterial;
  private flakes: SurfaceFlakes | null = null;
  private readonly withSurface: boolean;
  private level = -1;
  private filledLevel = -1;
  private rowPhase = 0;
  private dirty = true;
  private energy = 0;
  private accumulator = 0;
  // Each row has a live interval. A wave can reach only one adjacent cell per
  // spring step, even if several steps run in a single presentation frame.
  private live: Int16Array;
  private nextLive: Int16Array;

  constructor(stage: Stage, parent: THREE.Object3D, shape: PileShape, withSurface = true) {
    this.shape = shape;
    parent.add(this.group);
    const res = stage.quality.pileGrid;
    this.res = res;
    this.cell = shape.size / (res - 1);
    this.minX = shape.centerX - shape.size / 2;
    this.minZ = shape.centerZ - shape.size / 2;
    const cells = res * res;
    this.texels = new Float32Array(cells * 4);
    this.halfTexels = new Uint16Array(cells * 4);
    this.floors = new Float32Array(cells);
    this.wobble = new Float32Array(cells);
    this.radii = new Float64Array(cells);
    this.lumps = new Float32Array(cells);
    this.clear = new Float32Array(cells);
    this.fills = new Float32Array(cells);
    this.changed = new Uint16Array(res * 2);
    this.bump = new Float32Array(cells);
    this.velocity = new Float32Array(cells);
    this.live = new Int16Array(res * 2);
    this.nextLive = new Int16Array(res * 2);
    this.rest = new Float32Array(cells);
    this.cliffs = new Uint8Array(cells * 2);

    const k = shape.k;

    this.texture = new THREE.DataTexture(this.halfTexels, res, res, THREE.RGBAFormat, THREE.HalfFloatType);
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.wrapS = THREE.ClampToEdgeWrapping;
    this.texture.wrapT = THREE.ClampToEdgeWrapping;
    this.texture.generateMipmaps = false;

    this.cliffTexture = new THREE.DataTexture(this.cliffs, res, res, THREE.RGFormat, THREE.UnsignedByteType);
    this.cliffTexture.minFilter = THREE.LinearFilter;
    this.cliffTexture.magFilter = THREE.LinearFilter;
    this.cliffTexture.generateMipmaps = false;

    const uniforms = createPileUniforms();
    uniforms.uPileTex.value = this.texture;
    uniforms.uPileCliff.value = this.cliffTexture;
    uniforms.uPileMin.value.set(this.minX, this.minZ);
    uniforms.uPileSize.value = shape.size;
    uniforms.uPileTexel.value = 1 / res;
    uniforms.uPieceK.value = k;
    const materials = createPileMaterials(uniforms);

    const heapGeometry = new THREE.PlaneGeometry(shape.size, shape.size, res - 1, res - 1);
    heapGeometry.rotateX(-Math.PI / 2);
    heapGeometry.translate(shape.centerX, 0, shape.centerZ);
    const heap = new THREE.Mesh(heapGeometry, materials.heap);
    heapGeometry.addEventListener('dispose', () => {
      this.texture.dispose();
      this.cliffTexture.dispose();
      materials.heapDepth.dispose();
    });
    heap.frustumCulled = false;
    this.group.add(heap);
    stage.shadow.add(heap, materials.heapDepth);

    this.group.add(this.surface);
    this.surfaceMaterial = materials.surface;
    this.surfaceZMaterial = materials.surfaceZ;
    this.withSurface = withSurface;
  }

  /**
   * Fills in the ground under the heap and scatters its surface flakes, a slice at a time so a
   * scene can be built in the background. Must run to the end before the heap is used.
   */
  *build(stage: Stage): Generator<void, void, void> {
    const { shape, res } = this;
    const k = shape.k;
    for (let j = 0; j < res; j += 1) {
      for (let i = 0; i < res; i += 1) {
        const x = this.minX + i * this.cell;
        const z = this.minZ + j * this.cell;
        const c = i + j * res;
        this.floors[c] = shape.floor(x, z);
        const floor = this.floors[c]!;
        this.texels[c * 4 + 2] = floor;
        this.halfTexels[c * 4 + 2] = THREE.DataUtils.toHalfFloat(floor);
        this.clear[c] = shape.clearance(x, z);
        this.radii[c] = Math.hypot(x - shape.centerX, z - shape.centerZ);
        const angle = Math.atan2(z - shape.centerZ, x - shape.centerX);
        this.wobble[c] =
          0.5 * Math.sin(angle * 3 + 1.2) + 0.3 * Math.sin(angle * 7 + 4.1) + 0.2 * Math.sin(angle * 11 + 2.6);
        const u = x / k;
        const v = z / k;
        this.lumps[c] =
          k * (0.05 * Math.sin(u * 3.1 + v * 1.7) * Math.cos(v * 2.9 - u * 0.8) + 0.03 * Math.sin(u * 7.3 - v * 5.1) * Math.sin(v * 6.7 + u * 2.3));
      }
      if (j % 60 === 59) yield;
    }
    if (this.withSurface) yield* this.buildSurface(stage);
  }

  private *buildSurface(stage: Stage): Generator<void, void, void> {
    const rng = new Rng(4242);
    const shape = this.shape;
    // Built at full density once; lower quality simply draws fewer of them.
    const perShape = Math.floor(QUALITY.ultra.pileInstances / SURFACE_SHAPES);
    const places: Float32Array[] = [];
    const quats: Float32Array[] = [];
    const counts: number[] = [];
    for (let s = 0; s < SURFACE_SHAPES; s += 1) {
      const place = new Float32Array(perShape * 4);
      const quat = new Float32Array(perShape * 4);
      const q = new THREE.Quaternion();
      const e = new THREE.Euler();
      let placed = 0;
      let guard = 0;
      while (placed < perShape && guard < perShape * 80) {
        guard += 1;
        const x = shape.centerX + rng.range(-0.5, 0.5) * shape.size;
        const z = shape.centerZ + rng.range(-0.5, 0.5) * shape.size;
        if (rng.next() > shape.density(x, z)) continue;
        place[placed * 4] = x;
        place[placed * 4 + 1] = z;
        place[placed * 4 + 2] = rng.range(-0.1, 0.05) * shape.k;
        place[placed * 4 + 3] = shape.flakeScale * rng.range(0.78, 1.18);
        e.set(rng.range(0, 6.28), rng.range(0, 6.28), rng.range(0, 6.28));
        q.setFromEuler(e);
        q.toArray(quat, placed * 4);
        placed += 1;
      }
      places.push(place);
      quats.push(quat);
      counts.push(placed);
      yield;
    }
    // All shapes in one draw. Interleaved, so any prefix holds an even share of every shape and
    // lower quality tiers can simply draw fewer.
    const total = counts.reduce((sum, count) => sum + count, 0);
    const place = new Float32Array(total * 4);
    const quat = new Float32Array(total * 4);
    const kind = new Float32Array(total);
    let cursor = 0;
    for (let k = 0; cursor < total; k += 1) {
      for (let s = 0; s < SURFACE_SHAPES; s += 1) {
        if (k >= counts[s]!) continue;
        place.set(places[s]!.subarray(k * 4, k * 4 + 4), cursor * 4);
        quat.set(quats[s]!.subarray(k * 4, k * 4 + 4), cursor * 4);
        kind[cursor] = s;
        cursor += 1;
      }
    }
    const atlas = flakeAtlas(FLAKE_DETAIL_LOW);
    surfaceAtlas.value = atlas.texture;
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.index = atlas.index;
    geometry.setAttribute('position', atlas.position);
    geometry.setAttribute('iPlace', new THREE.InstancedBufferAttribute(new Float32Array(place.length), 4).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('iQuat', new THREE.InstancedBufferAttribute(new Float32Array(quat.length), 4).setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute('iShape', new THREE.InstancedBufferAttribute(new Float32Array(kind.length), 1).setUsage(THREE.DynamicDrawUsage));
    geometry.instanceCount = 0;
    const mesh = new THREE.Mesh(geometry, this.surfaceMaterial);
    mesh.frustumCulled = false;
    // Draw opaque flakes first so the room and mound need only shade the
    // gaps. The mound uses discard and is itself often hidden by the set.
    mesh.renderOrder = -1;
    this.surface.add(mesh);
    // Depth-only pre-pass eliminates multi-layer flake self-overdraw on high/ultra tiers.
    const zMesh = new THREE.Mesh(geometry, this.surfaceZMaterial);
    zMesh.frustumCulled = false;
    stage.addZProxy?.(zMesh, this.surfaceMaterial);
    this.surface.add(zMesh);

    const bounds = new Uint16Array(total * 4);
    const end = this.res - 1;
    // Use the shader's texel-center mapping and include both neighborhoods near a boundary.
    // Padding covers floating-point rounding in the UV math and hardware texture coordinates.
    const padding = 0.01;
    const clampCell = (value: number): number => Math.max(0, Math.min(end, Math.floor(value)));
    for (let i = 0; i < place.length; i += 4) {
      const x = (place[i]! - this.minX) / this.cell;
      const z = (place[i + 1]! - this.minZ) / this.cell;
      bounds[i] = clampCell(x - padding);
      bounds[i + 1] = clampCell(x + padding + 1);
      bounds[i + 2] = clampCell(z - padding) * this.res;
      bounds[i + 3] = clampCell(z + padding + 1) * this.res;
    }
    this.flakes = { mesh, zMesh, place, quat, kind, bounds, drawn: new Uint16Array(total), count: total };
    this.setDetail(stage.quality.pileInstances / QUALITY.ultra.pileInstances);
  }

  /** Fraction of the surface flakes to draw. The order is random, so any prefix looks even. */
  setDetail(fraction: number): void {
    if (!this.flakes) return;
    this.flakes.count = Math.floor(this.flakes.kind.length * fraction);
    this.compactSurface();
  }

  /** A distant heap needs only the height field; its pattern reads as popcorn from afar. */
  retireSurface(): void {
    const flakes = this.flakes;
    if (!flakes) return;
    // The instance geometry borrows the shared flake atlas index and positions.
    // Detach those attributes before disposing so Three keeps their GPU buffers for other heaps.
    flakes.mesh.geometry.setIndex(null);
    flakes.mesh.geometry.deleteAttribute('position');
    flakes.mesh.geometry.dispose();
    this.surface.remove(flakes.mesh);
    this.surface.remove(flakes.zMesh);
    this.surfaceMaterial.dispose();
    this.surfaceZMaterial.dispose();
    this.flakes = null;
  }

  private compactSurface(): void {
    const flakes = this.flakes;
    if (!flakes) return;
    const { bounds, place, quat, kind, drawn, mesh, count } = flakes;
    const { fills, floors, res } = this;
    const geometry = mesh.geometry;
    const positions = geometry.getAttribute('iPlace') as THREE.InstancedBufferAttribute;
    const rotations = geometry.getAttribute('iQuat') as THREE.InstancedBufferAttribute;
    const shapes = geometry.getAttribute('iShape') as THREE.InstancedBufferAttribute;
    let cursor = 0;
    let firstChanged = count;
    const previous = geometry.instanceCount;
    for (let flake = 0; flake < count; flake += 1) {
      const offset = flake * 4;
      const left = bounds[offset]!, right = bounds[offset + 1]!;
      const top = bounds[offset + 2]!, bottom = bounds[offset + 3]!;
      // With no filled texel in the footprint, height == floor even during a ripple.
      // The vertex shader would reject this entire flake. Keep all borderline cases there.
      let covered = false;
      for (let row = top; row <= bottom && !covered; row += res) {
        for (let c = row + left; c <= row + right; c += 1) {
          if (fills[c]! > floors[c]!) {
            covered = true;
            break;
          }
        }
      }
      if (!covered) continue;
      if (cursor >= previous || drawn[cursor] !== flake) {
        firstChanged = Math.min(firstChanged, cursor);
        drawn[cursor] = flake;
        positions.setXYZW(cursor, place[offset]!, place[offset + 1]!, place[offset + 2]!, place[offset + 3]!);
        rotations.setXYZW(cursor, quat[offset]!, quat[offset + 1]!, quat[offset + 2]!, quat[offset + 3]!);
        shapes.setX(cursor, kind[flake]!);
      }
      cursor += 1;
    }
    geometry.instanceCount = cursor;
    if (firstChanged >= cursor) return;
    for (const attribute of [positions, rotations, shapes]) {
      attribute.addUpdateRange(firstChanged * attribute.itemSize, (cursor - firstChanged) * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }

  setLevel(level: number): void {
    if (Math.abs(level - this.level) < 1e-5) return;
    this.level = level;
    if (this.filledLevel < 0 || Math.abs(level - this.filledLevel) >= LEVEL_STEP) this.dirty = true;
  }

  get currentLevel(): number {
    return this.level;
  }

  /** True where the height field reaches; outside it heightAt only repeats the edge. */
  covers(x: number, z: number): boolean {
    const size = this.shape.size;
    return x >= this.minX && x <= this.minX + size && z >= this.minZ && z <= this.minZ + size;
  }

  /** Bilinear popcorn surface height, including the floor underneath. */
  heightAt(x: number, z: number): number {
    const fx = THREE.MathUtils.clamp((x - this.minX) / this.cell, 0, this.res - 1.001);
    const fz = THREE.MathUtils.clamp((z - this.minZ) / this.cell, 0, this.res - 1.001);
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const u = fx - i;
    const v = fz - j;
    const t = this.texels;
    const r = this.res;
    const a = (i + j * r) * 4;
    const b = a + r * 4;
    return (t[a]! * (1 - u) + t[a + 4]! * u) * (1 - v) + (t[b]! * (1 - u) + t[b + 4]! * u) * v;
  }

  /** Pushes the surface down at a point; the springs carry it outward as a ripple. */
  impact(x: number, z: number, strength: number, radius: number): void {
    if (radius <= 0 || strength === 0) return;
    const r = this.res;
    const cells = Math.ceil(radius / this.cell);
    const ci = Math.round((x - this.minX) / this.cell);
    const cj = Math.round((z - this.minZ) / this.cell);
    const push = strength * this.shape.k;
    const left = Math.max(1, ci - cells);
    const right = Math.min(r - 2, ci + cells);
    if (left > right) return;
    for (let j = Math.max(1, cj - cells); j <= Math.min(r - 2, cj + cells); j += 1) {
      this.live[j * 2] = Math.min(this.live[j * 2]! || r, left);
      this.live[j * 2 + 1] = Math.max(this.live[j * 2 + 1]!, right);
      for (let i = left; i <= right; i += 1) {
        const dx = (i - ci) * this.cell;
        const dz = (j - cj) * this.cell;
        const d = 1 - (dx * dx + dz * dz) / (radius * radius);
        if (d > 0) this.velocity[i + j * r]! -= push * d * d;
      }
    }
    this.energy = 1;
  }

  update(deltaSeconds: number): void {
    this.accumulator = Math.min(this.accumulator + deltaSeconds, STEP * 4);
    let moved = false;
    while (this.accumulator >= STEP) {
      this.accumulator -= STEP;
      if (this.energy > 0.0005) {
        this.stepSprings();
        moved = true;
      }
    }
    const dirty = this.dirty;
    if (dirty) {
      if (this.refreshFills()) this.writeCliffs();
      this.compactSurface();
    }
    if (dirty || moved) this.writeRipples();
  }

  /**
   * Marks where the grid only bridges a drop. Taken from the resting shape, so ripples and
   * shovel dents never open holes in the heap.
   */
  private writeCliffs(): void {
    const { rest, cliffs, res: r, cell } = this;
    const scale = 255 / (CLIFF_RANGE * cell);
    for (let j = 1; j < r - 1; j += 1) {
      for (let i = 1; i < r - 1; i += 1) {
        const c = i + j * r;
        const h = rest[c]!;
        const jump = Math.max(Math.abs(rest[c - 1]! - h), Math.abs(rest[c + 1]! - h), Math.abs(rest[c - r]! - h), Math.abs(rest[c + r]! - h));
        cliffs[c * 2] = Math.min(255, jump * scale);
      }
    }
    // Red is the interpolated corner slope for surface flakes. Green gives the mesh and
    // its shadow the same four-corner test in one fetch, leaving the live height check on GPU.
    for (let j = 0; j < r - 1; j += 1) {
      const end = (j + 1) * r - 1;
      for (let c = j * r; c < end; c += 1) {
        const o = c * 2;
        cliffs[o + 1] = Math.max(cliffs[o]!, cliffs[o + 2]!, cliffs[o + r * 2]!, cliffs[o + r * 2 + 2]!) > CLIFF_THRESHOLD ? 255 : 0;
      }
    }
    this.cliffTexture.needsUpdate = true;
  }

  private stepSprings(): void {
    const { bump, velocity, res: r, live, nextLive, changed } = this;
    const stiffness = 210;
    const coupling = 150;
    const damping = 13;
    let energy = 0;
    // Retire displacement below 1/100,000 of a stove unit. Zero both fields
    // before dropping the cell so a later impact starts from rest.
    const epsilon = 1e-5 * this.shape.k;
    for (let j = 1; j < r - 1; j += 1) {
      const row = j * 2;
      const right = Math.max(live[row - 1]!, live[row + 1]!, live[row + 3]!);
      if (right === 0) {
        nextLive[row] = nextLive[row + 1] = 0;
        continue;
      }
      const left = Math.min(live[row - 2]! || r, live[row]! || r, live[row + 2]! || r);
      const start = j * r + Math.max(1, left - 1);
      const end = j * r + Math.min(r - 2, right + 1);
      nextLive[row] = start - j * r;
      nextLive[row + 1] = end - j * r;
      // Include cells about to return to rest, even on a multi-step frame.
      changed[row] = Math.min(changed[row]! || r, nextLive[row]!);
      changed[row + 1] = Math.max(changed[row + 1]!, nextLive[row + 1]!);
      for (let c = start; c <= end; c += 1) {
        const b = bump[c]!;
        const around = (bump[c - 1]! + bump[c + 1]! + bump[c - r]! + bump[c + r]!) * 0.25;
        const v = velocity[c]! + ((around - b) * coupling - b * stiffness - velocity[c]! * damping) * STEP;
        velocity[c] = v;
        energy = Math.max(energy, Math.abs(v));
      }
    }
    this.energy = energy / this.shape.k;
    for (let j = 1; j < r - 1; j++) {
      const row = j * 2;
      if (!nextLive[row]) continue;
      const base = j * r;
      const end = base + nextLive[row + 1]!;
      let first = 0;
      let last = 0;
      for (let c = base + nextLive[row]!; c <= end; c++) {
        const after = bump[c]! + velocity[c]! * STEP;
        if (Math.abs(after) < epsilon && Math.abs(velocity[c]!) < epsilon * 12) {
          bump[c] = velocity[c] = 0;
          continue;
        }
        bump[c] = after;
        first ||= c - base;
        last = c - base;
      }
      nextLive[row] = first;
      nextLive[row + 1] = last;
    }
    this.live = nextLive;
    this.nextLive = live;
  }

  /**
   * The mound shape is the expensive part, so small level changes refresh a quarter of the
   * rows per frame. Returns true when a full refresh or complete interlace cycle finished,
   * avoiding redundant 180x180 cliff recomputations on intermediate rows.
   */
  private refreshFills(): boolean {
    const { res: r, fills, floors, rest, lumps, wobble, radii, shape, changed, texels, clear } = this;
    const level = Math.max(0, this.level);
    const full = Math.abs(level - this.filledLevel) > 0.02 || this.filledLevel < 0;
    const lumpGain = Math.min(1, level * 4);
    const mound = shape.moundAtLevel(level);
    const wall = shape.wallHeight;
    const wallGap = 0.04 * shape.k;
    const wallFade = 0.14 * shape.k;
    for (let j = full ? 0 : this.rowPhase; j < r; j += full ? 1 : ROW_INTERLACE) {
      const start = j * r;
      const end = start + r;
      changed[j * 2] = 0;
      changed[j * 2 + 1] = r - 1;
      for (let c = start; c < end; c += 1) {
        fills[c] = mound(radii[c]!, wobble[c]!) + lumps[c]! * lumpGain;
        const floor = floors[c]!;
        const fill = fills[c]!;
        rest[c] = Math.max(fill, floor);
        if (fill <= floor) {
          const o = c * 4;
          texels[o] = floor;
          texels[o + 1] = 0;
          const above = Math.min(1, Math.max(0, (floor - wall - wallGap) / wallFade));
          const alpha = Math.max(clear[c]!, above);
          texels[o + 3] = alpha;
          this.halfTexels[o] = THREE.DataUtils.toHalfFloat(floor);
          this.halfTexels[o + 1] = 0;
          this.halfTexels[o + 3] = THREE.DataUtils.toHalfFloat(alpha);
        }
      }
    }
    if (full) {
      this.filledLevel = level;
      this.rowPhase = 0;
      this.dirty = false;
      return true;
    }
    this.rowPhase = (this.rowPhase + 1) % ROW_INTERLACE;
    if (this.rowPhase === 0) {
      // Rows of this pass were filled up to a few frames apart: too little to see. Further change
      // starts a new pass from setLevel once it adds up to a step.
      this.dirty = false;
      this.filledLevel = level;
      return true;
    }
    return false;
  }

  /** Only covered cells can show a ripple. Waves can travel through uncovered cells too. */
  private writeRipples(): void {
    const { texels, halfTexels, fills, floors, bump, velocity, clear, changed, res } = this;
    const toHalf = THREE.DataUtils.toHalfFloat;
    const k = this.shape.k;
    const wall = this.shape.wallHeight;
    const wallGap = 0.04 * k;
    const wallFade = 0.14 * k;
    for (let j = 0; j < res; j += 1) {
      const row = j * 2;
      if (!changed[row + 1]) continue;
      const end = j * res + changed[row + 1]!;
      for (let c = j * res + changed[row]!; c <= end; c += 1) {
        if (fills[c]! <= floors[c]!) continue;
        const o = c * 4;
        const height = fills[c]! + bump[c]!;
        const vel = Math.min(0.5, (Math.abs(velocity[c]!) / k) * 0.5);
        const above = Math.min(1, Math.max(0, (height - wall - wallGap) / wallFade));
        const alpha = Math.max(clear[c]!, above);
        texels[o] = height;
        texels[o + 1] = vel;
        texels[o + 3] = alpha;
        halfTexels[o] = toHalf(height);
        halfTexels[o + 1] = toHalf(vel);
        halfTexels[o + 3] = toHalf(alpha);
      }
      changed[row] = changed[row + 1] = 0;
    }
    this.texture.needsUpdate = true;
  }
}
