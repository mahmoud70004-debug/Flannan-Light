import * as THREE from 'three';

const _p = new THREE.Vector3();
/** Farther off than this a thing may move and its shadow be a little late. */
const NEAR = 18;

/**
 * The sun's shadow is the dearest picture in the frame, bigger by far than the one on the screen, and the island does
 * not move. So it is drawn again only when the sun has moved, or something near enough to be seen that throws one.
 */
export class SunShadow {
  private last = '';
  private readonly dir = new THREE.Vector3();
  private frame = 0;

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
    if (_p.copy(this.sun.position).sub(this.sun.target.position).normalize().distanceToSquared(this.dir) > 4e-6) {
      this.dir.copy(_p);
      this.redraw();
    }
    if (++this.frame % 2) return;
    let a = 0;
    let b = 0;
    let n = 0;
    this.scene.traverseVisible((o) => {
      if (!o.castShadow || !(o as THREE.Mesh).isMesh) return;
      const e = o.matrixWorld.elements;
      if (!o.userData.wide) {
        const g = (o as THREE.Mesh).geometry;
        if (!g.boundingSphere) g.computeBoundingSphere();
        o.userData.wide = 1 + g.boundingSphere!.radius;
      }
      if (Math.abs(e[12] - eye.x) + Math.abs(e[14] - eye.z) > NEAR + o.userData.wide) return;
      n += 1;
      a += Math.round(e[12] * 200) * (n + 3) + Math.round(e[13] * 200) * (n + 7) + Math.round(e[14] * 200) * (n + 11);
      b += Math.round(e[0] * 200) * (n + 5) + Math.round(e[4] * 200) * (n + 13) + Math.round(e[6] * 200) * (n + 17) + Math.round(e[8] * 200) * (n + 19);
    });
    const now = `${n} ${a} ${b}`;
    if (now === this.last) return;
    this.last = now;
    this.redraw();
  }
}
