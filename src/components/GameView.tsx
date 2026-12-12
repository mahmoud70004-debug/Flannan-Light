import React, { useEffect, useRef, useState } from 'react';
import { AudioEngine } from '../game/audio';
import { isFullscreen, toggleLandscapeFullscreen } from '../game/fullscreen';
import { FlannanGameEngine, type HudSnapshot } from '../game/gameEngine';
import type { GameSettings } from '../game/settings';
import { SettingsModal } from './SettingsModal';

interface GameViewProps {
  settings: GameSettings;
  continueWatch: boolean;
  onUpdateSettings: (next: GameSettings) => void;
  onExitToMenu: () => void;
}

const DEADZONE = 0.12;
const LEFT_ZONE = 0.42;

function getControlGeometry(vw: number, vh: number) {
  const minDim = Math.min(vw, vh);
  const stickRadius = Math.max(54, Math.min(96, Math.round(minDim * 0.14)));
  const knobRadius = Math.round(stickRadius * 0.42);
  const buttonRadius = Math.max(44, Math.min(72, Math.round(minDim * 0.11)));
  const stickBaseX = Math.max(stickRadius + 18, Math.min(165, vw * 0.18));
  const stickBaseY = vh - Math.max(stickRadius + 22, Math.min(165, vh * 0.23));
  const btnX = vw - Math.max(buttonRadius + 18, Math.min(145, vw * 0.15));
  const btnY = vh - Math.max(buttonRadius + 24, Math.min(155, vh * 0.22));
  return { stickRadius, knobRadius, buttonRadius, stickBaseX, stickBaseY, btnX, btnY };
}

