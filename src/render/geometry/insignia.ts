import * as THREE from 'three';
import { at, Kit, P, type Paint } from './kit.ts';

/** A stamped star with a raised centre and a separate facet for each half point. Faces +Z. */
export function star(points: number, valley: number): THREE.BufferGeometry {
  const vertices: number[] = [];
  const point = (i: number, z: number): number[] => {
    const a = i * Math.PI / points;
    const r = i % 2 === 0 ? 1 : valley;
    return [-Math.sin(a) * r, Math.cos(a) * r, z];
  };
  for (let i = 0; i < points * 2; ++i) {
    const a = point(i, 0);
    const b = point(i + 1, 0);
    vertices.push(...a, ...b, 0, 0, 0.34, ...b, ...a, 0, 0, -0.1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Streamlined popcorn crest. The three kernels echo the wings on the title and show up at icon size. */
export function crest(kit: Kit, frame: THREE.Matrix4): void {
  const metal = { color: '#ffbd51', metal: 0.78, gloss: 0.84, fixedColor: true, outline: 0 };
  const field = { color: '#153955', gloss: 0.76, coat: 0.6, fixedColor: true, outline: 0 };
  const place = (part: THREE.Matrix4) => frame.clone().multiply(part);
  kit.add(P.puck(1, 0.96, 0.22, 32, 0.055), { ...metal, matrix: place(at(0, 0, -0.125, [Math.PI / 2, 0, 0])) });
  kit.add(P.puck(0.84, 0.83, 0.12, 32, 0.04), { ...field, matrix: place(at(0, 0, 0.06, [Math.PI / 2, 0, 0])) });
  kit.add(P.torus(0.87, 0.055, 6, 32), { ...metal, matrix: place(at(0, 0, 0.155)) });
  for (const side of [-1, 0, 1]) {
    kit.add(P.sphere(0.325, 12, 8), {
      color: side ? '#ffce4a' : '#fff3bb', gloss: 0.6, fixedColor: true, outline: 0,
      matrix: place(at(side * 0.33, side ? 0.025 : 0.29, side ? 0.24 : 0.23, [0, 0, -side * 0.61], [0.84, 1.09, 0.52])),
    });
  }
  kit.add(star(4, 0.37), { ...metal, matrix: place(at(0, -0.39, 0.22, [0, 0, 0], [0.42, 0.28, 0.5])) });
}

/** A hanging fabric swag. Its lower edge falls in a deeper arc than the header.
 * Woven folds fan out from the pins at either end. Offset gold braid follows the hem exactly. */
export function swag(kit: Kit, frame: THREE.Matrix4, width: number, drop: number, fabric: Paint, trim: Paint): void {
  const slices = 48;
  const rows = 7;
  const vertices: number[] = [];
  const indices: number[] = [];
  const binding: THREE.Vector3[] = [];
  const point = (u: number, v: number) => {
    const fall = 4 * u * (1 - u);
    const fold = Math.cos(v * 16 - fall * 3.2 + 0.8);
    return new THREE.Vector3(
      (u - 0.5) * width,
      -drop * (v * (0.27 + 0.73 * fall) + fall * 0.06 * fold),
      drop * (0.05 + fall * (0.13 + fold * 0.086) + v * 0.05),
    );
  };
  for (let x = 0; x <= slices; ++x) {
    const u = x / slices;
    for (let y = 0; y <= rows; ++y) {
      vertices.push(...point(u, y / rows).toArray());
      if (!x || !y) continue;
      const i = x * (rows + 1) + y;
      const j = i - rows - 1;
      indices.push(j - 1, j, i, j - 1, i, i - 1);
    }
    if (x % 2 === 0) binding.push(point(u, 0.96).add(new THREE.Vector3(0, 0, 0.015 * drop)));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  kit.add(geo, { ...fabric, outline: 0, matrix: frame });
  kit.add(P.tube(binding, drop * 0.024, 32, 6), { ...trim, outline: 0, matrix: frame });
}
