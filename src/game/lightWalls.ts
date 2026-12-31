import * as THREE from 'three';
import { STORE_GLSL, storeOpen } from './storePlan';

/**
 * Point lights in this game cast no shadows (six shadow cubes each would sink a phone), so on their own they
 * shine straight through masonry. This gives every one of them walls instead: the lighthouse is a cylinder, two
 * boxes and a few openings, which is little enough to test per pixel. A light reaches a surface only if the
 * straight line between them passes through a doorway, a window, the stair hole or the open air.
 *
 * Everything is in lighthouse space. `openLine` and the GLSL below are the same test written twice; keep them so.
 */
const R = 2.9; // just inside the masonry
const R_OUT2 = 3.6 * 3.6; // the annexes open into the tower inside this radius
const GROUND = -0.12;
/** Under this there is no oil store, only the island, and the sea with its boats. */
const CELLAR = -4.2;
const FRONT = -5.38;
const TOP = 17.2;
const SHED = { lo: [2.5, -60, -6.4], hi: [6.3, 2.85, 1.75] };
const BED = { lo: [-1.45, -60, -6.25], hi: [1.45, 2.55, -2.5] };

export interface DoorsOpen {
  /** Entrance, bedroom, stair shed, oil store: 0 shut, 1 open. */
  x: number;
  y: number;
  z: number;
  w: number;
}

type P3 = { x: number; y: number; z: number };

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const band = (v: number, half: number) => 1 - smooth(half - 0.03, half + 0.09, Math.abs(v));

function towerWall(c: P3): number {
  if (c.y > TOP || c.y < GROUND) return 1;
  const side = Math.abs(c.x) > Math.abs(c.z) ? (c.x > 0 ? band(c.z, 0.5) : 0) : band(c.x, c.z > 0 ? 0.55 : 0.5);
  return side * (1 - smooth(2.08, 2.2, c.y));
}

function annexWall(c: P3): number {
  if (c.y < GROUND || c.x * c.x + c.z * c.z < R_OUT2) return 1;
  if (c.x > 6.2) return band(c.z + 1.2, 0.38) * band(c.y - 1.84, 0.28);
  if (c.z < -6.2 && c.x < 1.5) return band(c.x - 0.45, 0.32) * band(c.y - 1.6, 0.3);
  return 0;
}

/** How much of a light at `a` reaches `b`: 1 in the clear, 0 behind stone. */
export function openLine(a: P3, b: P3, doors: DoorsOpen): number {
  const ra = a.x * a.x + a.z * a.z;
  const rb = b.x * b.x + b.z * b.z;
  if (Math.max(ra, rb) < R * R && a.y > GROUND && b.y > GROUND && a.y < TOP === b.y < TOP) return 1;
  const d = { x: b.x - a.x + 1e-5, y: b.y - a.y + 1e-5, z: b.z - a.z + 1e-5 };
  const at = (t: number): P3 => ({ x: a.x + d.x * t, y: a.y + d.y * t, z: a.z + d.z * t });
  let g = 1;

  let t = (GROUND - a.y) / d.y;
  if (t > 0 && t < 1) {
    const c = at(t);
    if (c.z < 6.3) g *= band(c.x - 4.3, 0.55) * band(c.z + 2.5, 1.95);
  }
  t = (TOP - a.y) / d.y;
  if (t > 0 && t < 1) {
    const c = at(t);
    const r = Math.hypot(c.x, c.z);
    if (r < 4.12) g *= r > 1.72 && r < 2.8 && (c.x * 0.866 + c.z * 0.5) / r > 0.25 ? 1 : 0;
  }

  const A = d.x * d.x + d.z * d.z;
  const B = a.x * d.x + a.z * d.z;
  const disc = B * B - A * (ra - R * R);
  if (disc > 0) {
    const s = Math.sqrt(disc);
    for (const u of [(-B - s) / A, (-B + s) / A]) if (u > 0 && u < 1) g *= towerWall(at(u));
  }

  for (const box of [SHED, BED]) {
    let t0 = -1e9;
    let t1 = 1e9;
    (['x', 'y', 'z'] as const).forEach((k, i) => {
      const n = (box.lo[i] - a[k]) / d[k];
      const f = (box.hi[i] - a[k]) / d[k];
      t0 = Math.max(t0, Math.min(n, f));
      t1 = Math.min(t1, Math.max(n, f));
    });
    if (t0 < t1) {
      if (t0 > 0 && t0 < 1) g *= annexWall(at(t0));
      if (t1 > 0 && t1 < 1) g *= annexWall(at(t1));
    }
  }

  // The leaves of the doors themselves
  t = (2.75 - a.z) / d.z;
  if (t > 0 && t < 1) {
    const c = at(t);
    if (c.y > GROUND && c.y < 2.2) g *= 1 - band(c.x, 0.6) * (1 - doors.x);
  }
  t = (-2.76 - a.z) / d.z;
  if (t > 0 && t < 1) {
    const c = at(t);
    if (c.y > GROUND && c.y < 2.2) g *= 1 - band(c.x, 0.55) * (1 - doors.y);
  }
  t = (2.76 - a.x) / d.x;
  if (t > 0 && t < 1) {
    const c = at(t);
    if (c.y > GROUND && c.y < 2.2) g *= 1 - band(c.z, 0.55) * (1 - doors.z);
  }
  // Below ground: the front wall of the oil store, and the walls in it
  t = (FRONT - a.z) / d.z;
  if (t > 0 && t < 1) {
    const c = at(t);
    if (c.y < GROUND && c.y > CELLAR && c.x > -5 && c.x < 6.6) g *= band(c.x - 4.3, 0.55) * (1 - smooth(-1.32, -1.2, c.y)) * doors.w;
  }
  if (Math.max(a.y, b.y) < GROUND && Math.min(a.y, b.y) > CELLAR && !storeOpen(a, b)) g = 0;
  return g;
}

