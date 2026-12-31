/**
 * The store as it is built by tools/store/build.py, in the tower's own space: a room to receive things in, a gallery
 * where the tanks stand, a vault at the back of it, and in the middle of the three a cistern that is only looked into.
 * The light has to know where the walls are (it throws no shadows of its own), and so does whoever shows the way.
 */
export const STORE = {
  floor: -3.4,
  /** The wall between the receiving room and the cistern, with a barred opening in it. */
  east: 2.5,
  /** The wall on the south side of the gallery, with the way in from the receiving room. */
  north: -8.9,
  /** The wall in front of the vault: a barred opening, and the way in from the gallery. */
  west: -1.15,
  /** Middle and half of the openings. */
  barsEast: { z: -7.3, half: 0.6 },
  barsWest: { z: -7.625, half: 0.625 },
  bars: { low: 0.95, high: 1.95, beat: 0.13, thick: 0.014 },
  gallery: { x: 3.4, half: 0.5 },
  vault: { z: -9.7, half: 0.5 },
  spring: 1.36,
  tanks: [-0.42, 0.66, 1.74, 4.72, 5.6],
  tankZ: -10.74,
  /** Water in the cistern. */
  water: -3.68,
  /** Pegs behind the door. */
  peg: [3.32, -1.585, -5.7],
  bounds: { x0: -5.2, x1: 6.3, z0: -11.6, z1: -5.0 },
} as const;

export type StorePlace = 'stair' | 'front' | 'gallery' | 'vault';

export function storePlace(x: number, z: number): StorePlace {
  if (x < STORE.west) return 'vault';
  if (z < STORE.north) return 'gallery';
  return z > -5.35 ? 'stair' : 'front';
}

/** The next doorway on the way from one place in the store to another, or null when it is the same room. */
export function storeWay(from: { x: number; z: number }, to: { x: number; z: number }): [number, number] | null {
  const order: StorePlace[] = ['stair', 'front', 'gallery', 'vault'];
  const a = order.indexOf(storePlace(from.x, from.z));
  const b = order.indexOf(storePlace(to.x, to.z));
  if (a === b) return null;
  const g = STORE.gallery.x;
  const v = STORE.vault.z;
  if (a === 0) return [4.3, -6.7];
  if (a === 1) return b > 1 ? (Math.abs(from.x - g) < 0.3 || from.z < -8.2 ? [g, -9.6] : [g, -8.1]) : [4.3, -4.5];
  if (a === 2) return b > 2 ? [-1.9, v] : Math.abs(from.x - g) < 0.5 ? [g, -8.1] : [g, v];
  return from.x < -1.9 && Math.abs(from.z - v) > 0.5 ? [-1.85, v] : [-0.6, v];
}

const f = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);
const FY = STORE.floor;

/** Shared by every surface that a carried light can fall on. Points in the tower's space. */
export const STORE_GLSL = /* glsl */ `
float storeBand( float v, float h ) { return 1.0 - smoothstep( h - 0.02, h + 0.05, abs( v ) ); }
float storeArch( float s, float y ) {
  float up = y - ${f(FY + STORE.spring)};
  float half_ = 0.52;
  return up < 0.0 ? storeBand( s, half_ ) : 1.0 - smoothstep( half_ - 0.02, half_ + 0.05, length( vec2( s, up ) ) );
}
float storeBars( vec2 c, vec2 mid, float soft ) {
  float g = storeBand( c.x - mid.x, mid.y + 0.03 ) * storeBand( c.y - ${f(FY + (STORE.bars.low + STORE.bars.high) / 2)}, ${f((STORE.bars.high - STORE.bars.low) / 2 + 0.03)} );
  float x = abs( fract( c.x / ${f(STORE.bars.beat)} + 0.5 ) - 0.5 ) * ${f(STORE.bars.beat)};
  float bar = smoothstep( ${f(STORE.bars.thick)} - soft, ${f(STORE.bars.thick)} + soft, x );
  float rail = min( abs( c.y - ${f(FY + STORE.bars.low + 0.24)} ), abs( c.y - ${f(FY + STORE.bars.low + 0.76)} ) );
  bar *= smoothstep( 0.018 - soft, 0.018 + soft, rail );
  return g * mix( bar, 0.78, smoothstep( 0.012, 0.045, soft ) );
}
float storeOpenLine( vec3 a, vec3 b ) {
  vec3 d = b - a + 1e-5;
  float g = 1.0;
  float t = ( ${f(STORE.east)} - a.x ) / d.x;
  if ( t > 0.0 && t < 1.0 ) {
    vec3 c = a + d * t;
    if ( c.z > ${f(STORE.north)} ) g *= ( 1.0 - t ) * abs( d.x ) < 0.24 ? 1.0 : storeBars( c.zy, vec2( ${f(STORE.barsEast.z)}, ${f(STORE.barsEast.half)} ), 0.002 + 0.012 * ( 1.0 - t ) / max( t, 0.05 ) );
  }
  t = ( ${f(STORE.west)} - a.x ) / d.x;
  if ( t > 0.0 && t < 1.0 ) {
    vec3 c = a + d * t;
    if ( c.z < ${f(STORE.north)} ) g *= storeArch( c.z - ${f(STORE.vault.z)}, c.y );
    else if ( ( 1.0 - t ) * abs( d.x ) >= 0.24 ) g *= storeBars( c.zy, vec2( ${f(STORE.barsWest.z)}, ${f(STORE.barsWest.half)} ), 0.002 + 0.012 * ( 1.0 - t ) / max( t, 0.05 ) );
  }
  t = ( ${f(STORE.north)} - a.z ) / d.z;
  if ( t > 0.0 && t < 1.0 ) {
    vec3 c = a + d * t;
    if ( c.x > ${f(STORE.west)} ) g *= storeArch( c.x - ${f(STORE.gallery.x)}, c.y );
  }
  return g;
}
`;

type P3 = { x: number; y: number; z: number };

/** The same, for the hand that holds the lantern: bars are nothing to it, walls are. */
export function storeOpen(a: P3, b: P3): boolean {
  const cut = (k: 'x' | 'z', at: number): P3 | null => {
    const d = b[k] - a[k];
    const t = d === 0 ? -1 : (at - a[k]) / d;
    return t > 0 && t < 1 ? { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t } : null;
  };
  const e = cut('x', STORE.east);
  if (e && e.z > STORE.north) return false;
  const w = cut('x', STORE.west);
  if (w && (w.z > STORE.north || Math.abs(w.z - STORE.vault.z) > STORE.vault.half)) return false;
  const n = cut('z', STORE.north);
  return !(n && n.x > STORE.west && Math.abs(n.x - STORE.gallery.x) > STORE.gallery.half);
}
