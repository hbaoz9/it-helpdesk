import React, { useEffect, useRef, useState } from 'react';

interface LoginViewProps {
  initialApiBaseUrl?: string;
  initialEmail?: string;
  externalError?: string | null;
  onSubmit: (credentials: {
    apiBaseUrl: string;
    email: string;
    password: string;
  }) => Promise<void>;
}

const PX = 2;
const DINO_SCALE = 2.4;
const DINO_LOGICAL_W = 22;
const DINO_LOGICAL_H = 23;

// Cute chubby Dino geometry matching the main dashboard sprite (no glow highlight, crisp normal eye)
const CHUBBY_DINO_BODY: ReadonlyArray<readonly [number, number, number, number]> = [
  [11, 1.5, 10, 1],
  [10, 2.5, 12, 4],
  [10, 6.5, 7.2, 1],
  [10, 7.5, 10.2, 1],
  [7.5, 8.5, 10, 1],
  [5.8, 9.5, 12.2, 1],
  [4.5, 10.5, 14, 1],
  [3.5, 11.5, 15.5, 1],
  [2.5, 12.5, 16.8, 1.2],
  [2, 13.7, 17.3, 2],
  [2.5, 15.7, 16.5, 1.3],
  [3.2, 17, 15.2, 1.2],
  [4.2, 18.2, 13.5, 1.2],
  [5.5, 19.4, 11, 1.1],
  // Tiny front arm
  [19, 12, 1.8, 1],
  [19.8, 13, 1, 1],
  // Stubby cute tail
  [-0.2, 11.5, 1.4, 2],
  [0.8, 12.5, 1.6, 3],
  [1.8, 14, 1.4, 2.8],
];

const CHUBBY_DINO_EYE: readonly [number, number, number, number] = [14.5, 3.7, 1, 1];

const CHUBBY_DINO_LEGS: Record<
  'run0' | 'run1' | 'idle' | 'jump',
  ReadonlyArray<readonly [number, number, number, number]>
> = {
  run0: [
    [7, 20.5, 2.3, 1],
    [7.7, 21.5, 2.4, 0.8],
    [12, 20.5, 2.3, 1.7],
    [12, 22.1, 3.1, 0.9],
  ],
  run1: [
    [7, 20.5, 2.3, 1.7],
    [7, 22.1, 3.1, 0.9],
    [12, 20.5, 2.3, 1],
    [12.7, 21.5, 2.4, 0.8],
  ],
  idle: [
    [7, 20.5, 2.3, 1.7],
    [7, 22.1, 3.1, 0.9],
    [12, 20.5, 2.3, 1.7],
    [12, 22.1, 3.1, 0.9],
  ],
  jump: [
    [7, 20.5, 2.3, 1.1],
    [7.8, 21.6, 2.4, 0.8],
    [12, 20.5, 2.3, 1.1],
    [12.8, 21.6, 2.4, 0.8],
  ],
};

const PTERO_FRAMES: readonly (readonly string[])[] = [
  [
    '.........##...........',
    '........###...........',
    '....##..####..........',
    '...####.#####.........',
    '..############........',
    '################......',
    '....###############...',
    '.......###########....',
    '.........######.......',
  ],
  [
    '....##................',
    '...####...............',
    '..######..............',
    '################......',
    '....###############...',
    '.......###########....',
    '........########......',
    '........#####.........',
    '........###...........',
    '.........##...........',
  ],
];

const CACTUS_SPRITES: readonly (readonly string[])[] = [
  [
    '..##....',
    '..##..#.',
    '#.##..#.',
    '#.##..#.',
    '#.##.##.',
    '#######.',
    '.####...',
    '..##....',
    '..##....',
    '..##....',
    '..##....',
    '..##....',
    '..##....',
  ],
  [
    '...##.....',
    '...##...#.',
    '.#.##...#.',
    '.#.##...#.',
    '.#.##...#.',
    '.#.##..##.',
    '.####.###.',
    '..#######.',
    '...##.....',
    '...##.....',
    '...##.....',
    '...##.....',
    '...##.....',
    '...##.....',
    '...##.....',
    '...##.....',
    '...##.....',
  ],
  [
    '..#......##......#....',
    '..#..#...##..#...#..#.',
    '#.#..#..###..#..##..#.',
    '#.#..#..###.##..##..#.',
    '######..######..#####.',
    '.####....####....###..',
    '..#.......##......#...',
    '..#.......##......#...',
    '..#.......##......#...',
    '..#.......##......#...',
    '..#.......##......#...',
    '..#.......##......#...',
  ],
  [
    '..##...',
    '..##.#.',
    '#.##.#.',
    '#.##.#.',
    '######.',
    '.####..',
    '..##...',
    '..##...',
    '..##...',
    '..##...',
    '..##...',
  ],
  [
    '...##......##......##...',
    '...##..#...##..#...##.#.',
    '.#.##..#..###..#..###.#.',
    '.#.##..#..###.##..###.#.',
    '.#######..######..#####.',
    '..#####....####....###..',
    '...##.......##......#...',
    '...##.......##......#...',
    '...##.......##......#...',
    '...##.......##......#...',
    '...##.......##......#...',
    '...##.......##......#...',
    '...##.......##......#...',
    '...##.......##......#...',
    '...##.......##......#...',
  ],
];

