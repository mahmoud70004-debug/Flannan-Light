import * as THREE from 'three';

/** A convex outline on the ground, counter-clockwise or clockwise, as [x, z] pairs. */
export type Footprint = Array<[number, number]>;

interface Corner {
  x: number;
  y: number;
  z: number;
  /** Every vertex attribute, laid end to end. */
  data: number[];
}

const lerpCorner = (a: Corner, b: Corner, t: number): Corner => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
  z: a.z + (b.z - a.z) * t,
  data: a.data.map((v, i) => v + (b.data[i] - v) * t),
});

/** Splits a polygon by the line through p and q: [outside, inside], where inside is the side `sign` points to. */
function split(poly: Corner[], p: [number, number], q: [number, number], sign: number): [Corner[], Corner[]] {
  const side = (c: Corner) => sign * ((q[0] - p[0]) * (c.z - p[1]) - (q[1] - p[1]) * (c.x - p[0]));
  const out: Corner[] = [];
  const ins: Corner[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const sa = side(a);
    const sb = side(b);
    (sa >= 0 ? ins : out).push(a);
    if (sa >= 0 !== sb >= 0) {
      const m = lerpCorner(a, b, sa / (sa - sb));
      out.push(m);
      ins.push(m);
    }
  }
  return [out, ins];
}

const winding = (f: Footprint) =>
  Math.sign(f.reduce((s, [x, z], i) => {
    const [nx, nz] = f[(i + 1) % f.length];
    return s + x * nz - nx * z;
  }, 0));

/** What is left of a polygon once a convex footprint has been cut out of it. */
export function subtract(poly: Corner[], foot: Footprint): Corner[][] {
  const sign = winding(foot);
  const kept: Corner[][] = [];
  let rest = poly;
  for (let i = 0; i < foot.length && rest.length >= 3; i++) {
    const [out, ins] = split(rest, foot[i], foot[(i + 1) % foot.length], sign);
    if (out.length >= 3) kept.push(out);
    rest = ins;
  }
  // Never entered the footprint after all: hand back the original rather than a fan of slivers.
  return rest.length < 3 ? [poly] : kept;
}

/**
 * Cuts building footprints out of a terrain mesh exactly along their outlines, so the ground runs right up to
 * the walls. Dropping whole triangles instead leaves holes as wide as the triangles were.
 */
export function cutFootprints(geom: THREE.BufferGeometry, toLocal: THREE.Matrix4, feet: Footprint[], maxY: number): void {
  const names = Object.keys(geom.attributes);
  const attrs = names.map((n) => geom.getAttribute(n));
  const idx = geom.getIndex();
  const pos = geom.getAttribute('position');
  const count = idx ? idx.count : pos.count;
  const bounds = feet.map((f) => {
    const xs = f.map((p) => p[0]);
    const zs = f.map((p) => p[1]);
    return [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  });

  const keep: number[] = [];
  const extra: number[][] = attrs.map(() => []);
  let next = pos.count;
  const v = new THREE.Vector3();

  for (let t = 0; t < count; t += 3) {
    const ids = [0, 1, 2].map((k) => (idx ? idx.getX(t + k) : t + k));
    const tri: Corner[] = ids.map((i) => {
      v.fromBufferAttribute(pos, i).applyMatrix4(toLocal);
      return { x: v.x, y: v.y, z: v.z, data: [] };
    });
    const minX = Math.min(tri[0].x, tri[1].x, tri[2].x);
    const maxX = Math.max(tri[0].x, tri[1].x, tri[2].x);
    const minZ = Math.min(tri[0].z, tri[1].z, tri[2].z);
    const maxZ = Math.max(tri[0].z, tri[1].z, tri[2].z);
    const near = bounds.map((b) => maxX > b[0] && minX < b[1] && maxZ > b[2] && minZ < b[3]);
    if (Math.max(tri[0].y, tri[1].y, tri[2].y) > maxY || !near.includes(true)) {
      keep.push(...ids);
      continue;
    }
    tri.forEach((c, k) => {
      for (const a of attrs) for (let j = 0; j < a.itemSize; j++) c.data.push(a.getComponent(ids[k], j));
    });
    let pieces: Corner[][] = [tri];
    feet.forEach((f, i) => {
      if (near[i]) pieces = pieces.flatMap((p) => subtract(p, f));
    });
    if (pieces.length === 1 && pieces[0] === tri) {
      keep.push(...ids);
      continue;
    }
    for (const p of pieces) {
      for (const c of p) {
        let o = 0;
        attrs.forEach((a, ai) => {
          for (let j = 0; j < a.itemSize; j++) extra[ai].push(c.data[o++]);
        });
      }
      for (let k = 1; k < p.length - 1; k++) keep.push(next, next + k, next + k + 1);
      next += p.length;
    }
  }

  attrs.forEach((a, ai) => {
    const whole = new Float32Array(next * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let j = 0; j < a.itemSize; j++) whole[i * a.itemSize + j] = a.getComponent(i, j);
    whole.set(extra[ai], a.count * a.itemSize);
    geom.setAttribute(names[ai], new THREE.BufferAttribute(whole, a.itemSize));
  });
  geom.setIndex(keep);
}
