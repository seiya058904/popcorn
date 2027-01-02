import * as THREE from 'three';
import type { Stage } from '../core/stage.ts';
import { rigToyMaterials, type ToyMaterials } from '../materials/toy.ts';
import { addGlassPiece, inkCount, inkShell, releaseGeometryArraysOnUpload } from './kit.ts';
import { bakeChannel, KIT_CHANNELS } from './storage.ts';

export interface RigPart {
  /** Built by a Kit; its glass, if any, travels in `userData.glass`. */
  geometry: THREE.BufferGeometry;
  /** Drawn in the ink pass. */
  ink?: boolean;
  /** Drawn into the shadow map. */
  shadow?: boolean;
}

/** A part matrix that collapses the part to a point. */
export const RIG_HIDDEN = new THREE.Matrix4().makeScale(0, 0, 0);

type TaggedPart = { geometry: THREE.BufferGeometry; part: number; ink: boolean; shadow: boolean };

/** Runs a step generator to the end at once, for callers that are not building in the background. */
function drain<T>(steps: Generator<void, T, void>): T {
  for (;;) {
    const result = steps.next();
    if (result.done) return result.value;
  }
}

/**
 * Joins Kit geometries into one, recording in `aPart` which part, and which passes, each vertex is
 * for. It yields after each attribute: a scene's set pieces add up to a couple of hundred thousand
 * vertices, which in one go took up to 18 ms of a frame while the next scene built in the background.
 */
function* mergeParts(parts: TaggedPart[]): Generator<void, THREE.BufferGeometry, void> {
  let vertices = 0;
  let indices = 0;
  const bounds = new THREE.Box3();
  for (const { geometry } of parts) {
    vertices += geometry.getAttribute('position').count;
    indices += geometry.getIndex()!.count;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    bounds.union(geometry.boundingBox!);
  }
  const merged = new THREE.BufferGeometry();
  for (const [name, size] of KIT_CHANNELS) {
    merged.setAttribute(name, bakeChannel(name, size, vertices * size, parts));
    yield;
  }
  // Glass keeps the part number of its parent, even if it is the only glass part.
  const Tags = parts[parts.length - 1]!.part < 256 ? Uint8Array : Uint16Array;
  const tags = new Tags(vertices * 3);
  const index = vertices > 65535 ? new Uint32Array(indices) : new Uint16Array(indices);
  let vertex = 0;
  let cursor = 0;
  for (const { geometry, part, ink, shadow } of parts) {
    const count = geometry.getAttribute('position').count;
    for (let i = 0; i < count; i += 1) {
      tags[(vertex + i) * 3] = part;
      tags[(vertex + i) * 3 + 1] = ink ? 1 : 0;
      tags[(vertex + i) * 3 + 2] = shadow ? 1 : 0;
    }
    // Straight from the typed array: getX per index is several times slower, and big rigs merge
    // hundreds of thousands of them while a scene builds in the background.
    const source = geometry.getIndex()!.array;
    for (let i = 0; i < source.length; i += 1) index[cursor + i] = source[i]! + vertex;
    cursor += source.length;
    vertex += count;
  }
  merged.setAttribute('aPart', new THREE.BufferAttribute(tags, 3));
  merged.setIndex(new THREE.BufferAttribute(index, 1));
  merged.boundingBox = bounds;
  merged.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere());
  releaseGeometryArraysOnUpload(merged);
  return merged;
}

/** The joined geometries a rig is made of: its body, and its glass if any part has some. */
interface MergedRig {
  geometry: THREE.BufferGeometry;
  glass: THREE.BufferGeometry | null;
}

function* mergeRig(parts: RigPart[]): Generator<void, MergedRig, void> {
  const tagged = tagParts(parts);
  const geometry = yield* mergeParts(tagged);
  const glassParts = tagged
    .filter((part) => part.geometry.userData.glass)
    .map((part) => ({ ...part, geometry: part.geometry.userData.glass as THREE.BufferGeometry }));
  const glass = glassParts.length > 0 ? yield* mergeParts(glassParts) : null;
  return { geometry, glass };
}

const tagParts = (parts: RigPart[]): TaggedPart[] => parts.map((part, index) => ({ geometry: part.geometry, part: index, ink: part.ink !== false, shadow: part.shadow !== false }));

/**
 * Many moving parts, and many copies of them, drawn in one call per pass. Every vertex knows its
 * part; each copy's part matrices live in a small float texture that is refreshed once per frame.
 * The matrices are relative to `parent`, which the meshes are added to.
 */
