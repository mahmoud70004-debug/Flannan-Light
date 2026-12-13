import * as THREE from 'three';

export interface XZPoint {
  x: number;
  z: number;
}

export interface Point3 {
  x: number;
  y: number;
  z: number;
}

export interface TramwayLayout {
  railStart: THREE.Vector3;
  railEnd: THREE.Vector3;
  bogiePos: THREE.Vector3;
  bogieForward: THREE.Vector3;
  winchPos: THREE.Vector3;
}

/**
 * Computes shortest horizontal (XZ) distance from point (px, pz) to segment AB.
 */
export function distanceToSegmentXZ(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq < 1e-8) return Math.hypot(px - ax, pz - az);
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
  const qx = ax + abx * t;
  const qz = az + abz * t;
  return Math.hypot(px - qx, pz - qz);
}

/**
 * Returns minimum horizontal (XZ) distance from point (px, pz) to any segment of polyline pts.
 */
export function minDistanceToPolylineXZ(px: number, pz: number, pts: readonly XZPoint[]): number {
  if (pts.length === 0) return Infinity;
  if (pts.length === 1) return Math.hypot(px - pts[0].x, pz - pts[0].z);
  let best = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = distanceToSegmentXZ(px, pz, pts[i].x, pts[i].z, pts[i + 1].x, pts[i + 1].z);
    if (d < best) best = d;
  }
  return best;
}

/**
 * Checks whether a circular footprint at (px, pz) of radius `propRadius` stays strictly outside
 * the walkable corridor (half-width + player capsule margin).
 */
export function isClearOfWalkway(
  px: number,
  pz: number,
  propRadius: number,
  walkPts: readonly XZPoint[],
  walkHalfWidth = 0.8,
  playerMargin = 0.42,
): boolean {
  return minDistanceToPolylineXZ(px, pz, walkPts) >= walkHalfWidth + playerMargin + propRadius;
}

/**
 * Nudges a candidate placement along `pushDirXZ` until its horizontal footprint clears every
 * dock and stairway segment in `walkPts`.
 */
export function ensureClearOfWalkway(
  candidate: THREE.Vector3,
  pushDirXZ: THREE.Vector3,
  propRadius: number,
  walkPts: readonly XZPoint[],
  walkHalfWidth = 0.8,
  playerMargin = 0.42,
): THREE.Vector3 {
  const dir = new THREE.Vector3(pushDirXZ.x, 0, pushDirXZ.z);
  if (dir.lengthSq() < 1e-6) {
    dir.set(0, 0, 1);
  } else {
    dir.normalize();
  }

  const minClear = walkHalfWidth + playerMargin + propRadius;
  const out = candidate.clone();
  for (let step = 0; step < 40; step++) {
    const curDist = minDistanceToPolylineXZ(out.x, out.z, walkPts);
    if (curDist >= minClear) {
      return out;
    }
    const probe = out.clone().addScaledVector(dir, 0.25);
    if (minDistanceToPolylineXZ(probe.x, probe.z, walkPts) > curDist + 0.05) {
      out.copy(probe);
      continue;
    }
    // Preferred direction runs parallel to a segment; nudge radially away from nearest point
    let bestSq = Infinity;
    let nx = dir.x;
    let nz = dir.z;
    for (let i = 0; i < walkPts.length - 1; i++) {
      const a = walkPts[i];
      const b = walkPts[i + 1];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const lenSq = abx * abx + abz * abz;
      const t = lenSq < 1e-8 ? 0 : Math.max(0, Math.min(1, ((out.x - a.x) * abx + (out.z - a.z) * abz) / lenSq));
      const qx = a.x + abx * t;
      const qz = a.z + abz * t;
      const dSq = (out.x - qx) * (out.x - qx) + (out.z - qz) * (out.z - qz);
      if (dSq < bestSq) {
        bestSq = dSq;
        const rx = out.x - qx;
        const rz = out.z - qz;
        const rLen = Math.hypot(rx, rz);
        if (rLen > 1e-4) {
          nx = rx / rLen;
          nz = rz / rLen;
        }
      }
    }
    out.x += nx * 0.25;
    out.z += nz * 0.25;
  }
  return out;
}

/**
 * Computes the straight Eilean Mor inclined cable haulage tramway corridor and bogie siding
 * along the southern (+Z) flank beside the landing pier so rails, winch, and bogie coal sack
 * remain completely clear of the dock and switchback cliff stairs.
 */
export function computeTramwayLayout(walkPts: readonly Point3[]): TramwayLayout {
  const dockSea = walkPts[0] ?? { x: 69.066, y: 1.05, z: -10.203 };
  const topPt = walkPts[walkPts.length - 1] ?? { x: 49.701, y: 10.55, z: -16.22 };

  // Find southernmost (+Z) point along the dock & switchbacks so the incline sits safely south of all turns
  let maxWalkZ = -Infinity;
  for (const p of walkPts) {
    if (p.z > maxWalkZ) maxWalkZ = p.z;
  }

  const railZ = maxWalkZ + 2.35; // >= 2.35m south of closest stair/dock edge (>= 1.55m beyond dock curb)
  const lowerX = dockSea.x - 2.6;
  const upperX = topPt.x + 1.0;

  const railStart = new THREE.Vector3(lowerX, dockSea.y, railZ);
  const railEnd = new THREE.Vector3(upperX, topPt.y, railZ);

  // Horizontal dockside siding spur for parked paraffin & coal bogie car
  const bogiePos = new THREE.Vector3(lowerX - 1.4, dockSea.y + 0.24, railZ);
  const bogieForward = new THREE.Vector3(-1, 0, 0);

  // Summit winding drum & winch set just behind upper rail anchor
  const winchPos = new THREE.Vector3(upperX - 1.15, topPt.y, railZ);

  return { railStart, railEnd, bogiePos, bogieForward, winchPos };
}
