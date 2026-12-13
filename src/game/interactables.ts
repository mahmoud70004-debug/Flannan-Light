import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { AudioEngine } from './audio';
import type { CollisionWorld, InteractableTarget } from './physics';

export interface SubtitleCue {
  speaker?: string;
  text: string;
  isAmbient?: boolean;
}

export type InteractiveModalKind =
  | 'orders'
  | 'barometer'
  | 'lens'
  | 'oil'
  | 'clock'
  | 'log'
  | 'store';

export interface DailyWeatherSpec {
  day: number;
  pressureMb: number;
  pressureOptions: number[];
  tendency: string;
  seaState: string;
  seaOptions: string[];
  skyNote: string;
  incidentNote: string;
  incidentOptions: string[];
}

export function getDailyWeatherSpec(day: number): DailyWeatherSpec {
  const specs: DailyWeatherSpec[] = [
    {
      day: 1,
      pressureMb: 1004,
      pressureOptions: [1016, 1004, 992, 980],
      tendency: 'Steady, falling slow',
      seaState: 'Heavy Atlantic swell',
      seaOptions: ['Flat calm harbor', 'Heavy Atlantic swell', 'Violent cliff breakers'],
      skyNote: 'Thick grey mist, light rain',
      incidentNote: 'Boat departed before dusk; Standing Orders read and lamp lit.',
      incidentOptions: [
        'Relief ship anchored safely off the pier.',
        'Boat departed before dusk; Standing Orders read and lamp lit.',
        'Storm carried away the western jetty rail.',
      ],
    },
    {
      day: 2,
      pressureMb: 996,
      pressureOptions: [1008, 996, 984, 972],
      tendency: 'Falling steadily',
      seaState: 'Rough breaking surf',
      seaOptions: ['Light harbour ripple', 'Rough breaking surf', 'Glassy dead calm'],
      skyNote: 'Overcast gale from the east',
      incidentNote: 'Oil-store door found ajar; damp prints crossed the flagstones.',
      incidentOptions: [
        'Oil-store door found ajar; damp prints crossed the flagstones.',
        'Two supply boats arrived at noon.',
        'All doors bolted; nothing out of place.',
      ],
    },
    {
      day: 3,
      pressureMb: 988,
      pressureOptions: [1001, 988, 976, 964],
      tendency: 'Falling fast — gale near',
      seaState: 'Heavy storm surge',
      seaOptions: ['Calm morning tide', 'Heavy storm surge', 'Thin summer mist'],
      skyNote: 'Low slate cloud, faint smell of peat smoke',
      incidentNote: 'No relief boat on the horizon; sea breaking high against the cliff.',
      incidentOptions: [
        'Mail tender docked safely at the lower quay.',
        'Fog cleared completely before midday.',
        'No relief boat on the horizon; sea breaking high against the cliff.',
      ],
    },
    {
      day: 4,
      pressureMb: 976,
      pressureOptions: [994, 982, 976, 962],
      tendency: 'Deep storm trough',
      seaState: 'Violent cliff breakers',
      seaOptions: ['Moderate coastal swell', 'Violent cliff breakers', 'Still glass water'],
      skyNote: 'Black night squall, zero visibility',
      incidentNote: 'Clockwork seized near midnight; rope struck the jetty like knocking.',
      incidentOptions: [
        'Clockwork seized near midnight; rope struck the jetty like knocking.',
        'Gear ran smooth without pause all night.',
        'Clear starlight across the Sound.',
      ],
    },
    {
      day: 5,
      pressureMb: 971,
      pressureOptions: [989, 978, 971, 958],
      tendency: 'Extreme low — severe storm',
      seaState: 'Mountainous surf over rock',
      seaOptions: ['Gentle ebb tide', 'Mountainous surf over rock', 'Light coastal breeze'],
      skyNote: 'Blinding spray & fog across the Sound',
      incidentNote: 'Fresh ink appeared on the Standing Orders. The flame still burns.',
      incidentOptions: [
        'Fresh ink appeared on the Standing Orders. The flame still burns.',
        'Relief crew landed and took over the watch.',
        'Lantern extinguished until calm weather.',
      ],
    },
  ];
  return specs[Math.min(day - 1, specs.length - 1)];
}

export class DoorController {
  public group: THREE.Group;
  public isOpen = false;
  public openAngleDeg = 100;
  public openTime = 0.85;
  public closeTime = 0.7;
  private currentDeg = 0;
  private startDeg = 0;
  private targetDeg = 0;
  private animT = 1;
  private animDur = 0.85;
  private leafMeshGroup: THREE.Group;
  private onToggleCaption?: (open: boolean) => void;
  private cachedColliderMatrix = new THREE.Matrix4();
  private colliderMatrixDirty = true;
  private doorWidth = 1;