export const GameView: React.FC<GameViewProps> = ({
  settings,
  continueWatch,
  onUpdateSettings,
  onExitToMenu,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<FlannanGameEngine | null>(null);

  const [hud, setHud] = useState<HudSnapshot>({
    fps: 60,
    worstMs: 16,
    drawCalls: 0,
    tris: 0,
    info: '',
    objective: 'Day 1',
    prompt: '',
    canInteract: false,
    isHoldTask: false,
    holdProgress: 0,
    subtitle: null,
    fadeOpacity: 1,
    fadeInstant: true,
    boatActive: false,
    sleeping: false,
    day: 1,
    diaryNotice: false,
    diaryEntries: {},
  });

  const [diaryOpen, setDiaryOpen] = useState(false);
  const [selectedDiaryDay, setSelectedDiaryDay] = useState<number | null>(null);
  const [pauseOpen, setPauseOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [full, setFull] = useState(() => isFullscreen());
  const [hasUsedTouch, setHasUsedTouch] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches,
  );
  const [geom, setGeom] = useState(() => getControlGeometry(window.innerWidth, window.innerHeight));

  const stickRef = useRef<{
    id: number | null;
    baseX: number;
    baseY: number;
    knobX: number;
    knobY: number;
  }>({
    id: null,
    baseX: geom.stickBaseX,
    baseY: geom.stickBaseY,
    knobX: geom.stickBaseX,
    knobY: geom.stickBaseY,
  });
  const [stickRender, setStickRender] = useState({
    baseX: geom.stickBaseX,
    baseY: geom.stickBaseY,
    knobX: geom.stickBaseX,
    knobY: geom.stickBaseY,
  });

  const lookPointerRef = useRef<{ id: number | null; lastX: number; lastY: number }>({
    id: null,
    lastX: 0,
    lastY: 0,
  });
  const interactPointerRef = useRef<number | null>(null);
  const keysRef = useRef(new Set<string>());
  const pauseRef = useRef(false);
  pauseRef.current = pauseOpen || diaryOpen || settingsOpen;

  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;
    const engine = new FlannanGameEngine(el, settings, continueWatch, setHud);
    engineRef.current = engine;

    const handleResize = () => {
      setFull(isFullscreen());
      engine.handleResize();
      const next = getControlGeometry(window.innerWidth, window.innerHeight);
      setGeom(next);
      if (stickRef.current.id === null) {
        stickRef.current = {
          id: null,
          baseX: next.stickBaseX,
          baseY: next.stickBaseY,
          knobX: next.stickBaseX,
          knobY: next.stickBaseY,
        };
        setStickRender({
          baseX: next.stickBaseX,
          baseY: next.stickBaseY,
          knobX: next.stickBaseX,
          knobY: next.stickBaseY,
        });
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleResize);
    document.addEventListener('fullscreenchange', handleResize);
    document.addEventListener('webkitfullscreenchange', handleResize);

    const syncKeyboardMove = () => {
      if (stickRef.current.id !== null || pauseRef.current) {
        if (pauseRef.current) engine.moveInput.set(0, 0);
        return;
      }
      const k = keysRef.current;
      let mx = 0;
      let my = 0;
      if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) mx += 1;
      if (k.has('KeyW') || k.has('ArrowUp')) my -= 1;
      if (k.has('KeyS') || k.has('ArrowDown')) my += 1;
      const len = Math.hypot(mx, my);
      if (len > 1) {
        mx /= len;
        my /= len;
      }
      engine.moveInput.set(mx, my);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (!e.repeat && e.code === 'Escape') {
        if (document.pointerLockElement) {
          document.exitPointerLock();
        } else {
          setDiaryOpen(false);
          setSettingsOpen(false);
          setPauseOpen((prev) => !prev);
        }
        return;
      }
      if (pauseRef.current) return;
      if (!e.repeat && e.code === 'KeyE') {
        engine.holdingInteract = true;
        engine.interactPressed();
      }
      if (!e.repeat && e.code === 'KeyJ') {
        setDiaryOpen((prev) => !prev);
      }
      keysRef.current.add(e.code);
      syncKeyboardMove();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'KeyE') {
        engine.holdingInteract = false;
      }
      keysRef.current.delete(e.code);
      syncKeyboardMove();
    };

    const onMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement === el && !pauseRef.current) {
        engine.lookBy(e.movementX, e.movementY);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    document.addEventListener('mousemove', onMouseMove);

    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleResize);
      document.removeEventListener('fullscreenchange', handleResize);
      document.removeEventListener('webkitfullscreenchange', handleResize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      document.removeEventListener('mousemove', onMouseMove);
      if (document.pointerLockElement === el) {
        document.exitPointerLock();
      }
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    engineRef.current?.applySettings(settings);
  }, [settings]);

  const showTouchControls =
    !hud.boatActive &&
    !pauseOpen &&
    !diaryOpen &&
    !settingsOpen &&
    (settings.touch_controls === 'on' || (settings.touch_controls === 'auto' && hasUsedTouch));

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pauseRef.current) return;
    AudioEngine.unlock();
    if (e.pointerType === 'touch') {
      setHasUsedTouch(true);
    }

    const x = e.clientX;
    const y = e.clientY;

    if (showTouchControls && Math.hypot(x - geom.btnX, y - geom.btnY) <= geom.buttonRadius + 8) {
      interactPointerRef.current = e.pointerId;
      if (engineRef.current) {
        engineRef.current.holdingInteract = true;
        engineRef.current.interactPressed();
      }
      (e.currentTarget as HTMLDivElement).setPointerCapture?.(e.pointerId);
      return;
    }

    if (showTouchControls && x < window.innerWidth * LEFT_ZONE && stickRef.current.id === null) {
      stickRef.current = { id: e.pointerId, baseX: x, baseY: y, knobX: x, knobY: y };
      setStickRender({ baseX: x, baseY: y, knobX: x, knobY: y });
      engineRef.current?.moveInput.set(0, 0);
      (e.currentTarget as HTMLDivElement).setPointerCapture?.(e.pointerId);
      return;
    }

    // Desktop mouse: click to request pointer lock or drag to look
    if (e.pointerType === 'mouse' && document.pointerLockElement !== mountRef.current) {
      try {
        void mountRef.current?.requestPointerLock?.();
      } catch {
        // fallback to drag look below if iframe blocks pointer lock
      }
    }

    if (lookPointerRef.current.id === null) {
      lookPointerRef.current = { id: e.pointerId, lastX: x, lastY: y };
      (e.currentTarget as HTMLDivElement).setPointerCapture?.(e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (stickRef.current.id === e.pointerId) {
      let dx = e.clientX - stickRef.current.baseX;
      let dy = e.clientY - stickRef.current.baseY;
      const dist = Math.hypot(dx, dy);
      if (dist > geom.stickRadius) {
        dx = (dx / dist) * geom.stickRadius;
        dy = (dy / dist) * geom.stickRadius;
      }
      const kx = stickRef.current.baseX + dx;
      const ky = stickRef.current.baseY + dy;
      stickRef.current.knobX = kx;
      stickRef.current.knobY = ky;
      setStickRender({
        baseX: stickRef.current.baseX,
        baseY: stickRef.current.baseY,
        knobX: kx,
        knobY: ky,
      });
      const vx = dx / geom.stickRadius;
      const vy = dy / geom.stickRadius;
      if (Math.hypot(vx, vy) < DEADZONE) {
        engineRef.current?.moveInput.set(0, 0);
      } else {
        engineRef.current?.moveInput.set(vx, vy);
      }
    } else if (lookPointerRef.current.id === e.pointerId) {
      if (document.pointerLockElement === mountRef.current) return;
      const rx = e.clientX - lookPointerRef.current.lastX;
      const ry = e.clientY - lookPointerRef.current.lastY;
      lookPointerRef.current.lastX = e.clientX;
      lookPointerRef.current.lastY = e.clientY;
      engineRef.current?.lookBy(rx, ry);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (interactPointerRef.current === e.pointerId) {
      interactPointerRef.current = null;
      if (engineRef.current) engineRef.current.holdingInteract = false;
    }
    if (stickRef.current.id === e.pointerId) {
      stickRef.current = {
        id: null,
        baseX: geom.stickBaseX,
        baseY: geom.stickBaseY,
        knobX: geom.stickBaseX,
        knobY: geom.stickBaseY,
      };
      setStickRender({
        baseX: geom.stickBaseX,
        baseY: geom.stickBaseY,
        knobX: geom.stickBaseX,
        knobY: geom.stickBaseY,
      });
      engineRef.current?.moveInput.set(0, 0);
    }
    if (lookPointerRef.current.id === e.pointerId) {
      lookPointerRef.current.id = null;
    }
  };

  const diaryDays = Object.keys(hud.diaryEntries)
    .map(Number)
    .sort((a, b) => a - b);
  const activeDiaryDay =
    selectedDiaryDay !== null && hud.diaryEntries[selectedDiaryDay] !== undefined
      ? selectedDiaryDay
      : diaryDays[diaryDays.length - 1];

  const openDiary = () => {
    if (document.pointerLockElement) document.exitPointerLock();
    setSelectedDiaryDay(diaryDays[diaryDays.length - 1] ?? null);
    setDiaryOpen(true);
  };

  const openMenu = () => {
    if (document.pointerLockElement) document.exitPointerLock();
    setPauseOpen(true);
  };

  const cinematicBars = hud.boatActive || hud.sleeping;
  const ringCircumference = 2 * Math.PI * 16;

  return (
    <div className="relative w-full h-full bg-black overflow-hidden select-none">
      {/* 3D WebGL Canvas Mount */}
      <div
        ref={mountRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="w-full h-full touch-none"
      />

      {/* Cinematic letterbox bars during boat opening & night transitions */}
      <div
        className={`pointer-events-none fixed top-0 left-0 right-0 bg-black z-35 transition-transform duration-700 ${
          cinematicBars ? 'h-8 sm:h-11 translate-y-0' : 'h-8 sm:h-11 -translate-y-full'
        }`}
      />
      <div
        className={`pointer-events-none fixed bottom-0 left-0 right-0 bg-black z-35 transition-transform duration-700 ${
          cinematicBars ? 'h-8 sm:h-11 translate-y-0' : 'h-8 sm:h-11 translate-y-full'
        }`}
      />

      {/* Minimal Crosshair + Hold Progress Ring */}
      {!hud.boatActive && !pauseOpen && !diaryOpen && (
        <div className="pointer-events-none fixed inset-0 flex items-center justify-center z-10">
          <div className="relative flex items-center justify-center">
            {hud.isHoldTask && hud.holdProgress > 0 && (
              <svg width="40" height="40" className="absolute -rotate-90">
                <circle cx="20" cy="20" r="16" stroke="rgba(255,255,255,0.22)" strokeWidth="2.5" fill="none" />
                <circle
                  cx="20"
                  cy="20"
                  r="16"
                  stroke="rgba(255,255,255,0.95)"
                  strokeWidth="2.5"
                  fill="none"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringCircumference * (1 - hud.holdProgress)}
                />
              </svg>
            )}
            <div
              className={`rounded-full transition-transform duration-150 ${
                hud.canInteract ? 'w-2.5 h-2.5 bg-white' : 'w-1.5 h-1.5 bg-white/65'
              }`}
            />
          </div>
        </div>
      )}

      {/* Top-Left Minimal Objective (+ optional debug) */}
      <div className="pointer-events-none fixed top-4 left-5 z-20 flex flex-col gap-1 text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.95)]">
        {settings.show_debug && (
          <div className="font-mono-tabular text-[12px] text-white/75 leading-snug whitespace-pre-line">
            {`${hud.fps} fps · worst ${hud.worstMs} ms\ndraws ${hud.drawCalls} · tris ${hud.tris}\n${hud.info}`}
          </div>
        )}
        {!hud.boatActive && (
          <div className="text-[14px] sm:text-[15px] font-medium tracking-wide text-white/95 bg-black/45 px-3 py-1.5 border border-white/15">
            {hud.objective}
          </div>
        )}
      </div>

      {/* Top-Right Minimal Controls */}
      <div className="fixed top-4 right-4 z-40 flex items-center gap-2">
        {hud.boatActive && (
          <button
            type="button"
            onClick={() => engineRef.current?.skipBoatOpening()}
            className="min-h-[42px] px-4 bg-black/65 hover:bg-black/90 border border-white/30 text-white text-[13px] tracking-wide whitespace-nowrap shrink-0 cursor-pointer"
          >
            Skip
          </button>
        )}
        {diaryDays.length > 0 && !hud.boatActive && (
          <button
            type="button"
            onClick={openDiary}
            className="min-h-[42px] px-3.5 bg-black/60 hover:bg-black/85 border border-white/25 text-white text-[13px] tracking-wide whitespace-nowrap shrink-0 cursor-pointer"
          >
            Diary ({diaryDays.length})
          </button>
        )}
        {!full && (
          <button
            type="button"
            onClick={() => void toggleLandscapeFullscreen().then(setFull)}
            className="min-h-[42px] px-3.5 bg-black/60 hover:bg-black/85 border border-white/25 text-white/90 text-[13px] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Fullscreen
          </button>
        )}
        <button
          type="button"
          onClick={() => onUpdateSettings({ ...settings, muted: !settings.muted })}
          className="min-h-[42px] px-3.5 bg-black/60 hover:bg-black/85 border border-white/25 text-white/90 text-[13px] whitespace-nowrap shrink-0 cursor-pointer"
        >
          {settings.muted ? 'Muted' : 'Sound'}
        </button>
        <button
          type="button"
          onClick={openMenu}
          className="min-h-[42px] px-4 bg-black/60 hover:bg-black/85 border border-white/30 text-white text-[13px] tracking-wide whitespace-nowrap shrink-0 cursor-pointer"
        >
          Menu
        </button>
      </div>

      {/* Responsive Touch Controls (only when active / mobile) */}
      {showTouchControls && (
        <>
          <div
            className="pointer-events-none fixed rounded-full border-2 border-white/40 bg-black/25 z-20"
            style={{
              width: geom.stickRadius * 2,
              height: geom.stickRadius * 2,
              left: stickRender.baseX - geom.stickRadius,
              top: stickRender.baseY - geom.stickRadius,
            }}
          />
          <div
            className="pointer-events-none fixed rounded-full bg-white/35 z-20"
            style={{
              width: geom.knobRadius * 2,
              height: geom.knobRadius * 2,
              left: stickRender.knobX - geom.knobRadius,
              top: stickRender.knobY - geom.knobRadius,
            }}
          />
          <div
            className={`pointer-events-none fixed rounded-full border-2 flex items-center justify-center text-[15px] tracking-wider z-20 transition-colors ${
              hud.canInteract
                ? 'border-white bg-white/25 text-white font-medium'
                : 'border-white/35 bg-black/30 text-white/45'
            }`}
            style={{
              width: geom.buttonRadius * 2,
              height: geom.buttonRadius * 2,
              left: geom.btnX - geom.buttonRadius,
              top: geom.btnY - geom.buttonRadius,
            }}
          >
            USE
          </div>
        </>
      )}

      {/* Clean Interaction Prompt */}
      {hud.prompt && !pauseOpen && !diaryOpen && (
        <div className="pointer-events-none fixed bottom-[132px] sm:bottom-[104px] left-1/2 -translate-x-1/2 z-20 px-4 py-1.5 bg-black/65 border border-white/20 text-[15px] sm:text-[17px] text-white whitespace-nowrap">
          {hud.prompt}
        </div>
      )}

      {/* Subtle Boat Opening look hint */}
      {hud.boatActive && hud.fadeOpacity < 0.25 && !pauseOpen && (
        <div className="pointer-events-none fixed top-5 left-5 z-40 text-[12px] text-white/55 tracking-wide whitespace-nowrap">
          Drag to look around
        </div>
      )}

      {/* Subtle Desktop Control Hint when idle */}
      {!showTouchControls && !hud.boatActive && !hud.prompt && !hud.subtitle && !pauseOpen && !diaryOpen && (
        <div className="pointer-events-none fixed bottom-4 left-1/2 -translate-x-1/2 z-10 text-[12px] text-white/45 tracking-wide whitespace-nowrap">
          WASD Move · Click or Drag Look · E Use · Esc Menu
        </div>
      )}

      {/* Sleep / Boat opening fade overlay (z-30) */}
      <div
        className={`pointer-events-none fixed inset-0 bg-black z-30 ${
          hud.fadeInstant ? '' : 'transition-opacity duration-[1100ms]'
        }`}
        style={{ opacity: hud.fadeOpacity }}
      />

      {/* Cinematic Subtitles & Sound Cues (z-40 — always readable above fades) */}
      {hud.subtitle && (
        <div className="pointer-events-none fixed bottom-12 sm:bottom-14 left-1/2 -translate-x-1/2 w-[92%] max-w-[760px] z-40 text-center">
          <div className="inline-block bg-black/75 border border-white/15 px-5 py-3 text-white shadow-lg">
            {hud.subtitle.speaker && (
              <div className="text-[11px] tracking-[0.16em] uppercase text-white/60 mb-1">
                {hud.subtitle.speaker}
              </div>
            )}
            <div
              className={`text-[16px] sm:text-[19px] leading-relaxed ${
                hud.subtitle.isAmbient ? 'italic text-white/75 text-[14px] sm:text-[15px]' : 'text-[#f4f4f2]'
              }`}
            >
              {hud.subtitle.text}
            </div>
          </div>
        </div>
      )}

      {/* Diary notification */}
      {hud.diaryNotice && !diaryOpen && !pauseOpen && (
        <button
          type="button"
          onClick={openDiary}
          className="fixed bottom-16 left-1/2 -translate-x-1/2 z-40 px-5 py-2.5 bg-black/85 hover:bg-black border border-white/40 text-white text-[14px] tracking-wide whitespace-nowrap cursor-pointer"
        >
          New diary entry written — press to read
        </button>
      )}

      {/* Multi-entry Diary Modal */}
      {diaryOpen && activeDiaryDay !== undefined && (
        <div
          className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4"
          onClick={() => setDiaryOpen(false)}
        >
          <div
            className="w-full max-w-[560px] bg-[#121213] border border-white/25 p-6 sm:p-7 flex flex-col gap-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h2 className="font-display text-[26px] leading-none">Keeper&apos;s Journal</h2>
              {diaryDays.length > 1 && (
                <div className="flex items-center gap-1">
                  {diaryDays.map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setSelectedDiaryDay(d)}
                      className={`min-h-[34px] px-2.5 text-[12px] font-mono-tabular border cursor-pointer ${
                        d === activeDiaryDay
                          ? 'bg-white text-black border-white font-medium'
                          : 'bg-white/5 text-white/70 border-white/15 hover:text-white'
                      }`}
                    >
                      D{d}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="font-display text-[21px] sm:text-[23px] leading-relaxed text-white/90">
              {hud.diaryEntries[activeDiaryDay]}
            </div>

            <button
              type="button"
              onClick={() => setDiaryOpen(false)}
              className="self-end min-h-[42px] px-6 bg-white/10 hover:bg-white/20 border border-white/25 text-[14px] cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* In-Game Pause Menu */}
      {pauseOpen && !settingsOpen && (
        <div
          className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-4"
          onClick={() => setPauseOpen(false)}
        >
          <div
            className="w-full max-w-[360px] bg-[#121213] border border-white/20 p-6 flex flex-col gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="border-b border-white/10 pb-3 mb-1">
              <div className="text-[12px] tracking-[0.14em] uppercase text-white/55">Day {hud.day}</div>
              <h2 className="font-display text-[30px] leading-tight">Paused</h2>
            </div>

            <button
              type="button"
              onClick={() => setPauseOpen(false)}
              className="min-h-[46px] bg-[#f4f4f2] hover:bg-white text-black font-medium text-[14px] cursor-pointer"
            >
              Resume Watch
            </button>
            <button
              type="button"
              onClick={() => void toggleLandscapeFullscreen().then(setFull)}
              className="min-h-[46px] bg-white/5 hover:bg-white/15 border border-white/20 text-white text-[14px] cursor-pointer"
            >
              {full ? 'Exit Fullscreen' : 'Enter Landscape Fullscreen'}
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="min-h-[46px] bg-white/5 hover:bg-white/15 border border-white/20 text-white text-[14px] cursor-pointer"
            >
              Settings
            </button>
            {diaryDays.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setPauseOpen(false);
                  openDiary();
                }}
                className="min-h-[46px] bg-white/5 hover:bg-white/15 border border-white/20 text-white text-[14px] cursor-pointer"
              >
                Read Diary ({diaryDays.length})
              </button>
            )}
            <button
              type="button"
              onClick={onExitToMenu}
              className="min-h-[46px] bg-white/5 hover:bg-white/15 border border-white/15 text-white/80 hover:text-white text-[14px] cursor-pointer"
            >
              Return to Title
            </button>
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
