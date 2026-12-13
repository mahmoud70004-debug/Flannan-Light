import * as THREE from 'three';

export interface WindState {
  direction: THREE.Vector3; // Normalized horizontal wind direction
  speed: number;            // Current instantaneous wind speed (m/s)
  gustFactor: number;       // Current gust multiplier (1.0 to ~2.5)
  soundVolume: number;      // Wind noise envelope
}

/**
 * Physical 2-axis damped pendulum solver for hanging objects (lanterns, chains, hooks).
 */
export class HangingPendulum {
  public angleX = 0;
  public angleZ = 0;
  public velX = 0;
  public velZ = 0;
  public length: number;
  public damping: number;
  public windCoupling: number;

  constructor(length = 1.2, damping = 1.6, windCoupling = 0.08) {
    this.length = Math.max(0.2, length);
    this.damping = damping;
    this.windCoupling = windCoupling;
  }

  public update(delta: number, windForceX: number, windForceZ: number, impulseX = 0, impulseZ = 0): void {
    const dt = Math.min(delta, 0.05);
    // Natural angular frequency squared: g / L
    const g = 9.81;
    const omega2 = g / this.length;

    // Restoring torque + damping + aerodynamic drag / wind push + external impulse
    const accX = -omega2 * Math.sin(this.angleX) - this.damping * this.velX + windForceX * this.windCoupling + impulseX;
    const accZ = -omega2 * Math.sin(this.angleZ) - this.damping * this.velZ + windForceZ * this.windCoupling + impulseZ;

    this.velX += accX * dt;
    this.velZ += accZ * dt;

    // Hard velocity clamp to prevent instability on frame drops
    this.velX = THREE.MathUtils.clamp(this.velX, -8.0, 8.0);
    this.velZ = THREE.MathUtils.clamp(this.velZ, -8.0, 8.0);

    this.angleX += this.velX * dt;
    this.angleZ += this.velZ * dt;

    // Maximum physically plausible swing angle (~60 deg)
    const maxAngle = 1.05;
    this.angleX = THREE.MathUtils.clamp(this.angleX, -maxAngle, maxAngle);
    this.angleZ = THREE.MathUtils.clamp(this.angleZ, -maxAngle, maxAngle);
  }

  public getQuat(): THREE.Quaternion {
    const q = new THREE.Quaternion();
    const e = new THREE.Euler(this.angleX, 0, this.angleZ, 'YXZ');
    q.setFromEuler(e);
    return q;
  }
}

/**
 * Island wind simulation model.
 * Generates realistic Atlantic maritime gale winds with swell gusts and micro-turbulences.
 */
export class WindController {
  private baseDir = new THREE.Vector3(0.78, 0, 0.62).normalize(); // Blowing from seaward/Atlantic towards lighthouse
  private baseSpeed = 12.0; // m/s
  private gustT = 0;
  public current: WindState = {
    direction: new THREE.Vector3(0.78, 0, 0.62).normalize(),
    speed: 12.0,
    gustFactor: 1.0,
    soundVolume: 0.5,
  };

  public setAtmospherePreset(preset: 'day' | 'dusk' | 'night'): void {
    if (preset === 'day') {
      this.baseSpeed = 11.5;
    } else if (preset === 'dusk') {
      this.baseSpeed = 16.0;
    } else {
      this.baseSpeed = 22.0;
    }
  }

  public update(delta: number): WindState {
    this.gustT += delta;

    // Multi-octave harmonic gusts
    const g1 = Math.sin(this.gustT * 0.42);
    const g2 = Math.sin(this.gustT * 1.15 + 1.2) * 0.5;
    const g3 = Math.sin(this.gustT * 2.85 + 2.7) * 0.25;
    const turbulence = Math.sin(this.gustT * 6.5) * 0.12;

    const rawGust = (g1 + g2 + g3 + turbulence) * 0.5 + 0.5; // normalized 0..1
    const gustFactor = 0.75 + Math.pow(Math.max(0, rawGust), 1.6) * 1.4; // 0.75 to ~2.15

    // Slight wind veer during gusts
    const veerAngle = Math.sin(this.gustT * 0.3) * 0.18;
    this.current.direction.copy(this.baseDir).applyAxisAngle(new THREE.Vector3(0, 1, 0), veerAngle);

    this.current.speed = this.baseSpeed * gustFactor;
    this.current.gustFactor = gustFactor;
    this.current.soundVolume = THREE.MathUtils.clamp((this.current.speed - 6.0) / 20.0, 0.1, 1.0);

    return this.current;
  }
}
