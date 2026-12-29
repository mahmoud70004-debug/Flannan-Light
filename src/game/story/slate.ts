import * as THREE from 'three';
import { Lighthouse } from '../lighthouse';
import { MeshBuilder } from '../meshBuilder';
import { Tex } from '../tex';

/** One chalk stroke: x0, y0, x1, y1 ... across the slate, 0..1 from its top left corner. */
export type Stroke = number[];

const W = 320;
const H = 240;

/** What a keeper draws if he is not asked to draw anything in particular. */
export const PLAIN_STROKE: Stroke = [0.1, 0.27, 0.104, 0.36, 0.098, 0.46, 0.106, 0.56, 0.102, 0.66];

/**
 * The same stroke again, set down further along the board: every waver of the hand in the same place.
 * Strokes fill rows; whatever the first one's size, the copies stay on the slate.
 */
export function copyOfStroke(s: Stroke, n: number): Stroke {
  if (n <= 0) return [...s];
  let x0 = 1;
  let x1 = 0;
  let y0 = 1;
  let y1 = 0;
  for (let i = 0; i < s.length; i += 2) {
    x0 = Math.min(x0, s[i]);
    x1 = Math.max(x1, s[i]);
    y0 = Math.min(y0, s[i + 1]);
    y1 = Math.max(y1, s[i + 1]);
  }
  const wide = Math.max(0.06, x1 - x0 + 0.045);
  const room = Math.max(1, Math.floor((0.95 - x0) / wide));
  const crowded = n >= room;
  // A board that has filled up is gone over again in smaller rows
  const k = crowded ? Math.min(0.42, 0.3 / Math.max(0.05, y1 - y0), 0.075 / Math.max(0.02, x1 - x0)) : 1;
  const step = crowded ? Math.max(0.05, (x1 - x0) * k + 0.03) : wide;
  const perRow = Math.max(1, Math.floor(0.88 / step));
  const m = crowded ? n - room : n;
  const ox = crowded ? 0.06 + (m % perRow) * step : x0 + n * wide;
  const oy = crowded ? 0.68 + (Math.floor(m / perRow) % 2) * 0.15 : y0;
  const kk = crowded ? Math.min(k, 0.13 / Math.max(0.05, y1 - y0)) : 1;
  return s.map((v, i) => (i % 2 === 0 ? ox + (v - x0) * k : oy + (v - y0) * kk));
}

/** The slate on top of the clockwork: one stroke for every winding. */
export class Slate {
  public readonly group = new THREE.Group();
  public readonly face: THREE.Mesh;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly tex: THREE.CanvasTexture;
  private readonly blank: HTMLCanvasElement;
  private strokes: Stroke[] = [];

