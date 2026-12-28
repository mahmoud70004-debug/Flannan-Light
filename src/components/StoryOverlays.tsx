import React, { useState } from 'react';
import { DAYS, DOCS } from '../game/story/script';
import type { CardView, PageView, SignalView } from '../game/story/stage';
import { IconClose } from './Icons';

/** The title over black at the start of each day. */
export const DayCard: React.FC<{ card: CardView }> = ({ card }) => (
  <div className="pointer-events-none absolute inset-0 z-40 flex flex-col items-center justify-center px-8 text-center">
    <div className="card-in font-old-english text-[17px] sm:text-[20px] text-[#8fa3b1]">{card.over}</div>
    <div
      className={`card-in-late mt-2 font-old-english text-[#e6edf2] leading-[1.25] max-w-[24em] ${
        card.title.length > 40 ? 'text-[21px] sm:text-[27px]' : 'text-[34px] sm:text-[46px]'
      }`}
    >
      {card.title}
    </div>
  </div>
);

/** A sheet of paper held up to the eyes. The whole screen is its button. */
export const InkPage: React.FC<{ page: PageView }> = ({ page }) => {
  const isLog = page.kind === 'log';
  const isDiary = page.kind === 'diary';
  const ink = isLog || isDiary;
  // Fit the hand to the sheet: every page must be whole on a phone held sideways.
  const w = Math.min(660, window.innerWidth - 24) - 60;
  const h = Math.min(520, window.innerHeight - 24) - (page.tail ? 175 : 125);
  const breaks = page.body.split('\n').length - 1;
  const area = page.body.length + breaks * 22;
  const size = Math.max(13, Math.min(ink ? 28 : 21, Math.sqrt((w * h) / (area * (ink ? 0.92 : 0.68)))));
  return (
    <div
      className={`pointer-events-none absolute inset-0 z-40 flex items-center justify-center p-3 sm:p-6 ${
        isDiary ? 'bg-black' : 'bg-black/70'
      }`}
    >
      <div
        className={`page-in relative w-full max-w-[660px] max-h-full overflow-hidden px-6 py-5 sm:px-8 sm:py-6 ${
          isDiary ? 'text-[#c9d6df]' : 'paper text-[#12171b]'
        }`}
      >
        <div className={`font-old-english text-[15px] sm:text-[17px] ${isDiary ? 'text-[#7d92a1]' : 'text-[#12171b]/60'}`}>
          {page.heading}
        </div>
        <div
          className={`mt-2 sm:mt-3 whitespace-pre-line ${ink ? 'font-hand' : 'font-old-english'} leading-[1.36]`}
          style={{ fontSize: `${size}px` }}
        >
          {/* the unwritten part keeps its place, so the page never jumps */}
          <span>{page.body.slice(0, page.shown)}</span>
          <span className="opacity-0">{page.body.slice(page.shown)}</span>
        </div>
        {page.tail && (
          <div className="mt-3 sm:mt-5 font-hand-other text-[25px] sm:text-[34px] leading-[1.2] min-h-[1.3em]">
            {page.tail.slice(0, page.tailShown)}
          </div>
        )}
        <div
          className={`mt-3 sm:mt-5 min-h-[1.5em] text-right font-mono-tabular text-[13px] ${
            isDiary ? 'text-white/45' : 'text-[#12171b]/60'
          }`}
        >
          {page.hint}
        </div>
      </div>
    </div>
  );
};

