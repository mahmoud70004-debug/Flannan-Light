import * as THREE from 'three';
import {
  ATMOSPHERE_NAMES,
  ATMOSPHERE_PRESETS,
  cloneAtmosphere,
  mixAtmosphere,
  type AtmospherePreset,
  type TimePresetName,
} from './atmosphere';
import { linearToDb, AudioEngine, WeatherSoundController } from './audio';
import { caveLight } from './caveMaterial';
import { SunShadow } from './sunShadow';
import { StFlannanChapel } from './chapel';
import { GullSpawner } from './gulls';
import type { SubtitleCue } from './interactables';
import { Tex } from './tex';
import { loadFittings } from './fittings';
import { Island, SEA_Y } from './island';
import { removeLightWalls } from './lightWalls';
import { Lighthouse } from './lighthouse';
import { Below, warmBelow } from './tunnel';
import { storeGrain } from './storeMaterial';
import { storePlace } from './storePlan';
import { loadSitter } from './story/sitter';
import { MeshBuilder } from './meshBuilder';
import { paletteName } from './palettes';
import { CollisionWorld, type InteractableTarget } from './physics';
import { drawInFront, PlayerController } from './player';
import { detectSoftwareGl, PostProcessPipeline } from './postProcess';
import type { GameSettings } from './settings';
import { StormDebris } from './stormDebris';
import { Grounds } from './grounds';
import { inTurn, Outlook, passOverDarkLamps, TURN } from './thrift';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { loadFigures } from './story/figures';
import { Director } from './story/director';
import { LAST_DAY } from './story/script';
import type { CardView, ChoiceView, PageView, SavedProgress, SignalView, Stage, TalkView, WorkView } from './story/stage';
import { InclineTramway } from './tramway';
import { WindController } from './windPhysics';

const PROGRESS_KEY = 'flannan_light_progress_v2';

const FRESH: SavedProgress = { day: 1, done: [], night: false, diary: [], papers: [], finished: false, choices: {}, stroke: null };

export function loadWatchProgress(): SavedProgress {
  try {
    const p = JSON.parse(localStorage.getItem(PROGRESS_KEY) ?? 'null') as Partial<SavedProgress> | null;
    if (!p) return { ...FRESH };
    const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
    return {
      day: Math.min(LAST_DAY, Math.max(1, Math.round(Number(p.day ?? 1)) || 1)),
      done: list(p.done),
      night: Boolean(p.night),
      diary: list(p.diary),
      papers: list(p.papers),
      finished: Boolean(p.finished),
      choices: p.choices && typeof p.choices === 'object' ? p.choices : {},
      stroke: list<number>(p.stroke).length >= 4 ? list<number>(p.stroke) : null,
    };
  } catch {
    return { ...FRESH };
  }
}

export function saveWatchProgress(p: SavedProgress): void {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(p));
  } catch {
    // storage may be full or blocked; the game goes on
  }
}

export function clearWatchProgress(): void {
  try {
    localStorage.removeItem(PROGRESS_KEY);
  } catch {
    // ignore
  }
}

/** Starts the given morning fresh, with everything he would have written by then. */
export function progressForDay(day: number, night = false): SavedProgress {
  const past = Array.from({ length: Math.max(0, day - 1) }, (_, i) => i + 1);
  return { ...FRESH, day, night, diary: night ? [...past, day] : past };
}

export interface HudSnapshot {
  ready: boolean;
  fps: number;
  worstMs: number;
  drawCalls: number;
  tris: number;
  info: string;
  day: number;
  objective: string;
  objectiveAt: string;
  work: WorkView | null;
  choice: ChoiceView | null;
  remaining: string[];
  prompt: string;
  canInteract: boolean;
  /** The hand lantern: needed means it is dark and he has not lit it. Null while a scene has his hands. */
  lantern: 'lit' | 'needed' | 'out' | null;
  subtitle: SubtitleCue | null;
  fade: { opacity: number; seconds: number };
  card: CardView | null;
  page: PageView | null;
  signal: SignalView | null;
  talk: TalkView | null;
  scope: boolean;
  letterbox: boolean;
  skippable: boolean;
  playing: boolean;
  diary: number[];
  papers: string[];
  choices: Record<number, 0 | 1>;
  exit: boolean;
}

/** What moves on the screen every frame, and so goes round React. */
export interface FrameMarks {
  /** The way to the next piece of work, in fractions of the screen; null when there is nothing to show. */
  guide: { x: number; y: number; metres: number; offscreen: boolean; angle: number } | null;
  /** Where the hand is while he works. */
  hand: { x: number; y: number } | null;
}

const NOTHING = new THREE.Color(0x000000);
const _local = new THREE.Vector3();
const _mark = new THREE.Vector3();

/** What he can walk on, and how many footfalls there are of each. */
const STEPS = { wood: 8, stone: 6, gravel: 8, grass: 6, mud: 10, weed: 5 } as const;
type Ground = keyof typeof STEPS;

export class FlannanGameEngine implements Stage {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  public scene = new THREE.Scene();
  private post: PostProcessPipeline;
  private isSoftwareGl: boolean;
  public collision = new CollisionWorld();
  public island: Island;
  public lighthouse!: Lighthouse;
  public player!: PlayerController;
  public weather = new WeatherSoundController();
  private gulls!: GullSpawner;
  private wind = new WindController();
  private stormDebris!: StormDebris;
  private grounds!: Grounds;
  private tramway!: InclineTramway;
  public chapel!: StFlannanChapel;