const f = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);
const v3 = (a: number[]) => `vec3(${a.map(f).join(', ')})`;

const GLSL = /* glsl */ `
#if NUM_POINT_LIGHTS > 1
${STORE_GLSL}uniform vec4 uWallAt;
uniform vec4 uWallTurn;
uniform vec4 uWallDoors;
float wallBand( float v, float h ) { return 1.0 - smoothstep( h - 0.03, h + 0.09, abs( v ) ); }
float wallTower( vec3 c ) {
  if ( c.y > ${f(TOP)} || c.y < ${f(GROUND)} ) return 1.0;
  float side = abs( c.x ) > abs( c.z )
    ? ( c.x > 0.0 ? wallBand( c.z, 0.5 ) : 0.0 )
    : wallBand( c.x, c.z > 0.0 ? 0.55 : 0.5 );
  return side * ( 1.0 - smoothstep( 2.08, 2.2, c.y ) );
}
float wallAnnex( vec3 c ) {
  if ( c.y < ${f(GROUND)} || dot( c.xz, c.xz ) < ${f(R_OUT2)} ) return 1.0;
  if ( c.x > 6.2 ) return wallBand( c.z + 1.2, 0.38 ) * wallBand( c.y - 1.84, 0.28 );
  if ( c.z < -6.2 && c.x < 1.5 ) return wallBand( c.x - 0.45, 0.32 ) * wallBand( c.y - 1.6, 0.3 );
  return 0.0;
}
float wallBox( vec3 a, vec3 d, vec3 lo, vec3 hi ) {
  vec3 n = ( lo - a ) / d;
  vec3 m = ( hi - a ) / d;
  vec3 p = min( n, m );
  vec3 q = max( n, m );
  float t0 = max( p.x, max( p.y, p.z ) );
  float t1 = min( q.x, min( q.y, q.z ) );
  float g = 1.0;
  if ( t0 < t1 ) {
    if ( t0 > 0.0 && t0 < 1.0 ) g *= wallAnnex( a + d * t0 );
    if ( t1 > 0.0 && t1 < 1.0 ) g *= wallAnnex( a + d * t1 );
  }
  return g;
}
vec3 wallSpace( vec3 v ) {
  vec3 w = v * mat3( viewMatrix ) + cameraPosition - uWallAt.xyz;
  return vec3( w.x * uWallTurn.x - w.z * uWallTurn.y, w.y, w.x * uWallTurn.y + w.z * uWallTurn.x );
}
float wallOpenLine( vec3 lightView, vec3 surfaceView ) {
  if ( uWallAt.w < 0.5 ) return 1.0;
  vec3 a = wallSpace( lightView );
  vec3 b = wallSpace( surfaceView );
  float ra = dot( a.xz, a.xz );
  float rb = dot( b.xz, b.xz );
  if ( max( ra, rb ) < ${f(R * R)} && min( a.y, b.y ) > ${f(GROUND)} && ( a.y < ${f(TOP)} ) == ( b.y < ${f(TOP)} ) ) return 1.0;
  vec3 d = b - a + 1e-5;
  float g = 1.0;
  float t = ( ${f(GROUND)} - a.y ) / d.y;
  if ( t > 0.0 && t < 1.0 ) {
    vec3 c = a + d * t;
    if ( c.z < 6.3 ) g *= wallBand( c.x - 4.3, 0.55 ) * wallBand( c.z + 2.5, 1.95 );
  }
  t = ( ${f(TOP)} - a.y ) / d.y;
  if ( t > 0.0 && t < 1.0 ) {
    vec3 c = a + d * t;
    float r = length( c.xz );
    if ( r < 4.12 ) g *= ( r > 1.72 && r < 2.8 && ( c.x * 0.866 + c.z * 0.5 ) / r > 0.25 ) ? 1.0 : 0.0;
  }
  float A = dot( d.xz, d.xz );
  float B = dot( a.xz, d.xz );
  float disc = B * B - A * ( ra - ${f(R * R)} );
  if ( disc > 0.0 ) {
    float s = sqrt( disc );
    float u0 = ( - B - s ) / A;
    float u1 = ( - B + s ) / A;
    if ( u0 > 0.0 && u0 < 1.0 ) g *= wallTower( a + d * u0 );
    if ( u1 > 0.0 && u1 < 1.0 ) g *= wallTower( a + d * u1 );
  }
  if ( g < 0.003 ) return 0.0;
  g *= wallBox( a, d, ${v3(SHED.lo)}, ${v3(SHED.hi)} );
  g *= wallBox( a, d, ${v3(BED.lo)}, ${v3(BED.hi)} );
  // A leaf is not in its own shadow: it is a hand thick, and its near face lies on the wrong side of the line
  #ifndef DOOR_LEAF
  t = ( 2.75 - a.z ) / d.z;
  if ( t > 0.0 && t < 1.0 ) {
    vec3 c = a + d * t;
    if ( c.y > ${f(GROUND)} && c.y < 2.2 ) g *= 1.0 - wallBand( c.x, 0.6 ) * ( 1.0 - uWallDoors.x );
  }
  t = ( -2.76 - a.z ) / d.z;
  if ( t > 0.0 && t < 1.0 ) {
    vec3 c = a + d * t;
    if ( c.y > ${f(GROUND)} && c.y < 2.2 ) g *= 1.0 - wallBand( c.x, 0.55 ) * ( 1.0 - uWallDoors.y );
  }
  t = ( 2.76 - a.x ) / d.x;
  if ( t > 0.0 && t < 1.0 ) {
    vec3 c = a + d * t;
    if ( c.y > ${f(GROUND)} && c.y < 2.2 ) g *= 1.0 - wallBand( c.z, 0.55 ) * ( 1.0 - uWallDoors.z );
  }
  #endif
  t = ( ${f(FRONT)} - a.z ) / d.z;
  if ( t > 0.0 && t < 1.0 ) {
    vec3 c = a + d * t;
    if ( c.y < ${f(GROUND)} && c.y > ${f(CELLAR)} && c.x > -5.0 && c.x < 6.6 ) {
      g *= wallBand( c.x - 4.3, 0.55 ) * ( 1.0 - smoothstep( -1.32, -1.2, c.y ) );
      #ifndef DOOR_LEAF
        g *= uWallDoors.w;
      #endif
    }
  }
  if ( max( a.y, b.y ) < ${f(GROUND)} && min( a.y, b.y ) > ${f(CELLAR)} ) g *= storeOpenLine( a, b );
  return g;
}
#endif
`;

