import * as THREE from 'three';
import type { CollisionTri } from './meshBuilder';

export interface SpatialCollisionTri extends CollisionTri {
  occludes: boolean;
  stamp: number;
}

export interface DynamicBoxCollider {
  id: string;
  halfExtents: THREE.Vector3;
  getMatrixWorld: () => THREE.Matrix4;
  enabled?: () => boolean;
}

export interface InteractableTarget {
  id: string;
  getPrompt: () => string;
  interact: () => void;
  object3D: THREE.Object3D;
  boxSize: THREE.Vector3;
  boxOffset?: THREE.Vector3;
  /** False hides the target from the player entirely. */
  enabled?: () => boolean;
  blocksMovement?: boolean;
}

const CELL_SIZE = 2.0;

// Reusable scratch math objects to eliminate per-frame allocations
const _cp = new THREE.Vector3();
const _probe = new THREE.Vector3();
const _rayOrigin = new THREE.Vector3();
const _rayDirDown = new THREE.Vector3(0, -1, 0);
const _rayDirUp = new THREE.Vector3(0, 1, 0);
const _invMat = new THREE.Matrix4();
const _rotMat3 = new THREE.Matrix3();
const _pushLocal = new THREE.Vector3();
const _mid = new THREE.Vector3();
const _obbMat = new THREE.Matrix4();
const _obbOffset = new THREE.Matrix4();
const _half = new THREE.Vector3();
const _ro = new THREE.Vector3();
const _rd = new THREE.Vector3();
const _rdRaw = new THREE.Vector3();

function closestPointOnTriangle(
  p: THREE.Vector3,
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  out: THREE.Vector3,
): THREE.Vector3 {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const acx = c.x - a.x;
  const acy = c.y - a.y;
  const acz = c.z - a.z;
  const apx = p.x - a.x;
  const apy = p.y - a.y;
  const apz = p.z - a.z;

  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) return out.copy(a);

  const bpx = p.x - b.x;
  const bpy = p.y - b.y;
  const bpz = p.z - b.z;
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) return out.copy(b);

  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return out.set(a.x + v * abx, a.y + v * aby, a.z + v * abz);
  }

  const cpx = p.x - c.x;
  const cpy = p.y - c.y;
  const cpz = p.z - c.z;
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) return out.copy(c);

  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return out.set(a.x + w * acx, a.y + w * acy, a.z + w * acz);
  }

  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return out.set(b.x + w * (c.x - b.x), b.y + w * (c.y - b.y), b.z + w * (c.z - b.z));
  }

  const denom = 1.0 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  return out.set(a.x + abx * v + acx * w, a.y + aby * v + acy * w, a.z + abz * v + acz * w);
}

function rayTriangleIntersect(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  a: THREE.Vector3,
  b: THREE.Vector3,
  c: THREE.Vector3,
  maxDist: number,
): number | null {
  const e1x = b.x - a.x;
  const e1y = b.y - a.y;
  const e1z = b.z - a.z;
  const e2x = c.x - a.x;
  const e2y = c.y - a.y;
  const e2z = c.z - a.z;

  const px = dir.y * e2z - dir.z * e2y;
  const py = dir.z * e2x - dir.x * e2z;
  const pz = dir.x * e2y - dir.y * e2x;

  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-7) return null;
  const invDet = 1.0 / det;

  const tx = origin.x - a.x;
  const ty = origin.y - a.y;
  const tz = origin.z - a.z;

  const u = (tx * px + ty * py + tz * pz) * invDet;
  if (u < 0 || u > 1) return null;

  const qx = ty * e1z - tz * e1y;
  const qy = tz * e1x - tx * e1z;
  const qz = tx * e1y - ty * e1x;

  const v = (dir.x * qx + dir.y * qy + dir.z * qz) * invDet;
  if (v < 0 || u + v > 1) return null;

  const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
  if (t > 0.001 && t <= maxDist) return t;
  return null;
}

