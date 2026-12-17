import React, { useEffect, useRef, useState } from 'react';
import cityscapeImg from '../assets/cityscape.jpg';
import type { DesktopCaptureSource } from '../../shared/contracts';
import type { DinoPose } from './PixelDino';
import {
  APPROACH_DURATION_MS,
  STAGE_METRICS,
  shouldShowTabletHoldControls,
  shouldShowTabletHudHideToggle,
  type EndSequencePhase,
  type TabletStage,
} from '../utils/sessionState';

export type SessionMode = 'disconnected' | 'connecting' | 'remote';
export type { TabletStage, EndSequencePhase };
export type ShareSourceId = 'full-screen' | 'forticlient-window' | 'browser-tab';
export type DeviceTrustStatus = 'verified' | 'unverified' | 'locked';

export type TabletNotification =
  | {
      id: number;
      kind: 'grant-control';
    }
  | {
      id: number;
      kind: 'stop-control';
      followUpEndSession?: boolean;
    }
  | {
      id: number;
      kind: 'end-session';
    };

export interface ActiveTicketSummary {
  id: string;
  title: string;
  technician: string;
}

interface TabletShowcaseProps {
  dinoPose: DinoPose;
  tabletStage: TabletStage;
  endSequencePhase?: EndSequencePhase;
  endSequenceFromStage?: TabletStage;
  isScreenPickerOpen: boolean;
  selectedShareSource: ShareSourceId;
  activeTicket?: ActiveTicketSummary | null;
  endingTicket?: ActiveTicketSummary | null;
  notification?: TabletNotification | null;
  onDismissNotification?: () => void;
  onAllowControl?: () => void;
  onDenyControl?: () => void;
  onStopControl?: () => void;
  onDeclineStopControl?: () => void;
  onConfirmEndSession?: () => void;
  onOpenScreenPicker: () => void;
  onCloseScreenPicker: () => void;
  onSelectShareSource: (source: ShareSourceId) => void;
  displaySources?: DesktopCaptureSource[];
  isDisplayLoading?: boolean;
  onSelectDisplaySource?: (source: DesktopCaptureSource) => void;
  localStream?: MediaStream | null;
  onToggleSharePause: () => void;
  resolution?: string;
  deviceType?: string;
  deviceStatus?: DeviceTrustStatus;
  isDeviceSelected?: boolean;
  isHudControlsHidden?: boolean;
  onToggleHudControls?: (hidden: boolean) => void;
  compact?: boolean;
}

const LiveShareScreen: React.FC<{
  selectedShareSource: ShareSourceId;
  ticketId: string;
  ticketTitle: string;
  resolution: string;
}> = ({ selectedShareSource, ticketId, ticketTitle, resolution }) => (
  <div className="relative w-full h-full bg-[#DCE4F2] p-4 sm:p-6 flex flex-col justify-between overflow-hidden select-none">
    <div className="grid grid-cols-[1fr_2fr] gap-3 flex-1 min-h-0">
      <div className="rounded-md border border-[#17243D]/20 bg-[#F4F6FB]/90 p-3 flex flex-col gap-2 shadow-sm">
        <div className="flex items-center gap-1.5 pb-1.5 border-b border-[#B4BDDE]/60">
          <span className="w-2 h-2 rounded-full bg-[#2F4375]" />
          <span className="font-mono-tech text-[9px] font-bold text-[#17243D] tracking-wider uppercase truncate">
            {selectedShareSource === 'forticlient-window'
              ? 'FortiClient VPN'
              : selectedShareSource === 'browser-tab'
                ? 'SmartDesk Web'
                : 'Windows Desktop'}
          </span>
        </div>
        <div className="space-y-1.5 pt-1">
          <div className="h-2.5 w-3/4 rounded-sm bg-[#2F4375]/20" />
          <div className="h-2.5 w-1/2 rounded-sm bg-[#516BA4]/25" />
          <div className="h-2.5 w-5/6 rounded-sm bg-[#8499C7]/30" />
        </div>
        <div className="mt-auto rounded border border-[#B4BDDE] bg-white px-2 py-1.5">
          <p className="font-mono-tech text-[8.5px] font-bold text-[#17243D] truncate">{ticketId}</p>
          <p className="font-mono-tech text-[8px] text-[#516BA4] truncate mt-0.5">{resolution}</p>
        </div>
      </div>

      <div className="rounded-md border border-[#17243D]/25 bg-white p-3.5 flex flex-col justify-between shadow-sm">
        <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E7EBF3]">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#DC2626]/75" />
            <span className="w-2 h-2 rounded-full bg-[#D97706]/75" />
            <span className="w-2 h-2 rounded-full bg-[#16A34A]/75" />
          </div>
          <span className="font-mono-tech text-[9px] text-[#516BA4] truncate">{ticketTitle}</span>
        </div>
        <div className="flex-1 py-3 flex flex-col justify-center gap-2">
          <div className="h-3 w-2/3 rounded-sm bg-[#17243D]/12" />
          <div className="h-3 w-5/6 rounded-sm bg-[#2F4375]/12" />
          <div className="h-3 w-1/2 rounded-sm bg-[#516BA4]/15" />
        </div>
        <div className="flex items-center justify-between pt-2 border-t border-[#E7EBF3]">
          <span className="font-mono-tech text-[8.5px] text-[#17654B] font-semibold">STREAM READY</span>
          <span className="font-mono-tech text-[8.5px] text-[#8499C7]">30 FPS</span>
        </div>
      </div>
    </div>

    <div className="mt-3 h-6 rounded border border-[#17243D]/15 bg-[#17243D]/90 px-3 flex items-center justify-between text-[#F4F6FB]">
      <span className="font-mono-tech text-[8.5px] tracking-wider uppercase">SmartDesk Session Preview</span>
      <span className="font-mono-tech text-[8.5px] text-[#B4BDDE]">{resolution}</span>
    </div>
  </div>
);

const GroundTile: React.FC<{ offsetX: number }> = ({ offsetX }) => (
  <g transform={`translate(${offsetX}, 0)`}>
    <path
      d="M52 454 H66 L70 450 H78 L82 454 H210 L214 451 H224 L228 454 H348 L352 452 H360 L364 454"
      fill="none"
      stroke="#2F4375"
      strokeWidth="1.4"
      strokeLinecap="square"
    />
    <rect x="26" y="463" width="16" height="2" rx="1" fill="#2F4375" fillOpacity="0.6" />
    <rect x="74" y="468" width="6" height="2" rx="1" fill="#516BA4" fillOpacity="0.7" />
    <rect x="116" y="461" width="22" height="2" rx="1" fill="#2F4375" fillOpacity="0.55" />
    <rect x="168" y="472" width="10" height="2" rx="1" fill="#8499C7" fillOpacity="0.85" />
    <rect x="210" y="464" width="14" height="2" rx="1" fill="#2F4375" fillOpacity="0.65" />
    <rect x="256" y="470" width="8" height="2" rx="1" fill="#516BA4" fillOpacity="0.7" />
    <rect x="296" y="462" width="24" height="2" rx="1" fill="#2F4375" fillOpacity="0.55" />
    <rect x="348" y="473" width="12" height="2" rx="1" fill="#8499C7" fillOpacity="0.85" />
    <rect x="392" y="465" width="18" height="2" rx="1" fill="#2F4375" fillOpacity="0.6" />
    <rect x="44" y="481" width="4" height="2" rx="1" fill="#8499C7" fillOpacity="0.8" />
    <rect x="94" y="486" width="14" height="2" rx="1" fill="#516BA4" fillOpacity="0.6" />
    <rect x="148" y="479" width="5" height="2.5" rx="1" fill="#2F4375" fillOpacity="0.5" />
    <rect x="190" y="489" width="18" height="2" rx="1" fill="#8499C7" fillOpacity="0.75" />
    <rect x="238" y="482" width="6" height="2" rx="1" fill="#516BA4" fillOpacity="0.65" />
    <rect x="280" y="491" width="12" height="2" rx="1" fill="#8499C7" fillOpacity="0.7" />
    <rect x="328" y="483" width="4" height="2.5" rx="1" fill="#2F4375" fillOpacity="0.5" />
    <rect x="372" y="488" width="16" height="2" rx="1" fill="#516BA4" fillOpacity="0.55" />
    <rect x="418" y="480" width="7" height="2" rx="1" fill="#8499C7" fillOpacity="0.75" />
  </g>
);

