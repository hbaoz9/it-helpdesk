import { memo } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import type { LoginVisualState } from '../loginVisualState';
import { LaptopScene } from './LaptopScene';
import { LaptopScreen } from './LaptopScreen';
import './InteractiveLaptop.css';

export interface InteractiveLaptopProps {
  visualState: LoginVisualState;
  typingPulse?: number;
}

interface LaptopPose {
  rotateY: number;
  rotateX: number;
  y: number;
  scale: number;
}

const LAPTOP_POSES: Record<LoginVisualState, LaptopPose> = {
  idle: { rotateY: -10, rotateX: 2, y: 0, scale: 1 },
  'email-focus': { rotateY: -4.5, rotateX: 1, y: -3, scale: 1.015 },
  'email-typing': { rotateY: -4, rotateX: 1.4, y: -4, scale: 1.018 },
  'email-ready': { rotateY: -6.5, rotateX: 1.2, y: -2, scale: 1.01 },
  'password-focus': { rotateY: -7.5, rotateX: -1.5, y: -3, scale: 1.015 },
  'password-visible': { rotateY: -2.5, rotateX: 2.6, y: -5, scale: 1.022 },
  submitting: { rotateY: 0, rotateX: 0.8, y: -5, scale: 1.02 },
  success: { rotateY: 0, rotateX: 0, y: -7, scale: 1.03 },
  error: { rotateY: -6, rotateX: 1, y: 0, scale: 1 },
};

function InteractiveLaptopComponent({
  visualState,
  typingPulse = 0,
}: InteractiveLaptopProps) {
  const prefersReducedMotion = useReducedMotion();
  const pose = LAPTOP_POSES[visualState];

  // Subtle tactile micro-dip when user types characters into email
  const typingOffset =
    !prefersReducedMotion && visualState === 'email-typing'
      ? (typingPulse % 2 === 0 ? -1.4 : 0.8)
      : 0;

  return (
    <div className={`il-root is-visual-${visualState}`}>
      <LaptopScene />

      <motion.div
        className="il-stage-entry"
        initial={prefersReducedMotion ? false : { opacity: 0, y: 22 }}
        animate={{ opacity: 1, y: 0 }}
        transition={
          prefersReducedMotion
            ? { duration: 0 }
            : { duration: 0.58, ease: [0.22, 1, 0.36, 1] }
        }
      >
        {/* Gentle idle floating wrapper via CSS keyframe (paused when reduced motion) */}
        <div
          className={`il-float-carrier${visualState === 'idle' ? ' is-floating' : ''}`}
        >
          <motion.div
            className="il-laptop-3d"
            animate={
              prefersReducedMotion
                ? { x: 0 }
                : {
                    rotateY: pose.rotateY,
                    rotateX: pose.rotateX,
                    y: pose.y + typingOffset,
                    scale: pose.scale,
                    x:
                      visualState === 'error'
                        ? [0, -7, 7, -4.5, 4.5, 0]
                        : 0,
                  }
            }
            transition={
              visualState === 'error'
                ? {
                    x: { duration: 0.42, ease: 'easeInOut' },
                    default: { duration: 0.38, ease: [0.22, 1, 0.36, 1] },
                  }
                : {
                    type: 'spring',
                    stiffness: 170,
                    damping: 22,
                    mass: 0.85,
                  }
            }
          >
            {/* 1. Glossy 3D Royal-Blue Laptop Screen Lid */}
            <div className="il-lid-frame">
              <div className="il-lid-camera" aria-hidden="true">
                <span className="il-camera-lens" />
                <span className="il-camera-led" />
              </div>

              <LaptopScreen
                visualState={visualState}
                typingPulse={typingPulse}
              />
            </div>

            {/* 2. Precision Hinge */}
            <div className="il-hinge" aria-hidden="true" />

            {/* 3. Foreshortened 3D Glossy Silver-Ice Base & Keyboard Deck */}
            <div className="il-base-wrap" aria-hidden="true">
              <div className="il-base-deck">
                <div className="il-keyboard-well">
                  <div className="il-key-row">
                    <span /><span /><span /><span /><span /><span /><span /><span />
                  </div>
                  <div className="il-key-row">
                    <span /><span /><span /><span /><span /><span /><span /><span />
                  </div>
                  <div className="il-key-row is-space-row">
                    <span /><span className="is-spacebar" /><span />
                  </div>
                </div>
                <div className="il-trackpad" />
              </div>

              <div className="il-base-front-lip">
                <span className="il-thumb-notch" />
                <span className="il-side-ports">
                  <i />
                  <i />
                  <i />
                </span>
              </div>
            </div>

            {/* 4. Desk Contact Shadow & Dynamic Screen Reflection */}
            <div className="il-desk-shadow" aria-hidden="true" />
          </motion.div>
        </div>
      </motion.div>
    </div>
  );
}

export const InteractiveLaptop = memo(InteractiveLaptopComponent);
export default InteractiveLaptop;
