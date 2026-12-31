import * as THREE from 'three';
import { caveLight } from '../caveMaterial';
import { glowTexture } from './props';

const COUNT = 110;
const BOX = 5;

interface Puff {
  s: THREE.Sprite;
  t: number;
  v: THREE.Vector3;
}

/** The air under the light: what hangs in it, seen where the lantern finds it, and his own breath going out on it. */
export class ColdAir {
  public readonly root = new THREE.Group();
  private readonly motes: THREE.Points;
  private readonly uniforms = {
    uEye: { value: new THREE.Vector3() },
    uLamp: caveLight.uLamp,
    uTime: caveLight.uTime,
    uLit: { value: 0 },
    uDraw: { value: new THREE.Vector3() },
  };
  private readonly puffs: Puff[] = [];
  private next = 1.5;
  private count = 0;

  constructor() {
    const at = new Float32Array(COUNT * 3);
    for (let i = 0; i < at.length; i++) at[i] = Math.random() * BOX;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(at, 3));
    this.motes = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        vertexShader: /* glsl */ `
          uniform vec3 uEye;
          uniform vec3 uLamp;
          uniform vec3 uDraw;
          uniform float uTime;
          uniform float uLit;
          varying float vK;
          void main() {
            // One box of air goes with him, and what leaves it on one side comes in on the other
            vec3 p = position + uDraw + 0.16 * vec3(sin(uTime * 0.31 + position.y * 5.0), sin(uTime * 0.23 + position.z * 4.0), sin(uTime * 0.27 + position.x * 6.0));
            p = uEye + mod(p - uEye, ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)};
            float d = distance(p, uLamp);
            float near = distance(p, uEye);
            vK = uLit * (1.0 - smoothstep(0.7, 2.3, d)) * smoothstep(0.35, 0.8, near) * (0.35 + 0.65 * fract(position.x * 7.3));
            gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
            gl_PointSize = near < 1.1 ? 2.0 : 1.0;
          }`,
        fragmentShader: /* glsl */ `
          varying float vK;
          void main() {
            if (vK < 0.01) discard;
            gl_FragColor = vec4(vec3(vK * 0.2), 1.0);
          }`,
      }),
    );
    this.motes.frustumCulled = false;
    this.root.add(this.motes);
    const map = glowTexture();
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({ map, color: 0xd9b48a, transparent: true, opacity: 0, depthWrite: false, fog: false, rotation: i }),
      );
      s.visible = false;
      this.root.add(s);
      this.puffs.push({ s, t: 9, v: new THREE.Vector3() });
    }
    this.root.visible = false;
  }

  /** `lit`: how much flame there is. `held`: how far he is holding his breath. `draught`: which way the air goes. */
  public update(dt: number, on: boolean, camera: THREE.Camera, lamp: THREE.Object3D, lit: number, held: number, draught: THREE.Vector3): void {
    this.root.visible = on;
    if (!on) return;
    camera.getWorldPosition(this.uniforms.uEye.value);
    lamp.getWorldPosition(this.uniforms.uLamp.value);
    this.uniforms.uLit.value = lit;
    this.uniforms.uDraw.value.addScaledVector(draught, dt * 0.55);
    this.uniforms.uDraw.value.y -= dt * 0.012;
    this.next -= dt;
    if (this.next <= 0) {
      // One breath is two or three small clouds, one after the other
      this.count = (this.count + 1) % 3;
      this.next = this.count ? 0.2 : 3.3 + Math.random() * 0.7;
      const p = this.puffs.find((q) => q.t >= 2.6);
      if (p && held < 0.3) {
        p.t = 0;
        p.s.position.set((Math.random() - 0.5) * 0.04, -0.2, -0.42).applyMatrix4(camera.matrixWorld);
        p.v.set((Math.random() - 0.5) * 0.08, -0.02, -0.34).transformDirection(camera.matrixWorld).multiplyScalar(0.3);
        p.s.visible = true;
      }
    }
    for (const p of this.puffs) {
      if (p.t >= 2.6) continue;
      p.t += dt;
      const k = Math.min(1, p.t / 2.6);
      p.v.multiplyScalar(Math.exp(-1.5 * dt));
      p.v.y += dt * 0.035;
      p.s.position.addScaledVector(p.v, dt).addScaledVector(draught, dt * 0.25);
      p.s.scale.setScalar(0.1 + 0.42 * Math.sqrt(k));
      p.s.material.opacity = 0.075 * lit * Math.min(1, k * 7) * (1 - k) ** 1.4;
      if (p.t >= 2.6) p.s.visible = false;
    }
  }
}
