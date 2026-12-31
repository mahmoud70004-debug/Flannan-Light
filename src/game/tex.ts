import * as THREE from 'three';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function texHash(a: number, b: number): number {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263)) & 0x7fffffff;
  h = Math.imul(h ^ (h >>> 13), 1274126177) & 0x7fffffff;
  return (h & 0xffff) / 65535.0;
}

function vnoise(x: number, y: number, cell: number, size: number, seed: number): number {
  const n = Math.max(1, Math.floor(size / cell));
  const gx = Math.floor(x / cell);
  const gy = Math.floor(y / cell);
  let fx = (x - gx * cell) / cell;
  let fy = (y - gy * cell) / cell;
  fx = fx * fx * (3.0 - 2.0 * fx);
  fy = fy * fy * (3.0 - 2.0 * fy);
  const wx0 = ((gx % n) + n) % n;
  const wx1 = (wx0 + 1) % n;
  const wy0 = ((gy % n) + n) % n;
  const wy1 = (wy0 + 1) % n;
  const a = texHash(wx0 + seed * 131, wy0 + seed * 71);
  const b = texHash(wx1 + seed * 131, wy0 + seed * 71);
  const c = texHash(wx0 + seed * 131, wy1 + seed * 71);
  const d = texHash(wx1 + seed * 131, wy1 + seed * 71);
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
}

function fbm2(x: number, y: number, size: number, baseCell: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let cell = baseCell;
  for (let i = 0; i < octaves; i++) {
    sum += amp * vnoise(x, y, Math.max(2, cell), size, seed + i * 19);
    norm += amp;
    amp *= 0.5;
    cell = Math.floor(cell * 0.5);
  }
  return sum / Math.max(norm, 1e-5);
}

export interface TexEntry {
  data: Float32Array;
  size: number;
  texture: THREE.Texture;
  /** The slope that was scanned with it, where it was. */
  slope?: THREE.Texture;
}

/** Scanned surfaces (tools/surfaces/make.py), by the name they are asked for. Until they are here, or if they never come, the drawn ones do. */
const scanned = new Map<string, TexEntry>();
const SCANS = ['masonry', 'bricks', 'flagstone', 'planks', 'plaster', 'rough', 'burlap', 'linen', 'wool', 'rock', 'island_turf', 'timber', 'iron', 'stone'] as const;

