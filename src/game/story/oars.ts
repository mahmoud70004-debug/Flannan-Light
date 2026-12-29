import * as THREE from 'three';

/**
 * The geometry of rowing, shared by the boat, its oars and the man on the thwart, so that hands, handles and
 * rowlocks always agree. Boat space: the bow is -Z, and he sits facing the stern.
 */
export const LOCK = { x: 0.8, y: 0.62, z: 0.5 };
/** From rowlock to the middle of the grip, along the oar. */
export const GRIP = 0.57;
/** The boards under his feet, below the thwart he sits on. */
export const SEAT = new THREE.Vector3(0, -0.015, 0.1);
export const STROKE_SECONDS = 2.35;

const _e = new THREE.Euler();

export const strokeAt = (t: number) => (t / STROKE_SECONDS) * Math.PI * 2;

/** Angles of an oar: at stroke 0 the hands are furthest from him; they come back through the water until pi. */
export function oarAngles(side: number, stroke: number, out: THREE.Euler = _e): THREE.Euler {
  const inWater = THREE.MathUtils.smoothstep(Math.sin(stroke), -0.25, 0.35);
  return out.set(0, side * (0.1 + 0.44 * Math.cos(stroke)), side * (-0.17 - 0.21 * inWater));
}

/** A point `r` metres outboard of the rowlock along the oar (negative is inboard, toward him). */
export function oarPoint(side: number, stroke: number, r: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(side * r, 0, 0).applyEuler(oarAngles(side, stroke)).add(new THREE.Vector3(side * LOCK.x, LOCK.y, LOCK.z));
}
