import type * as THREE from 'three';
import type { WeatherSoundController } from '../audio';
import type { TimePresetName } from '../atmosphere';
import type { StFlannanChapel } from '../chapel';
import type { SubtitleCue } from '../interactables';
import type { Island } from '../island';
import type { Lighthouse } from '../lighthouse';
import type { CollisionWorld } from '../physics';
import type { PlayerController } from '../player';
import type { TaskId } from './script';

/** What he knows of the place under the store. */
export interface BelowProgress {
  /** Casks moved, 0..3; the wall down; the thing met; and what he said to it. */
  casks: number;
  found: boolean;
  met: boolean;
  said: Array<0 | 1>;
  /** He has seen the door standing open after he bolted it. */
  sawOpen: boolean;
  /** Odd corners he has already had a thought about. */
  seen: string[];
}

export interface SavedProgress {
  day: number;
  /** Tasks already finished today, so leaving mid-day costs nothing. */
  done: TaskId[];
  /** True when he is asleep and something is about to wake him. */
  night: boolean;
  diary: number[];
  papers: string[];
  finished: boolean;
  /** What he chose to put in the log, by day: 0 the comfortable line, 1 the true one. */
  choices: Record<number, 0 | 1>;
  /** The stroke the player drew on the slate, on the first evening. */
  stroke: number[] | null;
  below?: BelowProgress;
}

/** The movement a job asks of the hand; the screen shows it once. */
export type WorkGesture = 'wipe' | 'circle' | 'stroke' | 'swipe' | 'reach' | 'tilt' | 'tap' | 'pull';

export interface WorkView {
  gesture: WorkGesture;
  text: string;
  /** He has understood; the hint steps back. */
  going: boolean;
}

export interface ChoiceView {
  options: [string, string];
}

/** The finger, or the mouse, while he works. x and y run -1..1 across the screen, y upward. */
export interface Cursor {
  x: number;
  y: number;
  down: boolean;
  taps: number;
  /** The use button is held: the hands do it themselves. */
  assist: boolean;
}

export interface CardView {
  over: string;
  title: string;
}

export interface PageView {
  kind: 'log' | 'paper' | 'diary';
  heading: string;
  body: string;
  /** A second hand, written after the keeper has stopped. */
  tail: string;
  /** Characters visible so far. */
  shown: number;
  tailShown: number;
  hint: string;
}

/** Something says something. There is nothing to hear. */
export interface TalkView {
  text: string;
  shown: number;
  /** Said to his back, while he is still walking. */
  aside?: boolean;
  /** His two answers, once it has finished. */
  replies: [string, string] | null;
}

export interface SignalView {
  incoming: string;
  outgoing: string;
  outgoingFull: string;
  answer: string;
  sending: boolean;
}

/** What the story may do to the world. The engine implements it; the director only ever talks to this. */
export interface Stage {
  readonly scene: THREE.Scene;
  readonly collision: CollisionWorld;
  readonly island: Island;
  readonly lighthouse: Lighthouse;
  readonly player: PlayerController;
  readonly weather: WeatherSoundController;
  readonly chapel: StFlannanChapel;
  readonly elapsed: number;

  /** free = walk and look, look = head only, none = the scene has the camera. */
  controls: 'free' | 'look' | 'none';
  /** The hand lantern is the player's to raise and lower; a scene can only take it out of his hand for a while. */
  lantern: 'free' | 'off';
  /** Multiplies the fog; scenes use it to hide and to reveal. */
  fogScale: number;
  dread: number;
  eyelids: number;
  letterbox: boolean;
  scope: boolean;
  objective: string;
  /** Where that is, in plain words. */
  objectiveAt: string;
  work: WorkView | null;
  readonly cursor: Cursor;
  choice: (ChoiceView & { pick: (i: 0 | 1) => void }) | null;
  card: CardView | null;
  page: PageView | null;
  signal: SignalView | null;
  talk: TalkView | null;
  /** 0 the island, where a flame is warm; 1 what is under it, where it is not. */
  depths: number;
  /** While set, the use button belongs to the scene. */
  capture: { press: () => void; release?: () => void } | null;
  /** The finished screen: tapping returns to the title. */
  skippable: (() => void) | null;

  subtitle(cue: SubtitleCue | null, seconds?: number): void;
  skySpeed: number;
  setMood(name: TimePresetName, seconds: number): void;
  setWeather(fog: number, rain: number, storm: number): void;
  fade(to: number, seconds: number): void;
  putLanternAway(): void;
  teleport(pos: THREE.Vector3, yaw: number, pitch?: number): void;
  setCarried(obj: THREE.Object3D | null): void;
  /** Has him take up the lantern, as he would of himself. */
  takeLantern(): void;
  save(p: SavedProgress): void;
  exitToTitle(): void;
}
