import React, { useEffect, useRef, useState } from 'react';
import { AudioEngine } from '../game/audio';
import { getAdaptiveViewportSize, isFullscreen, toggleLandscapeFullscreen } from '../game/fullscreen';
import { FlannanGameEngine, type HudSnapshot } from '../game/gameEngine';
import type { GameSettings } from '../game/settings';
import type { SavedProgress } from '../game/story/stage';
import {
  IconExitDoor,
  IconFullscreenEnter,
  IconFullscreenExit,
  IconHand,
  IconJournal,
  IconLantern,
  IconMenu,
  IconPlay,
  IconSettings,
  IconSkip,
  IconSoundOff,
  IconSoundOn,
} from './Icons';
import { SettingsModal } from './SettingsModal';
import { ChoicePanel, TalkBox, DayCard, GestureHint, InkPage, JournalModal, SignalPanel } from './StoryOverlays';

interface GameViewProps {
  settings: GameSettings;
  continueWatch: boolean;
  startAt?: SavedProgress | null;
  onUpdateSettings: (next: GameSettings) => void;
  onExitToMenu: () => void;
}

const DEADZONE = 0.12;
const LEFT_ZONE = 0.42;

const BAR_BUTTON =
  'min-h-[40px] min-w-[40px] px-2.5 bg-black/35 hover:bg-white/10 border border-white/20 text-white/75 text-[12px] font-mono-tabular inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors';
const MENU_BUTTON =
  'min-h-[42px] px-4 bg-black/45 hover:bg-white/10 border border-white/20 text-white/85 font-mono-tabular text-[13px] inline-flex items-center gap-2.5 cursor-pointer transition-colors';

const EMPTY_HUD: HudSnapshot = {
  ready: false,
  fps: 60,
  worstMs: 16,
  drawCalls: 0,
  tris: 0,
  info: '',
  day: 1,
  objective: '',
  objectiveAt: '',
  work: null,
  choice: null,
  remaining: [],
  prompt: '',
  canInteract: false,
  lantern: null,
  subtitle: null,
  fade: { opacity: 1, seconds: 0 },
  card: null,
  page: null,
  signal: null,
  talk: null,
  scope: false,
  letterbox: false,
  skippable: false,
  playing: false,
  diary: [],
  papers: [],
  choices: {},
  exit: false,
};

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
  // The lantern sits just above the hand, close enough for the same thumb
  const lampRadius = Math.max(28, Math.round(buttonRadius * 0.7));
  const lampX = btnX + buttonRadius - lampRadius;
  const lampY = btnY - buttonRadius - lampRadius - 18;
  return { stickRadius, knobRadius, buttonRadius, stickBaseX, stickBaseY, btnX, btnY, lampRadius, lampX, lampY, vw, vh };
}

