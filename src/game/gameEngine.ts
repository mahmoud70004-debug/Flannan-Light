import * as THREE from 'three';
import { ATMOSPHERE_NAMES, ATMOSPHERE_PRESETS, type TimePresetName } from './atmosphere';
import { AudioEngine, WeatherSoundController } from './audio';
import { BoatOpening } from './boatOpening';
import { GullSpawner } from './gulls';
import {
  createCylinderTask,
  createRoutineTask,
  type SubtitleCue,
  type TaskItem,
} from './interactables';
import { Island, SEA_Y } from './island';
import { Lighthouse } from './lighthouse';
import { MeshBuilder } from './meshBuilder';
import { paletteName } from './palettes';
import { CollisionWorld } from './physics';
import { PlayerController } from './player';
import { detectSoftwareGl, PostProcessPipeline } from './postProcess';
import type { GameSettings } from './settings';

export const DIARY_ENTRIES_BY_DAY: Record<number, string> = {
  1:
    'Day 1. The crossing was rough. Martin left the cylinder on the table and sailed on. ' +
    'By dusk the lamp was lit — I did what the recording said, and the tower held. ' +
    'I have not spoken a word since the boat. I do not think I will.',
  2:
    'Day 2. I woke to find the oil-store door standing open. Damp prints crossed the flagstones ' +
    'toward the spiral stair, though the wind was from the east and no rain blew inside. ' +
    'The store below was dry and empty. Perhaps I left the latch unfastened.',
  3:
    'Day 3. Dusk settled early under low slate cloud. The supply sacks below look untouched, ' +
    'yet the air smells faintly of peat smoke when I climb to the gallery. ' +
    'Martin said three days, if the sea allows. No sail showed on the horizon.',
  4:
    'Day 4. The clockwork seized near midnight and the beam stopped dead over the Sound. ' +
    'I wound the weights in the dark by my own lantern. Somewhere down on the jetty, ' +
    'a rope struck the wood again and again like someone knocking.',
  5:
    'Day 5. The wax cylinder turned once by itself when I came down from the lantern room. ' +
    'Only the last line was clear through the hiss: "If the boat does not come... no one comes." ' +
    'The wick is trimmed. The light burns on.',
};

const PROGRESS_KEY = 'flannan_light_progress_v1';

export interface SavedProgress {
  day: number;
  diaryEntries: Record<number, string>;
}

export function loadWatchProgress(): SavedProgress {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    if (!raw) return { day: 1, diaryEntries: {} };
    const parsed = JSON.parse(raw) as Partial<SavedProgress>;
    return {
      day: Math.max(1, Math.round(Number(parsed.day ?? 1))),
      diaryEntries: parsed.diaryEntries && typeof parsed.diaryEntries === 'object' ? parsed.diaryEntries : {},
    };
  } catch {
    return { day: 1, diaryEntries: {} };
  }
}

export function saveWatchProgress(p: SavedProgress): void {
  try {
    localStorage.setItem(PROGRESS_KEY, JSON.stringify(p));
  } catch {
    // ignore storage failures
  }
}

export function clearWatchProgress(): void {
  try {
    localStorage.removeItem(PROGRESS_KEY);
  } catch {
    // ignore
  }
}

export interface HudSnapshot {
  fps: number;
  worstMs: number;
  drawCalls: number;
  tris: number;
  info: string;
  objective: string;
  prompt: string;
  canInteract: boolean;
  isHoldTask: boolean;
  holdProgress: number;
  subtitle: SubtitleCue | null;
  fadeOpacity: number;
  fadeInstant: boolean;
  boatActive: boolean;
  sleeping: boolean;
  day: number;
  diaryNotice: boolean;
  diaryEntries: Record<number, string>;
}

