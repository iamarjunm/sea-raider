'use client';

import React, { useId, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Square } from 'lucide-react';
import { toSocialText } from '../../lib/currency';

export interface PixiSpinButtonProps {
  onSpin: () => void;
  isSpinning: boolean;
  disabled?: boolean;
  isBonusActive?: boolean;
  bonusSpinsRemaining?: number;
  bonusTotalSpins?: number;
  bonusFinale?: boolean;
  isAutoActive?: boolean;
  isTurbo?: boolean;
  isReady?: boolean;
  isSocial?: boolean;
  className?: string;
  assetSrc?: string;
  spinLabel?: string;
  ariaLabel?: string;
}

const COMPASS_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315];
const DIAL_TICKS = Array.from({ length: 24 }, (_, i) => i * 15);

/**
 * Precision-Machined Nautical Compass-Helm & Dual-Arrow Casino Spin Emblem.
 * 100% vector SVG metallic bevel craft (zero muddy AI bitmap wheels, razor-sharp
 * from 400x225 popouts up to 4K Retina) with 180° spring-kick physics on click
 * or Spacebar, continuous smooth rotation while spinning, and unmistakable
 * dual-chasing curved spin arrows.
 */
export default function PixiSpinButton({
  onSpin,
  isSpinning,
  disabled = false,
  isBonusActive = false,
  bonusSpinsRemaining = 0,
  bonusTotalSpins = 0,
  bonusFinale = false,
  isAutoActive = false,
  isTurbo = false,
  isReady,
  isSocial = false,
  className = '',
  spinLabel,
  ariaLabel,
}: PixiSpinButtonProps) {
  const uid = useId().replace(/:/g, '');
  const reducedMotion = Boolean(useReducedMotion());
  const [isPressed, setIsPressed] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [clickPulseCount, setClickPulseCount] = useState(0);
  const [wheelKickCount, setWheelKickCount] = useState(0);
  const [arrowKickCount, setArrowKickCount] = useState(0);

  const [prevSpinning, setPrevSpinning] = useState(isSpinning);
  const [kickedOnClick, setKickedOnClick] = useState(false);
  if (isSpinning !== prevSpinning) {
    setPrevSpinning(isSpinning);
    if (isSpinning && !prevSpinning && !isBonusActive) {
      if (kickedOnClick) {
        setKickedOnClick(false);
      } else {
        setClickPulseCount((c) => c + 1);
        setWheelKickCount((c) => c + 1);
        setArrowKickCount((c) => c + 1);
      }
    } else if (!isSpinning && kickedOnClick) {
      setKickedOnClick(false);
    }
  }

  const readyState = isReady ?? (!disabled && !isSpinning && !isAutoActive && !isBonusActive);
  const interactive = !disabled;
  const useActiveRing = isSpinning || isBonusActive;
  const wheelHoverNudge = isHovered && interactive && !useActiveRing ? 15 : 0;
  const wheelTargetRotation = wheelKickCount * 180 + wheelHoverNudge;

  const resolvedAriaLabel =
    ariaLabel ||
    (isBonusActive
      ? bonusFinale
        ? 'Wild Surge final spin'
        : `Free spins: ${bonusSpinsRemaining} remaining`
      : isSpinning
      ? toSocialText('Stop', isSocial)
      : toSocialText('Spin', isSocial));

  const goldBezelId = `spin-gold-${uid}`;
  const bronzeRimId = `spin-bronze-${uid}`;
  const lugGradId = `spin-lug-${uid}`;
  const arrowGradId = `spin-arrow-${uid}`;
  const stopBezelId = `spin-stop-${uid}`;
  const bonusBezelId = `spin-bonus-${uid}`;

  const activeBezelStroke = isBonusActive
    ? `url(#${bonusBezelId})`
    : isSpinning
    ? `url(#${stopBezelId})`
    : `url(#${goldBezelId})`;

  return (
    <motion.button
      type="button"
      onClick={() => {
        if (disabled) return;
        setClickPulseCount((c) => c + 1);
        if (!isSpinning && !isBonusActive) {
          setKickedOnClick(true);
          setWheelKickCount((c) => c + 1);
          setArrowKickCount((c) => c + 1);
        }
        onSpin();
      }}
      onPointerDown={() => {
        if (!disabled) setIsPressed(true);
      }}
      onPointerUp={() => setIsPressed(false)}
      onPointerLeave={() => {
        setIsPressed(false);
        setIsHovered(false);
      }}
      onPointerCancel={() => setIsPressed(false)}
      onPointerEnter={() => {
        if (!disabled) setIsHovered(true);
      }}
      disabled={disabled}
      aria-label={resolvedAriaLabel}
      whileHover={interactive && !reducedMotion ? { scale: 1.05 } : undefined}
      whileTap={interactive && !reducedMotion ? { scaleX: 0.94, scaleY: 0.91 } : undefined}
      transition={{ type: 'spring', stiffness: 520, damping: 24, mass: 0.65 }}
      style={{ transitionProperty: 'color, opacity, filter' }}
      className={`bet-dock__spin group relative flex h-[78px] w-[78px] shrink-0 flex-col items-center justify-center overflow-visible rounded-full border-0 bg-transparent p-0 text-center sm:h-[98px] sm:w-[98px] ${
        isBonusActive ? 'bet-dock__spin--bonus' : ''
      } ${readyState ? 'bet-dock__spin--ready' : ''} ${
        isSpinning ? 'bet-dock__spin--spinning' : ''
      } ${isPressed ? 'bet-dock__spin--pressed' : ''} ${className}`}
    >
      {/* Subtle breathing warm antique-gold rim gleam when ready */}
      {readyState && !reducedMotion && (
        <span
          aria-hidden="true"
          className="bet-dock__spin-gleam pointer-events-none absolute inset-[8%] z-0 rounded-full"
        />
      )}

      {/* Crisp one-shot antique-brass ring pulse on click or Spacebar */}
      {!reducedMotion && (
        <AnimatePresence>
          {clickPulseCount > 0 && (
            <motion.span
              key={clickPulseCount}
              aria-hidden="true"
              className="pointer-events-none absolute inset-[12%] z-0 rounded-full border border-[#f2ca70]/55"
              initial={{ scale: 0.95, opacity: 0.65 }}
              animate={{ scale: 1.28, opacity: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
            />
          )}
        </AnimatePresence>
      )}

      {/* Precision-Machined Symmetrical Nautical Compass-Helm Outer Bezel (SVG) */}
      <motion.span
        className="bet-dock__spin-medallion pointer-events-none absolute inset-0 z-[1]"
        aria-hidden="true"
        initial={false}
        animate={reducedMotion ? undefined : { rotate: wheelTargetRotation }}
        transition={{ type: 'spring', stiffness: 220, damping: 19, mass: 0.85 }}
      >
        <span
          className={`bet-dock__spin-wheel-rotor relative block h-full w-full ${
            useActiveRing && !reducedMotion
              ? isTurbo
                ? 'bet-dock__spin-wheel-rotor--spinning bet-dock__spin-wheel-rotor--turbo'
                : 'bet-dock__spin-wheel-rotor--spinning'
              : ''
          }`}
        >
          <svg
            viewBox="0 0 120 120"
            className="h-full w-full overflow-visible"
            aria-hidden="true"
            focusable="false"
          >
            <defs>
              <linearGradient id={goldBezelId} x1="12%" y1="8%" x2="88%" y2="92%">
                <stop offset="0%" stopColor="#fff6d2" />
                <stop offset="28%" stopColor="#edc15e" />
                <stop offset="56%" stopColor="#b97f20" />
                <stop offset="82%" stopColor="#f2ca70" />
                <stop offset="100%" stopColor="#7a4c0e" />
              </linearGradient>

              <linearGradient id={stopBezelId} x1="12%" y1="8%" x2="88%" y2="92%">
                <stop offset="0%" stopColor="#ffd8c2" />
                <stop offset="32%" stopColor="#d96b48" />
                <stop offset="65%" stopColor="#842619" />
                <stop offset="100%" stopColor="#d8825c" />
              </linearGradient>

              <linearGradient id={bonusBezelId} x1="12%" y1="8%" x2="88%" y2="92%">
                <stop offset="0%" stopColor="#d2fff6" />
                <stop offset="34%" stopColor="#48d8be" />
                <stop offset="68%" stopColor="#e8ba54" />
                <stop offset="100%" stopColor="#1b7a6c" />
              </linearGradient>

              <linearGradient id={bronzeRimId} x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#3c2611" />
                <stop offset="50%" stopColor="#1c1108" />
                <stop offset="100%" stopColor="#2e1c0c" />
              </linearGradient>

              <linearGradient id={lugGradId} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#fff2c2" />
                <stop offset="46%" stopColor="#d69c38" />
                <stop offset="100%" stopColor="#5e3608" />
              </linearGradient>
            </defs>

            {/* 8 Symmetrical Machined Helm-Compass Bezel Lugs */}
            {COMPASS_ANGLES.map((deg) => (
              <g key={deg} transform={`rotate(${deg} 60 60)`}>
                <path
                  d={
                    deg % 90 === 0
                      ? 'M55.6 12.2 L57.4 4.2 C58.3 2.6 61.7 2.6 62.6 4.2 L64.4 12.2 Z'
                      : 'M56.5 12.6 L58.1 6.4 C58.8 5.0 61.2 5.0 61.9 6.4 L63.5 12.6 Z'
                  }
                  fill={`url(#${lugGradId})`}
                  stroke="#1c0f04"
                  strokeWidth="1.2"
                  strokeLinejoin="round"
                />
                <circle
                  cx="60"
                  cy={deg % 90 === 0 ? 7.2 : 9.1}
                  r={deg % 90 === 0 ? 1.35 : 1.05}
                  fill="#fff7d6"
                  opacity="0.82"
                />
              </g>
            ))}

            {/* Outer dark forged-bronze backing ring */}
            <circle
              cx="60"
              cy="60"
              r="49.2"
              fill={`url(#${bronzeRimId})`}
              stroke="#120903"
              strokeWidth="1.8"
            />

            {/* Main chamfered metallic gold bezel */}
            <circle
              cx="60"
              cy="60"
              r="45.2"
              fill="none"
              stroke={activeBezelStroke}
              strokeWidth="5.8"
            />

            {/* Crisp outer specular hairline */}
            <circle
              cx="60"
              cy="60"
              r="48.1"
              fill="none"
              stroke="rgba(255, 246, 212, 0.42)"
              strokeWidth="0.9"
            />

            {/* Precision 24-tick nautical chronometer ring */}
            {DIAL_TICKS.map((deg) => {
              const isMajor = deg % 45 === 0;
              return (
                <line
                  key={deg}
                  x1="60"
                  y1={isMajor ? 14.2 : 15.2}
                  x2="60"
                  y2={isMajor ? 18.2 : 17.5}
                  stroke={isMajor ? '#fff3c4' : 'rgba(255, 232, 168, 0.45)'}
                  strokeWidth={isMajor ? '1.35' : '0.85'}
                  strokeLinecap="round"
                  transform={`rotate(${deg} 60 60)`}
                />
              );
            })}

            {/* Inner dark chamfer recess */}
            <circle
              cx="60"
              cy="60"
              r="41.4"
              fill="none"
              stroke="#0a0603"
              strokeWidth="1.8"
            />
          </svg>
        </span>
      </motion.span>

      {/* Deep Machined Obsidian / Ruby / Emerald Inner Dial Dome */}
      <span
        aria-hidden="true"
        className={`bet-dock__spin-hub pointer-events-none absolute inset-[18%] z-[2] rounded-full ${
          isBonusActive
            ? 'bet-dock__spin-hub--bonus'
            : isSpinning
            ? 'bet-dock__spin-hub--stop'
            : 'bet-dock__spin-hub--ready'
        }`}
      />

      {/* Centered Foreground Action Icon / Bonus Counter (stays upright inside inner hub) */}
      <AnimatePresence mode="wait" initial={false}>
        {isBonusActive ? (
          <motion.span
            key="bonus"
            className="relative z-10 flex flex-col items-center justify-center leading-none text-[#fff8e8]"
            initial={reducedMotion ? false : { scale: 0.65, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={reducedMotion ? undefined : { scale: 0.65, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 520, damping: 26 }}
          >
            <span className="bet-dock__spin-label">
              {bonusFinale ? 'SURGE' : 'FREE'}
            </span>
            <motion.span
              key={bonusFinale ? 'final' : bonusSpinsRemaining}
              initial={reducedMotion ? false : { scale: 0.78, y: 2, opacity: 0.5 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 560, damping: 24 }}
              className="bet-dock__spin-count tabular-nums"
            >
              {bonusFinale ? 'FINAL' : `${bonusSpinsRemaining}/${bonusTotalSpins}`}
            </motion.span>
          </motion.span>
        ) : isSpinning ? (
          <motion.span
            key="stop"
            className="bet-dock__spin-stop relative z-10 flex items-center justify-center text-[#fff8ee]"
            aria-hidden="true"
            initial={reducedMotion ? false : { scale: 0.42, rotate: -90, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            exit={reducedMotion ? undefined : { scale: 0.42, rotate: 90, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 580, damping: 28 }}
          >
            <Square
              size={19}
              strokeWidth={2.2}
              fill="currentColor"
              className="pixi-spin-hub-icon bet-dock__spin-stop-icon h-[19px] w-[19px] rounded-[3px] text-[#fff6e6] drop-shadow-[0_2px_6px_rgba(0,0,0,0.85)]"
            />
          </motion.span>
        ) : (
          <motion.span
            key="idle"
            className="relative z-10 flex items-center justify-center"
            initial={reducedMotion ? false : { scale: 0.55, rotate: -135, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            exit={reducedMotion ? undefined : { scale: 0.5, rotate: 135, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 520, damping: 26 }}
          >
            <motion.span
              className="flex items-center justify-center"
              animate={reducedMotion ? undefined : { rotate: arrowKickCount * 360 }}
              transition={{ duration: 0.48, ease: [0.22, 1, 0.36, 1] }}
            >
              {/* Custom Sculpted Dual-Arrow AAA Slot Spin Mark (NOT generic Lucide refresh icon) */}
              <svg
                viewBox="0 0 48 48"
                className={`pixi-spin-hub-icon bet-dock__spin-arrow h-[34px] w-[34px] drop-shadow-[0_2px_5px_rgba(0,0,0,0.9)] ${
                  isHovered && interactive && !reducedMotion ? 'bet-dock__spin-arrow--orbit' : ''
                }`}
                aria-hidden="true"
                focusable="false"
              >
                <defs>
                  <linearGradient id={arrowGradId} x1="15%" y1="8%" x2="85%" y2="92%">
                    <stop offset="0%" stopColor="#ffffff" />
                    <stop offset="48%" stopColor="#ffebb0" />
                    <stop offset="100%" stopColor="#dfa43a" />
                  </linearGradient>
                </defs>

                {/* Upper clockwise chasing arc + crisp sculpted arrowhead */}
                <path
                  d="M11.8 21.4 C13.0 14.3 19.2 9.4 26.4 10.1 C30.6 10.5 34.1 12.7 36.2 16.0 L39.2 13.4 L38.5 22.8 L29.2 21.4 L32.2 19.0 C30.7 16.6 28.1 15.0 25.0 14.8 C20.1 14.5 16.0 17.8 15.1 22.4 Z"
                  fill={`url(#${arrowGradId})`}
                />

                {/* Lower clockwise chasing arc + crisp sculpted arrowhead */}
                <path
                  d="M36.2 26.6 C35.0 33.7 28.8 38.6 21.6 37.9 C17.4 37.5 13.9 35.3 11.8 32.0 L8.8 34.6 L9.5 25.2 L18.8 26.6 L15.8 29.0 C17.3 31.4 19.9 33.0 23.0 33.2 C27.9 33.5 32.0 30.2 32.9 25.6 Z"
                  fill={`url(#${arrowGradId})`}
                />
              </svg>
            </motion.span>
            {spinLabel && <span className="sr-only">{spinLabel}</span>}
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
}
