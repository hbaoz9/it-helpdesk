interface SmartDeskLogoProps {
  size?: number;
  variant?: 'sidebar' | 'light' | 'bare';
  className?: string;
}

// Exact 3D isometric lattice (u, v, z) projected into a 1:1 square 100x100 viewBox
const SX = 10.6;
const SY = 8.1;
const DZ = 11.6;

function rawProject(u: number, v: number, z = 0): [number, number] {
  return [(u - v) * SX, (u + v) * SY + z * DZ];
}

// Compute exact bounding-box center so the 3D "S" sits dead-center at (50, 50)
const EXTREMES: Array<[number, number]> = [
  rawProject(0, 0, 0),
  rawProject(2.65, 0, 0),
  rawProject(3.0, 1.44, 0),
  rawProject(3.0, 3.8, 1),
  rawProject(0.35, 3.8, 1),
  rawProject(0, 2.36, 1),
];
const MIN_X = Math.min(...EXTREMES.map((p) => p[0]));
const MAX_X = Math.max(...EXTREMES.map((p) => p[0]));
const MIN_Y = Math.min(...EXTREMES.map((p) => p[1]));
const MAX_Y = Math.max(...EXTREMES.map((p) => p[1]));
const CX = (MIN_X + MAX_X) / 2;
const CY = (MIN_Y + MAX_Y) / 2;

function pt(u: number, v: number, z = 0): string {
  const [x, y] = rawProject(u, v, z);
  return `${(50 + x - CX).toFixed(2)},${(50 + y - CY).toFixed(2)}`;
}

function poly(coords: Array<[number, number, number?]>): string {
  return coords.map(([u, v, z = 0]) => pt(u, v, z)).join(' ');
}

const POLY_INNER_UPPER_SHADOW = poly([
  [0.92, 0.92, 0],
  [0.92, 1.44, 0],
  [0.92, 1.44, 1],
  [0.92, 0.92, 1],
]);

const POLY_TOP_HOOK_FRONT = poly([
  [0.92, 0.92, 0],
  [2.65, 0.92, 0],
  [2.65, 0.92, 1],
  [0.92, 0.92, 1],
]);

const POLY_TOP_HOOK_ENDCAP = poly([
  [2.65, 0, 0],
  [2.65, 0.92, 0],
  [2.65, 0.92, 1],
  [2.65, 0, 1],
]);

const POLY_BLUE_TOP = poly([
  [0, 0, 0],
  [2.65, 0, 0],
  [2.65, 0.92, 0],
  [0.92, 0.92, 0],
  [0.92, 1.44, 0],
  [1.5, 1.44, 0],
  [1.5, 2.36, 0],
  [0, 2.36, 0],
]);

const POLY_MID_FRONT_BLUE = poly([
  [0, 2.36, 0],
  [1.5, 2.36, 0],
  [1.5, 2.36, 1],
  [0, 2.36, 1],
]);

const POLY_MID_FRONT_WHITE = poly([
  [1.5, 2.36, 0],
  [2.08, 2.36, 0],
  [2.08, 2.36, 1],
  [1.5, 2.36, 1],
]);

const POLY_WHITE_TOP = poly([
  [1.5, 1.44, 0],
  [3.0, 1.44, 0],
  [3.0, 3.8, 0],
  [0.35, 3.8, 0],
  [0.35, 2.88, 0],
  [2.08, 2.88, 0],
  [2.08, 2.36, 0],
  [1.5, 2.36, 0],
]);

const POLY_RIGHT_OUTER_WALL = poly([
  [3.0, 1.44, 0],
  [3.0, 3.8, 0],
  [3.0, 3.8, 1],
  [3.0, 1.44, 1],
]);

const POLY_BOTTOM_FRONT_WALL = poly([
  [0.35, 3.8, 0],
  [3.0, 3.8, 0],
  [3.0, 3.8, 1],
  [0.35, 3.8, 1],
]);

export default function SmartDeskLogo({
  size = 34,
  variant = 'sidebar',
  className,
}: SmartDeskLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={{ display: 'block', flexShrink: 0 }}
      aria-hidden="true"
    >
      {variant === 'sidebar' && (
        <rect
          x="2"
          y="2"
          width="96"
          height="96"
          rx="22"
          fill="#121216"
          stroke="#232329"
          strokeWidth="2"
        />
      )}
      {variant === 'light' && (
        <rect
          x="2"
          y="2"
          width="96"
          height="96"
          rx="22"
          fill="#09090B"
          stroke="#27272A"
          strokeWidth="2"
        />
      )}

      {/* Back-to-front isometric 3D planes */}
      <polygon points={POLY_INNER_UPPER_SHADOW} fill="#172554" />
      <polygon points={POLY_TOP_HOOK_FRONT} fill="#2563EB" />
      <polygon points={POLY_TOP_HOOK_ENDCAP} fill="#1D4ED8" />
      <polygon points={POLY_BLUE_TOP} fill="#3B82F6" />
      <polygon points={POLY_MID_FRONT_BLUE} fill="#2563EB" />
      <polygon points={POLY_MID_FRONT_WHITE} fill="#D4D4D8" />
      <polygon points={POLY_WHITE_TOP} fill="#FFFFFF" />
      <polygon points={POLY_RIGHT_OUTER_WALL} fill="#CBD5E1" />
      <polygon points={POLY_BOTTOM_FRONT_WALL} fill="#E4E4E7" />
    </svg>
  );
}