const MOON_SPRITE: readonly string[] = [
  '.....#####..',
  '...######...',
  '..#####.....',
  '.#####......',
  '.####.......',
  '#####.......',
  '####........',
  '####........',
  '####........',
  '#####.......',
  '.####.......',
  '.#####......',
  '..#####.....',
  '...######...',
  '.....#####..',
];

const CLOUD_SPRITE: readonly string[] = [
  '..........######..............',
  '........##......##............',
  '......##..........###.........',
  '...###...............###......',
  '.##.....................###...',
  '#..........................##.',
  '##############################',
];

const GAME_OVER_PIXEL_GLYPHS: Record<string, readonly string[]> = {
  G: ['011110', '110011', '110000', '110111', '110011', '110011', '011110'],
  A: ['011110', '110011', '110011', '111111', '110011', '110011', '110011'],
  M: ['1100011', '1110111', '1111111', '1101011', '1100011', '1100011', '1100011'],
  E: ['111111', '110000', '110000', '111110', '110000', '110000', '111111'],
  O: ['011110', '110011', '110011', '110011', '110011', '110011', '011110'],
  V: ['110011', '110011', '110011', '110011', '110011', '011110', '001100'],
  R: ['111110', '110011', '110011', '111110', '110110', '110011', '110011'],
};

interface Star {
  x: number;
  y: number;
  cross: boolean;
  bigCross: boolean;
  phase: number;
}

interface Cloud {
  x: number;
  y: number;
}

interface Bump {
  x: number;
  w: number;
  yOff: number;
  ridge: boolean;
}

type TrackObstacle =
  | {
      kind: 'cactus';
      x: number;
      sprite: readonly string[];
      w: number;
      h: number;
    }
  | {
      kind: 'ptero';
      x: number;
      w: number;
      h: number;
      altitude: number;
      speedBoost: number;
      flapTimer: number;
      flapFrame: 0 | 1;
    };

interface SkyPtero {
  x: number;
  yRatio: number;
  speed: number;
  flapTimer: number;
  flapFrame: 0 | 1;
}

type DinoGameMode = 'demo' | 'playing' | 'gameover';