function rayOBBIntersect(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  matWorld: THREE.Matrix4,
  halfExtents: THREE.Vector3,
  maxDist: number,
): number | null {
  _invMat.copy(matWorld).invert();
  _ro.copy(origin).applyMatrix4(_invMat);
  _rotMat3.setFromMatrix4(_invMat);
  _rdRaw.copy(dir).applyMatrix3(_rotMat3);
  const scaleLen = _rdRaw.length();
  _rd.copy(_rdRaw).divideScalar(Math.max(scaleLen, 1e-6));

  let tMin = 0;
  let tMax = maxDist * scaleLen;

  const axes: Array<'x' | 'y' | 'z'> = ['x', 'y', 'z'];
  for (const ax of axes) {
    const o = _ro[ax];
    const d = _rd[ax];
    const h = halfExtents[ax];
    if (Math.abs(d) < 1e-7) {
      if (o < -h || o > h) return null;
    } else {
      let t1 = (-h - o) / d;
      let t2 = (h - o) / d;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tMin = Math.max(tMin, t1);
      tMax = Math.min(tMax, t2);
      if (tMin > tMax) return null;
    }
  }
  return tMin / Math.max(scaleLen, 1e-6);
}

export class CollisionWorld {
  private grid = new Map<string, SpatialCollisionTri[]>();
  private allTris: SpatialCollisionTri[] = [];
  private dynamicBoxes: DynamicBoxCollider[] = [];
  /** Whoever is walking about, or null while a scene has hold of him. A leaf that swings has to know. */
  public body: THREE.Vector3 | null = null;
  private interactables: InteractableTarget[] = [];
  private queryStamp = 0;
  private scratchMove: SpatialCollisionTri[] = [];
  private scratchVert: SpatialCollisionTri[] = [];
  private scratchRay: SpatialCollisionTri[] = [];

  private key(ix: number, iz: number): string {
    return `${ix},${iz}`;
  }

  public addTriangles(tris: CollisionTri[], transform?: THREE.Matrix4, occludes = true): void {
    const rot = transform ? new THREE.Matrix3().setFromMatrix4(transform) : null;
    for (const src of tris) {
      const a = transform ? src.a.clone().applyMatrix4(transform) : src.a.clone();
      const b = transform ? src.b.clone().applyMatrix4(transform) : src.b.clone();
      const c = transform ? src.c.clone().applyMatrix4(transform) : src.c.clone();
      const n = rot ? src.n.clone().applyMatrix3(rot).normalize() : src.n.clone();
      const tri: SpatialCollisionTri = { a, b, c, n, occludes, stamp: 0 };
      this.allTris.push(tri);
      const minX = Math.floor(Math.min(a.x, b.x, c.x) / CELL_SIZE);
      const maxX = Math.floor(Math.max(a.x, b.x, c.x) / CELL_SIZE);
      const minZ = Math.floor(Math.min(a.z, b.z, c.z) / CELL_SIZE);
      const maxZ = Math.floor(Math.max(a.z, b.z, c.z) / CELL_SIZE);
      for (let ix = minX; ix <= maxX; ix++) {
        for (let iz = minZ; iz <= maxZ; iz++) {
          const k = this.key(ix, iz);
          let arr = this.grid.get(k);
          if (!arr) {
            arr = [];
            this.grid.set(k, arr);
          }
          arr.push(tri);
        }
      }
    }
  }