const BootNightGroundTile: React.FC = () => (
  <g>
    <path
      d="M46 454 H60 L64 450 H72 L76 454 H210 L214 451 H224 L228 454 H390 L394 452 H402 L406 454 H610 L614 450 H622 L626 454 H930 L934 451 H944 L948 454 H1160 L1164 452 H1172 L1176 454"
      fill="none"
      stroke="#E2E8F0"
      strokeWidth="1.4"
      strokeLinecap="square"
    />
    <g fill="#F8FAFC">
      <rect x="482" y="424" width="5" height="30" rx="1" />
      <rect x="475" y="432" width="4" height="10" rx="1" />
      <rect x="477" y="439" width="6" height="4" />
      <rect x="490" y="429" width="4" height="11" rx="1" />
      <rect x="486" y="437" width="6" height="4" />
    </g>
    <g fill="#F8FAFC">
      <rect x="774" y="427" width="5" height="27" rx="1" />
      <rect x="768" y="434" width="3.5" height="8" rx="0.8" />
      <rect x="770" y="440" width="5" height="3" />
      <rect x="782" y="432" width="3.5" height="9" rx="0.8" />
      <rect x="778" y="438" width="5" height="3" />
    </g>
    <g fill="#F8FAFC" opacity="0.85">
      <rect x="1140" y="431" width="4.5" height="23" rx="1" />
      <rect x="1134" y="437" width="3" height="7" rx="0.8" />
      <rect x="1136" y="442" width="4.5" height="3" />
      <rect x="1147" y="436" width="3" height="8" rx="0.8" />
      <rect x="1144" y="441" width="4.5" height="3" />
    </g>
    <rect x="32" y="463" width="10" height="2" fill="#94A3B8" fillOpacity="0.65" />
    <rect x="156" y="467" width="5" height="2" fill="#CBD5E1" fillOpacity="0.55" />
    <rect x="318" y="462" width="14" height="2" fill="#94A3B8" fillOpacity="0.6" />
    <rect x="524" y="468" width="8" height="2" fill="#CBD5E1" fillOpacity="0.55" />
    <rect x="668" y="463" width="12" height="2" fill="#94A3B8" fillOpacity="0.6" />
    <rect x="852" y="466" width="10" height="2" fill="#CBD5E1" fillOpacity="0.55" />
    <rect x="1028" y="464" width="9" height="2" fill="#94A3B8" fillOpacity="0.6" />
    <rect x="1244" y="467" width="11" height="2" fill="#CBD5E1" fillOpacity="0.55" />
  </g>
);

const GAME_OVER_PIXEL_GLYPHS: Record<string, string[]> = {
  G: ['011110', '110011', '110000', '110111', '110011', '110011', '011110'],
  A: ['011110', '110011', '110011', '111111', '110011', '110011', '110011'],
  M: ['1100011', '1110111', '1111111', '1101011', '1100011', '1100011', '1100011'],
  E: ['111111', '110000', '110000', '111110', '110000', '110000', '111111'],
  O: ['011110', '110011', '110011', '110011', '110011', '110011', '011110'],
  V: ['110011', '110011', '110011', '110011', '110011', '011110', '001100'],
  R: ['111110', '110011', '110011', '111110', '110110', '110011', '110011'],
};

const PixelGameOverBanner: React.FC<{ blinking: boolean; fadingOut: boolean }> = ({
  blinking,
  fadingOut,
}) => {
  const letters = ['G', 'A', 'M', 'E', ' ', 'O', 'V', 'E', 'R'];
  const pixelSize = 10;
  const letterGap = 1.4;
  const wordSpace = 3.0;

  let cursorCol = 0;
  const blocks: Array<{ x: number; y: number; key: string }> = [];

  letters.forEach((char, idx) => {
    if (char === ' ') {
      cursorCol += wordSpace;
      return;
    }
    const grid = GAME_OVER_PIXEL_GLYPHS[char];
    if (!grid || !grid[0]) return;
    const cols = grid[0].length;
    grid.forEach((row, r) => {
      for (let c = 0; c < cols; c += 1) {
        if (row[c] === '1') {
          blocks.push({
            x: (cursorCol + c) * pixelSize,
            y: r * pixelSize,
            key: `${idx}-${r}-${c}`,
          });
        }
      }
    });
    cursorCol += cols + letterGap;
  });

  const totalWidth = (cursorCol - letterGap) * pixelSize;
  const startX = 440 - totalWidth / 2;
  const startY = 162;

  return (
    <g
      transform={`translate(${startX}, ${startY})`}
      className={fadingOut ? 'animate-gameover-fadeout' : blinking ? 'animate-gameover-blink' : ''}
      shapeRendering="crispEdges"
      aria-label="GAME OVER"
    >
      <g transform={`translate(${pixelSize * 0.72}, ${pixelSize * 0.72})`} fill="#B4BDDE">
        {blocks.map((block) => (
          <rect key={`d2-${block.key}`} x={block.x} y={block.y} width={pixelSize} height={pixelSize} />
        ))}
      </g>
      <g transform={`translate(${pixelSize * 0.36}, ${pixelSize * 0.36})`} fill="#B4BDDE">
        {blocks.map((block) => (
          <rect key={`d1-${block.key}`} x={block.x} y={block.y} width={pixelSize} height={pixelSize} />
        ))}
      </g>
      <g fill="#17243D">
        {blocks.map((block) => (
          <rect key={block.key} x={block.x} y={block.y} width={pixelSize} height={pixelSize} />
        ))}
      </g>
    </g>
  );
};

const BOOT_BRAND_PIXEL_GLYPHS: Record<string, string[]> = {
  S: ['011110', '110011', '110000', '011110', '000011', '000011', '110011', '011110'],
  m: ['00000000', '00000000', '11101110', '11011011', '11011011', '11011011', '11011011', '11011011'],
  a: ['000000', '000000', '011110', '000011', '011111', '110011', '110011', '011111'],
  r: ['00000', '00000', '11011', '11111', '11000', '11000', '11000', '11000'],
  t: ['01100', '01100', '11111', '01100', '01100', '01100', '01101', '00111'],
  D: ['111100', '110110', '110011', '110011', '110011', '110011', '110110', '111100'],
  e: ['000000', '000000', '011110', '110011', '111111', '110000', '110011', '011110'],
  s: ['00000', '00000', '01111', '11000', '01110', '00011', '00011', '11110'],
  k: ['110000', '110000', '110011', '110110', '111100', '110110', '110011', '110011'],
};

const PixelBootBrandBanner: React.FC = () => {
  const letters = ['S', 'm', 'a', 'r', 't', 'D', 'e', 's', 'k'];
  const pixelSize = 7.5;
  const letterGap = 1.4;

  let cursorCol = 0;
  const blocks: Array<{ x: number; y: number; key: string }> = [];

  letters.forEach((char, idx) => {
    const grid = BOOT_BRAND_PIXEL_GLYPHS[char];
    if (!grid || !grid[0]) return;
    const cols = grid[0].length;
    grid.forEach((row, r) => {
      for (let c = 0; c < cols; c += 1) {
        if (row[c] === '1') {
          blocks.push({
            x: (cursorCol + c) * pixelSize,
            y: r * pixelSize,
            key: `boot-${idx}-${r}-${c}`,
          });
        }
      }
    });
    cursorCol += cols + letterGap;
  });

  const totalWidth = (cursorCol - letterGap) * pixelSize;
  const startX = 440 - totalWidth / 2;
  const startY = 194;

  return (
    <g className="animate-boot-brand-slow" aria-label="SmartDesk REMOTE AGENT">
      <g transform={`translate(${startX}, ${startY})`} shapeRendering="crispEdges">
        <g transform={`translate(${pixelSize * 0.72}, ${pixelSize * 0.72})`} fill="#2F4375">
          {blocks.map((block) => (
            <rect key={`bd2-${block.key}`} x={block.x} y={block.y} width={pixelSize} height={pixelSize} />
          ))}
        </g>
        <g transform={`translate(${pixelSize * 0.36}, ${pixelSize * 0.36})`} fill="#516BA4">
          {blocks.map((block) => (
            <rect key={`bd1-${block.key}`} x={block.x} y={block.y} width={pixelSize} height={pixelSize} />
          ))}
        </g>
        <g fill="#FFFFFF">
          {blocks.map((block) => (
            <rect key={block.key} x={block.x} y={block.y} width={pixelSize} height={pixelSize} />
          ))}
        </g>
      </g>
      <text
        x="440"
        y="286"
        textAnchor="middle"
        fill="#8499C7"
        fontSize="13.5"
        fontWeight="700"
        fontFamily="'JetBrains Mono', monospace"
        letterSpacing="0.28em"
      >
        REMOTE AGENT
      </text>
    </g>
  );
};

