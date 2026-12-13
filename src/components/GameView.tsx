import React, { useEffect, useRef, useState } from 'react';
import { AudioEngine } from '../game/audio';
import { getAdaptiveViewportSize, isFullscreen, toggleLandscapeFullscreen } from '../game/fullscreen';
import { FlannanGameEngine, type HudSnapshot } from '../game/gameEngine';
import { getDailyWeatherSpec } from '../game/interactables';
import type { GameSettings } from '../game/settings';
import {
  IconBeacon,
  IconClose,
  IconDocument,
  IconExitDoor,
  IconFullscreenEnter,
  IconFullscreenExit,
  IconHand,
  IconJournal,
  IconMenu,
  IconPlay,
  IconSettings,
  IconSkip,
  IconSoundOff,
  IconSoundOn,
} from './Icons';
import { SettingsModal } from './SettingsModal';
import { TaskModals, type ActiveModalRequest } from './TaskModals';

interface GameViewProps {
  settings: GameSettings;
  continueWatch: boolean;
  skipPrologue?: boolean;
  onUpdateSettings: (next: GameSettings) => void;
  onExitToMenu: () => void;
}

const DEADZONE = 0.12;
const LEFT_ZONE = 0.42;

const PROLOGUE_STANZAS: Array<{ heading: string; lines: string[]; cta?: string }> = [
  {
    heading: 'The Landing · 1900',
    lines: ['The boat has left the Sound. No sail will return until the storm breaks.'],
  },
  {
    heading: 'The Dark Tower',
    lines: [
      'Climb the cliff stairs to the white lighthouse. Light the oil lamp on the entrance table—inside it is dark.',
    ],
  },
  {
    heading: 'Your Watch',
    lines: [
      'Read the Standing Orders, check the wall barometer, and tend the lens, oil burner, and clockwork each day.',
    ],
  },
  {
    heading: 'The Cellar Bolt',
    lines: ['Keep the oil-store door shut and bolted behind you. Do not leave the latch open overnight.'],
  },
  {
    heading: 'Keep the Light',
    lines: ['Trim the wick and keep the flame alive. While the beam turns, the dark stays outside the glass.'],
    cta: 'Tap to step ashore',
  },
];

function getControlGeometry(vw: number, vh: number) {
  const minDim = Math.min(vw, vh);
  const stickRadius = Math.max(48, Math.min(88, Math.round(minDim * 0.135)));
  const knobRadius = Math.round(stickRadius * 0.42);
  const buttonRadius = Math.max(40, Math.min(66, Math.round(minDim * 0.105)));
  const padX = Math.max(16, Math.round(vw * 0.032));
  const padBottom = Math.max(16, Math.round(vh * 0.05));
  const stickBaseX = Math.max(stickRadius + padX, Math.min(156, vw * 0.16));
  const stickBaseY = Math.max(stickRadius + 16, vh - stickRadius - padBottom);
  const btnX = Math.min(vw - buttonRadius - padX, Math.max(vw - 140, vw * 0.85));
  const btnY = Math.max(buttonRadius + 16, vh - buttonRadius - padBottom - 4);
  return { stickRadius, knobRadius, buttonRadius, stickBaseX, stickBaseY, btnX, btnY, vw, vh };
}

