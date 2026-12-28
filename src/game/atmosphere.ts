import * as THREE from 'three';

/**
 * day   - pale, white and close. Most of the game happens here.
 * dusk  - "the light going": never a sunset, only the white turning to slate.
 * night - what he wakes into.
 */
export type TimePresetName = 'day' | 'dusk' | 'night';

export interface AtmospherePreset {
  sky: boolean;
  sky_top: THREE.Color;
  sky_horizon: THREE.Color;
  cloud_bright: number;
  cloud_dark: number;
  cloud_cover: number;
  sky_glow: number;
  fog: THREE.Color;
  fog_density: number;
  fog_sky: number;
  rain: number;
  ambient: THREE.Color;
  light_dir: THREE.Vector3;
  light_energy: number;
  hemi: number;
  ambient_energy: number;
  /** Daylight through the windows. */
  windows: number;
  vignette: number;
  /** 0 = noon, 1 = midnight. */
  darkness: number;
  sea_base: number;
  sea_glint: number;
}

export const ATMOSPHERE_NAMES: TimePresetName[] = ['day', 'dusk', 'night'];

export const ATMOSPHERE_PRESETS: Record<TimePresetName, AtmospherePreset> = {
  day: {
    sky: true,
    sky_top: new THREE.Color(0.3, 0.32, 0.35),
    sky_horizon: new THREE.Color(0.58, 0.6, 0.63),
    cloud_bright: 0.8,
    cloud_dark: 0.34,
    cloud_cover: 0.88,
    sky_glow: 0.6,
    fog: new THREE.Color(0.58, 0.6, 0.63),
    fog_density: 0.047,
    fog_sky: 0.74,
    rain: 0.3,
    ambient: new THREE.Color(0.24, 0.25, 0.27),
    light_dir: new THREE.Vector3(-0.36, 0.64, -0.68).normalize(),
    light_energy: 4.6,
    hemi: 0.72,
    ambient_energy: 0.23,
    windows: 1.0,
    vignette: 0.28,
    darkness: 0,
    sea_base: 0.16,
    sea_glint: 0.24,
  },
  dusk: {
    sky: true,
    sky_top: new THREE.Color(0.055, 0.062, 0.075),
    sky_horizon: new THREE.Color(0.17, 0.185, 0.21),
    cloud_bright: 0.34,
    cloud_dark: 0.07,
    cloud_cover: 0.82,
    sky_glow: 0.72,
    fog: new THREE.Color(0.17, 0.185, 0.21),
    fog_density: 0.042,
    fog_sky: 0.68,
    rain: 0.42,
    ambient: new THREE.Color(0.13, 0.14, 0.17),
    light_dir: new THREE.Vector3(-0.45, 0.34, -0.82).normalize(),
    light_energy: 1.5,
    hemi: 0.38,
    ambient_energy: 0.15,
    windows: 0.34,
    vignette: 0.42,
    darkness: 0.7,
    sea_base: 0.08,
    sea_glint: 0.34,
  },
  night: {
    sky: true,
    sky_top: new THREE.Color(0.012, 0.013, 0.018),
    sky_horizon: new THREE.Color(0.045, 0.049, 0.06),
    cloud_bright: 0.18,
    cloud_dark: 0.02,
    cloud_cover: 0.8,
    sky_glow: 0.8,
    fog: new THREE.Color(0.045, 0.049, 0.06),
    fog_density: 0.036,
    fog_sky: 0.5,
    rain: 0.55,
    ambient: new THREE.Color(0.08, 0.088, 0.11),
    light_dir: new THREE.Vector3(-0.7, 0.5, -0.2).normalize(),
    light_energy: 0.42,
    hemi: 0.17,
    ambient_energy: 0.08,
    windows: 0.07,
    vignette: 0.55,
    darkness: 1,
    sea_base: 0.05,
    sea_glint: 0.45,
  },
};

/** Writes the blend of a and b into out. */
export function mixAtmosphere(a: AtmospherePreset, b: AtmospherePreset, t: number, out: AtmospherePreset): AtmospherePreset {
  const target = out as unknown as Record<string, unknown>;
  for (const key of Object.keys(a) as Array<keyof AtmospherePreset>) {
    const va = a[key];
    const vb = b[key];
    if (typeof va === 'number') target[key] = va + ((vb as number) - va) * t;
    else if (va instanceof THREE.Color) (target[key] as THREE.Color).lerpColors(va, vb as THREE.Color, t);
    else if (va instanceof THREE.Vector3)
      (target[key] as THREE.Vector3).lerpVectors(va, vb as THREE.Vector3, t).normalize();
  }
  return out;
}

export function cloneAtmosphere(p: AtmospherePreset): AtmospherePreset {
  const out = { ...p } as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(p)) if (v instanceof THREE.Color || v instanceof THREE.Vector3) out[k] = v.clone();
  return out as unknown as AtmospherePreset;
}
