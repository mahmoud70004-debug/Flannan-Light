import { inTurn, quartered, TURN } from './thrift';
import { cutFootprints } from './terrainCut';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MOON_DIR, type AtmospherePreset } from './atmosphere';
import { MeshBuilder, basisLookingAt } from './meshBuilder';
import type { CollisionWorld } from './physics';
import { Tex, texHash } from './tex';
import { Lighthouse } from './lighthouse';

export interface IslandMeta {
  bounds: { min_x: number; max_x: number; min_z: number; max_z: number };
  lighthouse: [number, number, number];
  seaward: [number, number, number];
  door: [number, number, number];
  stair: Array<[number, number, number]>;
  dock: Array<[number, number, number]>;
  deck_h: number;
  top_h: number;
  boulders: Array<[number, number, number, number, number]>;
  stacks: Array<[number, number, number, number]>;
}

const WALK_W = 1.6;
const WALK_LIFT = 0.05;
const RAIL_H = 1.25;
const POST_STEP = 1.9;
const TREAD_RISE = 0.19;
export const SEA_Y = 0.0;

function v3(a: [number, number, number]): THREE.Vector3 {
  return new THREE.Vector3(a[0], a[1], a[2]);
}

function flat(v: THREE.Vector3): THREE.Vector3 {
  const f = new THREE.Vector3(v.x, 0, v.z);
  const len = f.length();
  return len > 1e-6 ? f.divideScalar(len) : new THREE.Vector3(0, 0, 1);
}