export const GameView: React.FC<GameViewProps> = ({
  settings,
  continueWatch,
  startAt = null,
  onUpdateSettings,
  onExitToMenu,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<FlannanGameEngine | null>(null);

  const [hud, setHud] = useState<HudSnapshot>(EMPTY_HUD);
  const [diaryOpen, setDiaryOpen] = useState(false);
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

  const usePointerRef = useRef<number | null>(null);
  const handPointerRef = useRef<number | null>(null);
  const guideRef = useRef<HTMLDivElement | null>(null);
  const guideArrowRef = useRef<SVGSVGElement | null>(null);
  const guideTextRef = useRef<HTMLSpanElement | null>(null);
  const handDotRef = useRef<HTMLDivElement | null>(null);
  const choosingRef = useRef(false);
  choosingRef.current = hud.choice !== null;
  const workingRef = useRef(false);
  workingRef.current = hud.work !== null;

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
  const paused = pauseOpen || diaryOpen || settingsOpen;
  pauseRef.current = paused;
  const overlaysRef = useRef({ settings: false, diary: false, pause: false, diaryCount: 0 });
  overlaysRef.current = {
    settings: settingsOpen,
    diary: diaryOpen,
    pause: pauseOpen,
    diaryCount: hud.diary.length + hud.papers.length,
  };

  useEffect(() => {
    document.body.dataset.state = pauseOpen || settingsOpen ? 'paused' : 'playing';
  }, [pauseOpen, settingsOpen]);

  // Pausing stops game time, the story and every sound, and lets go of whatever was held.
  useEffect(() => {
    engineRef.current?.setPaused(paused);
    if (paused) {
      keysRef.current.clear();
      stickRef.current.id = null;
      usePointerRef.current = null;
      if (document.pointerLockElement) document.exitPointerLock();
    }
  }, [paused]);

  // A phone call, a locked screen or another tab: pause rather than play on unheard.
  useEffect(() => {
    const onHide = () => {
      if (document.hidden && !overlaysRef.current.settings && !overlaysRef.current.diary) setPauseOpen(true);
    };
    document.addEventListener('visibilitychange', onHide);
    return () => document.removeEventListener('visibilitychange', onHide);
  }, []);

  useEffect(() => {
    if (hud.exit) onExitToMenu();
  }, [hud.exit]);

  useEffect(() => {
    const el = mountRef.current;
    const rootEl = rootRef.current;
    if (!el) return;
    const engine = new FlannanGameEngine(el, settings, continueWatch, setHud, startAt);
    engineRef.current = engine;
    // These two follow the picture frame by frame, so they are moved by hand rather than rendered.
    engine.onMarks = ({ guide, hand }) => {
      const g = guideRef.current;
      if (g) {
        // Near enough to reach, the prompt says the rest
        const near = guide && !guide.offscreen ? Math.min(1, Math.max(0, (guide.metres - 1.5) / 1.2)) : 1;
        g.style.opacity = guide ? String(near) : '0';
        if (guide) {
          g.style.left = `${guide.x * 100}%`;
          g.style.top = `${guide.y * 100}%`;
          if (guideArrowRef.current) {
            guideArrowRef.current.style.transform = `rotate(${guide.offscreen ? (guide.angle * 180) / Math.PI : 90}deg)`;
          }
          if (guideTextRef.current) guideTextRef.current.textContent = guide.offscreen ? '' : `${Math.max(1, Math.round(guide.metres))} m`;
        }
      }
      const h = handDotRef.current;
      if (h && hand) {
        h.style.left = `${hand.x * 100}%`;
        h.style.top = `${hand.y * 100}%`;
      }
    };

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
      const open = overlaysRef.current;
      if (!e.repeat && e.code === 'Escape') {
        // One layer at a time: settings, then the journal, then the pause menu.
        if (open.settings) setSettingsOpen(false);
        else if (open.diary) setDiaryOpen(false);
        else if (open.pause) setPauseOpen(false);
        else setPauseOpen(true);
        return;
      }
      if (!e.repeat && e.code === 'KeyJ' && !open.settings && !open.pause) {
        setDiaryOpen(!open.diary && open.diaryCount > 0);
        return;
      }
      if (pauseRef.current) return;
      if (choosingRef.current && (e.code === 'Digit1' || e.code === 'Digit2')) {
        engine.pick(e.code === 'Digit1' ? 0 : 1);
        return;
      }
      if (!e.repeat && ['KeyE', 'Enter', 'Space'].includes(e.code)) {
        engine.interactPressed();
      }
      if (!e.repeat && e.code === 'KeyF') engine.toggleLantern();
      keysRef.current.add(e.code);
      syncKeyboardMove();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
      if (['KeyE', 'Enter', 'Space'].includes(e.code)) engine.interactReleased();
      syncKeyboardMove();
    };

    const onMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement === el && !pauseRef.current) {
        if (workingRef.current) engine.handBy(e.movementX, e.movementY);
        else engine.lookBy(e.movementX, e.movementY);
      }
    };

    const onBlur = () => {
      keysRef.current.clear();
      engine.moveInput.set(0, 0);
      engine.interactReleased();
      engine.handUp();
    };

    // Losing pointer lock is how the browser reports Esc while playing with a mouse.
    const onLockChange = () => {
      if (!document.pointerLockElement && !pauseRef.current && !choosingRef.current && document.hasFocus()) setPauseOpen(true);
    };

    window.addEventListener('blur', onBlur);
    document.addEventListener('pointerlockchange', onLockChange);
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
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('pointerlockchange', onLockChange);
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

  // Two lines to pick between need a free mouse
  useEffect(() => {
    if (hud.choice && document.pointerLockElement) document.exitPointerLock();
  }, [hud.choice !== null]);

  const touchWanted = settings.touch_controls === 'on' || (settings.touch_controls === 'auto' && hasUsedTouch);
  const showTouchControls =
    hud.playing &&
    !paused &&
    !hud.page &&
    !hud.signal &&
    !hud.scope &&
    !hud.letterbox &&
    !hud.work &&
    !hud.choice &&
    touchWanted &&
    (!hud.talk || hud.talk.aside === true);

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

    if (hud.choice) return;

    // With work in front of him the whole screen is the thing under his hand; the button does it for him.
    if (hud.work) {
      safeCapturePointer(e.currentTarget as HTMLDivElement, e.pointerId);
      if (touchWanted && Math.hypot(x - geom.btnX, y - geom.btnY) <= geom.buttonRadius + 10) {
        usePointerRef.current = e.pointerId;
        engineRef.current?.interactPressed();
      } else if (handPointerRef.current === null) {
        handPointerRef.current = e.pointerId;
        if (document.pointerLockElement === mountRef.current) engineRef.current?.handDown(null);
        else engineRef.current?.handDown(x / geom.vw, y / geom.vh);
      }
      return;
    }

    // A page or the signal lamp takes the whole screen as its button.
    if (hud.page || hud.signal || (hud.talk && hud.canInteract) || (hud.card && hud.canInteract)) {
      usePointerRef.current = e.pointerId;
      engineRef.current?.interactPressed();
      safeCapturePointer(e.currentTarget as HTMLDivElement, e.pointerId);
      return;
    }

    if (showTouchControls && Math.hypot(x - geom.btnX, y - geom.btnY) <= geom.buttonRadius + 14) {
      usePointerRef.current = e.pointerId;
      engineRef.current?.interactPressed();
      safeCapturePointer(e.currentTarget as HTMLDivElement, e.pointerId);
      return;
    }

    if (showTouchControls && hud.lantern && Math.hypot(x - geom.lampX, y - geom.lampY) <= geom.lampRadius + 9) {
      engineRef.current?.toggleLantern();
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
    if (handPointerRef.current === e.pointerId) {
      if (document.pointerLockElement !== mountRef.current) engineRef.current?.handTo(x / geom.vw, y / geom.vh);
    } else if (stickRef.current.id === e.pointerId) {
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
    if (handPointerRef.current === e.pointerId) {
      handPointerRef.current = null;
      engineRef.current?.handUp();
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
    if (usePointerRef.current === e.pointerId) {
      usePointerRef.current = null;
      engineRef.current?.interactReleased();
    }
    if (lookPointerRef.current.id === e.pointerId) {
      lookPointerRef.current.id = null;
    }
  };

  const openMenu = () => setPauseOpen(true);
  const journalCount = hud.diary.length + hud.papers.length;
  const promptBottomPx = showTouchControls ? Math.max(88, Math.min(124, Math.round(geom.vh * 0.235))) : 78;
  const overlayText = hud.page !== null || hud.signal !== null || hud.card !== null || hud.choice !== null;

  return (
    <div ref={rootRef} className="relative w-full h-full bg-black overflow-hidden select-none">
      <div
        ref={mountRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="absolute inset-0 w-full h-full touch-none"
      />

      {/* The brass tube around the telescope's glass */}
      {hud.scope && (
        <div
          className="pointer-events-none absolute inset-0 z-15"
          style={{
            background:
              'radial-gradient(circle at 50% 50%, transparent 0, transparent 41vh, rgba(2,4,6,0.75) 42.5vh, #010203 45vh)',
          }}
        />
      )}

      {/* Letterbox for the scenes that are not his to control */}
      {(['top', 'bottom'] as const).map((side) => (
        <div
          key={side}
          className="pointer-events-none absolute left-0 right-0 bg-black z-25 transition-transform duration-[1400ms]"
          style={{
            [side]: 0,
            height: '10.5%',
            transform: hud.letterbox ? 'none' : `translateY(${side === 'top' ? '-101%' : '101%'})`,
          }}
        />
      ))}

      {/* Crosshair */}
      {hud.playing && !paused && !overlayText && !hud.scope && !hud.letterbox && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center z-10">
          <div
            className={`rounded-full transition-all duration-150 ${
              hud.canInteract ? 'w-2 h-2 bg-white ring-4 ring-white/20' : 'w-1 h-1 bg-white/55'
            }`}
          />
        </div>
      )}

      {/* The way to the next piece of work */}
      <div
        ref={guideRef}
        className={`pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-0.5 ${
          paused || overlayText || hud.scope || hud.letterbox || hud.work ? 'invisible' : ''
        }`}
        style={{ opacity: 0 }}
      >
        <svg ref={guideArrowRef} width="18" height="18" viewBox="0 0 18 18" className="guide-mark">
          <path d="M5 3 L13 9 L5 15" fill="none" stroke="rgba(4,8,12,0.75)" strokeWidth="5" />
          <path d="M5 3 L13 9 L5 15" fill="none" stroke="#e9f1f6" strokeWidth="2.2" />
        </svg>
        <span
          ref={guideTextRef}
          className="font-mono-tabular text-[11px] leading-none text-[#e9f1f6] drop-shadow-[0_1px_3px_rgba(0,0,0,1)]"
        />
      </div>

      {/* Work under his hand */}
      {hud.work && !paused && (
        <>
          <GestureHint work={hud.work} touch={touchWanted} />
          {!touchWanted && (
            <div
              ref={handDotRef}
              className="pointer-events-none absolute z-20 w-3 h-3 -ml-1.5 -mt-1.5 rounded-full border border-white/80 bg-white/15"
              style={{ left: '50%', top: '50%' }}
            />
          )}
          {touchWanted && (
            <div
              className="pointer-events-none absolute rounded-full border border-white/45 bg-black/25 text-white/80 flex items-center justify-center z-20"
              style={{
                width: geom.buttonRadius * 2,
                height: geom.buttonRadius * 2,
                left: geom.btnX - geom.buttonRadius,
                top: geom.btnY - geom.buttonRadius,
              }}
            >
              <IconHand className="w-6 h-6" />
            </div>
          )}
        </>
      )}

      {/* Top bar: what is left to do, and three quiet buttons */}
      <div
        className="pointer-events-none absolute left-4 right-4 sm:left-8 sm:right-8 z-45 flex items-start justify-between gap-3"
        style={{ top: 'max(0.75rem, env(safe-area-inset-top, 0px))' }}
      >
        <div className="min-w-0 flex flex-col gap-1 text-[#d4dde5] drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]">
          {settings.show_debug && (
            <div className="font-mono-tabular text-[10px] sm:text-[11px] text-white/70 leading-snug whitespace-pre-line">
              {`${hud.fps} fps · worst ${hud.worstMs} ms\ndraws ${hud.drawCalls} · tris ${hud.tris}\n${hud.info}`}
            </div>
          )}
          {hud.objective && !overlayText && !hud.scope && !hud.letterbox && (
            <div
              key={hud.objective}
              className="objective-in max-w-[30rem] pr-4 leading-snug"
            >
              <div className="font-old-english text-[17px] sm:text-[19px] text-[#eef4f8]">{hud.objective}</div>
              {hud.objectiveAt && <div className="mt-0.5 text-[12px] sm:text-[13px] text-[#b4c2cd]">{hud.objectiveAt}</div>}
            </div>
          )}
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
          {hud.skippable && (
            <button type="button" onClick={() => engineRef.current?.skip()} className={BAR_BUTTON}>
              <IconSkip className="w-3.5 h-3.5" />
              <span>Skip</span>
            </button>
          )}
          {!hud.letterbox && !hud.page && (
            <>
              {journalCount > 0 && (
                <button type="button" onClick={() => setDiaryOpen(true)} className={BAR_BUTTON} aria-label="Journal">
                  <IconJournal className="w-3.5 h-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={() => void toggleLandscapeFullscreen().then(setFull)}
                className={BAR_BUTTON}
                aria-label={full ? 'Exit Fullscreen' : 'Enter Fullscreen'}
              >
                {full ? <IconFullscreenExit className="w-3.5 h-3.5" /> : <IconFullscreenEnter className="w-3.5 h-3.5" />}
              </button>
            </>
          )}
          <button type="button" onClick={openMenu} className={BAR_BUTTON} aria-label="Menu">
            <IconMenu className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Touch controls */}
      {showTouchControls && (
        <>
          <div
            className="pointer-events-none absolute rounded-full border border-white/25 bg-black/15 z-20"
            style={{
              width: geom.stickRadius * 2,
              height: geom.stickRadius * 2,
              left: stickRender.baseX - geom.stickRadius,
              top: stickRender.baseY - geom.stickRadius,
            }}
          />
          <div
            className="pointer-events-none absolute rounded-full bg-white/25 border border-white/45 z-20"
            style={{
              width: geom.knobRadius * 2,
              height: geom.knobRadius * 2,
              left: stickRender.knobX - geom.knobRadius,
              top: stickRender.knobY - geom.knobRadius,
            }}
          />
          <div
            className={`pointer-events-none absolute rounded-full border flex items-center justify-center z-20 transition-all ${
              hud.canInteract ? 'border-white bg-white/20 text-white' : 'border-white/20 bg-black/15 text-white/35'
            }`}
            style={{
              width: geom.buttonRadius * 2,
              height: geom.buttonRadius * 2,
              left: geom.btnX - geom.buttonRadius,
              top: geom.btnY - geom.buttonRadius,
            }}
          >
            <IconHand className="w-6 h-6" />
          </div>
          {hud.lantern && (
            <div
              className={`pointer-events-none absolute rounded-full border flex items-center justify-center z-20 transition-colors ${
                hud.lantern === 'lit'
                  ? 'border-white/80 bg-white/20 text-white'
                  : hud.lantern === 'needed'
                    ? 'lantern-needed bg-black/30 text-white/90'
                    : 'border-white/20 bg-black/15 text-white/40'
              }`}
              style={{
                width: geom.lampRadius * 2,
                height: geom.lampRadius * 2,
                left: geom.lampX - geom.lampRadius,
                top: geom.lampY - geom.lampRadius,
              }}
            >
              <IconLantern className="w-6 h-6" lit={hud.lantern === 'lit'} />
            </div>
          )}
        </>
      )}

      {/* With a keyboard, the lantern key is shown only when he needs it */}
      {!showTouchControls && hud.lantern === 'needed' && !paused && !overlayText && !hud.scope && !hud.letterbox && (
        <div className="pointer-events-none absolute right-8 bottom-8 z-20 inline-flex items-center gap-2 text-[13px] font-mono-tabular text-white/75">
          <span className="lantern-needed text-[11px] px-1.5 py-0.5 border bg-black/40 text-white/90">F</span>
          <span>Light the lantern</span>
        </div>
      )}

      {/* Prompt */}
      {hud.prompt && !paused && !overlayText && (
        <div
          className="pointer-events-none absolute left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 bg-black/65 border border-white/25 text-[13px] sm:text-[14px] font-mono-tabular text-white inline-flex items-center gap-2 whitespace-nowrap"
          style={{ bottom: `${promptBottomPx}px` }}
        >
          {!showTouchControls && (
            <span className="text-[11px] px-1.5 py-0.5 border border-white/35 bg-white/10 text-white/90">E</span>
          )}
          <span>{hud.prompt}</span>
        </div>
      )}

      {/* Fade to black */}
      <div
        className="pointer-events-none absolute inset-0 bg-black z-30"
        style={{ opacity: hud.fade.opacity, transition: `opacity ${hud.fade.seconds}s ease-in-out` }}
      />

      {!hud.ready && (
        <div className="pointer-events-none absolute inset-0 z-40 flex items-end justify-center pb-10 font-old-english text-[15px] text-white/45">
          The sea is up. One moment.
        </div>
      )}

      {hud.card && <DayCard card={hud.card} />}
      {hud.talk && !paused && <TalkBox talk={hud.talk} keys={!touchWanted} onPick={(i) => engineRef.current?.pick(i)} />}
      {hud.choice && !hud.talk && !paused && (
        <ChoicePanel
          choice={hud.choice}
          signal={hud.signal !== null}
          keys={!touchWanted}
          onPick={(i) => engineRef.current?.pick(i)}
        />
      )}
      {hud.page && <InkPage page={hud.page} choosing={hud.choice !== null} />}
      {hud.signal && <SignalPanel signal={hud.signal} touch={hasUsedTouch} raised={hud.choice !== null} />}

      {/* Subtitles */}
      {hud.subtitle && !paused && (
        <div
          className="pointer-events-none absolute left-1/2 -translate-x-1/2 w-[92%] max-w-[700px] z-40 text-center"
          style={{ bottom: 'max(1.1rem, calc(env(safe-area-inset-bottom, 0px) + 0.8rem))' }}
        >
          {hud.subtitle.kind === 'voice' ? (
            <div className="inline-block px-4 py-1.5 bg-black/55 text-[16px] sm:text-[19px] leading-snug text-[#f2f5f7]">
              <span className="text-white/50 mr-2">{hud.subtitle.speaker}</span>
              {hud.subtitle.text}
            </div>
          ) : (
            <div
              key={hud.subtitle.text}
              className={`thought-in inline-block px-3 leading-snug drop-shadow-[0_1px_5px_rgba(0,0,0,1)] ${
                hud.subtitle.kind === 'thought'
                  ? 'text-[17px] sm:text-[20px] font-medium text-[#eaf0f4]'
                  : 'text-[14px] sm:text-[15px] text-white/65'
              }`}
            >
              {hud.subtitle.text}
            </div>
          )}
        </div>
      )}

      {diaryOpen && (
        <JournalModal diary={hud.diary} papers={hud.papers} choices={hud.choices} onClose={() => setDiaryOpen(false)} />
      )}

      {/* Pause */}
      {pauseOpen && !settingsOpen && !diaryOpen && (
        <div
          className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-3"
          onClick={() => setPauseOpen(false)}
        >
          <div
            className="w-full max-w-[620px] max-h-full overflow-y-auto touch-pan-y grid grid-cols-1 sm:grid-cols-[1.1fr_1fr] gap-x-8 gap-y-4 p-4 sm:p-6 text-[#d8e0e7]"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h2 className="font-old-english text-[30px] leading-none text-white">Day {hud.day}</h2>
              {hud.remaining.length > 0 && (
                <ul className="mt-3 flex flex-col gap-1 font-old-english text-[16px] sm:text-[17px] text-white/70">
                  {hud.remaining.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              )}
            </div>
            <div className="flex flex-col gap-2">
              <button type="button" onClick={() => setPauseOpen(false)} className={`${MENU_BUTTON} border-white/45 bg-white/10 text-white`}>
                <IconPlay className="w-3.5 h-3.5" />
                <span>Resume</span>
              </button>
              {journalCount > 0 && (
                <button type="button" onClick={() => setDiaryOpen(true)} className={MENU_BUTTON}>
                  <IconJournal className="w-3.5 h-3.5" />
                  <span>Journal</span>
                </button>
              )}
              <button type="button" onClick={() => setSettingsOpen(true)} className={MENU_BUTTON}>
                <IconSettings className="w-3.5 h-3.5" />
                <span>Settings</span>
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, muted: !settings.muted })}
                className={MENU_BUTTON}
              >
                {settings.muted ? <IconSoundOff className="w-3.5 h-3.5" /> : <IconSoundOn className="w-3.5 h-3.5" />}
                <span>{settings.muted ? 'Sound is off' : 'Sound is on'}</span>
              </button>
              <button type="button" onClick={onExitToMenu} className={MENU_BUTTON}>
                <IconExitDoor className="w-3.5 h-3.5" />
                <span>Leave the island</span>
              </button>
            </div>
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
