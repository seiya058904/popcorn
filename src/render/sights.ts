import type { SceneRuntime } from './scene-runtime.ts';

/** A composition in the active set, with the lens at landscape and tall-phone aspect ratios. */
export interface Sight {
  title: string;
  at: [number, number, number];
  eye: [number, number, number];
  fov: number;
  portrait: number;
}

/** Resolve positions at the shutter, never from saved progress. The cushion can rise
 * by more than the height of the cat, and the moon changes both scale and orbit. */
export function sights(scene: SceneRuntime, found: readonly string[]): Sight[] {
  const list: Sight[] = [];
  const place = (title: string, eye: Sight['eye'], at: Sight['at'], fov: number, portrait: number) =>
    list.push({ title, eye, at, fov, portrait });
  const id = scene.spec.id;
  if (id === 0) {
    const y = scene.parts.portrait!.position.y - 0.01;
    place('小厨师', [-0.93, y + 1.31, 4.14], [-1.48, y + 0.68, 1.85], 38, 56);
    const h = Math.max(0.79, scene.pile.heightAt(0, 0));
    place('锅中花', [0.94, h + 2.12, 1.73], [0, h, 0], 37, 58);
  } else if (id === 1) {
    const y = scene.parts.portrait!.position.y;
    place('午睡时间', [2.64, y + 4.53, 13.32], [5.58, y + 1.76, 5.86], 37, 60);
    place('冰箱一角', [-15.4, 3.9, 4], [-21, 1, -12], 55, 77);
  } else if (id === 2) {
    place('头排观众', [-14, 2.72, 13.1], [-15, -2, 24], 42, 58);
    place('大银幕', [0, 22, 19], [0, 16, -44], 44, 76);
  } else if (id === 3) {
    place('池塘泛舟', [12, 14.1, 69.5], [-2.2, 1.15, 50], 38, 59);
    place('摩天轮', [56, 27, 11], [39.7, 14, -26], 47, 71);
  } else {
    const moon = scene.parts.portrait!;
    const { x, y, z } = moon.position;
    const r = moon.scale.x;
    if (moon.visible) place('月球漫步', [x - 3.15 * r, y + 14.67 * r, z + 18.2 * r], [x - 4.43 * r, y + 12.56 * r, z + 6.3 * r], 38, 63);
    place('太空卫星', [31, -1, 56], [25, -11, 38], 39, 75);
  }
  // Each delivered letter reveals a matching portrait on this and future runs.
  const spot = scene.eggs.find(e => e.id === 'egg-post-' + id);
  if (spot && found.includes(spot.id)) {
    const { x, y, z } = spot.position;
    const r = spot.radius * 2.08;
    const side = id < 2 ? -1 : 1;
    place('小小邮差', [x + side * r * 0.49, y + r * 1.12, z + 2.81 * r], [x, y, z], 35, 55);
  }
  return list;
}

export function sightFov(view: Sight, aspect: number): number {
  // Interpolate the actual frustum half-height so rotation and split-screen resize continuously.
  const a = Math.tan(view.fov * Math.PI / 360);
  const b = Math.tan(view.portrait * Math.PI / 360);
  const t = Math.max(0, Math.min(1, (1 / aspect - 0.8) / 1.36));
  return 360 / Math.PI * Math.atan(a + (b - a) * t);
}
