import type { UnitKindName } from '../scenes/types.ts';

/** A view of the first lot in the room where a machine unlocks. Measured in
 * machine widths, so changing its scale doesn't undo the composition. */
interface Shot {
  room: number;
  yaw: number;
  elevation: number;
  distance: number;
  /** Raise the subject's centre to include the business end of the tool. */
  lift: number;
  /** A shorter lens lets the camera stand in front of an intervening prop. */
  dolly?: number;
  track?: boolean;
}

// The first pan doesn't interrupt the player's first few clicks.
export const ARRIVAL_SHOTS: Partial<Record<UnitKindName, Shot>> = {
  toaster:   { room: 0, yaw: 0.33, elevation: 0.25, distance: 2.91, lift: 0.066 },
  microwave: { room: 0, yaw: 0.25, elevation: 0.18, distance: 2.67, lift: 0.031 },
  cart:      { room: 1, yaw: 0.25, elevation: 0.25, distance: 2.96, lift: 0.014, track: true },
  mixer:     { room: 1, yaw: 0.08, elevation: 0.29, distance: 3.94, lift: 0.239, dolly: 0.49 },
  cannon:    { room: 1, yaw: -0.39, elevation: 0.41, distance: 3.38, lift: 0.087, dolly: 0.78 },
  cinema:    { room: 2, yaw: -0.11, elevation: 0.32, distance: 3.02, lift: 0.024, dolly: 0.74 },
  organ:     { room: 2, yaw: -0.34, elevation: 0.35, distance: 3.92, lift: 0.08, dolly: 0.73 },
  truck:     { room: 2, yaw: 0.28, elevation: 0.41, distance: 2.81, lift: 0.032, dolly: 0.54, track: true },
  factory:   { room: 3, yaw: 0.48, elevation: 0.44, distance: 2.96, lift: 0.042, dolly: 0.68 },
  train:     { room: 3, yaw: 0.51, elevation: 0.35, distance: 2.47, lift: 0.024, dolly: 0.71, track: true },
  airship:   { room: 3, yaw: 0.56, elevation: 0.19, distance: 2.25, lift: 0, track: true },
  volcano:   { room: 4, yaw: -1.27, elevation: 0.91, distance: 3.08, lift: 0.04 },
  typhoon:   { room: 4, yaw: -0.24, elevation: 0.8, distance: 3.06, lift: 0.028 },
  orbital:   { room: 4, yaw: 0.17, elevation: 0.21, distance: 2.09, lift: 0.038, track: true },
};
