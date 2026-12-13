import * as THREE from 'three';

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
  vignette: number;
  night: boolean;
  beam: boolean;
  porch: boolean;
  sea_base: number;
  sea_glint: number;
}

export const ATMOSPHERE_NAMES: TimePresetName[] = ['day', 'dusk', 'night'];

export const ATMOSPHERE_PRESETS: Record<TimePresetName, AtmospherePreset> = {
  day: {
    sky: true,
    sky_top: new THREE.Color(0.13, 0.14, 0.16),
    sky_horizon: new THREE.Color(0.42, 0.44, 0.47),
    cloud_bright: 0.72,
    cloud_dark: 0.15,
    cloud_cover: 0.82,
    sky_glow: 0.65,
    fog: new THREE.Color(0.43, 0.45, 0.48),
    fog_density: 0.046,
    fog_sky: 0.62,
    rain: 0.30,
    ambient: new THREE.Color(0.24, 0.25, 0.27),
    light_dir: new THREE.Vector3(-0.36, 0.64, -0.68).normalize(),
    light_energy: 2.15,
    vignette: 0.30,
    night: false,
    beam: false,
    porch: false,
    sea_base: 0.12,
    sea_glint: 0.24,
  },
  dusk: {
    sky: true,
    sky_top: new THREE.Color(0.08, 0.09, 0.10),
    sky_horizon: new THREE.Color(0.28, 0.30, 0.33),
    cloud_bright: 0.46,
    cloud_dark: 0.10,
    cloud_cover: 0.80,
    sky_glow: 0.72,
    fog: new THREE.Color(0.28, 0.29, 0.32),
    fog_density: 0.044,
    fog_sky: 0.68,
    rain: 0.42,
    ambient: new THREE.Color(0.14, 0.15, 0.17),
    light_dir: new THREE.Vector3(-0.45, 0.34, -0.82).normalize(),
    light_energy: 1.25,
    vignette: 0.42,
    night: false,
    beam: true,
    porch: true,
    sea_base: 0.09,
    sea_glint: 0.34,
  },
  night: {
    sky: true,
    sky_top: new THREE.Color(0.02, 0.02, 0.025),
    sky_horizon: new THREE.Color(0.065, 0.068, 0.075),
    cloud_bright: 0.22,
    cloud_dark: 0.03,
    cloud_cover: 0.78,
    sky_glow: 1.0,
    fog: new THREE.Color(0.065, 0.068, 0.075),
    fog_density: 0.034,
    fog_sky: 0.46,
    rain: 0.7,
    ambient: new THREE.Color(0.09, 0.095, 0.11),
    light_dir: new THREE.Vector3(-0.7, 0.5, -0.2).normalize(),
    light_energy: 0.48,
    vignette: 0.55,
    night: true,
    beam: true,
    porch: true,
    sea_base: 0.07,
    sea_glint: 0.45,
  },
};
