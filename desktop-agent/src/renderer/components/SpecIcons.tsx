import React from 'react';
import { PixelDino } from './PixelDino';

export const ShieldLockIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="2.2 1.2 15.6 19.6"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <path
      d="M10 1.5L17.5 4.5V10.4C17.5 15.2 14.3 19.3 10 20.6C5.7 19.3 2.5 15.2 2.5 10.4V4.5L10 1.5Z"
      fill="#1B6B52"
    />
    <path
      d="M7.1 11.1L9.2 13.2L13.3 8.9"
      stroke="#F4F6FB"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const ThinArrow: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 20 14"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    aria-hidden="true"
  >
    <line x1="1" y1="7" x2="17.5" y2="7" stroke="#2F4375" strokeWidth="1.4" strokeLinecap="round" />
    <path
      d="M13 2.5L18 7L13 11.5"
      stroke="#2F4375"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const WifiOffIcon: React.FC<{ className?: string }> = ({ className = 'w-12 h-11' }) => (
  <svg viewBox="0 0 56 48" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
    <path
      d="M8 18C19.5 8 36.5 8 48 18"
      stroke="#8499C7"
      strokeWidth="3.2"
      strokeLinecap="round"
    />
    <path
      d="M14.5 24.5C22.2 17.8 33.8 17.8 41.5 24.5"
      stroke="#8499C7"
      strokeWidth="3.2"
      strokeLinecap="round"
    />
    <path
      d="M21 31C25 27.5 31 27.5 35 31"
      stroke="#8499C7"
      strokeWidth="3.2"
      strokeLinecap="round"
    />
    <circle cx="28" cy="37.5" r="2.6" fill="#17243D" />
    <line x1="44" y1="7" x2="12" y2="41" stroke="#17243D" strokeWidth="2.8" strokeLinecap="round" />
  </svg>
);

export const ConnectingMonitorIcon: React.FC<{ className?: string }> = ({
  className = 'w-16 h-13',
}) => (
  <svg viewBox="0 0 68 54" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
    <rect x="6" y="14" width="42" height="28" rx="3" fill="#B4BDDE" fillOpacity="0.45" stroke="#2F4375" strokeWidth="1.8" />
    <rect x="9.5" y="17.5" width="35" height="21" rx="1" fill="#F4F6FB" />
    <line x1="27" y1="42" x2="27" y2="48" stroke="#2F4375" strokeWidth="2" />
    <line x1="17" y1="49" x2="37" y2="49" stroke="#2F4375" strokeWidth="2.2" strokeLinecap="round" />
    <path
      d="M44 10C49.5 10 54 14.5 54 20"
      stroke="#516BA4"
      strokeWidth="2"
      strokeLinecap="round"
    />
    <path
      d="M44 5C52.3 5 59 11.7 59 20"
      stroke="#17243D"
      strokeWidth="2"
      strokeLinecap="round"
    />
  </svg>
);

export const RemoteDinoWindowIcon: React.FC<{ className?: string }> = ({
  className = 'w-20 h-14',
}) => (
  <div className={`relative ${className}`}>
    <svg viewBox="0 0 82 56" fill="none" xmlns="http://www.w3.org/2000/svg" className="w-full h-full" aria-hidden="true">
      <rect x="2" y="4" width="76" height="48" rx="4" fill="#F4F6FB" stroke="#17243D" strokeWidth="1.8" />
      <line x1="2" y1="14" x2="78" y2="14" stroke="#17243D" strokeWidth="1.4" />
      <circle cx="9" cy="9" r="1.5" fill="#2F4375" />
      <circle cx="15" cy="9" r="1.5" fill="#516BA4" />
      <circle cx="21" cy="9" r="1.5" fill="#8499C7" />
      <line x1="10" y1="45" x2="70" y2="45" stroke="#8499C7" strokeWidth="1" strokeDasharray="3 2" />
    </svg>

    <div className="absolute left-[26%] top-[33%] w-[36%]">
      <PixelDino pose="idle" className="w-full h-auto" color="#17243D" />
    </div>

    <svg
      viewBox="0 0 20 22"
      className="absolute right-[13%] bottom-[16%] w-[20%] h-auto"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <path
        d="M3 2L17 12L10.5 13.2L13.5 19.5L10.8 20.8L7.8 14.5L3 18.5V2Z"
        fill="#17243D"
        stroke="#F4F6FB"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </svg>
  </div>
);

