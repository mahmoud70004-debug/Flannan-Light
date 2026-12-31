import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { Tex } from './tex';

/**
 * What the rooms are fitted with. Two files: rooms.glb is carved for this tower (tools/rooms/build.py); props.glb is
 * furniture, tools and stones scanned by Poly Haven and brought to the lightness of this place (tools/props/bring.py).
 * They have to be here before the tower is built. Where they are not, as in the tests, the rooms stand empty.
 */
type Stuff = 'wood' | 'iron' | 'brass' | 'linen' | 'wool' | 'stone' | 'rope' | 'dark' | 'dome' | 'chimney' | 'glass' | 'slate' | 'peat' | 'hull' | 'net' | 'wall' | 'turf' | 'bone';

const carved = new Map<string, THREE.BufferGeometry>();
const scanned = new Map<string, THREE.BufferGeometry>();
let sheet: THREE.Texture | null = null;

/** Metres of the stuff that one picture of it covers. */
const TILE: Partial<Record<Stuff, number>> = { wood: 0.9, iron: 1.1, dome: 1.6, linen: 0.5, wool: 0.45, stone: 1.1, rope: 0.12, slate: 0.9, peat: 0.6, hull: 0.9, net: 0.22, wall: 2.6, turf: 1.3 };

export async function loadFittings(url: (path: string) => string): Promise<void> {
  if (sheet) return;
  const gltf = new GLTFLoader();
  const read = async (file: string, into: Map<string, THREE.BufferGeometry>) => {
    const { scene } = await gltf.loadAsync(url(`assets/models/${file}.glb`));
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) into.set(m.name, m.geometry);
    });
  };
  const [, , picture] = await Promise.all([read('rooms', carved), read('props', scanned), new THREE.TextureLoader().loadAsync(url('assets/textures/props.webp'))]);
  picture.flipY = false;
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.minFilter = THREE.LinearMipmapLinearFilter;
  picture.anisotropy = 4;
  sheet = picture;
  for (const [name, g] of carved) {
    const k = TILE[name.split('_')[1] as Stuff];
    const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
    if (!k || !uv) continue;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / k, uv.getY(i) / k);
  }
}

/** Indoors the sky does not light what it cannot see. */
function keepIn(m: THREE.MeshStandardMaterial, indirect: number, extra = ''): THREE.MeshStandardMaterial {
  m.customProgramCacheKey = () => `fit_${indirect}_${extra.length}`;
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <aomap_fragment>',
      `#include <aomap_fragment>
      reflectedLight.indirectDiffuse *= ${indirect.toFixed(2)};
      reflectedLight.indirectSpecular *= ${indirect.toFixed(2)};
      ${extra}`,
    );
  };
  return m;
}

const made = new Map<string, THREE.Material>();

export function stuffOf(stuff: Stuff, indirect: number): THREE.Material {
  const key = `${stuff}:${indirect}`;
  const old = made.get(key);
  if (old) return old;
  const plain = (o: THREE.MeshStandardMaterialParameters) => keepIn(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, ...o }), indirect);
  const laid = (entry: ReturnType<typeof Tex.linen>, o: THREE.MeshStandardMaterialParameters = {}) =>
    plain({ map: entry.texture, normalMap: entry.slope ?? null, normalScale: new THREE.Vector2(1.1, 1.1), ...o });
  let m: THREE.Material;
  if (stuff === 'wood') m = laid(Tex.scan('timber', Tex.planks), { color: 0xffffff });
  else if (stuff === 'iron') m = laid(Tex.scan('iron', Tex.rough), { roughness: 0.62, metalness: 0.2 });
  else if (stuff === 'dome') m = laid(Tex.rough(), { roughness: 0.75, metalness: 0.15 });
  else if (stuff === 'linen') m = laid(Tex.linen(), { side: THREE.DoubleSide });
  else if (stuff === 'wool') m = laid(Tex.wool(), { side: THREE.DoubleSide, roughness: 1 });
  else if (stuff === 'rope') m = laid(Tex.burlap());
  else if (stuff === 'stone') m = laid(Tex.scan('stone', Tex.rough));
  else if (stuff === 'slate') m = laid(Tex.scan('stone', Tex.rough), { roughness: 0.7 });
  else if (stuff === 'peat') m = laid(Tex.scan('stone', Tex.rough), { roughness: 1 });
  else if (stuff === 'hull') m = laid(Tex.scan('timber', Tex.planks), { side: THREE.DoubleSide, roughness: 0.75 });
  else if (stuff === 'net') m = laid(Tex.burlap(), { side: THREE.DoubleSide });
  else if (stuff === 'turf') m = laid(Tex.islandTurf(), { side: THREE.DoubleSide, roughness: 1 });
  else if (stuff === 'wall') m = laid(Tex.plaster());
  else if (stuff === 'brass') m = plain({ color: 0xd8d2c0, roughness: 0.36, metalness: 0.62 });
  else if (stuff === 'chimney')
    m = plain({ color: 0x9fb0ba, roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide });
  else m = plain({ color: 0xffffff, roughness: 1 });
  made.set(key, m);
  return m;
}

