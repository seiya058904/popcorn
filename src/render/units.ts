import * as THREE from 'three';
import { MILESTONES, MILESTONE_STEP } from '../content/producers.ts';
import { easeOutBack, easeOutCubic, Spring } from '../motion/ease.ts';
import type { Stage } from './core/stage.ts';
import { PartRig } from './geometry/rig.ts';
import { cornPin, HIDDEN, pinions, putLocal, rosette, type UnitDef, type UnitHost, type UnitState } from './machines/common.ts';
import { CALM_ENTRANCE, ENTRANCES, type Entrance, type EntrancePose, type EntranceSpot } from './machines/entrances.ts';
import { HOME_MACHINES } from './machines/home.ts';
import { KITCHENWARE } from './machines/kitchenware.ts';
import { SHOWPIECES } from './machines/showpieces.ts';
import { SKY_MACHINES } from './machines/sky.ts';
import { TOWN_MACHINES } from './machines/town.ts';
import { signGeometry, signMaterial } from './materials/sign.ts';
import type { UnitKindName, UnitPath, UnitSlot } from './scenes/types.ts';

export type { UnitHost } from './machines/common.ts';

/** Same order as the producers, so a unit's index in the save picks its rig. */
export const UNIT_ORDER: UnitKindName[] = ['pan', 'microwave', 'cart', 'cannon', 'cinema', 'truck', 'factory', 'airship', 'volcano', 'orbital', 'toaster', 'mixer', 'organ', 'train', 'typhoon'];

export const UNIT_DEFS: Record<UnitKindName, UnitDef> = { ...HOME_MACHINES, ...TOWN_MACHINES, ...SKY_MACHINES, ...KITCHENWARE, ...SHOWPIECES };

const pos = new THREE.Vector3();
const quat = new THREE.Quaternion();
const turn = new THREE.Quaternion();
const lean = new THREE.Quaternion();
const euler = new THREE.Euler();
const scale = new THREE.Vector3();
const tangent = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const anchor = new THREE.Vector3();
const delivery = new THREE.Matrix4();

/** Height above a machine's foundation, in model units. Picking, shop
 * spotlights, ambient sounds and upgrades must agree on sloped lots too. */
export function machinePoint(slot: UnitSlot, height: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(slot.x, slot.y, slot.z).addScaledVector(slot.up ?? UP, height * (slot.scale ?? 1));
}
/** A machine goes under once the heap reaches this share of its height. */
const BURY_AT = 0.6;
/** When several are bought at once they arrive one after another. */
const ARRIVAL_STAGGER = 0.05;
/** The change of look at a milestone: a hop, a full turn and a pop, one copy after another. */
const MORPH_SECONDS = 1.05;
const MORPH_STAGGER = 0.07;
/** A poke squashes the machine, springs it up past its height and lets it settle. */
const POKE_STIFFNESS = 300;
/** The work cycle a poke sets off starts this long after, once the squash has wound it up. */
const POKE_FIRE_DELAY = 0.12;
const ray = new THREE.Ray();
const hit = new THREE.Vector3();

/** The track goes down piece by piece in this long. */
const TRACK_SECONDS = 1.7;
/** A train waits at its stop this long after arriving, then pulls away. */
const DEPART_AFTER = 2.6;
const DEPART_SECONDS = 3;

const frame: EntrancePose = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1 };
const spot: EntranceSpot = { x: 0, y: 0, z: 0, mx: 0, my: 0, mz: 0, s: 1 };
const bounds = new THREE.Box3();
const sphere = new THREE.Sphere();
const corner = new THREE.Vector3();
const segment = new THREE.Matrix4();
const shift = new THREE.Matrix4();

export function machineRank(owned: number): number {
  const next = MILESTONES.findIndex((m) => m.at > owned);
  return next < 0 ? MILESTONES.length + Math.floor((owned - MILESTONES.at(-1)!.at) / MILESTONE_STEP) : next;
}

/** The rails of a machine that rides a loop, laid piece by piece when the first one arrives. */
class Track {
  private readonly rig: PartRig;
  private readonly centers: THREE.Vector3[];
  /** -1 not laid, then 0..1 through the laying, starting at piece `start`. */
  lay = -1;
  private start = 0;
  private uploaded = -1;

  /** Starts laying from the piece at this fraction of the way round the loop. */
  begin(fraction: number, animate: boolean): void {
    this.lay = animate ? 0 : 1;
    this.start = Math.floor(fraction * this.centers.length) % this.centers.length;
  }