export const KeyboardMouseIcon: React.FC<{ className?: string }> = ({
  className = 'w-20 h-12',
}) => (
  <svg viewBox="0.2 9.0 83.6 34.8" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
    {/* Keyboard shell */}
    <rect
      x="2"
      y="14"
      width="54"
      height="28"
      rx="3.5"
      fill="#E6EBF6"
      stroke="#17243D"
      strokeWidth="1.15"
    />
    {/* Compact crisp key grid with clear breathing room */}
    {[0, 1, 2].map((row) =>
      [0, 1, 2, 3, 4, 5].map((col) => (
        <rect
          key={`k-${row}-${col}`}
          x={7.4 + col * 7.8}
          y={18.2 + row * 4.5}
          width="4.2"
          height="2.7"
          rx="0.7"
          fill="#2F4375"
        />
      ))
    )}
    {/* Detached spacebar well below the letter rows */}
    <rect x="16.5" y="34.6" width="25" height="2.7" rx="0.9" fill="#2F4375" />

    {/* Ergonomic contoured mouse */}
    <path
      d="M73 10.6C78.7 10.6 82 14.3 82 20.4V29.8C82 36.7 78.2 42 73 42C67.8 42 64 36.7 64 29.8V20.4C64 14.3 67.3 10.6 73 10.6Z"
      fill="#E6EBF6"
      stroke="#17243D"
      strokeWidth="1.15"
    />
    {/* Subtle lighter click-button upper shell */}
    <path
      d="M73 11.4C77.9 11.4 81.1 14.7 81.1 20.3V22.5Q73 24.3 64.9 22.5V20.3C64.9 14.7 68.1 11.4 73 11.4Z"
      fill="#F4F6FB"
    />
    {/* Curved button seam & center split */}
    <path d="M64.2 22.6Q73 24.5 81.8 22.6" stroke="#17243D" strokeWidth="0.9" strokeLinecap="round" />
    <line x1="73" y1="10.8" x2="73" y2="14.2" stroke="#17243D" strokeWidth="0.9" />
    <line x1="73" y1="20.6" x2="73" y2="23.5" stroke="#17243D" strokeWidth="0.9" />
    {/* Sculpted scroll wheel */}
    <rect
      x="71.4"
      y="14.2"
      width="3.2"
      height="6.4"
      rx="1.6"
      fill="#2F4375"
      stroke="#17243D"
      strokeWidth="0.7"
    />
    {/* Subtle palm contour accent */}
    <path
      d="M68.6 34.4C70 36.1 71.4 36.8 73 36.8C74.6 36.8 76 36.1 77.4 34.4"
      stroke="#8499C7"
      strokeWidth="0.9"
      strokeLinecap="round"
    />
  </svg>
);

export const ScreenShareDevicesIcon: React.FC<{ className?: string }> = ({
  className = 'w-20 h-13',
}) => (
  <svg viewBox="0 0 82 56" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
    <rect x="4" y="6" width="56" height="38" rx="3" fill="#E6EBF6" stroke="#17243D" strokeWidth="1.7" />
    <rect x="8.5" y="10.5" width="47" height="29" rx="1" fill="#F4F6FB" stroke="#17243D" strokeWidth="1" />
    <line x1="32" y1="44" x2="32" y2="51" stroke="#17243D" strokeWidth="2" />
    <line x1="20" y1="51.5" x2="44" y2="51.5" stroke="#17243D" strokeWidth="2.2" strokeLinecap="round" />

    <rect x="15" y="16" width="26" height="17" rx="1.5" fill="#B4BDDE" fillOpacity="0.45" stroke="#2F4375" strokeWidth="1.2" />
    <path
      d="M25 27L31 21M31 21H26.5M31 21V25.5"
      stroke="#2F4375"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    />

    <rect x="53" y="18" width="22" height="35" rx="4" fill="#F4F6FB" stroke="#17243D" strokeWidth="1.7" />
    <rect x="56" y="22.5" width="16" height="25" rx="1" fill="#B4BDDE" fillOpacity="0.4" stroke="#2F4375" strokeWidth="0.9" />
    <line x1="61.5" y1="20.2" x2="66.5" y2="20.2" stroke="#17243D" strokeWidth="1.2" strokeLinecap="round" />
    <circle cx="64" cy="50" r="1.2" fill="#17243D" />
  </svg>
);