export const LoginView: React.FC<LoginViewProps> = ({
  initialApiBaseUrl = 'http://localhost:3000/api/v1',
  initialEmail = '',
  externalError = null,
  onSubmit,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const apiUrlInputRef = useRef<HTMLInputElement | null>(null);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);
  const scoreHudRef = useRef<HTMLDivElement | null>(null);
  const hiScoreTextRef = useRef<HTMLSpanElement | null>(null);
  const currentScoreTextRef = useRef<HTMLSpanElement | null>(null);
  const gameTriggerRef = useRef<(() => void) | null>(null);

  const [isServerOpen, setIsServerOpen] = useState(false);
  const [apiBaseUrl, setApiBaseUrl] = useState(initialApiBaseUrl);
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [passwordInvalid, setPasswordInvalid] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (initialApiBaseUrl) {
      setApiBaseUrl(initialApiBaseUrl);
    }
  }, [initialApiBaseUrl]);

  const errorMessage = localError ?? externalError;

  useEffect(() => {
    const dinoCanvas = canvasRef.current;
    if (!dinoCanvas) return;
    const ctx = dinoCanvas.getContext('2d');
    if (!ctx) return;
    const context = ctx;

    let width = 1280;
    let height = 720;
    let stars: Star[] = [];
    let clouds: Cloud[] = [];
    let bumps: Bump[] = [];
    let obstacles: TrackObstacle[] = [];
    let skyPteros: SkyPtero[] = [];

    let mode: DinoGameMode = 'demo';
    let score = 0;
    let highScore = 0;
    let lastMilestoneBucket = 0;
    let milestoneFlashUntil = 0;

    const dino = {
      y: 0,
      vy: 0,
      jumpsUsed: 0,
      stepTimer: 0,
      stepFrame: 0 as 0 | 1,
    };

    const BASE_SPEED = 290;
    const MAX_SPEED = 860;
    const GRAVITY = 1750;
    const JUMP_VELOCITY = -600;
    const DOUBLE_JUMP_VELOCITY = -560;

    function computeWorldSpeed(currentScore: number, currentMode: DinoGameMode): number {
      if (currentMode === 'gameover') return 0;
      if (currentMode === 'demo') return BASE_SPEED;
      return Math.min(MAX_SPEED, BASE_SPEED + currentScore * 0.22);
    }

    function drawPixelMatrix(
      matrix: readonly string[],
      x: number,
      y: number,
      color: string,
    ): void {
      context.fillStyle = color;
      for (let r = 0; r < matrix.length; r += 1) {
        const row = matrix[r];
        if (!row) continue;
        for (let c = 0; c < row.length; c += 1) {
          if (row[c] === '#') {
            context.fillRect(
              Math.round(x + c * PX),
              Math.round(y + r * PX),
              PX,
              PX,
            );
          }
        }
      }
    }

    function drawRectGroup(
      rects: ReadonlyArray<readonly [number, number, number, number]>,
      originX: number,
      originY: number,
      scale: number,
    ): void {
      for (const [rx, ry, rw, rh] of rects) {
        const x1 = Math.round(originX + rx * scale);
        const y1 = Math.round(originY + ry * scale);
        const x2 = Math.round(originX + (rx + rw) * scale);
        const y2 = Math.round(originY + (ry + rh) * scale);
        context.fillRect(x1, y1, Math.max(1, x2 - x1), Math.max(1, y2 - y1));
      }
    }

    function drawCuteChubbyDino(
      dinoX: number,
      dinoTop: number,
      legKey: 'run0' | 'run1' | 'idle' | 'jump',
    ): void {
      const legs = CHUBBY_DINO_LEGS[legKey];

      // Flat crisp silhouette without glow highlight
      context.fillStyle = '#E0F2FE';
      drawRectGroup(CHUBBY_DINO_BODY, dinoX, dinoTop, DINO_SCALE);
      drawRectGroup(legs, dinoX, dinoTop, DINO_SCALE);

      // Cute subtle blush cheek accent
      context.fillStyle = 'rgba(56, 189, 248, 0.42)';
      context.fillRect(
        dinoX + 15.8 * DINO_SCALE,
        dinoTop + 5.1 * DINO_SCALE,
        1.4 * DINO_SCALE,
        0.9 * DINO_SCALE,
      );

      // Clean normal eye cutout (never wide-eyed)
      const [ex, ey, ew, eh] = CHUBBY_DINO_EYE;
      context.fillStyle = '#030B14';
      context.fillRect(
        dinoX + ex * DINO_SCALE,
        dinoTop + ey * DINO_SCALE,
        ew * DINO_SCALE,
        eh * DINO_SCALE,
      );
    }

    function pickCactusSpriteForScore(currentScore: number, indexSeed?: number): readonly string[] {
      if (indexSeed !== undefined) {
        return CACTUS_SPRITES[indexSeed % 4] ?? CACTUS_SPRITES[0]!;
      }
      const r = Math.random();
      if (currentScore >= 1200) {
        if (r < 0.36) return CACTUS_SPRITES[4]!;
        if (r < 0.68) return CACTUS_SPRITES[2]!;
        if (r < 0.88) return CACTUS_SPRITES[1]!;
        return CACTUS_SPRITES[0]!;
      }
      if (currentScore >= 500) {
        if (r < 0.24) return CACTUS_SPRITES[4]!;
        if (r < 0.56) return CACTUS_SPRITES[2]!;
        if (r < 0.82) return CACTUS_SPRITES[1]!;
        return CACTUS_SPRITES[0]!;
      }
      if (currentScore >= 200) {
        if (r < 0.28) return CACTUS_SPRITES[2]!;
        if (r < 0.6) return CACTUS_SPRITES[1]!;
        if (r < 0.84) return CACTUS_SPRITES[0]!;
        return CACTUS_SPRITES[3]!;
      }
      const idx = Math.floor(Math.random() * 4);
      return CACTUS_SPRITES[idx] ?? CACTUS_SPRITES[0]!;
    }

    function createNextObstacle(x: number, currentScore: number, indexSeed?: number): TrackObstacle {
      const birdChance =
        currentScore < 140
          ? 0
          : currentScore < 500
            ? 0.22
            : currentScore < 1500
              ? 0.32
              : 0.4;

      if (indexSeed === undefined && Math.random() < birdChance) {
        const sprite = PTERO_FRAMES[0]!;
        // Low altitude (~22px above ground, jump over) or mid-high (~68px above ground, run under or double-jump over)
        const isHighLane = Math.random() < (currentScore >= 500 ? 0.52 : 0.4);
        const altitude = isHighLane ? 68 : 22;
        const speedBoost =
          currentScore >= 1500
            ? 85 + Math.random() * 65
            : currentScore >= 500
              ? 55 + Math.random() * 50
              : 30 + Math.random() * 35;

        return {
          kind: 'ptero',
          x,
          w: (sprite[0] ?? '').length * PX,
          h: sprite.length * PX,
          altitude,
          speedBoost,
          flapTimer: Math.random() * 0.18,
          flapFrame: Math.random() < 0.5 ? 0 : 1,
        };
      }

      const sprite = pickCactusSpriteForScore(currentScore, indexSeed);
      return {
        kind: 'cactus',
        x,
        sprite,
        w: (sprite[0] ?? '').length * PX,
        h: sprite.length * PX,
      };
    }

    function computeGapRange(currentScore: number, speed: number): [number, number] {
      const speedFactor = speed / BASE_SPEED;
      const tightness = Math.min(0.28, currentScore / 6500);
      const minGap = 275 * speedFactor * (0.9 - tightness * 0.65);
      const maxGap = 450 * speedFactor * (0.95 - tightness * 0.7);
      return [Math.max(210, minGap), Math.max(300, maxGap)];
    }

    function seedObstacles(startX: number): void {
      obstacles = [];
      let cursor = startX;
      for (let i = 0; i < 6; i += 1) {
        const obs = createNextObstacle(
          cursor,
          mode === 'demo' ? 0 : score,
          mode === 'demo' ? i : undefined,
        );
        obstacles.push(obs);
        cursor += 285 + Math.floor(Math.random() * 195);
      }
    }

    function seedWorld(): void {
      stars = Array.from({ length: 30 }, (_, i) => ({
        x: (i * 197 + 45) % Math.max(width, 960),
        y: 36 + ((i * 83) % Math.max(240, Math.floor(height * 0.58))),
        cross: i % 4 === 0,
        bigCross: i % 10 === 0,
        phase: i * 0.85,
      }));

      clouds = [
        { x: width * 0.12, y: height * 0.52 },
        { x: width * 0.42, y: height * 0.62 },
        { x: width * 0.72, y: height * 0.46 },
      ];

      bumps = Array.from({ length: 30 }, (_, i) => ({
        x: i * 70 + (i % 3) * 17,
        w: i % 5 === 0 ? 8 : 4,
        yOff: i % 2 === 0 ? 5 : 9,
        ridge: i % 7 === 0,
      }));

      seedObstacles(Math.max(width * 0.48, 520));

      skyPteros = [
        {
          x: width * 0.62,
          yRatio: 0.2,
          speed: 95,
          flapTimer: 0,
          flapFrame: 0,
        },
        {
          x: width * 1.12,
          yRatio: 0.28,
          speed: 120,
          flapTimer: 0.14,
          flapFrame: 1,
        },
      ];
    }

    function triggerJumpOrRestart(): void {
      if (mode === 'gameover') {
        mode = 'playing';
        score = 0;
        lastMilestoneBucket = 0;
        milestoneFlashUntil = 0;
        dino.y = 0;
        dino.vy = 0;
        dino.jumpsUsed = 0;
        dino.stepTimer = 0;
        dino.stepFrame = 0;
        seedObstacles(Math.max(width * 0.52, 520));
        return;
      }

      // Seamless continuation from demo -> playing without resetting Dino or obstacles
      if (mode === 'demo') {
        mode = 'playing';
        score = 0;
        lastMilestoneBucket = 0;
        milestoneFlashUntil = 0;
      }

      if (dino.y >= -2 && dino.jumpsUsed === 0) {
        dino.vy = JUMP_VELOCITY;
        dino.jumpsUsed = 1;
        return;
      }

      // Double jump directly from current vertical position without waiting to fall back down
      if (dino.jumpsUsed < 2) {
        dino.vy = DOUBLE_JUMP_VELOCITY;
        dino.jumpsUsed = 2;
      }
    }

    gameTriggerRef.current = triggerJumpOrRestart;

    function draw3dPixelGameOver(playAreaCenterX: number, groundY: number): void {
      const letters = ['G', 'A', 'M', 'E', ' ', 'O', 'V', 'E', 'R'];
      const availableW = Math.max(240, width - 480);
      const pixelSize = availableW < 420 ? 5 : availableW < 620 ? 7 : 8.5;
      const letterGap = 1.4;
      const wordSpace = 2.8;

      let cursorCol = 0;
      const blocks: Array<{ x: number; y: number }> = [];

      for (const char of letters) {
        if (char === ' ') {
          cursorCol += wordSpace;
          continue;
        }
        const grid = GAME_OVER_PIXEL_GLYPHS[char];
        if (!grid) continue;
        const cols = grid[0]?.length ?? 0;
        for (let r = 0; r < grid.length; r += 1) {
          const row = grid[r];
          if (!row) continue;
          for (let c = 0; c < cols; c += 1) {
            if (row[c] === '1') {
              blocks.push({
                x: (cursorCol + c) * pixelSize,
                y: r * pixelSize,
              });
            }
          }
        }
        cursorCol += cols + letterGap;
      }

      const totalWidth = (cursorCol - letterGap) * pixelSize;
      const startX = Math.max(
        28,
        Math.round(playAreaCenterX - totalWidth / 2),
      );
      const startY = Math.round(
        Math.max(116, Math.min(groundY - 190, height * 0.34)),
      );

      // Deep 3D stepped extrusion layers
      context.fillStyle = '#0C2D48';
      const d2 = Math.round(pixelSize * 0.78);
      for (const block of blocks) {
        context.fillRect(
          Math.round(startX + block.x + d2),
          Math.round(startY + block.y + d2),
          Math.ceil(pixelSize),
          Math.ceil(pixelSize),
        );
      }

      context.fillStyle = '#0284C7';
      const d1 = Math.round(pixelSize * 0.39);
      for (const block of blocks) {
        context.fillRect(
          Math.round(startX + block.x + d1),
          Math.round(startY + block.y + d1),
          Math.ceil(pixelSize),
          Math.ceil(pixelSize),
        );
      }

      // Glowing crisp foreground pixel face (single batched path for fast rendering)
      context.save();
      context.shadowColor = 'rgba(56, 189, 248, 0.55)';
      context.shadowBlur = 14;
      context.fillStyle = '#E0F2FE';
      context.beginPath();
      for (const block of blocks) {
        context.rect(
          Math.round(startX + block.x),
          Math.round(startY + block.y),
          Math.ceil(pixelSize),
          Math.ceil(pixelSize),
        );
      }
      context.fill();
      context.restore();

      const centerX = startX + totalWidth / 2;
      const bannerBottomY = startY + 7 * pixelSize + d2;
      context.save();
      context.textAlign = 'center';
      context.font = '700 12px "JetBrains Mono", "Noto Sans JP", monospace';
      context.fillStyle = 'rgba(186, 230, 253, 0.9)';
      context.fillText(
        'CLICK HOẶC BẤM SPACE ĐỂ TIẾP TỤC CHƠI',
        centerX,
        bannerBottomY + 30,
      );
      context.restore();
    }

    function resizeCanvas(): void {
      if (!dinoCanvas) return;
      const rect = dinoCanvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = rect.width;
      height = rect.height;
      dinoCanvas.width = Math.round(width * dpr);
      dinoCanvas.height = Math.round(height * dpr);
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (stars.length === 0) seedWorld();
    }

    window.addEventListener('resize', resizeCanvas);
    resizeCanvas();

    const handleWindowKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        tag === 'BUTTON'
      ) {
        return;
      }
      if (event.repeat) return;
      if (event.code === 'Space' || event.code === 'ArrowUp') {
        event.preventDefault();
        triggerJumpOrRestart();
      }
    };
    window.addEventListener('keydown', handleWindowKeyDown);

    let rafId = 0;
    let lastTime = performance.now();

    function frame(now: number): void {
      rafId = requestAnimationFrame(frame);

      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const groundY = Math.round(height * 0.84);
      const dinoX = Math.round(Math.max(44, Math.min(220, width * 0.15)));
      const dinoW = DINO_LOGICAL_W * DINO_SCALE;
      const dinoH = DINO_LOGICAL_H * DINO_SCALE;
      const worldSpeed = computeWorldSpeed(score, mode);

      const skyGrad = context.createLinearGradient(0, 0, 0, groundY);
      skyGrad.addColorStop(0, '#010306');
      skyGrad.addColorStop(0.7, '#02060D');
      skyGrad.addColorStop(1, '#030B14');
      context.fillStyle = skyGrad;
      context.fillRect(0, 0, width, groundY);

      context.fillStyle = '#010306';
      context.fillRect(0, groundY, width, height - groundY);

      for (const star of stars) {
        if (mode !== 'gameover') {
          star.x -= 9 * dt;
          if (star.x < -12) star.x = width + 12;
        }
        const alpha = 0.38 + 0.48 * Math.sin(now * 0.002 + star.phase);
        context.fillStyle = `rgba(224, 242, 254, ${alpha.toFixed(2)})`;
        const sx = Math.round(star.x);
        const sy = Math.round(star.y);

        if (star.bigCross) {
          context.fillRect(sx - 4, sy, 10, 2);
          context.fillRect(sx, sy - 4, 2, 10);
        } else if (star.cross) {
          context.fillRect(sx - 2, sy, 6, 2);
          context.fillRect(sx, sy - 2, 2, 6);
        } else {
          context.fillRect(sx, sy, 2, 2);
        }
      }

      drawPixelMatrix(
        MOON_SPRITE,
        Math.round(width * 0.36),
        Math.round(height * 0.15),
        '#E0F2FE',
      );

      for (const cloud of clouds) {
        if (mode !== 'gameover') {
          cloud.x -= 24 * dt;
          if (cloud.x < -80) cloud.x = width + 40;
        }
        drawPixelMatrix(
          CLOUD_SPRITE,
          cloud.x,
          cloud.y,
          'rgba(100, 116, 139, 0.36)',
        );
      }

      // Subtle high-sky ambient birds (well above jump height)
      for (const ptero of skyPteros) {
        if (mode !== 'gameover') {
          ptero.x -= ptero.speed * dt;
          ptero.flapTimer += dt;
          if (ptero.flapTimer >= 0.24) {
            ptero.flapTimer = 0;
            ptero.flapFrame = ptero.flapFrame === 0 ? 1 : 0;
          }
          if (ptero.x < -70) {
            ptero.x = width + 120 + Math.random() * 260;
            ptero.yRatio = 0.14 + Math.random() * 0.14;
            ptero.speed = 90 + Math.random() * 45;
          }
        }
        const pteroSprite = PTERO_FRAMES[ptero.flapFrame];
        if (pteroSprite) {
          drawPixelMatrix(
            pteroSprite,
            ptero.x,
            Math.round(height * ptero.yRatio),
            'rgba(148, 163, 184, 0.34)',
          );
        }
      }

      context.fillStyle = '#7C93AD';
      context.fillRect(0, groundY, width, 2);

      context.fillStyle = '#334861';
      for (const b of bumps) {
        if (mode !== 'gameover') {
          b.x -= worldSpeed * dt;
          if (b.x < -20) b.x = width + Math.random() * 40;
        }
        const bx = Math.round(b.x);
        if (b.ridge) {
          context.fillRect(bx, groundY - 2, 6, 2);
        } else {
          context.fillRect(bx, groundY + b.yOff, b.w, 2);
        }
      }

      let furthestX = 0;
      for (const obs of obstacles) {
        if (mode !== 'gameover') {
          const speed = obs.kind === 'ptero' ? worldSpeed + obs.speedBoost : worldSpeed;
          obs.x -= speed * dt;
          if (obs.kind === 'ptero') {
            obs.flapTimer += dt;
            if (obs.flapTimer >= 0.17) {
              obs.flapTimer = 0;
              obs.flapFrame = obs.flapFrame === 0 ? 1 : 0;
            }
          }
        }
        if (obs.x > furthestX) furthestX = obs.x;
      }

      const [minGap, maxGap] = computeGapRange(
        mode === 'demo' ? 0 : score,
        Math.max(BASE_SPEED, worldSpeed),
      );
      for (let i = 0; i < obstacles.length; i += 1) {
        const obs = obstacles[i];
        if (!obs) continue;
        if (mode !== 'gameover' && obs.x + obs.w < -40) {
          const nextX = Math.max(
            width + 45,
            furthestX + minGap + Math.random() * (maxGap - minGap),
          );
          const nextObs = createNextObstacle(
            nextX,
            mode === 'demo' ? 0 : score,
          );
          obstacles[i] = nextObs;
          furthestX = nextX;
        }
      }

      for (const obs of obstacles) {
        if (obs.kind === 'cactus') {
          drawPixelMatrix(obs.sprite, obs.x, groundY - obs.h + 2, '#E0F2FE');
        } else {
          const pteroSprite = PTERO_FRAMES[obs.flapFrame];
          if (pteroSprite) {
            const pteroTop = groundY - obs.altitude - obs.h;
            drawPixelMatrix(pteroSprite, obs.x, pteroTop, '#E0F2FE');
          }
        }
      }

      if (mode === 'demo' && dino.y === 0) {
        const incoming = obstacles.find(
          (obs) =>
            (obs.kind === 'cactus' || obs.altitude < 48) &&
            obs.x - (dinoX + dinoW) > -4 &&
            obs.x - (dinoX + dinoW) < 88,
        );
        if (incoming) {
          dino.vy = JUMP_VELOCITY;
          dino.jumpsUsed = 1;
        }
      }

      if (mode !== 'gameover') {
        if (dino.y < 0 || dino.vy < 0) {
          dino.vy += GRAVITY * dt;
          dino.y += dino.vy * dt;
          if (dino.y >= 0) {
            dino.y = 0;
            dino.vy = 0;
            dino.jumpsUsed = 0;
          }
        } else {
          dino.stepTimer += dt;
          if (dino.stepTimer >= (worldSpeed > 520 ? 0.072 : 0.095)) {
            dino.stepTimer = 0;
            dino.stepFrame = dino.stepFrame === 0 ? 1 : 0;
          }
        }
      }

      if (mode === 'playing') {
        score += dt * (14 + (worldSpeed - BASE_SPEED) * 0.032);
        const intScore = Math.floor(score);
        if (intScore > highScore) highScore = intScore;

        const bucket = Math.floor(intScore / 500);
        if (bucket > lastMilestoneBucket) {
          lastMilestoneBucket = bucket;
          milestoneFlashUntil = now + 850;
        }
      }

      const dinoTop = groundY - dinoH + 2 + dino.y;

      if (mode === 'playing') {
        const hitLeft = dinoX + 10;
        const hitRight = dinoX + dinoW - 10;
        const hitTop = dinoTop + 6;
        const hitBottom = dinoTop + dinoH - 4;

        for (const obs of obstacles) {
          const oLeft = obs.x + 4;
          const oRight = obs.x + obs.w - 4;
          const oTop =
            obs.kind === 'cactus'
              ? groundY - obs.h + 6
              : groundY - obs.altitude - obs.h + 4;
          const oBottom =
            obs.kind === 'cactus'
              ? groundY
              : groundY - obs.altitude - 3;

          if (
            hitRight > oLeft &&
            hitLeft < oRight &&
            hitBottom > oTop &&
            hitTop < oBottom
          ) {
            mode = 'gameover';
            break;
          }
        }
      }

      const legKey: 'run0' | 'run1' | 'idle' | 'jump' =
        mode === 'gameover'
          ? 'idle'
          : dino.y < 0
            ? 'jump'
            : dino.stepFrame === 0
              ? 'run0'
              : 'run1';

      drawCuteChubbyDino(dinoX, dinoTop, legKey);

      const playAreaRight = Math.max(360, width - 470);
      const playAreaCenterX = Math.max(
        180,
        Math.min(playAreaRight * 0.56, width * 0.34),
      );

      // Sync score HUD directly below SMARTDESK title
      const formattedScore = String(Math.floor(score)).padStart(5, '0');
      const formattedHi = String(highScore).padStart(5, '0');
      if (hiScoreTextRef.current) {
        const nextHiText = `HI ${formattedHi}`;
        if (hiScoreTextRef.current.textContent !== nextHiText) {
          hiScoreTextRef.current.textContent = nextHiText;
        }
      }
      if (
        currentScoreTextRef.current &&
        currentScoreTextRef.current.textContent !== formattedScore
      ) {
        currentScoreTextRef.current.textContent = formattedScore;
      }
      if (scoreHudRef.current) {
        scoreHudRef.current.classList.toggle('is-idle', mode === 'demo');
        scoreHudRef.current.classList.toggle('is-milestone', now < milestoneFlashUntil);
      }

      if (mode === 'gameover') {
        draw3dPixelGameOver(playAreaCenterX, groundY);
      }
    }

    rafId = requestAnimationFrame(frame);

    return () => {
      gameTriggerRef.current = null;
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resizeCanvas);
      window.removeEventListener('keydown', handleWindowKeyDown);
    };
  }, []);

  const handleCanvasMouseDown = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (event.button !== 0) return;
    gameTriggerRef.current?.();
  };

  const handleToggleServerDrawer = () => {
    const nextOpen = !isServerOpen;
    setIsServerOpen(nextOpen);
    if (nextOpen) {
      window.setTimeout(() => {
        apiUrlInputRef.current?.focus();
      }, 140);
    }
  };

  const handleTogglePassword = () => {
    setShowPassword((prev) => !prev);
    passwordInputRef.current?.focus();
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;
    setIsSubmitting(true);
    setLocalError(null);
    setPasswordInvalid(false);

    try {
      await onSubmit({
        apiBaseUrl,
        email,
        password,
      });
      setPassword('');
    } catch (error: unknown) {
      setPassword('');
      setPasswordInvalid(true);
      const rawMessage =
        error instanceof Error
          ? error.message
          : 'Đã xảy ra lỗi khi kết nối SmartDesk.';
      const cleanedMessage = rawMessage
        .replace(/^Error invoking remote method '[^']+':\s*/i, '')
        .replace(/^(AgentApiError|Error):\s*/i, '')
        .trim();
      const friendlyMessage = /invalid email or password/i.test(cleanedMessage)
        ? 'Email hoặc mật khẩu không đúng.'
        : /fetch failed|econnrefused|network/i.test(cleanedMessage)
          ? 'Không kết nối được tới máy chủ SmartDesk.'
          : cleanedMessage || 'Đã xảy ra lỗi khi kết nối SmartDesk.';
      setLocalError(friendlyMessage);
      passwordInputRef.current?.focus();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section
      id="login-view"
      data-testid="login-view"
      className="login-stage"
    >
      <canvas
        id="dino-canvas"
        ref={canvasRef}
        onMouseDown={handleCanvasMouseDown}
        aria-label="Khu vực trò chơi Dino - click hoặc bấm Space để chơi"
      />

      <div className="login-corner-brand" aria-hidden="true">
        <span className="login-corner-dot" />
        <span className="login-corner-title">SMARTDESK</span>
        <div
          ref={scoreHudRef}
          data-testid="login-dino-score"
          className="login-dino-score is-idle"
        >
          <span ref={hiScoreTextRef} className="login-dino-hi">
            HI 00000
          </span>
          <span ref={currentScoreTextRef} className="login-dino-current">
            00000
          </span>
        </div>
      </div>

      <div className="login-right-block">
        <header className="login-external-heading">
          <h1>Welcome</h1>
          <p>Đăng nhập để tiếp tục sử dụng Remote Agent</p>
        </header>

        <div className="glass-card">
          <button
            id="toggle-server-btn"
            type="button"
            className="server-gear-btn"
            aria-expanded={isServerOpen}
            aria-controls="server-drawer"
            aria-label="Cấu hình máy chủ"
            data-tooltip="Cấu hình máy chủ"
            onClick={handleToggleServerDrawer}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>

          <form
            id="login-form"
            className="login-form"
            onSubmit={handleSubmit}
            noValidate
          >
            <div
              id="server-drawer"
              className={`server-drawer ${isServerOpen ? 'is-open' : ''}`}
            >
              <div className="server-drawer-inner">
                <div className="server-box underline-field">
                  <label htmlFor="api-url">Địa chỉ Backend</label>
                  <div className="underline-input-wrap">
                    <input
                      id="api-url"
                      ref={apiUrlInputRef}
                      name="api-url"
                      type="url"
                      value={apiBaseUrl}
                      onChange={(e) => setApiBaseUrl(e.target.value)}
                      autoComplete="url"
                      required
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="underline-field">
              <label htmlFor="email">Email</label>
              <div className="underline-input-wrap">
                <input
                  id="email"
                  name="email"
                  type="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setLocalError(null);
                  }}
                  autoComplete="username"
                  placeholder="ten@doanhnghiep.vn"
                  required
                />
                <span className="underline-icon" aria-hidden="true">
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect x="2" y="4" width="20" height="16" rx="2" />
                    <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                  </svg>
                </span>
              </div>
            </div>

            <div className="underline-field">
              <label htmlFor="password">Mật khẩu</label>
              <div className="underline-input-wrap">
                <input
                  id="password"
                  ref={passwordInputRef}
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setPasswordInvalid(false);
                    setLocalError(null);
                  }}
                  autoComplete="current-password"
                  placeholder="••••••••••••"
                  className={passwordInvalid ? 'is-invalid' : undefined}
                  required
                />
                <button
                  id="toggle-password"
                  type="button"
                  className="underline-eye-btn"
                  aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  aria-pressed={showPassword}
                  onClick={handleTogglePassword}
                >
                  {showPassword ? (
                    <svg
                      id="eye-icon-hide"
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
                      <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
                      <line x1="1" y1="1" x2="23" y2="23" />
                    </svg>
                  ) : (
                    <svg
                      id="eye-icon-show"
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
                      <circle cx="12" cy="12" r="3" />
                    </svg>
                  )}
                </button>
              </div>
            </div>

            {errorMessage && (
              <div id="login-error" className="subtle-error" role="alert">
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
                  <line x1="12" y1="9" x2="12" y2="13" />
                  <line x1="12" y1="17" x2="12.01" y2="17" />
                </svg>
                <span id="login-error-text">{errorMessage}</span>
              </div>
            )}

            <button
              id="login-button"
              type="submit"
              className="pill-glow-btn"
              disabled={isSubmitting}
            >
              {isSubmitting ? 'Đang xác thực...' : 'Đăng nhập'}
            </button>
          </form>
        </div>
      </div>
    </section>
  );
};