  constructor(stage: Stage, parent: THREE.Object3D, pieces: THREE.BufferGeometry[]) {
    this.centers = pieces.map((geometry) => {
      if (!geometry.boundingBox) geometry.computeBoundingBox();
      return geometry.boundingBox!.getCenter(new THREE.Vector3());
    });
    this.rig = new PartRig(stage, parent, pieces.map((geometry) => ({ geometry, ink: true, shadow: true })), 1);
    const box = new THREE.Box3();
    for (const geometry of pieces) box.union(geometry.boundingBox!);
    this.rig.setBounds(box.getBoundingSphere(new THREE.Sphere()));
  }

  update(dt: number, calm: boolean): void {
    if (this.lay < 0) {
      this.rig.commit(0);
      this.uploaded = -1;
      return;
    }
    this.lay = calm ? 1 : Math.min(1, this.lay + dt / TRACK_SECONDS);
    if (this.lay === this.uploaded) return;
    this.uploaded = this.lay;
    const count = this.centers.length;
    this.centers.forEach((center, piece) => {
      // Lay both ways from the approach, under the engine and the following cars.
      const around = Math.abs(piece - this.start);
      const order = 2 * Math.min(around, count - around) / count;
      const local = THREE.MathUtils.clamp((this.lay * 1.3 - order) / 0.3, 0, 1);
      const size = local <= 0 ? 0 : easeOutBack(local, 2.2);
      segment.makeTranslation(center.x, center.y, center.z);
      segment.multiply(shift.makeScale(size, size, size));
      segment.multiply(shift.makeTranslation(-center.x, -center.y, -center.z));
      this.rig.setMatrix(0, piece, local <= 0 ? HIDDEN : segment);
    });
    this.rig.commit(1);
  }
}

/** All visible copies of one unit type in one scene, drawn as one part rig. */
export class UnitRig {
  readonly kind: UnitKindName;
  private readonly def: UnitDef;
  /** Where the first vehicle is on its approach, relative to its parking place. */
  private readonly approach = new THREE.Vector3();
  private readonly entrance: Entrance;
  private readonly slots: UnitSlot[];
  private readonly host: UnitHost;
  private readonly rig: PartRig;
  private readonly signs: THREE.InstancedMesh[];
  private readonly tints: THREE.Color[] | undefined;
  private readonly tintedCopies: Int32Array | undefined;
  private readonly states: UnitState[] = [];
  private readonly base = new THREE.Matrix4();
  private readonly height: number;
  private readonly lowest: number;
  private readonly reach: number;
  /** Half the widest extent of any part, for the box the camera tests against. */
  private readonly radius: number;
  /** First of the four medal components. -1 on the storm. */
  private readonly badgePart: number;
  private readonly badgeMount = new THREE.Matrix4();
  private readonly path: UnitPath | null;
  private readonly track: Track | null;
  private travel = 0;
  private tier = 0;
  private rank = 0;
  /** The copy under the pointer, or -1. */
  private hovered = -1;

  /** Builds the machine one part per step, so it can be made in the background. */
  static *create(stage: Stage, parent: THREE.Object3D, kind: UnitKindName, slots: UnitSlot[], host: UnitHost, path: UnitPath | null = null): Generator<void, UnitRig, void> {
    const def = UNIT_DEFS[kind];
    const geometries: THREE.BufferGeometry[] = [];
    for (const make of def.parts) {
      geometries.push(make());
      yield;
    }
    let trackPieces: THREE.BufferGeometry[] | undefined;
    if (path && def.trackSteps) {
      trackPieces = yield* def.trackSteps(path);
      yield;
    }
    return new UnitRig(stage, parent, kind, slots, host, geometries, path, trackPieces);
  }

