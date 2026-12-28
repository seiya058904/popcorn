import * as THREE from 'three';
import { FLAVORS, PLAIN_FLAVOR, taste, type FlavorDef, type FlavorEffect, type Recipe } from '../../content/flavors.ts';
import { clamp01, easeInOutCubic, easeOutCubic, lerp } from '../../motion/ease.ts';
import type { Rng } from '../../motion/rng.ts';
import type { Stage } from '../core/stage.ts';
import { SpriteKind, type Sprites } from '../fx/sprites.ts';
import { crest } from '../geometry/insignia.ts';
import { addToy, at, Kit, P, Pattern } from '../geometry/kit.ts';
import { popcornUniforms as U } from '../materials/popcorn.ts';

const EFFECT_CODE: Record<FlavorEffect, number> = { none: 0, salt: 1, rainbow: 2, stars: 3, gold: 4, mystery: 5 };

const ENTER = 0.26;
const SHAKE = 0.5;
const LEAVE = 0.24;
const SPREAD_SECONDS = 1.05;

function bottleGeometry(): THREE.BufferGeometry {
  const kit = new Kit();
  kit.add(
    P.lathe(
      [
        [0, 0],
        [0.3, 0],
        [0.33, 0.06],
        [0.33, 0.56],
        [0.17, 0.74],
        [0.17, 0.86],
        [0, 0.86],
      ],
      28,
      0.05,
    ),
    { color: '#ffffff', gloss: 0.79, coat: 0.48, pattern: Pattern.Enamel },
  );
  const brass = { color: '#f4af48', gloss: 0.81, metal: 0.79, wear: 0.18, fixedColor: true };
  const cream = { color: '#fff5d9', gloss: 0.78, fixedColor: true };
  for (const y of [0.095, 0.525]) {
    kit.add(P.puck(0.336, 0.336, 0.026, 28), { ...brass, matrix: at(0, y, 0) });
    kit.add(P.puck(0.334, 0.334, 0.019, 28), { ...cream, matrix: at(0, y + (0.3 - y) * 0.132, 0) });
  }
  // Printed scallops and the same fluted cap used on the pantry jars.
  for (let i = 0; i < 18; i++) {
    const a = i * Math.PI / 9;
    kit.add(P.sphere(0.035, 6, 4), { ...cream, matrix: at(Math.sin(a) * 0.308, 0.474, Math.cos(a) * 0.308) });
    kit.add(P.slab(0.022, 0.116, 0.023), { ...brass, matrix: at(Math.sin(a) * 0.197, 0.907, Math.cos(a) * 0.197, [0, a, 0]) });
  }
  crest(kit, at(0, 0.297, 0.32, [0, 0, 0], 0.158));
  kit.add(P.puck(0.202, 0.196, 0.16, 24, 0.024), { ...brass, matrix: at(0, 0.84, 0) });
  kit.add(P.puck(0.163, 0.175, 0.019, 24), { ...cream, matrix: at(0, 0.994, 0) });
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    kit.add(P.sphere(0.022, 6, 5), { color: '#2a2933', fixedColor: true, outline: 0, matrix: at(Math.cos(a) * 0.102, 1.0, Math.sin(a) * 0.102) });
  }
  return kit.build();
}

function incoming(def: FlavorDef): void {
  U.uCreamB.value.set(def.cream);
  U.uShadeB.value.set(def.shade);
  U.uDeepB.value.set(def.deep);
  U.uHullB.value.set(def.hull);
  U.uSheenB.value = def.sheen;
  U.uEffect.value.y = EFFECT_CODE[def.effect];
  U.uRecipe.value.y = def.id;
}

