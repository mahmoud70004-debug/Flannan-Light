import { paletteCount } from './palettes';

export const RENDER_HEIGHTS = [240, 360, 480, 540] as const;
export type TouchMode = 'auto' | 'on' | 'off';

export interface GameSettings {
  look_sensitivity: number;
  palette: number;
  look_mode: number; // 0 = CRUNCH, 1 = PHOTO
  brightness: number;
  dither_amount: number;
  contrast: number;
  dither_cell: number; // 1 = fine, 2 = chunky, 3 = coarse
  render_height: number;
  show_debug: boolean;
  shadows: number; // 0 off, 1 standard, 2 full
  subtitles: boolean;
  muted: boolean;
  touch_controls: TouchMode;
  /** A small mark on the way to the next piece of work. */
  guide: boolean;
}

const STORAGE_KEY = 'flannan_light_settings_v6';

export const DEFAULT_SETTINGS: GameSettings = {
  look_sensitivity: 0.0045,
  palette: 2, // COLD
  look_mode: 1, // Photo Film
  brightness: 1.36,
  dither_amount: 0.9,
  contrast: 1.35,
  dither_cell: 1, // Fine
  render_height: 240,
  show_debug: false,
  shadows: 2, // Full
  subtitles: true,
  muted: false,
  touch_controls: 'auto',
  guide: true,
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function loadSettings(): GameSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    const rh = (RENDER_HEIGHTS as readonly number[]).includes(Number(parsed.render_height))
      ? Number(parsed.render_height)
      : DEFAULT_SETTINGS.render_height;
    const touch: TouchMode =
      parsed.touch_controls === 'on' || parsed.touch_controls === 'off' || parsed.touch_controls === 'auto'
        ? parsed.touch_controls
        : DEFAULT_SETTINGS.touch_controls;
    return {
      look_sensitivity: clamp(Number(parsed.look_sensitivity ?? DEFAULT_SETTINGS.look_sensitivity), 0.001, 0.012),
      palette: clamp(Math.round(Number(parsed.palette ?? DEFAULT_SETTINGS.palette)), 0, paletteCount() - 1),
      look_mode: clamp(Math.round(Number(parsed.look_mode ?? DEFAULT_SETTINGS.look_mode)), 0, 1),
      brightness: clamp(Number(parsed.brightness ?? DEFAULT_SETTINGS.brightness), 0.5, 2.5),
      dither_amount: clamp(Number(parsed.dither_amount ?? DEFAULT_SETTINGS.dither_amount), 0.0, 1.0),
      contrast: clamp(Number(parsed.contrast ?? DEFAULT_SETTINGS.contrast), 0.8, 2.0),
      dither_cell: clamp(Math.round(Number(parsed.dither_cell ?? DEFAULT_SETTINGS.dither_cell)), 1, 3),
      render_height: rh,
      show_debug: Boolean(parsed.show_debug ?? DEFAULT_SETTINGS.show_debug),
      shadows: clamp(Math.round(Number(parsed.shadows ?? DEFAULT_SETTINGS.shadows)), 0, 2),
      subtitles: Boolean(parsed.subtitles ?? DEFAULT_SETTINGS.subtitles),
      muted: Boolean(parsed.muted ?? DEFAULT_SETTINGS.muted),
      touch_controls: touch,
      guide: Boolean(parsed.guide ?? DEFAULT_SETTINGS.guide),
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: GameSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    // ignore storage errors
  }
}
