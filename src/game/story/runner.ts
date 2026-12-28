/**
 * Scenes are written as generators and run on game time, so pausing the game
 * pauses the story with it. Yield seconds to wait, or a test to wait for.
 */
export type Wait = number | (() => boolean);
export type Scene = Generator<Wait, void, void>;

interface Running {
  scene: Scene;
  wait: number;
  until: (() => boolean) | null;
  tag: string;
}

export class SceneRunner {
  private list: Running[] = [];

  /** Starts a scene. A tag names it, and starting another with the same tag replaces it. */
  public run(scene: Scene, tag = ''): void {
    if (tag) this.stop(tag);
    const r: Running = { scene, wait: 0, until: null, tag };
    this.list.push(r);
    this.advance(r);
  }

  public stop(tag: string): void {
    this.list = this.list.filter((r) => r.tag !== tag);
  }

  public isRunning(tag: string): boolean {
    return this.list.some((r) => r.tag === tag);
  }

  public clear(): void {
    this.list = [];
  }

  private advance(r: Running): void {
    const n = r.scene.next();
    if (n.done) {
      this.list = this.list.filter((x) => x !== r);
      return;
    }
    if (typeof n.value === 'number') {
      // Carry over the last frame's overshoot, never the debt of a long per-frame loop.
      r.wait = n.value > 0 ? n.value + Math.max(r.wait, -0.1) : 0;
      r.until = null;
    } else {
      r.wait = 0;
      r.until = n.value;
    }
  }

  public update(dt: number): void {
    for (const r of [...this.list]) {
      if (!this.list.includes(r)) continue; // stopped by an earlier scene this frame
      if (r.until) {
        if (r.until()) this.advance(r);
      } else {
        r.wait -= dt;
        if (r.wait <= 0) this.advance(r);
      }
    }
  }
}