  private sun = new THREE.DirectionalLight(0xffffff, 2.8);
  private readonly outlook = new Outlook();
  private sunShadow = new SunShadow(this.sun, this.scene);
  private hemi = new THREE.HemisphereLight(0xd8dce0, 0x36383c, 1.25);
  private ambient = new THREE.AmbientLight(0xd8dce0, 0.55);
  private moodName: TimePresetName = 'day';
  private air: AtmospherePreset = cloneAtmosphere(ATMOSPHERE_PRESETS.day);
  private airFrom: AtmospherePreset = cloneAtmosphere(ATMOSPHERE_PRESETS.day);
  private airT = 1;
  private airSeconds = 1;
  private fogDay = 1;
  private rainDay = 0.3;
  private stormDay = 0.45;
  private indoors = false;
  private undergroundBlend = 0;
  private dark = false;

  // --- what the story controls (see Stage) ---
  public controls: Stage['controls'] = 'none';
  public lantern: Stage['lantern'] = 'free';
  private lanternWanted = false;
  public fogScale = 1;
  public dread = 0;
  public eyelids = 0;
  public letterbox = false;
  public scope = false;
  public objective = '';
  public objectiveAt = '';
  public work: Stage['work'] = null;
  public readonly cursor = { x: 0, y: 0, down: false, taps: 0, assist: false };
  public choice: Stage['choice'] = null;
  public onMarks: ((m: FrameMarks) => void) | null = null;
  public card: CardView | null = null;
  public page: PageView | null = null;
  public signal: SignalView | null = null;
  public talk: TalkView | null = null;
  public depths = 0;
  private deep = false;
  private under = false;
  private readonly farAway = new THREE.Color();
  public capture: Stage['capture'] = null;
  public skippable: (() => void) | null = null;

  private director!: Director;
  private progress: SavedProgress;
  private exitFlag = false;
  private paused = false;
  private indoorBlend = 0;
  private carried: THREE.Object3D | null = null;

  private safeSpot = new THREE.Vector3();
  /** Where he was when he last got anywhere, and for how long he has been trying to leave it. */
  private wedgedAt = new THREE.Vector3();
  private wedged = 0;
  public elapsed = 0;
  private lastTime = performance.now();
  private fpsAvg = 60;
  private worstMs = 16;
  private worstWindow = 0;
  private renderHeightLabel = 240;

  public moveInput = new THREE.Vector2(0, 0);
  private settings: GameSettings;
  private onHudUpdate: (snap: HudSnapshot) => void;
  private cue: SubtitleCue | null = null;
  private subtitleLeft = 0;
  private fadeState = { opacity: 1, seconds: 0 };

  private frameId = 0;
  private disposed = false;
  private ready = false;
  private resizeObs: ResizeObserver;
  private lastHudSignature = '';
  private lastStatsEmitTime = -1;
  private readonly beamDir = new THREE.Vector2();
  private readonly listenerFwd = new THREE.Vector3();
  private readonly listenerUp = new THREE.Vector3(0, 1, 0);

  constructor(
    container: HTMLElement,
    settings: GameSettings,
    continueWatch: boolean,
    onHudUpdate: (snap: HudSnapshot) => void,
    startAt: SavedProgress | null = null,
  ) {
    this.container = container;
    this.settings = settings;
    this.onHudUpdate = onHudUpdate;
    this.isSoftwareGl = detectSoftwareGl();

    const jump = Math.round(Number(this.getUrlParam('day')));
    if (startAt) this.progress = startAt;
    else if (jump >= 1) this.progress = progressForDay(Math.min(jump, LAST_DAY), this.getUrlParam('night') === '1');
    else if (continueWatch) this.progress = loadWatchProgress();
    else this.progress = { ...FRESH };

    AudioEngine.muted = settings.muted;

    passOverDarkLamps();
    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && settings.shadows >= 1;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight,
      false,
    );
    container.appendChild(this.renderer.domElement);

    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const canHalfFloat = Boolean(
      gl.getExtension('EXT_color_buffer_half_float') || gl.getExtension('EXT_color_buffer_float'),
    );
    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.post = new PostProcessPipeline(
      Math.max(16, Math.round((settings.render_height * w) / Math.max(h, 1))),
      settings.render_height,
      canHalfFloat,
    );
    this.renderHeightLabel = settings.render_height;

    this.island = new Island(this.collision);

