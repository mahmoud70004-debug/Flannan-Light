import React, { useState } from 'react';
import { DAYS, diaryText, DOCS } from '../game/story/script';
import type { CardView, ChoiceView, PageView, SignalView, TalkView, WorkGesture, WorkView } from '../game/story/stage';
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
export const InkPage: React.FC<{ page: PageView; choosing: boolean }> = ({ page, choosing }) => {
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
      className={`pointer-events-none absolute inset-0 z-40 flex justify-center p-3 sm:p-6 ${choosing ? 'items-start' : 'items-center'} ${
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
export const SignalPanel: React.FC<{ signal: SignalView; touch: boolean; raised: boolean }> = ({ signal, touch, raised }) => (
  <div className={`pointer-events-none absolute inset-x-0 bottom-0 z-40 px-6 ${raised ? 'pb-[136px] sm:pb-[156px]' : 'pb-6 sm:pb-10'} pt-12 bg-gradient-to-t from-black/85 to-transparent text-center font-mono-tabular text-[17px] sm:text-[22px] tracking-[0.14em]`}>
    <div className="min-h-[1.5em] text-[#e9f1f6]">{signal.incoming}</div>
    {signal.outgoingFull && (
      <div className="min-h-[1.5em] mt-1.5">
        <span className="text-[#e9f1f6]">{signal.outgoing}</span>
        <span className="text-white/25">{signal.outgoingFull.slice(signal.outgoing.length)}</span>
      </div>
    )}
    <div className="min-h-[1.5em] mt-1.5 text-[#e9f1f6]">{signal.answer}</div>
    <div className="min-h-[1.4em] text-[13px] tracking-normal text-white/55">
      {signal.sending ? (touch ? 'Tap to flash each letter' : 'Press E to flash each letter') : ''}
    </div>
  </div>
);

/** The movement itself, drawn once over the thing it is meant for. */
const GESTURES: Record<WorkGesture, { path: string; seconds: number }> = {
  wipe: { path: 'M-62,-26 L62,-26 L-62,2 L62,2 L-62,30 L62,30', seconds: 3.4 },
  circle: { path: 'M54,0 A54,54 0 1 1 -54,0 A54,54 0 1 1 54,0', seconds: 1.7 },
  stroke: { path: 'M6,-44 L-6,44', seconds: 1.5 },
  swipe: { path: 'M-66,8 L66,-12', seconds: 0.95 },
  reach: { path: '', seconds: 1 },
  tilt: { path: 'M0,-42 L0,48', seconds: 1.7 },
  tap: { path: '', seconds: 0.8 },
  pull: { path: 'M0,-46 L0,50', seconds: 1.5 },
};

export const GestureHint: React.FC<{ work: WorkView; touch: boolean }> = ({ work, touch }) => {
  const g = GESTURES[work.gesture];
  return (
    <div
      className="pointer-events-none absolute inset-0 z-20 transition-opacity duration-700"
      style={{ opacity: work.going ? 0 : 1 }}
    >
      <svg
        key={work.gesture}
        className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[190px] h-[190px]"
        viewBox="-80 -80 160 160"
      >
        {g.path && (
          <>
            <path d={g.path} fill="none" stroke="rgba(4,8,12,0.5)" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
            <path
              d={g.path}
              fill="none"
              stroke="rgba(233,241,246,0.6)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="1 7"
            />
            <circle r="9" fill="rgba(233,241,246,0.92)" stroke="rgba(4,8,12,0.6)" strokeWidth="2">
              <animateMotion dur={`${g.seconds}s`} repeatCount="indefinite" path={g.path} />
            </circle>
          </>
        )}
        {work.gesture === 'tap' && (
          <>
            <circle r="9" fill="rgba(233,241,246,0.92)" stroke="rgba(4,8,12,0.6)" strokeWidth="2">
              <animate attributeName="r" values="12;8;12" dur="0.8s" repeatCount="indefinite" />
            </circle>
            <circle r="12" fill="none" stroke="rgba(233,241,246,0.8)" strokeWidth="2">
              <animate attributeName="r" values="10;30" dur="0.8s" repeatCount="indefinite" />
              <animate attributeName="opacity" values="0.8;0" dur="0.8s" repeatCount="indefinite" />
            </circle>
          </>
        )}
      </svg>
      <div className="absolute left-1/2 -translate-x-1/2 bottom-[21%] px-3.5 py-1.5 bg-black/65 text-center whitespace-nowrap">
        <div className="text-[15px] sm:text-[17px] text-white">{work.text}</div>
        <div className="mt-0.5 text-[12px] text-white/60">
          {work.gesture === 'tap'
            ? touch
              ? ''
              : 'Click, or press E'
            : touch
              ? 'or hold the hand button'
              : 'Hold the mouse button, or hold E'}
        </div>
      </div>
    </div>
  );
};

/** Two lines, and he may write only one. */
export const ChoicePanel: React.FC<{
  choice: ChoiceView;
  signal: boolean;
  keys: boolean;
  onPick: (i: 0 | 1) => void;
}> = ({ choice, signal, keys, onPick }) => (
  <div className="absolute inset-x-0 bottom-0 z-45 flex flex-col items-center gap-2 px-4 pb-5 sm:pb-9 pointer-events-none">
    {choice.options.map((text, i) => (
      <button
        key={text}
        type="button"
        onClick={() => onPick(i as 0 | 1)}
        className={`page-in pointer-events-auto w-full max-w-[560px] min-h-[52px] px-5 py-2 border border-white/40 bg-[#070b0f]/92 hover:bg-[#1a242c] active:bg-[#24313b] text-[#eef4f8] cursor-pointer inline-flex items-center justify-center gap-3 ${
          signal ? 'font-mono-tabular tracking-[0.12em] text-[16px] sm:text-[18px]' : 'font-hand text-[18px] sm:text-[21px]'
        }`}
      >
        {keys && <span className="font-mono-tabular tracking-normal text-[12px] px-1.5 py-0.5 border border-white/35 text-white/80">{i + 1}</span>}
        <span>{text}</span>
      </button>
    ))}
  </div>
);

/** What is said below. It is not heard; it is only there, in a frame, in the colour of the place. */
export const TalkBox: React.FC<{ talk: TalkView; keys: boolean; onPick: (i: 0 | 1) => void }> = ({ talk, keys, onPick }) => {
  const over = talk.shown >= talk.text.length;
  return (
    <div
      className="absolute inset-x-0 bottom-0 z-45 flex flex-col items-center gap-2 px-4 pointer-events-none font-below"
      style={{ paddingBottom: 'max(0.9rem, env(safe-area-inset-bottom, 0px))' }}
    >
      <div className={`talk-frame relative w-full ${talk.aside ? 'max-w-[420px]' : 'max-w-[600px]'} px-6 py-3 sm:px-9 sm:py-4 text-center text-[25px] sm:text-[31px] leading-[1.02] text-balance`}>
        <span>{talk.text.slice(0, talk.shown)}</span>
        <span className="opacity-0">{talk.text.slice(talk.shown)}</span>
        {over && !talk.replies && !talk.aside && <span className="talk-next absolute right-2.5 bottom-2" aria-hidden />}
      </div>
      {talk.replies && (
        <div className="w-full max-w-[600px] grid grid-cols-2 gap-2">
          {talk.replies.map((r, i) => (
            <button
              key={r}
              type="button"
              onClick={() => onPick(i as 0 | 1)}
              className="talk-reply pointer-events-auto min-h-[46px] px-3 py-1 text-[22px] sm:text-[26px] leading-[1] cursor-pointer"
            >
              {keys && <span className="mr-2 opacity-60">{i + 1}</span>}
              {r}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

/** Christopher's diary, and what he has found of the man before him. */
export const JournalModal: React.FC<{
  diary: number[];
  papers: string[];
  choices: Record<number, 0 | 1>;
  onClose: () => void;
}> = ({
  diary,
  papers,
  choices,
  onClose,
}) => {
  const days = [...diary].filter((d) => DAYS[d]?.diary).sort((a, b) => a - b);
  const found = DOCS.filter((d) => papers.includes(d.id));
  const [pick, setPick] = useState<string>(days.length ? `d${days[days.length - 1]}` : (found[0]?.id ?? ''));
  const doc = found.find((d) => d.id === pick);
  const day = pick.startsWith('d') ? Number(pick.slice(1)) : NaN;
  const body = doc ? doc.body : diaryText(day, choices);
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
