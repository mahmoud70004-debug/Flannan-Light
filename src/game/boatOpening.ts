import * as THREE from 'three';
import { AudioEngine, type PlayingSound } from './audio';
import type { SubtitleCue } from './interactables';
import { SEA_Y, type Island } from './island';
import type { PlayerController } from './player';
import { Tex } from './tex';

export const BOAT_LINES = [
  { audio: 'voice_boat_1', text: "There you are. Hold on... the crossing's rough." },
  { audio: 'voice_boat_2', text: "I'm Martin. That's your island... the light's yours from dusk." },
  { audio: 'voice_boat_3', text: "Keep this. It's your record... everything you need is on it. Listen to it well." },
  { audio: 'voice_boat_4', text: "Up the stair. I'll be back in three days... if the sea allows." },
  { audio: 'voice_boat_5', text: 'Welcome to your light, keeper.' },
];

const MAX_LOOK_YAW = 0.62; // ~35 deg each side inside the boat
const MIN_LOOK_PITCH = -0.26;
const MAX_LOOK_PITCH = 0.44;
const BASE_PITCH = 0.09;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export class BoatOpening {
  public done = false;
  private started = false;
  private lineIdx = 0;
  private t = 0;
  private isSpeaking = false;

  private startPos = new THREE.Vector3();
  private endPos = new THREE.Vector3();
  private boatPos = new THREE.Vector3();
  private lookYaw = 0;
  private headYawOffset = 0;
  private headPitchOffset = 0;
  private lastFadeEmitted = 1;

  private currentSound: PlayingSound | null = null;
  private fallbackTimer: number | null = null;
  private nextLineTimer: number | null = null;
  private disposed = false;

  private boatGroup: THREE.Group | null = null;
  private martinGroup: THREE.Group | null = null;
  private martinHead: THREE.Group | null = null;
  private martinRightArm: THREE.Group | null = null;
  private lanternLight: THREE.PointLight | null = null;

  private player!: PlayerController;
  private island!: Island;
  private scene!: THREE.Scene;
  private onSubtitle: (cue: SubtitleCue | null) => void;
  private onFade: (opacity: number, instant?: boolean) => void;
  private onComplete: () => void;

  constructor(
    onSubtitle: (cue: SubtitleCue | null) => void,
    onFade: (opacity: number, instant?: boolean) => void,
    onComplete: () => void,
  ) {
    this.onSubtitle = onSubtitle;
    this.onFade = onFade;
    this.onComplete = onComplete;
  }

  private buildBoatMesh(): void {
    if (this.boatGroup) return;
    const g = new THREE.Group();

    const plankMat = Tex.material(Tex.planks(), 'planks', 0.9, 0.72, 1.4);
    const darkWood = Tex.material(Tex.planks(), 'planks', 0.9, 0.34, 1.2);
    const oilskin = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.24, 0.22, 0.19), roughness: 0.72 });
    const coatTrim = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.14, 0.13, 0.12), roughness: 0.85 });
    const skinMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.56, 0.45, 0.39), roughness: 0.8 });
    const brassMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0.75, 0.66, 0.52),
      roughness: 0.35,
      metalness: 0.65,
    });
    const ropeMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.42, 0.38, 0.31), roughness: 0.95 });

    // Wooden bottom & keel oriented toward local -Z (the island)
    const floor = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.08, 4.1), darkWood);
    floor.position.set(0, -0.18, -1.05);
    g.add(floor);

    for (const rz of [-2.4, -1.75, -1.1, -0.45, 0.2]) {
      const rib = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.07, 0.06), plankMat);
      rib.position.set(0, -0.11, rz);
      g.add(rib);
    }

    // Angled port & starboard gunwales framing the player's narrow view
    for (const sx of [-0.74, 0.74]) {
      const side = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.52, 4.0), plankMat);
      side.position.set(sx, 0.08, -1.0);
      side.rotation.z = sx > 0 ? -0.16 : 0.16;
      g.add(side);

      const capRail = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.06, 4.05), darkWood);
      capRail.position.set(sx * 1.05, 0.34, -1.0);
      g.add(capRail);

      // Resting oar along each gunwale
      const oar = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 2.5, 8), plankMat);
      oar.rotation.x = Math.PI / 2;
      oar.position.set(sx * 0.88, 0.22, -0.95);
      g.add(oar);
    }

    // Stern transom behind seated player & raised bow stem ahead
    const stern = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.52, 0.1), darkWood);
    stern.position.set(0, 0.08, 0.95);
    g.add(stern);

    const bowDeck = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.1, 0.75), plankMat);
    bowDeck.position.set(0, 0.26, -2.92);
    bowDeck.rotation.x = -0.1;
    const bowStem = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.64, 0.65), darkWood);
    bowStem.position.set(0, 0.14, -3.12);
    bowStem.rotation.x = 0.38;
    g.add(bowDeck, bowStem);

    // Three wooden thwarts (benches)
    for (const tz of [-1.85, -1.05, -0.05]) {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.06, 0.32), plankMat);
      bench.position.set(0, 0.04, tz);
      g.add(bench);
    }

    // Coiled rope in the bow
    const ropeCoil = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.045, 8, 16), ropeMat);
    ropeCoil.rotation.x = Math.PI / 2;
    ropeCoil.position.set(-0.22, 0.34, -2.8);
    g.add(ropeCoil);

    // Keeper's cylinder wooden case sitting on middle thwart right in front of the player
    const caseBody = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.18), darkWood);
    caseBody.position.set(0.26, 0.14, -1.05);
    caseBody.rotation.y = -0.25;
    const caseClasp = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.02), brassMat);
    caseClasp.position.set(0.24, 0.14, -0.96);
    g.add(caseBody, caseClasp);

    // Martin seated/leaning on the forward thwart, angled toward the player (+Z)
    const martin = new THREE.Group();
    martin.position.set(-0.34, 0.08, -1.82);
    martin.rotation.y = 0.28; // Turned three-quarters toward player & island

    const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.34, 10), coatTrim);
    legs.position.set(0, 0.15, 0);
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.26, 0.62, 10), oilskin);
    torso.position.set(0, 0.56, 0);
    const shoulders = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.16, 0.28), oilskin);
    shoulders.position.set(0, 0.82, 0);
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.16, 0.11, 10), coatTrim);
    collar.position.set(0, 0.92, 0);
    martin.add(legs, torso, shoulders, collar);

    // Left arm resting steadily on gunwale/oar
    const leftArm = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.055, 0.46, 8), oilskin);
    leftArm.position.set(-0.28, 0.64, 0.08);
    leftArm.rotation.z = 0.42;
    leftArm.rotation.x = -0.35;
    martin.add(leftArm);

    // Animated right arm for speaking gestures
    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0.26, 0.8, 0.04);
    const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.055, 0.44, 8), oilskin);
    upperArm.position.set(0.05, -0.18, 0.14);
    upperArm.rotation.x = -0.68;
    upperArm.rotation.z = -0.2;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), skinMat);
    hand.position.set(0.08, -0.34, 0.28);
    rightArmPivot.add(upperArm, hand);
    martin.add(rightArmPivot);
    this.martinRightArm = rightArmPivot;

    // Martin's head + classic Sou'wester oilskin hat
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.04, 0.02);
    const headMesh = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), skinMat);
    const beard = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), coatTrim);
    beard.position.set(0, -0.05, 0.04);
    beard.scale.set(0.95, 0.9, 0.8);
    const hatCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.145, 0.13, 12), oilskin);
    hatCrown.position.set(0, 0.1, -0.01);
    hatCrown.rotation.x = -0.12;
    const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.26, 0.025, 14), oilskin);
    hatBrim.position.set(0, 0.05, -0.02);
    hatBrim.rotation.x = -0.14;
    headGroup.add(headMesh, beard, hatCrown, hatBrim);
    martin.add(headGroup);

    this.martinHead = headGroup;
    this.martinGroup = martin;
    g.add(martin);

    // Warm bow lantern hanging from iron crook on the starboard gunwale, illuminating Martin & boat
    const crookPost = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.72, 0.05), coatTrim);
    crookPost.position.set(0.58, 0.48, -1.75);
    const crookArm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.04, 0.04), coatTrim);
    crookArm.position.set(0.49, 0.82, -1.75);
    const lanternCap = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.08, 8), brassMat);
    lanternCap.position.set(0.4, 0.74, -1.75);
    const lanternGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.06, 0.13, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.82, 0.56) }),
    );
    lanternGlass.position.set(0.4, 0.64, -1.75);
    const lanternBase = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.04, 8), brassMat);
    lanternBase.position.set(0.4, 0.56, -1.75);
    g.add(crookPost, crookArm, lanternCap, lanternGlass, lanternBase);

    const light = new THREE.PointLight(0xffb56b, 7.5, 10.0, 1.0);
    light.position.set(0.36, 0.68, -1.68);
    g.add(light);
    this.lanternLight = light;

    // Soft cool sea-sky rim light inside boat so wood grain & Martin's coat remain crisp
    const skyFill = new THREE.PointLight(0xcdd6e0, 2.6, 8.0, 1.0);
    skyFill.position.set(0, 1.45, -1.1);
    g.add(skyFill);

    g.rotation.y = this.lookYaw;
    this.scene.add(g);
    this.boatGroup = g;
  }

  public start(player: PlayerController, island: Island, scene: THREE.Scene): void {
    this.player = player;
    this.island = island;
    this.scene = scene;
    this.lineIdx = 0;
    this.t = 0;
    this.started = true;
    this.done = false;
    this.headYawOffset = 0;
    this.headPitchOffset = 0;
    this.lastFadeEmitted = 1;

    const dockTip = island.walkPoints()[0];
    const seaDir = island.seaward();
    // Positive +seaDir puts the boat 24m out at sea approaching the dock tip
    this.startPos.copy(dockTip).addScaledVector(seaDir, 24.0);
    this.startPos.y = SEA_Y;
    this.endPos.copy(dockTip).addScaledVector(seaDir, 2.4);
    this.endPos.y = SEA_Y;
    this.boatPos.copy(this.startPos);

    this.lookYaw = island.spawnYaw();
    this.player.physicsEnabled = false;
    this.player.position.set(this.boatPos.x, SEA_Y - 0.36, this.boatPos.z);
    this.player.yaw = this.lookYaw;
    this.player.setPitch(BASE_PITCH);
    this.buildBoatMesh();

    // Start in black, then gradually reveal in update() over ~4 seconds
    this.onFade(1, true);
    this.showLine();
  }

  public lookBy(dYaw: number, dPitch: number): void {
    if (!this.started || this.done) return;
    this.headYawOffset = clamp(this.headYawOffset - dYaw, -MAX_LOOK_YAW, MAX_LOOK_YAW);
    this.headPitchOffset = clamp(this.headPitchOffset - dPitch, MIN_LOOK_PITCH, MAX_LOOK_PITCH);
  }

  private showLine(): void {
    if (this.disposed || this.done) return;
    if (this.lineIdx >= BOAT_LINES.length) {
      this.finish();
      return;
    }
    const line = BOAT_LINES[this.lineIdx];
    this.isSpeaking = true;
    this.onSubtitle({ speaker: 'Martin', text: line.text });

    let advanced = false;
    const advance = () => {
      if (advanced || this.disposed || this.done) return;
      advanced = true;
      this.isSpeaking = false;
      if (this.fallbackTimer !== null) {
        window.clearTimeout(this.fallbackTimer);
        this.fallbackTimer = null;
      }
      this.onSubtitle(null);
      this.lineIdx++;
      this.nextLineTimer = window.setTimeout(() => this.showLine(), 420);
    };

    if (AudioEngine.muted) {
      this.fallbackTimer = window.setTimeout(advance, 4400);
    } else {
      void AudioEngine.play(line.audio, -2.0, advance).then((snd) => {
        this.currentSound = snd;
      });
      this.fallbackTimer = window.setTimeout(advance, 9500);
    }
  }

  public skip(): void {
    if (this.done) return;
    this.currentSound?.stop();
    if (this.fallbackTimer !== null) {
      window.clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    if (this.nextLineTimer !== null) {
      window.clearTimeout(this.nextLineTimer);
      this.nextLineTimer = null;
    }
    this.finish();
  }

  private cleanupBoatMesh(): void {
    if (!this.boatGroup) return;
    this.boatGroup.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.geometry.dispose();
        if (Array.isArray(m.material)) m.material.forEach((mt) => mt.dispose());
        else m.material.dispose();
      }
    });
    this.boatGroup.removeFromParent();
    this.boatGroup = null;
    this.martinGroup = null;
    this.martinHead = null;
    this.martinRightArm = null;
    this.lanternLight = null;
  }

  private finish(): void {
    if (this.done || this.disposed) return;
    this.done = true;
    this.isSpeaking = false;
    this.onSubtitle(null);
    this.onFade(1, false);
    this.cleanupBoatMesh();
    this.player.position.copy(this.island.spawnPoint());
    this.player.yaw = this.island.spawnYaw();
    this.player.setPitch(0);
    this.player.roll = 0;
    this.player.velocity.set(0, 0, 0);
    this.player.physicsEnabled = true;
    this.onComplete();
    window.setTimeout(() => {
      if (!this.disposed) this.onFade(0, false);
    }, 260);
  }

  public update(delta: number): void {
    if (!this.started || this.done) return;
    this.t += delta;

    // Smooth 4.2-second gradual fade-in from blackness onto the stormy boat
    if (this.lastFadeEmitted > 0) {
      let targetFade = 1.0;
      if (this.t > 0.45) {
        const k = clamp((this.t - 0.45) / 3.8, 0, 1);
        targetFade = Math.pow(1 - k, 1.6);
      }
      this.lastFadeEmitted = targetFade;
      this.onFade(targetFade, true);
    }

    const progress = Math.min(1, this.t / 28.0);
    const ease = 1 - Math.pow(1 - progress, 1.85);
    this.boatPos.lerpVectors(this.startPos, this.endPos, ease);

    const swayX = Math.sin(this.t * 0.65) * 0.12;
    const heaveY = Math.sin(this.t * 1.15) * 0.1;
    const swayZ = Math.cos(this.t * 0.5) * 0.08;
    const roll = Math.sin(this.t * 0.85) * 0.036;
    const pitchWave = Math.cos(this.t * 1.05) * 0.024;

    const bx = this.boatPos.x + swayX;
    const by = SEA_Y + 0.34 + heaveY;
    const bz = this.boatPos.z + swayZ;

    // Seated player inside stern of boat (head = SEA_Y + 1.48) with narrow look cone
    this.player.position.set(bx, by - 0.46, bz);
    this.player.yaw = this.lookYaw + this.headYawOffset + Math.sin(this.t * 0.35) * 0.02;
    this.player.setPitch(BASE_PITCH + this.headPitchOffset + pitchWave * 0.4);
    this.player.roll = roll * 0.85;
    this.player.syncCamera();

    if (this.boatGroup) {
      this.boatGroup.position.set(bx, by, bz);
      this.boatGroup.rotation.order = 'YXZ';
      this.boatGroup.rotation.y = this.lookYaw;
      this.boatGroup.rotation.z = roll * 1.25;
      this.boatGroup.rotation.x = pitchWave;

      if (this.martinGroup && this.martinHead && this.martinRightArm) {
        const talk = this.isSpeaking ? 1 : 0;
        this.martinGroup.rotation.z = -roll * 0.35;
        this.martinHead.rotation.x = talk * Math.sin(this.t * 4.4) * 0.08 + Math.sin(this.t * 1.2) * 0.03;
        this.martinHead.rotation.y = talk * Math.sin(this.t * 1.9) * 0.14;
        this.martinRightArm.rotation.x = talk * (0.18 + Math.sin(this.t * 3.1) * 0.14);
      }

      if (this.lanternLight) {
        this.lanternLight.intensity = 7.5 + Math.sin(this.t * 9.0) * 0.45;
      }
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.currentSound?.stop();
    if (this.fallbackTimer !== null) window.clearTimeout(this.fallbackTimer);
    if (this.nextLineTimer !== null) window.clearTimeout(this.nextLineTimer);
    this.cleanupBoatMesh();
  }
}