export class PartRig {
  readonly body: THREE.InstancedMesh;
  readonly ink: THREE.InstancedMesh | null;
  readonly zPre: THREE.InstancedMesh | null;
  readonly glass: THREE.InstancedMesh[];
  readonly materials: ToyMaterials;
  readonly partCount: number;
  readonly capacity: number;
  readonly texture: THREE.DataTexture;
  private readonly data: Float32Array;
  private readonly meshes: THREE.InstancedMesh[];
  private readonly ends: Uint32Array;

  /** The same rig, joined a step at a time, for scenes built in the background. */
  static *create(stage: Stage, parent: THREE.Object3D, parts: RigPart[], capacity: number): Generator<void, PartRig, void> {
    const merged = yield* mergeRig(parts);
    return new PartRig(stage, parent, parts, capacity, merged);
  }

  constructor(stage: Stage, parent: THREE.Object3D, parts: RigPart[], capacity: number, merged: MergedRig = drain(mergeRig(parts))) {
    this.partCount = parts.length;
    this.capacity = capacity;
    this.data = new Float32Array(capacity * parts.length * 16);
    this.texture = new THREE.DataTexture(this.data, parts.length * 4, capacity, THREE.RGBAFormat, THREE.FloatType);
    this.texture.minFilter = THREE.NearestFilter;
    this.texture.magFilter = THREE.NearestFilter;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
    this.materials = rigToyMaterials(this.texture);

    const tagged = tagParts(parts);
    const { geometry, glass } = merged;
    this.ends = new Uint32Array((tagged.length + 1) * 2);
    for (const [index, part] of tagged.entries()) {
      const offset = index * 2;
      const n = part.geometry.getIndex()!.count;
      this.ends[offset + 2] = this.ends[offset]! + n;
      this.ends[offset + 3] = this.ends[offset + 1]! + (part.ink ? inkCount(part.geometry) : 0);
    }
    const anyInk = tagged.some((part) => part.ink && part.geometry.userData.noInk !== true);
    // Machine shadow casters are a prefix. Other rigs can have holes in the middle,
    // still rejected by the depth shader. Trim only the fully disabled tail.
    let end = geometry.getIndex()!.count;
    for (let i = tagged.length - 1; i >= 0 && !tagged[i]!.shadow; i -= 1) {
      end -= tagged[i]!.geometry.getIndex()!.count;
    }

    this.body = this.instanced(geometry, this.materials.body);
    this.body.addEventListener('dispose', () => {
      this.texture.dispose();
      this.materials.depth.dispose();
      this.materials.zPre.dispose();
    });
    parent.add(this.body);
    if (end > 0) stage.shadow.add(this.body, this.materials.depth, end);
    // Heavy animated rigs (large machines, set pieces) get a depth-only pre-pass on high/ultra.
    if (typeof stage.addZProxy === 'function' && end > 0 && ((geometry.getIndex()?.count ?? 0) / 3) * capacity >= 45_000) {
      this.zPre = this.instanced(geometry, this.materials.zPre);
      this.zPre.instanceMatrix = this.body.instanceMatrix;
      stage.addZProxy(this.zPre, this.materials.body);
      parent.add(this.zPre);
    } else {
      this.zPre = null;
    }
    this.ink = anyInk ? this.instanced(inkShell(geometry, tagged), this.materials.outline) : null;
    if (this.ink) {
      stage.addOutline?.(this.ink);
      parent.add(this.ink);
    }
    // The three forms of the glass share one joined geometry.
    this.glass = glass ? addGlassPiece(stage, parent, (material) => this.instanced(glass, material), this.materials) : [];
    this.meshes = [this.body, ...(this.ink ? [this.ink] : []), ...this.glass];
    for (const { geometry: source } of tagged) {
      (source.userData.glass as THREE.BufferGeometry | undefined)?.dispose();
      source.dispose();
    }
  }

