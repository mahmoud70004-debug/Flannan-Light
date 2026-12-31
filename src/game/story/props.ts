import * as THREE from 'three';
import { LOCK, oarAngles, strokeAt } from './oars';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { FLAME_DROP, StormLantern } from '../lantern';
import { Lighthouse } from '../lighthouse';
import { MeshBuilder, basisLookingAt } from '../meshBuilder';
import { Tex } from '../tex';
import { copyOfStroke, PLAIN_STROKE, SaltPane, Slate, type Stroke } from './slate';

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const TOP = Lighthouse.TOP_Y;
const FLOOR = Lighthouse.FLOOR_Y;

function box(w: number, h: number, d: number, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  g.translate(x, y, z);
  return g;
}

function cyl(r0: number, r1: number, h: number, x: number, y: number, z: number, rx = 0, rz = 0, seg = 12, open = false): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, h, seg, 1, open);
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, 0, rz)));
  g.translate(x, y, z);
  return g;
}

function merge(parts: THREE.BufferGeometry[], mat: THREE.Material): THREE.Mesh {
  const g = BufferGeometryUtils.mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (ctx) draw(ctx);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function glowTexture(): THREE.CanvasTexture {
  return canvasTexture(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.18, 'rgba(255,255,255,0.75)');
    g.addColorStop(0.5, 'rgba(255,255,255,0.16)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  });
}

/** The rowing boat of the tender. Bow toward -Z, the stern bench at +Z. */
export function buildBoat(): THREE.Group {
  const g = new THREE.Group();
  const wood = Tex.material(Tex.planks(), 'planks', 1.15, 0.6, 2.2);
  const dark = Tex.material(Tex.planks(), 'planks', 1.15, 0.32, 2.2);
  (wood as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
  // Hull: stations along z, each a half-section, both sides
  const st: Array<[number, number, number, number]> = [
    // z, half beam at gunwale, gunwale y, keel y
    [-2.35, 0.03, 0.72, 0.12],
    [-1.85, 0.42, 0.62, -0.06],
    [-1.0, 0.72, 0.52, -0.16],
    [0.1, 0.82, 0.48, -0.18],
    [1.1, 0.76, 0.5, -0.15],
    [1.75, 0.6, 0.56, -0.02],
  ];
  const sec = (s: [number, number, number, number], side: number) => [
    V(0, s[3], s[0]),
    V(side * s[1] * 0.62, s[3] + 0.07, s[0]),
    V(side * s[1] * 0.94, (s[2] + s[3]) * 0.5, s[0]),
    V(side * s[1], s[2], s[0]),
  ];
  const mb = new MeshBuilder(false);
  for (const side of [-1, 1]) {
    for (let i = 0; i < st.length - 1; i++) {
      const a = sec(st[i], side);
      const b = sec(st[i + 1], side);
      for (let k = 0; k < 3; k++) {
        const n = V(side, k === 0 ? -1.2 : -0.2, 0).normalize();
        mb.tri(a[k], a[k + 1], b[k + 1], n, n, n);
        mb.tri(a[k], b[k + 1], b[k], n, n, n);
      }
    }
  }
  const tr = sec(st[5], 1);
  const tl = sec(st[5], -1);
  const nz = V(0, 0, 1);
  for (let k = 0; k < 3; k++) {
    mb.tri(tr[k], tr[k + 1], tl[k + 1], nz, nz, nz);
    mb.tri(tr[k], tl[k + 1], tl[k], nz, nz, nz);
  }
  g.add(mb.toMesh(wood));
  const parts: THREE.BufferGeometry[] = [
    box(1.05, 0.05, 0.36, 0, 0.36, 1.42), // stern bench
    box(1.5, 0.05, 0.26, 0, 0.34, 0.1), // thwart
    box(1.0, 0.05, 0.24, 0, 0.4, -1.25),
    box(0.9, 0.03, 2.6, 0, -0.03, 0.1),
    box(0.86, 0.09, 0.05, 0, 0.03, 0.9), // the stretcher his boots push against
  ];
  for (const side of [-1, 1]) {
    for (let i = 0; i < st.length - 1; i++) {
      const a = V(side * st[i][1], st[i][2], st[i][0]);
      const b = V(side * st[i + 1][1], st[i + 1][2], st[i + 1][0]);
      const d = b.clone().sub(a);
      const m = basisLookingAt(d.clone().normalize());
      m.setPosition(a.clone().add(b).multiplyScalar(0.5));
      const r = new THREE.BoxGeometry(0.07, 0.06, d.length() + 0.05);
      r.applyMatrix4(m);
      parts.push(r);
    }
    // Thole pins, one either side of the oar
    for (const dz of [-0.045, 0.045]) parts.push(box(0.03, 0.17, 0.03, side * LOCK.x, 0.58, LOCK.z + dz));
    parts.push(box(0.08, 0.05, 0.22, side * LOCK.x, 0.525, LOCK.z));
  }
  g.add(merge(parts, dark));
  const oars = new THREE.Group();
  oars.name = 'oars';
  for (const side of [-1, 1]) {
    const o = new THREE.Group();
    o.position.set(side * LOCK.x, LOCK.y, LOCK.z);
    const m = merge(
      [
        cyl(0.026, 0.026, 2.1, side * 0.86, 0, 0, 0, Math.PI / 2, 8),
        cyl(0.02, 0.02, 0.26, side * -0.55, 0, 0, 0, Math.PI / 2, 8),
        box(0.56, 0.15, 0.016, side * 2.08, 0, 0),
      ],
      wood,
    );
    o.add(m);
    o.userData.side = side;
    oars.add(o);
  }
  g.add(oars);

  // A storm lantern on an iron staff: the only light on the water
  const iron = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.55, metalness: 0.4 });
  const staff = V(-0.7, 0, 0.82);
  g.add(
    merge(
      [
        cyl(0.011, 0.013, 1.05, staff.x, 0.9, staff.z, 0, 0, 6),
        cyl(0.008, 0.008, 0.3, staff.x + 0.14, 1.42, staff.z, 0, Math.PI / 2, 6),
      ],
      iron,
    ),
  );
  const lantern = new StormLantern();
  const lamp = lantern.group;
  lamp.name = 'lamp';
  lamp.userData.lantern = lantern;
  // From the top of the tower the flame itself is less than a pixel
  const glow = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffb765, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
  );
  glow.name = 'glow';
  glow.position.y = -FLAME_DROP;
  glow.scale.setScalar(2.4);
  glow.visible = false;
  lamp.add(glow);
  lamp.scale.setScalar(1.1);
  lamp.position.set(staff.x + 0.28, 1.415, staff.z);
  g.add(lamp);
  return g;
}

