import * as THREE from 'three';
import type { Stage } from '../core/stage.ts';
import { createFlakeGeometry, FLAKE_DETAIL_HIGH, FLAKE_DETAIL_LOW, FLAKE_SHAPES } from '../geometry/popcorn.ts';
import { pieceAtlas, pieceMaterials, pieceShadowAtlas } from '../materials/popcorn.ts';

const heroCache: THREE.BufferGeometry[] = [];
const lowCache: THREE.BufferGeometry[] = [];

/** Flake meshes are expensive to generate and identical everywhere, so each is built once. */
export function heroFlake(shape: number): THREE.BufferGeometry {
  return (heroCache[shape] ??= createFlakeGeometry(shape, FLAKE_DETAIL_HIGH));
}

export function lowFlake(shape: number): THREE.BufferGeometry {
  return (lowCache[shape] ??= createFlakeGeometry(shape, FLAKE_DETAIL_LOW));
}

/** Rows per shape in a flake atlas, in this order. */
export const ATLAS_ROWS = ['position', 'normal', 'aKernelPos', 'aKernelNormal', 'aShade'] as const;

export interface FlakeAtlas {
  /** The shared triangle list and, for bounds only, the first shape's positions. */
  index: THREE.BufferAttribute;
  position: THREE.BufferAttribute;
  /** One texel per vertex, five rows per shape: see ATLAS_ROWS. */
  texture: THREE.DataTexture;
}

const atlases = new Map<number, FlakeAtlas>();

/**
 * Every flake shape is the same subdivided sphere pushed into a different form, so all shapes
 * share one triangle list. Their vertices go into a texture, and each instance picks its shape:
 * any number of shapes then costs a single draw call.
 */
export function flakeAtlas(detail: number): FlakeAtlas {
  let atlas = atlases.get(detail);
  if (atlas) return atlas;
  const shapes = Array.from({ length: FLAKE_SHAPES }, (_, shape) => (detail === FLAKE_DETAIL_HIGH ? heroFlake(shape) : detail === FLAKE_DETAIL_LOW ? lowFlake(shape) : createFlakeGeometry(shape, detail)));
  const first = shapes[0]!;
  const vertices = first.getAttribute('position').count;
  const data = new Float32Array(vertices * FLAKE_SHAPES * ATLAS_ROWS.length * 4);
  shapes.forEach((geometry, shape) => {
    if (geometry.getAttribute('position').count !== vertices) throw new Error('Flake shapes no longer share one topology');
    // The two spare components in the kernel rows hold the grain's own
    // directions. No extra sampler, atlas row or vertex fetch on the GPU.
    const grain = geometry.getAttribute('aGrain');
    ATLAS_ROWS.forEach((name, row) => {
      const attribute = geometry.getAttribute(name);
      const offset = (shape * ATLAS_ROWS.length + row) * vertices * 4;
      for (let i = 0; i < vertices; i += 1) {
        data[offset + i * 4] = attribute.getX(i);
        data[offset + i * 4 + 1] = attribute.getY(i);
        data[offset + i * 4 + 2] = attribute.getZ(i);
        if (attribute.itemSize > 3) data[offset + i * 4 + 3] = attribute.getW(i);
        else if (grain && name === 'aKernelPos') data[offset + i * 4 + 3] = grain.getX(i);
        else if (grain && name === 'aKernelNormal') data[offset + i * 4 + 3] = grain.getY(i);
      }
    });
  });
  const texture = new THREE.DataTexture(data, vertices, FLAKE_SHAPES * ATLAS_ROWS.length, THREE.RGBAFormat, THREE.FloatType);
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  atlas = { index: first.getIndex()!, position: first.getAttribute('position') as THREE.BufferAttribute, texture };
  atlases.set(detail, atlas);
  return atlas;
}

/** Near-camera popcorn. Refilled every frame from whatever the director has alive. */
export class PieceBatches {
  readonly capacityPerShape: number;
  readonly group = new THREE.Group();
  private readonly mesh: THREE.InstancedMesh;
  private readonly shadowMesh: THREE.InstancedMesh;
  private readonly state: THREE.InstancedBufferAttribute;
  private readonly capacity: number;
  private count = 0;

  /** About 290 flakes in the air at most, however many shapes they are spread over. */
  constructor(stage: Stage, parent: THREE.Object3D, capacityPerShape = Math.round(288 / FLAKE_SHAPES)) {
    this.capacityPerShape = capacityPerShape;
    this.capacity = capacityPerShape * FLAKE_SHAPES;
    parent.add(this.group);
    const materials = pieceMaterials();
    const atlas = flakeAtlas(FLAKE_DETAIL_HIGH);
    pieceAtlas.value = atlas.texture;
    const geometry = new THREE.BufferGeometry();
    geometry.index = atlas.index;
    geometry.setAttribute('position', atlas.position);
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.6);
    // x: how far it has popped, y: heat, z: which shape it is.
    this.state = new THREE.InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4);
    this.state.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('iState', this.state);
    this.mesh = new THREE.InstancedMesh(geometry, materials.piece, this.capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.group.add(this.mesh);

    // Shadow-only proxy sharing instanceMatrix + iState zero-copy with cached FLAKE_DETAIL_LOW (500 tris, 4.84x lighter).
    const shadowAtlas = flakeAtlas(FLAKE_DETAIL_LOW);
    pieceShadowAtlas.value = shadowAtlas.texture;
    const shadowGeo = new THREE.BufferGeometry();
    shadowGeo.index = shadowAtlas.index;
    shadowGeo.setAttribute('position', shadowAtlas.position);
    shadowGeo.setAttribute('iState', this.state);
    shadowGeo.boundingSphere = geometry.boundingSphere;
    this.shadowMesh = new THREE.InstancedMesh(shadowGeo, materials.pieceDepth, this.capacity);
    this.shadowMesh.instanceMatrix = this.mesh.instanceMatrix;
    this.shadowMesh.frustumCulled = false;
    this.shadowMesh.count = 0;
    this.shadowMesh.layers.disable(0);
    this.group.add(this.shadowMesh);
    stage.shadow.add(this.shadowMesh, materials.pieceDepth);
    // The atlas index and position buffers are borrowed by every room, even
    // the single moon flake. Detach them before Three frees local geometry.
    for (const piece of [this.mesh, this.shadowMesh]) {
      piece.addEventListener('dispose', () => {
        piece.geometry.setIndex(null);
        piece.geometry.deleteAttribute('position');
      });
    }
  }

  begin(): void {
    this.count = 0;
  }

  /** Gold leaf for a lucky click (1) or the flake tracked by the breakout camera (2). */
  push(shape: number, matrix: THREE.Matrix4, pop: number, glow: number, gold = 0): void {
    if (this.count >= this.capacity) return;
    this.mesh.setMatrixAt(this.count, matrix);
    this.state.setXYZW(this.count, pop, glow, shape, gold);
    this.count += 1;
  }

  end(): void {
    this.mesh.count = this.count;
    this.shadowMesh.count = this.count;
    if (this.count === 0) return;
    const { instanceMatrix } = this.mesh;
    instanceMatrix.clearUpdateRanges();
    instanceMatrix.addUpdateRange(0, this.count * instanceMatrix.itemSize);
    instanceMatrix.needsUpdate = true;
    this.state.clearUpdateRanges();
    this.state.addUpdateRange(0, this.count * this.state.itemSize);
    this.state.needsUpdate = true;
  }
}