  public addBox(size: THREE.Vector3, center: THREE.Vector3, matrixWorld?: THREE.Matrix4, occludes = true): void {
    const hx = size.x * 0.5;
    const hy = size.y * 0.5;
    const hz = size.z * 0.5;
    const xf = matrixWorld ? matrixWorld.clone() : new THREE.Matrix4().makeTranslation(center.x, center.y, center.z);
    if (matrixWorld && center.lengthSq() > 0) {
      xf.multiply(new THREE.Matrix4().makeTranslation(center.x, center.y, center.z));
    }
    const pts = [
      new THREE.Vector3(-hx, -hy, -hz),
      new THREE.Vector3(hx, -hy, -hz),
      new THREE.Vector3(hx, hy, -hz),
      new THREE.Vector3(-hx, hy, -hz),
      new THREE.Vector3(-hx, -hy, hz),
      new THREE.Vector3(hx, -hy, hz),
      new THREE.Vector3(hx, hy, hz),
      new THREE.Vector3(-hx, hy, hz),
    ];
    const tris: CollisionTri[] = [];
    const addQuad = (i0: number, i1: number, i2: number, i3: number, n: THREE.Vector3) => {
      tris.push({ a: pts[i0], b: pts[i1], c: pts[i2], n });
      tris.push({ a: pts[i0], b: pts[i2], c: pts[i3], n });
    };
    addQuad(3, 2, 6, 7, new THREE.Vector3(0, 1, 0));
    addQuad(0, 4, 5, 1, new THREE.Vector3(0, -1, 0));
    addQuad(4, 5, 6, 7, new THREE.Vector3(0, 0, 1));
    addQuad(1, 0, 3, 2, new THREE.Vector3(0, 0, -1));
    addQuad(5, 1, 2, 6, new THREE.Vector3(1, 0, 0));
    addQuad(0, 4, 7, 3, new THREE.Vector3(-1, 0, 0));
    this.addTriangles(tris, xf, occludes);
  }

  public addMeshTriangles(mesh: THREE.Mesh, transform: THREE.Matrix4, occludes = true): void {
    const geom = mesh.geometry;
    const posAttr = geom.getAttribute('position');
    if (!posAttr) return;
    const idx = geom.getIndex();
    const tris: CollisionTri[] = [];
    const vA = new THREE.Vector3();
    const vB = new THREE.Vector3();
    const vC = new THREE.Vector3();
    const count = idx ? idx.count : posAttr.count;
    for (let i = 0; i < count; i += 3) {
      const ia = idx ? idx.getX(i) : i;
      const ib = idx ? idx.getX(i + 1) : i + 1;
      const ic = idx ? idx.getX(i + 2) : i + 2;
      vA.fromBufferAttribute(posAttr, ia);
      vB.fromBufferAttribute(posAttr, ib);
      vC.fromBufferAttribute(posAttr, ic);
      const n = new THREE.Vector3().subVectors(vB, vA).cross(new THREE.Vector3().subVectors(vC, vA));
      if (n.lengthSq() < 1e-9) continue;
      n.normalize();
      tris.push({ a: vA.clone(), b: vB.clone(), c: vC.clone(), n });
    }
    this.addTriangles(tris, transform, occludes);
  }

  public addDynamicBox(box: DynamicBoxCollider): void {
    this.dynamicBoxes.push(box);
  }

  /** How far into this box the man stands, in metres; 0 when he is clear of it. */
  public inside(matrix: THREE.Matrix4, halfExtents: THREE.Vector3, radius = 0.34): number {
    if (!this.body) return 0;
    _probe.set(this.body.x, this.body.y + 0.9, this.body.z).applyMatrix4(_invMat.copy(matrix).invert());
    if (Math.abs(_probe.y) > halfExtents.y + 0.6) return 0;
    const dx = Math.max(0, Math.abs(_probe.x) - halfExtents.x);
    const dz = Math.max(0, Math.abs(_probe.z) - halfExtents.z);
    return Math.max(0, radius - Math.hypot(dx, dz));
  }

  public addInteractable(target: InteractableTarget): void {
    this.interactables.push(target);
  }

  public removeInteractable(id: string): void {
    this.interactables = this.interactables.filter((i) => i.id !== id);
  }

