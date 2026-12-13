import React, { useEffect, useRef, useState } from 'react';
import { AudioEngine } from '../game/audio';
import {
  STANDING_ORDERS_POSTSCRIPT,
  STANDING_ORDERS_SECTIONS,
  type DailyWeatherSpec,
  type InteractiveModalKind,
} from '../game/interactables';
import { IconClose, IconDocument, IconJournal, IconRotate } from './Icons';

export interface ActiveModalRequest {
  kind: InteractiveModalKind;
  taskId: string | null;
}

interface TaskModalsProps {
  modal: ActiveModalRequest | null;
  day: number;
  weather: DailyWeatherSpec;
  barometerChecked: boolean;
  onBarometerChecked: () => void;
  onCompleteTask: (taskId: string, customDiaryEntry?: string) => void;
  onClose: () => void;
}

export const TaskModals: React.FC<TaskModalsProps> = ({
  modal,
  day,
  weather,
  barometerChecked,
  onBarometerChecked,
  onCompleteTask,
  onClose,
}) => {
  if (!modal) return null;

  switch (modal.kind) {
    case 'orders':
      return (
        <OrdersModal
          onClose={() => {
            if (modal.taskId) onCompleteTask(modal.taskId);
            onClose();
          }}
        />
      );
    case 'barometer':
      return (
        <BarometerModal
          weather={weather}
          onConfirm={() => {
            onBarometerChecked();
            if (modal.taskId) onCompleteTask(modal.taskId);
            onClose();
          }}
          onClose={onClose}
        />
      );
    case 'lens':
      return (
        <LensCleaningModal
          onDone={() => {
            if (modal.taskId) onCompleteTask(modal.taskId);
            onClose();
          }}
          onClose={onClose}
        />
      );
    case 'oil':
      return (
        <OilAndWickModal
          onDone={() => {
            if (modal.taskId) onCompleteTask(modal.taskId);
            onClose();
          }}
          onClose={onClose}
        />
      );
    case 'clock':
      return (
        <ClockworkModal
          jammed={day >= 4}
          onDone={() => {
            if (modal.taskId) onCompleteTask(modal.taskId);
            onClose();
          }}
          onClose={onClose}
        />
      );
    case 'log':
      return (
        <LogbookModal
          day={day}
          weather={weather}
          barometerChecked={barometerChecked}
          onSubmit={(entryText) => {
            if (modal.taskId) onCompleteTask(modal.taskId, entryText);
            onClose();
          }}
          onClose={onClose}
        />
      );
    case 'store':
      return (
        <StoreInspectModal
          day={day}
          onDone={() => {
            if (modal.taskId) onCompleteTask(modal.taskId);
            onClose();
          }}
          onClose={onClose}
        />
      );
  }
};