    this.resizeObs = new ResizeObserver(() => this.handleResize());
    this.resizeObs.observe(container);
    void this.initWorld();
  }

  private getUrlParam(name: string): string {
    return new URLSearchParams(window.location.search).get(name) || '';
  }

  // ------------------------------------------------------------ Stage methods

  public subtitle(cue: SubtitleCue | null, seconds = 3): void {
    this.cue = cue;
    this.subtitleLeft = cue ? seconds : 0;
  }

  public setMood(name: TimePresetName, seconds: number): void {
    this.moodName = name;
    this.airFrom = cloneAtmosphere(this.air);
    this.airSeconds = Math.max(seconds, 0.001);
    this.airT = 0;
    if (seconds <= 0) this.updateAir(1);
  }

  /** How fast the clouds go over: 1 is the weather, more is an evening passing. */
  public skySpeed = 1;

  public setWeather(fog: number, rain: number, storm: number): void {
    this.fogDay = fog;
    this.rainDay = rain;
    this.stormDay = storm;
    this.weather.rain = rain;
    this.weather.storm = storm;
    this.wind.setBase(6 + storm * 17);
  }

  public fade(to: number, seconds: number): void {
    this.fadeState = { opacity: to, seconds };
  }

  public putLanternAway(): void {
    this.lanternWanted = false;
  }

  private canUseLantern(): boolean {
    return this.controls === 'free' && this.lantern === 'free' && !this.player.eye && !this.page && !this.signal && !this.talk;
  }

  /** The player's own switch. Nothing else ever lights the hand lantern. */
  public takeLantern(): void {
    this.lanternWanted = true;
  }

  public toggleLantern(): void {
    if (this.paused || !this.canUseLantern()) return;
    this.lanternWanted = !this.lanternWanted;
  }

  public teleport(pos: THREE.Vector3, yaw: number, pitch = 0): void {
    this.player.position.copy(pos);
    this.player.velocity.set(0, 0, 0);
    this.player.yaw = yaw;
    this.player.setPitch(pitch);
    this.safeSpot.copy(pos);
  }

  public setCarried(obj: THREE.Object3D | null): void {
    if (this.carried) {
      this.carried.removeFromParent();
      drawInFront(this.carried, false);
    }
    this.carried = obj;
    if (!obj) return;
    drawInFront(obj);
    this.player.camera.add(obj);
    obj.position.set(-0.06, -0.66, -0.78);
    obj.rotation.set(0.12, 0.1, 0);
  }

  public save(p: SavedProgress): void {
    this.progress = p;
    if (this.getUrlParam('spawn') === '') saveWatchProgress(p);
  }

  public exitToTitle(): void {
    this.exitFlag = true;
  }

  /** Stops game time, story and sound together. */
  public setPaused(p: boolean): void {
    if (p === this.paused) return;
    this.paused = p;
    if (p) {
      this.moveInput.set(0, 0);
      this.interactReleased();
      this.handUp();
      AudioEngine.suspend();
    } else AudioEngine.resume();
  }

  public skip(): void {
    this.skippable?.();
  }

  // -------------------------------------------------------------------- world

  private async initWorld(): Promise<void> {
    AudioEngine.unlock();
    AudioEngine.warm([
      'sea',
      'wind',
      'rain',
      ...Object.entries(STEPS).flatMap(([k, n]) => (k === 'mud' ? [] : Array.from({ length: n }, (_, i) => `step_${k}${i + 1}`))),
      'step_bare1',
      'step_bare2',
      'step_bare3',
      'door_close',
      'door_open',
      'oars',
      'rag',
      'glass1',
      'glass2',
      'ratchet',
      'wind_clack',
      'log',
      'pen',
      'bed',
      'horn',
      'lamp_light',
      'dread',
      'gull1',
      'gull2',
      'gull3',
    ]);

    // The figures come down the wire beside the island, so that they add nothing to the wait.
    const url = (path: string) => this.island.assetUrl(path);
    const missing = (e: unknown) => {
      console.error('A sculpted model could not be loaded', e);
      return null;
    };
    const people = Promise.all([
      loadFigures(url).catch(missing),
      new GLTFLoader().loadAsync(url('assets/models/hand.glb')).catch(missing),
      loadSitter(url).catch(missing),
    ]);
    // Before the island, because the rooms are built as soon as it stands
    await Promise.all([Tex.load(url), loadFittings(url).catch(missing)]);
    await this.island.load();
    if (this.disposed) return;

    this.scene.add(this.island.group);

    this.sun.castShadow = !this.isSoftwareGl && this.settings.shadows >= 1;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 4;
    this.sun.shadow.camera.far = 150;
    const d = 32;
    this.sun.shadow.camera.left = -d;
    this.sun.shadow.camera.right = d;
    this.sun.shadow.camera.top = d;
    this.sun.shadow.camera.bottom = -d;
    this.sun.shadow.bias = -0.00035;
    this.sun.shadow.normalBias = 0.008;
    this.scene.add(this.sun);
    this.scene.add(this.sun.target);
    this.scene.add(this.hemi);
    this.scene.add(this.ambient);

    const lhPos = this.island.lighthousePosition();
    const lhYaw = this.island.towerYaw();
    this.lighthouse = new Lighthouse(this.collision, lhPos, lhYaw);
    this.scene.add(this.lighthouse.group);
    this.lighthouse.group.updateMatrixWorld(true);
    this.island.cutTerrainAndRegisterCollision(this.lighthouse.group.matrixWorld);

    const walkPts = this.island.walkPoints();
    this.stormDebris = new StormDebris(this.collision, walkPts);
    this.scene.add(this.stormDebris.group);

    this.tramway = new InclineTramway(this.collision, walkPts);
    this.scene.add(this.tramway.group);

    this.chapel = new StFlannanChapel(this.collision, this.chapelSite());
    this.scene.add(this.chapel.group);

    this.grounds = new Grounds(this.collision, this.lighthouse.group.matrixWorld, this.island.turf(), walkPts, this.chapel.group.position);
    this.scene.add(this.grounds.group);
    this.island.quarter();
    for (const g of [this.grounds.group, this.chapel.group, this.stormDebris.group, this.tramway.group]) inTurn(g, TURN.about);

    this.updateAir(1);

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.player = new PlayerController(this.scene, w / Math.max(h, 1));
    inTurn(this.player.head, TURN.hand);

    const spawn = this.island.spawnPoint();
    this.player.position.copy(spawn);
    this.player.yaw = this.island.spawnYaw();
    this.safeSpot.copy(spawn);
    this.gulls = new GullSpawner(this.scene, lhPos, 46.0);

    this.player.onStep = () => {
      this.footstep();
      this.director?.footfall();
    };
    void this.weather.start();
    const [, hand] = await people;
    await Promise.all([this.lighthouse.below.load(url).catch(missing), this.lighthouse.store.load(url).catch(missing)]);
    this.lighthouse.below.furnish(this.lighthouse.store);
    warmBelow();
    if (this.disposed) return;
    this.director = new Director(this);
    if (hand) {
      // One hand carries the lantern in front of the eye, the other does the work out in the light
      const glove = hand.scene.clone(true);
      glove.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const mat = (m.material as THREE.MeshStandardMaterial).clone();
        mat.metalness = 0;
        m.material = mat;
      });
      this.player.giveHand(hand.scene);
      this.director.giveHand(glove);
    }

    this.applySettings(this.settings);
    this.handleResize();

    const debug = this.getUrlParam('spawn') !== '';
    if (debug) {
      this.applyDebugSpawn();
      const time = this.getUrlParam('time') as TimePresetName;
      this.setMood(ATMOSPHERE_NAMES.includes(time) ? time : 'day', 0);
      this.setWeather(1, 0.3, 0.45);
      this.lighthouse.setLamp(this.moodName !== 'day');
      this.lighthouse.setClockworkSpinning(this.moodName !== 'day');
      this.controls = 'free';
      this.fade(0, 0);
    } else {
      const p = this.progress;
      const fresh = p.day === 1 && p.done.length === 0 && this.getUrlParam('autostart') !== '1' && !this.getUrlParam('day');
      this.director.begin(p, fresh);
    }

    // Whatever is carried, swung or blown about keeps its own grain
    for (const o of [...this.lighthouse.loose(), this.stormDebris.craneHookGroup, ...this.director.loose()]) Tex.anchor(o);

    // Every light, figure and paper is in the scene by now: compile once, behind the black.
    // It has to be for the target the scene is drawn into: a shader made for the screen is a different shader.
    this.post.aim(this.renderer);
    this.renderer.compile(this.scene, this.player.camera);
    this.renderer.setRenderTarget(null);
    // Textures too, or the first sight of a figure would cost a stumble at exactly the wrong moment.
    this.scene.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
      if (!mat || Array.isArray(mat)) return;
      for (const t of [mat.map, mat.normalMap, mat.roughnessMap]) if (t?.image) this.renderer.initTexture(t);
    });
    for (const t of [caveLight.tStrata.value, caveLight.tSoil.value, caveLight.tHide.value, ...storeGrain()]) this.renderer.initTexture(t);
    this.rehearse();
    this.ready = true;
    this.emitHud(null);
    this.lastTime = performance.now();
    this.tick();
  }

  /**
   * Draws everything there is, once, behind the black. A phone puts off sending a shape to its painter, and finishing
   * a shader, until the first time it is seen; and that is a stumble at every new door and every new scene.
   */
  private rehearse(): void {
    const hidden: THREE.Object3D[] = [];
    const culled: THREE.Object3D[] = [];
    this.scene.traverse((o) => {
      if (!o.visible && !(o as THREE.Light).isLight) {
        let lamp = false;
        o.traverse((c) => (lamp ||= Boolean((c as THREE.Light).isLight)));
        if (!lamp) hidden.push(o); // one light more or less, and it would all be other shaders
      }
      if (o.frustumCulled) culled.push(o);
    });
    for (const o of hidden) o.visible = true;
    for (const o of culled) o.frustumCulled = false;
    this.sunShadow.redraw();
    this.post.render(this.renderer, this.scene, this.player.camera, 0);
    for (const o of hidden) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
    const gl = this.renderer.getContext();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); // and waits until it is done
    this.sunShadow.redraw();
  }

  /** The flattest walkable ground near where the chapel belongs, so it stands on the island. */
  private chapelSite(): THREE.Vector3 {
    let best = new THREE.Vector3(26, this.island.surfaceY(26, -16) ?? 8, -16);
    let bestScore = Infinity;
    for (let x = 14; x <= 32; x += 2) {
      for (let z = -26; z <= 2; z += 2) {
        let lo = Infinity;
        let hi = -Infinity;
        for (const [dx, dz] of [[-2.2, -1.7], [2.2, -1.7], [-2.2, 1.7], [2.2, 1.7], [0, 0], [-4, 0.6]]) {
          const y = this.island.surfaceY(x + dx, z + dz) ?? -20;
          lo = Math.min(lo, y);
          hi = Math.max(hi, y);
        }
        const score = hi - lo + Math.hypot(x - 28, z + 12) * 0.02;
        if (lo > 3 && score < bestScore) {
          bestScore = score;
          best = new THREE.Vector3(x, lo + (hi - lo) * 0.35, z);
        }
      }
    }
    return best;
  }

  /** Moves the air toward the current mood and writes it to everything that has a colour. */
  private updateAir(delta: number): void {
    if (this.airT >= 1 && delta < 1) return;
    this.airT = Math.min(1, this.airT + delta / this.airSeconds);
    const k = this.airT * this.airT * (3 - 2 * this.airT);
    const p = mixAtmosphere(this.airFrom, ATMOSPHERE_PRESETS[this.moodName], k, this.air);
    const srgb = (c: THREE.Color) => new THREE.Color().setRGB(c.r, c.g, c.b, THREE.SRGBColorSpace);
    this.farAway.copy(srgb(p.sky_horizon));
    if (!this.scene.background) this.scene.background = this.farAway;
    if (!this.scene.fog) this.scene.fog = new THREE.FogExp2(0, p.fog_density);
    (this.scene.fog as THREE.FogExp2).color.copy(srgb(p.fog));
    this.hemi.color.copy(p.sky_horizon);
    this.hemi.groundColor.copy(p.ambient).multiplyScalar(0.45);
    if (!this.deep) this.ambient.color.copy(p.ambient);

    const lh = this.island.lighthousePosition();
    this.sun.position.copy(lh).addScaledVector(p.light_dir, 65);
    this.sun.color.setHex(p.moon > 0.5 ? 0xdfe9f5 : 0xffffff);
    this.sun.target.position.copy(lh);
    this.sun.target.updateMatrixWorld();

    this.island.setSky(p);
    this.island.setSea(p.sea_base, p.sea_glint);
    this.lighthouse.setDarkness(p.darkness);
    this.lighthouse.setPorch(p.darkness > 0.3);
    this.lighthouse.setWindowAtmosphere(p.windows, p.sky_horizon);
    this.post.uniforms.vignette.value = p.vignette;
  }

  private applyDebugSpawn(): void {
    const where = this.getUrlParam('spawn');
    if (!where) return;
    const lh = this.lighthouse;
    lh.group.updateMatrixWorld(true);
    const L = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(lh.group.matrixWorld);
    const walk = this.island.walkPoints();
    const up = new THREE.Vector3(0, 0.1, 0);
    const put = (pos: THREE.Vector3, target: THREE.Vector3, pitchOverride?: number) => {
      this.player.position.copy(pos);
      const d = target.clone().sub(pos.clone().add(new THREE.Vector3(0, 1.6, 0)));
      this.player.yaw = Math.atan2(-d.x, -d.z);
      const horiz = Math.hypot(d.x, d.z);
      this.player.setPitch(pitchOverride !== undefined ? pitchOverride : Math.atan2(d.y, horiz));
    };

    switch (where) {
      case 'dock':
        put(walk[1].clone().add(up).addScaledVector(this.island.seaward(), 1.5), walk[3]);
        break;
      case 'stair':
        put(walk[2].clone().add(up), walk[4].clone().add(new THREE.Vector3(0, 1.5, 0)));
        break;
      case 'gate':
        put(walk[walk.length - 1].clone().add(up), L(0, 2, 0));
        break;
      case 'door':
        put(L(0, 0.1, Lighthouse.R_BASE + 2.4), L(0, 1.6, 0));
        break;
      case 'tower_look':
        put(L(-2.5, 0.1, 9.5), L(0, 11, 0));
        break;
      case 'inside':
        put(L(0.3, 0.1, 2.0), L(0, 1.3, -2.7));
        break;
      case 'stairs': {
        const a = Lighthouse.stairAngle(30);
        put(
          MeshBuilder.polar(a, 2.25, Lighthouse.stairY(30) + 0.15).applyMatrix4(lh.group.matrixWorld),
          MeshBuilder.polar(a - 60, 2.25, Lighthouse.stairY(90) + 1.6).applyMatrix4(lh.group.matrixWorld),
        );
        break;
      }
      case 'store':
        put(
          L(Lighthouse.SHED_STAIR_X, Lighthouse.STORE_FLOOR_Y + 0.1, Lighthouse.STORE_FRONT_Z - 0.9),
          L(Lighthouse.SHED_STAIR_X - 1.0, Lighthouse.STORE_FLOOR_Y + 1.0, Lighthouse.STORE_FRONT_Z - 4.5),
        );
        break;
      case 'arch':
        this.lighthouse.below.setCleared(true);
        put(L(-2.6, Lighthouse.STORE_FLOOR_Y + 0.1, -8.0), L(-6, Lighthouse.STORE_FLOOR_Y + 0.9, -7.83));
        break;
      case 'tunnel':
        put(L(-20.3, -10.2, -8.5), L(-28.2, -9.2, -10.6));
        break;
      case 'sitter':
        put(L(-33.2, -10.4, -14.6), L(-33.4, -9.0, -20));
        break;
      case 'shed':
        put(L(2.2, 0.1, 0), L(Lighthouse.SHED_STAIR_X, -1.5, -3.5));
        break;
      case 'bedroom':
        put(L(0.2, 0.1, -3.3), L(-0.8, 0.6, -5.6));
        break;
      case 'top':
        put(L(-1.9, Lighthouse.TOP_Y + 0.1, -1.2), L(0, Lighthouse.TOP_Y + 1.8, 0));
        break;
      case 'gallery':
        put(MeshBuilder.polar(-80, 3.5, Lighthouse.TOP_Y + 0.1).applyMatrix4(lh.group.matrixWorld), walk[0]);
        break;
      case 'pier_top':
        put(walk[walk.length - 2].clone().add(up), walk[0], -0.42);
        break;
    }
    this.safeSpot.copy(this.player.position);
  }

  public applySettings(s: GameSettings): void {
    this.settings = s;
    AudioEngine.muted = s.muted;
    this.renderHeightLabel = s.render_height;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && s.shadows >= 1;
    this.sun.castShadow = !this.isSoftwareGl && s.shadows >= 1;
    this.sunShadow.redraw();
    if (this.lighthouse) this.lighthouse.applyShadows(s.shadows);
    this.post.applySettings(s, this.air.vignette, this.indoors ? 0 : this.rainDay);
    this.handleResize();
  }

  public handleResize(): void {
    const rect = this.container.getBoundingClientRect();
    const w = Math.round(rect.width) || this.container.clientWidth || window.innerWidth;
    const h = Math.round(rect.height) || this.container.clientHeight || window.innerHeight;
    if (w <= 0 || h <= 0) return;
    this.renderer.setSize(w, h, false);
    this.post.resize(w, h, this.settings.render_height);
    if (this.player) {
      this.player.camera.aspect = w / h;
      this.player.camera.updateProjectionMatrix();
    }
  }

  public lookBy(dx: number, dy: number): void {
    if (!this.ready || this.paused || this.controls === 'none' || this.page) return;
    const zoom = this.player.camera.fov / this.player.baseFov;
    this.player.lookBy(dx, dy, this.settings.look_sensitivity * Math.min(1, zoom));
  }

  private currentTarget(): InteractableTarget | null {
    if (!this.ready || this.controls !== 'free' || this.capture || this.fadeState.opacity > 0.5) return null;
    return this.player.target(this.collision);
  }

  public interactPressed(): void {
    if (!this.ready || this.paused) return;
    if (this.work) {
      this.cursor.assist = true;
      this.cursor.taps += 1;
      return;
    }
    if (this.choice) return;
    if (this.capture) {
      this.capture.press();
      return;
    }
    const t = this.currentTarget();
    if (!t) return;
    t.interact();
  }

  // --- the finger, while there is work under it ---

  /** A finger, or the mouse button, goes down at a point of the screen given as fractions; null keeps the place. */
  public handDown(x: number | null, y = 0): void {
    if (x !== null) this.handTo(x, y);
    this.cursor.down = true;
    this.cursor.taps += 1;
  }

  public handTo(x: number, y: number): void {
    this.cursor.x = x * 2 - 1;
    this.cursor.y = 1 - y * 2;
  }

  /** A locked mouse has no place of its own, only movement. */
  public handBy(dx: number, dy: number): void {
    const el = this.renderer.domElement;
    this.cursor.x = THREE.MathUtils.clamp(this.cursor.x + (dx * 2) / Math.max(1, el.clientWidth), -0.98, 0.98);
    this.cursor.y = THREE.MathUtils.clamp(this.cursor.y - (dy * 2) / Math.max(1, el.clientHeight), -0.98, 0.98);
  }

  public handUp(): void {
    this.cursor.down = false;
  }

  public pick(i: 0 | 1): void {
    this.choice?.pick(i);
  }

  public interactReleased(): void {
    this.capture?.release?.();
    this.cursor.assist = false;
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
    const rawDelta = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const delta = this.paused ? 0 : Math.min(rawDelta, 0.1);
    this.elapsed += delta;

    const ms = Math.max(rawDelta * 1000, 0.1);
    this.worstWindow += rawDelta;
    this.worstMs = Math.max(this.worstMs, ms);
    this.fpsAvg = this.fpsAvg * 0.95 + (1000 / ms) * 0.05;
    if (this.worstWindow >= 5.0) {
      this.worstWindow = 0;
      this.worstMs = ms;
    }

    if (this.subtitleLeft > 0) {
      this.subtitleLeft -= delta;
      if (this.subtitleLeft <= 0) this.cue = null;
    }

    this.director.update(delta);
    this.updateAir(delta);

    const underground = this.lighthouse.isUnderground(this.player.position);
    this.lighthouse.setBuried(underground);
    this.undergroundBlend = THREE.MathUtils.damp(this.undergroundBlend, underground ? 1 : 0, 5.5, delta);

    const waveCrash = this.island.getWaveCrashIntensity(this.elapsed);
    const elevAboveSea = Math.max(0, this.player.position.y - SEA_Y);
    this.weather.underground = underground;
    this.weather.waveCrash = waveCrash;
    this.weather.seaProximity = underground
      ? 0.28
      : THREE.MathUtils.clamp(1.12 - elevAboveSea * 0.032, 0.34, 1.0);
    this.weather.cellar = underground && !this.deep;
    this.weather.update(delta);

    const indoors = underground || this.lighthouse.isIndoors(this.player.eye ?? this.player.position);
    this.indoorBlend = THREE.MathUtils.damp(this.indoorBlend, indoors ? 1 : 0, 2.2, delta);
    this.weather.indoors = indoors;
    if (indoors !== this.indoors) this.indoors = indoors;
    this.post.uniforms.rain.value = indoors || this.scope ? 0 : this.rainDay;
    this.post.uniforms.dread.value = THREE.MathUtils.damp(this.post.uniforms.dread.value, this.dread, 1.6, delta);
    this.post.uniforms.eyelids.value = this.eyelids;
    this.post.uniforms.depths.value = THREE.MathUtils.damp(this.post.uniforms.depths.value, this.depths, 2.6, delta);
    // Past the last arch there is no day and no night, and nothing up there is drawn for the shadows' sake
    this.lighthouse.group.worldToLocal(_local.copy(this.player.position));
    const deep = underground && Below.beyond(_local);
    // From the foot of the stair nothing of the island can be seen, nor any shadow it throws; and the passages lie at the
    // height of the sea, which knows nothing of rock. So all of it is put away, and got out again on the way up.
    const under = underground && _local.y < Below.OUT_OF_SIGHT;
    if (under !== this.under) {
      this.under = under;
      for (const o of [this.island.group, this.grounds.group, this.stormDebris.group, this.tramway.group, this.chapel.group]) o.visible = !under;
      this.scene.background = under ? NOTHING : this.farAway; // what is at the end of a dark passage
      this.renderer.shadowMap.autoUpdate = !under;
    }
    if (deep !== this.deep) {
      this.deep = deep;
      if (deep) this.ambient.color.setRGB(1, 1, 1);
      else this.ambient.color.copy(this.air.ambient);
    }
    this.weather.dread = this.dread;
    AudioEngine.walls(deep ? 0.75 : underground ? 0.5 : indoors ? 0.16 : 0);

    const windState = this.wind.update(delta);
    this.player.physicsEnabled = this.controls === 'free' && !this.player.eye && delta > 0;
    this.collision.body = this.player.physicsEnabled ? this.player.position : null;
    this.player.update(delta, this.moveInput, this.collision, windState, indoors);
    if (this.player.lanternShown()) {
      this.player.head.updateMatrixWorld(true);
      this.lighthouse.keepLightInside(this.player.head.position, this.player.lanternLight);
    }
    if (underground) this.lighthouse.below.light(this.player.lanternLight);
    this.outlook.restore();
    this.lighthouse.setViewer(this.player.head.position);
    this.lighthouse.update(delta, windState);
    if (!under) {
      this.grounds.see(this.player.head.position, indoors, (this.scene.fog as THREE.FogExp2).density, Math.min(1, this.player.camera.fov / this.player.baseFov));
      this.stormDebris.update(delta, windState);
      this.grounds.update(delta, windState);
      this.gulls.update(delta);
    }

    const currentTarget = this.currentTarget();

    this.player.camera.getWorldDirection(this.listenerFwd);
    AudioEngine.updateListener(this.player.head.position, this.listenerFwd, this.listenerUp);

    const p = this.air;
    this.sun.intensity = p.light_energy * (1 - this.undergroundBlend);
    // Indoors his eyes get used to it, and by day there is more to get used to
    const eyes = 1 + this.indoorBlend * (0.45 + 1.5 * (1 - p.darkness));
    this.hemi.intensity = THREE.MathUtils.lerp(p.hemi * eyes, 0.03, this.undergroundBlend);
    this.ambient.intensity = THREE.MathUtils.lerp(p.ambient_energy * eyes, 0.016, this.undergroundBlend);
    if (this.deep) {
      this.hemi.intensity = 0;
      this.ambient.intensity = 0.1;
    }
    // The haze lies on the water: from the top of the tower he looks out over most of it
    const height = THREE.MathUtils.smoothstep(this.player.head.position.y, this.island.topHeight() + 6, this.island.topHeight() + 17);
    const outside = p.fog_density * this.fogDay * this.fogScale * (1 - 0.62 * height);
    const density = THREE.MathUtils.lerp(outside, Math.min(outside, underground ? 0.008 : 0.04), this.indoorBlend);
    (this.scene.fog as THREE.FogExp2).density = density;
    this.island.setSeaFogDensity(density);

    this.dark = p.darkness > 0.42 || underground;
    const holdLantern = this.lanternWanted && this.lantern === 'free' && !this.player.eye;
    if (holdLantern !== this.player.lanternOn()) {
      this.player.setLantern(holdLantern);
      void AudioEngine.play('rag', -16);
    }

    this.island.skySpeed = THREE.MathUtils.damp(this.island.skySpeed, this.skySpeed, 1.8, delta);
    const beam = this.lighthouse.beamOnTheWater(this.beamDir);
    this.island.setBeam(this.lighthouse.lanternWorld(), this.beamDir, beam);
    this.island.updateFrame(this.elapsed, this.player.head.position, this.lighthouse.lanternWorld());

    if (
      this.player.onFloor &&
      this.player.floorNormalY > 0.85 &&
      (indoors || this.island.onWalk(this.player.position) || this.player.position.y > this.island.topHeight() - 1.5)
    ) {
      this.safeSpot.copy(this.player.position);
    }
    // A cleft between the rocks and the stair can take a man and not give him back
    const offTheWay =
      this.controls === 'free' &&
      !indoors &&
      this.player.position.y < this.island.topHeight() - 1.5 &&
      !this.island.onWalk(this.player.position);
    if (!offTheWay || this.player.position.distanceTo(this.wedgedAt) > 1.3) {
      this.wedged = 0;
      this.wedgedAt.copy(this.player.position);
    } else if (this.moveInput.length() > 0.5) this.wedged += delta;
    if (this.wedged > 2.6 || (this.player.position.y < SEA_Y + 0.15 && !underground && this.controls === 'free')) {
      this.wedged = 0;
      this.player.position.copy(this.safeSpot);
      this.player.velocity.set(0, 0, 0);
    }

    if (this.lighthouse.sunStale) {
      this.lighthouse.sunStale = false;
      this.sunShadow.redraw();
    }
    if (!under) this.sunShadow.update(this.player.head.position);
    // Not when the sun's shadow is to be drawn: what is left out would throw none, and be missed when he steps out
    if (!under && this.lighthouse.outlook && !this.sun.shadow.needsUpdate)
      this.outlook.cull(this.player.head.position, this.lighthouse.outlook, [this.island.group, this.grounds.group, this.stormDebris.group, this.tramway.group, this.chapel.group]);
    this.post.render(this.renderer, this.scene, this.player.camera, this.elapsed);
    this.emitHud(currentTarget);
    this.emitMarks();

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private readonly lastStep: Partial<Record<Ground, number>> = {};

  /** One footfall on `ground`, never the same one twice running, nor ever at quite the same pitch. */
  private tread(ground: Ground, db: number): void {
    const of = STEPS[ground];
    let n = 1 + Math.floor(Math.random() * (of - 1));
    if (n >= (this.lastStep[ground] ?? 0)) n += 1;
    this.lastStep[ground] = n;
    void AudioEngine.playAt(`step_${ground}${n}`, this.player.position, db - Math.random() * 2.5, 8, 2.5, 'near', 0.93 + Math.random() * 0.12);
  }

  private footstep(): void {
    const l = this.lighthouse.group.worldToLocal(_local.copy(this.player.position));
    if (Below.contains(l)) {
      // The wet earth has come some way up the stair, and something grows in it
      const earth = Below.beyond(l) ? 1 : THREE.MathUtils.smoothstep(Below.depth(l), 0.45, 1);
      if (earth > 0.05) {
        this.tread('mud', -3 + linearToDb(earth));
        this.tread('weed', -15 + linearToDb(earth));
      }
      if (earth < 0.95) this.tread('stone', -6 + linearToDb(1 - 0.8 * earth));
      return;
    }
    if (this.lighthouse.isUnderground(this.player.position)) {
      const place = storePlace(l.x, l.z);
      this.tread(place === 'front' ? 'wood' : 'stone', -5);
      if (place === 'vault' && l.x < -2.6) this.tread('mud', -14); // it comes in under that wall
      return;
    }
    const r = Math.hypot(l.x, l.z);
    if (l.y > Lighthouse.TOP_Y - 0.6 || (r < Lighthouse.R_IN + 0.3 && l.y > -0.5)) this.tread('stone', -7);
    else if (this.indoors) this.tread(l.z < -2.6 && l.x < 1.5 && l.y > -0.5 ? 'wood' : 'stone', -7);
    else if (this.island.onWalk(this.player.position)) this.tread('wood', -4);
    else if (this.player.floorNormalY > 0.9 && this.player.position.y > this.island.topHeight() - 2) this.tread('grass', -3);
    else this.tread('gravel', -4);
  }

  private emitMarks(): void {
    if (!this.onMarks) return;
    const cam = this.player.camera;
    let guide: FrameMarks['guide'] = null;
    if (this.settings.guide && this.controls === 'free' && !this.paused && !this.page && this.objective) {
      const p = this.director.waypoint();
      if (p) {
        const metres = p.distanceTo(this.player.head.position);
        _mark.copy(p).applyMatrix4(cam.matrixWorldInverse);
        const behind = _mark.z > -0.05;
        let sx = _mark.x;
        let sy = _mark.y;
        _mark.applyMatrix4(cam.projectionMatrix);
        const offscreen = behind || Math.abs(_mark.x) > 0.93 || Math.abs(_mark.y) > 0.86;
        if (offscreen) {
          // Pushed out to the edge of the screen, on the side he has to turn to
          if (behind) sy *= 0.35;
          const k = 1 / Math.max(Math.abs(sx) / 0.88, Math.abs(sy) / 0.72, 0.001);
          sx *= k;
          sy *= k;
        }
        guide = {
          x: ((offscreen ? sx : _mark.x) + 1) / 2,
          y: (1 - (offscreen ? sy : _mark.y)) / 2,
          metres,
          offscreen,
          angle: Math.atan2(-sy, sx),
        };
      }
    }
    const c = this.cursor;
    this.onMarks({ guide, hand: this.work ? { x: (c.x + 1) / 2, y: (1 - c.y) / 2 } : null });
  }

  private emitHud(target: InteractableTarget | null): void {
    const prompt = target && !this.page ? target.getPrompt() : '';
    const lookLabel = ['CRUNCH', 'PHOTO'][this.settings.look_mode];
    const shadowLabel = ['off', 'sun+window', 'full'][this.settings.shadows];

    const snap: HudSnapshot = {
      ready: this.ready,
      fps: Math.round(this.fpsAvg),
      worstMs: Math.round(this.worstMs),
      drawCalls: this.renderer.info.render.calls,
      tris: this.renderer.info.render.triangles,
      info: `${lookLabel} ${paletteName(this.settings.palette)} · ${this.moodName} · ${this.renderHeightLabel}p · shadows ${shadowLabel}`,
      day: this.director?.day ?? this.progress.day,
      objective: this.controls === 'none' ? '' : this.objective,
      objectiveAt: this.objectiveAt,
      work: this.work && { ...this.work },
      choice: this.choice && { options: this.choice.options },
      remaining: this.director?.remaining() ?? [],
      prompt,
      canInteract: target !== null || this.capture !== null,
      lantern: !this.canUseLantern() ? null : this.lanternWanted ? 'lit' : this.dark ? 'needed' : 'out',
      subtitle: this.settings.subtitles ? this.cue : null,
      fade: this.fadeState,
      card: this.card,
      page: this.page,
      signal: this.signal,
      talk: this.talk && { ...this.talk },
      scope: this.scope,
      letterbox: this.letterbox,
      skippable: this.skippable !== null,
      playing: this.controls !== 'none',
      diary: this.progress.diary,
      papers: this.progress.papers,
      choices: this.progress.choices,
      exit: this.exitFlag,
    };
    const { fps, worstMs, drawCalls, tris, ...rest } = snap;
    void fps, worstMs, drawCalls, tris;
    const sig = JSON.stringify(rest);
    if (sig === this.lastHudSignature && this.elapsed - this.lastStatsEmitTime < 0.5) return;
    this.lastHudSignature = sig;
    this.lastStatsEmitTime = this.elapsed;
    this.onHudUpdate(snap);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    this.resizeObs.disconnect();
    this.weather.dispose();
    this.gulls?.dispose();
    this.director?.dispose();
    removeLightWalls();
    AudioEngine.resume();
    AudioEngine.stopAllLoops();
    this.scene.traverse((o) => (o as THREE.Mesh).geometry?.dispose?.());
    this.post.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
