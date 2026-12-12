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
    sky_top: new THREE.Color(0.4, 0.4, 0.4),
    sky_horizon: new THREE.Color(0.62, 0.62, 0.62),
    cloud_bright: 0.8,
    cloud_dark: 0.44,
    cloud_cover: 0.72,
    sky_glow: 0.0,
    fog: new THREE.Color(0.62, 0.62, 0.62),
    fog_density: 0.022,
    fog_sky: 0.35,
    rain: 0.25,
    ambient: new THREE.Color(0.42, 0.42, 0.44),
    light_dir: new THREE.Vector3(0.55, 0.72, 0.42).normalize(),
    light_energy: 1.45,
    vignette: 0.18,
    night: false,
    beam: false,
    porch: false,
    sea_base: 0.24,
    sea_glint: 0.22,
  },
  dusk: {
    sky: true,
    sky_top: new THREE.Color(0.1, 0.1, 0.1),
    sky_horizon: new THREE.Color(0.36, 0.36, 0.36),
    cloud_bright: 0.42,
    cloud_dark: 0.12,
    cloud_cover: 0.7,
    sky_glow: 0.5,
    fog: new THREE.Color(0.3, 0.3, 0.3),
    fog_density: 0.018,
    fog_sky: 0.4,
    rain: 0.4,
    ambient: new THREE.Color(0.28, 0.28, 0.3),
    light_dir: new THREE.Vector3(0.48, 0.36, -0.8).normalize(),
    light_energy: 0.9,
    vignette: 0.35,
    night: false,
    beam: true,
    porch: true,
    sea_base: 0.16,
    sea_glint: 0.35,
  },
  night: {
    sky: true,
    sky_top: new THREE.Color(0.02, 0.02, 0.02),
    sky_horizon: new THREE.Color(0.05, 0.05, 0.05),
    cloud_bright: 0.2,
    cloud_dark: 0.03,
    cloud_cover: 0.75,
    sky_glow: 1.0,
    fog: new THREE.Color(0.05, 0.05, 0.05),
    fog_density: 0.016,
    fog_sky: 0.2,
    rain: 0.7,
    ambient: new THREE.Color(0.14, 0.14, 0.15),
    light_dir: new THREE.Vector3(-0.7, 0.5, -0.2).normalize(),
    light_energy: 0.35,
    vignette: 0.55,
    night: true,
    beam: true,
    porch: true,
    sea_base: 0.1,
    sea_glint: 0.45,
  },
};