  constructor() {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    this.ctx = c.getContext('2d');
    this.tex = new THREE.CanvasTexture(c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = 4;
    this.blank = Slate.worn();
    const wood = Tex.material(Tex.planks(), 'planks', 1.2, 0.7, 2.1);
    for (const [w, h, x, y] of [
      [0.44, 0.025, 0, 0.1625],
      [0.44, 0.025, 0, -0.1625],
      [0.025, 0.3, 0.2075, 0],
      [0.025, 0.3, -0.2075, 0],
    ]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.022), wood);
      b.position.set(x, y, 0);
      this.group.add(b);
    }
    this.face = new THREE.Mesh(new THREE.PlaneGeometry(0.39, 0.3), new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.95 }));
    this.face.position.z = 0.002;
    const back = new THREE.Mesh(new THREE.PlaneGeometry(0.39, 0.3).rotateY(Math.PI), wood);
    back.position.z = -0.004;
    this.group.add(this.face, back);
    // Leaning back like a lectern on the cabinet, so the sea can be seen over it
    this.group.position.set(-1.13, Lighthouse.TOP_Y + 1.15, 0.65);
    this.group.rotation.x = -0.98;
    this.draw();
  }

  /** Slate with the ghosts of older strokes that somebody has wiped away with his sleeve. */
  private static worn(): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const g = c.getContext('2d');
    if (!g) return c;
    g.fillStyle = '#20262b';
    g.fillRect(0, 0, W, H);
    let s = 41;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    g.lineCap = 'round';
    for (let row = 0; row < 4; row++) {
      for (let i = 0; i < 25; i++) {
        const x = 16 + i * 12 + rnd() * 3;
        const y = 20 + row * 55 + rnd() * 4;
        g.strokeStyle = `rgba(170,186,196,${0.03 + rnd() * 0.05})`;
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x + (rnd() - 0.5) * 5, y + 34);
        g.stroke();
      }
    }
    for (let i = 0; i < 16; i++) {
      g.strokeStyle = `rgba(160,176,186,${0.02 + rnd() * 0.03})`;
      g.lineWidth = 26 + rnd() * 20;
      g.beginPath();
      const y = rnd() * H;
      g.moveTo(rnd() * W * 0.4, y);
      g.quadraticCurveTo(W / 2, y - 30 + rnd() * 60, W * (0.6 + rnd() * 0.4), y + rnd() * 20);
      g.stroke();
    }
    return c;
  }

  public set(strokes: Stroke[], under: Stroke | null = null): void {
    this.strokes = strokes;
    this.draw(under);
  }

  public get count(): number {
    return this.strokes.length;
  }

  private draw(extra: Stroke | null = null): void {
    const g = this.ctx;
    if (!g) return;
    g.drawImage(this.blank, 0, 0);
    for (const s of extra ? [...this.strokes, extra] : this.strokes) this.chalk(g, s);
    this.tex.needsUpdate = true;
  }

  private chalk(g: CanvasRenderingContext2D, s: Stroke): void {
    if (s.length < 4) return;
    let seed = 9;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const [w, a] of [
      [8, 0.3],
      [5.5, 0.75],
      [3, 0.95],
    ]) {
      g.strokeStyle = `rgba(226,234,238,${a})`;
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(s[0] * W, s[1] * H);
      for (let i = 2; i < s.length; i += 2) g.lineTo(s[i] * W, s[i + 1] * H);
      g.stroke();
    }
    // Chalk skips over the grain
    for (let i = 0; i < s.length - 2; i += 2) {
      for (let k = 0; k < 5; k++) {
        const t = rnd();
        g.fillStyle = `rgba(32,38,43,${0.4 + rnd() * 0.5})`;
        g.fillRect(
          (s[i] + (s[i + 2] - s[i]) * t) * W - 4 + rnd() * 8,
          (s[i + 1] + (s[i + 3] - s[i + 1]) * t) * H - 2 + rnd() * 4,
          1.6,
          1.2,
        );
      }
    }
  }
}

const PANE = 192;
const CELLS = 16;

/** The one window that takes all the spray. The salt comes off exactly where the rag has been. */
export class SaltPane {
  public static readonly FROM = -45;
  public static readonly TO = -22.5;
  public static readonly ANGLE = (SaltPane.FROM + SaltPane.TO) / 2;
  public static readonly Y0 = Lighthouse.TOP_Y + 0.93;
  public static readonly Y1 = Lighthouse.TOP_Y + 2.02;
  public readonly mesh: THREE.Mesh;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly tex: THREE.CanvasTexture;
  private readonly mat: THREE.MeshStandardMaterial;
  private readonly clean = new Uint8Array(CELLS * CELLS);
  private cleaned = 0;

