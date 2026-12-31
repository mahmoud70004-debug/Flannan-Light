import * as THREE from 'three';
import { caveLight } from './caveMaterial';
import { STORE, STORE_GLSL } from './storePlan';

/**
 * What is in the store is lit by the lantern he carries and by nothing else, as the rock below is, so it has a shader
 * of its own too: one light, one sample of grain, and the shadows that matter worked out on paper: the walls, the
 * bars of the two openings, the tanks and the props. They move when the light does.
 *
 * Grain: tools/store/grain.py. Vertex colour: tools/store/build.py (tone, what a corner keeps out, wet).
 */
export type StoreStuff = 'stone' | 'wood' | 'iron' | 'cloth' | 'water';

const blank = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
blank.needsUpdate = true;

const grain: Record<Exclude<StoreStuff, 'water'>, { value: THREE.Texture }> = {
  stone: { value: blank },
  wood: { value: blank },
  iron: { value: blank },
  cloth: { value: blank },
};
const FILES = { stone: 'hewn', wood: 'timber', iron: 'rust', cloth: 'hessian' } as const;

export const storeLight = {
  uLamp: caveLight.uLamp,
  uFlame: caveLight.uFlame,
  uTime: caveLight.uTime,
  /** From the world into the tower's own space. */
  uTower: { value: new THREE.Matrix4() },
  /** How far the door at the foot of the stair stands open. */
  uDoor: { value: 0 },
  /** Air drawn toward the west wall. */
  uPull: { value: 0 },
  /** Where the last drop fell into the cistern (x, z), and how long ago. */
  uDrop: { value: new THREE.Vector3(0.7, -7.2, 9) },
};

export async function loadStoreGrain(url: (path: string) => string): Promise<void> {
  const loader = new THREE.TextureLoader();
  await Promise.all(
    (Object.keys(FILES) as Array<keyof typeof FILES>).map(async (k) => {
      const t = await loader.loadAsync(url(`assets/textures/${FILES[k]}.webp`));
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.anisotropy = 4;
      t.colorSpace = THREE.NoColorSpace;
      grain[k].value = t;
    }),
  );
}

export const storeGrain = (): THREE.Texture[] => Object.values(grain).map((g) => g.value);

const made = new Map<string, THREE.ShaderMaterial>();