const CALL = 'getPointLightInfo( pointLight, geometryPosition, directLight );';

// Plain objects on purpose: three clones vectors per material but passes these by reference, so one write moves all.
const wallAt = { x: 0, y: 0, z: 0, w: 0 };
const wallTurn = { x: 1, y: 0, z: 0, w: 0 };
const wallDoors: DoorsOpen = { x: 0, y: 0, z: 0, w: 0 };
let installed = false;

/** Must run before any lit material is compiled. */
export function installLightWalls(): void {
  if (installed) return;
  const begin = THREE.ShaderChunk.lights_fragment_begin;
  if (!begin.includes(CALL)) {
    console.error('three.js changed its light loop: lamps will shine through walls again');
    return;
  }
  installed = true;
  THREE.ShaderChunk.lights_fragment_begin = begin.replace(
    CALL,
    `${CALL}
		#if NUM_POINT_LIGHTS > 1
		if ( directLight.visible ) {
			directLight.color *= wallOpenLine( pointLight.position, geometryPosition );
			directLight.visible = directLight.color != vec3( 0.0 );
		}
		#endif`,
  );
  THREE.ShaderChunk.lights_pars_begin += GLSL;
  for (const lib of ['standard', 'physical', 'lambert', 'phong'] as const) {
    const u = THREE.ShaderLib[lib].uniforms as Record<string, THREE.IUniform>;
    u.uWallAt = { value: wallAt };
    u.uWallTurn = { value: wallTurn };
    u.uWallDoors = { value: wallDoors };
  }
}

export function placeLightWalls(pos: THREE.Vector3, yaw: number): void {
  Object.assign(wallAt, { x: pos.x, y: pos.y, z: pos.z, w: 1 });
  wallTurn.x = Math.cos(yaw);
  wallTurn.y = Math.sin(yaw);
}

export function removeLightWalls(): void {
  wallAt.w = 0;
}

export function setDoorsOpen(entrance: number, bedroom: number, stair: number, store: number): void {
  Object.assign(wallDoors, { x: entrance, y: bedroom, z: stair, w: store });
}

/**
 * A lantern held out at arm's length can end up inside a wall. Draw its light back toward the eye until
 * the two can see each other. Both points are in lighthouse space; the result is written to `light`.
 */
export function drawBack(eye: P3, light: P3): void {
  const from = { x: light.x, y: light.y, z: light.z };
  for (const k of [1, 0.7, 0.45, 0.2, 0]) {
    light.x = eye.x + (from.x - eye.x) * k;
    light.y = eye.y + (from.y - eye.y) * k;
    light.z = eye.z + (from.z - eye.z) * k;
    if (openLine(eye, light, wallDoors) > 0.6) return;
  }
}
