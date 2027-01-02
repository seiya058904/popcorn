import * as THREE from 'three';
import { globals } from './globals.ts';

const SHADOW_LAYER = 1;

const BIAS = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

/**
 * Apparent size of the sun, as the tangent of its angular radius. The real sun is about 0.005;
 * a toy diorama under a big soft studio light reads better with a much larger one.
 */
const SUN_SIZE = 0.035;
/** Narrowest and widest shadow filter, in texels, when shadows soften with distance. */
const MIN_SOFTNESS = 1.4;
const MAX_SOFTNESS = 13;

const white = new THREE.Color(1, 1, 1);
const savedClear = new THREE.Color();

function shadowTarget(size: number): THREE.WebGLRenderTarget {
  const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
  depth.compareFunction = THREE.LessEqualCompare;
  depth.minFilter = THREE.LinearFilter;
  depth.magFilter = THREE.LinearFilter;
  // The color copy gives the distance to a blocker for soft shadows.
  return new THREE.WebGLRenderTarget(size, size, {
    depthTexture: depth,
    format: THREE.RedFormat,
    type: THREE.HalfFloatType,
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    generateMipmaps: false,
  });
}

/** One directional shadow map. Casters are registered with an explicit depth material. */
export class ShadowPass {
  readonly camera = new THREE.OrthographicCamera(-8, 8, 8, -8, 0.5, 40);
  private target: THREE.WebGLRenderTarget | null = null;
  private readonly warmupTarget = shadowTarget(4);
  private readonly casters = new Map<THREE.Mesh, THREE.Material>();
  private readonly limits = new Map<THREE.Mesh, { depth: number; body: number }>();
  private readonly savedMeshes: THREE.Mesh[] = [];
  private readonly savedMats: Array<THREE.Material | THREE.Material[]> = [];
  private readonly center = new THREE.Vector3();
  private radius = 8;

  setFrustum(center: THREE.Vector3Like, radius: number): void {
    this.center.copy(center);
    this.radius = radius;
  }

  /** `soft`: shadows harden where things touch and soften with distance; otherwise one even filter. */
  setSize(size: number, soft = false): void {
    globals.uShadowPenumbra.value.x = soft ? 1 : 0;
    if (this.target?.width === size) return;
    this.target?.dispose();
    this.target = shadowTarget(size);
    globals.uShadowMap.value = this.target.depthTexture;
    globals.uShadowDepth.value = this.target.texture;
    globals.uShadowTexel.value = 1 / size;
  }

  add(mesh: THREE.Mesh, depthMaterial: THREE.Material, count = Infinity): void {
    if (count < (mesh.geometry.getIndex()?.count ?? 0)) this.limits.set(mesh, { depth: count, body: Infinity });
    else this.limits.delete(mesh);
    mesh.layers.enable(SHADOW_LAYER);
    this.casters.set(mesh, depthMaterial);
  }

  /** Stops everything under `root` from casting, e.g. a scene that has become a tiny prop. */
  removeTree(root: THREE.Object3D): void {
    root.traverse((node) => {
      if ((node as THREE.Mesh).isMesh) this.remove(node as THREE.Mesh);
    });
  }

  remove(mesh: THREE.Mesh): void {
    mesh.layers.disable(SHADOW_LAYER);
    this.casters.delete(mesh);
    this.limits.delete(mesh);
  }

  /** Pre-compiles a single dummy object with its depth material into the warmup shadow target. */
  compileDepth(renderer: THREE.WebGLRenderer, object: THREE.Mesh, depthMaterial: THREE.Material, scene: THREE.Scene): void {
    if (!this.target) return;
    const saved = object.material;
    const savedLayer = object.layers.mask;
    object.material = depthMaterial;
    object.layers.enable(SHADOW_LAYER);
    this.camera.layers.set(SHADOW_LAYER);
    const previous = renderer.getRenderTarget();
    try {
      renderer.setRenderTarget(this.warmupTarget);
      renderer.compile(object, this.camera, scene);
    } finally {
      object.material = saved;
      object.layers.mask = savedLayer;
      renderer.setRenderTarget(previous);
    }
  }

  /** Asks for the depth programs of every caster under `root`, as they will be drawn. */
  compile(renderer: THREE.WebGLRenderer, root: THREE.Object3D, scene: THREE.Scene): void {
    if (!this.target) return;
    const originals: Array<[THREE.Mesh, THREE.Material | THREE.Material[]]> = [];
    root.traverse((node) => {
      const depth = this.casters.get(node as THREE.Mesh);
      if (!depth) return;
      originals.push([node as THREE.Mesh, (node as THREE.Mesh).material]);
      (node as THREE.Mesh).material = depth;
    });
    if (originals.length === 0) return;
    this.camera.layers.set(SHADOW_LAYER);
    renderer.setRenderTarget(this.warmupTarget);
    renderer.compile(root, this.camera, scene);
    for (const [mesh, material] of originals) mesh.material = material;
  }