  constructor() {
    const c = document.createElement('canvas');
    c.width = c.height = PANE;
    this.ctx = c.getContext('2d');
    this.tex = new THREE.CanvasTexture(c);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mat = new THREE.MeshStandardMaterial({
      map: this.tex,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      roughness: 0.9,
      // Lit by the sky behind it. The pane is only ever wiped by day.
      emissive: 0xcfdbe3,
      emissiveMap: this.tex,
      emissiveIntensity: 0.7,
    });
    const g = new THREE.BufferGeometry();
    const pos: number[] = [];
    const uv: number[] = [];
    const nrm: number[] = [];
    const idx: number[] = [];
    const n = 6;
    for (let i = 0; i <= n; i++) {
      const k = i / n;
      // Seen from inside, the angle grows to the left
      const a = SaltPane.TO + (SaltPane.FROM - SaltPane.TO) * k + (0.5 - k) * 1.6 * -1;
      for (const v of [0, 1]) {
        const p = MeshBuilder.polar(a, Lighthouse.LANTERN_R + 0.012, SaltPane.Y0 + (SaltPane.Y1 - SaltPane.Y0) * v);
        pos.push(p.x, p.y, p.z);
        const d = MeshBuilder.radial(a).negate();
        nrm.push(d.x, d.y, d.z);
        uv.push(k, v);
      }
      if (i < n) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
  }

  /** How much of the sky comes through it: less, seen from without against a dark room. */
  public set lit(v: number) {
    this.mat.emissiveIntensity = v;
  }

  public salt(): void {
    this.lit = 0.7;
    this.clean.fill(0);
    this.cleaned = 0;
    this.mat.opacity = 1;
    this.mesh.visible = true;
    const g = this.ctx;
    if (!g) return;
    g.globalCompositeOperation = 'source-over';
    g.clearRect(0, 0, PANE, PANE);
    g.fillStyle = 'rgba(176,190,200,0.78)';
    g.fillRect(0, 0, PANE, PANE);
    let s = 1187;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 420; i++) {
      const x = rnd() * PANE;
      const y = rnd() * PANE;
      const r = 2 + rnd() * rnd() * 22;
      const v = 150 + Math.floor(rnd() * 90);
      const q = g.createRadialGradient(x, y, r * 0.2, x, y, r);
      q.addColorStop(0, `rgba(${v},${v + 8},${v + 14},${0.08 + rnd() * 0.2})`);
      q.addColorStop(0.8, `rgba(${v},${v + 8},${v + 14},${0.1 + rnd() * 0.25})`);
      q.addColorStop(1, `rgba(${v},${v},${v},0)`);
      g.fillStyle = q;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // where the spray has run
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 26; i++) {
      const x = rnd() * PANE;
      g.strokeStyle = `rgba(0,0,0,${0.12 + rnd() * 0.22})`;
      g.lineWidth = 1 + rnd() * 2.4;
      g.beginPath();
      g.moveTo(x, rnd() * 60);
      g.lineTo(x + (rnd() - 0.5) * 6, 70 + rnd() * 130);
      g.stroke();
    }
    this.tex.needsUpdate = true;
  }

  /** Draws the rag from one point to another, uv. */
  public wipe(u0: number, v0: number, u1: number, v1: number, radius = 0.125): void {
    const g = this.ctx;
    const steps = Math.max(1, Math.ceil(Math.hypot(u1 - u0, v1 - v0) / 0.03));
    for (let i = 1; i <= steps; i++) {
      const u = u0 + ((u1 - u0) * i) / steps;
      const v = v0 + ((v1 - v0) * i) / steps;
      if (g) {
        const x = u * PANE;
        const y = (1 - v) * PANE;
        const r = radius * PANE;
        g.globalCompositeOperation = 'destination-out';
        const q = g.createRadialGradient(x, y, r * 0.35, x, y, r);
        q.addColorStop(0, 'rgba(0,0,0,0.75)');
        q.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = q;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      for (let cy = 0; cy < CELLS; cy++) {
        for (let cx = 0; cx < CELLS; cx++) {
          const k = cy * CELLS + cx;
          if (this.clean[k] || Math.hypot((cx + 0.5) / CELLS - u, (cy + 0.5) / CELLS - v) > radius * 0.86) continue;
          this.clean[k] = 1;
          this.cleaned += 1;
        }
      }
    }
    this.tex.needsUpdate = true;
  }

  public get progress(): number {
    return this.cleaned / (CELLS * CELLS);
  }

  /** How much of a round patch has been wiped, 0..1. */
  public cleanAround(u: number, v: number, r: number): number {
    let n = 0;
    let c = 0;
    for (let cy = 0; cy < CELLS; cy++) {
      for (let cx = 0; cx < CELLS; cx++) {
        if (Math.hypot((cx + 0.5) / CELLS - u, (cy + 0.5) / CELLS - v) > r) continue;
        n += 1;
        c += this.clean[cy * CELLS + cx];
      }
    }
    return n ? c / n : 0;
  }

  /** The last film goes by itself. */
  public set film(k: number) {
    this.mat.opacity = k;
    this.mesh.visible = k > 0.01;
  }

  /** A point on the pane in the tower's own space. */
  public static at(u: number, v: number, r = Lighthouse.LANTERN_R): THREE.Vector3 {
    return MeshBuilder.polar(SaltPane.TO + (SaltPane.FROM - SaltPane.TO) * u, r, SaltPane.Y0 + (SaltPane.Y1 - SaltPane.Y0) * v);
  }
}