/** `sways`: it hangs, and the draught has hold of the hem. */
export function storeMaterial(stuff: StoreStuff, sways = false): THREE.ShaderMaterial {
  const key = stuff + sways;
  const old = made.get(key);
  if (old) return old;
  const water = stuff === 'water';
  const tanks = [...STORE.tanks.map((x) => [x, STORE.tankZ, 0.42]), [0.22, -9.19, 0.08], [2.28, -9.19, 0.08]];
  const m = new THREE.ShaderMaterial({
    name: `store_${key}`,
    vertexColors: !water,
    defines: { [stuff.toUpperCase()]: 1, ...(sways ? { SWAYS: 1 } : {}) },
    uniforms: { ...storeLight, tGrain: water ? grain.iron : grain[stuff] },
    vertexShader: /* glsl */ `
      uniform mat4 uTower;
      uniform float uTime;
      uniform float uPull;
      varying vec3 vW;
      varying vec3 vN;
      varying vec3 vC;
      varying vec2 vG;
      void main() {
        vec3 at = position;
        #ifdef WATER
          vC = vec3(1.0);
          vG = position.xz;
        #else
          vC = color.rgb;
          vG = uv;
        #endif
        vec3 nn = normal;
        #ifdef USE_INSTANCING
          vec3 wide = vec3(dot(instanceMatrix[0].xyz, instanceMatrix[0].xyz), dot(instanceMatrix[1].xyz, instanceMatrix[1].xyz), dot(instanceMatrix[2].xyz, instanceMatrix[2].xyz));
          at = (instanceMatrix * vec4(at, 1.0)).xyz;
          nn = normalize(mat3(instanceMatrix) * (nn / wide));
          float own = fract(sin(float(gl_InstanceID) * 12.99) * 43758.5);
          vG += vec2(own * 5.0, own * 3.0);
          vC.r *= 0.82 + 0.34 * own;
        #endif
        #ifdef SWAYS
          float low = max(0.0, -position.y);
          at.x += low * low * (0.012 * sin(uTime * 0.9 + low * 2.0) - 0.07 * uPull);
          at.z += low * low * 0.016 * sin(uTime * 0.7 + 1.0 + low * 1.6);
        #endif
        vec4 w = modelMatrix * vec4(at, 1.0);
        vW = (uTower * w).xyz;
        vN = mat3(uTower) * (mat3(modelMatrix) * nn);
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform mat4 uTower;
      uniform vec3 uLamp;
      uniform float uFlame;
      uniform float uTime;
      uniform float uDoor;
      uniform vec3 uDrop;
      uniform sampler2D tGrain;
      varying vec3 vW;
      varying vec3 vN;
      varying vec3 vC;
      varying vec2 vG;
      ${STORE_GLSL}

      vec3 slope(vec3 n, vec2 st, vec2 uv) {
        vec3 px = dFdx(vW);
        vec3 py = dFdy(vW);
        vec2 ux = dFdx(uv);
        vec2 uy = dFdy(uv);
        vec3 a = cross(py, n);
        vec3 b = cross(n, px);
        vec3 T = a * ux.x + b * uy.x;
        vec3 B = a * ux.y + b * uy.y;
        float k = max(dot(T, T), dot(B, B));
        float inv = k > 0.0 ? inversesqrt(k) : 0.0;
        return normalize(n + (T * st.x + B * st.y) * inv);
      }

      // Upright round things, and how much of the flame gets past them
      float past(vec3 a, vec3 b) {
        vec3 T[${tanks.length}];
        ${tanks.map((t, i) => `T[${i}] = vec3(${t.map((v) => v.toFixed(3)).join(', ')});`).join('\n        ')}
        vec2 d = b.xz - a.xz;
        float dd = max(dot(d, d), 1e-4);
        float g = 1.0;
        for (int i = 0; i < ${tanks.length}; i++) {
          vec2 q = T[i].xy - a.xz;
          float r = T[i].z;
          float t = dot(q, d) / dd;
          if (t <= 0.02 || t >= 1.0 || distance(b.xz, T[i].xy) < r + 0.05) continue;
          float soft = 0.006 + 0.035 * (1.0 - t) / t;
          float s = smoothstep(r - soft, r + soft, length(q - d * t));
          float top = smoothstep(-0.04, 0.04, a.y + (b.y - a.y) * t - ${(STORE.floor + 1.5).toFixed(2)});
          g *= r > 0.2 ? max(s, top) : s;
        }
        return g;
      }

      void main() {
        vec3 lamp = (uTower * vec4(uLamp, 1.0)).xyz;
        vec3 eyeAt = (uTower * vec4(cameraPosition, 1.0)).xyz;
        vec3 N = normalize(vN);
        vec3 n = N;
        float light = 0.5;
        float wet = vC.b;
        #ifdef WATER
          vec2 q = vG * 0.5;
          vec2 s = texture2D(tGrain, q + vec2(uTime * 0.012, uTime * 0.005)).rg + texture2D(tGrain, q * 1.7 - vec2(uTime * 0.007, uTime * 0.014)).rg - 1.0;
          vec2 from = vW.xz - uDrop.xy;
          float far = length(from);
          float front = uDrop.z * 0.55;
          float ring = sin((far - front) * 42.0) * exp(-pow((far - front) * 5.0, 2.0)) * exp(-uDrop.z * 0.8);
          n = normalize(N + vec3(s.x, 0.0, s.y) * 0.16 + vec3(from.x, 0.0, from.y) / max(far, 0.01) * ring * 0.8);
        #else
          vec3 g = texture2D(tGrain, vG).rgb;
          n = slope(N, (g.rg - 0.5) * 2.0, vG);
          light = g.b;
        #endif

        vec3 to = lamp - vW;
        float d = length(to);
        vec3 l = to / d;
        float reach = 0.0;
        // Nothing is asked about walls where the light would not get to anyway
        if (d < 8.5 && uFlame > 0.001) {
          float w = d / 8.5;
          w = 1.0 - w * w * w * w;
          reach = uFlame * 2.1 * w * w / (0.42 + pow(d, 1.35));
          reach *= storeOpenLine(lamp, vW);
          if (lamp.z > -5.46 && vW.z < -5.5) reach *= uDoor * storeBand((lamp.x + (vW.x - lamp.x) * (-5.46 - lamp.z) / (vW.z - lamp.z)) - 4.3, 0.56);
          if (vW.z < ${STORE.north.toFixed(2)} && vW.x > -1.4 && reach > 0.001) reach *= past(lamp, vW);
        }
        float lit = clamp(dot(n, l), 0.0, 1.0) * smoothstep(-0.12, 0.18, dot(N, l));
        #ifdef CLOTH
          lit = mix(lit, 0.5 + 0.5 * dot(n, l), 0.2);
        #endif
        float corner = vC.g;
        vec3 eye = normalize(eyeAt - vW);
        float shine = max(dot(n, normalize(l + eye)), 0.0);
        #ifdef WATER
          float gloss = pow(shine, 90.0) * 1.6 + pow(shine, 14.0) * 0.05;
          float body = 0.006;
          corner = 1.0;
        #else
          float body = pow(clamp(vC.r * light * 1.62, 0.0, 1.0), 2.2);
          body *= mix(1.0, 0.62, wet);
          float gloss = wet * (pow(shine, 38.0) * 0.30 + pow(shine, 9.0) * 0.035) * smoothstep(0.25, 0.8, light);
          #ifdef IRON
            gloss += pow(shine, 22.0) * 0.07 * light;
          #endif
        #endif
        vec3 flame = vec3(1.0, 0.371, 0.065);
        vec3 c = flame * reach * (body * lit * mix(0.35, 1.0, corner) + gloss * lit);
        // The little that gets down here by itself has no colour in it but the sea's
        c += vec3(0.50, 0.72, 1.0) * body * corner * corner * 0.030;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  made.set(key, m);
  return m;
}