  private queryNearby(x: number, z: number, radius: number, out: SpatialCollisionTri[]): SpatialCollisionTri[] {
    out.length = 0;
    this.queryStamp++;
    const stamp = this.queryStamp;
    const minX = Math.floor((x - radius) / CELL_SIZE);
    const maxX = Math.floor((x + radius) / CELL_SIZE);
    const minZ = Math.floor((z - radius) / CELL_SIZE);
    const maxZ = Math.floor((z + radius) / CELL_SIZE);
    for (let ix = minX; ix <= maxX; ix++) {
      for (let iz = minZ; iz <= maxZ; iz++) {
        const arr = this.grid.get(this.key(ix, iz));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const tri = arr[i];
          if (tri.stamp !== stamp) {
            tri.stamp = stamp;
            out.push(tri);
          }
        }
      }
    }
    return out;
  }

  /**
   * Resolves horizontal capsule vs static walls & dynamic doors, ceiling clamp, plus vertical ground snap.
   */
  public moveCapsule(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    delta: number,
    radius = 0.34,
    height = 1.7,
    onFloorPrev = true,
  ): { onFloor: boolean; floorNormalY: number } {
    const stepH = 0.42;
    const floorSnap = 0.55;
    const gravity = 9.8;
    const maxSlopeCos = Math.cos((47 * Math.PI) / 180);

    const moveDist = Math.hypot(vel.x * delta, vel.z * delta);
    const substeps = Math.max(1, Math.ceil(moveDist / 0.14));
    const dt = delta / substeps;

    for (let s = 0; s < substeps; s++) {
      pos.x += vel.x * dt;
      pos.z += vel.z * dt;

      const tris = this.queryNearby(pos.x, pos.z, radius + 0.6, this.scratchMove);
      for (let iter = 0; iter < 3; iter++) {
        let pushed = false;
        for (const tri of tris) {
          if (Math.abs(tri.n.y) >= maxSlopeCos) continue;
          const triMinY = Math.min(tri.a.y, tri.b.y, tri.c.y);
          const triMaxY = Math.max(tri.a.y, tri.b.y, tri.c.y);
          if (triMaxY < pos.y + stepH || triMinY > pos.y + height - 0.1) continue;

          for (const hOff of [0.48, 0.92, 1.36]) {
            _probe.set(pos.x, pos.y + hOff, pos.z);
            closestPointOnTriangle(_probe, tri.a, tri.b, tri.c, _cp);
            const dx = _probe.x - _cp.x;
            const dz = _probe.z - _cp.z;
            const dy = Math.abs(_probe.y - _cp.y);
            if (dy > 0.42) continue;
            const dSq = dx * dx + dz * dz;
            if (dSq < radius * radius && dSq > 1e-9) {
              const d = Math.sqrt(dSq);
              const pen = radius - d;
              pos.x += (dx / d) * pen;
              pos.z += (dz / d) * pen;
              pushed = true;
            }
          }
        }
        // Dynamic boxes (doors)
        for (const db of this.dynamicBoxes) {
          if (db.enabled && !db.enabled()) continue;
          const mat = db.getMatrixWorld();
          _invMat.copy(mat).invert();
          _probe.set(pos.x, pos.y + 0.9, pos.z).applyMatrix4(_invMat);
          const he = db.halfExtents;
          if (Math.abs(_probe.y) > he.y + 0.6) continue;
          const cx = Math.max(-he.x, Math.min(he.x, _probe.x));
          const cz = Math.max(-he.z, Math.min(he.z, _probe.z));
          const dx = _probe.x - cx;
          const dz = _probe.z - cz;
          const dSq = dx * dx + dz * dz;
          if (dSq < radius * radius && dSq > 1e-9) {
            const d = Math.sqrt(dSq);
            const pen = radius - d;
            _pushLocal.set((dx / d) * pen, 0, (dz / d) * pen);
            _rotMat3.setFromMatrix4(mat);
            _pushLocal.applyMatrix3(_rotMat3);
            pos.x += _pushLocal.x;
            pos.z += _pushLocal.z;
            pushed = true;
          }
        }
        if (!pushed) break;
      }
    }

    if (!onFloorPrev) {
      vel.y -= gravity * delta;
    } else {
      vel.y = Math.min(0, vel.y);
    }
    const nextY = pos.y + vel.y * delta;

    // Ceiling clamp so head never passes into low ceilings / stair undersides
    const nearbyVert = this.queryNearby(pos.x, pos.z, radius + 0.5, this.scratchVert);
    let minCeilingY = Infinity;
    _rayOrigin.set(pos.x, pos.y + 0.5, pos.z);
    for (const tri of nearbyVert) {
      if (tri.n.y > -maxSlopeCos) continue;
      const t = rayTriangleIntersect(_rayOrigin, _rayDirUp, tri.a, tri.b, tri.c, height + 0.3);
      if (t !== null) {
        const hitY = _rayOrigin.y + t;
        if (hitY < minCeilingY) minCeilingY = hitY;
      }
    }

    // Sample floor triangles directly beneath the capsule footprint
    let bestFloorY = -Infinity;
    let bestFloorNormalY = 1;
    const maxAcceptY = Math.min(pos.y + stepH, minCeilingY - height);
    const offsets: [number, number][] = [
      [0, 0],
      [radius * 0.65, 0],
      [-radius * 0.65, 0],
      [0, radius * 0.65],
      [0, -radius * 0.65],
    ];
    for (const [ox, oz] of offsets) {
      _rayOrigin.set(pos.x + ox, maxAcceptY + 0.05, pos.z + oz);
      for (const tri of nearbyVert) {
        if (Math.abs(tri.n.y) < maxSlopeCos) continue;
        const t = rayTriangleIntersect(_rayOrigin, _rayDirDown, tri.a, tri.b, tri.c, 3.0);
        if (t !== null) {
          const hitY = _rayOrigin.y - t;
          if (hitY <= maxAcceptY && hitY > bestFloorY) {
            bestFloorY = hitY;
            bestFloorNormalY = Math.abs(tri.n.y);
          }
        }
      }
    }

    let onFloor = false;
    if (bestFloorY > -Infinity) {
      const snapLimit = onFloorPrev ? pos.y - floorSnap : nextY - 0.03;
      if (bestFloorY >= snapLimit) {
        pos.y = bestFloorY;
        vel.y = 0;
        onFloor = true;
      } else {
        pos.y = nextY;
      }
    } else {
      pos.y = nextY;
    }

    if (pos.y + height > minCeilingY) {
      pos.y = Math.max(bestFloorY > -Infinity ? bestFloorY : pos.y, minCeilingY - height);
      if (vel.y > 0) vel.y = 0;
    }

    return { onFloor, floorNormalY: bestFloorNormalY };
  }

  /** Distance to the first solid surface along a ray, or null when nothing is in the way. */
  public raycastSolid(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): number | null {
    _mid.copy(origin).addScaledVector(dir, maxDist * 0.5);
    let best: number | null = null;
    for (const tri of this.queryNearby(_mid.x, _mid.z, maxDist * 0.5 + 1.0, this.scratchRay)) {
      if (!tri.occludes) continue;
      const t = rayTriangleIntersect(origin, dir, tri.a, tri.b, tri.c, best ?? maxDist);
      if (t !== null && t < (best ?? maxDist)) best = t;
    }
    for (const box of this.dynamicBoxes) {
      if (box.enabled && !box.enabled()) continue;
      const t = rayOBBIntersect(origin, dir, box.getMatrixWorld(), box.halfExtents, best ?? maxDist);
      if (t !== null && t < (best ?? maxDist)) best = t;
    }
    return best;
  }

  public raycastInteractable(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): InteractableTarget | null {
    let wallDist = maxDist;
    _mid.copy(origin).addScaledVector(dir, maxDist * 0.5);
    const tris = this.queryNearby(_mid.x, _mid.z, maxDist * 0.6 + 1.0, this.scratchRay);
    for (const tri of tris) {
      if (!tri.occludes) continue;
      const t = rayTriangleIntersect(origin, dir, tri.a, tri.b, tri.c, wallDist);
      if (t !== null && t < wallDist) {
        wallDist = t;
      }
    }

    let bestTarget: InteractableTarget | null = null;
    let bestDist = wallDist + 0.16;
    for (const item of this.interactables) {
      if (item.enabled && !item.enabled()) continue;
      item.object3D.updateWorldMatrix(true, false);
      _obbMat.copy(item.object3D.matrixWorld);
      if (item.boxOffset) {
        _obbOffset.makeTranslation(item.boxOffset.x, item.boxOffset.y, item.boxOffset.z);
        _obbMat.multiply(_obbOffset);
      }
      _half.copy(item.boxSize).multiplyScalar(0.5);
      const t = rayOBBIntersect(origin, dir, _obbMat, _half, bestDist);
      if (t !== null && t < bestDist) {
        bestDist = t;
        bestTarget = item;
      }
    }
    return bestTarget;
  }
}
