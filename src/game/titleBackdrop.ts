import * as THREE from 'three';
import { ATMOSPHERE_PRESETS } from './atmosphere';
import { detectSoftwareGl, PostProcessPipeline } from './postProcess';
import type { GameSettings } from './settings';

/**
 * Lightweight live 3D stormy lighthouse diorama rendered through the game's
 * monochrome/dithered PostProcessPipeline so the title screen is alive and
 * previews visual settings in real time.
 */
export class TitleBackdropRenderer {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private post: PostProcessPipeline;
  private isSoftwareGl: boolean;
  private beamGroup = new THREE.Group();
  private seaUniforms: Record<string, THREE.IUniform>;
  private skyUniforms: Record<string, THREE.IUniform>;
  private frameId = 0;
  private disposed = false;
  private elapsed = 0;
  private lastTime = performance.now();
  private settings: GameSettings;
  private resizeObs: ResizeObserver;

  constructor(container: HTMLElement, settings: GameSettings) {
    this.container = container;
    this.settings = settings;
    this.isSoftwareGl = detectSoftwareGl();

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(w, h);
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(48, w / Math.max(h, 1), 0.2, 220);
    this.post = new PostProcessPipeline(Math.max(16, Math.round((settings.render_height * w) / Math.max(h, 1))), settings.render_height);

    const p = ATMOSPHERE_PRESETS.dusk;
    this.scene.background = p.sky_horizon.clone();
    this.scene.fog = new THREE.FogExp2(p.fog.getHex(), 0.017);

    const sun = new THREE.DirectionalLight(0xffffff, 2.6);
    sun.position.set(16, 18, 22);
    const hemi = new THREE.HemisphereLight(0xb8bcc2, 0x26282a, 1.15);
    const ambient = new THREE.AmbientLight(0xd0d4da, 0.45);
    this.scene.add(sun, hemi, ambient);

    // Stormy sky dome
    this.skyUniforms = {
      uTime: { value: 0 },
      uTopColor: { value: new THREE.Color(0.08, 0.08, 0.09) },
      uHorizonColor: { value: new THREE.Color(0.36, 0.36, 0.38) },
    };
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(150, 20, 12),
      new THREE.ShaderMaterial({
        uniforms: this.skyUniforms,
        side: THREE.BackSide,
        depthWrite: false,
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uTopColor;
          uniform vec3 uHorizonColor;
          varying vec3 vDir;
          float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float noise(vec2 p) {
            vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
            return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), f.x), mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), f.x), f.y);
          }
          float fbm(vec2 p) {
            float v = 0.0; float a = 0.5;
            for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.02; a *= 0.5; }
            return v;
          }
          void main() {
            vec3 d = normalize(vDir);
            vec2 uv = d.xz / (max(d.y, 0.0) + 0.25) * 1.4 + vec2(uTime * 0.015, uTime * 0.006);
            float c = smoothstep(0.32, 0.72, fbm(uv));
            vec3 base = mix(uHorizonColor, uTopColor, smoothstep(0.0, 0.65, max(d.y, 0.0)));
            vec3 col = mix(base, vec3(0.14 + 0.36 * fbm(uv * 2.1)), c * 0.85);
            col = mix(uHorizonColor, col, smoothstep(-0.04, 0.14, d.y));
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    );
    this.scene.add(sky);

    // Animated ocean swell
    this.seaUniforms = {
      uTime: { value: 0 },
      uFogColor: { value: p.fog.clone() },
    };
    const sea = new THREE.Mesh(
      new THREE.PlaneGeometry(320, 320, 24, 24),
      new THREE.ShaderMaterial({
        uniforms: this.seaUniforms,
        vertexShader: `
          uniform float uTime;
          varying float vDist;
          varying vec3 vWpos;
          void main() {
            vec3 pos = position;
            pos.z += sin(pos.x * 0.22 + uTime * 0.9) * 0.22 + cos(pos.y * 0.3 - uTime * 0.7) * 0.18;
            vec4 wp = modelMatrix * vec4(pos, 1.0);
            vWpos = wp.xyz;
            vDist = length((viewMatrix * wp).xyz);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uFogColor;
          varying float vDist;
          varying vec3 vWpos;
          float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
          void main() {
            float swell = sin(vWpos.x * 0.28 + uTime * 0.7) * 0.5 + sin(vWpos.z * 0.34 - uTime * 0.6) * 0.5;
            float glint = step(0.92, sin(uTime * 1.4 + hash(floor(vWpos.xz * 0.85)) * 6.28) * 0.5 + 0.5) * 0.26;
            float v = 0.15 + swell * 0.035 + glint;
            vec3 col = vec3(v);
            float fog = 1.0 - exp(-0.0003 * vDist * vDist);
            gl_FragColor = vec4(mix(col, uFogColor, clamp(fog, 0.0, 1.0)), 1.0);
          }
        `,
      }),
    );
    sea.rotation.x = -Math.PI / 2;
    this.scene.add(sea);

    // Craggy island bluff + Lighthouse silhouette on the right-center third
    const islandGroup = new THREE.Group();
    islandGroup.position.set(5.5, 0, -24);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x2a2b2d, roughness: 0.95 });
    const towerMat = new THREE.MeshStandardMaterial({ color: 0x8d8e90, roughness: 0.88 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x18181a, roughness: 0.7 });

    const cliff = new THREE.Mesh(new THREE.ConeGeometry(13.5, 8.5, 9), rockMat);
    cliff.scale.set(1.25, 1.0, 0.9);
    cliff.position.set(0, 3.2, 0);
    const reef = new THREE.Mesh(new THREE.DodecahedronGeometry(4.2, 0), rockMat);
    reef.position.set(-9.5, 0.8, 4.5);
    reef.scale.set(1.4, 0.55, 1.1);
    islandGroup.add(cliff, reef);

    // Tapered lighthouse + gallery + lantern + rotating sweeping beam
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.6, 9.2, 16), towerMat);
    tower.position.set(0, 10.6, 0);
    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(1.65, 1.4, 0.45, 16), ironMat);
    gallery.position.set(0, 15.25, 0);
    const lanternGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.95, 0.95, 1.4, 14),
      new THREE.MeshBasicMaterial({ color: 0xf4ecd8 }),
    );
    lanternGlass.position.set(0, 16.15, 0);
    const dome = new THREE.Mesh(new THREE.ConeGeometry(1.15, 0.95, 14), ironMat);
    dome.position.set(0, 17.3, 0);
    const porchGlow = new THREE.PointLight(0xffa24c, 3.0, 8.0);
    porchGlow.position.set(-1.1, 7.6, 1.4);
    islandGroup.add(tower, gallery, lanternGlass, dome, porchGlow);

    // Rotating light beam planes
    this.beamGroup.position.set(0, 16.15, 0);
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false,
    });
    for (const dir of [-1, 1]) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(3.2, 34, 12, 1, true), beamMat);
      cone.rotation.z = dir * (Math.PI / 2);
      cone.position.x = dir * 17;
      this.beamGroup.add(cone);
    }
    islandGroup.add(this.beamGroup);
    this.scene.add(islandGroup);

    this.applySettings(settings);
    this.resizeObs = new ResizeObserver(() => this.handleResize());
    this.resizeObs.observe(container);
    this.tick();
  }

  public applySettings(s: GameSettings): void {
    this.settings = s;
    this.post.applySettings(s, 0.28, 0.35);
    this.handleResize();
  }

  private handleResize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    if (w <= 0 || h <= 0) return;
    this.renderer.setSize(w, h);
    this.post.resize(w, h, this.settings.render_height);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 80);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const delta = Math.min((now - this.lastTime) / 1000, 0.1);
    this.lastTime = now;
    this.elapsed += delta;

    this.seaUniforms.uTime.value = this.elapsed;
    this.skyUniforms.uTime.value = this.elapsed;
    this.beamGroup.rotation.y -= 0.42 * delta;

    // Gentle boat-like sway looking toward the island silhouette
    this.camera.position.set(
      Math.sin(this.elapsed * 0.25) * 0.9,
      3.1 + Math.sin(this.elapsed * 0.85) * 0.14,
      Math.cos(this.elapsed * 0.2) * 0.6,
    );
    this.camera.lookAt(3.8, 9.6, -24);
    this.camera.rotation.z += Math.sin(this.elapsed * 0.7) * 0.014;

    this.post.render(this.renderer, this.scene, this.camera, this.elapsed);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.resizeObs.disconnect();
    this.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.geometry.dispose();
        if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
        else m.material.dispose();
      }
    });
    this.post.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
