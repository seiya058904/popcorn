import * as THREE from 'three';
import type { Stage } from '../core/stage.ts';
import { Rng } from '../../motion/rng.ts';
import { FLAKE_DETAIL_LOW, FLAKE_SHAPES } from '../geometry/popcorn.ts';
import { driftMaterial, pieceMaterials, pieceShadowAtlas } from '../materials/popcorn.ts';
import { flakeAtlas } from './batches.ts';

const NORTH = 0.88;
const STEP = Math.PI * (3 - Math.sqrt(5));

/**
 * A spherical Fibonacci lattice follows the coverage line from north to south.
 * Jitter both longitude and latitude within each patch. Baking in latitude
 * order keeps this to one immutable instance buffer and one count change per
 * frame, irrespective of the number of flakes. The tops of the drifts project
 * above the silhouette. The planet shader fills the gaps with smaller flakes.
 */
export function* seedDrifts(stage: Stage, parent: THREE.Group, radius: number): Generator<void, (edge: number) => void, void> {
  const count = stage.quality.tier === 'low' ? 715 : stage.quality.tier === 'medium' ? 1144 : 2150;
  const atlas = flakeAtlas(FLAKE_DETAIL_LOW);
  const geometry = new THREE.BufferGeometry();
  geometry.index = atlas.index;
  geometry.setAttribute('position', atlas.position);
  const state = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
  geometry.setAttribute('iState', state);
  pieceShadowAtlas.value = atlas.texture;
  const mesh = new THREE.InstancedMesh(geometry, driftMaterial(), count);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.addEventListener('dispose', () => {
    geometry.setIndex(null);
    geometry.deleteAttribute('position');
  });
  mesh.position.y = -radius;
  const rng = new Rng(49081);
  const q = new THREE.Quaternion(), rot = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  const size = 1.632 * (2150 / count) ** 0.271;
  for (let i = 0; i < count; ++i) {
    const y = THREE.MathUtils.clamp(NORTH - (1 + NORTH) * (i + 0.5) / count + rng.range(-0.023, 0.023), -1, 1);
    const r = Math.sqrt(1 - y * y);
    const a = i * STEP + rng.range(-0.035, 0.035);
    const k = size * rng.range(0.787, 1.201) * (1 - 0.238 * THREE.MathUtils.smoothstep(y, 0.58, NORTH));
    p.set(r * Math.cos(a), y, r * Math.sin(a)).multiplyScalar(radius + rng.range(-0.38, 0.291) * k);
    q.setFromEuler(rot.set(rng.next() * 6.28, rng.next() * 6.28, rng.next() * 6.28));
    s.setScalar(k);
    mesh.setMatrixAt(i, matrix.compose(p, q, s));
    state.setXYZW(i, 1, 0, rng.int(0, FLAKE_SHAPES), 0);
    if (i % 512 === 511) yield;
  }
  parent.add(mesh);
  // The light sees the same silhouette at a much smaller scale. A separate
  // 180-triangle topology can still share all the immutable instance data.
  const coarse = flakeAtlas(2);
  const depth = pieceMaterials().pieceDepth;
  const shadowMaterial = new THREE.ShaderMaterial({
    name: depth.name, vertexShader: depth.vertexShader, fragmentShader: depth.fragmentShader,
    uniforms: { tFlakes: { value: coarse.texture } },
  });
  const proxy = new THREE.BufferGeometry();
  proxy.index = coarse.index;
  proxy.setAttribute('position', coarse.position);
  proxy.setAttribute('iState', state);
  const caster = new THREE.InstancedMesh(proxy, shadowMaterial, count);
  caster.position.copy(mesh.position);
  caster.instanceMatrix = mesh.instanceMatrix;
  caster.layers.disable(0);
  caster.frustumCulled = false;
  caster.count = 0;
  caster.addEventListener('dispose', () => {
    proxy.setIndex(null);
    proxy.deleteAttribute('position');
  });
  parent.add(caster);
  stage.shadow.add(caster, shadowMaterial);
  return (edge) => {
    mesh.count = Math.max(0, Math.min(count, Math.round(count * (NORTH - edge) / (1 + NORTH))));
    mesh.visible = mesh.count > 0;
    caster.count = mesh.count;
    caster.visible = mesh.visible;
  };
}