  constructor(
    id: string,
    width: number,
    height: number,
    hingePos: THREE.Vector3,
    parent: THREE.Object3D,
    collision: CollisionWorld,
    darkWoodMat: THREE.Material,
    ironMat: THREE.Material,
    openAngleDeg = 100,
    parentYawRad = 0,
    onToggleCaption?: (open: boolean) => void,
  ) {
    this.openAngleDeg = openAngleDeg;
    this.onToggleCaption = onToggleCaption;
    this.doorWidth = width;
    this.group = new THREE.Group();
    this.group.position.copy(hingePos);
    this.group.rotation.y = parentYawRad;
    parent.add(this.group);

    this.leafMeshGroup = new THREE.Group();
    this.leafMeshGroup.position.set(0, height * 0.5, 0);
    this.group.add(this.leafMeshGroup);

    const woodGeoms: THREE.BufferGeometry[] = [];
    const ironGeoms: THREE.BufferGeometry[] = [];
    const pushPart = (size: THREE.Vector3, pos: THREE.Vector3, target: THREE.BufferGeometry[]) => {
      const g = new THREE.BoxGeometry(size.x, size.y, size.z);
      g.translate(pos.x, pos.y, pos.z);
      target.push(g);
    };

    pushPart(new THREE.Vector3(width - 0.04, height - 0.04, 0.12), new THREE.Vector3(width * 0.5, 0, 0), woodGeoms);
    pushPart(new THREE.Vector3(0.09, height - 0.06, 0.145), new THREE.Vector3(0.06, 0, 0), woodGeoms);
    pushPart(new THREE.Vector3(0.09, height - 0.06, 0.145), new THREE.Vector3(width - 0.06, 0, 0), woodGeoms);
    for (const y of [-0.3 * height, 0.3 * height]) {
      pushPart(new THREE.Vector3(width - 0.08, 0.11, 0.155), new THREE.Vector3(width * 0.5, y, 0), ironGeoms);
      for (const sx of [0.14, width * 0.5, width - 0.18]) {
        pushPart(new THREE.Vector3(0.035, 0.035, 0.175), new THREE.Vector3(sx, y, 0), ironGeoms);
      }
    }
    pushPart(new THREE.Vector3(0.055, 0.2, 0.21), new THREE.Vector3(width - 0.15, 0, 0), ironGeoms);
    pushPart(new THREE.Vector3(0.045, 0.045, 0.25), new THREE.Vector3(width - 0.15, -0.04, 0), ironGeoms);

    const addMerged = (geoms: THREE.BufferGeometry[], mat: THREE.Material) => {
      const merged = BufferGeometryUtils.mergeGeometries(geoms, false);
      for (const g of geoms) g.dispose();
      if (!merged) return;
      const m = new THREE.Mesh(merged, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      this.leafMeshGroup.add(m);
    };
    addMerged(woodGeoms, darkWoodMat);
    addMerged(ironGeoms, ironMat);

    const leafOffsetMat = new THREE.Matrix4().makeTranslation(width * 0.5, 0, 0);
    collision.addDynamicBox({
      id: `${id}_leaf`,
      halfExtents: new THREE.Vector3((width - 0.04) * 0.5, (height - 0.04) * 0.5, 0.06),
      enabled: () => !this.isOpen && this.animT >= 1,
      getMatrixWorld: () => {
        if (this.colliderMatrixDirty) {
          this.leafMeshGroup.updateMatrixWorld(true);
          this.cachedColliderMatrix.copy(this.leafMeshGroup.matrixWorld).multiply(leafOffsetMat);
          this.colliderMatrixDirty = false;
        }
        return this.cachedColliderMatrix;
      },
    });

    const leafAnchor = new THREE.Object3D();
    leafAnchor.position.set(width * 0.5, 0, 0);
    this.leafMeshGroup.add(leafAnchor);

    collision.addInteractable({
      id: `${id}_catch`,
      object3D: leafAnchor,
      boxSize: new THREE.Vector3(width, height, 0.42),
      getPrompt: () => (this.isOpen ? 'Close door' : 'Open door'),
      interact: () => this.toggle(),
    });
  }

  public toggle(): void {
    this.setOpen(!this.isOpen, true);
  }

  public setOpen(value: boolean, animate = true): void {
    this.isOpen = value;
    this.colliderMatrixDirty = true;
    if (animate) {
      this.onToggleCaption?.(value);
      this.startDeg = this.currentDeg;
      this.targetDeg = value ? this.openAngleDeg : 0;
      this.animDur = value ? this.openTime : this.closeTime;
      this.animT = 0;
    } else {
      this.currentDeg = value ? this.openAngleDeg : 0;
      this.targetDeg = this.currentDeg;
      this.animT = 1;
      this.leafMeshGroup.rotation.y = (this.currentDeg * Math.PI) / 180;
    }
  }

  public update(delta: number): boolean {
    if (this.animT >= 1) return false;
    this.animT = Math.min(1, this.animT + delta / Math.max(this.animDur, 0.01));
    let k: number;
    if (this.isOpen) {
      const inv = 1 - this.animT;
      k = 1 - inv * inv * inv;
    } else {
      k =
        this.animT < 0.5
          ? 8 * this.animT * this.animT * this.animT * this.animT
          : 1 - Math.pow(-2 * this.animT + 2, 4) / 2;
    }
    this.currentDeg = this.startDeg + (this.targetDeg - this.startDeg) * k;
    this.leafMeshGroup.rotation.y = (this.currentDeg * Math.PI) / 180;
    this.colliderMatrixDirty = true;
    return true;
  }
}

export interface TaskItem {
  id: string;
  title: string;
  modalKind: InteractiveModalKind;
  completed: boolean;
  startOrInteract: () => void;
  markCompleted: () => void;
  getPrompt: () => string;
  dispose: () => void;
}

export function createInteractiveTask(opts: {
  id: string;
  title: string;
  prompt: string;
  modalKind: InteractiveModalKind;
  position: THREE.Vector3;
  boxSize?: THREE.Vector3;
  parent: THREE.Object3D;
  collision: CollisionWorld;
  keepInspectableAfterDone?: boolean;
  inspectPrompt?: string;
  onOpenModal: (modalKind: InteractiveModalKind, taskId: string) => void;
  onComplete: (task: TaskItem) => void;
}): TaskItem {
  const anchor = new THREE.Object3D();
  anchor.position.copy(opts.position);
  opts.parent.add(anchor);

  const task: TaskItem = {
    id: opts.id,
    title: opts.title,
    modalKind: opts.modalKind,
    completed: false,
    startOrInteract() {
      opts.onOpenModal(opts.modalKind, opts.id);
    },
    markCompleted() {
      if (task.completed) return;
      task.completed = true;
      if (!opts.keepInspectableAfterDone) {
        opts.collision.removeInteractable(opts.id);
      }
      opts.onComplete(task);
    },
    getPrompt() {
      if (task.completed && opts.inspectPrompt) return opts.inspectPrompt;
      return opts.prompt;
    },
    dispose() {
      opts.collision.removeInteractable(opts.id);
      anchor.removeFromParent();
    },
  };

  opts.collision.addInteractable({
    id: opts.id,
    object3D: anchor,
    boxSize: opts.boxSize ?? new THREE.Vector3(1.15, 2.2, 1.15),
    getPrompt: () => task.getPrompt(),
    interact: () => task.startOrInteract(),
  });

  return task;
}

export interface StandingOrdersSection {
  roman: string;
  heading: string;
  body: string;
}

export const STANDING_ORDERS_SECTIONS: StandingOrdersSection[] = [
  {
    roman: 'I',
    heading: 'Clean the Lens',
    body: 'Climb to the lantern room each morning and wipe salt spray and soot off the glass lens until it shines clear.',
  },
  {
    roman: 'II',
    heading: 'Oil & Wick',
    body: 'Trim the charred cotton wick even, then refill the paraffin tank up to the mark—never let the burner run dry.',
  },
  {
    roman: 'III',
    heading: 'Wind the Clockwork',
    body: 'Crank the iron weights back to the top so the beam keeps turning. If frost locks the brass gears, clear them first.',
  },
  {
    roman: 'IV',
    heading: 'Barometer & Log',
    body: 'Read the brass barometer on the ground-floor wall, then write the pressure, sea state, and daily events into the Log.',
  },
  {
    roman: 'V',
    heading: 'Oil Store & Relief',
    body: 'Check the cellar casks and keep the heavy store door bolted after you leave. Relief boats sail only when the sea permits.',
  },
];

export const STANDING_ORDERS_POSTSCRIPT =
  'Margin note in faded ink: "Do not answer knocking at the door after dark. Tend the flame and watch the glass."';

export interface PassiveInteractableHandle {
  dispose: () => void;
}

export function createPassiveInspectable(opts: {
  id: string;
  prompt: string;
  position: THREE.Vector3;
  boxSize?: THREE.Vector3;
  parent: THREE.Object3D;
  collision: CollisionWorld;
  sfx?: string;
  onInteract: () => void;
}): PassiveInteractableHandle {
  const anchor = new THREE.Object3D();
  anchor.position.copy(opts.position);
  opts.parent.add(anchor);

  opts.collision.addInteractable({
    id: opts.id,
    object3D: anchor,
    boxSize: opts.boxSize ?? new THREE.Vector3(0.75, 1.4, 0.75),
    getPrompt: () => opts.prompt,
    interact: () => {
      if (opts.sfx) void AudioEngine.play(opts.sfx, -8);
      opts.onInteract();
    },
  });

  return {
    dispose() {
      opts.collision.removeInteractable(opts.id);
      anchor.removeFromParent();
    },
  };
}
