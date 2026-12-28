import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { describe, expect, it, vi } from 'vitest';
import { Rng } from '../../src/motion/rng.ts';
import type { Stage } from '../../src/render/core/stage.ts';
import { at, Kit, P, roundProfile } from '../../src/render/geometry/kit.ts';
import { FLAKE_DETAIL_LOW, FLAKE_SHAPES } from '../../src/render/geometry/popcorn.ts';
import { PartRig, RIG_HIDDEN, ToyRig } from '../../src/render/geometry/rig.ts';
import { ATLAS_ROWS, flakeAtlas, lowFlake } from '../../src/render/popcorn/batches.ts';
import * as signs from '../../src/render/materials/sign.ts';
import { planetRingPath, ringPath } from '../../src/render/scenes/paths.ts';
import { UnitRig, type UnitHost } from '../../src/render/units.ts';

/** Just enough of a stage for building rigs: nothing is drawn in these tests. */
function fakeStage(): Stage {
  const casters: THREE.Mesh[] = [];
  return { shadow: { add: (mesh: THREE.Mesh) => casters.push(mesh) }, addGlass: () => undefined, casters } as unknown as Stage;
}

function boxPart(size: number, glass = false): THREE.BufferGeometry {
  const kit = new Kit();
  kit.add(P.box(size, size, size, 0.02, 1), { color: '#ff0000', matrix: at(0, size / 2, 0) });
  if (glass) kit.add(P.box(size, size, 0.01, 0.002, 1), { color: '#c6ecf6', glass: true });
  return kit.build();
}

/** The matrix a vertex shader would read for one copy and part. */
function readPart(rig: PartRig, copy: number, part: number): THREE.Matrix4 {
  const data = rig.texture.image.data as Float32Array;
  const width = rig.texture.image.width;
  const base = (copy * width + part * 4) * 4;
  return new THREE.Matrix4().fromArray(data, base);
}

describe('kit geometry', () => {
  it('drops only collapsed cap triangles and keeps every corner of a sloping pole', () => {
    const profile: [number, number][] = [[0, 0], [0.9, 0], [1, 2], [0, 2]];
    const original = new THREE.LatheGeometry(roundProfile(profile, 0.03), 16);
    const packed = P.puck(0.9, 1, 2, 16);
    const index = original.getIndex()!.array;
    const vertices = original.getAttribute('position');
    const visible: number[] = [];
    const at = (i: number) => new THREE.Vector3().fromBufferAttribute(vertices, index[i]!);
    for (let i = 0; i < index.length; i += 3) {
      if (!at(i).equals(at(i + 1))) visible.push(index[i]!, index[i + 1]!, index[i + 2]!);
    }
    expect(visible).toHaveLength(index.length - 2 * 16 * 3);
    expect(Array.from(packed.getIndex()!.array)).toEqual(visible);
    expect(packed.getAttribute('normal').array).toEqual(original.getAttribute('normal').array);
    profile[3] = [0, 2.5];
    expect(P.lathe(profile, 16).getIndex()!.count).toBe(index.length - 16 * 3);
  });

  it('preserves seam positions, exact tile phase and the last light bank when baked or joined', () => {
    const kit = new Kit();
    kit.add(P.box(0.234, 0.765, 1.43), {
      color: new THREE.Color(1.38, 0.013, 0.77), neon: true, pattern: 4.72, light: 40, lightKeepsPaint: true,
      emissive: 2, ao: 0.78, fixedColor: true, matrix: at(72.57, -0.24, 39.765),
    });
    const original = kit.build();
    const rig = new PartRig(fakeStage(), new THREE.Group(), [{ geometry: original }], 1);
    for (const baked of [kit.build({ frozen: true }), rig.body.geometry]) {
      expect(baked.getAttribute('position').array).toEqual(original.getAttribute('position').array);
      const mat = baked.getAttribute('aMat');
      expect(mat.getY(0)).toBe(Math.fround(161.98));
      expect(mat.getZ(0)).toBe(Math.fround(4.72));
      expect(baked.getAttribute('aTint').getX(0)).toBe(0);
      expect(baked.getAttribute('aMat3').getY(0)).toBe(-1);
      expect(baked.getAttribute('color').getX(0)).toBeCloseTo(1.38, 3);
      expect(baked.getAttribute('aMat2').getZ(0)).toBeCloseTo(0.78, 3);
      const bytes = Object.values(baked.attributes).reduce((sum, a) => sum + a.array.byteLength, 0);
      expect(bytes / mat.count).toBeLessThanOrEqual(60);
    }
  });

  it('keeps the requested dimensions of unbevelled trim even at zero subdivisions', () => {
    const tick = P.box(0.023, 0.012, 0.135, 0, 0);
    tick.computeBoundingBox();
    const size = tick.boundingBox!.getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(0.023, 6);
    expect(size.y).toBeCloseTo(0.012, 6);
    expect(size.z).toBeCloseTo(0.135, 6);
    expect(tick.getIndex()!.count).toBe(36);
  });

  it('preserves rounded box triangle corners and normals on an indexed grid', () => {
    for (const [w, h, d, radius, segments] of [[2.4, 0.27, 1.8, 0.2, 1], [0.8, 1.9, 1.2, 0.075, 2], [1, 0.4, 0.8, 0, 3]] as const) {
      const packed = P.box(w, h, d, radius, segments);
      const expanded = packed.toNonIndexed();
      const reference = new RoundedBoxGeometry(w, h, d, segments, Math.min(radius, w * 0.49, h * 0.49, d * 0.49));
      expect(packed.getAttribute('position').count).toBeLessThan(reference.getAttribute('position').count);
      for (const name of ['position', 'normal']) {
        const actual = expanded.getAttribute(name).array;
        const original = reference.getAttribute(name).array;
        expect(Buffer.from(actual.buffer).equals(Buffer.from(original.buffer))).toBe(true);
      }
    }
  });
});

