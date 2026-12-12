import * as THREE from 'three';
import { AudioEngine, type PlayingSound } from './audio';
import type { SubtitleCue } from './interactables';
import type { Island } from './island';
import type { PlayerController } from './player';

export const BOAT_LINES = [
  { audio: 'voice_boat_1', text: "There you are. Hold on... the crossing's rough." },
  { audio: 'voice_boat_2', text: "I'm Martin. That's your island... the light's yours from dusk." },
  { audio: 'voice_boat_3', text: "Keep this. It's your record... everything you need is on it. Listen to it well." },
  { audio: 'voice_boat_4', text: "Up the stair. I'll be back in three days... if the sea allows." },
  { audio: 'voice_boat_5', text: 'Welcome to your light, keeper.' },
];

export class BoatOpening {
  public done = false;
  private started = false;
  private lineIdx = 0;
  private t = 0;
  private startPos = new THREE.Vector3();
  private endPos = new THREE.Vector3();
  private boatPos = new THREE.Vector3();
  private lookYaw = 0;
  private currentSound: PlayingSound | null = null;
  private fallbackTimer: number | null = null;
  private fadeTimer: number | null = null;
  private disposed = false;

  private boatGroup: THREE.Group | null = null;
  private lanternLight: THREE.PointLight | null = null;

  private player!: PlayerController;
  private island!: Island;
  private scene!: THREE.Scene;
  private onSubtitle: (cue: SubtitleCue | null) => void;
  private onFade: (opacity: number) => void;
  private onComplete: () => void;

  constructor(
    onSubtitle: (cue: SubtitleCue | null) => void,
    onFade: (opacity: number) => void,
    onComplete: () => void,
  ) {
    this.onSubtitle = onSubtitle;
    this.onFade = onFade;
    this.onComplete = onComplete;
  }