export function applyFlavorInstant(flavor: FlavorDef, other?: FlavorDef): void {
  U.uPopCream.value.set(flavor.cream);
  U.uPopShade.value.set(flavor.shade);
  U.uPopDeep.value.set(flavor.deep);
  U.uPopHull.value.set(flavor.hull);
  U.uPopSheen.value = flavor.sheen;
  U.uEffect.value.x = EFFECT_CODE[flavor.effect];
  U.uRecipe.value.x = flavor.id;
  U.uPair.value = !!other;
  incoming(other ?? flavor);
  U.uWave.value.z = -1;
}

const flavorOf = (owned: number): FlavorDef => (owned <= 0 ? PLAIN_FLAVOR : FLAVORS[Math.min(owned, FLAVORS.length) - 1]!);

/** Seasoning bottle flies in, shakes over the heap, and the new color spreads from the landing point. */
export class FlavorShow {
  private readonly bottle: THREE.Group;
  private readonly tint: THREE.Mesh[];
  private readonly sprites: Sprites;
  private readonly rng: Rng;
  private readonly spreadRadius: number;
  private readonly home = new THREE.Vector3();
  private readonly color = new THREE.Color();
  private readonly dust = new THREE.Color();
  private readonly queue: number[] = [];
  private t = -1;
  private spreadT = -1;
  private sprinkleTimer = 0;
  private center = new THREE.Vector2();
  private readonly k: number;

  constructor(stage: Stage, parent: THREE.Object3D, sprites: Sprites, rng: Rng, spreadRadius: number, k: number) {
    this.k = k * THREE.MathUtils.clamp(spreadRadius / k * 0.102, 1.25, 1.86);
    this.sprites = sprites;
    this.rng = rng;
    this.spreadRadius = spreadRadius;
    this.bottle = addToy(stage, parent, bottleGeometry());
    this.bottle.visible = false;
    this.bottle.scale.setScalar(this.k);
    this.tint = this.bottle.children as THREE.Mesh[];
  }

  hide(): void {
    this.bottle.visible = false;
  }

  get busy(): boolean {
    return this.t >= 0 || this.spreadT >= 0;
  }

  /** Plays the show for one purchased flavor; rapid purchases queue up. */
  play(flavor: number): void {
    this.queue.push(flavor);
    if (this.t < 0 && this.spreadT < 0) this.startNext();
  }

  /** Revisit an album entry immediately, superseding any bottles still in flight. */
  season(pick: Recipe, calm: boolean): void {
    if (!pick.length) return;
    if (calm) return this.sync(0, pick);
    this.stop();
    if (pick.length === 2) applyFlavorInstant(taste(pick[0]));
    this.start(taste(pick.at(-1)!), pick.length === 2);
  }

  private startNext(): void {
    const next = this.queue.shift();
    if (next !== undefined) this.start(taste(next), false);
  }

  private start(def: FlavorDef, pair: boolean): void {
    this.t = 0;
    this.color.set(def.bottle);
    this.dust.set(def.shade).lerp(new THREE.Color(1, 1, 1), 0.15);
    incoming(def);
    U.uPair.value = pair;
    // Before the first sprinkle, keep the second coating below the surface.
    if (pair) U.uWave.value.set(-this.spreadRadius * 2, 0, 0);
    this.bottle.visible = true;
    const geometry = this.tint[0]!.geometry;
    const colors = geometry.getAttribute('color') as THREE.BufferAttribute;
    const tint = geometry.getAttribute('aTint');
    for (let i = 0; i < colors.count; i++) {
      if (tint.getX(i)) colors.setXYZ(i, this.color.r, this.color.g, this.color.b);
    }
    colors.needsUpdate = true;
  }