/* -------------------------------------------------------------------------- */
/* 1. Standing Orders Broadsheet                                              */
/* -------------------------------------------------------------------------- */
const OrdersModal: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <div className="fixed inset-0 bg-black/82 flex items-center justify-center z-50 p-3 sm:p-5" onClick={onClose}>
    <div
      className="w-full max-w-[680px] max-h-[92%] overflow-y-auto bg-[#e6dfd0] text-[#171512] border-2 border-[#3c362c] shadow-[0_24px_60px_rgba(0,0,0,0.85)] p-4 sm:p-8"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="border border-[#50493c]/60 p-4 sm:p-6 flex flex-col gap-4">
        <div className="text-center border-b-2 border-[#2a251d] pb-3.5 flex flex-col items-center gap-1">
          <div className="text-[10px] sm:text-[11px] tracking-[0.22em] uppercase text-[#4b4337]">
            Northern Lighthouse Board · Edinburgh
          </div>
          <h2 className="font-blackletter text-[26px] sm:text-[32px] leading-tight text-[#141210]">
            Standing Orders for Keepers
          </h2>
          <div className="font-old-english text-[13px] sm:text-[14px] text-[#3a3329]">
            Station No. IV · Eilean Mòr · Winter Watch 1900
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3">
          {STANDING_ORDERS_SECTIONS.map((sec) => (
            <div key={sec.roman} className="border-b border-[#8e8473]/35 pb-2.5 last:border-b-0 last:pb-0">
              <div className="font-old-english text-[15px] sm:text-[16px] font-bold text-[#191612]">
                {sec.roman}. {sec.heading}
              </div>
              <p className="font-old-english text-[13px] sm:text-[15px] leading-relaxed text-[#2b261f]">
                {sec.body}
              </p>
            </div>
          ))}
        </div>

        <div className="border-t border-[#4b4337]/50 pt-3 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <p className="font-old-english italic text-[13px] leading-relaxed text-[#57241c] max-w-[460px]">
            {STANDING_ORDERS_POSTSCRIPT}
          </p>
          <div className="flex items-center gap-2.5 shrink-0 self-end">
            <div className="w-9 h-9 rounded-full bg-[#5a241b] border-2 border-[#39140e] flex items-center justify-center text-[#d8cbb4] font-blackletter text-[15px] select-none">
              IV
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-5 bg-[#1b1916] hover:bg-black text-[#f1eadc] text-[13px] sm:text-[14px] inline-flex items-center gap-2 cursor-pointer"
            >
              <IconDocument className="w-4 h-4" />
              <span>Fold Orders</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
);

/* -------------------------------------------------------------------------- */
/* 2. Wall Aneroid Barometer                                                  */
/* -------------------------------------------------------------------------- */
const BarometerModal: React.FC<{
  weather: DailyWeatherSpec;
  onConfirm: () => void;
  onClose: () => void;
}> = ({ weather, onConfirm, onClose }) => {
  const [tapped, setTapped] = useState(false);
  const [nudge, setNudge] = useState(0);

  const displayMb = weather.pressureMb + nudge;
  const norm = Math.max(0, Math.min(1, (displayMb - 960) / 70));
  const needleDeg = -120 + norm * 240;
  const refNorm = Math.max(0, Math.min(1, (1008 - 960) / 70));
  const refDeg = -120 + refNorm * 240;

  const tapGlass = () => {
    void AudioEngine.play('wind_clack', -10);
    setTapped(true);
    setNudge(-2);
    window.setTimeout(() => setNudge(0), 220);
  };

  return (
    <div className="fixed inset-0 bg-black/80 flex items-center justify-center z-50 p-3 sm:p-5" onClick={onClose}>
      <div
        className="w-full max-w-[460px] max-h-[92%] overflow-y-auto bg-[#121214] border border-white/25 p-5 sm:p-6 flex flex-col items-center gap-4 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-full flex items-center justify-between border-b border-white/10 pb-2.5">
          <div>
            <div className="text-[11px] uppercase tracking-[0.18em] text-white/55">Wall Instrument · Day {weather.day}</div>
            <h2 className="font-display text-[22px] leading-tight">Aneroid Barometer</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-white/60 hover:text-white cursor-pointer"
            aria-label="Close"
          >
            <IconClose className="w-4 h-4" />
          </button>
        </div>

        {/* Dial */}
        <div className="relative w-[210px] h-[210px] rounded-full bg-[#e3dccb] border-[7px] border-[#8b764d] shadow-inner flex items-center justify-center">
          <svg viewBox="0 0 200 200" className="w-full h-full">
            {Array.from({ length: 15 }).map((_, i) => {
              const deg = -120 + (i * 240) / 14 - 90;
              const rad = (deg * Math.PI) / 180;
              const r1 = i % 2 === 0 ? 74 : 79;
              const r2 = 88;
              return (
                <line
                  key={i}
                  x1={100 + Math.cos(rad) * r1}
                  y1={100 + Math.sin(rad) * r1}
                  x2={100 + Math.cos(rad) * r2}
                  y2={100 + Math.sin(rad) * r2}
                  stroke="#1f1b16"
                  strokeWidth={i % 2 === 0 ? 2.2 : 1.2}
                />
              );
            })}
            <text x="42" y="138" fontSize="9" fill="#5e2119" fontFamily="serif" fontWeight="bold">STORM</text>
            <text x="84" y="42" fontSize="9" fill="#2a241d" fontFamily="serif" fontWeight="bold">CHANGE</text>
            <text x="136" y="138" fontSize="9" fill="#2a241d" fontFamily="serif" fontWeight="bold">FAIR</text>
            <text x="100" y="128" textAnchor="middle" fontSize="13" fill="#171410" fontFamily="monospace" fontWeight="bold">
              {weather.pressureMb} mb
            </text>

            {/* Brass set-hand (yesterday's reference) */}
            <g transform={`rotate(${refDeg} 100 100)`}>
              <line x1="100" y1="100" x2="100" y2="30" stroke="#9e824c" strokeWidth="2.5" strokeDasharray="3 2" />
            </g>

            {/* Live steel pressure needle */}
            <g transform={`rotate(${needleDeg} 100 100)`} className="transition-transform duration-200 ease-out">
              <line x1="100" y1="112" x2="100" y2="24" stroke="#181512" strokeWidth="3.2" />
              <circle cx="100" cy="100" r="6" fill="#705a33" />
            </g>
          </svg>
        </div>

        <div className="w-full bg-white/5 border border-white/10 p-3 text-center flex flex-col gap-1">
          <div className="font-mono-tabular text-[18px] text-[#f4d7a1]">
            {weather.pressureMb} mb · <span className="text-[14px] text-white/85">{weather.tendency}</span>
          </div>
          <div className="text-[12px] text-white/65">{weather.skyNote}</div>
        </div>

        <div className="w-full flex items-center gap-2.5">
          <button
            type="button"
            onClick={tapGlass}
            className="flex-1 min-h-[42px] px-3 bg-white/10 hover:bg-white/15 border border-white/25 text-[13px] cursor-pointer"
          >
            {tapped ? 'Glass Tapped' : 'Tap Brass Glass'}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="flex-1 min-h-[42px] px-3 bg-[#f4f4f2] hover:bg-white text-black font-medium text-[13px] cursor-pointer"
          >
            Note Reading ({weather.pressureMb} mb)
          </button>
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 3. Interactive Fresnel Lens Cleaning (Swipe/Scrub Salt & Soot Patches)     */
/* -------------------------------------------------------------------------- */
interface SmudgeSpot {
  id: number;
  x: number;
  y: number;
  r: number;
  dirt: number;
}

const INITIAL_SMUDGES: SmudgeSpot[] = [
  { id: 1, x: 34, y: 28, r: 22, dirt: 1 },
  { id: 2, x: 64, y: 24, r: 20, dirt: 1 },
  { id: 3, x: 52, y: 48, r: 24, dirt: 1 },
  { id: 4, x: 25, y: 56, r: 21, dirt: 1 },
  { id: 5, x: 74, y: 58, r: 22, dirt: 1 },
  { id: 6, x: 40, y: 74, r: 20, dirt: 1 },
  { id: 7, x: 65, y: 76, r: 19, dirt: 1 },
];

const LensCleaningModal: React.FC<{ onDone: () => void; onClose: () => void }> = ({ onDone, onClose }) => {
  const [smudges, setSmudges] = useState<SmudgeSpot[]>(() => INITIAL_SMUDGES.map((s) => ({ ...s })));
  const [wiping, setWiping] = useState(false);
  const [ragPos, setRagPos] = useState<{ x: number; y: number } | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const sfxTimeRef = useRef(0);

  const avgClean =
    1 - smudges.reduce((acc, s) => acc + s.dirt, 0) / Math.max(1, smudges.length);
  const pct = Math.min(100, Math.round((avgClean / 0.94) * 100));
  const finished = pct >= 100;

  const scrubAt = (clientX: number, clientY: number) => {
    const rect = boxRef.current?.getBoundingClientRect();
    if (!rect) return;
    const px = ((clientX - rect.left) / rect.width) * 100;
    const py = ((clientY - rect.top) / rect.height) * 100;
    setRagPos({ x: px, y: py });

    let hitAny = false;
    setSmudges((prev) =>
      prev.map((s) => {
        if (s.dirt <= 0.02) return s;
        const d = Math.hypot(px - s.x, py - s.y);
        if (d < s.r + 8) {
          hitAny = true;
          return { ...s, dirt: Math.max(0, s.dirt - 0.16) };
        }
        return s;
      }),
    );

    const now = performance.now();
    if (hitAny && now - sfxTimeRef.current > 360) {
      sfxTimeRef.current = now;
      void AudioEngine.play('rag', -10);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/82 flex items-center justify-center z-50 p-3 sm:p-5" onClick={onClose}>
      <div
        className="w-full max-w-[460px] max-h-[92%] overflow-y-auto bg-[#121214] border border-white/25 p-5 sm:p-6 flex flex-col items-center gap-4 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-full flex items-center justify-between border-b border-white/10 pb-2.5">
          <div>
            <div className="text-[11px] uppercase tracking-[0.18em] text-white/55">Lantern Room · Fresnel Optic</div>
            <h2 className="font-display text-[22px] leading-tight">Clean the Lens</h2>
          </div>
          <button type="button" onClick={onClose} className="p-2 text-white/60 hover:text-white cursor-pointer">
            <IconClose className="w-4 h-4" />
          </button>
        </div>

        <p className="text-[13px] text-white/75 text-center">
          Rub across the glass prisms to wipe away sea salt and lamp soot.
        </p>

        {/* Interactive scrub pad */}
        <div
          ref={boxRef}
          onPointerDown={(e) => {
            setWiping(true);
            (e.currentTarget as HTMLDivElement).setPointerCapture?.(e.pointerId);
            scrubAt(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (wiping) scrubAt(e.clientX, e.clientY);
          }}
          onPointerUp={() => {
            setWiping(false);
            setRagPos(null);
          }}
          onPointerCancel={() => {
            setWiping(false);
            setRagPos(null);
          }}
          className="relative w-[220px] h-[220px] sm:w-[240px] sm:h-[240px] rounded-full border-4 border-[#967d4e] bg-gradient-to-br from-[#2a333b] via-[#1b2229] to-[#0f1317] overflow-hidden touch-none cursor-grab active:cursor-grabbing shadow-inner"
        >
          {/* Fresnel concentric rings */}
          <div className="pointer-events-none absolute inset-3 rounded-full border border-white/20" />
          <div className="pointer-events-none absolute inset-8 rounded-full border border-white/20" />
          <div className="pointer-events-none absolute inset-14 rounded-full border border-amber-200/35 bg-amber-300/10" />
          <div className="pointer-events-none absolute inset-y-0 left-1/2 w-1 -translate-x-1/2 bg-[#7b6742]/75" />
          <div className="pointer-events-none absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 bg-[#7b6742]/75" />

          {/* Clean gleam */}
          <div
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(255,215,140,0.42),transparent_68%)] transition-opacity duration-300"
            style={{ opacity: pct / 100 }}
          />

          {/* Salt & soot smudges */}
          {smudges.map((s) => (
            <div
              key={s.id}
              className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full blur-[5px]"
              style={{
                left: `${s.x}%`,
                top: `${s.y}%`,
                width: `${s.r * 1.9}%`,
                height: `${s.r * 1.6}%`,
                opacity: s.dirt * 0.92,
                background: 'radial-gradient(circle, rgba(195,198,190,0.85) 0%, rgba(75,78,76,0.72) 65%, transparent 100%)',
              }}
            />
          ))}

          {/* Chamois cloth indicator */}
          {ragPos && (
            <div
              className="pointer-events-none absolute w-10 h-10 -translate-x-1/2 -translate-y-1/2 rounded-full border border-amber-100/70 bg-[#d8ceb8]/40 backdrop-blur-[1px]"
              style={{ left: `${ragPos.x}%`, top: `${ragPos.y}%` }}
            />
          )}
        </div>

        <div className="w-full flex items-center justify-between text-[13px]">
          <span className="text-white/65">Prism Clarity</span>
          <span className="font-mono-tabular text-[#f4d7a1]">{pct}%</span>
        </div>

        <button
          type="button"
          disabled={!finished}
          onClick={onDone}
          className={`w-full min-h-[44px] px-4 text-[14px] font-medium transition-colors ${
            finished
              ? 'bg-[#f4f4f2] hover:bg-white text-black cursor-pointer'
              : 'bg-white/10 text-white/35 border border-white/10 cursor-not-allowed'
          }`}
        >
          {finished ? 'Finish Polishing Lens' : 'Wipe Remaining Salt Smudges'}
        </button>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 4. Interactive Paraffin & Wick Tending                                     */
/* -------------------------------------------------------------------------- */
const OilAndWickModal: React.FC<{ onDone: () => void; onClose: () => void }> = ({ onDone, onClose }) => {
  const [wickHeight, setWickHeight] = useState(18); // Target: 44..56
  const [oilLevel, setOilLevel] = useState(26); // Target: 72..88
  const [pouring, setPouring] = useState(false);

  const wickGood = wickHeight >= 44 && wickHeight <= 56;
  const oilGood = oilLevel >= 72 && oilLevel <= 88;
  const oilOver = oilLevel > 88;

  useEffect(() => {
    if (!pouring) return;
    void AudioEngine.play('oil', -10);
    const id = window.setInterval(() => {
      setOilLevel((prev) => Math.min(100, prev + 2.4));
    }, 60);
    return () => window.clearInterval(id);
  }, [pouring]);

  return (
    <div className="fixed inset-0 bg-black/82 flex items-center justify-center z-50 p-3 sm:p-5" onClick={onClose}>
      <div
        className="w-full max-w-[460px] max-h-[92%] overflow-y-auto bg-[#121214] border border-white/25 p-5 sm:p-6 flex flex-col gap-4 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
          <div>
            <div className="text-[11px] uppercase tracking-[0.18em] text-white/55">Lantern Burner</div>
            <h2 className="font-display text-[22px] leading-tight">Oil &amp; Wick Tending</h2>
          </div>
          <button type="button" onClick={onClose} className="p-2 text-white/60 hover:text-white cursor-pointer">
            <IconClose className="w-4 h-4" />
          </button>
        </div>

        {/* Wick Trim Control */}
        <div className="bg-white/5 border border-white/10 p-3.5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between text-[13px]">
            <span>1. Trim &amp; Raise Wick</span>
            <span className={`font-mono-tabular ${wickGood ? 'text-emerald-300' : 'text-amber-200/80'}`}>
              {wickGood ? 'Even Flame' : wickHeight < 44 ? 'Too Low' : 'Smoking High'}
            </span>
          </div>
          <div className="relative h-6 bg-black/50 border border-white/15 flex items-center px-2">
            <div className="absolute left-[44%] w-[12%] inset-y-0 bg-emerald-400/20 border-x border-emerald-400/50" />
            <input
              type="range"
              min={10}
              max={90}
              value={wickHeight}
              onChange={(e) => setWickHeight(Number(e.target.value))}
              className="w-full accent-[#e3b974] cursor-pointer relative z-10"
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-white/55">
            <span>Charred Low</span>
            <span>Target Zone (44–56)</span>
            <span>Flaring</span>
          </div>
        </div>

        {/* Paraffin Sight-Tube */}
        <div className="bg-white/5 border border-white/10 p-3.5 flex flex-col gap-2.5">
          <div className="flex items-center justify-between text-[13px]">
            <span>2. Paraffin Reservoir</span>
            <span
              className={`font-mono-tabular ${
                oilGood ? 'text-emerald-300' : oilOver ? 'text-red-300' : 'text-amber-200/80'
              }`}
            >
              {Math.round(oilLevel)}% {oilGood ? '· Full Mark' : oilOver ? '· Overfilled' : ''}
            </span>
          </div>

          <div className="relative h-8 bg-[#0a0b0d] border border-white/20 overflow-hidden">
            {/* Target Full Band 72..88% */}
            <div className="absolute left-[72%] w-[16%] inset-y-0 border-x-2 border-emerald-300/80 bg-emerald-400/15 z-10" />
            <div
              className={`h-full transition-all duration-75 ${
                oilOver ? 'bg-red-500/75' : 'bg-gradient-to-r from-[#8e6322] to-[#e2ab55]'
              }`}
              style={{ width: `${oilLevel}%` }}
            />
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onPointerDown={() => setPouring(true)}
              onPointerUp={() => setPouring(false)}
              onPointerLeave={() => setPouring(false)}
              onPointerCancel={() => setPouring(false)}
              className="flex-1 min-h-[42px] bg-[#2a2319] hover:bg-[#3a3022] border border-[#b99356]/50 text-[#f3dfb9] text-[13px] cursor-pointer select-none"
            >
              {pouring ? 'Pouring Paraffin...' : 'Hold to Pour Paraffin'}
            </button>
            {oilOver && (
              <button
                type="button"
                onClick={() => setOilLevel((prev) => Math.max(20, prev - 14))}
                className="min-h-[42px] px-3 bg-white/10 hover:bg-white/20 border border-white/25 text-[12px] cursor-pointer"
              >
                Drain Excess
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          disabled={!wickGood || !oilGood}
          onClick={onDone}
          className={`w-full min-h-[44px] px-4 text-[14px] font-medium transition-colors ${
            wickGood && oilGood
              ? 'bg-[#f4f4f2] hover:bg-white text-black cursor-pointer'
              : 'bg-white/10 text-white/35 border border-white/10 cursor-not-allowed'
          }`}
        >
          {wickGood && oilGood ? 'Set Burner & Seal Lamp' : 'Align Wick & Fill to Target Mark'}
        </button>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 5. Interactive Clockwork Escapement Winding                                */
/* -------------------------------------------------------------------------- */
const ClockworkModal: React.FC<{ jammed: boolean; onDone: () => void; onClose: () => void }> = ({
  jammed,
  onDone,
  onClose,
}) => {
  const [locksLeft, setLocksLeft] = useState(jammed ? 2 : 0);
  const [woundPct, setWoundPct] = useState(0);
  const [wheelDeg, setWheelDeg] = useState(0);

  const breakLock = () => {
    if (locksLeft <= 0) return;
    void AudioEngine.play('wind_clack', -6);
    setLocksLeft((p) => p - 1);
  };

  const turnCrank = () => {
    if (locksLeft > 0 || woundPct >= 100) return;
    void AudioEngine.play('wind_clack', -8);
    setWheelDeg((d) => d + 65);
    setWoundPct((p) => Math.min(100, p + 15));
  };

  const ready = woundPct >= 100;

  return (
    <div className="fixed inset-0 bg-black/82 flex items-center justify-center z-50 p-3 sm:p-5" onClick={onClose}>
      <div
        className="w-full max-w-[440px] max-h-[92%] overflow-y-auto bg-[#121214] border border-white/25 p-5 sm:p-6 flex flex-col items-center gap-4 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="w-full flex items-center justify-between border-b border-white/10 pb-2.5">
          <div>
            <div className="text-[11px] uppercase tracking-[0.18em] text-white/55">Escapement Cabinet</div>
            <h2 className="font-display text-[22px] leading-tight">Clockwork Weights</h2>
          </div>
          <button type="button" onClick={onClose} className="p-2 text-white/60 hover:text-white cursor-pointer">
            <IconClose className="w-4 h-4" />
          </button>
        </div>

        {/* Gear wheel + driving weight height */}
        <div className="w-full flex items-center justify-center gap-6 py-2">
          <div className="relative w-[132px] h-[132px] flex items-center justify-center">
            <svg
              viewBox="0 0 120 120"
              className="w-full h-full transition-transform duration-150"
              style={{ transform: `rotate(${wheelDeg}deg)` }}
            >
              <circle cx="60" cy="60" r="46" fill="none" stroke="#b6985e" strokeWidth="8" />
              <circle cx="60" cy="60" r="14" fill="#8f7442" />
              <line x1="60" y1="14" x2="60" y2="106" stroke="#b6985e" strokeWidth="5" />
              <line x1="14" y1="60" x2="106" y2="60" stroke="#b6985e" strokeWidth="5" />
              <circle cx="92" cy="60" r="7" fill="#e5c88f" />
            </svg>
          </div>

          <div className="flex flex-col items-center gap-1.5">
            <div className="text-[11px] text-white/55 uppercase tracking-wider">Weight</div>
            <div className="w-8 h-32 bg-black/60 border border-white/20 relative overflow-hidden">
              <div
                className="absolute bottom-0 inset-x-0 bg-[#9b8455] transition-all duration-150"
                style={{ height: `${woundPct}%` }}
              />
            </div>
            <div className="font-mono-tabular text-[13px] text-[#f4d7a1]">{woundPct}%</div>
          </div>
        </div>

        {locksLeft > 0 ? (
          <button
            type="button"
            onClick={breakLock}
            className="w-full min-h-[44px] px-4 bg-[#4a261e] hover:bg-[#5e3127] border border-red-300/40 text-red-100 text-[14px] cursor-pointer"
          >
            Gear Jammed by Sea Frost — Tap to Clear ({locksLeft} left)
          </button>
        ) : !ready ? (
          <button
            type="button"
            onClick={turnCrank}
            className="w-full min-h-[46px] px-4 bg-white/10 hover:bg-white/20 border border-white/35 text-white text-[14px] inline-flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98]"
          >
            <IconRotate className="w-4 h-4" />
            <span>Turn Brass Crank</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onDone}
            className="w-full min-h-[44px] px-4 bg-[#f4f4f2] hover:bg-white text-black font-medium text-[14px] cursor-pointer"
          >
            Lock Ratchet &amp; Resume Beam
          </button>
        )}
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 6. Interactive Keeper's Logbook Page                                       */
/* -------------------------------------------------------------------------- */
const LogbookModal: React.FC<{
  day: number;
  weather: DailyWeatherSpec;
  barometerChecked: boolean;
  onSubmit: (entryText: string) => void;
  onClose: () => void;
}> = ({ day, weather, barometerChecked, onSubmit, onClose }) => {
  const [selectedMb, setSelectedMb] = useState<number | null>(null);
  const [selectedSea, setSelectedSea] = useState<string | null>(null);
  const [selectedIncident, setSelectedIncident] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const handleSign = () => {
    if (selectedMb === null || selectedSea === null || selectedIncident === null) {
      setErrorMsg('Complete all three log entries before signing.');
      return;
    }
    if (selectedMb !== weather.pressureMb) {
      setErrorMsg('Pressure reading does not match the wall barometer.');
      return;
    }
    if (selectedSea !== weather.seaState || selectedIncident !== weather.incidentNote) {
      setErrorMsg('Record the actual sea and events from today’s watch.');
      return;
    }
    const entry = `Day ${day} · Barometer ${selectedMb} mb (${weather.tendency}). Sea: ${selectedSea}. ${selectedIncident}`;
    void AudioEngine.play('log', -8);
    onSubmit(entry);
  };

  return (
    <div className="fixed inset-0 bg-black/82 flex items-center justify-center z-50 p-3 sm:p-5" onClick={onClose}>
      <div
        className="w-full max-w-[600px] max-h-[92%] overflow-y-auto bg-[#e3dccb] text-[#181512] border-2 border-[#3e372c] p-5 sm:p-7 flex flex-col gap-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b-2 border-[#2a241b] pb-2.5">
          <div className="flex items-center gap-2">
            <IconJournal className="w-5 h-5 text-[#332c22]" />
            <div>
              <div className="text-[10px] uppercase tracking-[0.18em] text-[#574f41]">Keeper&apos;s Official Log</div>
              <h2 className="font-old-english text-[22px] sm:text-[24px] leading-tight">Day {day} Watch Entry</h2>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-2 text-[#473f33] hover:text-black cursor-pointer">
            <IconClose className="w-4 h-4" />
          </button>
        </div>

        <div
          className={`px-3 py-2 text-[12px] border ${
            barometerChecked
              ? 'bg-[#d5cebb] border-[#6b6252] text-[#221d16]'
              : 'bg-[#dfcfbe] border-[#8b4a3b] text-[#5e2318]'
          }`}
        >
          {barometerChecked
            ? `Wall barometer checked today: ${weather.pressureMb} mb (${weather.tendency}).`
            : 'Tip: Check the brass barometer on the ground-floor wall first to verify today’s millibar reading.'}
        </div>

        <div className="flex flex-col gap-3">
          <div>
            <div className="font-old-english text-[14px] font-bold mb-1.5">1. Barometer Reading</div>
            <div className="grid grid-cols-4 gap-2">
              {weather.pressureOptions.map((mb) => (
                <button
                  key={mb}
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setSelectedMb(mb);
                  }}
                  className={`min-h-[38px] font-mono-tabular text-[13px] border cursor-pointer ${
                    selectedMb === mb
                      ? 'bg-[#1b1916] text-[#f2ead8] border-[#1b1916]'
                      : 'bg-[#ebe5d6] text-[#221f1a] border-[#8a7f6d] hover:bg-[#ded6c3]'
                  }`}
                >
                  {mb} mb
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="font-old-english text-[14px] font-bold mb-1.5">2. Sea &amp; Surf</div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {weather.seaOptions.map((sea) => (
                <button
                  key={sea}
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setSelectedSea(sea);
                  }}
                  className={`min-h-[38px] px-2.5 py-1.5 text-[12px] sm:text-[13px] border text-left cursor-pointer ${
                    selectedSea === sea
                      ? 'bg-[#1b1916] text-[#f2ead8] border-[#1b1916]'
                      : 'bg-[#ebe5d6] text-[#221f1a] border-[#8a7f6d] hover:bg-[#ded6c3]'
                  }`}
                >
                  {sea}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="font-old-english text-[14px] font-bold mb-1.5">3. Watch Notes</div>
            <div className="flex flex-col gap-1.5">
              {weather.incidentOptions.map((note) => (
                <button
                  key={note}
                  type="button"
                  onClick={() => {
                    setErrorMsg('');
                    setSelectedIncident(note);
                  }}
                  className={`min-h-[38px] px-3 py-2 text-[12px] sm:text-[13px] border text-left cursor-pointer ${
                    selectedIncident === note
                      ? 'bg-[#1b1916] text-[#f2ead8] border-[#1b1916]'
                      : 'bg-[#ebe5d6] text-[#221f1a] border-[#8a7f6d] hover:bg-[#ded6c3]'
                  }`}
                >
                  {note}
                </button>
              ))}
            </div>
          </div>
        </div>

        {errorMsg && <div className="text-[12px] text-[#6d2219] font-medium">{errorMsg}</div>}

        <button
          type="button"
          onClick={handleSign}
          className="self-end min-h-[42px] px-6 bg-[#1b1916] hover:bg-black text-[#f4ede0] text-[13px] sm:text-[14px] cursor-pointer"
        >
          Sign &amp; Ink Entry
        </button>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 7. Underground Oil Store Inspection                                        */
/* -------------------------------------------------------------------------- */
const StoreInspectModal: React.FC<{ day: number; onDone: () => void; onClose: () => void }> = ({
  day,
  onDone,
  onClose,
}) => (
  <div className="fixed inset-0 bg-black/82 flex items-center justify-center z-50 p-3 sm:p-5" onClick={onClose}>
    <div
      className="w-full max-w-[460px] max-h-[92%] overflow-y-auto bg-[#121214] border border-white/25 p-5 sm:p-6 flex flex-col gap-4 text-white"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
        <div>
          <div className="text-[11px] uppercase tracking-[0.18em] text-white/55">Underground Vault · Day {day}</div>
          <h2 className="font-display text-[22px] leading-tight">Oil Store Inventory</h2>
        </div>
        <button type="button" onClick={onClose} className="p-2 text-white/60 hover:text-white cursor-pointer">
          <IconClose className="w-4 h-4" />
        </button>
      </div>

      <div className="bg-white/5 border border-white/10 p-3.5 text-[14px] leading-relaxed text-white/85 flex flex-col gap-2">
        <p>Three iron-hooped paraffin casks stand sealed. Supply sacks sit dry against the stone wall.</p>
        <p className="text-white/65 italic">
          Yet salt damp tracks down from the upper flagstone threshold, as though someone came down in wet boots during the night.
        </p>
      </div>

      <button
        type="button"
        onClick={onDone}
        className="w-full min-h-[44px] px-4 bg-[#f4f4f2] hover:bg-white text-black font-medium text-[14px] cursor-pointer"
      >
        Verify Store &amp; Close Ledger
      </button>
    </div>
  </div>
);
