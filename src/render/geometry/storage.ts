import * as THREE from 'three';

// Older JS engines lack native half conversion. Keep their 32-bit path instead
// of doing a JS conversion per component during scene construction.
interface HalfView {
  readonly buffer: ArrayBuffer;
  set(data: ArrayLike<number>, offset: number): void;
}
const Half = (globalThis as { Float16Array?: new (source: number | Float32Array) => HalfView }).Float16Array;

export const KIT_CHANNELS = [
  ['position', 3], ['normal', 3], ['color', 3], ['aMat', 4], ['aMat2', 4], ['aMat3', 4], ['aTint', 1],
] as const;
type Channel = (typeof KIT_CHANNELS)[number][0];

/**
 * Paint and deform in full precision, then pack exactly once for upload. Keep
 * positions exact for seams and depth. aMat carries both lamp IDs and glow
 * (161.98 rounded to half would select the next bank of lights).
 */
export function bakeChannel(name: Channel, width: number, source: Float32Array | number, parts?: readonly { geometry: THREE.BufferGeometry }[]): THREE.BufferAttribute {
  function fill(target: Pick<HalfView, 'set'>): void {
    if (!parts) return;
    let offset = 0;
    for (const { geometry } of parts) {
      const data = geometry.getAttribute(name).array;
      target.set(data, offset);
      offset += data.length;
    }
  }

  if (Half && name !== 'position' && name !== 'aMat' && name !== 'aTint') {
    const values = new Half(source);
    fill(values);
    return new THREE.Float16BufferAttribute(values.buffer, width);
  }
  const values = name === 'aTint'
    ? (typeof source === 'number' ? new Uint8Array(source) : Uint8Array.from(source))
    : (typeof source === 'number' ? new Float32Array(source) : source);
  fill(values);
  return new THREE.BufferAttribute(values, width);
}