describe('part rigs', () => {
  it('skips individual uninked primitives across part boundaries and successive upgrades', () => {
    const part = (widths: number[]) => {
      const kit = new Kit();
      for (const outline of widths) kit.add(P.slab(1, 1, 1), { color: '#ffeecc', outline });
      return { geometry: kit.build() };
    };
    const rig = new PartRig(fakeStage(), new THREE.Group(), [
      part([0, 1, 0.5]), { ...part([1]), ink: false }, part([0]), part([1, 0]),
    ], 2);
    const index = rig.body.geometry.getIndex()!.array;
    const ink = rig.ink!.geometry;
    expect(Array.from(ink.getIndex()!.array)).toEqual([...index.slice(36, 108), ...index.slice(180, 216)]);
    for (const [last, count] of [[3, 108], [1, 72], [2, 72], [0, 72], [-1, 0]] as const) {
      rig.trimAfter(last);
      expect(ink.drawRange.count).toBe(count);
    }
  });

  it('merge every part into one mesh and tag each vertex with its part and passes', () => {
    const parts = [boxPart(1), boxPart(0.5), boxPart(0.25)];
    const counts = parts.map((geometry) => geometry.getAttribute('position').count);
    const rig = new PartRig(fakeStage(), new THREE.Group(), [{ geometry: parts[0]! }, { geometry: parts[1]!, ink: false }, { geometry: parts[2]!, shadow: false }], 3);
    const tags = rig.body.geometry.getAttribute('aPart');
    expect(tags.count).toBe(counts[0]! + counts[1]! + counts[2]!);
    const at = (vertex: number) => [tags.getX(vertex), tags.getY(vertex), tags.getZ(vertex)];
    expect(at(0)).toEqual([0, 1, 1]);
    expect(at(counts[0]!)).toEqual([1, 0, 1]);
    expect(at(counts[0]! + counts[1]!)).toEqual([2, 1, 0]);
    // The shell shares all vertex data and uploads only the indices that draw ink.
    const ink = rig.ink!.geometry;
    expect(ink.attributes).toBe(rig.body.geometry.attributes);
    const expected = Array.from(rig.body.geometry.getIndex()!.array).filter((i) => tags.getY(i) === 1);
    expect(Array.from(ink.getIndex()!.array)).toEqual(expected);
    expect(expected.length).toBeLessThan(rig.body.geometry.getIndex()!.count);
  });

  it('keeps the triangle list pointing at each part of the merged vertices', () => {
    const parts = [boxPart(1), boxPart(0.5)];
    const firstIndices = parts[0]!.getIndex()!.count;
    const firstVertices = parts[0]!.getAttribute('position').count;
    const rig = new PartRig(fakeStage(), new THREE.Group(), parts.map((geometry) => ({ geometry })), 1);
    // No extra index buffer when all parts are inked.
    expect(rig.ink?.geometry).toBe(rig.body.geometry);
    const index = rig.body.geometry.getIndex()!;
    let lowest = Number.POSITIVE_INFINITY;
    for (let i = firstIndices; i < index.count; i += 1) lowest = Math.min(lowest, index.getX(i));
    expect(lowest).toBe(firstVertices);
  });

  it('stores each copy and part matrix where the shader reads it', () => {
    const rig = new PartRig(fakeStage(), new THREE.Group(), [{ geometry: boxPart(1) }, { geometry: boxPart(1) }], 4);
    const matrices = [
      [0, 0, at(1, 2, 3)],
      [0, 1, at(-4, 0, 1, [0.3, 0.2, 0.1], [2, 1, 0.5])],
      [3, 1, at(7, -2, 5, [0, 1.2, 0])],
    ] as const;
    for (const [copy, part, matrix] of matrices) rig.setMatrix(copy, part, matrix);
    // The texture holds 32-bit floats, as the GPU does.
    for (const [copy, part, matrix] of matrices) {
      readPart(rig, copy, part).elements.forEach((value, i) => expect(value).toBeCloseTo(matrix.elements[i]!, 5));
    }
  });

  it('draws nothing when nothing is on show, and shows exactly the committed copies', () => {
    const rig = new PartRig(fakeStage(), new THREE.Group(), [{ geometry: boxPart(1, true) }], 5);
    expect(rig.all.every((mesh) => mesh.count === 0)).toBe(true);
    rig.commit(3);
    expect(rig.all.length).toBe(5);
    expect(rig.all.every((mesh) => mesh.count === 3)).toBe(true);
  });

  it('can be culled as one, from a sphere around every copy', () => {
    const rig = new PartRig(fakeStage(), new THREE.Group(), [{ geometry: boxPart(1) }], 2);
    rig.setBounds(new THREE.Sphere(new THREE.Vector3(1, 2, 3), 4));
    expect(rig.all.every((mesh) => mesh.frustumCulled && mesh.boundingSphere?.radius === 4)).toBe(true);
    rig.setBounds(null);
    expect(rig.all.every((mesh) => !mesh.frustumCulled)).toBe(true);
  });
});

