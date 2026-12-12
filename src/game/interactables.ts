import * as THREE from 'three';
import { AudioEngine } from './audio';
import type { CollisionWorld, InteractableTarget } from './physics';

export interface SubtitleCue {
  speaker?: string;
  text: string;
  isAmbient?: boolean;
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
    this.group = new THREE.Group();
    this.group.position.copy(hingePos);
    this.group.rotation.y = parentYawRad;
    parent.add(this.group);

    this.leafMeshGroup = new THREE.Group();
    this.leafMeshGroup.position.set(0, height * 0.5, 0);
    this.group.add(this.leafMeshGroup);

    const addPart = (size: THREE.Vector3, pos: THREE.Vector3, mat: THREE.Material) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), mat);
      m.position.copy(pos);
      m.castShadow = true;
      m.receiveShadow = true;
      this.leafMeshGroup.add(m);
    };

    addPart(new THREE.Vector3(width - 0.04, height - 0.04, 0.12), new THREE.Vector3(width * 0.5, 0, 0), darkWoodMat);
    for (const y of [-0.3 * height, 0.3 * height]) {
      addPart(new THREE.Vector3(width - 0.1, 0.1, 0.15), new THREE.Vector3(width * 0.5, y, 0), ironMat);
    }
    addPart(new THREE.Vector3(0.05, 0.18, 0.2), new THREE.Vector3(width - 0.15, 0, 0), ironMat);

    // Dynamic physical collider on the leaf
    collision.addDynamicBox({
      id: `${id}_leaf`,
      halfExtents: new THREE.Vector3((width - 0.04) * 0.5, (height - 0.04) * 0.5, 0.06),
      getMatrixWorld: () => {
        this.leafMeshGroup.updateMatrixWorld(true);
        const m = new THREE.Matrix4().makeTranslation(width * 0.5, 0, 0);
        return this.leafMeshGroup.matrixWorld.clone().multiply(m);
      },
    });

    // Interaction catch in the doorway opening (never moves)
    const catchAnchor = new THREE.Object3D();
    catchAnchor.position.set(width * 0.5, height * 0.5, 0);
    this.group.add(catchAnchor);

    collision.addInteractable({
      id: `${id}_catch`,
      object3D: catchAnchor,
      boxSize: new THREE.Vector3(width - 0.05, height - 0.05, 0.45),
      getPrompt: () => (this.isOpen ? 'Close door' : 'Open door'),
      interact: () => this.toggle(),
    });
  }

  public toggle(): void {
    this.setOpen(!this.isOpen, true);
  }

  public setOpen(value: boolean, animate = true): void {
    this.isOpen = value;
    if (animate) {
      void AudioEngine.play(value ? 'door_open' : 'door_close', -8);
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

  public update(delta: number): void {
    if (this.animT >= 1) return;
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
  }
}

export interface TaskItem {
  id: string;
  title: string;
  kind: 'hold' | 'confirm';
  duration: number;
  sfx: string;
  completed: boolean;
  isCylinder?: boolean;
  startOrInteract: () => void;
  update: (delta: number, isHoldingInteract: boolean, aimedTargetId: string | null) => void;
  getPrompt: () => string;
  getProgress: () => number;
  dispose: () => void;
}

export function createRoutineTask(opts: {
  id: string;
  title: string;
  basePrompt: string;
  kind: 'hold' | 'confirm';
  duration?: number;
  sfx: string;
  sfxCaption?: string;
  position: THREE.Vector3;
  parent: THREE.Object3D;
  collision: CollisionWorld;
  onSfxCue?: (caption: string) => void;
  onComplete: (task: TaskItem) => void;
}): TaskItem {
  const anchor = new THREE.Object3D();
  anchor.position.copy(opts.position);
  opts.parent.add(anchor);

  let active = false;
  let progress = 0;
  let sfxCool = 0;
  const duration = opts.duration ?? 2.0;

  const task: TaskItem = {
    id: opts.id,
    title: opts.title,
    kind: opts.kind,
    duration,
    sfx: opts.sfx,
    completed: false,
    startOrInteract() {
      if (task.completed) return;
      if (opts.kind === 'hold') {
        if (!active) {
          active = true;
          if (opts.sfx) void AudioEngine.play(opts.sfx, -8);
          if (opts.sfxCaption) opts.onSfxCue?.(opts.sfxCaption);
        }
      } else {
        if (opts.sfx) void AudioEngine.play(opts.sfx, -8);
        if (opts.sfxCaption) opts.onSfxCue?.(opts.sfxCaption);
        task.completed = true;
        opts.collision.removeInteractable(opts.id);
        opts.onComplete(task);
      }
    },
    update(delta: number, isHoldingInteract: boolean, aimedTargetId: string | null) {
      if (opts.kind !== 'hold' || task.completed) return;
      const isAimed = aimedTargetId === opts.id;
      if (active && isHoldingInteract && isAimed) {
        progress = Math.min(1, progress + delta / Math.max(duration, 0.01));
        sfxCool -= delta;
        if (sfxCool <= 0 && opts.sfx) {
          sfxCool = 0.7;
          void AudioEngine.play(opts.sfx, -8);
        }
        if (progress >= 1) {
          active = false;
          task.completed = true;
          opts.collision.removeInteractable(opts.id);
          opts.onComplete(task);
        }
      } else {
        // Looking away or releasing cancels/decays cleanly
        if (!isHoldingInteract || !isAimed) {
          active = false;
        }
        if (progress > 0) {
          progress = Math.max(0, progress - delta * 0.75);
        }
      }
    },
    getPrompt() {
      if (active && opts.kind === 'hold') {
        return `${opts.basePrompt}... ${Math.floor(progress * 100)}%`;
      }
      return opts.basePrompt;
    },
    getProgress() {
      return progress;
    },
    dispose() {
      opts.collision.removeInteractable(opts.id);
      anchor.removeFromParent();
    },
  };

  const target: InteractableTarget = {
    id: opts.id,
    object3D: anchor,
    boxSize: new THREE.Vector3(1.4, 2.6, 1.4),
    getPrompt: () => task.getPrompt(),
    interact: () => task.startOrInteract(),
  };
  opts.collision.addInteractable(target);

  return task;
}

export const CYLINDER_CUES: Array<{ atSec: number; text: string }> = [
  { atSec: 0, text: "Keeper's Instructions. Recorded at the Northern Lighthouse Board station, November, nineteen hundred." },
  { atSec: 6.2, text: 'You are now the keeper of this light. At dusk, trim the wick, fill the lamp, and light it.' },
  { atSec: 13.0, text: 'Wind the clockwork at morning, and again at evening. Keep the log: the weather, the ships sighted, the hours of the light.' },
  { atSec: 21.0, text: 'Read the code book. The far lights will call you; answer them, and record every exchange.' },
  { atSec: 27.5, text: 'Keep the store in order. The tender sails from the mainland when the sea allows.' },
  { atSec: 34.0, text: 'If the boat does not come... no one comes. That is all. Keep the light.' },
];

export const CYLINDER_TEXT = CYLINDER_CUES.map((c) => c.text).join(' ');

export function createCylinderTask(opts: {
  position: THREE.Vector3;
  parent: THREE.Object3D;
  collision: CollisionWorld;
  onSubtitle: (cue: SubtitleCue | null) => void;
  onPlayingChange?: (playing: boolean) => void;
  onComplete: (task: TaskItem) => void;
}): TaskItem {
  const anchor = new THREE.Object3D();
  anchor.position.copy(opts.position);
  opts.parent.add(anchor);

  let playing = false;
  let timers: number[] = [];
  let disposed = false;

  const clearAllTimers = () => {
    for (const id of timers) window.clearTimeout(id);
    timers = [];
  };

  const finish = () => {
    if (disposed || task.completed) return;
    clearAllTimers();
    playing = false;
    task.completed = true;
    opts.onPlayingChange?.(false);
    opts.onSubtitle(null);
    opts.collision.removeInteractable('cylinder_tutorial');
    opts.onComplete(task);
  };

  const task: TaskItem = {
    id: 'cylinder_tutorial',
    title: 'Listen to the cylinder',
    kind: 'confirm',
    duration: 40,
    sfx: 'cylinder_mech',
    completed: false,
    isCylinder: true,
    startOrInteract() {
      if (playing || task.completed) return;
      playing = true;
      opts.onPlayingChange?.(true);
      void AudioEngine.play('cylinder_mech', -8);
      for (const cue of CYLINDER_CUES) {
        const tid = window.setTimeout(() => {
          if (!disposed && playing) {
            opts.onSubtitle({ speaker: 'Phonograph Cylinder', text: cue.text });
          }
        }, cue.atSec * 1000);
        timers.push(tid);
      }
      void AudioEngine.play('cylinder', 0, finish);
      timers.push(window.setTimeout(finish, 41500));
    },
    update() {},
    getPrompt() {
      return playing ? 'Listening to the phonograph...' : 'Play wax cylinder';
    },
    getProgress() {
      return 0;
    },
    dispose() {
      disposed = true;
      clearAllTimers();
      opts.onPlayingChange?.(false);
      opts.collision.removeInteractable('cylinder_tutorial');
      anchor.removeFromParent();
    },
  };

  opts.collision.addInteractable({
    id: 'cylinder_tutorial',
    object3D: anchor,
    boxSize: new THREE.Vector3(1.3, 2.4, 1.3),
    getPrompt: () => task.getPrompt(),
    interact: () => task.startOrInteract(),
  });

  return task;
}