/** The great lens. Each ring of it catches the sky on its shoulder; that is what is seen of it by day. */
export function lensGlass(): THREE.MeshStandardMaterial {
  return keepIn(
    new THREE.MeshStandardMaterial({ color: 0x45454a, emissive: 0x000000, roughness: 0.1, metalness: 0.25, transparent: true, opacity: 0.6, vertexColors: true }),
    1,
    `{
      float edge = 1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
      float band = smoothstep(0.25, 0.9, edge);
      reflectedLight.indirectDiffuse += irradiance * RECIPROCAL_PI * (0.26 + 1.2 * band * band) * vColor.r;
      diffuseColor.a = clamp(diffuseColor.a * (0.6 + 0.85 * band), 0.0, 1.0);
    }`,
  );
}

/** Everything carved for one place, a mesh to each stuff it is made of. */
export function fit(room: string, indirect = 0.38, own: Partial<Record<Stuff, THREE.Material>> = {}): THREE.Group {
  const g = new THREE.Group();
  g.name = room;
  for (const [name, geometry] of carved) {
    const [where, stuff] = name.split('_') as [string, Stuff];
    if (where !== room) continue;
    const m = new THREE.Mesh(geometry, own[stuff] ?? stuffOf(stuff, indirect));
    m.name = name;
    m.receiveShadow = stuff !== 'glass' && stuff !== 'chimney';
    if (stuff === 'chimney') m.renderOrder = 3;
    if (stuff === 'glass') m.renderOrder = 4;
    g.add(m);
  }
  return g;
}

export const shapeOf = (name: string): THREE.BufferGeometry | undefined => carved.get(name);

/** One carved thing set down many times over in one place, joined to a mesh for each stuff. */
export class Strewer {
  private readonly parts = new Map<Stuff, THREE.BufferGeometry[]>();

  public put(what: string, at: THREE.Matrix4, tone = 1): this {
    for (const [name, src] of carved) {
      const [who, stuff] = name.split('_') as [string, Stuff];
      if (who !== what) continue;
      const g = src.clone().applyMatrix4(at);
      if (tone !== 1) {
        const c = g.getAttribute('color') as THREE.BufferAttribute;
        for (let i = 0; i < c.count; i++) c.setXYZ(i, c.getX(i) * tone, c.getY(i) * tone, c.getZ(i) * tone);
      }
      const list = this.parts.get(stuff);
      if (list) list.push(g);
      else this.parts.set(stuff, [g]);
    }
    return this;
  }

  public done(shadow: boolean): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const [stuff, list] of this.parts) {
      const m = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(list, false)!, stuffOf(stuff, 1));
      for (const g of list) g.dispose();
      m.castShadow = shadow && stuff !== 'dark';
      m.receiveShadow = true;
      out.push(m);
    }
    this.parts.clear();
    return out;
  }
}

const sheets = new Map<number, THREE.MeshStandardMaterial>();

function sheetMaterial(indirect: number): THREE.MeshStandardMaterial {
  let m = sheets.get(indirect);
  if (!m) {
    m = keepIn(new THREE.MeshStandardMaterial({ map: sheet, vertexColors: true, roughness: 0.82, metalness: 0.05 }), indirect);
    sheets.set(indirect, m);
  }
  return m;
}

/** How large a thing is as it comes, so that it can be made to fit where it goes. */
export function sizeOf(name: string): THREE.Vector3 {
  const g = scanned.get(name);
  if (!g) return new THREE.Vector3(1, 1, 1);
  if (!g.boundingBox) g.computeBoundingBox();
  return g.boundingBox!.getSize(new THREE.Vector3());
}

export interface Standing {
  /** Turn about the upright, degrees; or the whole turn, for what lies or leans. */
  yaw?: number;
  turn?: THREE.Euler;
  /** One number for all of it, or the size it is to have, metres. */
  scale?: number;
  size?: [number, number, number];
  tone?: number;
}

/** Sets scanned things about a place and joins them into one mesh, so that a full room is drawn as cheaply as a bare one. */
export class Placer {
  private readonly parts: THREE.BufferGeometry[] = [];

  /** `at`: the middle of its foot. */
  public put(name: string, x: number, y: number, z: number, how: Standing = {}): this {
    const src = scanned.get(name);
    if (!src) return this;
    const g = src.clone();
    const s = new THREE.Vector3().setScalar(how.scale ?? 1);
    if (how.size) {
      const own = sizeOf(name);
      s.set(how.size[0] / own.x, how.size[1] / own.y, how.size[2] / own.z);
    }
    const q = new THREE.Quaternion().setFromEuler(how.turn ?? new THREE.Euler(0, ((how.yaw ?? 0) * Math.PI) / 180, 0));
    // Quantised normals would not survive being turned
    const n = src.getAttribute('normal') as THREE.BufferAttribute;
    const real = new Float32Array(n.count * 3);
    for (let i = 0; i < n.count; i++) real.set([n.getX(i), n.getY(i), n.getZ(i)], i * 3);
    g.setAttribute('normal', new THREE.BufferAttribute(real, 3));
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, s));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n.count * 3).fill(how.tone ?? 1), 3));
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
    this.parts.push(g);
    return this;
  }

  /** What has been set out so far, as one mesh. */
  public done(indirect = 0.38, shadow = true): THREE.Mesh | null {
    if (!this.parts.length) return null;
    const g = BufferGeometryUtils.mergeGeometries(this.parts, false)!;
    for (const p of this.parts) p.dispose();
    this.parts.length = 0;
    const m = new THREE.Mesh(g, sheetMaterial(indirect));
    m.castShadow = shadow;
    m.receiveShadow = true;
    return m;
  }
}