describe('toy rigs', () => {
  it('follow the empty objects that stand for their pieces, and hide hidden ones', () => {
    const space = new THREE.Group();
    space.position.set(10, 0, 0);
    const toy = new ToyRig();
    const arm = toy.part(space, boxPart(1));
    const hand = toy.part(arm, boxPart(0.5));
    const clock = { value: 0 };
    const rig = toy.build(fakeStage(), space, clock);
    arm.position.set(0, 2, 0);
    arm.rotation.z = 0.5;
    hand.position.set(1, 0, 0);
    space.updateMatrixWorld(true);
    clock.value = 1;
    rig.body.onBeforeRender(null as never, null as never, null as never, null as never, null as never, null as never);
    const expected = hand.matrixWorld.clone().premultiply(space.matrixWorld.clone().invert());
    readPart(rig, 0, 1).elements.forEach((value, i) => expect(value).toBeCloseTo(expected.elements[i]!, 6));

    arm.visible = false;
    clock.value = 2;
    rig.body.onBeforeRender(null as never, null as never, null as never, null as never, null as never, null as never);
    expect(readPart(rig, 0, 0).elements).toEqual(RIG_HIDDEN.elements);
    // The hand is hidden with its parent, so nothing at all is drawn.
    expect(readPart(rig, 0, 1).elements).toEqual(RIG_HIDDEN.elements);
    expect(rig.body.count).toBe(0);
  });
});

