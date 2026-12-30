import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';

/** How far below the hand or hook the flame burns. */
export const FLAME_DROP = 0.225;

/** The station's storm lantern: tin chimney, wire guard, a wick in a glass. It hangs from its origin by the bail. */
export class StormLantern {
  public readonly group = new THREE.Group();
  private readonly glass: THREE.MeshBasicMaterial;
  private readonly wick: THREE.Mesh;

  constructor() {
    const tin = new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.6, metalness: 0.3 });
    const parts: THREE.BufferGeometry[] = [];
    const rod = (a: THREE.Vector3, b: THREE.Vector3, r: number) => {
      const d = b.clone().sub(a);
      const g = new THREE.CylinderGeometry(r, r, d.length(), 5, 1);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
      const m = a.clone().add(b).multiplyScalar(0.5);
      parts.push(g.translate(m.x, m.y, m.z));
    };
    const drum = (top: number, bottom: number, y0: number, y1: number, seg = 14) =>
      parts.push(new THREE.CylinderGeometry(top, bottom, y0 - y1, seg, 1).translate(0, (y0 + y1) / 2, 0));
    const P = (x: number, y: number, z = 0) => new THREE.Vector3(x, y, z);
    // the bail
    rod(P(-0.05, 0), P(0.05, 0), 0.0035);
    for (const s of [-1, 1]) {
      rod(P(s * 0.05, 0), P(s * 0.066, -0.045), 0.003);
      rod(P(s * 0.066, -0.045), P(s * 0.06, -0.14), 0.003);
      // the two air tubes that make it a storm lantern
      rod(P(s * 0.03, -0.112), P(s * 0.06, -0.13), 0.006);
      rod(P(s * 0.06, -0.13), P(s * 0.06, -0.28), 0.006);
      rod(P(s * 0.06, -0.28), P(s * 0.044, -0.295), 0.006);
    }
    drum(0.017, 0.022, -0.082, -0.1);
    drum(0.026, 0.044, -0.1, -0.128);
    drum(0.046, 0.046, -0.128, -0.137);
    drum(0.03, 0.046, -0.262, -0.276);
    drum(0.052, 0.058, -0.276, -0.288);
    drum(0.058, 0.055, -0.288, -0.33);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const x = Math.sin(a) * 0.043;
      const z = Math.cos(a) * 0.043;
      rod(P(x, -0.134, z), P(x, -0.268, z), 0.0018);
    }
    const body = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(parts, false)!, tin);
    for (const g of parts) g.dispose();
    body.castShadow = true;

    this.glass = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide });
    const profile = [
      [0.026, -0.137],
      [0.036, -0.165],
      [0.04, -0.205],
      [0.036, -0.24],
      [0.028, -0.263],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const glass = new THREE.Mesh(new THREE.LatheGeometry(profile, 14), this.glass);
    this.wick = new THREE.Mesh(
      new THREE.SphereGeometry(0.0115, 8, 8).scale(1, 2.3, 1).translate(0, 0.02, 0),
      new THREE.MeshBasicMaterial({ color: 0xffcf86 }),
    );
    this.wick.position.y = -FLAME_DROP - 0.022;
    this.group.add(body, this.wick, glass);
    this.burn(1, 0);
  }

  /** flame: 1 burning clear, 0 out. */
  public burn(flame: number, t: number, leanX = 0, leanZ = 0): void {
    this.wick.visible = flame > 0.01;
    const k = 0.25 + 0.75 * flame;
    this.wick.scale.set(k, k * (1 + 0.09 * Math.sin(t * 13) + 0.05 * Math.sin(t * 21.7)), k);
    this.wick.rotation.set(leanZ * (1 + 0.12 * Math.sin(t * 5.3)), 0, -leanX * (1 + 0.12 * Math.sin(t * 5.3)));
    if (leanX || leanZ) this.wick.scale.y *= 1.25;
    this.glass.color.setRGB(0.05 + 0.5 * flame, 0.06 + 0.2 * flame, 0.075 + 0.02 * flame);
  }
}
