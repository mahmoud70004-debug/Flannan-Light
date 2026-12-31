import * as THREE from 'three';

const _p = new THREE.Vector3();
/** Farther off than this a thing may move and its shadow be a little late. */
const NEAR = 18;

interface Caster {
  o: THREE.Mesh;
  wide: number;
  drawn: Float64Array;
}
const PARTS = [0, 4, 6, 8, 12, 13, 14];

/**
 * The sun's shadow is the dearest picture in the frame, bigger by far than the one on the screen, and the island does
 * not move. So it is drawn again only when the sun has moved, or something near enough to be seen that throws one.
 * The player's walking about is no reason: each thing is held against where it stood when it was last drawn.
 */
export class SunShadow {
  private readonly dir = new THREE.Vector3();
  private frame = 0;
  private casters: Caster[] = [];

  constructor(
    private readonly sun: THREE.DirectionalLight,
    private readonly scene: THREE.Scene,
  ) {
    sun.shadow.autoUpdate = false;
    sun.shadow.needsUpdate = true;
  }

  public redraw(): void {
    this.sun.shadow.needsUpdate = true;
  }

  public update(eye: THREE.Vector3): void {
    this.frame += 1;
    // As the hour turns the sun creeps: a few steps of it a second are as smooth as sixty
    if (this.frame % 5 === 0 && _p.copy(this.sun.position).sub(this.sun.target.position).normalize().distanceToSquared(this.dir) > 4e-6) {
      this.dir.copy(_p);
      this.redraw();
    }
    if (this.frame % 40 === 1) this.count();
    if (this.frame % 2) return;
    let moved = false;
    for (const c of this.casters) {
      const e = c.o.matrixWorld.elements;
      if (Math.abs(e[12] - eye.x) + Math.abs(e[14] - eye.z) > NEAR + c.wide) continue;
      for (let i = 0; i < 7; i++) {
        if (Math.abs(e[PARTS[i]] - c.drawn[i]) < 0.005) continue;
        moved = true;
        for (let k = 0; k < 7; k++) c.drawn[k] = e[PARTS[k]];
        break;
      }
    }
    if (moved) this.redraw();
  }

  /** Who throws one now. Things come and go with the story, but not many times a second. */
  private count(): void {
    const old = new Map(this.casters.map((c) => [c.o, c]));
    const now: Caster[] = [];
    let news = false;
    this.scene.traverseVisible((x) => {
      const o = x as THREE.Mesh;
      if (!o.castShadow || !o.isMesh) return;
      const known = old.get(o);
      if (known) {
        now.push(known);
        return;
      }
      if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
      news = true;
      const e = o.matrixWorld.elements;
      now.push({ o, wide: 1 + o.geometry.boundingSphere!.radius, drawn: Float64Array.from(PARTS, (i) => e[i]) });
    });
    if (news || now.length !== this.casters.length) this.redraw();
    this.casters = now;
  }
}
