import React, { useState } from 'react';
import { paletteColors, paletteCount, paletteName } from '../game/palettes';
import { DEFAULT_SETTINGS, RENDER_HEIGHTS, type GameSettings, type TouchMode } from '../game/settings';
import {
  IconChevronLeft,
  IconChevronRight,
  IconClose,
  IconEye,
  IconRotate,
  IconSettings,
} from './Icons';

interface SettingsModalProps {
  settings: GameSettings;
  onUpdateSettings: (next: GameSettings) => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  settings,
  onUpdateSettings,
  onClose,
}) => {
  const [tab, setTab] = useState<'visual' | 'controls'>('visual');

  const stepPalette = (dir: number) => {
    const count = paletteCount();
    const next = ((settings.palette + dir) % count + count) % count;
    onUpdateSettings({ ...settings, palette: next });
  };

  const swatches = paletteColors(settings.palette);
  const shadowLabels = ['Off', 'Standard', 'Full'];
  const grainLabels = ['Fine', 'Chunky', 'Coarse'];
  const touchModes: Array<{ value: TouchMode; label: string }> = [
    { value: 'auto', label: 'Auto' },
    { value: 'on', label: 'On' },
    { value: 'off', label: 'Off' },
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-3 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[500px] max-h-[92%] overflow-y-auto bg-[#0c0e12] border border-white/25 p-4 sm:p-6 flex flex-col gap-4 sm:gap-5 text-[#dce4ec]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-white/15 pb-3">
          <div className="flex items-center gap-2.5">
            <IconSettings className="w-4 h-4 text-white/75" />
            <h2 className="font-old-english text-[24px] sm:text-[26px] leading-none tracking-wide text-white">Settings</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-3 border border-white/25 bg-black/50 hover:bg-white/10 text-[12px] font-mono-tabular tracking-wider inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <IconClose className="w-3.5 h-3.5" />
            <span>Close</span>
          </button>
        </div>

        {/* Segmented tab bar */}
        <div className="grid grid-cols-2 gap-1 p-1 bg-black/60 border border-white/15">
          <button
            type="button"
            onClick={() => setTab('visual')}
            className={`min-h-[38px] text-[12px] font-mono-tabular tracking-wide inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors cursor-pointer ${
              tab === 'visual' ? 'bg-white/15 border border-white/40 text-white font-medium' : 'text-white/65 hover:text-white'
            }`}
          >
            <IconEye className="w-3.5 h-3.5" />
            <span>Visual Look</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('controls')}
            className={`min-h-[38px] text-[12px] font-mono-tabular tracking-wide inline-flex items-center justify-center gap-2 whitespace-nowrap transition-colors cursor-pointer ${
              tab === 'controls' ? 'bg-white/15 border border-white/40 text-white font-medium' : 'text-white/65 hover:text-white'
            }`}
          >
            <IconSettings className="w-3.5 h-3.5" />
            <span>Controls &amp; Audio</span>
          </button>
        </div>

        {tab === 'visual' ? (
          <div className="flex flex-col gap-4">
            {/* Palette Selector */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-[13px] text-white/70">
                <span>Tone Palette</span>
                <span className="font-mono-tabular text-white">{paletteName(settings.palette)}</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => stepPalette(-1)}
                  className="w-[46px] min-h-[44px] bg-white/5 hover:bg-white/15 border border-white/15 flex items-center justify-center cursor-pointer shrink-0"
                  aria-label="Previous palette"
                >
                  <IconChevronLeft className="w-4 h-4" />
                </button>
                <div className="flex-1 flex h-[44px] border border-white/15 overflow-hidden">
                  {swatches.map((hex, idx) => (
                    <div key={`${hex}-${idx}`} style={{ backgroundColor: hex }} className="flex-1 h-full" />
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => stepPalette(1)}
                  className="w-[46px] min-h-[44px] bg-white/5 hover:bg-white/15 border border-white/15 flex items-center justify-center cursor-pointer shrink-0"
                  aria-label="Next palette"
                >
                  <IconChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Film Style */}
            <div className="flex flex-col gap-2">
              <span className="text-[13px] text-white/70">Rendering Style</span>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 1, label: 'Photo Film' },
                  { id: 0, label: 'Crunch Dither' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, look_mode: opt.id })}
                    className={`min-h-[42px] px-3 border text-[13px] whitespace-nowrap cursor-pointer transition-colors ${
                      settings.look_mode === opt.id
                        ? 'bg-white/15 border-white text-white font-medium'
                        : 'bg-white/5 border-white/15 text-white/65 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Resolution & Shadows */}
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => {
                  const idx = RENDER_HEIGHTS.indexOf(settings.render_height as (typeof RENDER_HEIGHTS)[number]);
                  const next = RENDER_HEIGHTS[(idx + 1) % RENDER_HEIGHTS.length];
                  onUpdateSettings({ ...settings, render_height: next });
                }}
                className="min-h-[44px] px-3 bg-white/5 hover:bg-white/15 border border-white/15 flex items-center justify-between text-[13px] cursor-pointer"
              >
                <span className="text-white/70">Resolution</span>
                <span className="font-mono-tabular text-white">{settings.render_height}p</span>
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, shadows: (settings.shadows + 1) % 3 })}
                className="min-h-[44px] px-3 bg-white/5 hover:bg-white/15 border border-white/15 flex items-center justify-between text-[13px] cursor-pointer"
              >
                <span className="text-white/70">Shadows</span>
                <span className="font-mono-tabular text-white">{shadowLabels[settings.shadows]}</span>
              </button>
            </div>

            {/* Sliders */}
            <label className="flex flex-col gap-1.5">
              <div className="flex justify-between text-[13px]">
                <span className="text-white/70">Brightness</span>
                <span className="font-mono-tabular text-white">{settings.brightness.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={2.5}
                step={0.02}
                value={settings.brightness}
                onChange={(e) => onUpdateSettings({ ...settings, brightness: parseFloat(e.target.value) })}
                className="w-full h-7 accent-white cursor-pointer"
              />
            </label>

            <label className="flex flex-col gap-1.5">
              <div className="flex justify-between text-[13px]">
                <span className="text-white/70">Contrast</span>
                <span className="font-mono-tabular text-white">{settings.contrast.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.8}
                max={2.0}
                step={0.01}
                value={settings.contrast}
                onChange={(e) => onUpdateSettings({ ...settings, contrast: parseFloat(e.target.value) })}
                className="w-full h-7 accent-white cursor-pointer"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <label className="flex flex-col gap-1.5">
                <div className="flex justify-between text-[13px]">
                  <span className="text-white/70">Dither</span>
                  <span className="font-mono-tabular text-white">{settings.dither_amount.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.0}
                  max={1.0}
                  step={0.01}
                  value={settings.dither_amount}
                  onChange={(e) => onUpdateSettings({ ...settings, dither_amount: parseFloat(e.target.value) })}
                  className="w-full h-7 accent-white cursor-pointer"
                />
              </label>

              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, dither_cell: (settings.dither_cell % 3) + 1 })}
                className="min-h-[42px] px-3 bg-white/5 hover:bg-white/15 border border-white/15 flex items-center justify-between text-[13px] cursor-pointer"
              >
                <span className="text-white/70">Grain</span>
                <span className="font-mono-tabular text-white">{grainLabels[settings.dither_cell - 1]}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <div className="flex justify-between text-[13px]">
                <span className="text-white/70">Look Sensitivity</span>
                <span className="font-mono-tabular text-white">{(settings.look_sensitivity * 1000).toFixed(1)}</span>
              </div>
              <input
                type="range"
                min={0.001}
                max={0.012}
                step={0.0001}
                value={settings.look_sensitivity}
                onChange={(e) => onUpdateSettings({ ...settings, look_sensitivity: parseFloat(e.target.value) })}
                className="w-full h-7 accent-white cursor-pointer"
              />
            </label>

            <div className="flex flex-col gap-2">
              <span className="text-[13px] text-white/70">On-Screen Touch Controls</span>
              <div className="grid grid-cols-3 gap-2">
                {touchModes.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => onUpdateSettings({ ...settings, touch_controls: m.value })}
                    className={`min-h-[42px] px-2 border text-[13px] whitespace-nowrap cursor-pointer ${
                      settings.touch_controls === m.value
                        ? 'bg-white/15 border-white text-white font-medium'
                        : 'bg-white/5 border-white/15 text-white/65 hover:text-white'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, subtitles: !settings.subtitles })}
                className="min-h-[44px] px-3 bg-white/5 hover:bg-white/15 border border-white/15 flex items-center justify-between text-[13px] cursor-pointer"
              >
                <span className="text-white/70">Subtitles</span>
                <span className="font-mono-tabular text-white">{settings.subtitles ? 'On' : 'Off'}</span>
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, guide: !settings.guide })}
                className="min-h-[44px] px-3 bg-white/5 hover:bg-white/15 border border-white/15 flex items-center justify-between text-[13px] cursor-pointer"
              >
                <span className="text-white/70">Guide to the next task</span>
                <span className="font-mono-tabular text-white">{settings.guide ? 'On' : 'Off'}</span>
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, muted: !settings.muted })}
                className="min-h-[44px] px-3 bg-white/5 hover:bg-white/15 border border-white/15 flex items-center justify-between text-[13px] cursor-pointer"
              >
                <span className="text-white/70">Audio</span>
                <span className="font-mono-tabular text-white">{settings.muted ? 'Muted' : 'On'}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => onUpdateSettings({ ...settings, show_debug: !settings.show_debug })}
              className="min-h-[44px] px-3 bg-white/5 hover:bg-white/15 border border-white/15 flex items-center justify-between text-[13px] cursor-pointer"
            >
              <span className="text-white/70">Performance Overlay</span>
              <span className="font-mono-tabular text-white">{settings.show_debug ? 'Shown' : 'Hidden'}</span>
            </button>

            <button
              type="button"
              onClick={() => onUpdateSettings({ ...DEFAULT_SETTINGS })}
              className="min-h-[42px] px-4 border border-white/15 bg-white/5 hover:bg-white/10 text-[13px] text-white/80 hover:text-white inline-flex items-center gap-2 cursor-pointer self-start"
            >
              <IconRotate className="w-3.5 h-3.5" />
              <span>Reset Defaults</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