/** The boat's lantern: lit or not, always hanging plumb while the boat rolls under it. */
export function hangLamp(boat: THREE.Group, t: number, lit: boolean): void {
  const lamp = boat.getObjectByName('lamp');
  if (!lamp) return;
  lamp.rotation.x = -boat.rotation.x + Math.sin(t * 2.3) * 0.05;
  lamp.rotation.z = -boat.rotation.z * 1.4 + Math.sin(t * 1.9 + 1) * 0.06;
  (lamp.userData.lantern as StormLantern).burn(lit ? 1 : 0, t);
}

export function rowOars(boat: THREE.Group, t: number, moving = true): void {
  const oars = boat.getObjectByName('oars');
  if (!oars) return;
  const stroke = strokeAt(t);
  for (const o of oars.children) {
    const side = o.userData.side as number;
    if (moving) {
      oarAngles(side, stroke, o.rotation);
      // The blade bites upright and comes back flat over the water
      const flat = THREE.MathUtils.smoothstep(-Math.sin(stroke), 0.05, 0.5);
      o.children[0].rotation.x = side * flat * 1.35;
    } else o.rotation.set(0, side * 0.9, side * -0.04);
  }
}

/** Where on the pane the hand was laid. */
export const HAND_U = 0.56;
export const HAND_V = 0.62;

/** Every small object the story needs, built once and shown or hidden by the director. */
export class StoryProps {
  public readonly root = new THREE.Group();

  public readonly phonograph = new THREE.Group();
  private record!: THREE.Mesh;
  private phonoArm!: THREE.Group;
  public phonographTurning = false;

