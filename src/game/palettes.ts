import * as THREE from 'three';

export interface PalettePreset {
  name: string;
  colors: string[];
}

export const MAX_TONES = 6;

export const PALETTE_PRESETS: PalettePreset[] = [
  { name: 'ASH', colors: ['#050505', '#454545', '#9a9a9a', '#ececec'] },
  { name: 'SILVER', colors: ['#050607', '#3d4348', '#959ca1', '#e6e9ea'] },
  { name: 'COLD', colors: ['#04070b', '#1d3040', '#5f8097', '#d8e6ee'] },
  { name: 'REFERENCE', colors: ['#0a0506', '#2b1514', '#6b3d37', '#b9806f', '#e8c9b0'] },
  { name: 'WARM', colors: ['#0b0705', '#4a2c1f', '#a06a48', '#f0d9b5'] },
  { name: '1-BIT', colors: ['#000000', '#f2f2f2'] },
];

export function paletteCount(): number {
  return PALETTE_PRESETS.length;
}

export function paletteName(index: number): string {
  return PALETTE_PRESETS[((index % PALETTE_PRESETS.length) + PALETTE_PRESETS.length) % PALETTE_PRESETS.length].name;
}

export function paletteColors(index: number): string[] {
  return PALETTE_PRESETS[((index % PALETTE_PRESETS.length) + PALETTE_PRESETS.length) % PALETTE_PRESETS.length].colors;
}

const _tmpColor = new THREE.Color();

export function applyPaletteUniforms(uniforms: Record<string, THREE.IUniform>, index: number): void {
  const cols = paletteColors(index);
  uniforms.levels.value = cols.length;
  for (let i = 0; i < MAX_TONES; i++) {
    const hex = cols[Math.min(i, cols.length - 1)];
    _tmpColor.set(hex).getRGB(_tmpColor, THREE.SRGBColorSpace);
    (uniforms[`c${i}`].value as THREE.Vector3).set(_tmpColor.r, _tmpColor.g, _tmpColor.b);
  }
}
