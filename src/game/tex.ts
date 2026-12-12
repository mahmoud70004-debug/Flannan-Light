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
  const n = Math.floor(size / cell);
  const gx = Math.floor(x / cell);
  const gy = Math.floor(y / cell);
  let fx = (x % cell) / cell;
  let fy = (y % cell) / cell;
  fx = fx * fx * (3.0 - 2.0 * fx);
  fy = fy * fy * (3.0 - 2.0 * fy);
  const a = texHash((gx % n) + seed * 131, (gy % n) + seed * 71);
  const b = texHash(((gx + 1) % n) + seed * 131, (gy % n) + seed * 71);
  const c = texHash((gx % n) + seed * 131, ((gy + 1) % n) + seed * 71);
  const d = texHash(((gx + 1) % n) + seed * 131, ((gy + 1) % n) + seed * 71);
  return lerp(lerp(a, b, fx), lerp(c, d, fx), fy);
}

interface TexEntry {
  data: Float32Array;
  size: number;
  texture: THREE.DataTexture;
}

const texCache = new Map<string, TexEntry>();
const normCache = new Map<string, THREE.DataTexture>();

function makeTex(size: number, key: string, fn: (x: number, y: number) => number): TexEntry {
  const cached = texCache.get(key);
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
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  const entry = { data, size, texture: tex };
  texCache.set(key, entry);
  return entry;
}

function makeNormalMap(entry: TexEntry, key: string, strength: number): THREE.DataTexture {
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
      const dx = (data[y * size + xp] - data[y * size + xm]) * strength;
      const dy = (data[yp * size + x] - data[ym * size + x]) * strength;
      const nx = -dx;
      const ny = -dy;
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
  tex.needsUpdate = true;
  normCache.set(nk, tex);
  return tex;
}

