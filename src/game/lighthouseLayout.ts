export interface SpiralRailSegment {
  step: number;
  t: number;
  angleDeg: number;
  y: number;
  innerPostRadius: number;
  outerRailRadius: number;
}

export const CELLAR_ANNEX_BOUNDS = {
  // StoreRoom local space: west wall sits at x = -W/2 = -3.0, WALL_T = 0.3.
  // Annex extends further west (-7.4 .. -3.3) with shared threshold across doorway.
  doorwayZHalf: 0.72,
  doorwayHeight: 2.15,
  annexW: 4.1,
  annexD: 4.4,
  annexCenterX: -5.35, // -(W/2 + WALL_T + annexW/2) = -(3.0 + 0.3 + 2.05) = -5.35
  annexCenterZ: 0.0,
} as const;

/** The door that was walled up, in the west wall of the annex; z is in store room space. */
export const HIDDEN_DOOR = { z: 0.17, half: 0.72, height: 2.5 } as const;

export function buildSpiralRailSegments(
  stairR: number,
  rIn: number,
  pitch: number,
  turns: number,
  stairStartDeg: number,
  stepsPerTurn: number,
): SpiralRailSegment[] {
  const total = 360 * turns;
  const dt = 360 / stepsPerTurn;
  const segments: SpiralRailSegment[] = [];
  const innerPostRadius = stairR + 0.025;
  const outerRailRadius = rIn - 0.065;

  let step = 0;
  for (let t = 0; t <= total + 0.001; t += dt) {
    segments.push({
      step,
      t: Math.min(t, total),
      angleDeg: stairStartDeg - Math.min(t, total),
      y: (pitch * Math.min(t, total)) / 360.0,
      innerPostRadius,
      outerRailRadius,
    });
    step += 1;
  }
  return segments;
}

/**
 * Checks whether a point in Lighthouse local coordinates sits inside the
 * underground stairwell, oil store, or expanded cistern/provision vault.
 */
export function isPointInUndergroundVault(
  x: number,
  y: number,
  z: number,
  storeFloorY: number,
): boolean {
  if (y >= -0.5 || y < storeFloorY - 1.2) return false;
  const inStairwell = x > 3.2 && x < 5.4 && z > -5.5 && z < -0.4;
  // StoreRoom + West Cistern Annex span x in [-5.2, 6.2], z in [-11.2, -5.0]
  const inMainStore = x > -0.8 && x < 6.2 && z > -11.2 && z <= -5.0;
  const inVaultAnnex = x >= -5.2 && x <= -0.6 && z > -10.8 && z < -5.3;
  return inStairwell || inMainStore || inVaultAnnex;
}

export interface PolarPropFootprint {
  id: string;
  angleDeg: number;
  radius: number;
  halfWidthArcDeg: number;
  yMin: number;
  yMax: number;
}

export function isPropClearOfSpiralStairs(
  prop: PolarPropFootprint,
  stairR: number,
  pitch: number,
  stairStartDeg: number,
  headroom = 1.85,
): boolean {
  // Ground-floor outer wall props (radius >= stairR - 0.15) cannot sit in the lower stair sweep
  // where the spiral tread + headroom overlaps [prop.yMin, prop.yMax].
  if (prop.radius + 0.25 < stairR) return true;
  for (let t = 0; t <= 180; t += 2) {
    const stairAng = stairStartDeg - t;
    let diff = ((prop.angleDeg - stairAng + 540) % 360) - 180;
    diff = Math.abs(diff);
    if (diff <= prop.halfWidthArcDeg + 8) {
      const treadY = (pitch * t) / 360.0;
      const stairClearTop = treadY + headroom;
      const stairSlabBottom = treadY - 0.34;
      // Blocked if prop extends above tread slab bottom while below stair ceiling/headroom,
      // OR directly occupies the tread zone [treadY - 0.05, stairClearTop]
      if (prop.yMax > treadY - 0.05 && prop.yMin < stairClearTop) {
        return false;
      }
      if (prop.yMax > stairSlabBottom + 0.05 && prop.yMin < treadY) {
        return false;
      }
    }
  }
  return true;
}

