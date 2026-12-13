import * as THREE from 'three';
import { ATMOSPHERE_NAMES, ATMOSPHERE_PRESETS, type TimePresetName } from './atmosphere';
import { AudioEngine, WeatherSoundController } from './audio';
import { GullSpawner } from './gulls';
import {
  createInteractiveTask,
  createPassiveInspectable,
  getDailyWeatherSpec,
  type DailyWeatherSpec,
  type InteractiveModalKind,
  type PassiveInteractableHandle,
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
import { WindController } from './windPhysics';
import { StormDebris } from './stormDebris';
import { InclineTramway } from './tramway';
import { StFlannanChapel } from './chapel';

export const DIARY_ENTRIES_BY_DAY: Record<number, string> = {
  1: 'Day 1 · The boat left before dusk. Read the Standing Orders, checked the barometer (1004 mb), and lit the tower lamp.',
  2: 'Day 2 · Barometer 996 mb. Found the oil-store door standing open with damp prints on the flagstones, though the cellar below was untouched.',
  3: 'Day 3 · Barometer 988 mb. No sail appeared on the horizon. Faint peat smoke drifted through the gallery at dusk.',
  4: 'Day 4 · Barometer 976 mb. Sea frost jammed the clockwork near midnight; cleared the gears by lantern light while a rope knocked against the jetty.',
  5: 'Day 5 · Barometer 971 mb. Fresh ink appeared beneath the Standing Orders. The wick is trimmed and the light burns on.',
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

export interface HudModalEvent {
  seq: number;
  kind: InteractiveModalKind;
  taskId: string | null;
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
  subtitle: SubtitleCue | null;
  fadeOpacity: number;
  fadeInstant: boolean;
  prologueActive: boolean;
  modalEvent: HudModalEvent | null;
  weather: DailyWeatherSpec;
  barometerChecked: boolean;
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
  private wind = new WindController();
  private stormDebris!: StormDebris;
  private tramway!: InclineTramway;
  private chapel!: StFlannanChapel;

  private sun = new THREE.DirectionalLight(0xffffff, 2.8);
  private hemi = new THREE.HemisphereLight(0xd8dce0, 0x36383c, 1.25);
  private ambient = new THREE.AmbientLight(0xd8dce0, 0.55);
  private timePreset: TimePresetName = 'day';
  private baseVignette = 0.18;
  private indoors = false;
  private underground = false;
  private undergroundBlend = 0;

  private day = 1;
  private phase: 'prologue' | 'morning' | 'sleep' = 'prologue';
  private prologueActive = false;
  private modalSeq = 0;
  private lastModalEvent: HudModalEvent | null = null;
  private barometerChecked = false;
  private customDiaryEntryForDay: string | null = null;
  private passiveHandles: PassiveInteractableHandle[] = [];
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
  private renderHeightLabel = 240;

  public moveInput = new THREE.Vector2(0, 0);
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
  private lastHudSignature = '';
  private lastStatsEmitTime = -1;
  private readonly listenerFwd = new THREE.Vector3();
  private readonly listenerUp = new THREE.Vector3(0, 1, 0);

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

    const startPrologue =
      this.day === 1 && this.getUrlParam('spawn') === '' && this.getUrlParam('autostart') !== '1';
    this.prologueActive = startPrologue;
    this.phase = startPrologue ? 'prologue' : 'morning';

    AudioEngine.muted = settings.muted;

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

  private showAmbientCue(text: string, ms = 2400): void {
    if (!this.settings.subtitles) return;
    if (this.subtitle && !this.subtitle.isAmbient) return;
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

    this.chapel = new StFlannanChapel(this.collision, new THREE.Vector3(22.0, 10.5, -26.0));
    this.scene.add(this.chapel.group);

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
    if (this.prologueActive) {
      this.player.physicsEnabled = false;
      this.fadeInstant = true;
      this.fadeOpacity = 1;
    } else {
      this.phase = 'morning';
      if (this.day > 1 && this.getUrlParam('spawn') === '') {
        const bedWake = new THREE.Vector3(0.2, 0.1, -3.5).applyMatrix4(this.lighthouse.group.matrixWorld);
        this.player.position.copy(bedWake);
        this.player.yaw = this.island.towerYaw();
        this.safeSpot.copy(bedWake);
      }
      this.fadeInstant = true;
      this.fadeOpacity = 0;
    }

    this.renderer.compile(this.scene, this.player.camera);
    this.emitHud();
    this.lastTime = performance.now();
    this.tick();
  }

  public finishPrologue(): void {
    if (!this.prologueActive) return;
    AudioEngine.unlock();
    this.prologueActive = false;
    this.phase = 'morning';
    if (this.player) {
      this.player.physicsEnabled = true;
      this.player.velocity.set(0, 0, 0);
    }
    this.fadeInstant = false;
    this.fadeOpacity = 0;
    this.showAmbientCue('[Heavy waves break against the jetty below]', 3000);
    this.emitHud();
  }

  public markBarometerChecked(): void {
    this.barometerChecked = true;
    this.emitHud();
  }

  public completeTask(taskId: string, customDiaryEntry?: string): void {
    if (customDiaryEntry) {
      this.customDiaryEntryForDay = customDiaryEntry;
    }
    const target = this.tasks.find((t) => t.id === taskId);
    if (target) {
      target.markCompleted();
    }
    this.emitHud();
  }

  private openTaskModal(kind: InteractiveModalKind, taskId: string | null): void {
    this.modalSeq += 1;
    this.lastModalEvent = { seq: this.modalSeq, kind, taskId };
    this.emitHud();
  }

  private dayPresetFor(day: number): TimePresetName {
    if (day === 3) return 'dusk';
    if (day === 4) return 'night';
    if (day >= 5) return day % 2 === 1 ? 'dusk' : 'night';
    return 'day';
  }

  private applyAtmosphere(name: TimePresetName): void {
    const p = ATMOSPHERE_PRESETS[name];
    const srgbFog = new THREE.Color().setRGB(p.fog.r, p.fog.g, p.fog.b, THREE.SRGBColorSpace);
    const srgbHorizon = new THREE.Color().setRGB(p.sky_horizon.r, p.sky_horizon.g, p.sky_horizon.b, THREE.SRGBColorSpace);
    this.scene.background = srgbHorizon;
    this.scene.fog = new THREE.FogExp2(srgbFog.getHex(), p.fog_density);
    this.hemi.color.copy(p.sky_horizon);
    this.hemi.groundColor.copy(p.ambient).multiplyScalar(0.45);
    this.hemi.intensity = p.night ? 0.22 : name === 'dusk' ? 0.42 : 0.54;
    this.ambient.color.copy(p.ambient);
    this.ambient.intensity = p.night ? 0.09 : name === 'dusk' ? 0.14 : 0.17;

    const lh = this.island.lighthousePosition();
    this.sun.position.copy(lh).addScaledVector(p.light_dir, 65);
    this.sun.target.position.copy(lh);
    this.sun.target.updateMatrixWorld();
    this.sun.intensity = p.light_energy * (p.night ? 1.45 : 2.15);

    this.island.setSky(p);
    this.island.setSea(p.sea_base, p.sea_glint);
    this.lighthouse.setBeam(p.beam);
    this.lighthouse.setPorch(p.porch);
    this.lighthouse.setWindowAtmosphere(name, p.sky_horizon);
    this.wind.setAtmospherePreset(name);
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
    const spec = getDailyWeatherSpec(this.day);
    this.barometerChecked = false;
    this.customDiaryEntryForDay = null;
    this.lighthouse.toggleTableLantern(false);
    this.lighthouse.setBarometerPressure(spec.pressureMb);
    this.lighthouse.setAnomalyDay(this.day);
    if (this.day === 2) {
      this.lighthouse.stairDoor.setOpen(true, false);
      this.lighthouse.markWindowShadowsDirty(2);
      this.showAmbientCue('[The oil-store door stands ajar...]', 3200);
    } else if (this.day >= 5) {
      void AudioEngine.play('horn', -14);
      this.showAmbientCue('[A distant foghorn echoes across the Sound]', 3400);
    }
    this.buildTasks();
  }

  private buildTasks(): void {
    for (const h of this.passiveHandles) h.dispose();
    this.passiveHandles = [];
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

    const sheetLocal = new THREE.Vector3(-0.14, 0.85, 0.02)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), Lighthouse.ORDERS_DESK_YAW)
      .add(Lighthouse.ORDERS_DESK_POS);

    if (this.day === 1) {
      this.tasks.push(
        createInteractiveTask({
          id: 'work_orders_doc',
          title: 'Read the Standing Orders',
          prompt: 'Read Standing Orders',
          modalKind: 'orders',
          position: sheetLocal,
          boxSize: new THREE.Vector3(0.62, 0.72, 0.62),
          parent: this.lighthouse.group,
          collision: this.collision,
          keepInspectableAfterDone: true,
          inspectPrompt: 'Read Standing Orders',
          onOpenModal: (kind, taskId) => {
            void AudioEngine.play('log', -8);
            this.openTaskModal(kind, taskId);
          },
          onComplete: onTaskDone,
        }),
      );
    } else {
      this.passiveHandles.push(
        createPassiveInspectable({
          id: 'inspect_work_orders',
          prompt: 'Read Standing Orders',
          position: sheetLocal,
          boxSize: new THREE.Vector3(0.62, 0.72, 0.62),
          parent: this.lighthouse.group,
          collision: this.collision,
          sfx: 'log',
          onInteract: () => this.openTaskModal('orders', null),
        }),
      );
    }

    // Wall Aneroid Barometer near entrance
    this.tasks.push(
      createInteractiveTask({
        id: 'task_barometer',
        title: 'Check the wall barometer',
        prompt: 'Read wall barometer',
        modalKind: 'barometer',
        position: Lighthouse.BAROMETER_POS,
        boxSize: new THREE.Vector3(0.65, 0.75, 0.65),
        parent: this.lighthouse.group,
        collision: this.collision,
        keepInspectableAfterDone: true,
        inspectPrompt: 'Read wall barometer',
        onOpenModal: (kind, taskId) => {
          void AudioEngine.play('wind_clack', -12);
          this.openTaskModal(kind, taskId);
        },
        onComplete: onTaskDone,
      }),
    );

    if (this.day === 2) {
      this.tasks.push(
        createInteractiveTask({
          id: 'task_store_check',
          title: 'Inspect the underground store',
          prompt: 'Inspect oil store ledger',
          modalKind: 'store',
          position: new THREE.Vector3(2.4, Lighthouse.STORE_FLOOR_Y + 1.0, Lighthouse.STORE_FRONT_Z - 2.4),
          boxSize: new THREE.Vector3(1.25, 2.2, 1.25),
          parent: this.lighthouse.group,
          collision: this.collision,
          onOpenModal: (kind, taskId) => {
            void AudioEngine.play('log', -8);
            this.openTaskModal(kind, taskId);
          },
          onComplete: onTaskDone,
        }),
      );
    }

    this.tasks.push(
      createInteractiveTask({
        id: 'task_lens',
        title: 'Clean the Fresnel lens',
        prompt: 'Clean the glass lens',
        modalKind: 'lens',
        position: new THREE.Vector3(0, Lighthouse.TOP_Y + 1.5, -1.3),
        parent: this.lighthouse.group,
        collision: this.collision,
        onOpenModal: (kind, taskId) => this.openTaskModal(kind, taskId),
        onComplete: onTaskDone,
      }),
    );

    this.tasks.push(
      createInteractiveTask({
        id: 'task_oil',
        title: 'Tend oil & wick',
        prompt: 'Refill oil & trim wick',
        modalKind: 'oil',
        position: new THREE.Vector3(1.13, Lighthouse.TOP_Y + 1.0, 0.65),
        parent: this.lighthouse.group,
        collision: this.collision,
        onOpenModal: (kind, taskId) => this.openTaskModal(kind, taskId),
        onComplete: onTaskDone,
      }),
    );

    this.tasks.push(
      createInteractiveTask({
        id: 'task_clock',
        title: this.day >= 4 ? 'Free & wind the clockwork' : 'Wind the clockwork',
        prompt: 'Open clockwork escapement',
        modalKind: 'clock',
        position: new THREE.Vector3(-1.13, Lighthouse.TOP_Y + 1.2, 0.65),
        parent: this.lighthouse.group,
        collision: this.collision,
        onOpenModal: (kind, taskId) => this.openTaskModal(kind, taskId),
        onComplete: onTaskDone,
      }),
    );

    this.tasks.push(
      createInteractiveTask({
        id: 'task_log',
        title: 'Write the Keeper’s Log',
        prompt: 'Open Keeper’s Logbook',
        modalKind: 'log',
        position: new THREE.Vector3(Lighthouse.LOG_DESK_POS.x, 1.0, Lighthouse.LOG_DESK_POS.z),
        parent: this.lighthouse.group,
        collision: this.collision,
        onOpenModal: (kind, taskId) => {
          void AudioEngine.play('log', -8);
          this.openTaskModal(kind, taskId);
        },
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
      const entry =
        this.customDiaryEntryForDay ??
        DIARY_ENTRIES_BY_DAY[finishedDay] ??
        DIARY_ENTRIES_BY_DAY[5];
      this.diaryEntries[finishedDay] = entry;
      this.diaryNoticeTimer = 9.0;

      this.day += 1;
      saveWatchProgress({ day: this.day, diaryEntries: this.diaryEntries });

      if (!this.getUrlParam('time')) {
        this.setTimeOfDay(this.dayPresetFor(this.day));
      }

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
    if (!this.ready || this.prologueActive) return;
    this.player.lookBy(dx, dy, this.settings.look_sensitivity);
  }

  public interactPressed(): void {
    if (!this.ready || this.prologueActive) return;
    const t = this.player.target(this.collision);
    t?.interact();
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

    // Keep global exterior lighting & fog untouched above ground; only damp smoothly when entering underground vault
    const underground = this.lighthouse.isUnderground(this.player.position);
    this.underground = underground;
    this.undergroundBlend = THREE.MathUtils.damp(this.undergroundBlend, underground ? 1 : 0, 5.5, delta);

    const waveCrash = this.island.getWaveCrashIntensity(this.elapsed);
    const elevAboveSea = Math.max(0, this.player.position.y - SEA_Y);
    this.weather.underground = underground;
    this.weather.waveCrash = waveCrash;
    this.weather.seaProximity = underground
      ? 0.28
      : THREE.MathUtils.clamp(1.12 - elevAboveSea * 0.032, 0.34, 1.0);
    this.weather.update(delta);

    const indoors = underground || this.lighthouse.isIndoors(this.player.position);
    if (indoors !== this.indoors) {
      this.indoors = indoors;
      this.post.uniforms.rain.value = indoors ? 0.0 : ATMOSPHERE_PRESETS[this.timePreset].rain;
    }

    const windState = this.wind.update(delta);
    this.player.update(delta, this.moveInput, this.collision, windState, indoors);
    this.lighthouse.update(delta, windState);
    if (this.stormDebris) this.stormDebris.update(delta, windState);
    this.gulls.update(delta);

    const currentTarget = !this.prologueActive && this.ready ? this.player.target(this.collision) : null;

    this.player.camera.getWorldDirection(this.listenerFwd);
    AudioEngine.updateListener(this.player.head.position, this.listenerFwd, this.listenerUp);

    const preset = ATMOSPHERE_PRESETS[this.timePreset];
    const baseSun = preset.light_energy * (preset.night ? 1.45 : 2.30);
    const baseHemi = preset.night ? 0.24 : this.timePreset === 'dusk' ? 0.50 : 0.68;
    const baseAmb = preset.night ? 0.10 : this.timePreset === 'dusk' ? 0.18 : 0.23;

    this.sun.intensity = THREE.MathUtils.lerp(baseSun, 0.0, this.undergroundBlend);
    this.hemi.intensity = THREE.MathUtils.lerp(baseHemi, 0.05, this.undergroundBlend);
    this.ambient.intensity = THREE.MathUtils.lerp(baseAmb, 0.03, this.undergroundBlend);
    const targetFogDensity = THREE.MathUtils.lerp(preset.fog_density, 0.008, this.undergroundBlend);
    (this.scene.fog as THREE.FogExp2).density = targetFogDensity;
    this.island.setSeaFogDensity(targetFogDensity);

    const wantLantern = this.timePreset === 'night' || underground;
    if (wantLantern !== this.player.lanternOn()) {
      this.player.setLantern(wantLantern);
    }

    this.island.updateFrame(this.elapsed, this.player.head.position, this.lighthouse.lanternWorld());

    if (
      this.player.onFloor &&
      this.player.floorNormalY > 0.85 &&
      (indoors || this.island.onWalk(this.player.position) || this.player.position.y > this.island.topHeight() - 1.5)
    ) {
      this.safeSpot.copy(this.player.position);
    }
    if (this.player.position.y < SEA_Y + 0.15 && !this.prologueActive) {
      this.player.position.copy(this.safeSpot);
      this.player.velocity.set(0, 0, 0);
    }

    this.updateSteps(delta, indoors);
    this.post.render(this.renderer, this.scene, this.player.camera, this.elapsed);
    this.emitHud(currentTarget, false);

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

  private emitHud(prefetchedTarget?: ReturnType<PlayerController['target']>, force = true): void {
    const t =
      prefetchedTarget !== undefined
        ? prefetchedTarget
        : !this.prologueActive && this.ready
          ? this.player.target(this.collision)
          : null;
    const objective =
      this.tasks.length === 0 ? `Day ${this.day} · Routine complete` : `Day ${this.day} · ${this.tasks[0].title}`;
    const prompt = t ? t.getPrompt() : '';
    const canInteract = t !== null;
    const sub = this.settings.subtitles ? this.subtitle : null;
    const lookLabel = ['CRUNCH', 'PHOTO'][this.settings.look_mode];
    const shadowLabel = ['off', 'sun+window', 'sun+window+lantern'][this.settings.shadows];
    const info = `${lookLabel} ${paletteName(this.settings.palette)} · ${this.timePreset} · ${this.renderHeightLabel}p · shadows ${shadowLabel}`;

    const sig = `${objective}|${prompt}|${canInteract}|${sub?.text ?? ''}|${this.fadeOpacity.toFixed(3)}|${this.fadeInstant}|${this.prologueActive}|${this.modalSeq}|${this.barometerChecked}|${this.phase}|${this.day}|${this.diaryNoticeTimer > 0}|${info}`;
    if (!force && sig === this.lastHudSignature && this.elapsed - this.lastStatsEmitTime < 0.5) {
      return;
    }
    this.lastHudSignature = sig;
    this.lastStatsEmitTime = this.elapsed;

    this.onHudUpdate({
      fps: Math.round(this.fpsAvg),
      worstMs: Math.round(this.worstMs),
      drawCalls: this.renderer.info.render.calls,
      tris: this.renderer.info.render.triangles,
      info,
      objective,
      prompt,
      canInteract,
      subtitle: sub,
      fadeOpacity: this.fadeOpacity,
      fadeInstant: this.fadeInstant,
      prologueActive: this.prologueActive,
      modalEvent: this.lastModalEvent,
      weather: getDailyWeatherSpec(this.day),
      barometerChecked: this.barometerChecked,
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
    this.weather.dispose();
    this.gulls?.dispose();
    for (const h of this.passiveHandles) h.dispose();
    for (const t of this.tasks) t.dispose();
    AudioEngine.stopAllLoops();
    this.post.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