function hull2D(pts: THREE.Vector3[]): THREE.Vector3[] {
  const p = [...pts].sort((a, b) => (a.x !== b.x ? a.x - b.x : a.z - b.z));
  const cross = (o: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) =>
    (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
  const lower: THREE.Vector3[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: THREE.Vector3[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

export class Island {
  public group = new THREE.Group();
  public meta!: IslandMeta;
  private collision: CollisionWorld;
  private seaUniforms!: Record<string, THREE.IUniform>;
  private skyUniforms!: Record<string, THREE.IUniform>;
  private skyDome!: THREE.Mesh;
  private rockMeshes: THREE.Mesh[] = [];
  private innerSea!: THREE.Mesh;
  private terrainMeshes: Array<{ mesh: THREE.Mesh }> = [];

  constructor(collision: CollisionWorld) {
    this.collision = collision;
  }

  public assetUrl(path: string): string {
    const base = import.meta.env.BASE_URL.endsWith('/')
      ? import.meta.env.BASE_URL
      : `${import.meta.env.BASE_URL}/`;
    return `${base}${path}`;
  }

  public async load(): Promise<void> {
    const metaRes = await fetch(this.assetUrl('assets/models/island_meta.json'));
    this.meta = (await metaRes.json()) as IslandMeta;

    await this.buildTerrain();
    await this.buildSea();
    this.buildSky();
    this.buildWalk();
    this.buildBoulders();
    this.buildBoundary();
  }

  public lighthousePosition(): THREE.Vector3 {
    return v3(this.meta.lighthouse);
  }

  public seaward(): THREE.Vector3 {
    return v3(this.meta.seaward).normalize();
  }

  public towerYaw(): number {
    const s = this.seaward();
    return Math.atan2(s.x, s.z);
  }

  public walkPoints(): THREE.Vector3[] {
    const pts = [v3(this.meta.dock[1]).add(new THREE.Vector3(0, WALK_LIFT, 0))];
    for (const p of this.meta.stair) {
      pts.push(v3(p).add(new THREE.Vector3(0, WALK_LIFT, 0)));
    }
    return pts;
  }

  /** Height of the highest rock under a point, stacks included. Null over open sea. Slow: use at load time. */
  public surfaceY(x: number, z: number): number | null {
    const ray = new THREE.Raycaster(new THREE.Vector3(x, 90, z), new THREE.Vector3(0, -1, 0), 0, 120);
    let best: number | null = null;
    for (const m of this.rockMeshes) {
      const hit = ray.intersectObject(m, false)[0];
      if (hit && hit.point.y > SEA_Y && (best === null || hit.point.y > best)) best = hit.point.y;
    }
    return best;
  }

  public topHeight(): number {
    return this.meta.top_h;
  }

  public onWalk(p: THREE.Vector3): boolean {
    const walk = this.walkPoints();
    for (let i = 0; i < walk.length - 1; i++) {
      const a = walk[i];
      const b = walk[i + 1];
      const abx = b.x - a.x;
      const abz = b.z - a.z;
      const lenSq = abx * abx + abz * abz;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.z - a.z) * abz) / Math.max(lenSq, 1e-6)));
      const qx = a.x + abx * t;
      const qy = a.y + (b.y - a.y) * t;
      const qz = a.z + abz * t;
      if (Math.hypot(p.x - qx, p.z - qz) <= WALK_W * 0.5 + 0.4 && Math.abs(p.y - qy) < 0.5) {
        return true;
      }
    }
    return false;
  }

  public spawnPoint(): THREE.Vector3 {
    return this.walkPoints()[0]
      .clone()
      .addScaledVector(this.seaward(), -1.2)
      .add(new THREE.Vector3(0, 0.1, 0));
  }

  public spawnYaw(): number {
    const f = this.seaward().negate();
    return Math.atan2(-f.x, -f.z);
  }

  private async buildTerrain(): Promise<void> {
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(this.assetUrl('assets/models/island.glb'));
    const islandMat = Tex.islandMaterial();

    gltf.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        const geom = mesh.geometry;
        const colAttr = geom.getAttribute('color');
        if (colAttr) {
          const grey = new Float32Array(colAttr.count * 3);
          for (let i = 0; i < colAttr.count; i++) {
            const r = colAttr.getX(i);
            const g = colAttr.getY(i);
            const b = colAttr.getZ(i);
            const raw = Math.max(0, r * 0.299 + g * 0.587 + b * 0.114);
            const l = Math.min(1.0, Math.pow(raw, 0.85) * 0.86 + 0.12);
            grey[i * 3] = l;
            grey[i * 3 + 1] = l;
            grey[i * 3 + 2] = l;
          }
          geom.setAttribute('color', new THREE.BufferAttribute(grey, 3));
        } else {
          const posAttr = geom.getAttribute('position');
          const white = new Float32Array(posAttr.count * 3).fill(1);
          geom.setAttribute('color', new THREE.BufferAttribute(white, 3));
        }
        mesh.material = islandMat;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.rockMeshes.push(mesh);
        if (mesh.name.startsWith('Terrain')) {
          this.terrainMeshes.push({ mesh });
        }
      }
    });
    this.group.add(gltf.scene);
    this.group.updateMatrixWorld(true);
  }

  public cutTerrainAndRegisterCollision(lhMatrixWorld: THREE.Matrix4): void {
    const invLh = lhMatrixWorld.clone().invert();
    this.group.updateMatrixWorld(true);
    for (const { mesh } of this.terrainMeshes) {
      cutFootprints(mesh.geometry, invLh.clone().multiply(mesh.matrixWorld), Lighthouse.footprints(), 1.2);
      this.collision.addMeshTriangles(mesh, mesh.matrixWorld);
    }
  }

  /** Once everything has asked the rock what it wanted to know: sea and land in squares, to be drawn only where he looks. */
  public quarter(): void {
    this.group.updateMatrixWorld(true);
    for (const [m, cell, slack] of [[this.innerSea, 66, 3], ...this.rockMeshes.map((r) => [r, 44, 0] as const)] as Array<[THREE.Mesh, number, number]>) {
      const parts = quartered(m, cell, slack);
      if (parts.length < 2) continue;
      m.parent!.add(...parts);
      m.removeFromParent();
      for (const p of parts) p.renderOrder = m === this.innerSea ? TURN.sea : TURN.land;
    }
    inTurn(this.group, TURN.land);
  }

  public turf(): THREE.Mesh[] {
    return this.terrainMeshes.map((t) => t.mesh);
  }

  public getWaveCrashIntensity(timeSec: number): number {
    const primary = 0.5 + 0.5 * Math.sin(timeSec * 0.82 - 0.7);
    const mod = 0.6 + 0.4 * Math.sin(timeSec * 0.31 + 1.1);
    return Math.pow(primary * mod, 2.2);
  }

  private async buildSea(): Promise<void> {
    const texLoader = new THREE.TextureLoader();
    const shoreTex = await texLoader.loadAsync(this.assetUrl('assets/textures/shore_mask.png'));
    shoreTex.flipY = false;
    shoreTex.wrapS = THREE.ClampToEdgeWrapping;
    shoreTex.wrapT = THREE.ClampToEdgeWrapping;
    shoreTex.minFilter = THREE.LinearFilter;
    shoreTex.magFilter = THREE.LinearFilter;

    const b = this.meta.bounds;
    this.seaUniforms = {
      uTime: { value: 0 },
      uBase: { value: 0.22 },
      uGlint: { value: 0.24 },
      uShoreMask: { value: shoreTex },
      uBounds: { value: new THREE.Vector4(b.min_x, b.min_z, b.max_x - b.min_x, b.max_z - b.min_z) },
      uFoamLevel: { value: 0.95 },
      uFogColor: { value: new THREE.Color(0.55, 0.56, 0.58) },
      uFogDensity: { value: 0.044 },
      uCrash: { value: 0.0 },
      uMoon: { value: 0.0 },
      uMoonDir: { value: MOON_DIR.clone() },
      uBeamAt: { value: new THREE.Vector3() },
      uBeamDir: { value: new THREE.Vector2(0, 1) },
      uBeam: { value: 0.0 },
      uBoat: { value: new THREE.Matrix4() },
      uBoatOn: { value: 0 },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.seaUniforms,
      vertexShader: `
        uniform float uTime;
        uniform sampler2D uShoreMask;
        uniform vec4 uBounds;
        uniform float uCrash;
        varying vec3 vWpos;
        varying float vViewDist;
        varying float vCrest;
        varying float vShore;

        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vec2 uv = (wp.xz - uBounds.xy) / uBounds.zw;
          float mask = 0.0;
          if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
            mask = texture2D(uShoreMask, uv).r;
          }

          // Multi-directional Atlantic storm swells with restrained shoaling near jetty rocks
          float s1 = sin(wp.x * 0.16 + wp.z * 0.13 + uTime * 1.15);
          float s2 = sin(wp.x * -0.25 + wp.z * 0.21 + uTime * 1.52);
          float s3 = cos(wp.x * 0.44 - wp.z * 0.35 - uTime * 2.08);
          float s4 = sin(wp.x * 0.72 + wp.z * -0.58 + uTime * 2.65);

          float swell = (s1 * 0.34 + s2 * 0.24 + s3 * 0.13 + s4 * 0.06);
          float peakedCrest = pow(max(0.0, swell * 0.5 + 0.5), 1.45) * 2.0 - 1.0;
          float shoalDamp = 1.0 - mask * 0.48;
          float surge = sin(mask * 12.0 - uTime * 1.75) * smoothstep(0.25, 0.92, mask);
          float crashLift = uCrash * smoothstep(0.55, 0.98, mask) * (0.55 + 0.45 * sin(wp.x * 0.55 + wp.z * 0.52 - uTime * 3.1));

          float h = mix(swell, peakedCrest, 0.42) * 0.72 * shoalDamp + surge * 0.22 + crashLift * 0.34;
          float boxDist = max(abs(wp.x), abs(wp.z));
          float edgeFade = 1.0 - smoothstep(95.0, 126.0, boxDist);
          wp.y += h * edgeFade;

          vWpos = wp.xyz;
          vCrest = clamp(h * 0.68 + 0.38, 0.0, 1.0);
          vShore = mask;
          vec4 mv = viewMatrix * wp;
          vViewDist = length(mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uBase;
        uniform float uGlint;
        uniform sampler2D uShoreMask;
        uniform vec4 uBounds;
        uniform float uFoamLevel;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform float uCrash;
        uniform float uMoon;
        uniform vec3 uMoonDir;
        uniform vec3 uBeamAt;
        uniform vec2 uBeamDir;
        uniform float uBeam;
        uniform mat4 uBoat;
        uniform float uBoatOn;
        varying vec3 vWpos;
        varying float vViewDist;
        varying float vCrest;
        varying float vShore;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float vnoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        float fbm2(vec2 p) {
          return vnoise(p) * 0.65 + vnoise(p * 2.13 + vec2(4.7, 1.3)) * 0.35;
        }
        float waveField(vec2 p, float t) {
          float s1 = sin(p.x * 0.48 + p.y * 0.36 + t * 1.45);
          float s2 = sin(p.x * -0.82 + p.y * 0.71 + t * 1.95);
          float s3 = sin(p.x * 1.65 - p.y * 1.42 - t * 2.55) * 0.45;
          float r1 = vnoise(p * 1.45 + vec2(t * 0.6, -t * 0.45));
          float r2 = vnoise(p * 3.8 + vec2(-t * 0.85, t * 0.72)) * 0.55;
          float r3 = vnoise(p * 8.4 + vec2(t * 1.1, t * 0.9)) * 0.25;
          return s1 * 0.34 + s2 * 0.24 + s3 * 0.16 + (r1 + r2 + r3) * 0.38;
        }

        void main() {
          // No water in the boat: what lies inside the lines of its hull is not sea
          if (uBoatOn > 0.5) {
            vec3 q = (uBoat * vec4(vWpos, 1.0)).xyz;
            if (q.z > -2.2 && q.z < 1.68 && abs(q.x) < 0.75 * (1.0 - pow(abs(q.z - 0.2) / 2.5, 2.4))) discard;
          }

          // Multi-scale capillary ripples & analytical surface normal
          float eps = 0.18;
          float hC = waveField(vWpos.xz, uTime);
          float hX = waveField(vWpos.xz + vec2(eps, 0.0), uTime);
          float hZ = waveField(vWpos.xz + vec2(0.0, eps), uTime);
          vec3 nrm = normalize(vec3((hC - hX) * 1.65, 1.0, (hC - hZ) * 1.65));

          vec3 viewDir = normalize(cameraPosition - vWpos);
          float ndv = max(dot(viewDir, nrm), 0.0);
          float fresnel = pow(1.0 - ndv, 3.4);
          float spec = pow(max(dot(reflect(-viewDir, nrm), normalize(vec3(-0.35, 0.62, -0.7))), 0.0), 30.0);
          float broadSpec = pow(max(dot(reflect(-viewDir, nrm), normalize(vec3(-0.25, 0.82, -0.45))), 0.0), 9.0);

          vec2 uv = (vWpos.xz - uBounds.xy) / uBounds.zw;
          float mask = vShore;
          if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
            mask = texture2D(uShoreMask, uv).r;
          }

          // Broken organic sea spray only at tight rock impact & rare wave whitecaps (never a flat white sheet)
          float turbCoarse = fbm2(vWpos.xz * 0.95 + vec2(uTime * 0.42, -uTime * 0.35));
          float turbFine = fbm2(vWpos.xz * 3.1 - vec2(uTime * 0.82, uTime * 0.68));
          float lace = smoothstep(0.62, 0.92, turbCoarse * 0.50 + turbFine * 0.56);
          float noisyMask = clamp(mask + (turbCoarse - 0.52) * 0.24, 0.0, 1.0);

          float waveRing = sin(noisyMask * 18.0 - uTime * 2.1 + turbCoarse * 4.5) * 0.5 + 0.5;
          float shoreEdge = smoothstep(0.80, 0.97, noisyMask);
          float breaker = shoreEdge * smoothstep(0.58 - uCrash * 0.14, 0.92, waveRing) * 0.36;
          float cliffImpact = smoothstep(0.88 - uCrash * 0.10, 0.995, noisyMask) * (0.20 + 0.34 * uCrash);
          float offshoreWhitecap = smoothstep(0.90, 0.995, vCrest * 0.54 + turbFine * 0.50) * 0.18;

          // Deep wet trough darkening + crisp wave-face specular
          float troughShade = mix(0.46, 1.18, vCrest);
          float waterVal = uBase * troughShade + fresnel * 0.17 + (spec * 1.45 + broadSpec * 0.18) * uGlint;

          float foamRaw = (breaker + cliffImpact) * lace + offshoreWhitecap * smoothstep(0.52, 0.88, turbFine);
          float foamAmt = clamp(foamRaw, 0.0, 0.48) * uFoamLevel;
          float v = mix(waterVal, 0.56 + turbFine * 0.14, foamAmt);

          vec3 col = vec3(clamp(v, 0.0, 1.0));
          float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vViewDist * vViewDist);
          col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

          // Light that comes off the water rather than through the haze: the moon's road, and the beam going over
          float far = smoothstep(20.0, 150.0, vViewDist);
          vec2 away = normalize(vWpos.xz - cameraPosition.xz + 1e-4);
          float chop = vnoise(vWpos.xz * mix(1.7, 0.42, far) + vec2(uTime * 0.7, -uTime * 0.5));
          float chop2 = vnoise(vWpos.xz * mix(4.2, 1.1, far) - vec2(uTime * 1.3, uTime * 0.9));
          float facets = smoothstep(0.46, 0.80, chop * 0.62 + chop2 * 0.46 + (hC - 0.35) * 0.16);
          float seen = exp(-uFogDensity * vViewDist * 0.55);
          if (uMoon > 0.01) {
            float along = max(dot(away, normalize(uMoonDir.xz)), 0.0);
            float road = pow(along, mix(26.0, 90.0, far));
            float wide = pow(along, 7.0);
            float graze = pow(1.0 - max(viewDir.y, 0.0), 1.4);
            float m = road * (0.10 + facets * 1.05) * graze + wide * facets * 0.20 + facets * 0.035;
            col += vec3(m * uMoon * seen * (1.0 - foamAmt * 0.6));
          }
          if (uBeam > 0.01) {
            vec2 b = vWpos.xz - uBeamAt.xz;
            float bd = length(b);
            float turn = abs(dot(b / max(bd, 0.01), uBeamDir));
            float inBeam = pow(max(turn, 0.0), 420.0) * smoothstep(14.0, 46.0, bd) / (1.0 + bd * 0.007);
            col += vec3(inBeam * uBeam * seen * (0.16 + facets * 0.55));
          }
          gl_FragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(2.2)), 1.0);
        }
      `,
    });

    // High-resolution subdivided sea near the island + non-overlapping outer horizon skirt strips
    const innerSea = (this.innerSea = new THREE.Mesh(new THREE.PlaneGeometry(260, 260, 144, 144), mat));
    innerSea.rotation.x = -Math.PI / 2;
    innerSea.position.y = SEA_Y;
    this.group.add(innerSea);

    const skirtSpecs: Array<[number, number, number, number]> = [
      [960, 350, 0, -305],
      [960, 350, 0, 305],
      [350, 260, -305, 0],
      [350, 260, 305, 0],
    ];
    for (const [w, d, px, pz] of skirtSpecs) {
      const skirt = new THREE.Mesh(new THREE.PlaneGeometry(w, d, 1, 1), mat);
      skirt.rotation.x = -Math.PI / 2;
      skirt.position.set(px, SEA_Y, pz);
      this.group.add(skirt);
    }
  }

  private buildSky(): void {
    this.skyUniforms = {
      uTime: { value: 0 },
      uTopColor: { value: new THREE.Color(0.38, 0.38, 0.39) },
      uHorizonColor: { value: new THREE.Color(0.57, 0.57, 0.58) },
      uFogColor: { value: new THREE.Color(0.56, 0.56, 0.57) },
      uCloudCover: { value: 0.76 },
      uCloudBright: { value: 0.78 },
      uCloudDark: { value: 0.42 },
      uGlowDir: { value: new THREE.Vector3(0, 0.3, -1) },
      uGlow: { value: 0.0 },
      uFogSky: { value: 0.52 },
      uSpeed: { value: 0.012 },
      uNightStars: { value: 0.0 },
      uMoon: { value: 0.0 },
      uMoonDir: { value: MOON_DIR.clone() },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize((modelMatrix * vec4(position, 0.0)).xyz);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uFogColor;
        uniform float uCloudCover;
        uniform float uCloudBright;
        uniform float uCloudDark;
        uniform vec3 uGlowDir;
        uniform float uGlow;
        uniform float uFogSky;
        uniform float uSpeed;
        uniform float uNightStars;
        uniform float uMoon;
        uniform vec3 uMoonDir;
        varying vec3 vDir;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 5; i++) {
            v += a * noise(p);
            p = rot * p * 2.04 + vec2(1.7, 9.2);
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 d = normalize(vDir);
          float h = max(d.y, 0.0);
          float denom = max(d.y, 0.0) + 0.19;

          // Layer 1: High sheared overcast storm sheet
          vec2 pHigh = d.xz / denom * 1.15 + vec2(uTime * uSpeed * 0.7, uTime * uSpeed * 0.25);
          float warp = fbm(pHigh * 0.65);
          float highCloud = fbm(pHigh + vec2(warp * 0.8, -warp * 0.45));

          // Layer 2: Heavy self-shadowed cumulonimbus billows
          vec2 pMid = d.xz / denom * 1.48 + vec2(uTime * uSpeed * 1.25, uTime * uSpeed * 0.42);
          float nMid = fbm(pMid + vec2(warp * 0.55));
          float nShadow = fbm(pMid + vec2(warp * 0.55) + vec2(0.14, 0.09));
          float cloudDensity = smoothstep(1.0 - uCloudCover, 1.0 - uCloudCover + 0.34, nMid * 0.72 + highCloud * 0.28);
          // The clouds stand off a little from the moon, or there would be nights without one
          cloudDensity *= 1.0 - 0.8 * smoothstep(0.985, 0.9985, dot(d, uMoonDir)) * uMoon;
          float selfLit = clamp(0.52 + (nMid - nShadow) * 2.8, 0.0, 1.0);
          float edgeRim = smoothstep(0.38, 0.78, selfLit) * (1.0 - smoothstep(0.62, 0.95, nMid));

          // Layer 3: Fast-scudding low storm mist shreds & distant rain curtains near horizon
          vec2 pLow = d.xz / (max(d.y, 0.0) + 0.11) * 2.2 + vec2(uTime * uSpeed * 2.6, uTime * uSpeed * 0.9);
          float scud = smoothstep(0.56, 0.84, fbm(pLow));
          float lowMask = smoothstep(0.01, 0.14, d.y) * (1.0 - smoothstep(0.16, 0.42, d.y));
          float virga = smoothstep(0.58, 0.92, noise(vec2(atan(d.z, d.x) * 6.5 + d.y * 1.8, uTime * 0.05))) * lowMask * 0.14;

          // Backlit veiled moon/sun break behind heavy storm clouds matching reference sky
          vec3 breakDir = normalize(vec3(-0.74, 0.26, -0.62));
          float bDot = max(dot(d, breakDir), 0.0);
          float breakGlow = (pow(bDot, 36.0) * 0.52 + pow(bDot, 7.0) * 0.20) * (1.0 - uMoon);

          // The moon: a disc with its seas, a tight glare, and a wide bloom in the haze round it
          float mDot = max(dot(d, uMoonDir), 0.0);
          float moonDisc = smoothstep(0.99905, 0.99925, mDot) * uMoon;
          vec3 mx = normalize(cross(uMoonDir, vec3(0.0, 1.0, 0.0)));
          vec2 mp = vec2(dot(d, mx), dot(d, cross(mx, uMoonDir))) * 30.0;
          float maria = smoothstep(0.4, 0.75, noise(mp * 1.35 + 4.0));
          float moonGlow = (pow(mDot, 700.0) * 0.26 + pow(mDot, 80.0) * 0.17 + pow(mDot, 9.0) * 0.13) * uMoon;

          vec3 base = mix(uHorizonColor, uTopColor, smoothstep(0.0, 0.72, h));
          base += vec3(0.75 * breakGlow + moonGlow);

          if (uNightStars > 0.01) {
            float starCell = hash(floor(d.xz / max(d.y, 0.15) * 95.0));
            float star = step(0.9965, starCell) * smoothstep(0.25, 0.65, d.y) * (1.0 - cloudDensity);
            base += vec3(star * 0.42 * uNightStars);
          }

          float cloudVal = mix(uCloudDark * 0.55, uCloudBright * 1.10, selfLit * 0.76 + edgeRim * 0.42);
          vec3 c = mix(base, vec3(cloudVal) + vec3(breakGlow * 0.58) + vec3(moonGlow * (0.55 + 0.9 * selfLit)), cloudDensity * 0.90);
          c = mix(c, vec3(mix(uCloudDark * 0.52, uCloudBright * 0.85, 0.35)), scud * lowMask * 0.58);
          c = mix(c, uFogColor * 0.86, virga);
          c = mix(c, vec3(1.0 - maria * 0.34), moonDisc * (1.0 - cloudDensity * 0.55));

          float mistBand = smoothstep(-0.04, 0.22 + uFogSky * 0.42, d.y);
          c = mix(uFogColor, c, mistBand);
          gl_FragColor = vec4(pow(clamp(c, 0.0, 1.0), vec3(2.2)), 1.0);
        }
      `,
    });

    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(240, 28, 16), mat);
    this.skyDome.frustumCulled = false;
    this.skyDome.renderOrder = TURN.sky; // it is at the back of everything, and draws only where nothing is
    this.group.add(this.skyDome);
  }

  public setSky(p: AtmospherePreset): void {
    this.skyUniforms.uTopColor.value.copy(p.sky_top);
    this.skyUniforms.uHorizonColor.value.copy(p.sky_horizon);
    this.skyUniforms.uFogColor.value.copy(p.fog);
    this.skyUniforms.uFogSky.value = p.fog_sky;
    this.skyUniforms.uCloudBright.value = p.cloud_bright;
    this.skyUniforms.uCloudDark.value = p.cloud_dark;
    this.skyUniforms.uCloudCover.value = p.cloud_cover;
    this.skyUniforms.uGlow.value = p.sky_glow;
    this.seaUniforms.uFogColor.value.copy(p.fog);
    this.seaUniforms.uFogDensity.value = p.fog_density;
    this.skyUniforms.uMoon.value = p.moon;
    this.skyUniforms.uNightStars.value = p.moon * 0.8;
    (this.skyUniforms.uMoonDir.value as THREE.Vector3).copy(MOON_DIR);
    this.seaUniforms.uMoon.value = p.moon;
  }

  /** Where the tower's beam lies on the water: from the lamp, along `dir`, both ways. */
  public setBeam(at: THREE.Vector3, dir: THREE.Vector2, strength: number): void {
    (this.seaUniforms.uBeamAt.value as THREE.Vector3).copy(at);
    (this.seaUniforms.uBeamDir.value as THREE.Vector2).copy(dir);
    this.seaUniforms.uBeam.value = strength;
  }

  /** Clouds and nothing else run ahead: how an evening goes by. */
  public skySpeed = 1;
  private skyTime = 0;
  private lastTime = 0;

  /** The height of the open sea at a place, as the shader has it a little way off the rocks. */
  public seaHeight(x: number, z: number, t: number): number {
    const swell =
      Math.sin(x * 0.16 + z * 0.13 + t * 1.15) * 0.34 +
      Math.sin(x * -0.25 + z * 0.21 + t * 1.52) * 0.24 +
      Math.cos(x * 0.44 - z * 0.35 - t * 2.08) * 0.13 +
      Math.sin(x * 0.72 - z * 0.58 + t * 2.65) * 0.06;
    const peaked = Math.pow(Math.max(0, swell * 0.5 + 0.5), 1.45) * 2 - 1;
    return (swell + (peaked - swell) * 0.42) * 0.72;
  }

  /** The boat keeps the sea out of itself. Null when there is none. */
  public setBoat(at: THREE.Matrix4 | null): void {
    this.seaUniforms.uBoatOn.value = at ? 1 : 0;
    if (at) (this.seaUniforms.uBoat.value as THREE.Matrix4).copy(at).invert();
  }

  public setSeaFogDensity(density: number): void {
    if (this.seaUniforms) {
      this.seaUniforms.uFogDensity.value = density;
    }
  }

  public setSea(base: number, glint: number): void {
    this.seaUniforms.uBase.value = base;
    this.seaUniforms.uGlint.value = glint;
  }

  public updateFrame(timeSec: number, camPos: THREE.Vector3, lanternPos: THREE.Vector3): void {
    this.seaUniforms.uTime.value = timeSec;
    this.seaUniforms.uCrash.value = this.getWaveCrashIntensity(timeSec);
    this.skyTime += (timeSec - this.lastTime) * this.skySpeed;
    this.lastTime = timeSec;
    this.skyUniforms.uTime.value = this.skyTime;
    this.skyDome.position.copy(camPos);
    (this.skyUniforms.uGlowDir.value as THREE.Vector3).copy(lanternPos).sub(camPos).normalize();
  }

  private static edges(pts: THREE.Vector3[], w: number): [THREE.Vector3[], THREE.Vector3[]] {
    const left: THREE.Vector3[] = [];
    const right: THREE.Vector3[] = [];
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const dirs: THREE.Vector3[] = [];
      if (i > 0) dirs.push(flat(new THREE.Vector3().subVectors(p, pts[i - 1])));
      if (i < n - 1) dirs.push(flat(new THREE.Vector3().subVectors(pts[i + 1], p)));
      const sum = new THREE.Vector3();
      for (const d of dirs) sum.add(new THREE.Vector3(d.z, 0, -d.x));
      const m = sum.normalize();
      const lft = new THREE.Vector3(dirs[0].z, 0, -dirs[0].x);
      const k = w * 0.5 / Math.max(m.dot(lft), 0.4);
      left.push(p.clone().addScaledVector(m, k));
      right.push(p.clone().addScaledVector(m, -k));
    }
    return [left, right];
  }

  private buildWalk(): void {
    const pts = this.walkPoints();
    const [walkLeft, walkRight] = Island.edges(pts, WALK_W);
    const n = pts.length;

    const col = new MeshBuilder(true);
    for (let i = 0; i < n - 1; i++) {
      col.quad(walkLeft[i], walkRight[i], walkRight[i + 1], walkLeft[i + 1], new THREE.Vector3(0, 1, 0));
    }
    const down = new THREE.Vector3(0, -0.3, 0);
    col.ribbon(walkLeft.map((p) => p.clone().add(down)), RAIL_H + 0.3);
    col.ribbon(walkRight.map((p) => p.clone().add(down)), RAIL_H + 0.3);
    col.ribbon([walkLeft[0].clone().add(down), walkRight[0].clone().add(down)], RAIL_H + 0.3);
    this.collision.addTriangles(col.faces);

    const wood = new MeshBuilder(false);
    const dark = new MeshBuilder(false);
    for (let i = 0; i < n - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const d = flat(new THREE.Vector3().subVectors(b, a));
      const yaw = basisLookingAt(d);
      const run = Math.hypot(b.x - a.x, b.z - a.z);
      const rise = b.y - a.y;
      const side = new THREE.Vector3(-d.z, 0, d.x);
      if (Math.abs(rise) < 0.05) {
        const planks = Math.max(1, Math.floor(run / 0.24));
        for (let k = 0; k < planks; k++) {
          const c = new THREE.Vector3().lerpVectors(a, b, (k + 0.5) / planks);
          const xf = yaw.clone().setPosition(c.x, c.y - 0.045, c.z);
          wood.box(xf, new THREE.Vector3(WALK_W, 0.09, run / planks - 0.03));
        }
        for (const s of [-0.62, 0.62]) {
          const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5).addScaledVector(side, s);
          mid.y -= 0.18;
          dark.box(yaw.clone().setPosition(mid), new THREE.Vector3(0.14, 0.18, run));
        }
      } else {
        const steps = Math.max(1, Math.round(Math.abs(rise) / TREAD_RISE));
        for (let k = 0; k < steps; k++) {
          const s = (k + 0.5) / steps;
          const c = new THREE.Vector3().lerpVectors(a, b, s);
          const top = c.y + (Math.abs(rise) * 0.25) / steps;
          wood.box(yaw.clone().setPosition(c.x, top - 0.03, c.z), new THREE.Vector3(WALK_W - 0.12, 0.06, run / steps + 0.03));
        }
        const slope = basisLookingAt(new THREE.Vector3().subVectors(b, a).normalize());
        const segLen = new THREE.Vector3().subVectors(b, a).length() + 0.2;
        for (const s of [-1, 1]) {
          const pos = new THREE.Vector3()
            .addVectors(a, b)
            .multiplyScalar(0.5)
            .addScaledVector(side, s * (WALK_W * 0.5 - 0.05));
          pos.y -= 0.12;
          dark.box(slope.clone().setPosition(pos), new THREE.Vector3(0.08, 0.3, segLen));
        }
      }
    }

    for (let i = 1; i < n - 1; i++) {
      const p = pts[i];
      const din = flat(new THREE.Vector3().subVectors(p, pts[i - 1]));
      const dout = flat(new THREE.Vector3().subVectors(pts[i + 1], p));
      const h = WALK_W * 0.5;
      const ring = [walkLeft[i], walkRight[i]];
      for (const d of [din, dout]) {
        const l = new THREE.Vector3(d.z, 0, -d.x);
        ring.push(p.clone().addScaledVector(l, h));
        ring.push(p.clone().addScaledVector(l, -h));
      }
      wood.prism(hull2D(ring), p.y - 0.1, p.y - 0.006);
    }

    // Dock piles + heavy cross-bracing timbers & mooring bollards
    const dockA = pts[0];
    const dockB = pts[1];
    const dd = flat(new THREE.Vector3().subVectors(dockB, dockA));
    const dside = new THREE.Vector3(-dd.z, 0, dd.x);
    const dyaw = basisLookingAt(dd);
    const dlen = Math.hypot(dockB.x - dockA.x, dockB.z - dockA.z);
    const pileXs: number[] = [];
    for (let k2 = 0.3; k2 <= dlen; k2 += 2.4) {
      pileXs.push(k2);
      for (const s of [-0.7, 0.7]) {
        const pp = dockA.clone().addScaledVector(dd, k2).addScaledVector(dside, s);
        dark.box(
          new THREE.Matrix4().makeTranslation(pp.x, (pp.y - 4) * 0.5 - 0.1, pp.z),
          new THREE.Vector3(0.24, pp.y + 4, 0.24),
        );
      }
      // Cross-bent horizontal tie + X-brace between dock piles
      const bentMid = dockA.clone().addScaledVector(dd, k2);
      dark.box(dyaw.clone().setPosition(bentMid.x, bentMid.y - 0.55, bentMid.z), new THREE.Vector3(1.58, 0.12, 0.12));
      const pL = bentMid.clone().addScaledVector(dside, -0.68);
      const pR = bentMid.clone().addScaledVector(dside, 0.68);
      this.ropeSpan(dark, new THREE.Vector3(pL.x, pL.y - 0.25, pL.z), new THREE.Vector3(pR.x, pR.y - 1.5, pR.z), 0.0);
      this.ropeSpan(dark, new THREE.Vector3(pR.x, pR.y - 0.25, pR.z), new THREE.Vector3(pL.x, pL.y - 1.5, pL.z), 0.0);
    }
    // Timber deck curb beams & twin mooring bollards at landing end
    for (const s of [-0.74, 0.74]) {
      const curbMid = new THREE.Vector3().addVectors(dockA, dockB).multiplyScalar(0.5).addScaledVector(dside, s);
      dark.box(dyaw.clone().setPosition(curbMid.x, curbMid.y + 0.04, curbMid.z), new THREE.Vector3(0.09, 0.09, dlen));
      const bollardPos = dockA.clone().addScaledVector(dd, 0.55).addScaledVector(dside, s * 0.88);
      dark.box(new THREE.Matrix4().makeTranslation(bollardPos.x, bollardPos.y + 0.18, bollardPos.z), new THREE.Vector3(0.18, 0.36, 0.18));
      dark.box(new THREE.Matrix4().makeTranslation(bollardPos.x, bollardPos.y + 0.36, bollardPos.z), new THREE.Vector3(0.23, 0.06, 0.23));
    }

    // Posts and ropes. No keeper would have climbed down here every night to light lamps for nobody.
    const rope = new MeshBuilder(false);
    for (const sidePts of [walkLeft, walkRight]) {
      const posts: THREE.Vector3[] = [];
      for (let i = 0; i < sidePts.length - 1; i++) {
        const a = sidePts[i];
        const b = sidePts[i + 1];
        const seg = a.distanceTo(b);
        const cnt = Math.max(1, Math.ceil(seg / POST_STEP));
        for (let k = 0; k < cnt; k++) {
          posts.push(new THREE.Vector3().lerpVectors(a, b, k / cnt));
        }
      }
      posts.push(sidePts[sidePts.length - 1]);
      for (let k = 0; k < posts.length; k++) {
        const p = posts[k];
        const postTop = 1.12;
        dark.box(
          new THREE.Matrix4().makeTranslation(p.x, p.y + (postTop - 1.8) * 0.5, p.z),
          new THREE.Vector3(0.11, postTop + 1.8, 0.11),
        );
        // Heavy post collar flange at deck/step height
        dark.box(new THREE.Matrix4().makeTranslation(p.x, p.y + 0.05, p.z), new THREE.Vector3(0.17, 0.08, 0.17));
        if (k > 0) {
          const q = posts[k - 1];
          for (const hgt of [0.55, 1.02]) {
            this.ropeSpan(rope, new THREE.Vector3(q.x, q.y + hgt, q.z), new THREE.Vector3(p.x, p.y + hgt, p.z), 0.07);
          }
        }
      }
    }

    this.group.add(wood.toMesh(Tex.material(Tex.planks(), 'planks', 1.15, 0.8, 2.2)));
    this.group.add(dark.toMesh(Tex.material(Tex.planks(), 'planks', 1.15, 0.45, 2.2)));
    this.group.add(rope.toMesh(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.13, 0.13, 0.13), roughness: 1.0 })));
  }

  private ropeSpan(b: MeshBuilder, p0: THREE.Vector3, p1: THREE.Vector3, sag: number): void {
    const mid = new THREE.Vector3().addVectors(p0, p1).multiplyScalar(0.5);
    mid.y -= sag;
    for (const [a, c] of [
      [p0, mid],
      [mid, p1],
    ]) {
      const d = new THREE.Vector3().subVectors(c, a);
      const len = d.length();
      if (len < 0.01) continue;
      const dir = d.clone().divideScalar(len);
      const up = Math.abs(dir.y) < 0.95 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
      const xf = basisLookingAt(dir, up).setPosition(a.x + d.x * 0.5, a.y + d.y * 0.5, a.z + d.z * 0.5);
      b.box(xf, new THREE.Vector3(0.035, 0.035, len));
    }
  }

  private buildBoulders(): void {
    const b = new MeshBuilder(true);
    const sph = new THREE.SphereGeometry(1, 14, 9);
    const posAttr = sph.getAttribute('position');
    const idx = sph.getIndex()!;

    for (const item of this.meta.boulders) {
      const [ix, iy, iz, r, seed] = item;
      let rng = (seed | 0) || 1;
      const rand = () => {
        rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
        return rng / 4294967296;
      };
      const sx = r * (0.72 + rand() * 0.26);
      const sy = r * (0.55 + rand() * 0.27);
      const sz = r * (0.72 + rand() * 0.26);
      const yaw = rand() * Math.PI * 2;
      const rot = new THREE.Matrix4().makeRotationY(yaw);
      const centre = new THREE.Vector3(ix, iy + sy * 0.2, iz);

      const moved: THREE.Vector3[] = [];
      for (let i = 0; i < posAttr.count; i++) {
        const vx = posAttr.getX(i);
        const vy = posAttr.getY(i);
        const vz = posAttr.getZ(i);
        const kx = Math.round(vx * 40);
        const ky = Math.round(vy * 40);
        const kz = Math.round(vz * 40);
        const h = texHash(kx * 73 + ky * 37 + kz * 19, seed);
        const k = 0.88 + h * 0.24;
        const local = new THREE.Vector3(vx * sx * k, Math.max(vy, -0.4) * sy * k, vz * sz * k).applyMatrix4(rot);
        moved.push(centre.clone().add(local));
      }

      for (let t = 0; t < idx.count; t += 3) {
        const p0 = moved[idx.getX(t)];
        const p1 = moved[idx.getX(t + 1)];
        const p2 = moved[idx.getX(t + 2)];
        const nrm = new THREE.Vector3().subVectors(p1, p0).cross(new THREE.Vector3().subVectors(p2, p0));
        if (nrm.length() < 1e-5) continue;
        nrm.normalize();
        const triCenter = new THREE.Vector3().add(p0).add(p1).add(p2).divideScalar(3).sub(centre);
        if (nrm.dot(triCenter) < 0) nrm.negate();
        const n0 = nrm.clone().multiplyScalar(0.3).add(p0.clone().sub(centre).normalize()).normalize();
        const n1 = nrm.clone().multiplyScalar(0.3).add(p1.clone().sub(centre).normalize()).normalize();
        const n2 = nrm.clone().multiplyScalar(0.3).add(p2.clone().sub(centre).normalize()).normalize();
        b.tri(p0, p1, p2, n0, n1, n2);
      }
    }
    sph.dispose();
    if (!b.isEmpty()) {
      this.group.add(b.toMesh(Tex.material(Tex.rock(), 'rock', 2.0, 0.45, 3.0)));
      this.collision.addTriangles(b.faces);
    }
  }

  private buildBoundary(): void {
    const b = this.meta.bounds;
    const cx = (b.min_x + b.max_x) * 0.5;
    const cz = (b.min_z + b.max_z) * 0.5;
    const sx = b.max_x - b.min_x;
    const sz = b.max_z - b.min_z;
    const sides: Array<[THREE.Vector3, THREE.Vector3]> = [
      [new THREE.Vector3(b.max_x, 10, cz), new THREE.Vector3(2, 60, sz)],
      [new THREE.Vector3(b.min_x, 10, cz), new THREE.Vector3(2, 60, sz)],
      [new THREE.Vector3(cx, 10, b.max_z), new THREE.Vector3(sx, 60, 2)],
      [new THREE.Vector3(cx, 10, b.min_z), new THREE.Vector3(sx, 60, 2)],
    ];
    for (const [pos, size] of sides) {
      this.collision.addBox(size, pos, undefined, false);
    }
  }
}