export const GuideAcceptIcon: React.FC<{ className?: string }> = ({ className = 'w-14 h-11' }) => (
  <svg viewBox="0 0 68 54" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
    <rect x="6" y="10" width="46" height="34" rx="4" fill="#F4F6FB" stroke="#17243D" strokeWidth="1.8" />
    <line x1="6" y1="19" x2="52" y2="19" stroke="#17243D" strokeWidth="1.4" />
    <rect x="12" y="25" width="22" height="3" rx="1.5" fill="#2F4375" />
    <rect x="12" y="31" width="16" height="2.6" rx="1.3" fill="#8499C7" />
    <circle cx="48" cy="36" r="11" fill="#2F4375" />
    <path
      d="M43.2 36.2L46.4 39.4L53 32.8"
      stroke="#F4F6FB"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const GuideEndSessionIcon: React.FC<{
  className?: string;
  hoverTone?: 'red' | 'none';
  active?: boolean;
  centered?: boolean;
}> = ({ className = 'w-14 h-11', hoverTone = 'none', active = false, centered = false }) => {
  const isRed = hoverTone === 'red';
  const monitorFillClass = active
    ? 'fill-[#DC2626] stroke-[#DC2626] transition-colors duration-150'
    : isRed
      ? 'fill-[#B4BDDE]/45 stroke-[#2F4375] transition-colors duration-150 group-hover:fill-[#DC2626] group-hover:stroke-[#DC2626]'
      : 'fill-[#B4BDDE]/45 stroke-[#2F4375]';
  const screenFillClass = active
    ? 'fill-[#DC2626] transition-colors duration-150'
    : isRed
      ? 'fill-[#F4F6FB] transition-colors duration-150 group-hover:fill-[#DC2626]'
      : 'fill-[#F4F6FB]';
  const standStrokeClass = active
    ? 'stroke-[#DC2626] transition-colors duration-150'
    : isRed
      ? 'stroke-[#2F4375] transition-colors duration-150 group-hover:stroke-[#DC2626]'
      : 'stroke-[#2F4375]';
  const powerStrokeClass = active
    ? 'stroke-[#F4F6FB] transition-colors duration-150'
    : isRed
      ? 'stroke-[#17243D] transition-colors duration-150 group-hover:stroke-[#F4F6FB]'
      : 'stroke-[#17243D]';

  return (
    <svg
      viewBox={centered ? '4.1 8.1 49.8 41.0' : '0 0 68 54'}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect
        x="6"
        y="10"
        width="46"
        height="30"
        rx="3.5"
        strokeWidth={centered ? 1.15 : 1.8}
        className={monitorFillClass}
      />
      <rect
        x="10"
        y="14"
        width="38"
        height="22"
        rx="1.5"
        className={screenFillClass}
      />
      <line
        x1="29"
        y1="40"
        x2="29"
        y2="46"
        strokeWidth={centered ? 1.25 : 2}
        className={standStrokeClass}
      />
      <line
        x1="19"
        y1="47"
        x2="39"
        y2="47"
        strokeWidth={centered ? 1.35 : 2.2}
        strokeLinecap="round"
        className={standStrokeClass}
      />
      <path
        d="M29 18.5V24"
        strokeWidth={centered ? 1.35 : 2}
        strokeLinecap="round"
        className={powerStrokeClass}
      />
      <path
        d="M24.2 20.8C22.8 22.1 22.3 24.1 22.9 26C23.6 28.3 25.9 30 29 30C32.1 30 34.4 28.3 35.1 26C35.7 24.1 35.2 22.1 33.8 20.8"
        strokeWidth={centered ? 1.3 : 1.9}
        strokeLinecap="round"
        className={powerStrokeClass}
      />
    </svg>
  );
};

export const GuidePickScreenIcon: React.FC<{ className?: string }> = ({ className = 'w-14 h-11' }) => (
  <svg viewBox="0 0 68 54" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
    <rect x="6" y="10" width="48" height="34" rx="4" fill="#F4F6FB" stroke="#17243D" strokeWidth="1.8" />
    <line x1="6" y1="19" x2="54" y2="19" stroke="#17243D" strokeWidth="1.4" />
    <rect x="11" y="23.5" width="17" height="14" rx="2" fill="#2F4375" fillOpacity="0.16" stroke="#2F4375" strokeWidth="1.5" />
    <rect x="14" y="26.5" width="11" height="4" rx="1" fill="#2F4375" />
    <rect x="32" y="23.5" width="17" height="14" rx="2" fill="#B4BDDE" fillOpacity="0.35" stroke="#8499C7" strokeWidth="1.3" />
    <path
      d="M44 33L57 41.5L51 42.6L53.8 48.2L51.3 49.4L48.5 43.8L44 47.4V33Z"
      fill="#17243D"
      stroke="#F4F6FB"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />
  </svg>
);

export const GuideControlGrantIcon: React.FC<{ className?: string }> = ({ className = 'w-14 h-11' }) => (
  <svg viewBox="0 0 68 54" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
    <rect x="5" y="16" width="38" height="22" rx="3" fill="#E6EBF6" stroke="#17243D" strokeWidth="1.7" />
    <rect x="9.5" y="21" width="5" height="3.5" rx="0.7" fill="#2F4375" />
    <rect x="16.5" y="21" width="5" height="3.5" rx="0.7" fill="#2F4375" />
    <rect x="23.5" y="21" width="5" height="3.5" rx="0.7" fill="#2F4375" />
    <rect x="30.5" y="21" width="7.5" height="3.5" rx="0.7" fill="#2F4375" />
    <rect x="12" y="28" width="22" height="3.5" rx="0.9" fill="#2F4375" />
    <rect x="46" y="13" width="15" height="26" rx="7.5" fill="#E6EBF6" stroke="#17243D" strokeWidth="1.7" />
    <line x1="46" y1="23" x2="61" y2="23" stroke="#17243D" strokeWidth="1.3" />
    <rect x="52.4" y="16.5" width="2.2" height="4.2" rx="1.1" fill="#2F4375" />
    <circle cx="51" cy="39" r="9.5" fill="#2F4375" />
    <path
      d="M46.8 39.2L49.5 41.9L55.2 36.2"
      stroke="#F4F6FB"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const GuideTroubleshootIcon: React.FC<{ className?: string }> = ({
  className = 'w-14 h-11',
}) => (
  <svg viewBox="0 0 68 54" fill="none" xmlns="http://www.w3.org/2000/svg" className={className} aria-hidden="true">
    <rect x="6" y="10" width="46" height="34" rx="4" fill="#F4F6FB" stroke="#17243D" strokeWidth="1.8" />
    <line x1="6" y1="19" x2="52" y2="19" stroke="#17243D" strokeWidth="1.4" />
    <rect x="12" y="25" width="18" height="3" rx="1.5" fill="#2F4375" />
    <rect x="12" y="31" width="13" height="2.6" rx="1.3" fill="#8499C7" />
    <circle cx="48" cy="36" r="11" fill="#2F4375" />
    <g transform="translate(48, 36) rotate(-45)">
      <rect x="-6.2" y="-1.35" width="8.2" height="2.7" rx="1.35" fill="#F4F6FB" />
      <path
        d="M1.1 -2.1 C2 -3.3 4 -3.6 5.4 -2.5 L6.1 -1.5 L3.4 -1.5 L2.7 -0.6 L2.7 0.6 L3.4 1.5 L6.1 1.5 L5.4 2.5 C4 3.6 2 3.3 1.1 2.1 Z"
        fill="#F4F6FB"
      />
    </g>
  </svg>
);
