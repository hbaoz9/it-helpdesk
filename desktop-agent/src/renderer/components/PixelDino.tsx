import React from 'react';

export type DinoPose = 'idle' | 'run' | 'jump';

interface PixelDinoProps {
  pose?: DinoPose;
  className?: string;
  color?: string;
  showSpeedLines?: boolean;
  showJumpMarks?: boolean;
}

/**
 * Crisp pixel-grid T-Rex silhouette matching Chrome Dino / SmartDesk concept art.
 * Coordinate grid: 24x26 logical pixels.
 */
export const PixelDino: React.FC<PixelDinoProps> = ({
  pose = 'idle',
  className = '',
  color = '#25292E',
  showSpeedLines = false,
  showJumpMarks = false,
}) => {
  const headAndBody: Array<[number, number, number, number]> = [
    [12, 1, 9, 1],
    [11, 2, 11, 1],
    [11, 3, 11, 1],
    [11, 4, 11, 1],
    [11, 5, 11, 1],
    [11, 6, 6, 1],
    [11, 7, 9, 1],
    [9, 8, 6, 1],
    [8, 9, 7, 1],
    [7, 10, 8, 1],
    [6, 11, 9, 1],
    [5, 12, 10, 1],
    [4, 13, 11, 1],
    [15, 11, 2, 1],
    [16, 12, 1, 1],
    [1, 10, 1, 2],
    [2, 11, 1, 3],
    [3, 12, 1, 3],
    [4, 14, 10, 1],
    [5, 15, 9, 1],
    [6, 16, 7, 1],
    [7, 17, 5, 1],
  ];

  const legsByPose: Record<DinoPose, Array<[number, number, number, number]>> = {
    idle: [
      [7, 18, 2, 2],
      [7, 20, 1, 2],
      [7, 22, 2, 1],
      [11, 18, 2, 2],
      [11, 20, 1, 2],
      [11, 22, 2, 1],
    ],
    run: [
      [6, 18, 2, 2],
      [5, 20, 2, 1],
      [11, 18, 2, 2],
      [12, 20, 1, 2],
      [12, 22, 2, 1],
    ],
    jump: [
      [7, 18, 2, 2],
      [8, 20, 2, 1],
      [11, 18, 2, 1],
      [12, 19, 2, 1],
    ],
  };

  const viewBox = showSpeedLines ? '-9 0 33 26' : showJumpMarks ? '0 0 24 28' : '0 0 24 25';

  return (
    <svg
      viewBox={viewBox}
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      {showSpeedLines && (
        <g stroke={color} strokeWidth="1.2" strokeLinecap="round" opacity="0.8">
          <line x1="-7" y1="11" x2="-2" y2="11" />
          <line x1="-8" y1="14" x2="-1" y2="14" />
          <line x1="-6" y1="17" x2="-2" y2="17" />
        </g>
      )}

      <g fill={color}>
        {headAndBody.map(([x, y, w, h], idx) => (
          <rect key={`b-${idx}`} x={x} y={y} width={w} height={h} />
        ))}
        {legsByPose[pose].map(([x, y, w, h], idx) => (
          <rect key={`l-${idx}`} x={x} y={y} width={w} height={h} />
        ))}
      </g>

      <rect x="14" y="3" width="1.5" height="1.5" fill="#F4F6FB" />

      {showJumpMarks && (
        <g stroke={color} strokeWidth="1.2" strokeLinecap="round" opacity="0.75">
          <line x1="6" y1="24" x2="4" y2="26.5" />
          <line x1="10" y1="24" x2="10" y2="27" />
          <line x1="14" y1="24" x2="16" y2="26.5" />
        </g>
      )}
    </svg>
  );
};
