import * as THREE from 'three';
import { applyPaletteUniforms } from './palettes';
import type { GameSettings } from './settings';

export function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class PostProcessPipeline {
  public target: THREE.WebGLRenderTarget;
  private postScene = new THREE.Scene();
  private postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  public uniforms: Record<string, THREE.IUniform>;
  private quadMesh: THREE.Mesh;

  constructor(width: number, height: number, useHalfFloat = false) {
    this.target = new THREE.WebGLRenderTarget(width, height, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      format: THREE.RGBAFormat,
      type: useHalfFloat ? THREE.HalfFloatType : THREE.UnsignedByteType,
      depthBuffer: true,
    });

    this.uniforms = {
      tDiffuse: { value: this.target.texture },
      uTexSize: { value: new THREE.Vector2(width, height) },
      uTime: { value: 0 },
      levels: { value: 4 },
      c0: { value: new THREE.Vector3(0, 0, 0) },
      c1: { value: new THREE.Vector3(0.3, 0.3, 0.3) },
      c2: { value: new THREE.Vector3(0.6, 0.6, 0.6) },
      c3: { value: new THREE.Vector3(0.9, 0.9, 0.9) },
      c4: { value: new THREE.Vector3(1, 1, 1) },
      c5: { value: new THREE.Vector3(1, 1, 1) },
      brightness: { value: 1.15 },
      contrast: { value: 1.25 },
      dither_amount: { value: 0.3 },
      dither_cell: { value: 1 },
      vignette: { value: 0.18 },
      edge_strength: { value: 0.1 },
      edge_threshold: { value: 0.12 },
      mode: { value: 1 },
      grain: { value: 0.042 },
      halation: { value: 0.92 },
      flicker: { value: 0.022 },
      photo_levels: { value: 48 },
      rain: { value: 0.25 },
      warm_gain: { value: 1.15 },
      dread: { value: 0 },
      eyelids: { value: 0 },
      depths: { value: 0 },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      depthTest: false,
      depthWrite: false,
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform vec2 uTexSize;
        uniform float uTime;
        uniform int levels;
        uniform vec3 c0;
        uniform vec3 c1;
        uniform vec3 c2;
        uniform vec3 c3;
        uniform vec3 c4;
        uniform vec3 c5;
        uniform float brightness;
        uniform float contrast;
        uniform float dither_amount;
        uniform int dither_cell;
        uniform float vignette;
        uniform float edge_strength;
        uniform float edge_threshold;
        uniform int mode;
        uniform float grain;
        uniform float halation;
        uniform float flicker;
        uniform int photo_levels;
        uniform float rain;
        uniform float warm_gain;
        uniform float dread;
        uniform float eyelids;
        uniform float depths;

        varying vec2 vUv;

        float bayer4(int idx) {
          if (idx == 0) return 0.0;
          if (idx == 1) return 8.0;
          if (idx == 2) return 2.0;
          if (idx == 3) return 10.0;
          if (idx == 4) return 12.0;
          if (idx == 5) return 4.0;
          if (idx == 6) return 14.0;
          if (idx == 7) return 6.0;
          if (idx == 8) return 3.0;
          if (idx == 9) return 11.0;
          if (idx == 10) return 1.0;
          if (idx == 11) return 9.0;
          if (idx == 12) return 15.0;
          if (idx == 13) return 7.0;
          if (idx == 14) return 13.0;
          return 5.0;
        }

        vec3 tone(int i) {
          if (i <= 0) return c0;
          if (i == 1) return c1;
          if (i == 2) return c2;
          if (i == 3) return c3;
          if (i == 4) return c4;
          return c5;
        }

        vec3 ramp(float v) {
          float x = clamp(v, 0.0, 1.0) * float(levels - 1);
          int i = int(floor(x));
          return mix(tone(i), tone(min(i + 1, levels - 1)), x - float(i));
        }

        float hash21(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
        }

        vec3 linearToSrgb(vec3 c) {
          vec3 safe = max(c, vec3(0.0));
          vec3 lo = safe * 12.92;
          vec3 hi = 1.055 * pow(max(safe, vec3(0.00001)), vec3(1.0 / 2.4)) - 0.055;
          return mix(lo, hi, step(vec3(0.0031308), safe));
        }

        vec3 sampleSrgb(vec2 uv) {
          return linearToSrgb(texture2D(tDiffuse, uv).rgb);
        }

        float lumaOf(vec3 col) {
          return dot(col, vec3(0.299, 0.587, 0.114));
        }

        // Flame light has its own ramp. Tinting the blue palette only ever gave green.
        vec3 lamplight(float v) {
          float x = clamp(v, 0.0, 1.0);
          return vec3(pow(x, 0.86) * 1.02, pow(x, 1.12) * 0.80, pow(x, 1.62) * 0.55);
        }

        // Under the island the flame has no colour of its own left: there is one slate blue, and everything is made of it.
        vec3 slate(float v) {
          float x = clamp(v, 0.0, 1.0);
          vec3 a = mix(vec3(0.020, 0.043, 0.067), vec3(0.053, 0.094, 0.130), smoothstep(0.0, 0.16, x));
          a = mix(a, vec3(0.150, 0.208, 0.255), smoothstep(0.12, 0.38, x));
          a = mix(a, vec3(0.310, 0.385, 0.450), smoothstep(0.34, 0.68, x));
          return mix(a, vec3(0.565, 0.645, 0.710), smoothstep(0.64, 1.0, x));
        }

        float lumaAt(vec2 uv) {
          return lumaOf(sampleSrgb(uv));
        }

        // Shadow-preserving photographic highlight shoulder
        float filmicShoulder(float x) {
          float s = max(x, 0.0);
          float lo = s * (0.97 + 0.08 * smoothstep(0.04, 0.48, s));
          if (lo <= 0.58) return lo;
          float over = lo - 0.58;
          return 0.58 + over / (1.0 + over * 0.68);
        }

        float rainAt(vec2 uv, float t) {
          float r = 0.0;
          for (int layer = 0; layer < 2; layer++) {
            float cols = layer == 0 ? 90.0 : 170.0;
            float speed = layer == 0 ? 2.6 : 1.7;
            vec2 q = uv;
            q.x += q.y * 0.18;
            float col = floor(q.x * cols);
            float h = hash21(vec2(col, float(layer) * 7.0));
            float y = fract(q.y * (layer == 0 ? 1.4 : 2.2) - t * speed - h * 9.0);
            float len = layer == 0 ? 0.07 : 0.04;
            float on = step(0.72, h) * smoothstep(0.0, 0.02, y) * (1.0 - smoothstep(len * 0.5, len, y));
            float thin = 1.0 - smoothstep(0.0, 0.18, abs(fract(q.x * cols) - 0.5));
            r += on * thin * (layer == 0 ? 0.42 : 0.22);
          }
          return r;
        }

        void main() {
          vec2 px = 1.0 / uTexSize;
          // and the eye takes it in by dabs, not by points
          vec2 dab = floor(vUv * uTexSize / vec2(4.0, 2.0));
          vec2 at = vUv + (vec2(hash21(dab), hash21(dab + 41.7)) - 0.5) * vec2(1.5, 0.9) * px * depths;
          vec3 src = sampleSrgb(at);
          float warm = clamp(((src.r - src.b) - 0.07) * 3.1, 0.0, 1.0) * warm_gain;
          float l = lumaOf(src);
          float nL = lumaAt(at + vec2(px.x, 0.0));
          float nR = lumaAt(at - vec2(px.x, 0.0));
          float nU = lumaAt(at + vec2(0.0, px.y));
          float nD = lumaAt(at - vec2(0.0, px.y));
          float edge = abs(l - nL) + abs(l - nR) + abs(l - nU) + abs(l - nD);

          float lum = l * brightness;
          float warmBleed = 0.0;
          if (mode == 1) {
            // Micro-clarity on craggy stone, planks, and iron edges
            float avgNb = (nL + nR + nU + nD) * 0.25;
            lum += (l - avgNb) * 0.22;

            // Dual-radius optical halation & warm lantern bloom
            float bleed = 0.0;
            for (int k = 0; k < 4; k++) {
              vec2 o1 = vec2(k == 0 ? 1.8 : (k == 1 ? -1.8 : 0.0), k == 2 ? 1.8 : (k == 3 ? -1.8 : 0.0)) * px;
              vec2 o2 = vec2(k < 2 ? 3.8 : -3.8, (k == 0 || k == 2) ? 3.8 : -3.8) * px;
              vec3 cA = sampleSrgb(vUv + o1);
              vec3 cB = sampleSrgb(vUv + o2);
              float lA = lumaOf(cA);
              float lB = lumaOf(cB);
              bleed += max(lA - 0.46, 0.0) * 0.60;
              bleed += max(lB - 0.52, 0.0) * 0.40;
              warmBleed += max(cA.r - cA.b - 0.06, 0.0) * lA * 0.48 + max(cB.r - cB.b - 0.06, 0.0) * lB * 0.36;
            }
            lum = filmicShoulder(lum + bleed * 0.25 * halation);
          }

          if (rain > 0.0) {
            lum += rainAt(vUv, uTime) * rain;
          }
          if (mode == 1 && flicker > 0.0) {
            lum *= 1.0 + flicker * (0.55 + 0.45 * sin(uTime * 7.5 + hash21(vUv * 90.0) * 30.0));
          }
          if (mode == 1) {
            float cAmt = clamp(contrast - 1.0, 0.0, 1.0);
            float toe = pow(clamp(lum, 0.0, 1.0), 1.0 + cAmt * 0.34);
            float sCurve = smoothstep(0.0, 1.0, toe);
            lum = mix(toe, sCurve, cAmt * 0.68);
            if (contrast < 1.0) {
              lum = mix(0.5, lum, contrast);
            }
          } else {
            lum = (lum - 0.5) * contrast + 0.5;
          }

          // Smooth elliptical cinematic vignette framing
          vec2 dv = (vUv - 0.5) * vec2(1.42, 1.62);
          float vig = clamp(vignette + dread * 0.75, 0.0, 1.0);
          lum *= 1.0 - vig * smoothstep(0.28 - dread * 0.2, 0.94 - dread * 0.26, length(dv));
          if (eyelids > 0.0) {
            float lid = (1.0 - eyelids) * 0.62 + 0.02 - 0.16 * eyelids * (dv.x * dv.x);
            lum *= 1.0 - smoothstep(lid - 0.16, lid + 0.02, abs(vUv.y - 0.5)) ;
          }
          lum *= 1.0 - edge_strength * smoothstep(edge_threshold, edge_threshold * 2.1, edge);
          lum = clamp(lum, 0.0, 1.0);

          ivec2 p = ivec2(floor(vUv * uTexSize)) / max(dither_cell, 1);
          int bx = int(mod(float(p.x), 4.0));
          int by = int(mod(float(p.y), 4.0));
          float bVal = bayer4(bx + by * 4);

          if (mode == 1) {
            float g = (hash21(vec2(p) + floor(uTime * 12.0) * 17.0) - 0.5) * (grain + dread * 0.05 + depths * 0.03);
            float t4 = (bVal + 0.5) / 16.0 - 0.5;
            float q = float(photo_levels - 1);
            float v = clamp(lum + g, 0.0, 1.0) * q + t4 * (dither_amount * 0.50);
            float warmMix = clamp(warm + warmBleed * 0.9, 0.0, 1.0);
            float vq = floor(v + 0.5) / q;
            vec3 graded = mix(ramp(vq), lamplight(vq), warmMix);
            // Preserve crisp shadow depth and cool separation
            graded = mix(graded, slate(vq), depths);
            vec3 naturalHint = mix(vec3(l), src, 0.24 * (1.0 - depths));
            gl_FragColor = vec4(mix(graded, graded * (0.86 + naturalHint * 0.22), 0.30), 1.0);
          } else {
            float threshold = (bVal + 0.5) / 16.0;
            threshold = mix(0.5, threshold, dither_amount);
            float v = lum * float(levels - 1);
            float lo = floor(v);
            int idx = int(lo) + ((v - lo) > threshold ? 1 : 0);
            idx = clamp(idx, 0, levels - 1);
            gl_FragColor = vec4(mix(tone(idx), lamplight(float(idx) / float(levels - 1)), warm), 1.0);
            gl_FragColor.rgb = mix(gl_FragColor.rgb, slate(float(idx) / float(levels - 1)), depths);
          }
        }
      `,
    });

    this.quadMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    this.postScene.add(this.quadMesh);
  }

  public resize(viewW: number, viewH: number, renderHeight: number): { w: number; h: number } {
    const h = renderHeight;
    const w = Math.max(16, Math.round((h * viewW) / Math.max(viewH, 1)));
    this.target.setSize(w, h);
    (this.uniforms.uTexSize.value as THREE.Vector2).set(w, h);
    return { w, h };
  }

  public applySettings(settings: GameSettings, vignette: number, rain: number): void {
    applyPaletteUniforms(this.uniforms, settings.palette);
    this.uniforms.brightness.value = settings.brightness;
    this.uniforms.dither_amount.value = settings.dither_amount;
    this.uniforms.dither_cell.value = settings.dither_cell;
    this.uniforms.contrast.value = settings.contrast;
    this.uniforms.vignette.value = vignette;
    this.uniforms.rain.value = rain;
    this.uniforms.mode.value = settings.look_mode;
    this.uniforms.edge_strength.value = settings.look_mode === 1 ? 0.11 : 0.78;
  }

  /** Points the renderer at the picture the scene is drawn into. */
  public aim(renderer: THREE.WebGLRenderer): void {
    renderer.setRenderTarget(this.target);
  }

  public render(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera, timeSec: number): void {
    this.uniforms.uTime.value = timeSec;
    // Count the whole frame, not just the final full-screen quad.
    renderer.info.autoReset = false;
    renderer.info.reset();
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    renderer.render(this.postScene, this.postCamera);
  }

  public dispose(): void {
    this.target.dispose();
    this.quadMesh.geometry.dispose();
    (this.quadMesh.material as THREE.Material).dispose();
  }
}