export const Tex = {
  masonry(): TexEntry {
    return makeTex(128, 'masonry', (x, y) => {
      const row = Math.floor(y / 16);
      const off = (row % 2) * 16;
      const bx = (x + off) % 32;
      const streak = (vnoise(x, 0, 8, 128, 5) - 0.5) * 0.16 + (vnoise(x, y, 32, 128, 9) - 0.5) * 0.1;
      if (y % 16 === 0 || bx === 0) return 0.42 + streak * 0.5;
      const block = 0.8 + (texHash(row, Math.floor((x + off) / 32)) - 0.5) * 0.12;
      const edge = y % 16 === 1 || bx === 1 ? -0.07 : 0.0;
      return block + edge + streak + (vnoise(x, y, 4, 128, 3) - 0.5) * 0.08 + (texHash(x, y) - 0.5) * 0.04;
    });
  },
  rock(): TexEntry {
    return makeTex(128, 'rock', (x, y) => {
      let v = 0.48 + (vnoise(x, y, 32, 128, 1) - 0.5) * 0.4 + (vnoise(x, y, 16, 128, 2) - 0.5) * 0.22;
      v += (vnoise(x, y, 4, 128, 4) - 0.5) * 0.14 + (texHash(x, y) - 0.5) * 0.06;
      const crack = Math.abs(vnoise(x, y, 16, 128, 7) - 0.5) + (texHash(x, y) - 0.5) * 0.02;
      if (crack < 0.012) v -= 0.22;
      return v;
    });
  },
  flagstone(): TexEntry {
    return makeTex(128, 'flagstone', (x, y) => {
      const row = Math.floor(y / 32);
      const off = (row % 2) * 21;
      const bx = (x + off) % 64;
      if (y % 32 === 0 || bx === 0) return 0.16;
      const slab = 0.5 + (texHash(row, Math.floor(((x + off) % 128) / 64)) - 0.5) * 0.18;
      return slab + (vnoise(x, y, 8, 128, 6) - 0.5) * 0.14 + (texHash(x, y) - 0.5) * 0.05;
    });
  },
  bricks(): TexEntry {
    return makeTex(64, 'bricks', (x, y) => {
      const row = Math.floor(y / 8);
      const off = (row % 2) * 8;
      const bx = (x + off) % 16;
      if (y % 8 === 0 || bx === 0) return 0.2;
      const base = 0.38 + texHash(row, Math.floor((x + off) / 16)) * 0.16;
      return base + (texHash(x, y) - 0.5) * 0.02;
    });
  },
  planks(): TexEntry {
    return makeTex(64, 'planks', (x, y) => {
      const plank = Math.floor(x / 16);
      if (x % 16 === 0) return 0.08;
      const base = 0.42 + texHash(plank, 7) * 0.16;
      const grain = Math.sin(y * 0.55 + plank * 2.3 + texHash(x, Math.floor(y / 8)) * 3.0) * 0.05;
      return base + grain * 0.7 + (texHash(x, y) - 0.5) * 0.02;
    });
  },
  burlap(): TexEntry {
    return makeTex(32, 'burlap', (x, y) => {
      let weave = (x + y) % 2 === 0 ? 0.07 : -0.04;
      if (x % 8 === 0 || y % 8 === 0) weave -= 0.1;
      return 0.55 + weave * 0.8 + (texHash(x, y) - 0.5) * 0.05;
    });
  },
  rough(): TexEntry {
    return makeTex(32, 'rough', (x, y) => {
      return 0.34 + (texHash(x, y) - 0.5) * 0.03 + (texHash(Math.floor(x / 4), Math.floor(y / 4)) - 0.5) * 0.07;
    });
  },
  plaster(): TexEntry {
    return makeTex(32, 'plaster', (x, y) => {
      return 0.8 + (texHash(Math.floor(x / 8), Math.floor(y / 8)) - 0.5) * 0.1 + (texHash(x, y) - 0.5) * 0.02;
    });
  },
  material(
    entry: TexEntry,
    key: string,
    tileM: number,
    tint = 1.0,
    normalStrength = 0.0,
    vertexColors = false,
  ): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(tint, tint, tint),
      map: entry.texture,
      roughness: 0.95,
      metalness: 0.0,
      vertexColors,
    });
    if (normalStrength > 0) {
      mat.normalMap = makeNormalMap(entry, key, normalStrength);
      mat.normalScale = new THREE.Vector2(0.85, 0.85);
    }
    // World-space triplanar UV projection & Whiteout normal blending so any mesh shares consistent texel density
    const invTile = 1.0 / tileM;
    const hasNorm = normalStrength > 0 ? 1 : 0;
    mat.customProgramCacheKey = () => `triplanar_v3_${invTile.toFixed(4)}_${hasNorm}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uTriScale = { value: invTile };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vTriWorldPos;
          varying vec3 vTriWorldNorm;`,
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
          vec4 triWp = modelMatrix * vec4(transformed, 1.0);
          vTriWorldPos = triWp.xyz;
          vec3 triWnRaw = mat3(modelMatrix) * objectNormal;
          vTriWorldNorm = length(triWnRaw) > 0.0001 ? normalize(triWnRaw) : vec3(0.0, 1.0, 0.0);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          uniform float uTriScale;
          varying vec3 vTriWorldPos;
          varying vec3 vTriWorldNorm;
          vec3 triWeights(vec3 wn) {
            vec3 an = pow(abs(wn), vec3(4.0));
            return an / max(an.x + an.y + an.z, 0.0001);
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
            diffuseColor *= sampledDiffuseColor;
          #endif`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#ifdef USE_NORMALMAP_TANGENTSPACE
            vec3 worldN = sampleTriplanarNormal(normalMap, vTriWorldPos, vTriWorldNorm, uTriScale, normalScale);
            #ifdef DOUBLE_SIDED
              worldN *= faceDirection;
            #endif
            normal = normalize((viewMatrix * vec4(worldN, 0.0)).xyz);
          #endif`,
        );
    };
    return mat;
  },
};
