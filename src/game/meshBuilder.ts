import * as THREE from 'three';

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

export function wrapDeg(a: number, min = -180, max = 180): number {
  const span = max - min;
  return ((((a - min) % span) + span) % span) + min;
}

let swellStep = 0;

/**
 * Two boxes that share a plane flicker against each other. So no two boxes here are quite the size they were
 * asked to be: each is a hair larger than drawn, by a different hair than its neighbours, and one always wins.
 */
export function swell(): number {
  swellStep = (swellStep + 7) % 23;
  return 0.0006 + swellStep * 0.0005;
}

export interface CollisionTri {
  a: THREE.Vector3;
  b: THREE.Vector3;
  c: THREE.Vector3;
  n: THREE.Vector3;
}

export class MeshBuilder {
  private positions: number[] = [];
  private normals: number[] = [];
  private uvs: number[] = [];
  public faces: CollisionTri[] = [];
  public collide: boolean;
  private emptyFlag = true;

  constructor(collides = true) {
    this.collide = collides;
  }

  public static polar(aDeg: number, r: number, y: number): THREE.Vector3 {
    const a = degToRad(aDeg);
    return new THREE.Vector3(r * Math.sin(a), y, r * Math.cos(a));
  }

  public static radial(aDeg: number): THREE.Vector3 {
    const a = degToRad(aDeg);
    return new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
  }

  private static uvFor(p: THREE.Vector3, n: THREE.Vector3): [number, number] {
    const ax = Math.abs(n.x);
    const ay = Math.abs(n.y);
    const az = Math.abs(n.z);
    if (ay >= ax && ay >= az) return [p.x, p.z];
    if (ax >= az) return [p.z, -p.y];
    return [p.x, -p.y];
  }

  public tri(
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    na: THREE.Vector3,
    nb: THREE.Vector3,
    nc: THREE.Vector3,
  ): void {
    const e1 = new THREE.Vector3().subVectors(b, a);
    const e2 = new THREE.Vector3().subVectors(c, a);
    const avgN = new THREE.Vector3().add(na).add(nb).add(nc);
    // Three.js front faces are CCW: e1 x e2 should point along avgN
    let p1 = b;
    let p2 = c;
    let n1 = nb;
    let n2 = nc;
    if (e1.cross(e2).dot(avgN) < 0) {
      p1 = c;
      p2 = b;
      n1 = nc;
      n2 = nb;
    }
    const pts = [a, p1, p2];
    const nrms = [na, n1, n2];
    for (let k = 0; k < 3; k++) {
      const p = pts[k];
      const n = nrms[k];
      this.positions.push(p.x, p.y, p.z);
      this.normals.push(n.x, n.y, n.z);
      const [u, v] = MeshBuilder.uvFor(p, n);
      this.uvs.push(u, v);
    }
    if (this.collide) {
      const fn = new THREE.Vector3()
        .subVectors(p1, a)
        .cross(new THREE.Vector3().subVectors(p2, a))
        .normalize();
      this.faces.push({
        a: a.clone(),
        b: p1.clone(),
        c: p2.clone(),
        n: fn,
      });
    }
    this.emptyFlag = false;
  }

  public quad(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, n: THREE.Vector3): void {
    this.tri(a, b, c, n, n, n);
    this.tri(a, c, d, n, n, n);
  }

  public quadN(
    a: THREE.Vector3,
    b: THREE.Vector3,
    c: THREE.Vector3,
    d: THREE.Vector3,
    na: THREE.Vector3,
    nb: THREE.Vector3,
    nc: THREE.Vector3,
    nd: THREE.Vector3,
  ): void {
    this.tri(a, b, c, na, nb, nc);
    this.tri(a, c, d, na, nc, nd);
  }

  public poly(pts: THREE.Vector3[], n: THREE.Vector3): void {
    for (let i = 1; i < pts.length - 1; i++) {
      this.tri(pts[0], pts[i], pts[i + 1], n, n, n);
    }
  }