  private buildBoatMesh(): void {
    if (this.boatGroup) return;
    const g = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.24, 0.23, 0.22), roughness: 0.9 });
    const dark = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.11, 0.11, 0.11), roughness: 0.95 });
    const coat = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.08, 0.08, 0.09), roughness: 0.85 });
    const brass = new THREE.MeshStandardMaterial({ color: new THREE.Color(0.65, 0.6, 0.52), roughness: 0.4, metalness: 0.6 });

    // Timber hull bottom, bow stem, side gunwales, and thwarts oriented along local -Z forward
    const hull = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.18, 3.8), dark);
    hull.position.set(0, -0.78, -0.55);
    g.add(hull);

    for (const sx of [-0.72, 0.72]) {
      const gunwale = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.46, 3.6), wood);
      gunwale.position.set(sx, -0.52, -0.5);
      gunwale.rotation.z = sx > 0 ? -0.14 : 0.14;
      g.add(gunwale);
    }

    const bow = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.58, 0.85), wood);
    bow.position.set(0, -0.45, -2.55);
    bow.rotation.x = 0.35;
    g.add(bow);

    for (const tz of [-1.45, -0.45, 0.55]) {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.06, 0.28), wood);
      bench.position.set(0, -0.48, tz);
      g.add(bench);
    }

    // Martin's oilskin silhouette standing near the bow holding a warm boat lantern
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.24, 0.85, 8), coat);
    torso.position.set(-0.28, -0.15, -1.65);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), coat);
    head.position.set(-0.28, 0.38, -1.65);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.04, 10), coat);
    brim.position.set(-0.28, 0.43, -1.65);
    g.add(torso, head, brim);

    // Bow lantern
    const lanternFrame = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.15, 8), brass);
    lanternFrame.position.set(0.32, -0.05, -2.15);
    const lanternGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.045, 0.1, 8),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.72, 0.38) }),
    );
    lanternGlass.position.set(0.32, -0.05, -2.15);
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.48, 0.05), dark);
    post.position.set(0.32, -0.28, -2.15);
    g.add(lanternFrame, lanternGlass, post);

    const light = new THREE.PointLight(0xffa44d, 2.8, 5.5, 1.5);
    light.position.set(0.32, 0.0, -2.15);
    g.add(light);
    this.lanternLight = light;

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

    const dockTip = island.walkPoints()[0];
    const seaDir = island.seaward();
    this.startPos
      .copy(dockTip)
      .addScaledVector(seaDir, -10.5)
      .add(new THREE.Vector3(0, 1.05, 0));
    this.endPos
      .copy(dockTip)
      .addScaledVector(seaDir, -3.8)
      .add(new THREE.Vector3(0, 0.98, 0));
    this.boatPos.copy(this.startPos);

    this.lookYaw = island.spawnYaw();
    this.player.physicsEnabled = false;
    this.player.position.copy(this.boatPos);
    this.player.yaw = this.lookYaw;
    this.player.setPitch(0.07);
    this.buildBoatMesh();

    // Start black, then fade cleanly INTO the stormy boat approach!
    this.onFade(1);
    this.fadeTimer = window.setTimeout(() => {
      if (!this.disposed && !this.done) {
        this.onFade(0);
      }
    }, 240);

    this.showLine();
  }

  private showLine(): void {
    if (this.disposed || this.done) return;
    if (this.lineIdx >= BOAT_LINES.length) {
      this.finish();
      return;
    }
    const line = BOAT_LINES[this.lineIdx];
    this.onSubtitle({ speaker: 'Martin', text: line.text });

    let advanced = false;
    const advance = () => {
      if (advanced || this.disposed || this.done) return;
      advanced = true;
      if (this.fallbackTimer !== null) {
        window.clearTimeout(this.fallbackTimer);
        this.fallbackTimer = null;
      }
      this.onSubtitle(null);
      this.lineIdx++;
      window.setTimeout(() => this.showLine(), 350);
    };

    if (AudioEngine.muted) {
      this.fallbackTimer = window.setTimeout(advance, 4200);
    } else {
      void AudioEngine.play(line.audio, -2.0, advance).then((snd) => {
        this.currentSound = snd;
      });
      this.fallbackTimer = window.setTimeout(advance, 9000);
    }
  }

  public skip(): void {
    if (this.done) return;
    this.currentSound?.stop();
    if (this.fallbackTimer !== null) {
      window.clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
    if (this.fadeTimer !== null) {
      window.clearTimeout(this.fadeTimer);
      this.fadeTimer = null;
    }
    this.finish();
  }

  private cleanupBoatMesh(): void {
    if (!this.boatGroup) return;
    this.boatGroup.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const m = o as THREE.Mesh;
        m.geometry.dispose();
      }
    });
    this.boatGroup.removeFromParent();
    this.boatGroup = null;
    this.lanternLight = null;
  }

  private finish(): void {
    if (this.done || this.disposed) return;
    this.done = true;
    this.onSubtitle(null);
    this.onFade(1);
    this.cleanupBoatMesh();
    this.player.position.copy(this.island.spawnPoint());
    this.player.yaw = this.island.spawnYaw();
    this.player.setPitch(0);
    this.player.roll = 0;
    this.player.velocity.set(0, 0, 0);
    this.player.physicsEnabled = true;
    this.onComplete();
    window.setTimeout(() => {
      if (!this.disposed) this.onFade(0);
    }, 220);
  }

  public update(delta: number): void {
    if (!this.started || this.done) return;
    this.t += delta;
    const progress = Math.min(1, this.t / 24.0);
    const ease = 1 - Math.pow(1 - progress, 2);
    this.boatPos.lerpVectors(this.startPos, this.endPos, ease);

    const swayX = Math.sin(this.t * 0.65) * 0.14;
    const heaveY = Math.sin(this.t * 1.15) * 0.08;
    const swayZ = Math.cos(this.t * 0.5) * 0.1;
    const roll = Math.sin(this.t * 0.85) * 0.032;

    this.player.position.set(this.boatPos.x + swayX, this.boatPos.y + heaveY, this.boatPos.z + swayZ);
    this.player.yaw = this.lookYaw + Math.sin(this.t * 0.35) * 0.035;
    this.player.roll = roll;
    this.player.syncCamera();

    if (this.boatGroup) {
      this.boatGroup.position.set(this.player.position.x, this.player.position.y + 0.65, this.player.position.z);
      this.boatGroup.rotation.order = 'YXZ';
      this.boatGroup.rotation.y = this.lookYaw;
      this.boatGroup.rotation.z = roll * 1.4;
      this.boatGroup.rotation.x = Math.cos(this.t * 1.05) * 0.025;
      if (this.lanternLight) {
        this.lanternLight.intensity = 2.8 + Math.sin(this.t * 9.0) * 0.2;
      }
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.currentSound?.stop();
    if (this.fallbackTimer !== null) window.clearTimeout(this.fallbackTimer);
    if (this.fadeTimer !== null) window.clearTimeout(this.fadeTimer);
    this.cleanupBoatMesh();
  }
}
