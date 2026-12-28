import React, { useEffect, useRef, useState } from 'react';
import { isFullscreen, toggleLandscapeFullscreen } from '../game/fullscreen';
import { clearWatchProgress, loadWatchProgress, progressForDay } from '../game/gameEngine';
import { DAYS, LAST_DAY } from '../game/story/script';
import type { SavedProgress } from '../game/story/stage';
import { paletteName } from '../game/palettes';
import type { GameSettings } from '../game/settings';
import { TitleBackdropRenderer } from '../game/titleBackdrop';
import {
  IconBeacon,
  IconClose,
  IconFullscreenEnter,
  IconFullscreenExit,
  IconMenu,
  IconPlay,
  IconRotate,
  IconSettings,
  IconSoundOff,
  IconSoundOn,
} from './Icons';
import { SettingsModal } from './SettingsModal';

interface TitleScreenProps {
  settings: GameSettings;
  onUpdateSettings: (next: GameSettings) => void;
  onStart: (continueWatch: boolean, startAt?: SavedProgress | null) => void;
}

export const TitleScreen: React.FC<TitleScreenProps> = ({
  settings,
  onUpdateSettings,
  onStart,
}) => {
  const backdropMountRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<TitleBackdropRenderer | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [full, setFull] = useState(() => isFullscreen());
  const [saved, setSaved] = useState(() => loadWatchProgress());
  const hasSavedWatch = !saved.finished && (saved.day > 1 || saved.done.length > 0);

  useEffect(() => {
    document.body.dataset.state = 'title';
  }, []);

  useEffect(() => {
    const onFs = () => setFull(isFullscreen());
    document.addEventListener('fullscreenchange', onFs);
    document.addEventListener('webkitfullscreenchange', onFs);
    window.addEventListener('resize', onFs);
    window.visualViewport?.addEventListener('resize', onFs);
    return () => {
      document.removeEventListener('fullscreenchange', onFs);
      document.removeEventListener('webkitfullscreenchange', onFs);
      window.removeEventListener('resize', onFs);
      window.visualViewport?.removeEventListener('resize', onFs);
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

  const triggerStart = (shouldContinue: boolean, e?: React.SyntheticEvent<HTMLButtonElement>) => {
    e?.currentTarget.blur();
    document.body.dataset.state = 'playing';
    onStart(shouldContinue);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (settingsOpen || menuOpen) {
        if (!e.repeat && e.code === 'Escape') {
          setSettingsOpen(false);
          setMenuOpen(false);
        }
        return;
      }
      if (!e.repeat && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        triggerStart(hasSavedWatch);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settingsOpen, menuOpen, hasSavedWatch]);

  return (
    <div className="relative w-full h-full bg-[#05070a] text-[#d6dde3] overflow-hidden">
      {/* Live 3D Moonlit Lighthouse Diorama */}
      <div ref={backdropMountRef} className="absolute inset-0 w-full h-full" />

      {/* Subtle directional vignette scrim for clean typography contrast */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#040609]/85 via-[#040609]/35 to-transparent" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#040609]/80 via-transparent to-[#040609]/45" />

      <div
        className="relative z-10 w-full h-full flex flex-col justify-between gap-3 px-4 sm:px-10 md:px-14"
        style={{
          paddingTop: 'max(0.95rem, env(safe-area-inset-top, 0px))',
          paddingBottom: 'max(0.95rem, env(safe-area-inset-bottom, 0px))',
        }}
      >
        {/* Minimal Top Header matching reference */}
        <header className="flex items-center justify-between gap-2 sm:gap-3 shrink-0">
          <div className="inline-flex items-center gap-1.5 sm:gap-2.5 border-b border-white/25 pb-1.5 pr-2 sm:pr-8 text-[10px] sm:text-[12px] font-mono-tabular tracking-[0.10em] sm:tracking-[0.16em] uppercase text-[#c7d1da] whitespace-nowrap shrink-0">
            <IconBeacon className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#a9b7c4] shrink-0" />
            <span>EILEAN MÒR · 1900</span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void toggleLandscapeFullscreen().then(setFull)}
              className="min-h-[34px] sm:min-h-[36px] px-2 sm:px-3 border border-white/25 bg-black/55 hover:bg-white/10 text-[10px] sm:text-[12px] font-mono-tabular text-white/85 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              aria-label={full ? 'Exit Fullscreen' : 'Enter Fullscreen'}
            >
              {full ? <IconFullscreenExit className="w-3.5 h-3.5" /> : <IconFullscreenEnter className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{full ? 'Exit Full' : 'Fullscreen'}</span>
            </button>
            <button
              type="button"
              onClick={() => onUpdateSettings({ ...settings, muted: !settings.muted })}
              className="min-h-[34px] sm:min-h-[36px] px-2 sm:px-3 border border-white/25 bg-black/55 hover:bg-white/10 text-[10px] sm:text-[12px] font-mono-tabular text-white/85 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              aria-label={settings.muted ? 'Unmute Audio' : 'Mute Audio'}
            >
              {settings.muted ? <IconSoundOff className="w-3.5 h-3.5" /> : <IconSoundOn className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{settings.muted ? 'Muted' : 'Sound'}</span>
            </button>
            <button
              type="button"
              onClick={() => setMenuOpen(true)}
              className="min-h-[34px] sm:min-h-[36px] px-2 sm:px-3 border border-white/25 bg-black/55 hover:bg-white/10 text-[10px] sm:text-[12px] font-mono-tabular text-white/85 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              aria-label="Open Watch Menu"
            >
              <IconMenu className="w-3.5 h-3.5" />
              <span>Menu</span>
            </button>
          </div>
        </header>

        {/* Main Center-Left Title Lockup */}
        <main className="max-w-[660px] flex flex-col items-start gap-3.5 sm:gap-4 my-auto">
          <h1 className="font-old-english text-[34px] sm:text-[46px] lg:text-[54px] font-normal leading-[0.95] tracking-[0.04em] text-[#cfd8e0] uppercase sm:whitespace-nowrap">
            Flannan Light
          </h1>

          {/* Signature Hairline Emblem Divider */}
          <div className="w-full max-w-[390px] sm:max-w-[440px] flex items-center gap-3">
            <div className="flex-1 h-px bg-white/30" />
            <IconBeacon className="w-4 h-4 text-[#b4c1cc] shrink-0" />
            <div className="flex-1 h-px bg-white/30" />
          </div>

          <p className="font-mono-tabular text-[12px] sm:text-[14px] leading-[1.65] text-[#99a6b3] max-w-[38ch]">
            Fourteen days. One lamp.
            <br />
            If the boat does not come, no one comes.
          </p>

          <div className="flex flex-col items-start gap-2 pt-2">
            {hasSavedWatch ? (
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  data-start="true"
                  onClick={(e) => triggerStart(true, e)}
                  className="min-h-[44px] min-w-[220px] px-6 border border-white/45 bg-black/60 hover:bg-white/10 text-white text-[13px] sm:text-[14px] font-mono-tabular tracking-[0.06em] inline-flex items-center justify-start gap-3 whitespace-nowrap cursor-pointer transition-colors"
                >
                  <IconPlay className="w-3.5 h-3.5 fill-current text-white/75" />
                  <span>Continue · Day {saved.day}</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => triggerStart(false, e)}
                  className="min-h-[44px] px-4 border border-white/25 bg-black/45 hover:bg-white/10 text-white/80 hover:text-white text-[12px] sm:text-[13px] font-mono-tabular whitespace-nowrap cursor-pointer transition-colors"
                >
                  Start again
                </button>
              </div>
            ) : (
              <button
                type="button"
                data-start="true"
                onClick={(e) => triggerStart(false, e)}
                className="min-h-[44px] min-w-[220px] px-6 border border-white/45 bg-black/60 hover:bg-white/10 text-white text-[13px] sm:text-[14px] font-mono-tabular tracking-[0.06em] inline-flex items-center justify-start gap-4 whitespace-nowrap cursor-pointer transition-colors"
              >
                <IconPlay className="w-3.5 h-3.5 fill-current text-white/75" />
                <span>Take the boat out</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="w-[220px] py-1.5 text-center text-[12px] sm:text-[13px] font-mono-tabular tracking-[0.06em] text-[#8d9ba8] hover:text-white cursor-pointer transition-colors"
            >
              Settings
            </button>
          </div>
        </main>

        {/* Quiet Borderless Footer Hints */}
        <footer className="flex items-center justify-between gap-4 text-[11px] sm:text-[12px] font-mono-tabular text-[#6f7b87] shrink-0">
          <div className="flex items-center gap-2 truncate">
            <span>Pottsfield Studio</span>
            <span aria-hidden="true">·</span>
            <span>{__BUILD__}</span>
            <span aria-hidden="true">·</span>
            <span>{paletteName(settings.palette)}</span>
            <span aria-hidden="true">·</span>
            <span>{settings.render_height}p</span>
          </div>
          <span className="hidden sm:inline whitespace-nowrap">WASD Move · Mouse Look · E Interact</span>
        </footer>
      </div>

      {/* Compact Functional Watch Menu Modal */}
      {menuOpen && !settingsOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/75 flex items-center justify-center p-4"
          onClick={() => setMenuOpen(false)}
        >
          <div
            className="w-full max-w-[400px] max-h-full overflow-y-auto touch-pan-y bg-[#0c0e12] border border-white/25 p-5 flex flex-col gap-3 text-[#d8e0e7]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/15 pb-2.5">
              <div className="font-mono-tabular text-[11px] tracking-[0.16em] uppercase text-white/70">
                Watch Menu
              </div>
              <button
                type="button"
                onClick={() => setMenuOpen(false)}
                className="p-1.5 text-white/60 hover:text-white cursor-pointer"
                aria-label="Close Menu"
              >
                <IconClose className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                triggerStart(hasSavedWatch);
              }}
              className="min-h-[42px] px-4 border border-white/40 bg-white/10 hover:bg-white/15 text-white text-[13px] font-mono-tabular inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <IconPlay className="w-3.5 h-3.5" />
              <span>{hasSavedWatch ? `Resume Day ${saved.day}` : 'Take the boat out'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setSettingsOpen(true);
              }}
              className="min-h-[42px] px-4 border border-white/20 bg-black/40 hover:bg-white/10 text-white/85 text-[13px] font-mono-tabular inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <IconSettings className="w-3.5 h-3.5" />
              <span>Visual &amp; Audio Settings</span>
            </button>

            {/* Any day can be opened directly while the game is being tested. */}
            <div className="border-t border-white/15 pt-3">
              <div className="text-[13px] text-white/60 mb-2">Open a day</div>
              <div className="grid grid-cols-7 gap-1.5">
                {Array.from({ length: LAST_DAY }, (_, i) => i + 1).map((d) => (
                  <button
                    key={d}
                    type="button"
                    title={DAYS[d].card}
                    onClick={() => onStart(false, progressForDay(d))}
                    className="min-h-[40px] border border-white/20 bg-black/40 hover:bg-white/10 text-white/85 text-[13px] font-mono-tabular cursor-pointer"
                  >
                    {d}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-1.5 mt-1.5">
                {[6, 10].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => onStart(false, progressForDay(d, true))}
                    className="min-h-[40px] border border-white/20 bg-black/40 hover:bg-white/10 text-white/85 text-[13px] font-mono-tabular cursor-pointer"
                  >
                    Night {d}
                  </button>
                ))}
              </div>
            </div>

            {hasSavedWatch && (
              <button
                type="button"
                onClick={() => {
                  clearWatchProgress();
                  setSaved(loadWatchProgress());
                  setMenuOpen(false);
                }}
                className="min-h-[40px] px-4 border border-white/15 bg-black/40 hover:bg-white/10 text-white/65 hover:text-white text-[12px] font-mono-tabular inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <IconRotate className="w-3.5 h-3.5" />
                <span>Clear Watch Progress</span>
              </button>
            )}
          </div>
        </div>
      )}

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