describe('machine copies', () => {
  function machineHost(calm = false): UnitHost {
    const quiet = (): void => {};
    return {
      calm, rng: new Rng(7), heightAt: () => -100,
      launch: quiet, flash: quiet, smoke: quiet, caramel: quiet, ember: quiet,
      dust: quiet, sparkle: quiet, thump: quiet, onCannonFired: quiet, sound: quiet,
    };
  }

  it('keeps the working drum pointed up the same axis while it spins', () => {
    const unit = new UnitRig(fakeStage(), new THREE.Group(), 'cannon', [{ x: 0, y: 0, z: 0 }], machineHost());
    unit.sync(1, false);
    for (let i = 1; i <= 60; i++) {
      unit.update(1 / 60, i / 60, 1);
      const axis = new THREE.Vector3(1, 0, 0).transformDirection(readPart(unit['rig'], 0, 1));
      expect(axis.z).toBeCloseTo(0, 6);
      expect(axis.y).toBeGreaterThan(0.24);
    }
  });

  it('keeps the lid seated through the reduced-motion entrance', () => {
    const unit = new UnitRig(fakeStage(), new THREE.Group(), 'pan', [{ x: 0, y: 0, z: 0 }], machineHost(true));
    unit.sync(1, true);
    for (let i = 1; i <= 16; i++) {
      unit.update(1 / 60, i / 60, 1);
      const lid = readPart(unit['rig'], 0, 0).invert().multiply(readPart(unit['rig'], 0, 1));
      expect(lid.elements[13]).toBeCloseTo(0.64, 1);
    }
  });

  it('brings the engine and wagons in on the curve, turning the wheels as they arrive', () => {
    const opts = { spacing: 6.6, speed: 3, scale: 2.1, capacity: 2 };
    // No canvas in the unit runner. Only the two painted labels need it.
    const label = vi.spyOn(signs, 'signMaterial').mockReturnValue(new THREE.ShaderMaterial());
    try {
      for (const path of [ringPath(0, 0, 20.8, 0.06, opts), planetRingPath(34, 14.4, 0, { ...opts, scale: 1.4, spacing: 4.4 })]) {
        const train = new UnitRig(fakeStage(), new THREE.Group(), 'train', [], machineHost(), undefined, path);
        train.sync(2, true);
        const stop = train.firstCopy()!;
        for (let i = 1; i <= 12; i++) {
          train.update(0.1, i / 10, 1);
          for (const copy of [0, 1]) {
            const car = readPart(train['rig'], copy, copy);
            const p = new THREE.Vector3().setFromMatrixPosition(car);
            const forward = new THREE.Vector3(1, 0, 0).transformDirection(car);
            expect(Math.hypot(p.x, p.z)).toBeCloseTo(path.length / (2 * Math.PI), 4);
            expect(p.x * forward.x + p.z * forward.z).toBeCloseTo(0, 4);
            if (!copy) {
              const aim = stop.center.clone().add(stop.approach);
              expect(aim.distanceTo(train.firstCopy()!.center)).toBeLessThan(0.001);
            }
            const axle = car.invert().multiply(readPart(train['rig'], copy, 2));
            const spin = new THREE.Vector3(1, 0, 0).transformDirection(axle);
            const travel = Math.atan2(p.z, p.x) * path.length / (2 * Math.PI * path.scale);
            expect(spin.y).toBeCloseTo(-Math.sin(travel / (copy ? 0.2 : 0.3)), 4);
          }
        }
      }
    } finally {
      label.mockRestore();
    }
  });

  it('packs buried copies without reassigning the remaining machine’s paint or hit target', () => {
    let buried = false;
    const host = machineHost();
    host.heightAt = (x) => buried && x < 0 ? 10 : 0;
    const space = new THREE.Group();
    const unit = new UnitRig(fakeStage(), space, 'pan', [{ x: -10, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }], host, [boxPart(1), boxPart(0.5)]);
    const body = space.children[0] as THREE.InstancedMesh;
    const paint = new THREE.Color();
    unit.sync(2, false);
    unit.update(0, 0, 0);
    body.getColorAt(1, paint);
    const secondPaint = paint.clone();
    body.getColorAt(0, paint);
    const firstPaint = paint.clone();
    expect(body.count).toBe(2);

    buried = true;
    unit.update(0.5, 0, 0);
    expect(body.count).toBe(1);
    body.getColorAt(0, paint);
    expect(paint).toEqual(secondPaint);
    const fromRight = new THREE.Ray(new THREE.Vector3(10, 0.5, 4), new THREE.Vector3(0, 0, -1));
    expect(unit.pick(fromRight)?.copy).toBe(1);

    buried = false;
    unit.update(0.5, 0, 0);
    expect(body.count).toBe(2);
    body.getColorAt(0, paint);
    expect(paint).toEqual(firstPaint);
    body.getColorAt(1, paint);
    expect(paint).toEqual(secondPaint);
  });
});

describe('the flake atlas', () => {
  it('holds every shape on the shared triangle list, five rows each', () => {
    const atlas = flakeAtlas(FLAKE_DETAIL_LOW);
    const vertices = lowFlake(0).getAttribute('position').count;
    expect(atlas.texture.image.width).toBe(vertices);
    expect(atlas.texture.image.height).toBe(FLAKE_SHAPES * ATLAS_ROWS.length);
    const data = atlas.texture.image.data as Float32Array;
    for (let shape = 0; shape < FLAKE_SHAPES; shape += 1) {
      const flake = lowFlake(shape);
      expect(Array.from(flake.getIndex()!.array)).toEqual(Array.from(atlas.index.array));
      ATLAS_ROWS.forEach((name, row) => {
        const attribute = flake.getAttribute(name);
        for (const vertex of [0, Math.floor(vertices / 2), vertices - 1]) {
          const at = ((shape * ATLAS_ROWS.length + row) * vertices + vertex) * 4;
          expect(data[at]).toBeCloseTo(attribute.getX(vertex), 5);
          expect(data[at + 2]).toBeCloseTo(attribute.getZ(vertex), 5);
        }
      });
    }
  });
});
