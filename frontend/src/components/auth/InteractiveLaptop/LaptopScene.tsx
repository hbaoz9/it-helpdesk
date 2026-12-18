import { memo } from 'react';

/**
 * Bright SaaS 3D decorative scene inspired by SmartDesk's glossy sky-blue visual identity:
 * - Soft sky-blue & white silk waves + ambient backlight glow
 * - Minimalist 3D glossy potted green desk plant (left)
 * - 3D glossy sky-blue IT support headphones (right)
 * - Subtle floating light particles
 */
function LaptopSceneComponent() {
  return (
    <div className="il-scene-decor" aria-hidden="true">
      {/* Ambient silk wave backdrop */}
      <svg
        viewBox="0 0 680 620"
        fill="none"
        preserveAspectRatio="none"
        className="il-scene-waves"
      >
        <defs>
          <linearGradient id="ilWaveGradA" x1="0%" y1="0%" x2="100%" y2="95%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.88" />
            <stop offset="52%" stopColor="#D3E6FF" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#8EC0FF" stopOpacity="0.45" />
          </linearGradient>
          <linearGradient id="ilWaveGradB" x1="100%" y1="10%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#7EB6FF" stopOpacity="0.35" />
            <stop offset="55%" stopColor="#DCEBFF" stopOpacity="0.62" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0.92" />
          </linearGradient>
        </defs>
        <path
          d="M-40 155 C 160 35, 380 285, 720 110 L 720 620 L -40 620 Z"
          fill="url(#ilWaveGradA)"
        />
        <path
          d="M-40 155 C 160 35, 380 285, 720 110"
          stroke="rgba(255, 255, 255, 0.94)"
          strokeWidth="2.2"
        />
        <path
          d="M-50 430 C 195 310, 460 535, 730 375 L 730 620 L -50 620 Z"
          fill="url(#ilWaveGradB)"
        />
        <path
          d="M-50 430 C 195 310, 460 535, 730 375"
          stroke="rgba(255, 255, 255, 0.95)"
          strokeWidth="2"
        />
      </svg>

      {/* Soft blue radial aura behind laptop */}
      <div className="il-ambient-halo" />

      {/* Floating ambient particles & soft 3D glass accents */}
      <span className="il-mote il-mote-1" />
      <span className="il-mote il-mote-2" />
      <span className="il-mote il-mote-3" />
      <span className="il-floating-orb il-orb-top" />

      {/* Desk surface horizon & soft reflection plane */}
      <div className="il-desk-plane" />

      {/* Left Prop: 3D Glossy Potted Green Desk Plant */}
      <div className="il-prop-plant">
        <svg viewBox="0 0 120 156" fill="none" className="il-prop-svg">
          <defs>
            <linearGradient id="ilLeafCenter" x1="25%" y1="0%" x2="80%" y2="100%">
              <stop offset="0%" stopColor="#5EEAD4" />
              <stop offset="35%" stopColor="#22C55E" />
              <stop offset="100%" stopColor="#15803D" />
            </linearGradient>
            <linearGradient id="ilLeafLeft" x1="0%" y1="10%" x2="90%" y2="100%">
              <stop offset="0%" stopColor="#4ADE80" />
              <stop offset="55%" stopColor="#16A34A" />
              <stop offset="100%" stopColor="#166534" />
            </linearGradient>
            <linearGradient id="ilLeafRight" x1="85%" y1="0%" x2="15%" y2="100%">
              <stop offset="0%" stopColor="#6EE7B7" />
              <stop offset="50%" stopColor="#22C55E" />
              <stop offset="100%" stopColor="#15803D" />
            </linearGradient>
            <linearGradient id="ilPotBody" x1="0%" y1="0%" x2="100%" y2="85%">
              <stop offset="0%" stopColor="#FFFFFF" />
              <stop offset="58%" stopColor="#E6F0FF" />
              <stop offset="100%" stopColor="#B8D3FA" />
            </linearGradient>
          </defs>
          {/* Soft desk contact shadow */}
          <ellipse cx="60" cy="147" rx="34" ry="6" fill="rgba(23, 75, 170, 0.14)" />
          {/* Left leaf */}
          <path
            d="M55 96 C 24 88, 12 58, 18 36 C 36 40, 54 62, 57 94 Z"
            fill="url(#ilLeafLeft)"
          />
          <path
            d="M21 39 C 35 53, 47 71, 55 92"
            stroke="rgba(255, 255, 255, 0.42)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          {/* Right leaf */}
          <path
            d="M64 96 C 95 88, 107 58, 101 38 C 83 42, 66 63, 62 94 Z"
            fill="url(#ilLeafRight)"
          />
          <path
            d="M98 41 C 84 55, 72 72, 64 92"
            stroke="rgba(255, 255, 255, 0.42)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
          {/* Center tall leaf */}
          <path
            d="M60 95 C 40 68, 41 30, 60 10 C 79 30, 80 68, 60 95 Z"
            fill="url(#ilLeafCenter)"
          />
          <path
            d="M60 16 V 91"
            stroke="rgba(255, 255, 255, 0.5)"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          {/* Glossy white-ice ceramic pot */}
          <path
            d="M34 95 H 86 L 81 141 C 80.5 144.5, 77.5 147, 74 147 H 46 C 42.5 147, 39.5 144.5, 39 141 L 34 95 Z"
            fill="url(#ilPotBody)"
          />
          <rect
            x="31"
            y="89"
            width="58"
            height="9"
            rx="4.5"
            fill="#FFFFFF"
            stroke="#D2E4FC"
            strokeWidth="1"
          />
        </svg>
      </div>

      {/* Right Prop: 3D Glossy Sky-Blue Support Headphones */}
      <div className="il-prop-headphones">
        <svg viewBox="0 0 138 136" fill="none" className="il-prop-svg">
          <defs>
            <linearGradient id="ilBandGrad" x1="15%" y1="0%" x2="85%" y2="100%">
              <stop offset="0%" stopColor="#A6D0FF" />
              <stop offset="48%" stopColor="#4E97FF" />
              <stop offset="100%" stopColor="#2165ED" />
            </linearGradient>
            <linearGradient id="ilCupOuter" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#8CC0FF" />
              <stop offset="50%" stopColor="#3C89FF" />
              <stop offset="100%" stopColor="#174BAA" />
            </linearGradient>
            <linearGradient id="ilCupCushion" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#D6E8FF" />
              <stop offset="100%" stopColor="#6AAEFF" />
            </linearGradient>
          </defs>
          {/* Soft desk contact shadow */}
          <ellipse cx="70" cy="126" rx="46" ry="7" fill="rgba(23, 75, 170, 0.15)" />
          {/* Headband arch */}
          <path
            d="M28 84 V 66 C 28 36, 46 18, 69 18 C 92 18, 110 36, 110 66 V 84"
            stroke="url(#ilBandGrad)"
            strokeWidth="12"
            strokeLinecap="round"
          />
          <path
            d="M32 64 C 32 38, 48 22, 69 22 C 90 22, 106 38, 106 64"
            stroke="rgba(255, 255, 255, 0.55)"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          {/* Left Earcup */}
          <g transform="rotate(-8 32 92)">
            <rect x="25" y="70" width="17" height="44" rx="8.5" fill="url(#ilCupCushion)" />
            <rect x="14" y="68" width="20" height="48" rx="10" fill="url(#ilCupOuter)" />
            <ellipse cx="22" cy="92" rx="4" ry="13" fill="rgba(255, 255, 255, 0.28)" />
          </g>
          {/* Right Earcup */}
          <g transform="rotate(8 106 92)">
            <rect x="96" y="70" width="17" height="44" rx="8.5" fill="url(#ilCupCushion)" />
            <rect x="104" y="68" width="20" height="48" rx="10" fill="url(#ilCupOuter)" />
            <ellipse cx="115" cy="92" rx="4" ry="13" fill="rgba(255, 255, 255, 0.24)" />
          </g>
        </svg>
      </div>
    </div>
  );
}

export const LaptopScene = memo(LaptopSceneComponent);