  private instanced(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, this.capacity);
    mesh.count = 0;
    mesh.frustumCulled = false;
    return mesh;
  }

  /** Every mesh of the rig, for anything that has to treat them alike. */
  get all(): readonly THREE.InstancedMesh[] {
    return this.meshes;
  }

  setMatrix(copy: number, part: number, matrix: THREE.Matrix4): void {
    matrix.toArray(this.data, (copy * this.partCount + part) * 16);
  }

  getMatrix(copy: number, part: number, out: THREE.Matrix4): THREE.Matrix4 {
    return out.fromArray(this.data, (copy * this.partCount + part) * 16);
  }

  /** Trailing equipment not fitted to any copy skips vertex work, even during shadow rendering. */
  trimAfter(last: number): void {
    const i = (last + 1) * 2;
    this.body.geometry.drawRange.count = this.ends[i]!;
    if (this.ink) this.ink.geometry.drawRange.count = this.ends[i + 1]!;
  }

  /** A warm rim round one copy, as when the pointer rests on it; `amount` 0 turns it off. */
  setHover(copy: number, amount: number): void {
    (this.materials.body.uniforms.uHover!.value as THREE.Vector2).set(copy, amount);
  }

  setColor(copy: number, color: THREE.Color): void {
    this.body.setColorAt(copy, color);
    if (this.ink) this.ink.instanceColor = this.body.instanceColor;
  }

  /** Shows this many copies, using the matrices written since the last commit. */
  commit(count: number): void {
    for (const mesh of this.meshes) mesh.count = count;
    if (this.zPre) this.zPre.count = count;
    if (count > 0) this.texture.needsUpdate = true;
  }

  /** Lets the camera skip the rig when every copy is out of view. Null draws it always. */
  setBounds(sphere: THREE.Sphere | null): void {
    for (const mesh of this.meshes) {
      mesh.frustumCulled = sphere !== null;
      if (sphere) (mesh.boundingSphere ??= new THREE.Sphere()).copy(sphere);
    }
    if (this.zPre) {
      this.zPre.frustumCulled = sphere !== null;
      if (sphere) (this.zPre.boundingSphere ??= new THREE.Sphere()).copy(sphere);
    }
  }
}

/**
 * Builds a rig from a hierarchy of empty objects. Existing code keeps moving, turning and hiding
 * those objects; the rig reads them just before it is drawn, so the whole thing costs one call
 * per pass instead of one per piece.
 */
export class ToyRig {
  private readonly parts: Array<RigPart & { holder: THREE.Object3D }> = [];
  private rig: PartRig | null = null;
  private stamp = -1;
  private readonly inverse = new THREE.Matrix4();
  private readonly local = new THREE.Matrix4();

  /** Adds a piece under `parent` and returns the object that stands for it. */
  part(parent: THREE.Object3D, geometry: THREE.BufferGeometry, options: { ink?: boolean; shadow?: boolean } = {}): THREE.Group {
    const holder = new THREE.Group();
    parent.add(holder);
    this.parts.push({ geometry, holder, ink: options.ink, shadow: options.shadow });
    return holder;
  }

  /** Creates the meshes under `space`, the object every piece's matrix is measured from. */
  build(stage: Stage, space: THREE.Object3D, clock: { value: number }): PartRig {
    return drain(this.buildInSteps(stage, space, clock));
  }

  /** The same, joining the pieces a step at a time, for scenes built in the background. */
  *buildInSteps(stage: Stage, space: THREE.Object3D, clock: { value: number }): Generator<void, PartRig, void> {
    const rig = yield* PartRig.create(stage, space, this.parts, 1);
    const holders = this.parts.map(({ holder }) => holder);
    // The merged rig owns the buffers. Only the animated holders are needed from here on.
    this.parts.length = 0;
    rig.commit(1);
    const sync = (): void => {
      if (this.stamp === clock.value) return;
      this.stamp = clock.value;
      this.sync(space, rig, holders);
    };
    for (const mesh of rig.all) mesh.onBeforeRender = sync;
    if (rig.zPre) rig.zPre.onBeforeRender = sync;
    this.rig = rig;
    return rig;
  }

  private sync(space: THREE.Object3D, rig: PartRig, holders: readonly THREE.Object3D[]): void {
    this.inverse.copy(space.matrixWorld).invert();
    let shown = false;
    holders.forEach((holder, part) => {
      if (!visibleUnder(holder, space)) {
        rig.setMatrix(0, part, RIG_HIDDEN);
        return;
      }
      shown = true;
      rig.setMatrix(0, part, this.local.multiplyMatrices(this.inverse, holder.matrixWorld));
    });
    rig.texture.needsUpdate = true;
    // Nothing on show costs nothing: an empty instanced draw is skipped by the renderer.
    for (const mesh of rig.all) mesh.count = shown ? 1 : 0;
    if (rig.zPre) rig.zPre.count = shown ? 1 : 0;
  }

  /** Forces a refresh on the next draw, after the pieces moved without the clock advancing. */
  touch(): void {
    this.stamp = -1;
    if (this.rig) {
      for (const mesh of this.rig.all) mesh.count = 1;
      if (this.rig.zPre) this.rig.zPre.count = 1;
    }
  }
}

function visibleUnder(node: THREE.Object3D, space: THREE.Object3D): boolean {
  for (let current: THREE.Object3D | null = node; current && current !== space; current = current.parent) {
    if (!current.visible) return false;
  }
  return true;
}
