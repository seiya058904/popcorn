const OPENING = 0.24;
const DISSOLVE = 0.48;
const COUNTDOWN = 3;
const FEATURE = COUNTDOWN + DISSOLVE * 2;

/** The film leader is a one-off timed event. Holding a save at any fill level must
 * never hold the room in an endless three-second countdown. */
export class Programme {
  private age = 0;
  show = 0;
  seconds = 0;
  night = 0;

  update(progress: number, dt: number, instant: boolean, calm: boolean): void {
    if (progress < OPENING) this.age = 0;
    else if (instant || calm || progress >= 0.62) this.age = FEATURE;
    else this.age = Math.min(FEATURE, this.age + dt);
    this.show = this.age < DISSOLVE ? this.age / DISSOLVE :
      this.age >= FEATURE ? 2 : 1 + Math.max(0, (this.age - DISSOLVE - COUNTDOWN) / DISSOLVE);
    this.seconds = Math.max(0, Math.min(2.999, this.age - DISSOLVE));
    const u = Math.max(0, Math.min(1, (progress - 0.38) / 0.39));
    this.night = u * u * (3 - 2 * u);
  }
}
