import * as THREE from 'three';

/**
 * What is under the island is lit by one lantern and by nothing else, so it has a shader of its own: no sun, no lamps
 * of the tower, no shadow maps, one or two samples of grain. It costs a phone a fraction of what a wall upstairs does.
 *
 * The grain is drawn by tools/below/grain.py: red and green are the slope of the surface, blue is how light it is.
 * The vertex colour is worked out by tools/below/carve.py: rgb is the stone, alpha the light nobody carried there.
 */
type Kind = 'wall' | 'hide' | 'weed' | 'water';

const blank = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
blank.needsUpdate = true;

export const caveLight = {
  uLamp: { value: new THREE.Vector3() },
  /** Strength of the flame, 1 when it burns clear. */
  uFlame: { value: 0 },
  uTime: { value: 0 },
  tStrata: { value: blank as THREE.Texture },
  tSoil: { value: blank as THREE.Texture },
  tHide: { value: blank as THREE.Texture },
};

export async function loadGrain(url: (path: string) => string): Promise<void> {
  const loader = new THREE.TextureLoader();
  await Promise.all(
    (['strata', 'soil', 'hide'] as const).map(async (name) => {
      const t = await loader.loadAsync(url(`assets/textures/${name}.webp`));
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.colorSpace = THREE.NoColorSpace;
      const key = { strata: 'tStrata', soil: 'tSoil', hide: 'tHide' } as const;
      caveLight[key[name]].value = t;
    }),
  );
}

