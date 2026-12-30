import * as THREE from 'three';

/**
 * day   - pale, white and close. Most of the game happens here.
 * afternoon - the same day with the white gone out of it.
 * dusk  - "the light going": never a sunset, only the white turning to slate.
 * night - moonlight between clouds. Dark indoors, but out of doors a man can see where he puts his feet.
 */
export type TimePresetName = 'day' | 'afternoon' | 'dusk' | 'night';

/** Out over the sea on the side of the gallery door, so that it lights the front of the tower and the way up from the landing. */
export const MOON_DIR = new THREE.Vector3(0.52, 0.38, 0.77).normalize();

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
  /** 1 = the moon is up. */
  moon: number;
}

export const ATMOSPHERE_NAMES: TimePresetName[] = ['day', 'afternoon', 'dusk', 'night'];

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
    moon: 0,
  },
  afternoon: {
    sky: true,
    sky_top: new THREE.Color(0.2, 0.215, 0.24),
    sky_horizon: new THREE.Color(0.43, 0.45, 0.48),
    cloud_bright: 0.62,
    cloud_dark: 0.2,
    cloud_cover: 0.86,
    sky_glow: 0.66,
    fog: new THREE.Color(0.42, 0.44, 0.47),
    fog_density: 0.03,
    fog_sky: 0.6,
    rain: 0.34,
    ambient: new THREE.Color(0.2, 0.21, 0.235),
    light_dir: new THREE.Vector3(-0.42, 0.46, -0.78).normalize(),
    light_energy: 3.2,
    hemi: 0.56,
    ambient_energy: 0.2,
    windows: 0.72,
    vignette: 0.34,
    darkness: 0.28,
    sea_base: 0.125,
    sea_glint: 0.3,
    moon: 0,
  },
  dusk: {
    sky: true,
    sky_top: new THREE.Color(0.055, 0.062, 0.075),
    sky_horizon: new THREE.Color(0.25, 0.27, 0.305),
    cloud_bright: 0.42,
    cloud_dark: 0.07,
    cloud_cover: 0.82,
    sky_glow: 0.72,
    fog: new THREE.Color(0.21, 0.228, 0.26),
    fog_density: 0.02,
    fog_sky: 0.5,
    rain: 0.42,
    ambient: new THREE.Color(0.13, 0.14, 0.17),
    light_dir: new THREE.Vector3(-0.45, 0.34, -0.82).normalize(),
    light_energy: 1.9,
    hemi: 0.72,
    ambient_energy: 0.3,
    windows: 0.34,
    vignette: 0.42,
    darkness: 0.7,
    sea_base: 0.1,
    sea_glint: 0.34,
    moon: 0,
  },
  night: {
    sky: true,
    sky_top: new THREE.Color(0.075, 0.085, 0.108),
    sky_horizon: new THREE.Color(0.2, 0.218, 0.255),
    cloud_bright: 0.4,
    cloud_dark: 0.075,
    cloud_cover: 0.62,
    sky_glow: 0.8,
    fog: new THREE.Color(0.165, 0.18, 0.212),
    fog_density: 0.013,
    fog_sky: 0.3,
    rain: 0.4,
    ambient: new THREE.Color(0.16, 0.175, 0.21),
    light_dir: MOON_DIR.clone(),
    light_energy: 3.3,
    hemi: 1.0,
    ambient_energy: 0.5,
    windows: 0.6,
    vignette: 0.36,
    darkness: 1,
    sea_base: 0.1,
    sea_glint: 0.3,
    moon: 1,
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
  // Between the last of the sun and the moon nothing throws a shadow, or they would be seen to swing across the ground
  if (a.moon !== b.moon) {
    const between = THREE.MathUtils.smoothstep(Math.abs(2 * t - 1), 0.1, 0.8);
    out.light_energy *= between;
  }
  return out;
}

export function cloneAtmosphere(p: AtmospherePreset): AtmospherePreset {
  const out = { ...p } as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(p)) if (v instanceof THREE.Color || v instanceof THREE.Vector3) out[k] = v.clone();
  return out as unknown as AtmospherePreset;
}
