import React, { useEffect, useRef, useState } from 'react';
import { isFullscreen, toggleLandscapeFullscreen } from '../game/fullscreen';
import { loadWatchProgress } from '../game/gameEngine';
import { paletteName } from '../game/palettes';
import type { GameSettings } from '../game/settings';
import { TitleBackdropRenderer } from '../game/titleBackdrop';
import { SettingsModal } from './SettingsModal';

interface TitleScreenProps {
  settings: GameSettings;
  onUpdateSettings: (next: GameSettings) => void;
  onStart: (continueWatch: boolean) => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  settings,
  onUpdateSettings,
  onStart,
}) => {
  const backdropMountRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<TitleBackdropRenderer | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [full, setFull] = useState(() => isFullscreen());
  const saved = loadWatchProgress();
  const hasSavedWatch = saved.day > 1;

  useEffect(() => {
    const onFs = () => setFull(isFullscreen());
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('webkitfullscreenchange', onFs);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('webkitfullscreenchange', onFs);
    };
  }, []);

  useEffect(() => {
    const el = backdropMountRef.current;
    if (!el) return;
    const renderer = new TitleBackdropRenderer(el, settings);
    backdropRef.current = renderer;
    return () => {
      renderer.dispose();
      backdropRef.current = null;
    };
  }, []);

  useEffect(() => {
    backdropRef.current?.applySettings(settings);
  }, [settings]);

  return (
    <div className="relative w-full h-full bg-[#050505] text-[#f4f4f2] overflow-hidden">
      {/* Live 3D Stormy Lighthouse Diorama */}
      <div ref={backdropMountRef} className="absolute inset-0 w-full h-full" />

      {/* Measured contrast scrim for crisp legibility */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/85 via-black/45 to-black/15" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/40" />

      {/* Minimal Editorial Title Content */}
      <div className="relative z-10 w-full h-full flex flex-col justify-between p-6 sm:p-12 md:p-16">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-[12px] tracking-[0.14em] uppercase text-white/60">
            <span>Eilean Mòr</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">1900</span>
            <span aria-hidden="true">·</span>
            <span>Northern Lighthouse Board</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void toggleLandscapeFullscreen().then(setFull)}
              className="min-h-[42px] px-3.5 border border-white/20 bg-black/55 hover:bg-black/80 text-[13px] text-white/85 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              {full ? 'Exit Full' : 'Fullscreen'}
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ ...settings, muted: !settings.muted })}
              className="min-h-[42px] px-4 border border-white/20 bg-black/55 hover:bg-black/80 text-[13px] text-white/85 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              {settings.muted ? 'Sound: Off' : 'Sound: On'}
            </button>
          </div>
        </div>

        <div className="max-w-[520px] flex flex-col gap-5 my-auto">
          <h1
            className="font-display text-[52px] sm:text-[72px] font-medium leading-[0.96] tracking-[0.04em] text-white"
            style={{ textWrap: 'balance' }}
          >
            FLANNAN LIGHT
          </h1>

          <p className="text-[15px] sm:text-[17px] leading-relaxed text-white/75 max-w-[42ch]">
            Tend the lamp. Wind the clockwork. Keep the log until the tender returns.
          </p>

          <div className="flex flex-wrap items-center gap-3 mt-2">
            {hasSavedWatch ? (
              <>
                <button
                  type="button"
                  onClick={() => onStart(true)}
                  className="min-h-[48px] px-7 bg-[#f4f4f2] hover:bg-white text-black text-[15px] font-medium tracking-wide whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  Continue Watch (Day {saved.day})
                </button>
                <button
                  type="button"
                  onClick={() => onStart(false)}
                  className="min-h-[48px] px-5 border border-white/30 bg-black/60 hover:bg-black/85 text-white text-[14px] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                >
                  New Watch
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onStart(false)}
                className="min-h-[48px] px-8 bg-[#f4f4f2] hover:bg-white text-black text-[15px] font-medium tracking-wide whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                Begin Watch
              </button>
            )}

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="min-h-[48px] px-5 border border-white/25 bg-black/55 hover:bg-black/80 text-white/90 text-[14px] whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              Settings
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 text-[12px] text-white/50">
          <div className="flex items-center gap-2">
            <span>Pottsfield Studio</span>
            <span aria-hidden="true">·</span>
            <span>{paletteName(settings.palette)}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">{settings.render_height}p</span>
          </div>
          <span className="hidden sm:inline">WASD Move · Mouse Look · E Interact</span>
        </div>
      </div>

      {settingsOpen && (
        <SettingsModal
          settings={settings}
          onUpdateSettings={onUpdateSettings}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
  );
};