/** `tile`: metres to one repeat of the grain (skin and pale stone only). */
export function caveMaterial(kind: Kind, tile = 0.9, tint = 1, alive?: 'BREATHES' | 'CRAWLS'): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: `cave_${kind}`,
    side: kind === 'weed' ? THREE.DoubleSide : THREE.FrontSide,
    vertexColors: kind !== 'water',
    defines: { [kind.toUpperCase()]: 1, ...(alive ? { [alive]: 1 } : {}) },
    uniforms: { ...caveLight, uScale: { value: 1 / tile }, uTint: { value: tint } },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vW;
      varying vec3 vP;
      varying vec3 vN;
      varying vec3 vNo;
      varying vec4 vC;
      varying vec2 vG;
      void main() {
        #ifdef WATER
          vC = vec4(1.0, 1.0, 1.0, 0.0);
        #else
          vC = color;
        #endif
        #ifdef WALL
          vG = uv;
        #else
          vG = vec2(0.0);
        #endif
        vP = position;
        vNo = normal;
        vN = mat3(modelMatrix) * normal;
        vec3 at = position;
        #ifdef BREATHES
          // In, held, and out again, eleven seconds of it, and no two of them together. It has to be watched for
          float turn = fract(uTime / 11.0 + floor(position.x * 0.4) * 0.37 + floor(position.z * 0.4) * 0.61);
          float air = smoothstep(0.0, 0.34, turn) * (1.0 - smoothstep(0.46, 0.92, turn));
          at += normal * air * 0.016;
        #endif
        #ifdef CRAWLS
          // It goes on through the rock, a swelling at a time, and never gets to the end of itself
          float pass = 0.5 + 0.5 * sin(uTime * 0.75 - dot(position, vec3(2.1, 1.2, 1.7)));
          at += normal * 0.028 * pass * pass * pass;
        #endif
        #ifdef WEED
          at.xz += 0.009 * vec2(sin(uTime * 1.1 + position.x * 2.3 + position.y * 3.0), sin(uTime * 0.9 + position.z * 2.7 + position.y * 2.0));
        #endif
        vec4 w = modelMatrix * vec4(at, 1.0);
        vW = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uLamp;
      uniform float uFlame;
      uniform float uTime;
      uniform float uScale;
      uniform float uTint;
      uniform sampler2D tStrata;
      uniform sampler2D tSoil;
      uniform sampler2D tHide;
      varying vec3 vW;
      varying vec3 vP;
      varying vec3 vN;
      varying vec3 vNo;
      varying vec4 vC;
      varying vec2 vG;

      // A direction given in the space the mesh was made in, turned into the world's
      vec3 slope(vec3 along, vec2 st, vec2 uv) {
        vec3 px = dFdx(vW);
        vec3 py = dFdy(vW);
        vec2 ux = dFdx(uv);
        vec2 uy = dFdy(uv);
        vec3 n = normalize(vN);
        vec3 a = cross(py, n);
        vec3 b = cross(n, px);
        vec3 T = a * ux.x + b * uy.x;
        vec3 B = a * ux.y + b * uy.y;
        float k = max(dot(T, T), dot(B, B));
        float inv = k > 0.0 ? inversesqrt(k) : 0.0;
        return along + (T * st.x + B * st.y) * inv;
      }

      void main() {
        vec3 N = normalize(vN);
        vec3 n = N;
        float light = 0.6;
        float wet = 0.0;
        #ifdef WALL
          float under = smoothstep(0.50, 0.86, normalize(vNo).y);
          vec2 g2 = vP.xz * 0.78;
          vec3 a = texture2D(tStrata, vG).rgb;
          vec3 b = texture2D(tSoil, g2).rgb;
          n = normalize(mix(slope(N, (a.rg - 0.5) * 2.4, vG), slope(N, (b.rg - 0.5) * 3.2, g2), under));
          light = mix(a.b, b.b, under);
          wet = mix(0.55, 1.0, under);
        #endif
        #ifdef HIDE
          // Two planes are enough: the one it faces most, and the next
          vec3 w = pow(abs(normalize(vNo)), vec3(4.0));
          vec2 gz = vP.xy * uScale;
          vec2 gx = vP.zy * uScale;
          vec2 gy = vP.xz * uScale;
          vec3 a = texture2D(tHide, gz).rgb;
          vec3 b = w.x > w.y ? texture2D(tHide, gx).rgb : texture2D(tHide, gy).rgb;
          float side = max(w.x, w.y);
          float k = side / (side + w.z);
          vec2 st = (mix(a.rg, b.rg, k) - 0.5) * 2.0;
          n = normalize(slope(N, st, k > 0.5 ? (w.x > w.y ? gx : gy) : gz));
          light = mix(a.b, b.b, k);
          wet = 0.7;
        #endif
        #ifdef WEED
          if (!gl_FrontFacing) n = -n;
          light = 0.62;
          wet = 0.8;
        #endif
        #ifdef WATER
          vec2 q = vP.xz * 0.42;
          vec2 s1 = texture2D(tHide, q + vec2(uTime * 0.011, uTime * 0.004)).rg - 0.5;
          vec2 s2 = texture2D(tHide, q * 1.7 - vec2(uTime * 0.006, uTime * 0.013)).rg - 0.5;
          n = normalize(N + vec3(s1.x + s2.x, 0.0, s1.y + s2.y) * 1.1);
          light = 0.05;
          wet = 6.0;
        #endif

        vec3 to = uLamp - vW;
        float d = length(to);
        vec3 l = to / d;
        // It does not burn out what is close to it, and it gives up slowly
        float reach = uFlame * (1.0 - smoothstep(4.0, 11.5, d)) / (0.62 + 0.30 * d + 0.075 * d * d);
        // Squared: what looks away from the flame a little is a good deal darker, and every fold is drawn
        float lit = clamp(dot(n, l), 0.0, 1.0);
        lit *= mix(lit, 1.0, 0.18);
        lit *= smoothstep(-0.10, 0.20, dot(N, l));
        #ifdef WEED
          lit = 0.25 + 0.75 * abs(dot(n, l));
        #endif
        vec3 eye = normalize(cameraPosition - vW);
        float shine = max(dot(n, normalize(l + eye)), 0.0);
        float gloss = pow(shine, 46.0) * 0.50 * smoothstep(0.30, 0.95, light) + pow(shine, 9.0) * 0.05;
        #ifdef WATER
          gloss = pow(shine, 60.0) * 0.2;
        #endif
        float stone = pow(vC.r, 1.7) * light * light * 1.9 * uTint;
        float v = stone * (lit * reach * 0.66 + vC.a * 0.115 * (0.55 + 0.45 * clamp(dot(n, N) * 2.0 - 1.0, 0.0, 1.0)));
        v += gloss * reach * wet * (0.25 + 0.75 * vC.r) * lit;
        gl_FragColor = vec4(vec3(v), 1.0);
      }`,
  });
}