/** Lamp signals, read letter by letter. */
export const SignalPanel: React.FC<{ signal: SignalView; touch: boolean }> = ({ signal, touch }) => (
  <div className="pointer-events-none absolute inset-x-0 bottom-0 z-40 px-6 pb-6 sm:pb-10 pt-12 bg-gradient-to-t from-black/85 to-transparent text-center font-mono-tabular text-[17px] sm:text-[22px] tracking-[0.14em]">
    <div className="min-h-[1.5em] text-[#e9f1f6]">{signal.incoming}</div>
    {signal.outgoingFull && (
      <div className="min-h-[1.5em] mt-1.5">
        <span className="text-[#e9f1f6]">{signal.outgoing}</span>
        <span className="text-white/25">{signal.outgoingFull.slice(signal.outgoing.length)}</span>
      </div>
    )}
    <div className="min-h-[1.5em] mt-1.5 text-[#e9f1f6]">{signal.answer}</div>
    <div className="min-h-[1.4em] text-[13px] tracking-normal text-white/55">
      {signal.sending ? (touch ? 'Hold anywhere to send' : 'Hold E to send') : ''}
    </div>
  </div>
);

/** Work in progress, drawn around the crosshair. */
export const HoldRing: React.FC<{ value: number; cycle: number; cycles: number }> = ({ value, cycle, cycles }) => {
  const r = 17;
  const c = 2 * Math.PI * r;
  return (
    <div className="flex flex-col items-center gap-1.5 translate-y-[7px]">
      <svg width="44" height="44" viewBox="0 0 44 44" className="-rotate-90">
        <circle cx="22" cy="22" r={r} fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="2.5" />
        <circle
          cx="22"
          cy="22"
          r={r}
          fill="none"
          stroke="rgba(255,255,255,0.92)"
          strokeWidth="2.5"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - value)}
        />
      </svg>
      <div className="flex gap-1.5 h-1.5">
        {cycles > 1 &&
          Array.from({ length: cycles }, (_, i) => (
            <span key={i} className={`w-1.5 h-1.5 rounded-full ${i < cycle ? 'bg-white' : 'bg-white/25'}`} />
          ))}
      </div>
    </div>
  );
};

/** Christopher's diary, and what he has found of the man before him. */
export const JournalModal: React.FC<{ diary: number[]; papers: string[]; onClose: () => void }> = ({
  diary,
  papers,
  onClose,
}) => {
  const days = [...diary].filter((d) => DAYS[d]?.diary).sort((a, b) => a - b);
  const found = DOCS.filter((d) => papers.includes(d.id));
  const [pick, setPick] = useState<string>(days.length ? `d${days[days.length - 1]}` : (found[0]?.id ?? ''));
  const doc = found.find((d) => d.id === pick);
  const day = pick.startsWith('d') ? Number(pick.slice(1)) : NaN;
  const body = doc ? doc.body : (DAYS[day]?.diary ?? '');
  const tab = (active: boolean) =>
    `text-left px-3 min-h-[38px] shrink-0 font-old-english text-[15px] cursor-pointer ${
      active ? 'bg-white/15 text-white' : 'text-white/60 hover:text-white'
    }`;
  return (
    <div className="fixed inset-0 z-50 bg-black/90 flex p-3 sm:p-6 gap-4 text-[#d5dfe6]" onClick={onClose}>
      <div className="w-[34%] max-w-[250px] overflow-y-auto touch-pan-y flex flex-col" onClick={(e) => e.stopPropagation()}>
        {days.map((d) => (
          <button key={d} type="button" className={tab(pick === `d${d}`)} onClick={() => setPick(`d${d}`)}>
            Day {d}
          </button>
        ))}
        {found.map((d) => (
          <button key={d.id} type="button" className={tab(pick === d.id)} onClick={() => setPick(d.id)}>
            {d.title}
          </button>
        ))}
      </div>
      <div className="flex-1 min-w-0 overflow-y-auto touch-pan-y pt-1 pr-12" onClick={(e) => e.stopPropagation()}>
        <div
          className={`whitespace-pre-line max-w-[34em] ${
            doc ? 'font-old-english text-[18px] sm:text-[21px] leading-[1.45]' : 'font-hand text-[23px] sm:text-[28px] leading-[1.38]'
          }`}
        >
          {body}
        </div>
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label="Close journal"
        className="absolute top-3 right-3 w-11 h-11 inline-flex items-center justify-center border border-white/25 text-white/80 cursor-pointer"
      >
        <IconClose className="w-4 h-4" />
      </button>
    </div>
  );
};
