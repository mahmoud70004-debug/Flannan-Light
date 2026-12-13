import * as THREE from 'three';
import { ATMOSPHERE_PRESETS } from './atmosphere';
import { detectSoftwareGl, PostProcessPipeline } from './postProcess';
import type { GameSettings } from './settings';
import { Tex } from './tex';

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
    this.renderer.setSize(w, h, false);
    container.appendChild(this.renderer.domElement);

    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const canHalfFloat = Boolean(
      gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float'),
    );
    this.camera = new THREE.PerspectiveCamera(48, w / Math.max(h, 1), 0.2, 220);
    this.post = new PostProcessPipeline(
      Math.max(16, Math.round((settings.render_height * w) / Math.max(h, 1))),
      settings.render_height,
      canHalfFloat,
    );

    const p = ATMOSPHERE_PRESETS.night;
    const srgbFog = new THREE.Color().setRGB(p.fog.r, p.fog.g, p.fog.b, THREE.SRGBColorSpace);
    const srgbHorizon = new THREE.Color().setRGB(p.sky_horizon.r, p.sky_horizon.g, p.sky_horizon.b, THREE.SRGBColorSpace);
    this.scene.background = srgbHorizon;
    this.scene.fog = new THREE.FogExp2(srgbFog.getHex(), 0.028);

    const moonLight = new THREE.DirectionalLight(0xdbe8f4, 2.0);
    moonLight.position.set(4, 26, -32);
    const hemi = new THREE.HemisphereLight(0x8aa0b4, 0x0b0e12, 0.58);
    const ambient = new THREE.AmbientLight(0x8899aa, 0.16);
    this.scene.add(moonLight, hemi, ambient);

    // Stormy night sky dome with veiled moon behind drifting cloud banks
    const moonDir = new THREE.Vector3(0.14, 0.34, -0.93).normalize();
    this.skyUniforms = {
      uTime: { value: 0 },
      uTopColor: { value: new THREE.Color(0.03, 0.04, 0.06) },
      uHorizonColor: { value: new THREE.Color(0.14, 0.18, 0.23) },
      uMoonDir: { value: moonDir.clone() },
    };
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(160, 28, 16),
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
          uniform vec3 uMoonDir;
          varying vec3 vDir;
          float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float noise(vec2 p) {
            vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
            return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), f.x), mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), f.x), f.y);
          }
          float fbm(vec2 p) {
            float v = 0.0; float a = 0.5;
            mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
            for (int i = 0; i < 5; i++) { v += a * noise(p); p = r * p * 2.04 + vec2(1.7, 9.2); a *= 0.5; }
            return v;
          }
          void main() {
            vec3 d = normalize(vDir);
            float denom = max(d.y, 0.0) + 0.22;
            vec2 uv = d.xz / denom * 1.35 + vec2(uTime * 0.01, uTime * 0.004);
            float warp = fbm(uv * 0.65);
            float c1 = fbm(uv + vec2(warp * 0.65));
            float c2 = fbm(uv + vec2(warp * 0.65) + vec2(0.14, 0.08));
            float cloud = smoothstep(0.32, 0.76, c1);
            float selfLit = clamp(0.5 + (c1 - c2) * 2.6, 0.0, 1.0);

            // Crisp veiled moon disc + soft atmospheric corona behind clouds
            float mDot = max(dot(d, normalize(uMoonDir)), 0.0);
            float moonDisc = smoothstep(0.9985, 0.9992, mDot);
            float crater = fbm(d.xy * 56.0) * 0.24;
            float moonHalo = pow(mDot, 48.0) * 0.24 + pow(mDot, 8.0) * 0.08;

            vec2 uvLow = d.xz / (max(d.y, 0.0) + 0.14) * 2.1 + vec2(uTime * 0.025, uTime * 0.01);
            float scud = smoothstep(0.54, 0.84, fbm(uvLow)) * smoothstep(0.01, 0.14, d.y) * (1.0 - smoothstep(0.16, 0.42, d.y));
            vec3 base = mix(uHorizonColor, uTopColor, smoothstep(0.0, 0.65, max(d.y, 0.0)));
            base += vec3(0.76, 0.83, 0.90) * moonDisc * (0.80 - crater) * (1.0 - cloud * 0.48);
            base += vec3(0.42, 0.50, 0.58) * moonHalo;

            vec3 col = mix(base, vec3(mix(0.05, 0.31, selfLit)) + moonHalo * 0.4, cloud * 0.84);
            col = mix(col, vec3(0.14), scud * 0.45);
            col = mix(uHorizonColor, col, smoothstep(-0.04, 0.22, d.y));
            gl_FragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(2.2)), 1.0);
          }
        `,
      }),
    );
    this.scene.add(sky);

    // Animated Atlantic storm swell & shimmering moonlight path
    this.seaUniforms = {
      uTime: { value: 0 },
      uFogColor: { value: p.fog.clone() },
      uMoonDir: { value: moonDir.clone() },
    };
    const sea = new THREE.Mesh(
      new THREE.PlaneGeometry(320, 320, 72, 72),
      new THREE.ShaderMaterial({
        uniforms: this.seaUniforms,
        vertexShader: `
          uniform float uTime;
          varying float vDist;
          varying vec3 vWpos;
          varying float vCrest;
          void main() {
            vec3 pos = position;
            float s1 = sin(pos.x * 0.22 + pos.y * 0.15 + uTime * 1.1);
            float s2 = cos(pos.x * -0.3 + pos.y * 0.24 - uTime * 0.9);
            float s3 = sin(pos.x * 0.52 - pos.y * 0.38 + uTime * 1.85);
            float h = s1 * 0.26 + s2 * 0.2 + s3 * 0.08;
            pos.z += h;
            vCrest = clamp(h * 1.15 + 0.42, 0.0, 1.0);
            vec4 wp = modelMatrix * vec4(pos, 1.0);
            vWpos = wp.xyz;
            vDist = length((viewMatrix * wp).xyz);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uFogColor;
          uniform vec3 uMoonDir;
          varying float vDist;
          varying vec3 vWpos;
          varying float vCrest;
          float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float vnoise(vec2 p) {
            vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
            return mix(mix(hash(i), hash(i+vec2(1.0,0.0)), f.x), mix(hash(i+vec2(0.0,1.0)), hash(i+vec2(1.0,1.0)), f.x), f.y);
          }
          float wf(vec2 p, float t) {
            return sin(p.x * 0.55 + p.y * 0.42 + t * 1.35) * 0.28 + vnoise(p * 1.6 + vec2(t * 0.5, -t * 0.38)) * 0.45 + vnoise(p * 4.2 - vec2(t * 0.75, t * 0.55)) * 0.27;
          }
          void main() {
            float eps = 0.2;
            float hc = wf(vWpos.xz, uTime);
            vec3 nrm = normalize(vec3((hc - wf(vWpos.xz + vec2(eps, 0.0), uTime)) * 1.5, 1.0, (hc - wf(vWpos.xz + vec2(0.0, eps), uTime)) * 1.5));
            vec3 vd = normalize(cameraPosition - vWpos);
            float fres = pow(1.0 - max(dot(vd, nrm), 0.0), 3.2);
            vec3 mDir = normalize(vec3(uMoonDir.x, 0.34, uMoonDir.z));
            float spec = pow(max(dot(reflect(-vd, nrm), mDir), 0.0), 26.0);
            float moonPath = exp(-abs(vWpos.x - 1.6) * 0.24) * pow(max(dot(reflect(-vd, nrm), mDir), 0.0), 5.0);
            float rip = vnoise(vWpos.xz * 1.6 + vec2(uTime * 0.55, -uTime * 0.42)) * 0.6 + vnoise(vWpos.xz * 3.4 - vec2(uTime * 0.8, uTime * 0.7)) * 0.4;
            float foam = smoothstep(0.76, 0.94, vCrest * 0.6 + rip * 0.48) * 0.32;
            float v = 0.075 * mix(0.65, 1.15, vCrest) + fres * 0.14 + spec * 0.62 + moonPath * 0.32;
            v = mix(v, 0.78, foam);
            vec3 col = vec3(v);
            float fog = 1.0 - exp(-0.00048 * vDist * vDist);
            gl_FragColor = vec4(pow(clamp(mix(col, uFogColor, clamp(fog, 0.0, 1.0)), 0.0, 1.0), vec3(2.2)), 1.0);
          }
        `,
      }),
    );
    sea.rotation.x = -Math.PI / 2;
    this.scene.add(sea);

    // Craggy basalt headland on right third + Eilean Mor Lighthouse & keeper's cottage
    const islandGroup = new THREE.Group();
    islandGroup.position.set(10.6, 0, -29);
    const rockMat = Tex.material(Tex.rock(), 'rock', 2.6, 0.34, 2.4);
    const towerMat = Tex.material(Tex.masonry(), 'masonry', 2.2, 0.9, 2.4);
    const stoneTrimMat = Tex.material(Tex.bricks(), 'bricks', 1.4, 0.74, 2.4);
    const ironMat = Tex.material(Tex.rough(), 'rough', 1.0, 0.2, 1.2);
    const darkTimberMat = Tex.material(Tex.planks(), 'planks', 1.1, 0.24, 1.8);

    const cliff = new THREE.Mesh(new THREE.ConeGeometry(9.6, 6.8, 12), rockMat);
    cliff.scale.set(1.22, 1.0, 0.88);
    cliff.position.set(0.3, 2.2, 0);
    const shoulder = new THREE.Mesh(new THREE.DodecahedronGeometry(3.4, 0), rockMat);
    shoulder.position.set(-5.8, 0.85, 1.4);
    shoulder.scale.set(1.6, 0.42, 1.0);
    const reef = new THREE.Mesh(new THREE.DodecahedronGeometry(3.0, 0), rockMat);
    reef.position.set(-9.4, 0.2, 2.8);
    reef.scale.set(1.5, 0.34, 1.0);
    const reef2 = new THREE.Mesh(new THREE.DodecahedronGeometry(2.6, 0), rockMat);
    reef2.position.set(8.2, 0.45, 2.2);
    reef2.scale.set(1.3, 0.45, 1.0);
    islandGroup.add(cliff, shoulder, reef, reef2);

    // Tapered lighthouse + stone belt courses + gallery + lantern + cupola spire
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 1.44, 7.6, 18), towerMat);
    tower.position.set(0, 8.8, 0);
    const belt1 = new THREE.Mesh(new THREE.CylinderGeometry(1.33, 1.38, 0.22, 18), stoneTrimMat);
    belt1.position.set(0, 7.2, 0);
    const belt2 = new THREE.Mesh(new THREE.CylinderGeometry(1.16, 1.21, 0.22, 18), stoneTrimMat);
    belt2.position.set(0, 10.2, 0);
    const gallery = new THREE.Mesh(new THREE.CylinderGeometry(1.52, 1.26, 0.42, 18), stoneTrimMat);
    gallery.position.set(0, 12.75, 0);
    const lanternGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.86, 0.86, 1.25, 14),
      new THREE.MeshBasicMaterial({ color: 0xf4ecd8 }),
    );
    lanternGlass.position.set(0, 13.55, 0);
    const dome = new THREE.Mesh(new THREE.ConeGeometry(1.08, 0.88, 14), ironMat);
    dome.position.set(0, 14.6, 0);
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.075, 0.8, 8), ironMat);
    spire.position.set(0, 15.35, 0);

    // Keeper's cottage beside tower base with one softly glowing window
    const cottage = new THREE.Mesh(new THREE.BoxGeometry(3.0, 1.85, 2.0), towerMat);
    cottage.position.set(1.85, 5.4, 0.6);
    const cottageRoof = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.32, 2.2), ironMat);
    cottageRoof.position.set(1.85, 6.48, 0.6);
    const cottageWindow = new THREE.Mesh(
      new THREE.PlaneGeometry(0.42, 0.52),
      new THREE.MeshBasicMaterial({ color: 0xf6dfab }),
    );
    cottageWindow.position.set(1.8, 5.45, 1.62);
    const porchGlow = new THREE.PointLight(0xffad58, 2.8, 7.5);
    porchGlow.position.set(1.8, 5.45, 2.4);
    islandGroup.add(tower, belt1, belt2, gallery, lanternGlass, dome, spire, cottage, cottageRoof, cottageWindow, porchGlow);

    // Single rightward atmospheric light beam (dual concentric cones for soft edge falloff)
    this.beamGroup.position.set(0, 13.55, 0);
    this.beamGroup.rotation.y = 0.06;
    const coreBeamMat = new THREE.MeshBasicMaterial({
      color: 0xe6eff6,
      transparent: true,
      opacity: 0.18,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false,
    });
    const outerBeamMat = new THREE.MeshBasicMaterial({
      color: 0xd0deea,
      transparent: true,
      opacity: 0.09,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false,
    });
    const coreCone = new THREE.Mesh(new THREE.ConeGeometry(2.6, 36, 12, 1, true), coreBeamMat);
    coreCone.rotation.z = Math.PI / 2;
    coreCone.position.x = 18;
    const outerCone = new THREE.Mesh(new THREE.ConeGeometry(4.4, 38, 12, 1, true), outerBeamMat);
    outerCone.rotation.z = Math.PI / 2;
    outerCone.position.x = 19;
    this.beamGroup.add(coreCone, outerCone);
    islandGroup.add(this.beamGroup);
    this.scene.add(islandGroup);

    // Foreground left wooden pier railing silhouette framing bottom-left corner against misty sea
    const pierFence = new THREE.Group();
    pierFence.position.set(-4.6, 1.15, -8.8);
    pierFence.rotation.y = 0.12;
    for (let i = 0; i < 6; i++) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.17, 2.6, 0.17), darkTimberMat);
      post.position.set(i * 0.72, 0.85, 0);
      pierFence.add(post);
    }
    for (const ry of [0.75, 1.32, 1.85]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(4.1, 0.12, 0.08), darkTimberMat);
      rail.position.set(1.8, ry, 0);
      pierFence.add(rail);
    }
    this.scene.add(pierFence);

    this.applySettings(settings);
    this.resizeObs = new ResizeObserver(() => this.handleResize());
    this.resizeObs.observe(container);
    this.tick();
  }

  public applySettings(s: GameSettings): void {
    this.settings = s;
    this.post.applySettings(s, 0.32, 0.18);
    this.handleResize();
  }

  private handleResize(): void {
    const rect = this.container.getBoundingClientRect();
    const w = Math.round(rect.width) || this.container.clientWidth || window.innerWidth;
    const h = Math.round(rect.height) || this.container.clientHeight || window.innerHeight;
    if (w <= 0 || h <= 0) return;
    this.renderer.setSize(w, h, false);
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
    this.beamGroup.rotation.y = 0.06 + Math.sin(this.elapsed * 0.22) * 0.08;

    // Steady moored-boat sway framing ocean glint, veiled moon, and lighthouse on right third
    this.camera.position.set(
      Math.sin(this.elapsed * 0.22) * 0.22,
      3.8 + Math.sin(this.elapsed * 0.75) * 0.07,
      Math.cos(this.elapsed * 0.18) * 0.18,
    );
    this.camera.lookAt(2.4, 7.0, -28);
    this.camera.rotation.z += Math.sin(this.elapsed * 0.55) * 0.006;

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
