import React from 'react';

interface IconProps {
  className?: string;
}

export const IconSoundOn: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="square" strokeLinejoin="miter" className={className} aria-hidden="true">
    <path d="M4 9.5h4l5-4.5v14l-5-4.5H4z" />
    <path d="M16.5 8.5a5 5 0 0 1 0 7" />
    <path d="M19 6a8.5 8.5 0 0 1 0 12" />
  </svg>
);

export const IconSoundOff: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="square" strokeLinejoin="miter" className={className} aria-hidden="true">
    <path d="M4 9.5h4l5-4.5v14l-5-4.5H4z" />
    <path d="M16.5 9.5l5 5" />
    <path d="M21.5 9.5l-5 5" />
  </svg>
);

export const IconFullscreenEnter: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="square" strokeLinejoin="miter" className={className} aria-hidden="true">
    <path d="M4 9V4h5" />
    <path d="M15 4h5v5" />
    <path d="M20 15v5h-5" />
    <path d="M9 20H4v-5" />
  </svg>
);

export const IconFullscreenExit: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="square" strokeLinejoin="miter" className={className} aria-hidden="true">
    <path d="M9 4v5H4" />
    <path d="M15 4v5h5" />
    <path d="M15 20v-5h5" />
    <path d="M9 20v-5H4" />
  </svg>
);

export const IconMenu: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="square" className={className} aria-hidden="true">
    <path d="M4 6.5h16" />
    <path d="M4 12h12" />
    <path d="M4 17.5h16" />
  </svg>
);

export const IconJournal: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="square" strokeLinejoin="miter" className={className} aria-hidden="true">
    <path d="M6 4h12v16H6z" />
    <path d="M9.5 4v16" />
    <path d="M12.5 8.5h3" />
    <path d="M12.5 12h3" />
  </svg>
);

export const IconSettings: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="square" className={className} aria-hidden="true">
    <path d="M4 7h6m4 0h6" />
    <circle cx="12" cy="7" r="2" />
    <path d="M4 12h10m4 0h2" />
    <circle cx="16" cy="12" r="2" />
    <path d="M4 17h4m4 0h8" />
    <circle cx="10" cy="17" r="2" />
  </svg>
);

export const IconSkip: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="square" strokeLinejoin="miter" className={className} aria-hidden="true">
    <path d="M5 6l6.5 6L5 18V6z" />
    <path d="M13 6l6.5 6L13 18V6z" />
  </svg>
);

export const IconClose: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="square" className={className} aria-hidden="true">
    <path d="M6 6l12 12" />
    <path d="M18 6L6 18" />
  </svg>
);

export const IconChevronLeft: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="square" strokeLinejoin="miter" className={className} aria-hidden="true">
    <path d="M15 5l-7 7 7 7" />
  </svg>
);

export const IconChevronRight: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="square" strokeLinejoin="miter" className={className} aria-hidden="true">
    <path d="M9 5l7 7-7 7" />
  </svg>
);

export const IconPlay: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="square" strokeLinejoin="miter" className={className} aria-hidden="true">
    <path d="M7 5l11 7-11 7V5z" />
  </svg>
);

export const IconEye: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="square" strokeLinejoin="miter" className={className} aria-hidden="true">
    <path d="M2.5 12s3.8-6 9.5-6 9.5 6 9.5 6-3.8 6-9.5 6-9.5-6-9.5-6z" />
    <circle cx="12" cy="12" r="2.5" />
  </svg>
);

export const IconHand: React.FC<IconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="square" strokeLinejoin="miter" className={className} aria-hidden="true">
    <path d="M12 3.5v8.5" />
    <path d="M9 6.5v5.5" />
    <path d="M15 6.5v5.5" />
    <path d="M6.5 11.5V16a5.5 5.5 0 0 0 11 0v-5.5" />
  </svg>
);

export const IconLantern: React.FC<IconProps & { lit?: boolean }> = ({ className = 'w-5 h-5', lit = false }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="square" strokeLinejoin="miter" className={className} aria-hidden="true">
    <path d="M8.5 7a3.5 3.5 0 0 1 7 0" />
    <path d="M7.5 8.5h9" />
    <path d="M8.5 8.5v10M15.5 8.5v10" />
    <path d="M6.5 20h11v-1.5h-11z" />
    <path d="M12 11.2c1.5 1.7 1.9 2.5 1.9 3.4a1.9 1.9 0 0 1-3.8 0c0-.9.4-1.7 1.9-3.4z" fill={lit ? 'currentColor' : 'none'} />
  </svg>
);

export const IconBeacon: React.FC<IconProps> = ({ className = 'w-3.5 h-3.5' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="square" strokeLinejoin="miter" className={className} aria-hidden="true">
    <path d="M9 20l1.5-10h3L15 20H9z" />
    <path d="M9.5 6.5h5v3.5h-5z" />
    <path d="M12 3.5l-2.5 3h5L12 3.5z" />
    <path d="M16 8l5-2v4l-5-2z" fill="currentColor" stroke="none" opacity="0.45" />
  </svg>
);

export const IconRotate: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="square" strokeLinejoin="miter" className={className} aria-hidden="true">
    <path d="M4.5 10.5A7.5 7.5 0 1 1 6.2 17" />
    <path d="M4.5 5.5v5h5" />
  </svg>
);

export const IconExitDoor: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="square" strokeLinejoin="miter" className={className} aria-hidden="true">
    <path d="M14 4H6v16h8" />
    <path d="M11 12h9" />
    <path d="M16.5 8.5L20 12l-3.5 3.5" />
  </svg>
);

export const IconDocument: React.FC<IconProps> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="square" strokeLinejoin="miter" className={className} aria-hidden="true">
    <path d="M6 3.5h8.5L18.5 7.5V20.5H6z" />
    <path d="M14.5 3.5v4h4" />
    <path d="M9 11h6.5" />
    <path d="M9 14.5h6.5" />
    <path d="M9 18h4" />
  </svg>
);