  public prism(pts: THREE.Vector3[], y0: number, y1: number, top = true, bottom = true): void {
    const lo = pts.map((p) => new THREE.Vector3(p.x, y0, p.z));
    const hi = pts.map((p) => new THREE.Vector3(p.x, y1, p.z));
    if (top) this.poly(hi, new THREE.Vector3(0, 1, 0));
    if (bottom) this.poly(lo, new THREE.Vector3(0, -1, 0));
    const c = new THREE.Vector3();
    for (const p of pts) c.add(p);
    c.divideScalar(pts.length);
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length;
      const e = new THREE.Vector3().subVectors(hi[j], hi[i]);
      const n = new THREE.Vector3(e.z, 0, -e.x).normalize();
      if (n.dot(new THREE.Vector3(hi[i].x - c.x, 0, hi[i].z - c.z)) < 0) n.negate();
      this.quad(lo[i], lo[j], hi[j], hi[i], n);
    }
  }

  public box(mat4: THREE.Matrix4, size: THREE.Vector3): void {
    const s2 = swell() * 0.5;
    const hx = size.x * 0.5 + s2;
    const hy = size.y * 0.5 + s2;
    const hz = size.z * 0.5 + s2;
    const h = [hx, hy, hz];
    const rot = new THREE.Matrix3().setFromMatrix4(mat4);
    for (let axis = 0; axis < 3; axis++) {
      for (const s of [-1, 1]) {
        const nArr = [0, 0, 0];
        nArr[axis] = s;
        const uArr = [0, 0, 0];
        const vArr = [0, 0, 0];
        uArr[(axis + 1) % 3] = 1;
        vArr[(axis + 2) % 3] = 1;
        const nLocal = new THREE.Vector3(nArr[0], nArr[1], nArr[2]);
        const c = nLocal.clone().multiplyScalar(h[axis]);
        const du = new THREE.Vector3(uArr[0], uArr[1], uArr[2]).multiplyScalar(h[(axis + 1) % 3]);
        const dv = new THREE.Vector3(vArr[0], vArr[1], vArr[2]).multiplyScalar(h[(axis + 2) % 3]);

        const p0 = c.clone().sub(du).sub(dv).applyMatrix4(mat4);
        const p1 = c.clone().add(du).sub(dv).applyMatrix4(mat4);
        const p2 = c.clone().add(du).add(dv).applyMatrix4(mat4);
        const p3 = c.clone().sub(du).add(dv).applyMatrix4(mat4);
        const wn = nLocal.clone().applyMatrix3(rot).normalize();
        this.quad(p0, p1, p2, p3, wn);
      }
    }
  }

  public ringSector(
    r0: number,
    r1: number,
    a0: number,
    a1: number,
    y0: number,
    y1: number,
    step = 7.5,
    ends = true,
  ): void {
    const n = Math.max(1, Math.ceil((a1 - a0) / step));
    const up = new THREE.Vector3(0, 1, 0);
    const down = new THREE.Vector3(0, -1, 0);
    for (let k = 0; k < n; k++) {
      const b0 = a0 + ((a1 - a0) * k) / n;
      const b1 = a0 + ((a1 - a0) * (k + 1)) / n;
      if (r0 > 0.001) {
        this.quad(MeshBuilder.polar(b0, r0, y1), MeshBuilder.polar(b1, r0, y1), MeshBuilder.polar(b1, r1, y1), MeshBuilder.polar(b0, r1, y1), up);
        this.quad(MeshBuilder.polar(b0, r0, y0), MeshBuilder.polar(b1, r0, y0), MeshBuilder.polar(b1, r1, y0), MeshBuilder.polar(b0, r1, y0), down);
        this.quadN(
          MeshBuilder.polar(b0, r0, y0),
          MeshBuilder.polar(b1, r0, y0),
          MeshBuilder.polar(b1, r0, y1),
          MeshBuilder.polar(b0, r0, y1),
          MeshBuilder.radial(b0).negate(),
          MeshBuilder.radial(b1).negate(),
          MeshBuilder.radial(b1).negate(),
          MeshBuilder.radial(b0).negate(),
        );
      } else {
        this.tri(new THREE.Vector3(0, y1, 0), MeshBuilder.polar(b0, r1, y1), MeshBuilder.polar(b1, r1, y1), up, up, up);
        this.tri(new THREE.Vector3(0, y0, 0), MeshBuilder.polar(b0, r1, y0), MeshBuilder.polar(b1, r1, y0), down, down, down);
      }
      this.quadN(
        MeshBuilder.polar(b0, r1, y0),
        MeshBuilder.polar(b1, r1, y0),
        MeshBuilder.polar(b1, r1, y1),
        MeshBuilder.polar(b0, r1, y1),
        MeshBuilder.radial(b0),
        MeshBuilder.radial(b1),
        MeshBuilder.radial(b1),
        MeshBuilder.radial(b0),
      );
    }
    if (ends && a1 - a0 < 359.9) {
      for (const [ang, dir] of [
        [a0, -1],
        [a1, 1],
      ] as const) {
        const t = MeshBuilder.radial(ang + 90).multiplyScalar(dir);
        this.quad(
          MeshBuilder.polar(ang, r0, y0),
          MeshBuilder.polar(ang, r1, y0),
          MeshBuilder.polar(ang, r1, y1),
          MeshBuilder.polar(ang, r0, y1),
          t,
        );
      }
    }
  }

  public ribbon(pts: THREE.Vector3[], h: number): void {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const e = new THREE.Vector3().subVectors(b, a);
      const n = new THREE.Vector3(e.z, 0, -e.x).normalize();
      this.quad(a, b, new THREE.Vector3(b.x, b.y + h, b.z), new THREE.Vector3(a.x, a.y + h, a.z), n);
    }
  }

  public isEmpty(): boolean {
    return this.emptyFlag;
  }

  public toGeometry(): THREE.BufferGeometry {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geom.computeBoundingSphere();
    return geom;
  }

  public toMesh(material: THREE.Material, castShadow = true, receiveShadow = true): THREE.Mesh {
    const mesh = new THREE.Mesh(this.toGeometry(), material);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    return mesh;
  }
}

export function basisLookingAt(forward: THREE.Vector3, up = new THREE.Vector3(0, 1, 0)): THREE.Matrix4 {
  const f = forward.clone().normalize();
  const useUp = Math.abs(f.dot(up)) > 0.98 ? new THREE.Vector3(1, 0, 0) : up;
  const r = new THREE.Vector3().crossVectors(f, useUp).normalize();
  const u = new THREE.Vector3().crossVectors(r, f).normalize();
  // In Godot Basis.looking_at(forward): -Z is forward, +X is right, +Y is up
  const m = new THREE.Matrix4();
  m.makeBasis(r, u, f.clone().negate());
  return m;
}