  update(dt: number, targetX: number, targetY: number, targetZ: number): void {
    if (this.t >= 0) this.updateBottle(dt, targetX, targetY, targetZ);
    if (this.spreadT >= 0) {
      this.spreadT += dt;
      const u = clamp01(this.spreadT / SPREAD_SECONDS);
      U.uWave.value.set(this.center.x, this.center.y, lerp(0, this.spreadRadius, easeInOutCubic(u)));
      if (u >= 1) {
        this.spreadT = -1;
        if (!U.uPair.value) {
          U.uPopCream.value.copy(U.uCreamB.value);
          U.uPopShade.value.copy(U.uShadeB.value);
          U.uPopDeep.value.copy(U.uDeepB.value);
          U.uPopHull.value.copy(U.uHullB.value);
          U.uPopSheen.value = U.uSheenB.value;
          U.uEffect.value.x = U.uEffect.value.y;
          U.uRecipe.value.x = U.uRecipe.value.y;
        }
        U.uWave.value.z = -1;
        if (this.t < 0) this.startNext();
      }
    }
  }

  private updateBottle(dt: number, x: number, y: number, z: number): void {
    this.t += dt;
    const t = this.t;
    // Off to the side and low enough to stay clear of the counter at the top of the screen.
    const k = this.k;
    const hover = this.home.set(x + 1.25 * k, y + 0.85 * k, z + 0.5 * k);
    const b = this.bottle;
    if (t < ENTER) {
      const u = easeOutCubic(t / ENTER);
      b.position.set(lerp(hover.x + 3.4 * k, hover.x, u), lerp(hover.y + 2.6 * k, hover.y, u), hover.z);
      b.rotation.set(0, 0, lerp(-1.2, Math.PI * 0.82, u));
    } else if (t < ENTER + SHAKE) {
      const phase = (t - ENTER) / SHAKE;
      b.position.copy(hover);
      b.position.y += Math.sin(phase * Math.PI * 7) * 0.12 * k;
      b.rotation.set(0, 0, Math.PI * 0.82 + Math.sin(phase * Math.PI * 7) * 0.14);
      this.sprinkle(dt, hover);
      if (this.spreadT < 0 && phase > 0.12) {
        this.spreadT = 0;
        this.center.set(x, z);
      }
    } else if (t < ENTER + SHAKE + LEAVE) {
      const u = (t - ENTER - SHAKE) / LEAVE;
      const e = u * u;
      b.position.set(lerp(hover.x, hover.x - 3.6 * k, e), lerp(hover.y, hover.y + 3 * k, e), hover.z);
      b.rotation.set(0, 0, lerp(Math.PI * 0.82, Math.PI * 1.5, e));
    } else {
      b.visible = false;
      this.t = -1;
      if (this.spreadT < 0) this.startNext();
    }
  }

  private sprinkle(dt: number, from: THREE.Vector3): void {
    this.sprinkleTimer -= dt;
    while (this.sprinkleTimer <= 0) {
      this.sprinkleTimer += 0.012;
      const r = this.rng;
      const k = this.k;
      this.sprites.spawn({
        x: from.x + (r.range(-0.09, 0.09) - Math.sin(this.bottle.rotation.z)) * k,
        y: this.bottle.position.y + Math.cos(this.bottle.rotation.z) * k,
        z: from.z + r.range(-0.12, 0.12) * k,
        vx: r.range(-0.7, 0.7) * k,
        vy: r.range(-2.2, -1) * k,
        vz: r.range(-0.7, 0.7) * k,
        gravity: 9 * k,
        sizeStart: r.range(0.018, 0.034) * k,
        sizeEnd: 0.012 * k,
        life: r.range(0.26, 0.42),
        color: this.dust,
        alpha: 1,
        kind: SpriteKind.Drop,
      });
    }
  }

  private stop(): void {
    this.queue.length = 0;
    this.t = this.spreadT = -1;
    this.sprinkleTimer = 0;
    this.bottle.visible = false;
    U.uWave.value.z = -1;
  }

  /** Instantly matches a loaded save and any unlocked cosmetic overrides. */
  sync(flavors: number, pick: Recipe = []): void {
    this.stop();
    applyFlavorInstant(pick.length ? taste(pick[0]) : flavorOf(flavors), pick.length === 2 ? taste(pick[1]) : undefined);
  }
}
