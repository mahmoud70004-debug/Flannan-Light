import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { AtmospherePreset } from './atmosphere';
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
  private bulbMat!: THREE.MeshBasicMaterial;
  private haloGroup = new THREE.Group();
  private lampPoints: THREE.Vector3[] = [];
  private terrainMeshes: Array<{ mesh: THREE.Mesh }> = [];

  constructor(collision: CollisionWorld) {
    this.collision = collision;
  }

  private assetUrl(path: string): string {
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
    const rockMat = Tex.material(Tex.rock(), 'rock', 3.0, 1.15, 2.5, true);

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
            const l = Math.min(1.15, Math.pow(raw, 0.55) * 0.72 + 0.34);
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
        mesh.material = rockMat;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        if (mesh.name.startsWith('Terrain')) {
          this.terrainMeshes.push({ mesh });
        }
      }
    });
    this.group.add(gltf.scene);
    this.group.updateMatrixWorld(true);
  }

  public cutTerrainAndRegisterCollision(lhMatrixWorld: THREE.Matrix4): void {
    const hole = Lighthouse.TERRAIN_HOLE;
    const invLh = lhMatrixWorld.clone().invert();
    this.group.updateMatrixWorld(true);

    for (const { mesh } of this.terrainMeshes) {
      const geom = mesh.geometry;
      const posAttr = geom.getAttribute('position');
      const idx = geom.getIndex();
      const count = idx ? idx.count : posAttr.count;
      const toLocal = invLh.clone().multiply(mesh.matrixWorld);
      const keep: number[] = [];
      const v = new THREE.Vector3();

      for (let t = 0; t < count; t += 3) {
        const i0 = idx ? idx.getX(t) : t;
        const i1 = idx ? idx.getX(t + 1) : t + 1;
        const i2 = idx ? idx.getX(t + 2) : t + 2;
        let minX = Infinity;
        let maxX = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        let maxY = -Infinity;
        let cx = 0;
        let cz = 0;
        for (const vi of [i0, i1, i2]) {
          v.fromBufferAttribute(posAttr, vi).applyMatrix4(toLocal);
          if (v.x < minX) minX = v.x;
          if (v.x > maxX) maxX = v.x;
          if (v.z < minZ) minZ = v.z;
          if (v.z > maxZ) maxZ = v.z;
          if (v.y > maxY) maxY = v.y;
          cx += v.x / 3;
          cz += v.z / 3;
        }
        const inShedHole =
          maxX >= hole.x &&
          minX <= hole.x + hole.w &&
          maxZ >= hole.z &&
          minZ <= hole.z + hole.d;
        const inTowerInterior = Math.hypot(cx, cz) < Lighthouse.R_IN - 0.1 && maxY < 1.2;
        const inBedroomFloor = cx > -1.45 && cx < 1.45 && cz > -6.2 && cz < -2.6 && maxY < 1.2;
        const inShedFloor = cx > 2.7 && cx < 6.1 && cz > -6.2 && cz < 1.6 && maxY < 1.2;
        if (inShedHole || inTowerInterior || inBedroomFloor || inShedFloor) continue;
        keep.push(i0, i1, i2);
      }
      geom.setIndex(keep);
      this.collision.addMeshTriangles(mesh, mesh.matrixWorld);
    }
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
      uBase: { value: 0.24 },
      uGlint: { value: 0.22 },
      uShoreMask: { value: shoreTex },
      uBounds: { value: new THREE.Vector4(b.min_x, b.min_z, b.max_x - b.min_x, b.max_z - b.min_z) },
      uFoamLevel: { value: 0.9 },
      uFogColor: { value: new THREE.Color(0.62, 0.62, 0.62) },
      uFogDensity: { value: 0.022 },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.seaUniforms,
      vertexShader: `
        varying vec3 vWpos;
        varying float vViewDist;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWpos = wp.xyz;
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
        varying vec3 vWpos;
        varying float vViewDist;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
        }

        void main() {
          float swell = (sin(vWpos.x * 0.30 + uTime * 0.7) + sin(vWpos.z * 0.37 - uTime * 0.5) + sin((vWpos.x + vWpos.z) * 0.18 + uTime * 0.4)) / 3.0;
          vec2 cell = floor(vWpos.xz * 0.9);
          float h = hash(cell);
          float on = step(0.93, sin(uTime * 1.3 + h * 6.2831) * 0.5 + 0.5) * step(0.82, h);

          vec2 uv = (vWpos.xz - uBounds.xy) / uBounds.zw;
          float mask = 0.0;
          if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) {
            mask = texture2D(uShoreMask, uv).r;
          }

          float n1 = hash(floor(vWpos.xz * 0.5));
          float n2 = hash(floor(vWpos.xz * 1.1) + 3.7);
          float band = sin(mask * 22.0 - uTime * 1.5 + n1 * 6.2831) * 0.5 + 0.5;
          float band2 = sin(mask * 41.0 + uTime * 2.1 + n2 * 6.2831) * 0.5 + 0.5;
          float surf = step(1.0 - uFoamLevel * mask * 0.8, (band * 0.6 + band2 * 0.4) * (0.5 + 0.5 * mask)) * step(0.05, mask);

          float shore = smoothstep(0.72, 1.0, mask);
          float foam = shore * (0.55 + 0.45 * sin(uTime * 1.1 + n1 * 12.0));

          float v = uBase + swell * 0.03 + on * uGlint + surf * 0.28 + foam * 0.16;
          vec3 col = vec3(clamp(v, 0.0, 1.0));
          float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vViewDist * vViewDist);
          col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });

    const plane = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), mat);
    plane.rotation.x = -Math.PI / 2;
    plane.position.y = SEA_Y;
    this.group.add(plane);
  }

  private buildSky(): void {
    this.skyUniforms = {
      uTime: { value: 0 },
      uTopColor: { value: new THREE.Color(0.4, 0.4, 0.4) },
      uHorizonColor: { value: new THREE.Color(0.62, 0.62, 0.62) },
      uCloudCover: { value: 0.72 },
      uCloudBright: { value: 0.8 },
      uCloudDark: { value: 0.44 },
      uGlowDir: { value: new THREE.Vector3(0, 0.3, -1) },
      uGlow: { value: 0.0 },
      uSpeed: { value: 0.012 },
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
        uniform float uCloudCover;
        uniform float uCloudBright;
        uniform float uCloudDark;
        uniform vec3 uGlowDir;
        uniform float uGlow;
        uniform float uSpeed;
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
          for (int i = 0; i < 5; i++) {
            v += a * noise(p);
            p = p * 2.03 + vec2(1.7, 9.2);
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 d = normalize(vDir);
          float h = max(d.y, 0.0);
          vec2 p = d.xz / (d.y + 0.22) * 1.3 + vec2(uTime * uSpeed, uTime * uSpeed * 0.35);
          float n = fbm(p);
          float cloud = smoothstep(1.0 - uCloudCover, 1.0 - uCloudCover + 0.35, n);
          float shade = fbm(p * 2.4 + vec2(3.1, 0.7));
          vec3 base = mix(uHorizonColor, uTopColor, smoothstep(0.0, 0.7, h));
          vec3 c = mix(base, vec3(mix(uCloudDark, uCloudBright, shade)), cloud);
          float g = max(dot(d, normalize(uGlowDir)), 0.0);
          c += (pow(g, 18.0) * 0.6 + pow(g, 4.0) * 0.12) * uGlow * (0.4 + 0.6 * cloud);
          c = mix(uHorizonColor, c, smoothstep(-0.03, 0.16, d.y));
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }
      `,
    });

    this.skyDome = new THREE.Mesh(new THREE.SphereGeometry(240, 24, 12), mat);
    this.skyDome.frustumCulled = false;
    this.skyDome.renderOrder = -10;
    this.group.add(this.skyDome);
  }

  public setSky(p: AtmospherePreset): void {
    this.skyUniforms.uTopColor.value.copy(p.sky_top);
    this.skyUniforms.uHorizonColor.value.copy(p.sky_horizon);
    this.skyUniforms.uCloudBright.value = p.cloud_bright;
    this.skyUniforms.uCloudDark.value = p.cloud_dark;
    this.skyUniforms.uCloudCover.value = p.cloud_cover;
    this.skyUniforms.uGlow.value = p.sky_glow;
    this.seaUniforms.uFogColor.value.copy(p.fog);
    this.seaUniforms.uFogDensity.value = p.fog_density;
    if (this.bulbMat) {
      this.bulbMat.color.setRGB(p.night ? 1 : 0.55, p.night ? 1 : 0.55, p.night ? 1 : 0.55);
    }
    this.haloGroup.visible = p.night;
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
    this.skyUniforms.uTime.value = timeSec;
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

    // Dock piles
    const dockA = pts[0];
    const dockB = pts[1];
    const dd = flat(new THREE.Vector3().subVectors(dockB, dockA));
    const dside = new THREE.Vector3(-dd.z, 0, dd.x);
    const dlen = Math.hypot(dockB.x - dockA.x, dockB.z - dockA.z);
    for (let k2 = 0.3; k2 <= dlen; k2 += 2.4) {
      for (const s of [-0.7, 0.7]) {
        const pp = dockA.clone().addScaledVector(dd, k2).addScaledVector(dside, s);
        dark.box(
          new THREE.Matrix4().makeTranslation(pp.x, (pp.y - 4) * 0.5 - 0.1, pp.z),
          new THREE.Vector3(0.24, pp.y + 4, 0.24),
        );
      }
    }

    // Posts, ropes, lamps
    const rope = new MeshBuilder(false);
    const bulbs = new MeshBuilder(false);
    for (const sidePts of [walkLeft, walkRight]) {
      const isLeft = sidePts === walkLeft;
      const posts: THREE.Vector3[] = [];
      const lamps: boolean[] = [];
      for (let i = 0; i < sidePts.length - 1; i++) {
        const a = sidePts[i];
        const b = sidePts[i + 1];
        const seg = a.distanceTo(b);
        const cnt = Math.max(1, Math.ceil(seg / POST_STEP));
        for (let k = 0; k < cnt; k++) {
          posts.push(new THREE.Vector3().lerpVectors(a, b, k / cnt));
          lamps.push(k === 0 && isLeft);
        }
      }
      posts.push(sidePts[sidePts.length - 1]);
      lamps.push(isLeft);
      for (let k = 0; k < posts.length; k++) {
        const p = posts[k];
        const top = lamps[k] ? 1.6 : 1.12;
        dark.box(new THREE.Matrix4().makeTranslation(p.x, p.y + (top - 1.8) * 0.5, p.z), new THREE.Vector3(0.11, top + 1.8, 0.11));
        if (lamps[k]) {
          dark.box(new THREE.Matrix4().makeTranslation(p.x, p.y + top - 0.04, p.z), new THREE.Vector3(0.24, 0.05, 0.05));
          const bp = new THREE.Vector3(p.x, p.y + top - 0.17, p.z);
          bulbs.box(new THREE.Matrix4().makeTranslation(bp.x, bp.y, bp.z), new THREE.Vector3(0.12, 0.17, 0.12));
          this.lampPoints.push(bp);
        }
        if (k > 0) {
          const q = posts[k - 1];
          for (const hgt of [0.55, 1.02]) {
            this.ropeSpan(rope, new THREE.Vector3(q.x, q.y + hgt, q.z), new THREE.Vector3(p.x, p.y + hgt, p.z), 0.07);
          }
        }
      }
    }

    this.group.add(wood.toMesh(Tex.material(Tex.planks(), 'planks', 1.0, 0.8, 1.8)));
    this.group.add(dark.toMesh(Tex.material(Tex.planks(), 'planks', 1.0, 0.45, 1.8)));
    this.group.add(rope.toMesh(new THREE.MeshStandardMaterial({ color: new THREE.Color(0.13, 0.13, 0.13), roughness: 1.0 })));

    this.bulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.55, 0.55, 0.55) });
    this.group.add(bulbs.toMesh(this.bulbMat, false, false));

    // Halos for night
    const size = 64;
    const hData = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const d = Math.min(1, Math.hypot((x / 63 - 0.5) * 2, (y / 63 - 0.5) * 2));
        const i = (y * size + x) * 4;
        hData[i] = 255;
        hData[i + 1] = 255;
        hData[i + 2] = 255;
        hData[i + 3] = Math.round((1 - d) * 0.55 * 255);
      }
    }
    const hTex = new THREE.DataTexture(hData, size, size, THREE.RGBAFormat);
    hTex.magFilter = THREE.LinearFilter;
    hTex.minFilter = THREE.LinearFilter;
    hTex.needsUpdate = true;
    const hMat = new THREE.SpriteMaterial({
      map: hTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    for (const lp of this.lampPoints) {
      const sp = new THREE.Sprite(hMat);
      sp.position.copy(lp);
      sp.scale.set(1.3, 1.3, 1);
      this.haloGroup.add(sp);
    }
    this.haloGroup.visible = false;
    this.group.add(this.haloGroup);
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
    const sph = new THREE.SphereGeometry(1, 12, 6);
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
        const n0 = nrm.clone().add(p0.clone().sub(centre).normalize()).normalize();
        const n1 = nrm.clone().add(p1.clone().sub(centre).normalize()).normalize();
        const n2 = nrm.clone().add(p2.clone().sub(centre).normalize()).normalize();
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