async function readScan(url: string): Promise<TexEntry> {
  const img = await new THREE.ImageLoader().loadAsync(url);
  const size = img.width;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const px = g.getImageData(0, 0, size, size).data;
  const data = new Float32Array(0);
  const tone = new Uint8Array(size * size * 4);
  const slope = new Uint8Array(size * size * 4);
  for (let i = 0; i < px.length; i += 4) {
    tone[i] = tone[i + 1] = tone[i + 2] = px[i + 2];
    const x = px[i] / 127.5 - 1;
    const y = px[i + 1] / 127.5 - 1;
    slope[i] = px[i];
    slope[i + 1] = px[i + 1];
    slope[i + 2] = Math.round((Math.sqrt(Math.max(0.05, 1 - x * x - y * y)) * 0.5 + 0.5) * 255);
    tone[i + 3] = slope[i + 3] = 255;
  }
  const make = (bytes: Uint8Array, space: THREE.ColorSpace) => {
    const t = new THREE.DataTexture(bytes, size, size, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 4;
    t.colorSpace = space;
    t.needsUpdate = true;
    return t;
  };
  return { data, size, texture: make(tone, THREE.SRGBColorSpace), slope: make(slope, THREE.NoColorSpace) };
}

const texCache = new Map<string, TexEntry>();
const normCache = new Map<string, THREE.DataTexture>();

function makeTex(
  size: number,
  key: string,
  fn: (x: number, y: number) => number,
  smoothFilter = true,
): TexEntry {
  const cached = scanned.get(key.replace(/_v\d+$/, '')) ?? texCache.get(key);
  if (cached) return cached;
  const data = new Float32Array(size * size);
  const rgba = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = clamp(fn(x, y), 0, 1);
      const idx = y * size + x;
      data[idx] = v;
      const byte = Math.round(v * 255);
      rgba[idx * 4] = byte;
      rgba[idx * 4 + 1] = byte;
      rgba[idx * 4 + 2] = byte;
      rgba[idx * 4 + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(rgba, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = smoothFilter ? THREE.LinearFilter : THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  const entry = { data, size, texture: tex };
  texCache.set(key, entry);
  return entry;
}

function makeNormalMap(entry: TexEntry, key: string, strength: number): THREE.Texture {
  if (entry.slope) return entry.slope;
  const nk = `${key}:${strength}`;
  const cached = normCache.get(nk);
  if (cached) return cached;
  const { data, size } = entry;
  const rgba = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;
      // 3x3 Sobel gradient for smooth high-relief surface normals
      const tl = data[ym * size + xm];
      const t = data[ym * size + x];
      const tr = data[ym * size + xp];
      const l = data[y * size + xm];
      const r = data[y * size + xp];
      const bl = data[yp * size + xm];
      const b = data[yp * size + x];
      const br = data[yp * size + xp];
      const gx = (tr + 2 * r + br - (tl + 2 * l + bl)) * 0.25 * strength;
      const gy = (bl + 2 * b + br - (tl + 2 * t + tr)) * 0.25 * strength;
      const nx = -gx;
      const ny = -gy;
      const nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      const idx = (y * size + x) * 4;
      rgba[idx] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      rgba[idx + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      rgba[idx + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      rgba[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(rgba, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  normCache.set(nk, tex);
  return tex;
}

export const Tex = {
  /** Before anything is built of them. One that will not come is drawn instead, as they all once were. */
  async load(url: (path: string) => string): Promise<void> {
    await Promise.all(
      SCANS.map(async (k) => {
        if (scanned.has(k)) return;
        try {
          scanned.set(k, await readScan(url(`assets/textures/ground/${k}.webp`)));
        } catch (e) {
          console.error('A surface could not be loaded', k, e);
        }
      }),
    );
  },

  /** One of the scans by name, or what stands in for it. */
  scan(name: (typeof SCANS)[number], otherwise: () => TexEntry): TexEntry {
    return scanned.get(name) ?? otherwise();
  },

  linen(): TexEntry {
    return scanned.get('linen') ?? Tex.plaster();
  },

  wool(): TexEntry {
    return scanned.get('wool') ?? Tex.burlap();
  },

  // Coursed dressed ashlar granite blocks with beveled mortar seams & salt/rain weathering
  masonry(): TexEntry {
    const S = 256;
    return makeTex(S, 'masonry_v2', (x, y) => {
      const rowH = 32;
      const colW = 64;
      const row = Math.floor(y / rowH);
      const off = (row % 2) * 32;
      const rx = (x + off) % colW;
      const ry = y % rowH;
      const col = Math.floor(((x + off) % S) / colW);

      const jitter = (vnoise(x, y, 8, S, 3) - 0.5) * 1.4;
      const dEdge = Math.min(ry, rowH - ry, rx, colW - rx) + jitter * 0.45;

      const rainStreak = (vnoise(x, y * 0.25, 16, S, 5) - 0.5) * 0.16;
      const blockTone = (texHash(row * 17, col * 31) - 0.5) * 0.14;
      const chisel = (fbm2(x, y, S, 32, 4, 11) - 0.5) * 0.18;
      const grain = (texHash(x, y) - 0.5) * 0.035;

      if (dEdge < 1.6) {
        return 0.28 + chisel * 0.35 + rainStreak * 0.4;
      }
      const bevel = dEdge < 4.5 ? lerp(-0.12, 0.04, (dEdge - 1.6) / 2.9) : 0.0;
      const lichen = vnoise(x, y, 32, S, 29) > 0.72 ? -0.07 : 0.0;
      return 0.78 + blockTone + chisel + bevel + rainStreak + lichen + grain;
    });
  },

  // Deep coastal stone/brick courses with pitted mortar & weathered stone relief
  bricks(): TexEntry {
    const S = 256;
    return makeTex(S, 'bricks_v2', (x, y) => {
      const rowH = 24;
      const colW = 48;
      const row = Math.floor(y / rowH);
      const off = (row % 2) * 24;
      const rx = (x + off) % colW;
      const ry = y % rowH;
      const col = Math.floor(((x + off) % S) / colW);

      const edgeJitter = (vnoise(x, y, 6, S, 17) - 0.5) * 1.2;
      const dEdge = Math.min(ry, rowH - ry, rx, colW - rx) + edgeJitter * 0.4;

      const stoneNoise = (fbm2(x, y, S, 16, 4, 23) - 0.5) * 0.22;
      const dampRun = (vnoise(x, y * 0.35, 24, S, 37) - 0.5) * 0.14;
      const blockVar = (texHash(row * 29, col * 43) - 0.5) * 0.18;
      const pits = texHash(Math.floor(x / 2), Math.floor(y / 2)) > 0.94 ? -0.08 : 0.0;

      if (dEdge < 1.5) {
        return 0.18 + stoneNoise * 0.3;
      }
      const bevel = dEdge < 3.8 ? lerp(-0.1, 0.03, (dEdge - 1.5) / 2.3) : 0.0;
      return 0.48 + blockVar + stoneNoise + bevel + dampRun + pits;
    });
  },

  // Split North Atlantic slate flagstones with chipped joints & diagonal cleavage grain
  flagstone(): TexEntry {
    const S = 256;
    return makeTex(S, 'flagstone_v2', (x, y) => {
      const rowH = 42;
      const row = Math.floor(y / rowH);
      const colW = row % 3 === 0 ? 85 : 64;
      const off = (row * 29) % colW;
      const rx = (x + off) % colW;
      const ry = y % rowH;
      const col = Math.floor(((x + off) % S) / colW);

      const roughEdge = (vnoise(x, y, 8, S, 41) - 0.5) * 1.6;
      const dEdge = Math.min(ry, rowH - ry, rx, colW - rx) + roughEdge * 0.5;

      const slabVar = (texHash(row * 13, col * 53) - 0.5) * 0.2;
      const slateCleavage = Math.sin((x * 0.22 + y * 0.38) * 0.4 + vnoise(x, y, 24, S, 47) * 5.0) * 0.06;
      const detail = (fbm2(x, y, S, 24, 4, 53) - 0.5) * 0.18;

      if (dEdge < 1.9) {
        return 0.13 + detail * 0.25;
      }
      const chamfer = dEdge < 4.8 ? lerp(-0.11, 0.03, (dEdge - 1.9) / 2.9) : 0.0;
      return 0.52 + slabVar + slateCleavage + detail + chamfer;
    });
  },

  // Seasoned wide timber planks with cathedral wood grain, knots, bevel seams & iron nails
  planks(): TexEntry {
    const S = 256;
    return makeTex(S, 'planks_v2', (x, y) => {
      const plankW = 32;
      const plank = Math.floor(x / plankW);
      const px = x % plankW;
      const buttY = (y + (plank % 2) * 128) % S;

      // Cross butt-joint every 256px staggered
      const seamDist = Math.min(px, plankW - px, buttY, S - buttY);
      if (seamDist < 1.2) return 0.08;

      const plankShade = (texHash(plank, 7) - 0.5) * 0.18;
      const warp = vnoise(x, y, 32, S, 61) * 8.0 + vnoise(x, y, 16, S, 67) * 3.0;
      const ringCoord = Math.abs(px - plankW * 0.5) * 0.42 + warp;
      const rings = Math.sin(ringCoord * 0.85 + plank * 3.1) * 0.075;
      const fiber = Math.sin(x * 1.4 + warp * 0.6) * 0.03 + (vnoise(x * 2, y * 0.25, 8, S, 71) - 0.5) * 0.08;

      // Subtle knot per plank
      const ky = Math.floor(texHash(plank, 99) * 180 + 36);
      const kx = Math.floor(texHash(plank, 45) * 14 + 9);
      const kDist = Math.hypot((px - kx) * 1.7, (y - ky) * 0.55);
      const knot = kDist < 9 ? -0.14 * (1.0 - kDist / 9) : 0.0;

      // Paired iron nail heads near butt seam
      const ny = buttY < 16 ? buttY : S - buttY;
      const nailSpot = ny > 5 && ny < 9 && (Math.abs(px - 7) < 2.1 || Math.abs(px - (plankW - 7)) < 2.1);
      const nail = nailSpot ? -0.22 : 0.0;

      const bevel = seamDist < 3.0 ? lerp(-0.09, 0.01, (seamDist - 1.2) / 1.8) : 0.0;
      return 0.47 + plankShade + rings + fiber + knot + nail + bevel;
    });
  },

  // Aged hand-troweled limewash plaster with damp patches & hairline fractures
  plaster(): TexEntry {
    const S = 256;
    return makeTex(S, 'plaster_v2', (x, y) => {
      const trowel = (fbm2(x, y, S, 48, 4, 83) - 0.5) * 0.18;
      const micro = (vnoise(x, y, 6, S, 89) - 0.5) * 0.06;
      const crackField = Math.abs(fbm2(x + vnoise(x, y, 16, S, 91) * 12, y, S, 24, 3, 97) - 0.5);
      const crack = crackField < 0.024 ? -(0.024 - crackField) * 7.5 : 0.0;
      const peel = vnoise(x, y, 24, S, 101) > 0.78 ? -0.09 : 0.0;
      return 0.78 + trowel + micro + crack + peel;
    });
  },

  // Coarse woven jute/hemp burlap with visible warp & weft ridges
  burlap(): TexEntry {
    const S = 128;
    return makeTex(S, 'burlap_v2', (x, y) => {
      const pitch = 4;
      const tx = (x % pitch) / pitch;
      const ty = (y % pitch) / pitch;
      const cellX = Math.floor(x / pitch);
      const cellY = Math.floor(y / pitch);
      const alt = (cellX + cellY) % 2 === 0;
      const warp = Math.sin(tx * Math.PI);
      const weft = Math.sin(ty * Math.PI);
      const thread = alt ? warp * 0.8 + weft * 0.25 : weft * 0.8 + warp * 0.25;
      const slub = (vnoise(x, y, 16, S, 107) - 0.5) * 0.14;
      const seam = x % 64 < 2 || y % 64 < 2 ? -0.14 : 0.0;
      return 0.44 + thread * 0.24 + slub + seam;
    });
  },

  // Forged cast iron with hammered scale, brushed wear & riveted plate seam
  rough(): TexEntry {
    const S = 256;
    return makeTex(S, 'rough_v2', (x, y) => {
      const hammer = (fbm2(x, y, S, 24, 4, 113) - 0.5) * 0.16;
      const brush = (vnoise(x * 0.5, y * 2.0, 12, S, 127) - 0.5) * 0.07;
      const pit = texHash(Math.floor(x / 2), Math.floor(y / 2)) > 0.95 ? -0.09 : 0.0;
      const seam = x % 128 < 2 || y % 128 < 2 ? -0.08 : 0.0;
      return 0.36 + hammer + brush + pit + seam;
    });
  },

  // Stratified North Atlantic basalt rock with angular fractures & water seepage
  rock(): TexEntry {
    const S = 256;
    return makeTex(S, 'rock_v3', (x, y) => {
      const warp = vnoise(x, y, 32, S, 13) * 24.0 + vnoise(x, y, 16, S, 15) * 9.0;
      const strata = Math.sin(((y + warp) / S) * Math.PI * 12.0) * 0.11;
      const broad = (fbm2(x, y, S, 64, 4, 1) - 0.5) * 0.34;
      const seep = (vnoise(x, y * 0.2, 12, S, 19) - 0.5) * 0.14;
      const ridge1 = Math.abs(vnoise(x, y, 16, S, 11) - 0.5);
      const ridge2 = Math.abs(vnoise(x * 1.4, y, 8, S, 27) - 0.5);
      const fissure = ridge1 < 0.04 ? -(0.04 - ridge1) * 4.5 : 0.0;
      const microCrack = ridge2 < 0.028 ? -(0.028 - ridge2) * 3.0 : 0.0;
      return 0.47 + strata + broad + seep + fissure + microCrack;
    });
  },

  // Stone as a painter would lay it in: short flat dabs, one over another, each of one tone
  dabs(): TexEntry {
    const S = 256;
    return makeTex(S, 'dabs_v2', (x, y) => {
      let tone = 0.5;
      let top = -1;
      for (const [cw, ch, seed] of [[32, 16, 3], [16, 8, 41]] as const) {
        const gx = Math.floor(x / cw);
        const gy = Math.floor(y / ch);
        for (let j = -1; j <= 1; j++) {
          for (let i = -1; i <= 1; i++) {
            const nx = S / cw;
            const ny = S / ch;
            const cx = (((gx + i) % nx) + nx) % nx;
            const cy = (((gy + j) % ny) + ny) % ny;
            const h = (k: number) => texHash(cx * 7 + seed + k * 31, cy * 13 + seed * 3 + k * 17);
            const rank = h(1) + (seed === 41 ? 0.12 : 0);
            if (rank <= top || (seed === 41 && h(5) > 0.62)) continue;
            const dx = x - (gx + i + 0.5 + (h(2) - 0.5) * 0.7) * cw;
            const dy = y - (gy + j + 0.5 + (h(3) - 0.5) * 0.7) * ch;
            const a = (h(4) - 0.5) * 0.9;
            const u = dx * Math.cos(a) + dy * Math.sin(a);
            const v = -dx * Math.sin(a) + dy * Math.cos(a);
            if (Math.abs(u) > cw * 0.72 || Math.abs(v) > ch * 0.62) continue;
            top = rank;
            tone = 0.34 + h(6) * 0.36 + (u / cw) * 0.1;
          }
        }
      }
      return tone + (texHash(x, y) - 0.5) * 0.07;
    });
  },

  // Storm-swept Hebridean island turf with heather clumps, grass tufts & scree pebbles
  islandTurf(): TexEntry {
    const S = 256;
    return makeTex(S, 'island_turf_v2', (x, y) => {
      const n1 = (fbm2(x, y, S, 48, 4, 21) - 0.5) * 0.3;
      const windBlades = Math.sin(x * 0.45 + y * 0.22 + vnoise(x, y, 16, S, 25) * 4.0) * 0.055;
      const heather = vnoise(x, y, 12, S, 29) > 0.65 ? -0.1 : 0.04;
      const pebble = texHash(Math.floor(x / 2), Math.floor(y / 2)) > 0.95 ? 0.11 : 0.0;
      return 0.46 + n1 + windBlades + heather + pebble;
    });
  },

  islandMaterial(): THREE.MeshStandardMaterial {
    const cliffEntry = Tex.rock();
    const turfEntry = Tex.islandTurf();
    const cliffNorm = makeNormalMap(cliffEntry, 'rock_v3', 2.4);
    const turfNorm = makeNormalMap(turfEntry, 'island_turf_v2', 1.35);

    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0.95, 0.96, 0.98),
      map: cliffEntry.texture,
      normalMap: cliffNorm,
      normalScale: new THREE.Vector2(1.05, 1.05),
      roughness: 0.92,
      metalness: 0.0,
      shadowSide: THREE.DoubleSide,
      vertexColors: true,
    });

    mat.customProgramCacheKey = () => 'island_coastal_terrain_v3';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTurfMap = { value: turfEntry.texture };
      shader.uniforms.uTurfNormalMap = { value: turfNorm };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vTerrainWPos;
          varying vec3 vTerrainWNorm;`,
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vec4 terWp = modelMatrix * vec4(transformed, 1.0);
          vTerrainWPos = terWp.xyz;
          vec3 terWnRaw = mat3(modelMatrix) * objectNormal;
          vTerrainWNorm = length(terWnRaw) > 0.0001 ? normalize(terWnRaw) : vec3(0.0, 1.0, 0.0);`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform sampler2D uTurfMap;
          uniform sampler2D uTurfNormalMap;
          varying vec3 vTerrainWPos;
          varying vec3 vTerrainWNorm;

          vec3 tWeights(vec3 wn) {
            vec3 an = pow(abs(wn), vec3(4.0));
            return an / max(an.x + an.y + an.z, 0.0001);
          }
          float tHash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
          }
          float tNoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(tHash(i), tHash(i + vec2(1.0, 0.0)), f.x),
              mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), f.x),
              f.y
            );
          }
          // Three pictures from three sides, eighteen looks in all for one point of ground, and on the level nearly all of
          // them for nothing. A side that would not show is not asked. The slopes are worked out first, outside of any
          // choice, or the pictures would lose their distance.
          vec3 tDx;
          vec3 tDy;
          vec4 tSide(sampler2D tex, vec2 uv, vec2 dx, vec2 dy) {
            return textureGrad(tex, uv, dx, dy);
          }
          float triScalar(sampler2D tex, vec3 wp, vec3 wn, float s) {
            vec3 an = tWeights(wn);
            float r = 0.0;
            if (an.x > 0.004) r += tSide(tex, wp.zy * s, tDx.zy * s, tDy.zy * s).r * an.x;
            if (an.y > 0.004) r += tSide(tex, wp.xz * s, tDx.xz * s, tDy.xz * s).r * an.y;
            if (an.z > 0.004) r += tSide(tex, wp.xy * s, tDx.xy * s, tDy.xy * s).r * an.z;
            return r;
          }
          vec3 triNormalSample(sampler2D ntex, vec3 wp, vec3 wn, float s, vec2 nScale) {
            vec3 nrm = length(wn) > 0.0001 ? normalize(wn) : vec3(0.0, 1.0, 0.0);
            vec3 an = tWeights(nrm);
            vec3 tX = an.x > 0.004 ? tSide(ntex, wp.zy * s, tDx.zy * s, tDy.zy * s).xyz * 2.0 - 1.0 : vec3(0.0);
            vec3 tY = an.y > 0.004 ? tSide(ntex, wp.xz * s, tDx.xz * s, tDy.xz * s).xyz * 2.0 - 1.0 : vec3(0.0);
            vec3 tZ = an.z > 0.004 ? tSide(ntex, wp.xy * s, tDx.xy * s, tDy.xy * s).xyz * 2.0 - 1.0 : vec3(0.0);
            tX.xy *= nScale;
            tY.xy *= nScale;
            tZ.xy *= nScale;
            vec3 res = nrm + vec3(0.0, tX.y, tX.x) * an.x + vec3(tY.x, 0.0, tY.y) * an.y + vec3(tZ.x, tZ.y, 0.0) * an.z;
            return length(res) > 0.0001 ? normalize(res) : nrm;
          }`,
        )
        .replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
            tDx = dFdx(vTerrainWPos);
            tDy = dFdy(vTerrainWPos);
            float macroA = tNoise(vTerrainWPos.xz * 0.085);
            float macroB = tNoise(vTerrainWPos.xz * 0.27 + vec2(5.3, 1.9));
            float macro = macroA * 0.6 + macroB * 0.4;

            float slopeMask = smoothstep(0.52, 0.78, vTerrainWNorm.y) * smoothstep(2.1, 5.0, vTerrainWPos.y);
            // Rich peaty scree band along the transition between turf and bare basalt
            float screeBand = smoothstep(0.32, 0.56, slopeMask) * (1.0 - smoothstep(0.56, 0.85, slopeMask));

            float strata = sin(vTerrainWPos.y * 2.3 + macroA * 2.6) * 0.08;
            float cliffVal = 0.0;
            if (slopeMask < 0.999) {
              float cliffFine = triScalar(map, vTerrainWPos, vTerrainWNorm, 0.25);
              float cliffCoarse = triScalar(map, vTerrainWPos + vec3(4.1, 1.7, 2.9), vTerrainWNorm, 0.08);
              cliffVal = clamp((cliffFine * 0.62 + cliffCoarse * 0.38) + strata, 0.14, 1.15);
            }
            float turfVal = 0.0;
            if (slopeMask > 0.001) {
              float turfFine = triScalar(uTurfMap, vTerrainWPos, vTerrainWNorm, 0.32);
              float turfCoarse = triScalar(uTurfMap, vTerrainWPos + vec3(9.4, 0.0, 3.2), vTerrainWNorm, 0.09);
              turfVal = turfFine * 0.58 + turfCoarse * 0.42;
            }

            float albedoVal = mix(cliffVal * 0.86, turfVal * 1.14, slopeMask);
            albedoVal = mix(albedoVal, albedoVal * 0.72, screeBand * 0.55);
            albedoVal *= 0.78 + macro * 0.44;

            // Dark glistening tidal splash & salt-spray belt near the sea
            float wetZone = 1.0 - smoothstep(0.25, 4.1, vTerrainWPos.y + macroB * 0.8);
            albedoVal *= mix(1.0, 0.44, wetZone);
            diffuseColor.rgb *= vec3(albedoVal);
          #endif`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = roughness;
          float wetSpray = 1.0 - smoothstep(0.2, 3.9, vTerrainWPos.y);
          roughnessFactor = mix(roughnessFactor, 0.26, wetSpray);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#ifdef USE_NORMALMAP_TANGENTSPACE
            float slopeN = smoothstep(0.52, 0.78, vTerrainWNorm.y) * smoothstep(2.1, 5.0, vTerrainWPos.y);
            vec3 nCliff = slopeN < 0.999 ? triNormalSample(normalMap, vTerrainWPos, vTerrainWNorm, 0.25, normalScale) : vec3(0.0, 1.0, 0.0);
            vec3 nTurf = slopeN > 0.001 ? triNormalSample(uTurfNormalMap, vTerrainWPos, vTerrainWNorm, 0.32, normalScale * 0.78) : vec3(0.0, 1.0, 0.0);
            vec3 worldN = normalize(mix(nCliff, nTurf, slopeN));
            #ifdef DOUBLE_SIDED
              worldN *= faceDirection;
            #endif
            normal = normalize((viewMatrix * vec4(worldN, 0.0)).xyz);
          #endif`,
        );
    };
    return mat;
  },

  material(
    entry: TexEntry,
    key: string,
    tileM: number,
    tint = 1.0,
    normalStrength = 0.0,
    vertexColors = false,
    indirectScale = 1.0,
    anchor: THREE.Matrix4 | null = null,
  ): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(tint, tint, tint),
      map: entry.texture,
      roughness: 0.94,
      metalness: 0.0,
      shadowSide: THREE.DoubleSide,
      vertexColors,
    });
    if (normalStrength > 0) {
      mat.normalMap = makeNormalMap(entry, key, normalStrength);
      mat.normalScale = new THREE.Vector2(1.05, 1.05);
    }
    const invTile = 1.0 / tileM;
    const hasNorm = normalStrength > 0 ? 1 : 0;
    mat.customProgramCacheKey = () => `triplanar_v5_${invTile.toFixed(4)}_${hasNorm}_${indirectScale.toFixed(2)}${anchor ? '_anchored' : ''}`;
    mat.userData.anchored = anchor !== null;
    mat.userData.anchorTo = (at: THREE.Matrix4) => this.material(entry, key, tileM, tint, normalStrength, vertexColors, indirectScale, at);
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTriScale = { value: invTile };
      shader.uniforms.uIndirectScale = { value: indirectScale };
      if (anchor) shader.uniforms.uTriAnchor = { value: anchor };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          ${anchor ? 'uniform mat4 uTriAnchor;' : ''}
          varying vec3 vTriWorldPos;
          varying vec3 vTriWorldNorm;`,
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vec4 triWp = ${anchor ? 'uTriAnchor' : 'modelMatrix'} * vec4(transformed, 1.0);
          vTriWorldPos = triWp.xyz;
          vec3 triWnRaw = mat3(${anchor ? 'uTriAnchor' : 'modelMatrix'}) * objectNormal;
          vTriWorldNorm = length(triWnRaw) > 0.0001 ? normalize(triWnRaw) : vec3(0.0, 1.0, 0.0);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uTriScale;
          ${anchor ? 'uniform mat4 uTriAnchor;\n          uniform mat4 modelMatrix;' : ''}
          uniform float uIndirectScale;
          varying vec3 vTriWorldPos;
          varying vec3 vTriWorldNorm;
          vec3 triWeights(vec3 wn) {
            vec3 an = pow(abs(wn), vec3(4.0));
            return an / max(an.x + an.y + an.z, 0.0001);
          }
          float mHash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
          }
          float mNoise(vec2 p) {
            vec2 i = floor(p);
            vec2 f = fract(p);
            f = f * f * (3.0 - 2.0 * f);
            return mix(
              mix(mHash(i), mHash(i + vec2(1.0, 0.0)), f.x),
              mix(mHash(i + vec2(0.0, 1.0)), mHash(i + vec2(1.0, 1.0)), f.x),
              f.y
            );
          }
          float triMacroWeather(vec3 wp, vec3 wn) {
            vec3 an = triWeights(wn);
            float nx = mNoise(wp.zy * 0.42);
            float ny = mNoise(wp.xz * 0.42 + vec2(3.7, 8.1));
            float nz = mNoise(wp.xy * 0.42 + vec2(7.3, 2.4));
            float coarse = nx * an.x + ny * an.y + nz * an.z;
            float streak = mNoise(vec2(wp.x + wp.z, wp.y * 0.25) * 0.85);
            return coarse * 0.65 + streak * 0.35;
          }
          vec4 sampleTriplanar(sampler2D tex, vec3 wp, vec3 wn, float s) {
            vec3 an = triWeights(wn);
            vec4 tx = texture2D(tex, wp.zy * s);
            vec4 ty = texture2D(tex, wp.xz * s);
            vec4 tz = texture2D(tex, wp.xy * s);
            return tx * an.x + ty * an.y + tz * an.z;
          }
          vec3 sampleTriplanarNormal(sampler2D ntex, vec3 wp, vec3 wn, float s, vec2 nScale) {
            vec3 nrm = length(wn) > 0.0001 ? normalize(wn) : vec3(0.0, 1.0, 0.0);
            vec3 an = triWeights(nrm);
            vec3 tX = texture2D(ntex, wp.zy * s).xyz * 2.0 - 1.0;
            vec3 tY = texture2D(ntex, wp.xz * s).xyz * 2.0 - 1.0;
            vec3 tZ = texture2D(ntex, wp.xy * s).xyz * 2.0 - 1.0;
            tX.xy *= nScale;
            tY.xy *= nScale;
            tZ.xy *= nScale;
            vec3 dX = vec3(0.0, tX.y, tX.x);
            vec3 dY = vec3(tY.x, 0.0, tY.y);
            vec3 dZ = vec3(tZ.x, tZ.y, 0.0);
            vec3 res = nrm + dX * an.x + dY * an.y + dZ * an.z;
            return length(res) > 0.0001 ? normalize(res) : nrm;
          }`,
        )
        .replace(
          '#include <map_fragment>',
          `#ifdef USE_MAP
            vec4 sampledDiffuseColor = sampleTriplanar(map, vTriWorldPos, vTriWorldNorm, uTriScale);
            float macroW = triMacroWeather(vTriWorldPos, vTriWorldNorm);
            float microPatch = mNoise(vTriWorldPos.xz * 1.35 + vec2(vTriWorldPos.y * 0.45, -vTriWorldPos.y * 0.32));
            // Architectural macro weathering breaks up repetition across large stone, timber & plaster surfaces
            float weatherShade = 0.80 + macroW * 0.28 + microPatch * 0.12;
            diffuseColor *= sampledDiffuseColor;
            diffuseColor.rgb *= weatherShade;
          #endif`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = roughness;
          float dampSheen = mNoise(vTriWorldPos.xz * 0.75 + vTriWorldPos.y * 0.35);
          roughnessFactor = mix(roughnessFactor, 0.56, smoothstep(0.62, 0.92, dampSheen) * 0.45);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#ifdef USE_NORMALMAP_TANGENTSPACE
            vec3 worldN = sampleTriplanarNormal(normalMap, vTriWorldPos, vTriWorldNorm, uTriScale, normalScale);
            ${anchor ? 'worldN = mat3(modelMatrix) * (transpose(mat3(uTriAnchor)) * worldN);' : ''}
            #ifdef DOUBLE_SIDED
              worldN *= faceDirection;
            #endif
            normal = normalize((viewMatrix * vec4(worldN, 0.0)).xyz);
          #endif`,
        )
        .replace(
          '#include <aomap_fragment>',
          `#include <aomap_fragment>
          reflectedLight.indirectDiffuse *= uIndirectScale;
          reflectedLight.indirectSpecular *= uIndirectScale;`,
        );
    };
    return mat;
  },

  /**
   * The grain of these materials is laid out in the world, which is right for walls and wrong for anything that is
   * picked up or swung: it would slide through its own wood. This fixes the grain to each mesh as it stands now.
   */
  anchor(root: THREE.Object3D): void {
    root.updateWorldMatrix(true, true);
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const to = mesh.material.userData.anchorTo as ((m: THREE.Matrix4) => THREE.Material) | undefined;
      if (!to || mesh.material.userData.anchored) return;
      const was = mesh.material as THREE.MeshStandardMaterial;
      const now = to(mesh.matrixWorld.clone()) as THREE.MeshStandardMaterial;
      // Whatever was changed on it since it was made: a boat's hull and a horn are seen from both sides
      now.side = was.side;
      now.color.copy(was.color);
      now.roughness = was.roughness;
      now.metalness = was.metalness;
      if (mesh.userData.leaf) now.defines = { ...now.defines, DOOR_LEAF: '' };
      mesh.material = now;
    });
  },
};