export class FlannanGameEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private post: PostProcessPipeline;
  private isSoftwareGl: boolean;
  private collision = new CollisionWorld();
  private island: Island;
  private lighthouse!: Lighthouse;
  private player!: PlayerController;
  private weather = new WeatherSoundController();
  private gulls!: GullSpawner;
  private boat: BoatOpening;

  private sun = new THREE.DirectionalLight(0xffffff, 2.8);
  private hemi = new THREE.HemisphereLight(0xd8dce0, 0x36383c, 1.25);
  private ambient = new THREE.AmbientLight(0xd8dce0, 0.55);
  private timePreset: TimePresetName = 'day';
  private baseVignette = 0.18;
  private indoors = false;
  private underground = false;

  private day = 1;
  private phase: 'opening' | 'morning' | 'sleep' = 'opening';
  private tasks: TaskItem[] = [];
  private diaryEntries: Record<number, string> = {};
  private diaryNoticeTimer = 0;

  private safeSpot = new THREE.Vector3();
  private stepTimer = 0;
  private elapsed = 0;
  private lastTime = performance.now();
  private fpsAvg = 60;
  private worstMs = 16;
  private worstWindow = 0;
  private renderHeightLabel = 360;

  public moveInput = new THREE.Vector2(0, 0);
  public holdingInteract = false;
  private settings: GameSettings;
  private onHudUpdate: (snap: HudSnapshot) => void;
  private subtitle: SubtitleCue | null = null;
  private sfxCaptionTimer: number | null = null;
  private fadeOpacity = 1;
  private fadeInstant = true;

  private frameId = 0;
  private disposed = false;
  private ready = false;
  private resizeObs: ResizeObserver;

  constructor(
    container: HTMLElement,
    settings: GameSettings,
    continueWatch: boolean,
    onHudUpdate: (snap: HudSnapshot) => void,
  ) {
    this.container = container;
    this.settings = settings;
    this.onHudUpdate = onHudUpdate;
    this.isSoftwareGl = detectSoftwareGl();

    if (continueWatch) {
      const saved = loadWatchProgress();
      this.day = saved.day;
      this.diaryEntries = { ...saved.diaryEntries };
    } else {
      clearWatchProgress();
      this.day = 1;
      this.diaryEntries = {};
    }

    AudioEngine.muted = settings.muted;

    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(1);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && settings.shadows >= 1;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    container.appendChild(this.renderer.domElement);

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.post = new PostProcessPipeline(Math.max(16, Math.round((settings.render_height * w) / Math.max(h, 1))), settings.render_height);
    this.renderHeightLabel = settings.render_height;

    this.island = new Island(this.collision);
    this.boat = new BoatOpening(
      (sub) => {
        this.subtitle = sub;
        this.emitHud();
      },
      (op, instant = false) => {
        this.fadeInstant = instant;
        this.fadeOpacity = op;
        if (!instant) this.emitHud();
      },
      () => {
        this.phase = 'morning';
        this.emitHud();
      },
    );

    this.resizeObs = new ResizeObserver(() => this.handleResize());
    this.resizeObs.observe(container);
    void this.initWorld();
  }

  private getUrlParam(name: string): string {
    return new URLSearchParams(window.location.search).get(name) || '';
  }

  private showAmbientCue(text: string, ms = 2400): void {
    if (!this.settings.subtitles) return;
    if (this.subtitle && !this.subtitle.isAmbient) return; // Never overwrite voice lines
    if (this.sfxCaptionTimer !== null) window.clearTimeout(this.sfxCaptionTimer);
    this.subtitle = { text, isAmbient: true };
    this.emitHud();
    this.sfxCaptionTimer = window.setTimeout(() => {
      if (this.subtitle?.isAmbient) {
        this.subtitle = null;
        this.emitHud();
      }
    }, ms);
  }

  private async initWorld(): Promise<void> {
    AudioEngine.unlock();
    AudioEngine.warm([
      'sea',
      'wind',
      'rain',
      'voice_boat_1',
      'voice_boat_2',
      'voice_boat_3',
      'voice_boat_4',
      'voice_boat_5',
      'cylinder_mech',
      'cylinder',
      'door_open',
      'door_close',
      'step_gravel1',
      'step_gravel2',
      'step_gravel3',
      'step_wood1',
      'step_wood2',
      'rag',
      'oil',
      'wind_clack',
      'log',
      'bed',
      'horn',
      'gull1',
      'gull2',
      'gull3',
    ]);

    await this.island.load();
    if (this.disposed) return;

    this.scene.add(this.island.group);

    this.sun.castShadow = !this.isSoftwareGl && this.settings.shadows >= 1;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 160;
    const d = 55;
    this.sun.shadow.camera.left = -d;
    this.sun.shadow.camera.right = d;
    this.sun.shadow.camera.top = d;
    this.sun.shadow.camera.bottom = -d;
    this.sun.shadow.bias = -0.0015;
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

    const timeArg = this.getUrlParam('time') as TimePresetName;
    if (ATMOSPHERE_NAMES.includes(timeArg)) {
      this.timePreset = timeArg;
    } else {
      this.timePreset = this.dayPresetFor(this.day);
    }
    this.applyAtmosphere(this.timePreset);

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.player = new PlayerController(this.scene, w / Math.max(h, 1));

    const spawn = this.island.spawnPoint();
    this.player.position.copy(spawn);
    this.player.yaw = this.island.spawnYaw();
    this.safeSpot.copy(spawn);
    this.applyDebugSpawn();

    this.gulls = new GullSpawner(this.scene, lhPos, 46.0);

    this.weather.rain = ATMOSPHERE_PRESETS[this.timePreset].rain;
    void this.weather.start();

    this.setupDayState();
    this.applySettings(this.settings);
    this.handleResize();

    this.ready = true;
    if (this.getUrlParam('spawn') !== '' || this.day > 1) {
      this.boat.done = true;
      this.phase = 'morning';
      if (this.day > 1 && this.getUrlParam('spawn') === '') {
        // Wake inside the lighthouse bedroom on Day 2+
        const bedWake = new THREE.Vector3(0.2, 0.1, -3.5).applyMatrix4(this.lighthouse.group.matrixWorld);
        this.player.position.copy(bedWake);
        this.player.yaw = this.island.towerYaw();
        this.safeSpot.copy(bedWake);
      }
      this.fadeInstant = true;
      this.fadeOpacity = 0;
    } else {
      this.boat.start(this.player, this.island, this.scene);
    }

    this.lastTime = performance.now();
    this.tick();
  }

  private dayPresetFor(day: number): TimePresetName {
    if (day === 3) return 'dusk';
    if (day === 4) return 'night';
    if (day >= 5) return day % 2 === 1 ? 'dusk' : 'night';
    return 'day';
  }

  private applyAtmosphere(name: TimePresetName): void {
    const p = ATMOSPHERE_PRESETS[name];
    this.scene.background = p.sky_horizon.clone();
    this.scene.fog = new THREE.FogExp2(p.fog.getHex(), p.fog_density);
    this.hemi.color.copy(p.sky_horizon);
    this.hemi.groundColor.copy(p.ambient).multiplyScalar(0.85);
    this.hemi.intensity = p.night ? 0.45 : name === 'dusk' ? 0.9 : 1.35;
    this.ambient.color.copy(p.ambient);
    this.ambient.intensity = p.night ? 0.22 : name === 'dusk' ? 0.36 : 0.58;

    const lh = this.island.lighthousePosition();
    this.sun.position.copy(lh).addScaledVector(p.light_dir, 65);
    this.sun.target.position.copy(lh);
    this.sun.target.updateMatrixWorld();
    this.sun.intensity = p.light_energy * (p.night ? 1.85 : 2.15);

    this.island.setSky(p);
    this.island.setSea(p.sea_base, p.sea_glint);
    this.lighthouse.setBeam(p.beam);
    this.lighthouse.setPorch(p.porch);
    this.baseVignette = p.vignette;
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

  private setupDayState(): void {
    this.lighthouse.setAnomalyDay(this.day);
    if (this.day === 2) {
      this.lighthouse.stairDoor.setOpen(true, false);
      this.showAmbientCue('[The oil-store door stands ajar...]', 3200);
    } else if (this.day >= 5) {
      void AudioEngine.play('horn', -14);
      this.showAmbientCue('[A distant foghorn echoes across the Sound]', 3400);
    }
    this.buildTasks();
  }

  private buildTasks(): void {
    for (const t of this.tasks) t.dispose();
    this.tasks = [];

    const onTaskDone = (doneTask: TaskItem) => {
      const idx = this.tasks.indexOf(doneTask);
      if (idx !== -1) this.tasks.splice(idx, 1);
      if (this.tasks.length === 0 && this.phase === 'morning') {
        this.beginSleep();
      }
      this.emitHud();
    };

    if (this.day === 1) {
      const cy = createCylinderTask({
        position: new THREE.Vector3(Lighthouse.PHONOGRAPH_POS.x, 1.0, Lighthouse.PHONOGRAPH_POS.z),
        parent: this.lighthouse.group,
        collision: this.collision,
        onSubtitle: (cue) => {
          this.subtitle = cue;
          this.emitHud();
        },
        onPlayingChange: (playing) => {
          this.lighthouse.setPhonographPlaying(playing);
        },
        onComplete: onTaskDone,
      });
      this.tasks.push(cy);
    }

    if (this.day === 2) {
      this.tasks.push(
        createRoutineTask({
          id: 'task_store_check',
          title: 'Inspect the underground store',
          basePrompt: 'Press to check the oil store',
          kind: 'confirm',
          sfx: 'log',
          sfxCaption: '[The underground stores appear untouched]',
          position: new THREE.Vector3(2.4, Lighthouse.STORE_FLOOR_Y + 1.0, Lighthouse.STORE_FRONT_Z - 2.4),
          parent: this.lighthouse.group,
          collision: this.collision,
          onSfxCue: (c) => this.showAmbientCue(c),
          onComplete: onTaskDone,
        }),
      );
    }

    this.tasks.push(
      createRoutineTask({
        id: 'task_lens',
        title: 'Clean the lens',
        basePrompt: 'Hold to clean the lens',
        kind: 'hold',
        duration: 2.5,
        sfx: 'rag',
        sfxCaption: '[Damp cloth polishes the Fresnel glass]',
        position: new THREE.Vector3(0, Lighthouse.TOP_Y + 1.5, -1.3),
        parent: this.lighthouse.group,
        collision: this.collision,
        onSfxCue: (c) => this.showAmbientCue(c),
        onComplete: onTaskDone,
      }),
    );

    this.tasks.push(
      createRoutineTask({
        id: 'task_oil',
        title: 'Oil and wick',
        basePrompt: 'Hold to oil the lamp',
        kind: 'hold',
        duration: 2.0,
        sfx: 'oil',
        sfxCaption: '[Paraffin pours steadily into the burner]',
        position: new THREE.Vector3(1.13, Lighthouse.TOP_Y + 1.0, 0.65),
        parent: this.lighthouse.group,
        collision: this.collision,
        onSfxCue: (c) => this.showAmbientCue(c),
        onComplete: onTaskDone,
      }),
    );

    this.tasks.push(
      createRoutineTask({
        id: 'task_clock',
        title: this.day >= 4 ? 'Free & wind the clockwork' : 'Wind the clockwork',
        basePrompt: 'Hold to wind the clockwork',
        kind: 'hold',
        duration: this.day >= 4 ? 3.5 : 2.5,
        sfx: 'wind_clack',
        sfxCaption: '[Heavy clockwork gears ratchet and catch]',
        position: new THREE.Vector3(-1.13, Lighthouse.TOP_Y + 1.2, 0.65),
        parent: this.lighthouse.group,
        collision: this.collision,
        onSfxCue: (c) => this.showAmbientCue(c),
        onComplete: onTaskDone,
      }),
    );

    this.tasks.push(
      createRoutineTask({
        id: 'task_log',
        title: 'Write the log',
        basePrompt: 'Press to write the log',
        kind: 'confirm',
        sfx: 'log',
        sfxCaption: '[Pen scratches across the keeper’s logbook]',
        position: new THREE.Vector3(Lighthouse.LOG_DESK_POS.x, 1.0, Lighthouse.LOG_DESK_POS.z),
        parent: this.lighthouse.group,
        collision: this.collision,
        onSfxCue: (c) => this.showAmbientCue(c),
        onComplete: onTaskDone,
      }),
    );
  }

  private beginSleep(): void {
    if (this.phase === 'sleep') return;
    this.phase = 'sleep';
    this.player.physicsEnabled = false;
    void AudioEngine.play('bed', -6);
    this.showAmbientCue('[Night falls over Eilean Mòr...]', 2400);
    this.fadeInstant = false;
    this.fadeOpacity = 1;
    this.emitHud();

    window.setTimeout(() => {
      if (this.disposed) return;
      const finishedDay = this.day;
      const entry = DIARY_ENTRIES_BY_DAY[finishedDay] ?? DIARY_ENTRIES_BY_DAY[5];
      this.diaryEntries[finishedDay] = entry;
      this.diaryNoticeTimer = 9.0;

      this.day += 1;
      saveWatchProgress({ day: this.day, diaryEntries: this.diaryEntries });

      if (!this.getUrlParam('time')) {
        this.setTimeOfDay(this.dayPresetFor(this.day));
      }

      // Wake in the keeper's bedroom
      const bedWake = new THREE.Vector3(0.2, 0.1, -3.5).applyMatrix4(this.lighthouse.group.matrixWorld);
      this.player.position.copy(bedWake);
      this.player.yaw = this.island.towerYaw();
      this.safeSpot.copy(bedWake);

      this.phase = 'morning';
      this.player.physicsEnabled = true;
      this.player.velocity.set(0, 0, 0);
      this.setupDayState();
      this.fadeOpacity = 0;
      this.emitHud();
    }, 2600);
  }

  public applySettings(s: GameSettings): void {
    this.settings = s;
    AudioEngine.muted = s.muted;
    this.renderHeightLabel = s.render_height;
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && s.shadows >= 1;
    this.sun.castShadow = !this.isSoftwareGl && s.shadows >= 1;
    if (this.lighthouse) this.lighthouse.applyShadows(s.shadows);
    const rain = this.indoors ? 0 : ATMOSPHERE_PRESETS[this.timePreset].rain;
    this.post.applySettings(s, this.baseVignette, rain);
    this.handleResize();
    this.emitHud();
  }

  public setTimeOfDay(t: TimePresetName): void {
    this.timePreset = t;
    this.applyAtmosphere(t);
    this.weather.rain = ATMOSPHERE_PRESETS[t].rain;
    this.applySettings(this.settings);
  }

  public handleResize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    if (w <= 0 || h <= 0) return;
    this.renderer.setSize(w, h);
    this.post.resize(w, h, this.settings.render_height);
    if (this.player) {
      this.player.camera.aspect = w / h;
      this.player.camera.updateProjectionMatrix();
    }
  }

  public lookBy(dx: number, dy: number): void {
    if (!this.ready) return;
    if (!this.boat.done) {
      this.boat.lookBy(dx * this.settings.look_sensitivity, dy * this.settings.look_sensitivity);
      return;
    }
    this.player.lookBy(dx, dy, this.settings.look_sensitivity);
  }

  public interactPressed(): void {
    if (!this.ready) return;
    if (!this.boat.done) {
      return;
    }
    const t = this.player.target(this.collision);
    t?.interact();
  }

  public skipBoatOpening(): void {
    if (!this.ready || this.boat.done) return;
    this.boat.skip();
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
    const delta = Math.min(rawDelta, 0.1);
    this.elapsed += delta;

    const ms = Math.max(rawDelta * 1000, 0.1);
    this.worstWindow += rawDelta;
    this.worstMs = Math.max(this.worstMs, ms);
    this.fpsAvg = this.fpsAvg * 0.95 + (1000 / ms) * 0.05;
    if (this.worstWindow >= 5.0) {
      this.worstWindow = 0;
      this.worstMs = ms;
    }

    if (this.diaryNoticeTimer > 0) {
      this.diaryNoticeTimer = Math.max(0, this.diaryNoticeTimer - delta);
    }

    this.boat.update(delta);
    this.player.update(delta, this.moveInput, this.collision);
    this.lighthouse.update(delta);
    this.gulls.update(delta);

    const currentTarget = this.boat.done && this.ready ? this.player.target(this.collision) : null;
    const aimedId = currentTarget ? currentTarget.id : null;
    for (const t of this.tasks) {
      t.update(delta, this.holdingInteract, aimedId);
    }

    const fwd = new THREE.Vector3();
    this.player.camera.getWorldDirection(fwd);
    AudioEngine.updateListener(this.player.head.position, fwd, new THREE.Vector3(0, 1, 0));

    // Indoors / underground lighting & fog isolation
    const lhPos = this.island.lighthousePosition();
    const relX = this.player.position.x - lhPos.x;
    const relY = this.player.position.y - lhPos.y;
    const relZ = this.player.position.z - lhPos.z;
    const underground = Math.hypot(relX, relZ) < 16.0 && relY < -1.2;
    this.underground = underground;
    this.weather.underground = underground;
    this.weather.update(delta);

    const indoors = underground || this.lighthouse.isIndoors(this.player.position);
    if (indoors !== this.indoors) {
      this.indoors = indoors;
      this.post.uniforms.rain.value = indoors ? 0.0 : ATMOSPHERE_PRESETS[this.timePreset].rain;
    }

    const preset = ATMOSPHERE_PRESETS[this.timePreset];
    const baseSun = preset.light_energy * (preset.night ? 1.85 : 2.15);
    const baseHemi = preset.night ? 0.45 : this.timePreset === 'dusk' ? 0.9 : 1.35;
    const baseAmb = preset.night ? 0.22 : this.timePreset === 'dusk' ? 0.36 : 0.58;
    if (underground) {
      this.sun.intensity = 0;
      this.hemi.intensity = 0.08;
      this.ambient.intensity = 0.06;
      (this.scene.fog as THREE.FogExp2).density = 0.004;
      this.island.setSeaFogDensity(0.004);
    } else if (indoors) {
      this.sun.intensity = baseSun * (this.settings.shadows >= 1 && !this.isSoftwareGl ? 0.65 : 0.16);
      this.hemi.intensity = preset.night ? 0.32 : 0.65;
      this.ambient.intensity = preset.night ? 0.16 : 0.34;
      (this.scene.fog as THREE.FogExp2).density = preset.fog_density * 0.2;
      this.island.setSeaFogDensity(preset.fog_density * 0.2);
    } else {
      this.sun.intensity = baseSun;
      this.hemi.intensity = baseHemi;
      this.ambient.intensity = baseAmb;
      (this.scene.fog as THREE.FogExp2).density = preset.fog_density;
      this.island.setSeaFogDensity(preset.fog_density);
    }

    const wantLantern = this.timePreset === 'night' || underground;
    if (wantLantern !== this.player.lanternOn()) {
      this.player.setLantern(wantLantern);
    }

    this.island.updateFrame(this.elapsed, this.player.head.position, this.lighthouse.lanternWorld());

    // Safe spot & sea / cliff rescue (never save steep cliffs as safe spots)
    if (
      this.player.onFloor &&
      this.player.floorNormalY > 0.85 &&
      (indoors || this.island.onWalk(this.player.position) || this.player.position.y > this.island.topHeight() - 1.5)
    ) {
      this.safeSpot.copy(this.player.position);
    }
    if (this.player.position.y < SEA_Y + 0.15 && this.boat.done) {
      this.player.position.copy(this.safeSpot);
      this.player.velocity.set(0, 0, 0);
    }

    this.updateSteps(delta, indoors);
    this.post.render(this.renderer, this.scene, this.player.camera, this.elapsed);
    this.emitHud(currentTarget);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private updateSteps(delta: number, indoors: boolean): void {
    if (!this.player.physicsEnabled || this.moveInput.length() < 0.1 || !this.player.onFloor) {
      this.stepTimer = 0;
      return;
    }
    this.stepTimer += delta;
    if (this.stepTimer < 0.5) return;
    this.stepTimer = 0;
    let name = indoors ? 'step_wood1' : 'step_gravel1';
    if (indoors && Math.random() < 0.4) name = 'step_wood2';
    if (!indoors && Math.random() < 0.6) name = `step_gravel${Math.random() < 0.5 ? 2 : 3}`;
    void AudioEngine.playAt(name, this.player.position, -10, 8);
  }

  private emitHud(prefetchedTarget?: ReturnType<PlayerController['target']>): void {
    const t =
      prefetchedTarget !== undefined
        ? prefetchedTarget
        : this.boat.done && this.ready
          ? this.player.target(this.collision)
          : null;
    const objective =
      this.tasks.length === 0 ? `Day ${this.day} · Routine complete` : `Day ${this.day} · ${this.tasks[0].title}`;
    const lookLabel = ['CRUNCH', 'PHOTO'][this.settings.look_mode];
    const shadowLabel = ['off', 'sun+window', 'sun+window+lantern'][this.settings.shadows];
    const info = `${lookLabel} ${paletteName(this.settings.palette)} · ${this.timePreset} · ${this.renderHeightLabel}p · shadows ${shadowLabel}`;

    const matchedTask = t ? this.tasks.find((item) => item.id === t.id) : undefined;
    const isHoldTask = Boolean(matchedTask && matchedTask.kind === 'hold');
    const holdProgress = matchedTask ? matchedTask.getProgress() : 0;

    this.onHudUpdate({
      fps: Math.round(this.fpsAvg),
      worstMs: Math.round(this.worstMs),
      drawCalls: this.renderer.info.render.calls,
      tris: this.renderer.info.render.triangles,
      info,
      objective,
      prompt: t ? t.getPrompt() : '',
      canInteract: t !== null,
      isHoldTask,
      holdProgress,
      subtitle: this.settings.subtitles ? this.subtitle : null,
      fadeOpacity: this.fadeOpacity,
      fadeInstant: this.fadeInstant,
      boatActive: this.ready && !this.boat.done,
      sleeping: this.phase === 'sleep',
      day: this.day,
      diaryNotice: this.diaryNoticeTimer > 0,
      diaryEntries: { ...this.diaryEntries },
    });
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    if (this.sfxCaptionTimer !== null) window.clearTimeout(this.sfxCaptionTimer);
    this.resizeObs.disconnect();
    this.boat.dispose();
    this.weather.dispose();
    this.gulls?.dispose();
    for (const t of this.tasks) t.dispose();
    AudioEngine.stopAllLoops();
    this.post.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