  constructor(
    stage: Stage,
    parent: THREE.Object3D,
    kind: UnitKindName,
    slots: UnitSlot[],
    host: UnitHost,
    geometries?: THREE.BufferGeometry[],
    path: UnitPath | null = null,
    trackPieces?: THREE.BufferGeometry[],
  ) {
    this.kind = kind;
    this.def = UNIT_DEFS[kind];
    this.entrance = ENTRANCES[kind];
    this.path = path;
    // A machine on a path has one moving slot for every place on the loop.
    this.slots = path ? Array.from({ length: path.capacity }, () => ({ x: 0, y: 0, z: 0, rotation: 0, scale: path.scale, up: new THREE.Vector3(0, 1, 0) })) : slots;
    this.host = host;
    const shadowParts = this.def.shadowParts ?? this.def.parts.length;
    const inkParts = this.def.inkParts ?? 1;
    let height = 0;
    let lowest = 0;
    let reach = 0;
    let radius = 0;
    const parts = this.def.parts.map((make, index) => {
      const geometry = geometries?.[index] ?? make();
      geometry.computeBoundingBox();
      const box = geometry.boundingBox!;
      height = Math.max(height, box.max.y);
      lowest = Math.min(lowest, box.min.y);
      radius = Math.max(radius, box.max.length(), box.min.length());
      if (index === 0) reach = Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z);
      return { geometry, ink: index < inkParts, shadow: index < shadowParts };
    });
    this.badgePart = this.def.badge ? parts.length : -1;
    if (this.def.badge) {
      for (const geometry of [cornPin(), rosette(false), pinions(), rosette(true)]) parts.push({ geometry, ink: true, shadow: false });
    }
    this.height = height;
    this.lowest = lowest;
    this.reach = Math.max(this.def.reach ?? 0, reach);
    this.radius = radius;
    this.rig = new PartRig(stage, parent, parts, this.slots.length);
    const builtTrack = trackPieces ?? (path && this.def.track ? this.def.track(path) : null);
    this.track = builtTrack ? new Track(stage, parent, builtTrack) : null;
    this.signs = (this.def.signs ?? []).map((sign) => {
      const mesh = new THREE.InstancedMesh(
        signGeometry(sign.width, sign.height, sign.matrix, sign.part ?? 0),
        signMaterial(sign.text, { aspect: sign.width / sign.height, ...sign.style }, this.rig.texture),
        this.slots.length,
      );
      mesh.frustumCulled = false;
      mesh.count = 0;
      parent.add(mesh);
      return mesh;
    });
    this.tints = this.def.tints?.map((tint) => new THREE.Color(tint));
    if (this.tints) {
      this.tintedCopies = Int32Array.from(this.slots, (_slot, index) => index);
      for (let index = 0; index < this.slots.length; index += 1) {
        this.rig.setColor(index, this.tints[index % this.tints.length]!);
      }
    }
    if (path) this.followPath(0);
  }

  get visible(): number {
    return this.states.length;
  }

  /** The top and bottom of every machine on show, for framing the camera. */
  collectPoints(out: THREE.Vector3[]): void {
    this.states.forEach((st, index) => {
      if (st.sunk >= 1) return;
      const slot = this.slots[index]!;
      const s = slot.scale ?? 1;
      const reach = this.reach * s;
      // Its full width counts too, or a machine at the edge of the picture gets cut in half.
      for (const [dx, dz] of [[reach, 0], [-reach, 0], [0, reach], [0, -reach]] as const) {
        const offset = anchor.set(dx, 0, dz);
        if (slot.up) offset.applyQuaternion(lean.setFromUnitVectors(UP, slot.up));
        out.push(machinePoint(slot, this.height, new THREE.Vector3()).add(offset), machinePoint(slot, this.lowest, new THREE.Vector3()).add(offset));
      }
    });
  }

  /** Where the first copy stands and how big it is, for close inspection. */
  firstCopy() {
    const slot = this.slots[0];
    if (!slot) return null;
    const s = slot.scale ?? 1;
    if (this.host.heightAt(slot.x, slot.z) > slot.y + this.height * s * BURY_AT) return null;
    return {
      kind: this.kind,
      approach: this.approach,
      center: machinePoint(slot, (this.height + this.lowest) / 2, new THREE.Vector3()),
      size: Math.max(this.height - this.lowest, this.reach * 2) * s,
      rotation: slot.rotation ?? 0,
    };
  }

  /** Where a copy stands (the last place, past the end), at half its height. */
  slotPoint(copy: number, out: THREE.Vector3): THREE.Vector3 | null {
    const slot = this.slots[Math.min(copy, this.slots.length - 1)];
    if (!slot) return null;
    return machinePoint(slot, (this.height + this.lowest) / 2, out);
  }

  /** Machines of this kind on show, for sparkles and the like. */
  positions(): THREE.Vector3[] {
    return this.states.map((_st, index) => {
      const slot = this.slots[index]!;
      return machinePoint(slot, this.height * 0.7, new THREE.Vector3());
    });
  }

  /** Has every machine fall into place again, one after another, on arrival in a scene. */
  dropIn(startDelay: number): void {
    this.states.forEach((st, index) => {
      st.age = -startDelay - index * 0.07;
      st.enter = 0;
      st.beat = 0;
    });
  }

  /** Nobody can read a machine's sign once its whole scene is shrinking away. */
  hideSigns(): void {
    for (const sign of this.signs) sign.visible = false;
  }

  /** Leaves one copy on show, so it can be inspected without its neighbors in the way. */
  keepOnlyFirst(): void {
    if (!__QA__) return;
    this.states.length = Math.min(this.states.length, 1);
    const show = new Set<THREE.Object3D>([...this.rig.all, ...this.signs]);
    for (const child of this.rig.body.parent!.children) {
      if (!show.has(child)) child.visible = false;
    }
  }

  /** Surface frame for the inspection camera, including the curved ground on Earth. */
  inspectionFrame() {
    const slot = this.slots[0]!;
    const up = slot.up ?? UP;
    const center = new THREE.Vector3(slot.x, slot.y, slot.z);
    center.addScaledVector(up, ((this.height + this.lowest) / 2) * (slot.scale ?? 1));
    const rotation = slot.rotation ?? 0;
    // Allow for parts raised by their pose and the oven door swinging towards the camera.
    let rise = 0;
    if (this.def === UNIT_DEFS.organ) rise = 0.54;
    if (this.def === UNIT_DEFS.mixer) rise = 0.7;
    if (this.def === UNIT_DEFS.cannon) rise = 0.42;
    if (this.def === UNIT_DEFS.toaster) rise = 1.05;
    center.addScaledVector(up, rise * 0.5 * (slot.scale ?? 1));
    const size = Math.max(this.height - this.lowest + rise, this.reach * (this.def === UNIT_DEFS.microwave ? 2.85 : 1.62)) * (slot.scale ?? 1);
    return { center, rotation, size, up };
  }

  hide(): void {
    this.rig.commit(0);
    for (const sign of this.signs) sign.count = 0;
    this.states.length = 0;
    if (this.track) this.track.lay = -1;
  }

  sync(owned: number, animate: boolean, delay = 0): void {
    const count = Math.min(owned, this.slots.length);
    const rank = machineRank(owned);
    // Crossing a milestone: every copy already standing changes its look, one after another.
    if (rank !== this.rank) {
      this.states.forEach((st, index) => {
        st.rank = rank;
        st.morph = animate && rank > this.rank ? -delay - index * MORPH_STAGGER : 1;
      });
      const plate = this.rig.materials.body.uniforms.uPlate!.value as THREE.Vector4;
      if (rank >= 5) plate.set(1, 0.57, 0.12, 0.9);
      else if (rank >= 4) plate.set(1, 0.51, 0.34, 0.66);
      else if (rank >= 3) plate.set(0.72, 0.84, 1, 0.54);
      else plate.set(0.88, 0.32, 0.135, rank > 0 ? 0.34 : 0);
    }
    this.rank = rank;
    this.tier = rank >= 5 ? 3 : rank >= 3 ? 2 : rank >= 2 ? 1 : 0;
    if (!this.states.length) this.approach.set(0, 0, 0);
    let queued = 0;
    while (this.states.length < count) {
      const period = this.def.interval[1];
      this.states.push({
        age: animate ? -delay - queued * ARRIVAL_STAGGER : 10,
        enter: animate ? 0 : 1,
        beat: animate ? 0 : Number.POSITIVE_INFINITY,
        enterX: 0,
        timer: this.host.rng.range(0.3, period),
        sinceShot: Infinity,
        period,
        hop: new Spring(0, 260, 11),
        shake: 0,
        kick: 0,
        spin: this.host.rng.range(0, 6),
        lidSpin: 0,
        sunk: -1,
        rank,
        morph: 1,
        travel: 0,
        poke: new Spring(0, POKE_STIFFNESS, 9),
        hover: 0,
      });
      queued += 1;
    }
    this.states.length = Math.min(this.states.length, count);
    if (this.track) {
      if (count === 0) this.track.lay = -1;
      else if (this.track.lay < 0) {
        const { length, scale } = this.path!;
        this.entrance.pose(0, frame, 0);
        const start = this.travel + frame.x * scale;
        this.track.begin(THREE.MathUtils.euclideanModulo(start, length) / length, animate);
      }
    }
  }

  /** Moves every slot of a path machine to its place along the loop, the first copy in front. */
  private followPath(dt: number): void {
    const path = this.path!;
    const leader = this.states[0];
    // Pulls away once the first one has arrived and had its moment, then keeps going.
    const going = leader ? THREE.MathUtils.smoothstep(leader.age, DEPART_AFTER, DEPART_AFTER + DEPART_SECONDS) : 0;
    this.travel += dt * path.speed * going;
    this.slots.forEach((slot, index) => this.placeOnPath(slot, this.travel - index * path.spacing));
  }

  private placeOnPath(slot: UnitSlot, distance: number): void {
    this.path!.sample(distance, pos, tangent, slot.up!);
    slot.x = pos.x;
    slot.y = pos.y;
    slot.z = pos.z;
    // The machine's own +X runs along the loop.
    slot.rotation = Math.atan2(-tangent.z, tangent.x);
  }

  /**
   * The copy a ray (in the scene's own space) passes through first, judged by a ball round each
   * standing copy, and how far along the ray it is.
   */
  pick(sceneRay: THREE.Ray): { copy: number; distance: number } | null {
    let best: { copy: number; distance: number } | null = null;
    this.states.forEach((st, copy) => {
      if (st.age < 0 || st.sunk >= 1) return;
      const slot = this.slots[copy]!;
      const s = slot.scale ?? 1;
      const center = machinePoint(slot, (this.height + this.lowest) / 2, hit);
      const radius = Math.max(this.height * 0.5, this.radius) * s * 0.85;
      ray.copy(sceneRay);
      if (ray.distanceSqToPoint(center) > radius * radius) return;
      const distance = ray.origin.distanceTo(center);
      if (!best || distance < best.distance) best = { copy, distance };
    });
    return best;
  }

  /** The player poked this copy: it squashes, springs back and does one more work cycle. */
  poke(copy: number): void {
    const st = this.states[copy];
    if (!st) return;
    st.poke.kick(-Math.sqrt(POKE_STIFFNESS));
    if (st.enter >= 1) st.timer = Math.min(st.timer, POKE_FIRE_DELAY);
  }

  setHover(copy: number): void {
    this.hovered = copy;
  }

  update(dt: number, time: number, tempo: number): void {
    const def = this.def;
    const rig = this.rig;
    if (this.path) this.followPath(dt);
    const speed = 1 + Math.min(5, this.rank) * 0.21;
    const calm = this.host.calm;
    const entrance = calm ? CALM_ENTRANCE : this.entrance;
    const followHover = 1 - Math.exp(-dt * 14);
    let shown = 0;
    let through = -1;
    const put = (part: number, matrix: THREE.Matrix4): void => {
      rig.setMatrix(shown, part, matrix);
      if (matrix !== HIDDEN && part > through) through = part;
      // The chassis can move within the slot (truck, airship, station). The train uses
      // part 0 for the engine and part 1 for each wagon.
      if (part === 0 && this.badgePart >= 0 && this.rank >= 1) this.badgeMount.copy(matrix === HIDDEN ? this.base : matrix);
    };
    const tints = this.tints;
    const tintedCopies = this.tintedCopies;
    let colorsChanged = false;
    bounds.makeEmpty();
    let glow = 0;
    let glowCopy = -1;
    this.states.forEach((st, index) => {
      st.age += dt;
      const slot = this.slots[index]!;
      const s = slot.scale ?? 1;
      if (st.age < 0) return;
      const entering = st.age < entrance.seconds;
      // In calm mode only the chassis settles. Keep all articulated parts in their
      // working poses instead of cutting a normal toss or unfold short at 250 ms.
      st.enter = calm ? 1 : Math.min(1, st.age / entrance.seconds);
      frame.x = frame.y = frame.z = frame.rx = frame.ry = frame.rz = 0;
      frame.sx = frame.sy = frame.sz = 1;
      if (entering) entrance.pose(st.age, frame, index);
      st.enterX = frame.x;
      if (this.path) {
        st.travel = (this.travel - index * this.path.spacing) / s + frame.x;
        // A path entrance is distance along the rail, never a straight line tangent
        // to it. The shot follows the same curved approach as the wheel axles.
        if (frame.x !== 0) {
          const centre = (this.height + this.lowest) / 2;
          if (!index) machinePoint(slot, centre, this.approach).negate();
          this.placeOnPath(slot, st.travel * s);
          if (!index) this.approach.add(machinePoint(slot, centre, anchor));
          frame.x = 0;
        } else if (!index) this.approach.set(0, 0, 0);
      }
      // Half-buried machines leave odd scraps poking out, so the heap swallows them whole.
      const height = this.height * s;
      const line = slot.y + height * BURY_AT;
      const surface = this.host.heightAt(slot.x, slot.z);
      const under = surface > line || (st.sunk > 0.5 && surface > line - height * 0.08);
      st.sunk = st.sunk < 0 ? (under ? 1 : 0) : THREE.MathUtils.clamp(st.sunk + (under ? dt : -dt) * 2.4, 0, 1);
      if (st.sunk >= 1) return;
      st.timer -= dt * tempo * speed;
      st.spin += dt * (2.2 + tempo) * speed;
      if (!this.path && def.wagonMuzzle) st.travel += dt * speed * 0.92; // Running on rollers in the photo studio.
      const rotation = slot.rotation ?? 0;
      // A poke or frenzy can request the next cycle while a second cup is still on
      // its way. Finish the pose before rearming. This never gates production income.
      const finished = !def.release || st.sinceShot >= def.release[def.release.length - 1]!.after + 0.09;
      const firing = st.timer <= 0 && !entering && finished;
      if (firing) {
        st.period = this.host.rng.range(def.interval[0], def.interval[1]);
        st.timer = st.period;
        st.shake = 1;
        st.hop.kick(1.9);
      }
      st.shake = Math.max(0, st.shake - dt * 3.2);
      st.kick = Math.max(0, st.kick - dt * 1.55);
      const hop = st.hop.update(dt);
      const c = Math.cos(rotation);
      const sn = Math.sin(rotation);
      if (slot.up) lean.setFromUnitVectors(UP, slot.up);
      if (st.beat < entrance.beats.length && st.age >= entrance.beats[st.beat]!.at) {
        const [mx, my, mz] = index > 0 && def.wagonMuzzle ? def.wagonMuzzle : def.muzzle;
        anchor.set(mx * c + mz * sn, my, -mx * sn + mz * c).multiplyScalar(s);
        if (slot.up) anchor.applyQuaternion(lean);
        spot.x = slot.x;
        spot.y = slot.y;
        spot.z = slot.z;
        spot.mx = slot.x + anchor.x;
        spot.my = slot.y + anchor.y;
        spot.mz = slot.z + anchor.z;
        spot.s = s;
        while (st.beat < entrance.beats.length && st.age >= entrance.beats[st.beat]!.at) {
          entrance.beats[st.beat]!.run(this.host, spot, st);
          st.beat += 1;
        }
      }
      if (st.morph < 1) {
        const before = st.morph;
        st.morph = Math.min(1, st.morph + dt / MORPH_SECONDS);
        // The moment it starts: a burst of sparkles where it stands.
        if (before <= 0 && st.morph > 0) {
          machinePoint(slot, this.height * 0.75, anchor);
          this.host.sparkle(anchor.x, anchor.y, anchor.z, 0.7 * s);
        }
        const m = Math.max(0, st.morph);
        if (!calm && m > 0 && m < 1) {
          const bump = Math.sin(m * Math.PI);
          frame.y += bump * 0.5;
          frame.ry += easeOutCubic(m) * Math.PI * 2;
          const pop = 1 + 0.16 * bump;
          frame.sx *= pop;
          frame.sy *= 1 + 0.22 * bump;
          frame.sz *= pop;
        }
      }
      // A poke: squashed down first, stretched up past its height, then a few settling wobbles.
      // The pointer resting on a machine lifts it a touch, ready to be poked.
      const poke = st.poke.update(dt) * (calm ? 0.5 : 1);
      st.hover += ((index === this.hovered ? 1 : 0) - st.hover) * followHover;
      if (st.hover > glow) {
        glow = st.hover;
        glowCopy = shown;
      }
      frame.y += st.hover * 0.06;
      frame.sy *= 1 + poke * 0.16 + st.hover * 0.035;
      frame.sx *= 1 - poke * 0.08 + st.hover * 0.02;
      frame.sz *= 1 - poke * 0.08 + st.hover * 0.02;
      const jitter = st.shake * 0.018 * s;
      pos.set((frame.x * c + frame.z * sn) * s, (frame.y + Math.max(0, hop) * 0.06) * s - st.sunk * st.sunk * height * 0.85, (-frame.x * sn + frame.z * c) * s);
      if (slot.up) pos.applyQuaternion(lean);
      if (index === 0 && !this.path) this.approach.copy(pos);
      pos.x += slot.x + Math.sin(time * 61 + index) * jitter;
      pos.y += slot.y;
      pos.z += slot.z + Math.cos(time * 53 + index) * jitter;
      const squash = 1 - hop * 0.05;
      quat.setFromEuler(euler.set(0, rotation, 0));
      // On curved ground the machine leans with the surface.
      if (slot.up) quat.premultiply(lean);
      quat.multiply(turn.setFromEuler(euler.set(frame.rx, frame.ry, frame.rz)));
      const shrink = s * (1 - st.sunk * 0.3);
      const wide = shrink * (1 + (1 - squash) * 0.5);
      scale.set(wide * frame.sx, shrink * squash * frame.sy, wide * frame.sz);
      this.base.compose(pos, quat, scale);
      const beforeShot = firing ? -1 : st.sinceShot;
      st.sinceShot = firing ? 0 : st.sinceShot + dt;
      if (firing) {
        // Follow this frame's actual lean, recoil, squash and upgrade turn.
        const outlet = index > 0 && def.wagonMuzzle ? def.wagonMuzzle : def.muzzle;
        const { x, y, z } = anchor.fromArray(outlet).applyMatrix4(this.base);
        def.fire?.(st, this.host, x, y, z, s, index);
        if (!def.release) this.host.launch(x, y, z);
      }
      def.pose(st, time, index, this.tier, this.base, put);
      if (def.release && beforeShot < def.release[def.release.length - 1]!.after) {
        for (const beat of def.release) {
          if (beat.after <= beforeShot || st.sinceShot < beat.after) continue;
          const source = beat.part === undefined ? this.base : rig.getMatrix(shown, beat.part, delivery);
          const { x, y, z } = anchor.fromArray(beat.at).applyMatrix4(source);
          this.host.launch(x, y, z);
        }
      }
      if (this.badgePart >= 0) this.poseBadge(st, put);
      // Only the draw index is compacted. Motion, wear, picking and machine colors follow the slot.
      if (tints && tintedCopies && tintedCopies[shown] !== index) {
        rig.setColor(shown, tints[index % tints.length]!);
        tintedCopies[shown] = index;
        colorsChanged = true;
      }
      // Generous on purpose: lids fly and doors swing a little outside the model's own box.
      const r = this.radius * s * Math.max(1, frame.sx, frame.sy, frame.sz) * 1.35;
      bounds.expandByPoint(corner.copy(pos).addScalar(r)).expandByPoint(corner.copy(pos).addScalar(-r));
      shown += 1;
    });
    if (colorsChanged) rig.body.instanceColor!.needsUpdate = true;
    rig.trimAfter(through);
    rig.commit(shown);
    rig.setHover(glowCopy, glow > 0.01 ? glow : 0);
    rig.setBounds(shown > 0 ? bounds.getBoundingSphere(sphere) : null);
    for (const sign of this.signs) {
      sign.count = shown;
      sign.frustumCulled = shown > 0;
      if (shown > 0) (sign.boundingSphere ??= new THREE.Sphere()).copy(sphere);
    }
    this.track?.update(dt, calm);
  }

  /** The pin gets a spring of its own. The wings unfold a beat later. */
  private poseBadge(st: UnitState, put: (part: number, matrix: THREE.Matrix4) => void): void {
    if (!this.rank) return; // The trimmed index range excludes every badge.
    const badge = this.def.badge!;
    const medal = this.rank < 3 ? 0 : this.rank < 5 ? 1 : 3;
    const grow = st.morph >= 1 ? 1 : easeOutBack(THREE.MathUtils.clamp(st.morph * 1.6 - 0.25, 0, 1), 2.4);
    const [x, y, z] = badge.at;
    for (let i = 0; i < 4; i++) {
      const part = this.badgePart + i;
      const wings = i === 2 && this.rank >= 4;
      if ((i !== medal && !wings) || grow <= 0) put(part, HIDDEN);
      else {
        const radius = badge.size * grow;
        const spread = wings && st.morph < 1 ? easeOutBack(THREE.MathUtils.clamp(st.morph * 2.4 - 1.2, 0, 1)) : 1;
        putLocal(this.badgeMount, put, part, x, y, z, badge.rx ?? 0, badge.ry ?? 0, 0, radius * spread, radius, radius);
      }
    }
  }
}