export const GameView: React.FC<GameViewProps> = ({
  settings,
  continueWatch,
  skipPrologue: skipPrologueOnBoot = false,
  onUpdateSettings,
  onExitToMenu,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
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
    subtitle: null,
    fadeOpacity: 1,
    fadeInstant: true,
    prologueActive: !continueWatch && !skipPrologueOnBoot,
    modalEvent: null,
    weather: getDailyWeatherSpec(1),
    barometerChecked: false,
    sleeping: false,
    day: 1,
    diaryNotice: false,
    diaryEntries: {},
  });

  const [stanzaIdx, setStanzaIdx] = useState(0);
  const [stanzaVisible, setStanzaVisible] = useState(false);
  const [activeModal, setActiveModal] = useState<ActiveModalRequest | null>(null);
  const [diaryOpen, setDiaryOpen] = useState(false);
  const [selectedDiaryDay, setSelectedDiaryDay] = useState<number | null>(null);
  const [pauseOpen, setPauseOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [full, setFull] = useState(() => isFullscreen());
  const [hasUsedTouch, setHasUsedTouch] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches,
  );
  const [geom, setGeom] = useState(() => {
    const { width, height } = getAdaptiveViewportSize();
    return getControlGeometry(width, height);
  });

  const lastModalSeqRef = useRef(0);
  const stanzaLockRef = useRef(false);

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
  const keysRef = useRef(new Set<string>());
  const pauseRef = useRef(false);
  pauseRef.current = pauseOpen || diaryOpen || settingsOpen || activeModal !== null || hud.prologueActive;

  useEffect(() => {
    document.body.dataset.state = pauseOpen || settingsOpen ? 'paused' : 'playing';
  }, [pauseOpen, settingsOpen]);

  useEffect(() => {
    if (hud.modalEvent && hud.modalEvent.seq > lastModalSeqRef.current) {
      lastModalSeqRef.current = hud.modalEvent.seq;
      if (document.pointerLockElement) document.exitPointerLock();
      setActiveModal({ kind: hud.modalEvent.kind, taskId: hud.modalEvent.taskId });
    }
  }, [hud.modalEvent]);

  useEffect(() => {
    if (!hud.prologueActive) return;
    setStanzaVisible(false);
    const showTimer = window.setTimeout(() => {
      setStanzaVisible(true);
      stanzaLockRef.current = false;
    }, 100);
    return () => window.clearTimeout(showTimer);
  }, [stanzaIdx, hud.prologueActive]);

  const advancePrologue = () => {
    if (!hud.prologueActive || stanzaLockRef.current) return;
    AudioEngine.unlock();
    if (!stanzaVisible) {
      setStanzaVisible(true);
      return;
    }
    stanzaLockRef.current = true;
    setStanzaVisible(false);
    window.setTimeout(() => {
      if (stanzaIdx < PROLOGUE_STANZAS.length - 1) {
        setStanzaIdx((prev) => prev + 1);
      } else {
        engineRef.current?.finishPrologue();
        stanzaLockRef.current = false;
      }
    }, 340);
  };

  const skipPrologue = () => {
    AudioEngine.unlock();
    engineRef.current?.finishPrologue();
  };

  useEffect(() => {
    const el = mountRef.current;
    const rootEl = rootRef.current;
    if (!el) return;
    const engine = new FlannanGameEngine(el, settings, continueWatch, setHud);
    engineRef.current = engine;

    const settleTimers: number[] = [];

    const handleResize = () => {
      setFull(isFullscreen());
      engine.handleResize();
      const { width, height } = getAdaptiveViewportSize(rootEl);
      const next = getControlGeometry(width, height);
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

    const handleTransitionResize = () => {
      handleResize();
      requestAnimationFrame(handleResize);
      settleTimers.push(window.setTimeout(handleResize, 120));
      settleTimers.push(window.setTimeout(handleResize, 320));
    };

    handleResize();
    const ro = rootEl ? new ResizeObserver(handleResize) : null;
    if (rootEl && ro) ro.observe(rootEl);
    window.addEventListener('resize', handleResize);
    window.visualViewport?.addEventListener('resize', handleResize);
    window.addEventListener('orientationchange', handleTransitionResize);
    document.addEventListener('fullscreenchange', handleTransitionResize);
    document.addEventListener('webkitfullscreenchange', handleTransitionResize);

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
          setActiveModal(null);
          setDiaryOpen(false);
          setSettingsOpen(false);
          setPauseOpen((prev) => !prev);
        }
        return;
      }
      if (pauseRef.current) return;
      if (!e.repeat && e.code === 'KeyE') {
        engine.interactPressed();
      }
      if (!e.repeat && e.code === 'KeyJ') {
        setDiaryOpen((prev) => !prev);
      }
      keysRef.current.add(e.code);
      syncKeyboardMove();
    };

    const onKeyUp = (e: KeyboardEvent) => {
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
      for (const tid of settleTimers) window.clearTimeout(tid);
      ro?.disconnect();
      window.removeEventListener('resize', handleResize);
      window.visualViewport?.removeEventListener('resize', handleResize);
      window.removeEventListener('orientationchange', handleTransitionResize);
      document.removeEventListener('fullscreenchange', handleTransitionResize);
      document.removeEventListener('webkitfullscreenchange', handleTransitionResize);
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

  useEffect(() => {
    if (!hud.prologueActive) return;
    const onPrologueKey = (e: KeyboardEvent) => {
      if (pauseOpen || settingsOpen) return;
      if (!e.repeat && (e.code === 'Space' || e.code === 'Enter' || e.code === 'ArrowRight')) {
        e.preventDefault();
        advancePrologue();
      }
    };
    window.addEventListener('keydown', onPrologueKey);
    return () => window.removeEventListener('keydown', onPrologueKey);
  });

  const showTouchControls =
    !hud.prologueActive &&
    !pauseOpen &&
    !diaryOpen &&
    activeModal === null &&
    !settingsOpen &&
    (settings.touch_controls === 'on' || (settings.touch_controls === 'auto' && hasUsedTouch));

  const toLocalXY = (clientX: number, clientY: number) => {
    const rect = rootRef.current?.getBoundingClientRect();
    return {
      x: clientX - (rect?.left ?? 0),
      y: clientY - (rect?.top ?? 0),
    };
  };

  const safeCapturePointer = (el: HTMLDivElement, pointerId: number) => {
    try {
      el.setPointerCapture?.(pointerId);
    } catch {
      // ignore invalid pointer capture states (e.g. pointer lock transition or synthetic events)
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pauseRef.current) return;
    AudioEngine.unlock();
    if (e.pointerType === 'touch') {
      setHasUsedTouch(true);
    }

    const { x, y } = toLocalXY(e.clientX, e.clientY);

    if (showTouchControls && Math.hypot(x - geom.btnX, y - geom.btnY) <= geom.buttonRadius + 10) {
      engineRef.current?.interactPressed();
      safeCapturePointer(e.currentTarget as HTMLDivElement, e.pointerId);
      return;
    }

    if (showTouchControls && x < geom.vw * LEFT_ZONE && stickRef.current.id === null) {
      const clampedY = Math.max(geom.stickRadius + 12, Math.min(geom.vh - geom.stickRadius - 12, y));
      const clampedX = Math.max(geom.stickRadius + 12, x);
      stickRef.current = { id: e.pointerId, baseX: clampedX, baseY: clampedY, knobX: clampedX, knobY: clampedY };
      setStickRender({ baseX: clampedX, baseY: clampedY, knobX: clampedX, knobY: clampedY });
      engineRef.current?.moveInput.set(0, 0);
      safeCapturePointer(e.currentTarget as HTMLDivElement, e.pointerId);
      return;
    }

    if (e.pointerType === 'mouse' && document.pointerLockElement !== mountRef.current) {
      try {
        void mountRef.current?.requestPointerLock?.();
      } catch {
        // fallback to drag look below
      }
    }

    if (lookPointerRef.current.id === null) {
      lookPointerRef.current = { id: e.pointerId, lastX: x, lastY: y };
      safeCapturePointer(e.currentTarget as HTMLDivElement, e.pointerId);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const { x, y } = toLocalXY(e.clientX, e.clientY);
    if (stickRef.current.id === e.pointerId) {
      let dx = x - stickRef.current.baseX;
      let dy = y - stickRef.current.baseY;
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
      const rx = x - lookPointerRef.current.lastX;
      const ry = y - lookPointerRef.current.lastY;
      lookPointerRef.current.lastX = x;
      lookPointerRef.current.lastY = y;
      engineRef.current?.lookBy(rx, ry);
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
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

  const openOrdersFromMenu = () => {
    if (document.pointerLockElement) document.exitPointerLock();
    setPauseOpen(false);
    setActiveModal({ kind: 'orders', taskId: null });
  };

  const openMenu = () => {
    if (document.pointerLockElement) document.exitPointerLock();
    setPauseOpen(true);
  };

  const promptBottomPx = showTouchControls ? Math.max(94, Math.min(132, Math.round(geom.vh * 0.25))) : 78;
  const currentStanza = PROLOGUE_STANZAS[stanzaIdx] ?? PROLOGUE_STANZAS[PROLOGUE_STANZAS.length - 1];

  return (
    <div ref={rootRef} className="relative w-full h-full bg-black overflow-hidden select-none">
      {/* 3D WebGL Canvas Mount */}
      <div
        ref={mountRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="absolute inset-0 w-full h-full touch-none"
      />

      {/* Cinematic letterbox bars during night sleep transitions */}
      <div
        className={`pointer-events-none absolute top-0 left-0 right-0 bg-black z-35 transition-transform duration-700 ${
          hud.sleeping ? 'h-7 sm:h-10 translate-y-0' : 'h-7 sm:h-10 -translate-y-full'
        }`}
      />
      <div
        className={`pointer-events-none absolute bottom-0 left-0 right-0 bg-black z-35 transition-transform duration-700 ${
          hud.sleeping ? 'h-7 sm:h-10 translate-y-0' : 'h-7 sm:h-10 translate-y-full'
        }`}
      />

      {/* Compact Black-Screen Cinematic Old English Prologue */}
      {hud.prologueActive && (
        <div
          role="button"
          tabIndex={0}
          onClick={advancePrologue}
          className="absolute inset-0 z-40 bg-black flex flex-col items-center justify-center px-6 sm:px-12 pt-10 pb-16 sm:pb-20 cursor-pointer"
        >
          <div
            className={`max-w-[500px] w-full text-center flex flex-col items-center gap-3 transition-all duration-[1150ms] ease-out ${
              stanzaVisible ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-1.5'
            }`}
          >
            <div className="font-blackletter text-[17px] sm:text-[22px] tracking-[0.05em] text-white/75">
              {currentStanza.heading}
            </div>
            <div className="w-16 h-px bg-white/25" />
            <div className="flex flex-col gap-2">
              {currentStanza.lines.map((line, idx) => (
                <p
                  key={idx}
                  className="font-old-english text-[14px] sm:text-[18px] leading-[1.55] text-[#f5f4f0] tracking-[0.01em]"
                >
                  {idx === 0 ? (
                    <>
                      <span className="font-blackletter text-[20px] sm:text-[26px] leading-none mr-0.5 text-white">
                        {line.charAt(0)}
                      </span>
                      {line.slice(1)}
                    </>
                  ) : (
                    line
                  )}
                </p>
              ))}
            </div>
          </div>

          <div
            className={`pointer-events-none absolute left-1/2 -translate-x-1/2 text-center transition-opacity duration-[900ms] delay-250 ${
              stanzaVisible ? 'opacity-100' : 'opacity-0'
            }`}
            style={{ bottom: 'max(0.95rem, calc(env(safe-area-inset-bottom, 0px) + 0.75rem))' }}
          >
            <div className="font-mono-tabular text-[11px] sm:text-[12px] tracking-[0.18em] uppercase text-white/60">
              {currentStanza.cta ?? 'Tap to continue'}
            </div>
            <div className="mt-1.5 flex items-center justify-center gap-1.5">
              {PROLOGUE_STANZAS.map((_, i) => (
                <span
                  key={i}
                  className={`h-1 transition-all duration-500 ${
                    i === stanzaIdx ? 'w-4 bg-white/75' : i < stanzaIdx ? 'w-1.5 bg-white/35' : 'w-1.5 bg-white/15'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Minimal Crosshair */}
      {!hud.prologueActive && !pauseOpen && !diaryOpen && activeModal === null && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-10">
          <div
            className={`rounded-full transition-all duration-150 ${
              hud.canInteract
                ? 'w-2.5 h-2.5 bg-white ring-4 ring-white/20'
                : 'w-1.5 h-1.5 bg-white/65'
            }`}
          />
        </div>
      )}

      {/* Minimal Top Header Bar aligned with Title Screen aesthetic */}
      <div
        className="pointer-events-none absolute left-4 right-4 sm:left-8 sm:right-8 z-45 flex items-start justify-between gap-3"
        style={{ top: 'max(0.75rem, env(safe-area-inset-top, 0px))' }}
      >
        <div className="min-w-0 flex flex-col gap-1 text-[#d4dde5] drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]">
          {settings.show_debug && !hud.prologueActive && (
            <div className="font-mono-tabular text-[10px] sm:text-[11px] text-white/70 leading-snug whitespace-pre-line">
              {`${hud.fps} fps · worst ${hud.worstMs} ms\ndraws ${hud.drawCalls} · tris ${hud.tris}\n${hud.info}`}
            </div>
          )}
          {!hud.prologueActive && (
            <div className="max-w-full inline-flex items-center gap-2 border-b border-white/25 pb-1 pr-4 truncate text-[11px] sm:text-[12px] font-mono-tabular tracking-[0.08em] text-[#cfd8e0]">
              <IconBeacon className="w-3.5 h-3.5 text-[#a9b7c4] shrink-0" />
              <span className="truncate">{hud.objective}</span>
            </div>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5 sm:gap-2 shrink-0">
          {hud.prologueActive && (
            <button
              type="button"
              onClick={skipPrologue}
              className="min-h-[36px] px-3 bg-black/55 hover:bg-white/10 border border-white/25 text-white/85 text-[11px] sm:text-[12px] font-mono-tabular tracking-wide inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            >
              <IconSkip className="w-3.5 h-3.5" />
              <span>Skip</span>
            </button>
          )}
          {diaryDays.length > 0 && !hud.prologueActive && (
            <button
              type="button"
              onClick={openDiary}
              className="min-h-[36px] px-2.5 sm:px-3 bg-black/55 hover:bg-white/10 border border-white/25 text-white/85 text-[11px] sm:text-[12px] font-mono-tabular tracking-wide inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              aria-label={`Diary (${diaryDays.length})`}
            >
              <IconJournal className="w-3.5 h-3.5" />
              <span>{diaryDays.length}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void toggleLandscapeFullscreen().then(setFull)}
            className="min-h-[36px] px-2.5 sm:px-3 bg-black/55 hover:bg-white/10 border border-white/25 text-white/85 text-[11px] sm:text-[12px] font-mono-tabular inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            aria-label={full ? 'Exit Fullscreen' : 'Enter Fullscreen'}
          >
            {full ? <IconFullscreenExit className="w-3.5 h-3.5" /> : <IconFullscreenEnter className="w-3.5 h-3.5" />}
            <span className="hidden md:inline">{full ? 'Exit Full' : 'Fullscreen'}</span>
          </button>
          <button
            type="button"
            onClick={() => onUpdateSettings({ ...settings, muted: !settings.muted })}
            className="min-h-[36px] px-2.5 sm:px-3 bg-black/55 hover:bg-white/10 border border-white/25 text-white/85 text-[11px] sm:text-[12px] font-mono-tabular inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
            aria-label={settings.muted ? 'Unmute Sound' : 'Mute Sound'}
          >
            {settings.muted ? <IconSoundOff className="w-3.5 h-3.5" /> : <IconSoundOn className="w-3.5 h-3.5" />}
            <span className="hidden md:inline">{settings.muted ? 'Muted' : 'Sound'}</span>
          </button>
          <button
            type="button"
            onClick={openMenu}
            className="min-h-[36px] px-2.5 sm:px-3 bg-black/55 hover:bg-white/10 border border-white/25 text-white/85 text-[11px] sm:text-[12px] font-mono-tabular tracking-wide inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
          >
            <IconMenu className="w-3.5 h-3.5" />
            <span>Menu</span>
          </button>
        </div>
      </div>

      {/* Responsive Touch Controls */}
      {showTouchControls && (
        <>
          <div
            className="pointer-events-none absolute rounded-full border border-white/35 bg-black/25 z-20 flex items-center justify-center"
            style={{
              width: geom.stickRadius * 2,
              height: geom.stickRadius * 2,
              left: stickRender.baseX - geom.stickRadius,
              top: stickRender.baseY - geom.stickRadius,
            }}
          >
            <div className="w-full h-full rounded-full border border-white/10 scale-[0.68]" />
            <span className="absolute top-1.5 w-0.5 h-2 bg-white/30" />
            <span className="absolute bottom-1.5 w-0.5 h-2 bg-white/30" />
            <span className="absolute left-1.5 h-0.5 w-2 bg-white/30" />
            <span className="absolute right-1.5 h-0.5 w-2 bg-white/30" />
          </div>
          <div
            className="pointer-events-none absolute rounded-full bg-white/30 border border-white/55 z-20"
            style={{
              width: geom.knobRadius * 2,
              height: geom.knobRadius * 2,
              left: stickRender.knobX - geom.knobRadius,
              top: stickRender.knobY - geom.knobRadius,
            }}
          />
          <div
            className={`pointer-events-none absolute rounded-full border flex flex-col items-center justify-center gap-0.5 z-20 transition-all ${
              hud.canInteract
                ? 'border-white bg-white/20 text-white'
                : 'border-white/30 bg-black/30 text-white/45'
            }`}
            style={{
              width: geom.buttonRadius * 2,
              height: geom.buttonRadius * 2,
              left: geom.btnX - geom.buttonRadius,
              top: geom.btnY - geom.buttonRadius,
            }}
          >
            <IconHand className="w-5 h-5" />
            <span className="text-[11px] font-medium tracking-[0.16em]">USE</span>
          </div>
        </>
      )}

      {/* Clean Interaction Prompt */}
      {hud.prompt && !hud.prologueActive && !pauseOpen && !diaryOpen && activeModal === null && (
        <div
          className="pointer-events-none absolute left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 bg-black/75 border border-white/30 text-[12px] sm:text-[14px] font-mono-tabular text-white inline-flex items-center gap-2 whitespace-nowrap"
          style={{ bottom: `${promptBottomPx}px` }}
        >
          {!showTouchControls && (
            <span className="text-[11px] px-1.5 py-0.5 border border-white/35 bg-white/10 text-white/90">
              E
            </span>
          )}
          <span>{hud.prompt}</span>
        </div>
      )}

      {/* Subtle Desktop Control Hint when idle */}
      {!showTouchControls && !hud.prologueActive && !hud.prompt && !hud.subtitle && !pauseOpen && !diaryOpen && activeModal === null && (
        <div
          className="pointer-events-none absolute left-1/2 -translate-x-1/2 z-10 text-[11px] sm:text-[12px] font-mono-tabular text-white/75 drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)] tracking-wide whitespace-nowrap"
          style={{ bottom: 'max(0.85rem, env(safe-area-inset-bottom, 0px))' }}
        >
          WASD Move · Mouse Look · E Use · Esc Menu
        </div>
      )}

      {/* Sleep / World Reveal fade overlay */}
      <div
        className={`pointer-events-none absolute inset-0 bg-black z-30 ${
          hud.fadeInstant ? '' : 'transition-opacity duration-[1200ms]'
        }`}
        style={{ opacity: hud.fadeOpacity }}
      />

      {/* Cinematic Subtitles & Sound Cues */}
      {hud.subtitle && !hud.prologueActive && (
        <div
          className="pointer-events-none absolute left-1/2 -translate-x-1/2 w-[92%] max-w-[740px] z-40 text-center"
          style={{ bottom: 'max(1.4rem, calc(env(safe-area-inset-bottom, 0px) + 1rem))' }}
        >
          <div className="inline-block bg-[#08090a]/82 border border-white/15 px-4 sm:px-5 py-2.5 text-white shadow-lg">
            {hud.subtitle.speaker && (
              <div className="text-[10px] sm:text-[11px] tracking-[0.16em] uppercase text-white/60 mb-1">
                {hud.subtitle.speaker}
              </div>
            )}
            <div
              className={`text-[15px] sm:text-[18px] leading-relaxed ${
                hud.subtitle.isAmbient ? 'italic text-white/75 text-[13px] sm:text-[15px]' : 'text-[#f4f4f2]'
              }`}
            >
              {hud.subtitle.text}
            </div>
          </div>
        </div>
      )}

      {/* Diary notification */}
      {hud.diaryNotice && !diaryOpen && activeModal === null && !pauseOpen && !hud.prologueActive && (
        <button
          type="button"
          onClick={openDiary}
          className="absolute left-1/2 -translate-x-1/2 z-40 px-4 sm:px-5 py-2 bg-[#090a0b]/90 hover:bg-black border border-white/40 text-white text-[13px] sm:text-[14px] tracking-wide inline-flex items-center gap-2 whitespace-nowrap cursor-pointer"
          style={{ bottom: 'max(3.5rem, calc(env(safe-area-inset-bottom, 0px) + 3rem))' }}
        >
          <IconJournal className="w-4 h-4" />
          <span>New diary entry written — press to read</span>
        </button>
      )}

      {/* All Interactive Watch Stations & Standing Orders */}
      <TaskModals
        modal={activeModal}
        day={hud.day}
        weather={hud.weather}
        barometerChecked={hud.barometerChecked}
        onBarometerChecked={() => engineRef.current?.markBarometerChecked()}
        onCompleteTask={(taskId, customDiaryEntry) => engineRef.current?.completeTask(taskId, customDiaryEntry)}
        onClose={() => setActiveModal(null)}
      />

      {/* Multi-entry Diary Modal */}
      {diaryOpen && activeDiaryDay !== undefined && (
        <div
          className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-3 sm:p-4"
          onClick={() => setDiaryOpen(false)}
        >
          <div
            className="w-full max-w-[560px] max-h-[92%] overflow-y-auto bg-[#121213] border border-white/25 p-5 sm:p-7 flex flex-col gap-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2.5">
                <IconJournal className="w-5 h-5 text-white/75" />
                <h2 className="font-display text-[24px] sm:text-[26px] leading-none">Keeper&apos;s Journal</h2>
              </div>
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

            <div className="font-display text-[18px] sm:text-[21px] leading-relaxed text-white/90">
              {hud.diaryEntries[activeDiaryDay]}
            </div>

            <button
              type="button"
              onClick={() => setDiaryOpen(false)}
              className="self-end min-h-[42px] px-5 bg-white/10 hover:bg-white/20 border border-white/25 text-[14px] inline-flex items-center gap-2 cursor-pointer"
            >
              <IconClose className="w-3.5 h-3.5" />
              <span>Close</span>
            </button>
          </div>
        </div>
      )}

      {/* In-Game Pause Menu */}
      {pauseOpen && !settingsOpen && (
        <div
          className="fixed inset-0 bg-black/75 flex items-center justify-center z-50 p-3 sm:p-4"
          onClick={() => setPauseOpen(false)}
        >
          <div
            className="w-full max-w-[340px] max-h-[92%] overflow-y-auto bg-[#0c0e12] border border-white/25 p-5 sm:p-6 flex flex-col gap-2.5 text-[#d8e0e7]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="border-b border-white/15 pb-3 mb-1">
              <div className="font-mono-tabular text-[11px] tracking-[0.16em] uppercase text-white/55">Day {hud.day}</div>
              <h2 className="font-old-english text-[26px] sm:text-[28px] leading-tight text-white">Watch Paused</h2>
            </div>

            <button
              type="button"
              onClick={() => setPauseOpen(false)}
              className="min-h-[42px] px-4 border border-white/45 bg-white/10 hover:bg-white/15 text-white font-mono-tabular text-[13px] inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <IconPlay className="w-3.5 h-3.5" />
              <span>Resume Watch</span>
            </button>
            <button
              type="button"
              onClick={openOrdersFromMenu}
              className="min-h-[42px] px-4 bg-black/45 hover:bg-white/10 border border-white/20 text-white/90 font-mono-tabular text-[13px] inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <IconDocument className="w-3.5 h-3.5" />
              <span>Standing Orders</span>
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="min-h-[42px] px-4 bg-black/45 hover:bg-white/10 border border-white/20 text-white/90 font-mono-tabular text-[13px] inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <IconSettings className="w-3.5 h-3.5" />
              <span>Settings</span>
            </button>
            {diaryDays.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setPauseOpen(false);
                  openDiary();
                }}
                className="min-h-[42px] px-4 bg-black/45 hover:bg-white/10 border border-white/20 text-white/90 font-mono-tabular text-[13px] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <IconJournal className="w-3.5 h-3.5" />
                <span>Read Diary ({diaryDays.length})</span>
              </button>
            )}
            <button
              type="button"
              onClick={onExitToMenu}
              className="min-h-[42px] px-4 bg-black/45 hover:bg-white/10 border border-white/15 text-white/65 hover:text-white font-mono-tabular text-[13px] inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <IconExitDoor className="w-3.5 h-3.5" />
              <span>Return to Title</span>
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