const PixelObstacleCactus: React.FC<{
  x: number;
  transitionMs: number;
  fadingOut: boolean;
}> = ({ x, transitionMs, fadingOut }) => (
  <g
    style={{
      transform: `translate(${x}px, 409px)`,
      transition: transitionMs > 0 ? `transform ${transitionMs}ms linear` : 'none',
    }}
    shapeRendering="crispEdges"
    aria-hidden="true"
  >
    <g className={fadingOut ? 'animate-gameover-fadeout' : ''}>
      <g transform="scale(3.1)" fill="#17243D">
        <rect x="4" y="0" width="2" height="14.5" />
        <rect x="0" y="3" width="2" height="5" />
        <rect x="1" y="7" width="3" height="2" />
        <rect x="8" y="2" width="2" height="5.5" />
        <rect x="6" y="6.5" width="3" height="2" />
        <rect x="4.5" y="1" width="0.6" height="11" fill="#2F4375" />
      </g>
    </g>
  </g>
);

export const TabletShowcase: React.FC<TabletShowcaseProps> = ({
  dinoPose,
  tabletStage,
  endSequencePhase = 'idle',
  endSequenceFromStage = 4,
  isScreenPickerOpen,
  selectedShareSource,
  activeTicket = null,
  endingTicket = null,
  notification = null,
  onDismissNotification,
  onAllowControl,
  onDenyControl,
  onStopControl,
  onDeclineStopControl,
  onConfirmEndSession,
  onOpenScreenPicker,
  onCloseScreenPicker,
  onSelectShareSource,
  displaySources,
  isDisplayLoading = false,
  onSelectDisplaySource,
  localStream = null,
  onToggleSharePause,
  resolution = '1920 × 1080',
  deviceType = 'Laptop',
  deviceStatus = 'verified',
  isDeviceSelected = true,
  isHudControlsHidden: controlledHudHidden,
  onToggleHudControls,
  compact = false,
}) => {
  const effectiveTicket = endSequencePhase !== 'idle' ? endingTicket ?? activeTicket : activeTicket;
  const displayTicketId = effectiveTicket?.id ?? 'INC-2026-0042';
  const displayTicketTitle = effectiveTicket?.title ?? 'Không kết nối được VPN';
  const displayTechnician = effectiveTicket?.technician ?? 'Trần Văn Kỹ Thuật';
  const prevStageRef = useRef<TabletStage>(1);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const [isSteppingFast, setIsSteppingFast] = useState(false);

  const isDevicePoweredOn = isDeviceSelected && deviceStatus === 'verified';
  const [prevPoweredOn, setPrevPoweredOn] = useState(isDevicePoweredOn);
  const [isBooting, setIsBooting] = useState(false);
  const [bootPace, setBootPace] = useState<'brisk' | 'slow' | 'stopped'>('brisk');
  const [cactusApproached, setCactusApproached] = useState(false);
  const [localHudHidden, setLocalHudHidden] = useState(false);
  const isHudControlsHidden = controlledHudHidden ?? localHudHidden;
  const hasRealDisplays = displaySources !== undefined;

  const setIsHudControlsHidden = (hidden: boolean) => {
    if (onToggleHudControls) {
      onToggleHudControls(hidden);
    } else {
      setLocalHudHidden(hidden);
    }
  };

  if (prevPoweredOn !== isDevicePoweredOn) {
    setPrevPoweredOn(isDevicePoweredOn);
    setIsBooting(isDevicePoweredOn);
    setBootPace('brisk');
    if (!isDevicePoweredOn && !onToggleHudControls) {
      setLocalHudHidden(false);
    }
  }

  useEffect(() => {
    if (!isBooting) return;
    const slowTimer = window.setTimeout(() => setBootPace('slow'), 880);
    const stopTimer = window.setTimeout(() => setBootPace('stopped'), 1720);
    const endTimer = window.setTimeout(() => setIsBooting(false), 2400);
    return () => {
      window.clearTimeout(slowTimer);
      window.clearTimeout(stopTimer);
      window.clearTimeout(endTimer);
    };
  }, [isBooting]);

  useEffect(() => {
    if (endSequencePhase === 'approaching') {
      setCactusApproached(false);
      const raf = window.requestAnimationFrame(() => {
        setCactusApproached(true);
      });
      return () => window.cancelAnimationFrame(raf);
    }
    if (endSequencePhase === 'idle') {
      setCactusApproached(false);
    }
  }, [endSequencePhase]);

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream ?? null;
    }
  }, [localStream, tabletStage, endSequencePhase]);

  const isCollisionActive =
    endSequencePhase === 'approaching' ||
    endSequencePhase === 'gameover-blink' ||
    endSequencePhase === 'fadeout';

  const effectiveStage: TabletStage = isBooting
    ? 1
    : isCollisionActive
      ? endSequenceFromStage
      : endSequencePhase === 'respawn'
        ? 1
        : tabletStage;
  const stageMetrics = STAGE_METRICS[effectiveStage];

  useEffect(() => {
    const prev = prevStageRef.current;
    if (prev !== effectiveStage) {
      prevStageRef.current = effectiveStage;
      if (
        endSequencePhase === 'idle' &&
        isDevicePoweredOn &&
        effectiveStage !== 4 &&
        !(prev === 4 && effectiveStage === 5)
      ) {
        setIsSteppingFast(true);
        const timer = window.setTimeout(() => {
          setIsSteppingFast(false);
        }, 650);
        return () => window.clearTimeout(timer);
      }
      setIsSteppingFast(false);
    }
  }, [effectiveStage, isDevicePoweredOn, endSequencePhase]);

  const isEndSequence = endSequencePhase !== 'idle';
  const showTopHud = shouldShowTabletHoldControls(effectiveStage, endSequencePhase);
  const showTopLeftHud =
    isCollisionActive ||
    effectiveStage === 2 ||
    effectiveStage === 3 ||
    effectiveStage === 5;
  const isRightActionDisabled = false;
  const isSharingActive = !isEndSequence && effectiveStage === 4;
  const isActiveScene =
    endSequencePhase === 'idle' &&
    (effectiveStage === 2 || effectiveStage === 3 || effectiveStage === 5);
  const isMovingGround =
    endSequencePhase === 'approaching' ||
    (endSequencePhase === 'idle' && (isSteppingFast || (isActiveScene && dinoPose !== 'idle')));
  const isRunningLegs =
    endSequencePhase === 'approaching' ||
    (endSequencePhase === 'idle' && (isSteppingFast || (isActiveScene && dinoPose === 'run')));
  const isDinoBlinking =
    endSequencePhase === 'gameover-blink' ||
    endSequencePhase === 'fadeout' ||
    endSequencePhase === 'respawn';
  const isDinoFadingOut = endSequencePhase === 'fadeout';
  const dinoTransitionMs = endSequencePhase === 'respawn' ? 0 : 650;
  const cactusHitX = STAGE_METRICS[endSequenceFromStage].x + 62;
  const cactusRenderX =
    endSequencePhase === 'approaching'
      ? cactusApproached
        ? cactusHitX
        : 895
      : cactusHitX;

  const handleRightControlClick = () => {
    if (!isDevicePoweredOn || isBooting || isEndSequence) return;
    if (tabletStage === 3) {
      onOpenScreenPicker();
    } else if (tabletStage === 4 || tabletStage === 5) {
      onToggleSharePause();
    }
  };

  const cameraHousingClass = isDevicePoweredOn
    ? 'bg-[#092916] ring-1 ring-[#4ADE80] shadow-[0_0_9px_2px_rgba(34,197,94,0.9)]'
    : 'bg-[#1E293B] ring-1 ring-[#475569]';

  const cameraCoreClass = isDevicePoweredOn ? 'bg-[#22C55E]' : 'bg-[#64748B]';

  return (
    <div className="relative w-full mx-auto select-none">
      <div
        className={`mx-auto w-[94%] ${compact ? 'h-3 -mb-2' : 'h-4 -mb-2.5'} rounded-full bg-[#17243D]/20 blur-md pointer-events-none`}
        aria-hidden="true"
      />

      <div
        className={`relative w-full ${
          compact ? 'rounded-[18px] p-[4px]' : 'rounded-[26px] lg:rounded-[32px] p-[5px] lg:p-[7px]'
        } bg-gradient-to-b from-[#2A2C31] via-[#17181C] to-[#0B0C0E] shadow-[0_20px_48px_-14px_rgba(12,14,18,0.42),0_4px_14px_rgba(12,14,18,0.18)] ring-1 ring-[#3E4148]/60`}
      >
        <div
          className={`${compact ? 'hidden' : 'block'} absolute -top-[2.5px] left-[10%] w-[4.5%] h-[2.5px] rounded-t-sm bg-[#2D3036]`}
          aria-hidden="true"
        />
        <div
          className={`${compact ? 'hidden' : 'block'} absolute -top-[2.5px] left-[16%] w-[4.5%] h-[2.5px] rounded-t-sm bg-[#2D3036]`}
          aria-hidden="true"
        />

        <div
          className={`relative w-full ${
            compact ? 'rounded-[15px] p-[7px]' : 'rounded-[22px] lg:rounded-[26px] p-[11px] lg:p-[15px]'
          } bg-[#0A0B0E]`}
        >
          {isDeviceSelected && (
            <div
              className={`absolute top-[2.5px] lg:top-[4px] left-1/2 -translate-x-1/2 z-20 ${
                compact ? 'w-[5px] h-[5px]' : 'w-[7px] h-[7px] lg:w-[8px] lg:h-[8px]'
              } rounded-full flex items-center justify-center transition-all duration-200 ${cameraHousingClass}`}
              aria-hidden="true"
            >
              <div
                className={`${compact ? 'w-[3px] h-[3px]' : 'w-[4px] h-[4px] lg:w-[4.5px] lg:h-[4.5px]'} rounded-full flex items-center justify-center ${cameraCoreClass}`}
              >
                {isDevicePoweredOn && (
                  <div
                    className={`${compact ? 'w-[1px] h-[1px]' : 'w-[1.5px] h-[1.5px]'} rounded-full bg-[#DCFCE7]`}
                  />
                )}
              </div>
            </div>
          )}

          <div
            data-testid="tablet-screen"
            data-stage={effectiveStage}
            data-end-phase={endSequencePhase}
            data-powered={isDevicePoweredOn ? 'on' : 'off'}
            className={`relative w-full aspect-[1.52/1] ${
              compact ? 'rounded-[9px]' : 'rounded-[12px] lg:rounded-[14px]'
            } ${isDevicePoweredOn ? 'bg-[#F4F6FB]' : 'bg-[#090B0F]'} overflow-hidden shadow-inner`}
          >
            {!isDevicePoweredOn ? (
              <div
                className="relative w-full h-full bg-[#090B0F]"
                role="img"
                aria-label={
                  isDeviceSelected
                    ? 'Màn hình tablet tắt do thiết bị chưa xác minh hoặc đã khóa'
                    : 'Màn hình tablet tắt do chưa chọn thiết bị'
                }
              >
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      'linear-gradient(128deg, rgba(255,255,255,0.035) 0%, rgba(255,255,255,0.008) 38%, rgba(0,0,0,0) 62%, rgba(255,255,255,0.015) 100%)',
                  }}
                />
              </div>
            ) : (
              <>
                {isSharingActive ? (
                  <div className="relative w-full h-full bg-[#090B0F] overflow-hidden">
                    {localStream ? (
                      <video
                        ref={localVideoRef}
                        id="local-preview"
                        autoPlay
                        muted
                        playsInline
                        className="w-full h-full object-contain bg-[#090B0F] block"
                      />
                    ) : (
                      <LiveShareScreen
                        selectedShareSource={selectedShareSource}
                        ticketId={displayTicketId}
                        ticketTitle={displayTicketTitle}
                        resolution={resolution}
                      />
                    )}

                    <svg
                      viewBox="0 0 880 578"
                      className="absolute inset-0 w-full h-full pointer-events-none z-20"
                      xmlns="http://www.w3.org/2000/svg"
                    >
                      <defs>
                        <filter id="liveRedGlowOverlay" x="-60%" y="-60%" width="220%" height="220%">
                          <feGaussianBlur stdDeviation="2.2" result="blur" />
                          <feMerge>
                            <feMergeNode in="blur" />
                            <feMergeNode in="SourceGraphic" />
                          </feMerge>
                        </filter>
                      </defs>

                      {isHudControlsHidden ? (
                        <g
                          transform="translate(814, 30)"
                          className="pointer-events-auto cursor-pointer outline-none focus:outline-none"
                          style={{ outline: 'none' }}
                          onClick={() => setIsHudControlsHidden(false)}
                          role="button"
                          tabIndex={0}
                          data-testid="btn-show-tablet-hud"
                          aria-label="Hiện thẻ LIVE và nút tạm dừng"
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setIsHudControlsHidden(false);
                            }
                          }}
                        >
                          <rect x="-4" y="-4" width="34" height="36" fill="transparent" />
                          <rect x="2" y="2" width="26" height="28" fill="#0B1220" fillOpacity="0.55" />
                          <rect x="0" y="0" width="26" height="28" fill="#17243D" stroke="#F4F6FB" strokeWidth="1.8" />
                          <rect x="14" y="8" width="3" height="3" fill="#F4F6FB" />
                          <rect x="11" y="11" width="3" height="3" fill="#F4F6FB" />
                          <rect x="8" y="14" width="3" height="3" fill="#F4F6FB" />
                          <rect x="11" y="17" width="3" height="3" fill="#F4F6FB" />
                          <rect x="14" y="20" width="3" height="3" fill="#F4F6FB" />
                        </g>
                      ) : (
                        <g transform="translate(674, 30)">
                          <g
                            className="pointer-events-auto cursor-pointer outline-none focus:outline-none"
                            style={{ outline: 'none' }}
                            onClick={handleRightControlClick}
                            role="button"
                            tabIndex={0}
                            aria-label="Tạm dừng chia sẻ màn hình"
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleRightControlClick();
                              }
                            }}
                          >
                            <rect x="-4" y="-6" width="138" height="40" fill="transparent" />
                            <rect x="2" y="2" width="88" height="28" fill="#0B1220" fillOpacity="0.55" />
                            <rect x="0" y="0" width="88" height="28" fill="#17243D" stroke="#F4F6FB" strokeWidth="1.8" />
                            <rect
                              x="13"
                              y="10.5"
                              width="7"
                              height="7"
                              fill="#FF3B30"
                              filter="url(#liveRedGlowOverlay)"
                              className="animate-live-dot"
                            />
                            <text
                              x="29"
                              y="18.8"
                              fill="#F4F6FB"
                              fontSize="13"
                              fontWeight="700"
                              fontFamily="'JetBrains Mono', monospace"
                              letterSpacing="0.1em"
                            >
                              LIVE
                            </text>

                            <rect x="98" y="2" width="36" height="28" fill="#0B1220" fillOpacity="0.55" />
                            <rect x="96" y="0" width="36" height="28" fill="#F4F6FB" stroke="#17243D" strokeWidth="1.8" />
                            <rect x="108.5" y="7.5" width="3.8" height="13" fill="#17243D" />
                            <rect x="115.7" y="7.5" width="3.8" height="13" fill="#17243D" />
                          </g>

                          <g
                            transform="translate(140, 0)"
                            className="pointer-events-auto cursor-pointer outline-none focus:outline-none"
                            style={{ outline: 'none' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              setIsHudControlsHidden(true);
                            }}
                            role="button"
                            tabIndex={0}
                            data-testid="btn-hide-tablet-hud"
                            aria-label="Ẩn thẻ LIVE và nút tạm dừng"
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                e.stopPropagation();
                                setIsHudControlsHidden(true);
                              }
                            }}
                          >
                            <rect x="-2" y="-6" width="32" height="40" fill="transparent" />
                            <rect x="2" y="2" width="26" height="28" fill="#0B1220" fillOpacity="0.55" />
                            <rect x="0" y="0" width="26" height="28" fill="#17243D" stroke="#F4F6FB" strokeWidth="1.8" />
                            <rect x="9" y="8" width="3" height="3" fill="#F4F6FB" />
                            <rect x="12" y="11" width="3" height="3" fill="#F4F6FB" />
                            <rect x="15" y="14" width="3" height="3" fill="#F4F6FB" />
                            <rect x="12" y="17" width="3" height="3" fill="#F4F6FB" />
                            <rect x="9" y="20" width="3" height="3" fill="#F4F6FB" />
                          </g>
                        </g>
                      )}
                    </svg>
                  </div>
                ) : (
                  <svg
                    viewBox="0 0 880 578"
                    className="w-full h-full block"
                    xmlns="http://www.w3.org/2000/svg"
                    role="img"
                    aria-label={`SmartDesk Remote Agent tablet interface (stage ${tabletStage}, ${resolution})`}
                  >
                    <defs>
                      <linearGradient id="tabTopSkyFade" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#F4F6FB" stopOpacity="1" />
                        <stop offset="100%" stopColor="#F4F6FB" stopOpacity="0" />
                      </linearGradient>

                      <linearGradient id="groundEdgeGradient" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0%" stopColor="#000000" />
                        <stop offset="8%" stopColor="#FFFFFF" />
                        <stop offset="92%" stopColor="#FFFFFF" />
                        <stop offset="100%" stopColor="#000000" />
                      </linearGradient>
                      <mask id="groundEdgeMask">
                        <rect x="0" y="448" width="880" height="58" fill="url(#groundEdgeGradient)" />
                      </mask>
                      <clipPath id="groundScrollClip">
                        <rect x="0" y="448" width="880" height="58" />
                      </clipPath>
                      <pattern
                        id="pixelProgressSegments"
                        x="3.4"
                        y="0"
                        width="12"
                        height="14"
                        patternUnits="userSpaceOnUse"
                      >
                        <rect x="0" y="0" width="9.5" height="14" fill="#FFFFFF" />
                        <rect x="9.5" y="0" width="2.5" height="14" fill="#000000" />
                      </pattern>
                      <mask id="pixelProgressMask">
                        <rect x="3.4" y="0" width="255.2" height="14" fill="url(#pixelProgressSegments)" />
                      </mask>
                    </defs>

                    <rect width="880" height="578" fill="#F4F6FB" />

                    <image
                      href={cityscapeImg}
                      x="0"
                      y="83"
                      width="880"
                      height="495"
                      preserveAspectRatio="xMidYMid meet"
                      style={{
                        mixBlendMode: 'multiply',
                        filter: 'brightness(1.06) contrast(1.05)',
                      }}
                    />

                    <rect x="0" y="82" width="880" height="44" fill="url(#tabTopSkyFade)" />

                    <g mask="url(#groundEdgeMask)" clipPath="url(#groundScrollClip)">
                      <rect x="0" y="454.8" width="880" height="48" fill="#F4F6FB" />
                      <line x1="0" y1="454" x2="880" y2="454" stroke="#2F4375" strokeWidth="1.2" strokeOpacity="0.65" />
                      <g
                        className={
                          isSteppingFast
                            ? 'animate-ground-scroll-fast'
                            : isMovingGround
                              ? 'animate-ground-scroll'
                              : ''
                        }
                      >
                        <GroundTile offsetX={0} />
                        <GroundTile offsetX={440} />
                        <GroundTile offsetX={880} />
                      </g>
                    </g>

                    {showTopLeftHud && (
                      <g
                        transform="translate(40, 34)"
                        style={{
                          opacity: endSequencePhase === 'fadeout' ? 0 : 1,
                          transition: 'opacity 420ms ease-out',
                        }}
                      >
                        <text
                          x="0"
                          y="12"
                          fill="#17243D"
                          fontSize="13.5"
                          fontWeight="700"
                          fontFamily="'JetBrains Mono', monospace"
                          letterSpacing="0.02em"
                        >
                          {displayTicketId}
                        </text>
                        <text
                          x="144"
                          y="12"
                          textAnchor="middle"
                          fill="#17243D"
                          fillOpacity="0.5"
                          fontSize="13.5"
                          fontWeight="600"
                          fontFamily="'JetBrains Mono', monospace"
                        >
                          |
                        </text>
                        <text
                          x="160"
                          y="12"
                          fill="#17243D"
                          fontSize="13.5"
                          fontWeight="700"
                          fontFamily="'JetBrains Mono', monospace"
                          letterSpacing="0.01em"
                        >
                          {displayTicketTitle}
                        </text>

                        <g transform="translate(0, 23)" shapeRendering="crispEdges">
                          <rect x="2" y="2" width="262" height="14" fill="#17243D" />
                          <rect x="0" y="0" width="262" height="14" fill="#F4F6FB" stroke="#17243D" strokeWidth="1.8" />
                          <g mask="url(#pixelProgressMask)">
                            <rect
                              x="3.4"
                              y="3.2"
                              height="7.6"
                              fill="#2F4375"
                              style={{
                                width: `${stageMetrics.fillWidth}px`,
                                opacity: stageMetrics.fillWidth > 0 ? 1 : 0,
                                transition: 'width 650ms linear, opacity 220ms ease-out',
                              }}
                            />
                          </g>
                        </g>

                        <text
                          x="0"
                          y="59"
                          fill="#17243D"
                          fillOpacity="0.68"
                          fontSize="11.5"
                          fontWeight="500"
                          fontFamily="'JetBrains Mono', monospace"
                          letterSpacing="0.01em"
                        >
                          {displayTechnician} | {deviceType}
                        </text>
                      </g>
                    )}

                    {showTopHud && (
                      <g
                        transform={
                          shouldShowTabletHudHideToggle(effectiveStage, endSequencePhase)
                            ? 'translate(674, 30)'
                            : 'translate(708, 30)'
                        }
                      >
                        <g
                          opacity={isRightActionDisabled ? 0.42 : 1}
                          className={`${isRightActionDisabled ? 'cursor-not-allowed' : 'cursor-pointer'} outline-none focus:outline-none`}
                          style={{ outline: 'none' }}
                          onClick={isRightActionDisabled ? undefined : handleRightControlClick}
                          role={isRightActionDisabled ? undefined : 'button'}
                          aria-label={
                            tabletStage === 3
                              ? 'Chọn màn hình chia sẻ'
                              : tabletStage === 5
                                ? 'Tiếp tục chia sẻ màn hình'
                                : 'Chờ kết nối sẵn sàng'
                          }
                        >
                          <rect x="-4" y="-6" width="138" height="40" fill="transparent" />
                          <rect x="2" y="2" width="88" height="28" fill="#17243D" />
                          <rect x="0" y="0" width="88" height="28" fill="#F4F6FB" stroke="#17243D" strokeWidth="1.8" />
                          <rect x="13" y="10.5" width="7" height="7" fill="#8499C7" />
                          <text
                            x="29"
                            y="18.8"
                            fill="#17243D"
                            fontSize="13"
                            fontWeight="700"
                            fontFamily="'JetBrains Mono', monospace"
                            letterSpacing="0.1em"
                          >
                            HOLD
                          </text>

                          <rect x="98" y="2" width="36" height="28" fill="#17243D" />
                          <rect x="96" y="0" width="36" height="28" fill="#F4F6FB" stroke="#17243D" strokeWidth="1.8" />
                          <polygon points="109,7.5 109,20.5 121,14" fill="#17243D" />
                        </g>
                      </g>
                    )}

                    {isCollisionActive && (
                      <PixelObstacleCactus
                        x={cactusRenderX}
                        transitionMs={endSequencePhase === 'approaching' ? APPROACH_DURATION_MS - 30 : 0}
                        fadingOut={endSequencePhase === 'fadeout'}
                      />
                    )}

                    {(endSequencePhase === 'gameover-blink' || endSequencePhase === 'fadeout') && (
                      <PixelGameOverBanner
                        blinking={endSequencePhase === 'gameover-blink'}
                        fadingOut={endSequencePhase === 'fadeout'}
                      />
                    )}

                    <g
                      style={{
                        transform: `translate(${stageMetrics.x}px, 383px)`,
                        transition: dinoTransitionMs > 0 ? `transform ${dinoTransitionMs}ms linear` : 'none',
                      }}
                    >
                      <g className={isDinoFadingOut ? 'animate-gameover-fadeout' : ''}>
                        <g className={isDinoBlinking ? 'animate-dino-revive-blink' : ''}>
                          <g transform="scale(3.1)">
                            <g
                              className={
                                isSteppingFast
                                  ? 'animate-dino-run-fast'
                                  : isRunningLegs
                                    ? 'animate-dino-run'
                                    : isActiveScene && dinoPose === 'jump'
                                      ? 'animate-dino-jump'
                                      : ''
                              }
                            >
                              <g fill="#17243D">
                                <rect x="11" y="1.5" width="10" height="1" />
                                <rect x="10" y="2.5" width="12" height="4" />
                                <rect x="10" y="6.5" width="7.2" height="1" />
                                <rect x="10" y="7.5" width="10.2" height="1" />
                                <rect x="7.5" y="8.5" width="10" height="1" />
                                <rect x="5.8" y="9.5" width="12.2" height="1" />
                                <rect x="4.5" y="10.5" width="14" height="1" />
                                <rect x="3.5" y="11.5" width="15.5" height="1" />
                                <rect x="2.5" y="12.5" width="16.8" height="1.2" />
                                <rect x="2" y="13.7" width="17.3" height="2" />
                                <rect x="2.5" y="15.7" width="16.5" height="1.3" />
                                <rect x="3.2" y="17" width="15.2" height="1.2" />
                                <rect x="4.2" y="18.2" width="13.5" height="1.2" />
                                <rect x="5.5" y="19.4" width="11" height="1.1" />
                                <rect x="19" y="12" width="1.8" height="1" />
                                <rect x="19.8" y="13" width="1" height="1" />
                                <rect x="-0.2" y="11.5" width="1.4" height="2" />
                                <rect x="0.8" y="12.5" width="1.6" height="3" />
                                <rect x="1.8" y="14" width="1.4" height="2.8" />

                                {dinoPose === 'jump' && !isSteppingFast && isActiveScene ? (
                                  <>
                                    <rect x="7" y="20.5" width="2.3" height="1.1" />
                                    <rect x="7.8" y="21.6" width="2.4" height="0.8" />
                                    <rect x="12" y="20.5" width="2.3" height="1.1" />
                                    <rect x="12.8" y="21.6" width="2.4" height="0.8" />
                                  </>
                                ) : isRunningLegs ? (
                                  <>
                                    <g className={isSteppingFast ? 'animate-dino-leg-a-fast' : 'animate-dino-leg-a'}>
                                      <rect x="7" y="20.5" width="2.3" height="1" />
                                      <rect x="7.7" y="21.5" width="2.4" height="0.8" />
                                      <rect x="12" y="20.5" width="2.3" height="1.7" />
                                      <rect x="12" y="22.1" width="3.1" height="0.9" />
                                    </g>
                                    <g className={isSteppingFast ? 'animate-dino-leg-b-fast' : 'animate-dino-leg-b'}>
                                      <rect x="7" y="20.5" width="2.3" height="1.7" />
                                      <rect x="7" y="22.1" width="3.1" height="0.9" />
                                      <rect x="12" y="20.5" width="2.3" height="1" />
                                      <rect x="12.7" y="21.5" width="2.4" height="0.8" />
                                    </g>
                                  </>
                                ) : (
                                  <>
                                    <rect x="7" y="20.5" width="2.3" height="1.7" />
                                    <rect x="7" y="22.1" width="3.1" height="0.9" />
                                    <rect x="12" y="20.5" width="2.3" height="1.7" />
                                    <rect x="12" y="22.1" width="3.1" height="0.9" />
                                  </>
                                )}
                              </g>

                              <rect x="14.5" y="3.7" width="1" height="1" fill="#F4F6FB" />
                            </g>
                          </g>
                        </g>
                      </g>
                    </g>
                  </svg>
                )}

                {isBooting && (
                  <>
                    <div
                      className="absolute inset-0 z-20 bg-[#05070B] overflow-hidden pointer-events-none animate-boot-backdrop-dissolve"
                      role="status"
                      aria-label="Đang khởi động SmartDesk Remote Agent"
                    >
                      <svg viewBox="0 0 880 578" className="w-full h-full block" xmlns="http://www.w3.org/2000/svg">
                        <defs>
                          <filter id="bootMoonGlow" x="-50%" y="-50%" width="200%" height="200%">
                            <feGaussianBlur stdDeviation="4" result="moonBlur" />
                            <feMerge>
                              <feMergeNode in="moonBlur" />
                              <feMergeNode in="SourceGraphic" />
                            </feMerge>
                          </filter>
                          <clipPath id="bootGroundClip">
                            <rect x="0" y="390" width="880" height="115" />
                          </clipPath>
                        </defs>

                        <rect width="880" height="578" fill="#05070B" />

                        <g transform="translate(424, 92)" filter="url(#bootMoonGlow)">
                          <path
                            d="M18 0C8.2 1.8 1 10.4 1 20.6C1 32 10.2 41.2 21.6 41.2C26.4 41.2 30.8 39.6 34.3 36.8C24.8 37.8 16.5 30.8 15.6 21.2C14.7 12.1 20.6 3.9 29.2 1.8C25.7 0.2 21.8 -0.6 18 0Z"
                            fill="#F8FAFC"
                          />
                        </g>

                        <g className="animate-boot-star-a" fill="#F8FAFC">
                          <rect x="218" y="106" width="2.5" height="10" />
                          <rect x="214" y="110" width="10" height="2.5" />
                          <rect x="668" y="64" width="2.5" height="10" />
                          <rect x="664" y="68" width="10" height="2.5" />
                          <rect x="342" y="218" width="2" height="8" />
                          <rect x="339" y="221" width="8" height="2" />
                          <rect x="574" y="206" width="2" height="8" />
                          <rect x="571" y="209" width="8" height="2" />
                        </g>
                        <g className="animate-boot-star-b" fill="#CBD5E1">
                          <rect x="96" y="168" width="2" height="8" />
                          <rect x="93" y="171" width="8" height="2" />
                          <rect x="774" y="138" width="2" height="8" />
                          <rect x="771" y="141" width="8" height="2" />
                          <rect x="692" y="204" width="2" height="7" />
                          <rect x="689.5" y="206.5" width="7" height="2" />
                          <rect x="28" y="214" width="3" height="3" />
                          <rect x="510" y="172" width="3" height="3" />
                        </g>

                        <g className="animate-boot-cloud" stroke="#475569" strokeWidth="1.2" fill="none">
                          <path d="M104 268 H174 M112 260 H126 V254 H146 V260 H164 V268" />
                          <path d="M368 292 H424 M378 286 H392 V281 H406 V286 H416 V292" />
                          <path d="M724 274 H798 M734 266 H748 V260 H768 V266 H786 V274" />
                        </g>

                        <PixelBootBrandBanner />

                        <g clipPath="url(#bootGroundClip)">
                          <line x1="0" y1="454" x2="880" y2="454" stroke="#E2E8F0" strokeWidth="1.4" />
                          <g className="animate-boot-ground-decel">
                            <BootNightGroundTile />
                          </g>
                        </g>
                      </svg>
                    </div>

                    <svg
                      viewBox="0 0 880 578"
                      className="absolute inset-0 z-[21] w-full h-full block pointer-events-none animate-boot-dino-dissolve"
                      xmlns="http://www.w3.org/2000/svg"
                      aria-hidden="true"
                    >
                      <defs>
                        <filter id="bootDinoGlow" x="-40%" y="-40%" width="180%" height="180%">
                          <feGaussianBlur stdDeviation="3.4" result="glow" />
                          <feMerge>
                            <feMergeNode in="glow" />
                            <feMergeNode in="SourceGraphic" />
                          </feMerge>
                        </filter>
                      </defs>

                      <g transform="translate(232, 383)" filter="url(#bootDinoGlow)">
                        <g className="animate-boot-dino-jump-decel">
                          <g transform="scale(3.1)">
                            <g
                              className={
                                bootPace === 'brisk'
                                  ? 'animate-dino-run-brisk'
                                  : bootPace === 'slow'
                                    ? 'animate-dino-run-slow'
                                    : ''
                              }
                            >
                              <g fill="#FFFFFF">
                                <rect x="11" y="1.5" width="10" height="1" />
                                <rect x="10" y="2.5" width="12" height="4" />
                                <rect x="10" y="6.5" width="7.2" height="1" />
                                <rect x="10" y="7.5" width="10.2" height="1" />
                                <rect x="7.5" y="8.5" width="10" height="1" />
                                <rect x="5.8" y="9.5" width="12.2" height="1" />
                                <rect x="4.5" y="10.5" width="14" height="1" />
                                <rect x="3.5" y="11.5" width="15.5" height="1" />
                                <rect x="2.5" y="12.5" width="16.8" height="1.2" />
                                <rect x="2" y="13.7" width="17.3" height="2" />
                                <rect x="2.5" y="15.7" width="16.5" height="1.3" />
                                <rect x="3.2" y="17" width="15.2" height="1.2" />
                                <rect x="4.2" y="18.2" width="13.5" height="1.2" />
                                <rect x="5.5" y="19.4" width="11" height="1.1" />
                                <rect x="19" y="12" width="1.8" height="1" />
                                <rect x="19.8" y="13" width="1" height="1" />
                                <rect x="-0.2" y="11.5" width="1.4" height="2" />
                                <rect x="0.8" y="12.5" width="1.6" height="3" />
                                <rect x="1.8" y="14" width="1.4" height="2.8" />

                                {bootPace === 'stopped' ? (
                                  <>
                                    <rect x="7" y="20.5" width="2.3" height="1.7" />
                                    <rect x="7" y="22.1" width="3.1" height="0.9" />
                                    <rect x="12" y="20.5" width="2.3" height="1.7" />
                                    <rect x="12" y="22.1" width="3.1" height="0.9" />
                                  </>
                                ) : (
                                  <>
                                    <g
                                      className={
                                        bootPace === 'brisk'
                                          ? 'animate-dino-leg-a-brisk'
                                          : 'animate-dino-leg-a-slow'
                                      }
                                    >
                                      <rect x="7" y="20.5" width="2.3" height="1" />
                                      <rect x="7.7" y="21.5" width="2.4" height="0.8" />
                                      <rect x="12" y="20.5" width="2.3" height="1.7" />
                                      <rect x="12" y="22.1" width="3.1" height="0.9" />
                                    </g>
                                    <g
                                      className={
                                        bootPace === 'brisk'
                                          ? 'animate-dino-leg-b-brisk'
                                          : 'animate-dino-leg-b-slow'
                                      }
                                    >
                                      <rect x="7" y="20.5" width="2.3" height="1.7" />
                                      <rect x="7" y="22.1" width="3.1" height="0.9" />
                                      <rect x="12" y="20.5" width="2.3" height="1" />
                                      <rect x="12.7" y="21.5" width="2.4" height="0.8" />
                                    </g>
                                  </>
                                )}
                              </g>
                              <rect x="14.5" y="3.7" width="1" height="1" fill="#05070B" />
                            </g>
                          </g>
                        </g>
                      </g>
                    </svg>
                  </>
                )}
              </>
            )}

            {isDevicePoweredOn && !isBooting && isScreenPickerOpen && tabletStage === 3 && (
              <div
                className="absolute inset-0 z-30 bg-[#17243D]/45 backdrop-blur-[1.5px] flex items-center justify-center p-3 sm:p-5"
                role="dialog"
                aria-modal="true"
                aria-label="Chọn nguồn màn hình chia sẻ"
              >
                <div
                  className={`animate-tablet-push-in w-full bg-[#F4F6FB] border-[2px] border-[#17243D] text-[#17243D] ${
                    compact
                      ? 'max-w-[436px] p-2.5 shadow-[2px_2px_0px_#17243D]'
                      : 'max-w-[436px] xl:max-w-[568px] p-3 sm:p-3.5 xl:p-5 shadow-[3px_3px_0px_#17243D] xl:shadow-[4px_4px_0px_#17243D]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 pb-1.5 xl:pb-2.5 border-b border-[#B4BDDE]/75">
                    <div className="flex items-center gap-1.5 xl:gap-2 min-w-0">
                      <svg
                        viewBox="0 0 12 12"
                        fill="none"
                        xmlns="http://www.w3.org/2000/svg"
                        className={compact ? 'w-2.5 h-2.5 shrink-0' : 'w-3 h-3 xl:w-3.5 xl:h-3.5 shrink-0'}
                        aria-hidden="true"
                      >
                        <g fill="#17243D">
                          <rect x="1" y="2" width="10" height="7" />
                          <rect x="2" y="3" width="8" height="5" fill="#F4F6FB" />
                          <rect x="4" y="9" width="4" height="1" />
                          <rect x="3" y="10" width="6" height="1" />
                          <rect x="4" y="4" width="4" height="3" fill="#2F4375" />
                        </g>
                      </svg>
                      <h3
                        className={`font-mono-tech font-bold uppercase tracking-[0.1em] text-[#516BA4] truncate ${
                          compact ? 'text-[7.5px]' : 'text-[8.5px] xl:text-[10.5px]'
                        }`}
                      >
                        CHỌN MÀN HÌNH CHIA SẺ
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={onCloseScreenPicker}
                      aria-label="Đóng"
                      className="text-[#8499C7] hover:text-[#17243D] leading-none cursor-pointer p-0.5 shrink-0"
                    >
                      <svg viewBox="0 0 10 10" fill="none" className="w-2.5 h-2.5 xl:w-3 xl:h-3">
                        <rect x="1" y="1" width="2" height="2" fill="currentColor" />
                        <rect x="7" y="1" width="2" height="2" fill="currentColor" />
                        <rect x="3" y="3" width="4" height="4" fill="currentColor" />
                        <rect x="1" y="7" width="2" height="2" fill="currentColor" />
                        <rect x="7" y="7" width="2" height="2" fill="currentColor" />
                      </svg>
                    </button>
                  </div>

                  <p
                    className={`font-mono-tech font-medium text-[#17243D] leading-[1.35] ${
                      compact ? 'mt-1.5 text-[8px]' : 'mt-2 xl:mt-3 text-[9.5px] xl:text-[11px]'
                    }`}
                  >
                    {hasRealDisplays
                      ? 'Chọn màn hình Windows để chia sẻ với kỹ thuật viên'
                      : 'Chọn cửa sổ hoặc màn hình để chia sẻ với kỹ thuật viên'}
                  </p>

                  {hasRealDisplays ? (
                    isDisplayLoading ? (
                      <div className="py-5 text-center font-mono-tech text-[10px] xl:text-[11px] text-[#516BA4]">
                        Đang tải danh sách màn hình...
                      </div>
                    ) : displaySources.length === 0 ? (
                      <div className="py-5 text-center font-mono-tech text-[10px] xl:text-[11px] text-[#DC2626]">
                        Không tìm thấy màn hình để chia sẻ.
                      </div>
                    ) : (
                      <div
                        className={`mt-2.5 grid gap-2 max-h-[210px] overflow-y-auto pr-0.5 ${
                          displaySources.length === 1
                            ? 'grid-cols-1 max-w-[210px] mx-auto'
                            : displaySources.length === 2
                              ? 'grid-cols-2'
                              : 'grid-cols-3'
                        } ${compact ? '' : 'xl:mt-3.5 xl:gap-3'}`}
                      >
                        {displaySources.map((source) => (
                          <button
                            key={source.id}
                            type="button"
                            onClick={() => onSelectDisplaySource?.(source)}
                            className={`group border-[1.5px] border-[#17243D] bg-[#E8EEF9] hover:bg-[#17243D] hover:text-white text-left transition-colors cursor-pointer flex flex-col justify-between shadow-[2px_2px_0px_#17243D] ${
                              compact ? 'p-2' : 'p-2 xl:p-3'
                            }`}
                          >
                            <div className="w-full aspect-[16/10] border border-[#17243D]/45 group-hover:border-white/40 bg-white group-hover:bg-white/10 p-1.5 xl:p-2 flex flex-col justify-between">
                              <div className="h-2 xl:h-2.5 w-2/3 bg-[#2F4375] group-hover:bg-white/75" />
                              <div className="h-3 xl:h-4 w-full bg-[#8499C7]/55 group-hover:bg-white/30" />
                            </div>
                            <div
                              className={`mt-2 flex flex-col justify-start ${
                                compact ? 'min-h-[26px]' : 'min-h-[26px] xl:mt-2.5 xl:min-h-[32px]'
                              }`}
                            >
                              <p
                                className={`font-mono-tech font-bold leading-tight truncate ${
                                  compact ? 'text-[9.5px]' : 'text-[9.5px] xl:text-[11px]'
                                }`}
                              >
                                {source.name}
                              </p>
                              <p
                                className={`font-mono-tech opacity-75 mt-0.5 ${
                                  compact ? 'text-[8px]' : 'text-[8px] xl:text-[9px]'
                                }`}
                              >
                                {source.width} × {source.height}
                              </p>
                            </div>
                          </button>
                        ))}
                      </div>
                    )
                  ) : (
                    <div className={`mt-2.5 grid grid-cols-3 gap-2 ${compact ? '' : 'xl:mt-3.5 xl:gap-3'}`}>
                      <button
                        type="button"
                        onClick={() => onSelectShareSource('full-screen')}
                        className={`group border-[1.5px] border-[#17243D] bg-[#E8EEF9] hover:bg-[#17243D] hover:text-white text-left transition-colors cursor-pointer flex flex-col justify-between shadow-[2px_2px_0px_#17243D] ${
                          compact ? 'p-2' : 'p-2 xl:p-3'
                        }`}
                      >
                        <div className="w-full aspect-[16/10] border border-[#17243D]/45 group-hover:border-white/40 bg-white group-hover:bg-white/10 p-1.5 xl:p-2 flex flex-col justify-between">
                          <div className="h-2 xl:h-2.5 w-2/3 bg-[#2F4375] group-hover:bg-white/75" />
                          <div className="h-3 xl:h-4 w-full bg-[#8499C7]/55 group-hover:bg-white/30" />
                        </div>
                        <div className={`mt-2 flex flex-col justify-start ${compact ? 'min-h-[26px]' : 'min-h-[26px] xl:mt-2.5 xl:min-h-[32px]'}`}>
                          <p className={`font-mono-tech font-bold leading-tight ${compact ? 'text-[9.5px]' : 'text-[9.5px] xl:text-[11px]'}`}>
                            Toàn màn hình
                          </p>
                          <p className={`font-mono-tech opacity-75 mt-0.5 ${compact ? 'text-[8px]' : 'text-[8px] xl:text-[9px]'}`}>
                            {resolution}
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => onSelectShareSource('forticlient-window')}
                        className={`group border-[1.5px] border-[#17243D] bg-[#E8EEF9] hover:bg-[#17243D] hover:text-white text-left transition-colors cursor-pointer flex flex-col justify-between shadow-[2px_2px_0px_#17243D] ${
                          compact ? 'p-2' : 'p-2 xl:p-3'
                        }`}
                      >
                        <div className="w-full aspect-[16/10] border border-[#17243D]/45 group-hover:border-white/40 bg-white group-hover:bg-white/10 p-1.5 xl:p-2 flex items-center justify-center">
                          <div className="w-4/5 h-4/5 border border-[#2F4375]/45 group-hover:border-white/45 bg-[#2F4375]/20 group-hover:bg-white/35" />
                        </div>
                        <div className={`mt-2 flex flex-col justify-start ${compact ? 'min-h-[26px]' : 'min-h-[26px] xl:mt-2.5 xl:min-h-[32px]'}`}>
                          <p className={`font-mono-tech font-bold leading-tight ${compact ? 'text-[9.5px]' : 'text-[9.5px] xl:text-[11px]'}`}>
                            Cửa sổ ứng dụng
                          </p>
                          <p className={`font-mono-tech opacity-75 mt-0.5 truncate ${compact ? 'text-[8px]' : 'text-[8px] xl:text-[9px]'}`}>
                            SmartDesk
                          </p>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => onSelectShareSource('browser-tab')}
                        className={`group border-[1.5px] border-[#17243D] bg-[#E8EEF9] hover:bg-[#17243D] hover:text-white text-left transition-colors cursor-pointer flex flex-col justify-between shadow-[2px_2px_0px_#17243D] ${
                          compact ? 'p-2' : 'p-2 xl:p-3'
                        }`}
                      >
                        <div className="w-full aspect-[16/10] border border-[#17243D]/45 group-hover:border-white/40 bg-white group-hover:bg-white/10 p-1.5 xl:p-2 flex flex-col gap-1 xl:gap-1.5">
                          <div className="h-1.5 xl:h-2 w-full bg-[#2F4375]/60 group-hover:bg-white/60" />
                          <div className="flex-1 bg-[#8499C7]/35 group-hover:bg-white/25" />
                        </div>
                        <div className={`mt-2 flex flex-col justify-start ${compact ? 'min-h-[26px]' : 'min-h-[26px] xl:mt-2.5 xl:min-h-[32px]'}`}>
                          <p className={`font-mono-tech font-bold leading-tight ${compact ? 'text-[9.5px]' : 'text-[9.5px] xl:text-[11px]'}`}>
                            Tab trình duyệt
                          </p>
                        </div>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {isDevicePoweredOn && !isBooting && notification && (
              <div
                key={notification.id}
                className={`absolute left-1/2 -translate-x-1/2 z-40 pointer-events-auto ${
                  compact
                    ? 'top-2 w-[84%] max-w-[270px]'
                    : 'top-3 sm:top-3.5 w-[64%] max-w-[336px]'
                }`}
                role="alertdialog"
                aria-live="polite"
              >
                <div
                  className={`animate-tablet-push-in bg-[#F4F6FB] border-[2px] border-[#17243D] text-[#17243D] ${
                    compact
                      ? 'px-2.5 py-1.5 shadow-[2px_2px_0px_#17243D]'
                      : 'px-3 py-2 shadow-[3px_3px_0px_#17243D]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 pb-1 border-b border-[#B4BDDE]/75">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <svg
                        viewBox="0 0 12 12"
                        fill="none"
                        xmlns="http://www.w3.org/2000/svg"
                        className={compact ? 'w-2.5 h-2.5 shrink-0' : 'w-3 h-3 shrink-0'}
                        aria-hidden="true"
                      >
                        {notification.kind === 'end-session' ? (
                          <g fill="#17243D">
                            <rect x="5" y="1" width="2" height="5" />
                            <rect x="2" y="3" width="2" height="2" />
                            <rect x="8" y="3" width="2" height="2" />
                            <rect x="1" y="5" width="2" height="4" />
                            <rect x="9" y="5" width="2" height="4" />
                            <rect x="3" y="9" width="6" height="2" />
                          </g>
                        ) : (
                          <g fill="#17243D">
                            <rect x="1" y="3" width="10" height="6" />
                            <rect x="2" y="4" width="2" height="1" fill="#F4F6FB" />
                            <rect x="5" y="4" width="2" height="1" fill="#F4F6FB" />
                            <rect x="8" y="4" width="2" height="1" fill="#F4F6FB" />
                            <rect x="3" y="7" width="6" height="1" fill="#F4F6FB" />
                          </g>
                        )}
                      </svg>
                      <span
                        className={`font-mono-tech font-bold uppercase tracking-[0.12em] text-[#516BA4] truncate ${
                          compact ? 'text-[7px]' : 'text-[8px]'
                        }`}
                      >
                        SMARTDESK
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={onDismissNotification}
                      aria-label="Đóng thông báo"
                      className="text-[#8499C7] hover:text-[#17243D] leading-none cursor-pointer p-0.5 shrink-0"
                    >
                      <svg viewBox="0 0 10 10" fill="none" className="w-2 h-2">
                        <rect x="1" y="1" width="2" height="2" fill="currentColor" />
                        <rect x="7" y="1" width="2" height="2" fill="currentColor" />
                        <rect x="3" y="3" width="4" height="4" fill="currentColor" />
                        <rect x="1" y="7" width="2" height="2" fill="currentColor" />
                        <rect x="7" y="7" width="2" height="2" fill="currentColor" />
                      </svg>
                    </button>
                  </div>

                  <p
                    className={`font-mono-tech font-medium text-[#17243D] leading-[1.35] ${
                      compact ? 'mt-1 text-[8.5px]' : 'mt-1.5 text-[10px]'
                    }`}
                  >
                    {notification.kind === 'grant-control'
                      ? `Cho phép ${displayTechnician} điều khiển bàn phím & chuột?`
                      : notification.kind === 'stop-control'
                        ? `Dừng quyền điều khiển bàn phím & chuột của ${displayTechnician}?`
                        : `Kết thúc phiên hỗ trợ với ${displayTechnician}?`}
                  </p>

                  <div
                    className={`flex items-center justify-end gap-2.5 ${
                      compact ? 'mt-1 pt-0.5' : 'mt-1.5 pt-1'
                    }`}
                  >
                    {notification.kind === 'grant-control' ? (
                      <>
                        <button
                          type="button"
                          onClick={onDenyControl}
                          className={`font-mono-tech font-bold text-[#DC2626] hover:text-[#B91C1C] hover:underline cursor-pointer px-1 py-0.5 transition-colors ${
                            compact ? 'text-[8.5px]' : 'text-[10px]'
                          }`}
                        >
                          Từ chối
                        </button>
                        <span className="text-[#B4BDDE] text-[9px] select-none" aria-hidden="true">
                          |
                        </span>
                        <button
                          type="button"
                          onClick={onAllowControl}
                          className={`font-mono-tech font-bold text-[#15803D] hover:text-[#166534] hover:underline cursor-pointer px-1 py-0.5 transition-colors ${
                            compact ? 'text-[8.5px]' : 'text-[10px]'
                          }`}
                        >
                          Cho phép
                        </button>
                      </>
                    ) : notification.kind === 'stop-control' ? (
                      <>
                        <button
                          type="button"
                          onClick={onDeclineStopControl ?? onDismissNotification}
                          className={`font-mono-tech font-bold text-[#2F4375] hover:text-[#17243D] hover:underline cursor-pointer px-1 py-0.5 transition-colors ${
                            compact ? 'text-[8.5px]' : 'text-[10px]'
                          }`}
                        >
                          Không
                        </button>
                        <span className="text-[#B4BDDE] text-[9px] select-none" aria-hidden="true">
                          |
                        </span>
                        <button
                          type="button"
                          onClick={onStopControl}
                          className={`font-mono-tech font-bold text-[#DC2626] hover:text-[#B91C1C] hover:underline cursor-pointer px-1 py-0.5 transition-colors ${
                            compact ? 'text-[8.5px]' : 'text-[10px]'
                          }`}
                        >
                          Dừng
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={onDismissNotification}
                          className={`font-mono-tech font-bold text-[#2F4375] hover:text-[#17243D] hover:underline cursor-pointer px-1 py-0.5 transition-colors ${
                            compact ? 'text-[8.5px]' : 'text-[10px]'
                          }`}
                        >
                          Không
                        </button>
                        <span className="text-[#B4BDDE] text-[9px] select-none" aria-hidden="true">
                          |
                        </span>
                        <button
                          type="button"
                          onClick={onConfirmEndSession}
                          className={`font-mono-tech font-bold text-[#DC2626] hover:text-[#B91C1C] hover:underline cursor-pointer px-1 py-0.5 transition-colors ${
                            compact ? 'text-[8.5px]' : 'text-[10px]'
                          }`}
                        >
                          Kết thúc
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