  /** Before the first live frame only the warmup target has a comparison texture on the GPU. */
  withWarmup(renderer: THREE.WebGLRenderer, scene: THREE.Object3D, draw: () => void): void {
    this.render(renderer, scene, true);
    const map = globals.uShadowMap.value;
    const depth = globals.uShadowDepth.value;
    try {
      globals.uShadowMap.value = this.warmupTarget.depthTexture;
      globals.uShadowDepth.value = this.warmupTarget.texture;
      draw();
    } finally {
      globals.uShadowMap.value = map;
      globals.uShadowDepth.value = depth;
    }
  }

  render(renderer: THREE.WebGLRenderer, scene: THREE.Object3D, warmup = false): void {
    if (!this.target) return;
    const meshes = this.savedMeshes;
    const mats = this.savedMats;
    let count = 0;
    if (warmup) {
      // Only swap casters inside the warmed subtree; skip shadow warmup entirely for non-casters.
      scene.traverse((node) => {
        const depth = this.casters.get(node as THREE.Mesh);
        if (!depth) return;
        const mesh = node as THREE.Mesh;
        meshes[count] = mesh;
        mats[count] = mesh.material;
        mesh.material = depth;
        count += 1;
      });
      if (count === 0) return;
    } else {
      for (const [mesh, depth] of this.casters) {
        meshes[count] = mesh;
        mats[count] = mesh.material;
        mesh.material = depth;
        count += 1;
      }
    }

    const r = this.radius;
    const cam = this.camera;
    cam.left = -r;
    cam.right = r;
    cam.top = r;
    cam.bottom = -r;
    cam.near = r * 0.05;
    cam.far = r * 4;
    cam.position.copy(this.center).addScaledVector(globals.uSunDir.value, r * 2);
    cam.lookAt(this.center);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    cam.layers.set(SHADOW_LAYER);
    const size = this.target.width;
    globals.uShadowOffset.value = (2 * r) / size;
    // Depth runs linearly from near to far under an orthographic light, so a step in depth is
    // a fixed distance; over that distance the sun's disc spreads the edge by SUN_SIZE per unit.
    const penumbra = globals.uShadowPenumbra.value;
    penumbra.y = (((cam.far - cam.near) * SUN_SIZE) / (2 * r)) * size;
    penumbra.z = MIN_SOFTNESS * (size / 2048);
    penumbra.w = MAX_SOFTNESS * (size / 2048);

    globals.uShadowMatrix.value
      .copy(BIAS)
      .multiply(cam.projectionMatrix)
      .multiply(cam.matrixWorldInverse);

    // Preserve the live color range. A machine's inactive upgrades can shorten it too.
    if (warmup) {
      for (let i = 0; i < count; i += 1) {
        const mesh = meshes[i]!;
        const limit = this.limits.get(mesh);
        if (limit) {
          limit.body = mesh.geometry.drawRange.count;
          mesh.geometry.drawRange.count = Math.min(limit.body, limit.depth);
        }
      }
    } else {
      for (const [mesh, limit] of this.limits) {
        limit.body = mesh.geometry.drawRange.count;
        mesh.geometry.drawRange.count = Math.min(limit.body, limit.depth);
      }
    }
    // Warmup only needs shader and buffer setup. Real frames and probes use the tier's full map.
    renderer.setRenderTarget(warmup ? this.warmupTarget : this.target);
    // The automatic clear fills the color copy with the far plane, where nothing blocks the light.
    renderer.getClearColor(savedClear);
    const alpha = renderer.getClearAlpha();
    renderer.setClearColor(white, 1);
    renderer.render(scene, cam);
    if (warmup) {
      for (let i = 0; i < count; i += 1) {
        const mesh = meshes[i]!;
        const limit = this.limits.get(mesh);
        if (limit) mesh.geometry.drawRange.count = limit.body;
      }
    } else {
      for (const [mesh, limit] of this.limits) mesh.geometry.drawRange.count = limit.body;
    }
    renderer.setClearColor(savedClear, alpha);
    for (let i = 0; i < count; i += 1) {
      meshes[i]!.material = mats[i]!;
    }
    meshes.length = 0;
    mats.length = 0;
  }
}
