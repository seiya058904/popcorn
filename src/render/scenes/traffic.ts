/** The ring road is parametric in x = cos(a), z = sin(a). Integrate speed instead of
 * multiplying by the age of a save, which used to rewind traffic after big purchases. */
export function driveAngle(angle: number, dt: number, fill: number): number {
  return (angle + dt * 0.13 * Math.max(0, 1 - fill * 1.15)) % (Math.PI * 2);
}

/** Three.js rotates a local forward direction about Y. Vehicles point along +X in
 * model space, people point along +Z. Both have to face along the tangent. */
export function tangentYaw(angle: number, direction: number, car: boolean): number {
  return -angle + (direction > 0 ? 0 : Math.PI) - (car ? Math.PI / 2 : 0);
}