  public readonly telescope = new THREE.Group();
  public readonly signalLamp = new THREE.Group();
  public readonly foghorn = new THREE.Group();

  public readonly pane = new SaltPane();
  public readonly slate = new Slate();
  public strokes: Stroke[] = [];
  /** A lantern of the station's own, burning where nobody put it. */
  public readonly stray = new StormLantern();
  private strayGlow!: THREE.Sprite;
  /** The steamer's lamps, for a night when that is all of her there is. */
  public readonly shipLamps = new THREE.Group();
  public readonly handprint: THREE.Mesh;
  public readonly frost: THREE.Mesh;

  public readonly crate = new THREE.Group();
  public readonly oilCan = new THREE.Group();
  public readonly cups: THREE.Group;
  public readonly wallWriting: THREE.Mesh;

  public readonly farLight: THREE.Sprite;
  public readonly ship: THREE.Mesh;
  private papers = new Map<string, THREE.Object3D>();

  private prints: THREE.InstancedMesh;
  private printCount = 0;
  private static readonly MAX_PRINTS = 96;

  constructor() {
    const brass = new THREE.MeshStandardMaterial({ color: 0xa8a294, roughness: 0.35, metalness: 0.7 });
    const iron = Tex.material(Tex.rough(), 'rough', 1.1, 0.5, 1.35);
    const wood = Tex.material(Tex.planks(), 'planks', 1.2, 0.8, 2.1);
    const dark = Tex.material(Tex.planks(), 'planks', 1.2, 0.4, 2.1);
    const wax = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.45 });
    const paper = new THREE.MeshStandardMaterial({ color: 0xc9ccc9, roughness: 0.95 });
    const tin = new THREE.MeshStandardMaterial({ color: 0x8d9498, roughness: 0.5, metalness: 0.5 });

    // --- Phonograph -------------------------------------------------------
    const p = this.phonograph;
    p.add(merge([box(0.34, 0.13, 0.24, 0, 0.065, 0), box(0.38, 0.025, 0.28, 0, 0.012, 0), box(0.02, 0.1, 0.03, 0.16, 0.18, 0), box(0.02, 0.1, 0.03, -0.12, 0.18, 0)], dark));
    this.record = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.17, 18), wax);
    this.record.rotation.z = Math.PI / 2;
    this.record.position.set(0.02, 0.215, 0);
    p.add(this.record);
    this.phonoArm = new THREE.Group();
    this.phonoArm.position.set(0.02, 0.3, 0);
    this.phonoArm.add(merge([cyl(0.028, 0.028, 0.03, 0, -0.01, 0), cyl(0.008, 0.008, 0.1, 0, 0.02, -0.04, 0.6)], brass));
    const horn = new THREE.Mesh(
      new THREE.LatheGeometry([0.012, 0.018, 0.03, 0.055, 0.1, 0.17, 0.2].map((r, i) => new THREE.Vector2(r, [0, 0.12, 0.24, 0.34, 0.42, 0.48, 0.49][i])), 20),
      brass,
    );
    (horn.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    horn.rotation.x = 0.95;
    horn.position.set(0, 0.02, -0.02);
    horn.castShadow = true;
    this.phonoArm.add(horn);
    p.add(this.phonoArm);
    this.root.add(p);
    this.setPhonograph('bedroom');

    // --- On the gallery rail ---------------------------------------------
    const mount = (g: THREE.Group, angle: number, y = 1.22) => {
      g.position.copy(MeshBuilder.polar(angle, Lighthouse.RAIL_R, TOP + y));
      g.rotation.y = (angle * Math.PI) / 180;
      this.root.add(g);
    };
    this.telescope.add(
      merge([cyl(0.035, 0.042, 0.55, 0, 0.12, 0.05, Math.PI / 2), cyl(0.027, 0.027, 0.3, 0, 0.12, -0.32, Math.PI / 2), cyl(0.034, 0.03, 0.04, 0, 0.12, -0.48, Math.PI / 2)], brass),
      merge([cyl(0.03, 0.03, 0.16, 0, 0.0, 0), box(0.12, 0.03, 0.12, 0, -0.09, 0)], iron),
    );
    mount(this.telescope, StoryProps.TELESCOPE_ANGLE);
    this.signalLamp.add(
      merge([box(0.26, 0.3, 0.24, 0, 0.12, 0), cyl(0.06, 0.05, 0.1, 0, 0.32, 0), box(0.14, 0.03, 0.14, 0, -0.06, 0)], iron),
      merge([cyl(0.1, 0.1, 0.05, 0, 0.12, 0.14, Math.PI / 2, 0, 16), ...[-2, -1, 0, 1, 2].map((i) => box(0.19, 0.03, 0.008, 0, 0.12 + i * 0.036, 0.17, 0, 0.5))], brass),
      merge([cyl(0.008, 0.008, 0.12, 0.17, 0.12, 0, 0, Math.PI / 2, 6), box(0.03, 0.09, 0.02, 0.23, 0.12, 0)], brass),
    );
    mount(this.signalLamp, StoryProps.SIGNAL_ANGLE);
    const flare = new THREE.Mesh(
      new THREE.LatheGeometry([0.04, 0.05, 0.08, 0.14, 0.24, 0.27].map((r, i) => new THREE.Vector2(r, [0, 0.3, 0.55, 0.72, 0.86, 0.88][i])), 18),
      Tex.material(Tex.rough(), 'rough', 1.1, 0.6, 1.35),
    );
    (flare.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    flare.rotation.x = Math.PI / 2;
    flare.position.set(0, 0.16, -0.2);
    flare.castShadow = true;
    this.foghorn.add(flare, merge([cyl(0.1, 0.1, 0.34, 0, 0.12, -0.22), box(0.24, 0.05, 0.2, 0, -0.08, -0.1), box(0.32, 0.03, 0.03, 0, 0.33, -0.22)], iron));
    mount(this.foghorn, StoryProps.HORN_ANGLE);

    // --- The seaward pane, the slate, the second lantern --------------------
    this.root.add(this.pane.mesh, this.slate.group);
    this.handprint = new THREE.Mesh(
      new THREE.PlaneGeometry(0.17, 0.225),
      new THREE.MeshBasicMaterial({ map: StoryProps.handTexture(), transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.handprint.position.copy(SaltPane.at(HAND_U, HAND_V, Lighthouse.LANTERN_R + 0.02));
    this.handprint.rotation.y = Math.atan2(this.handprint.position.x, this.handprint.position.z);
    this.handprint.renderOrder = 5;
    this.handprint.visible = false;
    this.root.add(this.handprint);

    this.frost = new THREE.Mesh(
      new THREE.PlaneGeometry(0.44, 0.44),
      new THREE.MeshBasicMaterial({
        transparent: true,
        depthWrite: false,
        map: canvasTexture(96, 96, (c) => {
          c.strokeStyle = 'rgba(235,242,246,0.75)';
          let s = 21;
          const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
          for (let i = 0; i < 46; i++) {
            let x = rnd() * 96;
            let y = rnd() * 96;
            let a = rnd() * 6.28;
            c.beginPath();
            c.moveTo(x, y);
            for (let k = 0; k < 9; k++) {
              a += (rnd() - 0.5) * 0.9;
              x += Math.cos(a) * 5;
              y += Math.sin(a) * 5;
              c.lineTo(x, y);
            }
            c.stroke();
          }
          c.fillStyle = 'rgba(225,235,241,0.34)';
          c.fillRect(0, 0, 96, 96);
        }),
      }),
    );
    this.frost.position.set(-1.13, TOP + 0.78, 0.965);
    this.frost.visible = false;
    this.root.add(this.frost);

    // --- Things that are carried -----------------------------------------
    this.crate.add(
      merge([box(0.46, 0.32, 0.36, 0, 0.16, 0)], wood),
      merge([-0.12, 0.12].map((x) => box(0.05, 0.335, 0.375, x, 0.16, 0)), dark),
      merge([box(0.16, 0.005, 0.1, 0, 0.324, 0)], paper),
    );
    this.oilCan.add(merge([cyl(0.11, 0.11, 0.24, 0, 0.12, 0), cyl(0.11, 0.03, 0.07, 0, 0.275, 0), cyl(0.018, 0.012, 0.16, 0.08, 0.32, 0, 0, -0.6, 8), box(0.15, 0.016, 0.02, 0, 0.36, 0), box(0.016, 0.07, 0.02, -0.07, 0.325, 0), box(0.016, 0.07, 0.02, 0.07, 0.325, 0)], tin));
    this.crate.visible = false;
    this.oilCan.visible = false;
    this.root.add(this.crate, this.oilCan);

    // Two cups, set out for company
    this.cups = new THREE.Group();
    const tea = new THREE.MeshBasicMaterial({ color: 0x07090a });
    for (const [x, z] of [[-0.12, 0], [0.16, 0.06]]) {
      const c = merge([cyl(0.034, 0.042, 0.075, x, 0.04, z, 0, 0, 12, true), cyl(0.034, 0.034, 0.006, x, 0.004, z), box(0.008, 0.045, 0.03, x + 0.052, 0.042, z)], tin);
      const liquid = new THREE.Mesh(new THREE.CircleGeometry(0.037, 12), tea);
      liquid.rotation.x = -Math.PI / 2;
      liquid.position.set(x, 0.062, z);
      this.cups.add(c, liquid);
    }
    this.cups.position.set(1.32, FLOOR + 0.79, 1.72);
    this.cups.visible = false;
    this.root.add(this.cups);

    this.wallWriting = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 0.42),
      new THREE.MeshBasicMaterial({
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        map: canvasTexture(512, 144, (c) => {
          c.fillStyle = 'rgba(8,10,12,0.86)';
          c.font = '54px Georgia, serif';
          c.save();
          c.rotate(-0.02);
          c.fillText('NOBODY BEFORE', 24, 62);
          c.fillText('THE FOURTEENTH', 12, 124);
          c.restore();
        }),
      }),
    );
    this.wallWriting.position.set(-1.262, 2.05, -4.75);
    this.wallWriting.rotation.y = Math.PI / 2;
    this.wallWriting.visible = false;
    this.root.add(this.wallWriting);

    // --- Out at sea -------------------------------------------------------
    this.farLight = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0 }),
    );
    this.farLight.scale.setScalar(5);
    this.farLight.position.copy(MeshBuilder.polar(StoryProps.SIGNAL_ANGLE, 125, TOP - 10));
    this.root.add(this.farLight);
    this.ship = new THREE.Mesh(
      new THREE.PlaneGeometry(15, 7.5),
      new THREE.MeshBasicMaterial({
        transparent: true,
        fog: false,
        depthWrite: false,
        side: THREE.DoubleSide,
        opacity: 0,
        map: canvasTexture(256, 128, (c) => {
          c.fillStyle = '#1a2026';
          c.beginPath();
          c.moveTo(18, 84);
          c.lineTo(238, 80);
          c.lineTo(224, 108);
          c.lineTo(34, 108);
          c.closePath();
          c.fill();
          c.fillRect(92, 62, 62, 22);
          c.fillRect(112, 28, 15, 38);
          c.fillRect(56, 18, 3, 66);
          c.fillRect(190, 22, 3, 62);
          c.strokeStyle = '#1a2026';
          c.lineWidth = 1.4;
          c.beginPath();
          for (const [a, b, d, e] of [[57, 20, 22, 84], [57, 20, 112, 42], [191, 24, 234, 82], [191, 24, 128, 44]]) {
            c.moveTo(a, b);
            c.lineTo(d, e);
          }
          c.stroke();
          const s = c.createLinearGradient(120, 26, 220, 0);
          s.addColorStop(0, 'rgba(26,32,38,0.7)');
          s.addColorStop(1, 'rgba(26,32,38,0)');
          c.fillStyle = s;
          c.beginPath();
          c.moveTo(114, 28);
          c.quadraticCurveTo(160, 2, 246, 6);
          c.quadraticCurveTo(170, 18, 127, 30);
          c.fill();
        }),
      }),
    );
    this.root.add(this.ship);

    const lamp = (c: number, x: number, y: number, size: number) => {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: glowTexture(), color: c, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
      );
      s.position.set(x, y, 0);
      s.scale.setScalar(size);
      this.shipLamps.add(s);
    };
    lamp(0xffffff, -3.4, 7.4, 7);
    lamp(0xffffff, 5.6, 5.8, 5.4);
    for (const x of [-1.6, 0.4, 2.2, 4.1]) lamp(0xffb765, x, 1.4, 3);
    this.shipLamps.visible = false;
    this.root.add(this.shipLamps);

    this.strayGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffb765, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    );
    this.strayGlow.position.y = -FLAME_DROP;
    this.stray.group.add(this.strayGlow);
    this.stray.group.visible = false;

    // --- Papers -----------------------------------------------------------
    const page = (id: string, pos: THREE.Vector3, ry = 0, parent: THREE.Object3D = this.root, w = 0.2, h = 0.27) => {
      const g = new THREE.Group();
      g.add(merge([box(w, 0.004, h, 0, 0, 0)], paper));
      g.add(merge([0, 1, 2, 3, 4, 5].map((i) => box(w * (i === 5 ? 0.4 : 0.74), 0.0012, 0.006, i === 5 ? -w * 0.17 : 0, 0.0026, -h * 0.34 + i * h * 0.13)), iron));
      g.position.copy(pos);
      g.rotation.y = ry;
      g.visible = false;
      parent.add(g);
      this.papers.set(id, g);
      return g;
    };
    page('rennie_1', V(-0.72, FLOOR + 0.376, -3.68), 0.4);
    page('rennie_2', V(2.7 - 0.55, Lighthouse.STORE_FLOOR_Y + 0.922, -8 + 0.45), -0.3);
    const b = page('rennie_3', V(0, 0, 0), 0);
    b.position.copy(MeshBuilder.polar(136, Lighthouse.R_IN - 0.5, FLOOR + 1.27));
    b.rotation.set(Math.PI / 2 - 0.25, 0, 0);
    b.rotateZ(0);
    b.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), (-44 * Math.PI) / 180));
    page('own_hand', V(-0.62, 0.728, -5.62), 0.5);

    // --- Wet prints of bare feet -------------------------------------------
    const foot = new THREE.PlaneGeometry(0.17, 0.34);
    foot.rotateX(-Math.PI / 2);
    this.prints = new THREE.InstancedMesh(
      foot,
      new THREE.MeshStandardMaterial({
        map: StoryProps.footTexture(),
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        roughness: 0.12,
        metalness: 0.1,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      }),
      StoryProps.MAX_PRINTS,
    );
    this.prints.count = 0;
    this.prints.frustumCulled = false;
    this.prints.receiveShadow = true;
    this.prints.renderOrder = 2;
    this.root.add(this.prints);
  }

  public static readonly TELESCOPE_ANGLE = -52;
  public static readonly SIGNAL_ANGLE = -22;
  public static readonly HORN_ANGLE = -128;

  private static footTexture(): THREE.CanvasTexture {
    return canvasTexture(64, 128, (c) => {
      c.fillStyle = 'rgba(6,8,10,0.82)';
      const e = (x: number, y: number, rx: number, ry: number, r = 0) => {
        c.beginPath();
        c.ellipse(x, y, rx, ry, r, 0, Math.PI * 2);
        c.fill();
      };
      e(32, 104, 13, 17);
      e(38, 74, 9, 24, 0.12);
      e(31, 44, 19, 16, -0.15);
      e(17, 20, 6, 8);
      e(29, 16, 4.6, 7);
      e(38, 18, 4.2, 6.2);
      e(46, 23, 3.8, 5.6);
      e(52, 30, 3.4, 5);
    });
  }

  private static handTexture(): THREE.CanvasTexture {
    return canvasTexture(128, 160, (c) => {
      c.strokeStyle = 'rgba(232,240,244,0.8)';
      c.fillStyle = 'rgba(232,240,244,0.62)';
      c.lineCap = 'round';
      c.beginPath();
      c.ellipse(64, 112, 27, 30, 0, 0, Math.PI * 2);
      c.fill();
      c.lineWidth = 11;
      for (const [x0, y0, x1, y1] of [[44, 92, 26, 34], [57, 86, 51, 16], [72, 86, 78, 14], [85, 92, 104, 30], [88, 122, 118, 92]]) {
        c.beginPath();
        c.moveTo(x0, y0);
        c.lineTo(x1, y1);
        c.stroke();
      }
      // it slid before it let go
      const g = c.createLinearGradient(0, 130, 0, 160);
      g.addColorStop(0, 'rgba(232,240,244,0.4)');
      g.addColorStop(1, 'rgba(232,240,244,0)');
      c.fillStyle = g;
      c.fillRect(42, 130, 44, 30);
      // A print is grease and salt, not paint: broken where the skin did not touch.
      c.globalCompositeOperation = 'destination-out';
      let s = 77;
      const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < 230; i++) {
        c.fillStyle = `rgba(0,0,0,${0.25 + rnd() * 0.6})`;
        c.beginPath();
        c.ellipse(rnd() * 128, rnd() * 160, 1.5 + rnd() * 5, 1 + rnd() * 2.2, rnd() * 3, 0, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = 'rgba(0,0,0,0.7)';
      c.beginPath();
      c.ellipse(66, 110, 11, 15, 0.3, 0, Math.PI * 2);
      c.fill();
    });
  }

  public setPhonograph(where: 'bedroom' | 'tower'): void {
    if (where === 'bedroom') {
      this.phonograph.position.set(0.92, 0.777, -4.18);
      this.phonograph.rotation.y = -Math.PI / 2 - 0.25;
    } else {
      this.phonograph.position.copy(MeshBuilder.polar(-140, 1.95, TOP + 0.004));
      this.phonograph.rotation.y = (-140 * Math.PI) / 180 + Math.PI * 0.8;
    }
  }

  public hornMouth(out = new THREE.Vector3()): THREE.Vector3 {
    return this.phonograph.localToWorld(out.set(0, 0.55, 0.3));
  }

  /** `n` strokes on the slate: the first one his own, the rest the same one again. */
  public setTally(first: Stroke | null, n: number): void {
    this.strokes = Array.from({ length: n }, (_, i) => copyOfStroke(first ?? PLAIN_STROKE, i));
    this.slate.set(this.strokes);
  }

  /** Stands the second lantern somewhere, base on `floor`. `far` is how large its light reads from a distance. */
  public setStray(floor: THREE.Vector3 | null, far = 0): void {
    const g = this.stray.group;
    g.visible = floor !== null;
    if (!floor) return;
    g.position.copy(floor).add(V(0, 0.332, 0));
    this.strayGlow.scale.setScalar(Math.max(0.42, far));
  }

  /** 0 = clear glass at the burner, used for the frost on the works as well. */
  public setFrost(amount: number): void {
    this.frost.visible = amount > 0.01;
    (this.frost.material as THREE.MeshBasicMaterial).opacity = amount;
  }

  public showPaper(id: string, on: boolean): void {
    const p = this.papers.get(id);
    if (p) p.visible = on;
  }

  /** Lays bare wet footprints along a path given in the tower's own space. */
  public addPrints(path: THREE.Vector3[], stride = 0.5): void {
    const m = new THREE.Matrix4();
    let left = this.printCount % 2 === 0;
    let carry = 0;
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i];
      const b = path[i + 1];
      const d = b.clone().sub(a);
      const len = d.length();
      d.divideScalar(len);
      const side = V(d.z, 0, -d.x);
      let s = carry;
      while (s < len && this.printCount < StoryProps.MAX_PRINTS) {
        const pos = a.clone().addScaledVector(d, s).addScaledVector(side, left ? 0.085 : -0.085);
        pos.y += 0.02; // clear of the rug
        // the texture's toes are at -Z of the plane
        m.makeRotationY(Math.atan2(-d.x, -d.z) + (left ? 0.12 : -0.12));
        if (!left) m.scale(V(-1, 1, 1));
        m.setPosition(pos);
        this.prints.setMatrixAt(this.printCount++, m);
        left = !left;
        s += stride;
      }
      carry = s - len;
    }
    this.prints.count = this.printCount;
    this.prints.instanceMatrix.needsUpdate = true;
  }

  public clearPrints(): void {
    this.printCount = 0;
    this.prints.count = 0;
  }

  public update(dt: number, elapsed: number): void {
    if (this.phonographTurning) {
      this.record.rotation.x += dt * 7.5;
      this.phonoArm.rotation.z = Math.sin(elapsed * 7.5) * 0.006;
    }
  }
}
