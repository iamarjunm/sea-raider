'use client';

import React, { useId } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import '../../app/styles/bonus-buy.css';

export interface TurboToggleProps {
  isTurbo: boolean;
  isSuperTurbo: boolean;
  onClick: () => void;
  compact?: boolean;
  className?: string;
}

type SpeedTier = 'off' | 'turbo' | 'ultra';

/**
 * High-contrast 3-state tactile circular Turbo medallion control.
 * Cycles NORMAL -> TURBO -> SUPER TURBO with unmistakable color, glow, and icon cues:
 *  - Normal (Idle): Warm antique-gold outer rim, obsidian contrast face, bright ivory-gold bolt + TURBO micro-label
 *  - Turbo (1x Fast): Vivid luminous amber-gold glowing rim & tint, lit gold bolt with chevron + rotating arc
 *  - Super Turbo (Max): Blazing electric cyan-gold dual-tone ring, twin lightning bolts + counter-rotating arcs
 */
export default function TurboToggle({
  isTurbo,
  isSuperTurbo,
  onClick,
  compact = false,
  className = '',
}: TurboToggleProps) {
  const uid = useId().replace(/:/g, '');
  const shouldReduceMotion = useReducedMotion();

  const tier: SpeedTier = isSuperTurbo ? 'ultra' : isTurbo ? 'turbo' : 'off';
  const ariaLabel =
    tier === 'ultra'
      ? 'Super Turbo active — switch to Normal speed'
      : tier === 'turbo'
      ? 'Turbo active — switch to Super Turbo'
      : 'Normal speed — enable Turbo';
  const titleText =
    tier === 'ultra'
      ? 'Super Turbo (Max) · click for Normal speed'
      : tier === 'turbo'
      ? 'Turbo (Fast) · click for Super Turbo'
      : 'Turbo Off · click for Turbo';

  const ringGradId = `turbo-dial-ring-${uid}`;
  const arcGradId = `turbo-dial-arc-${uid}`;
  const boltGradId = `turbo-dial-bolt-${uid}`;
  const bolt2GradId = `turbo-dial-bolt2-${uid}`;

  const tierClass =
    tier === 'ultra'
      ? 'bb-turbo--ultra turbo-dial--ultra'
      : tier === 'turbo'
      ? 'bb-turbo--turbo turbo-dial--turbo'
      : 'turbo-dial--idle';

  const energyFill = tier === 'ultra' ? 1 : tier === 'turbo' ? 0.72 : 1;
  const microLabel = tier === 'ultra' ? 'MAX' : 'TURBO';

  return (
    <motion.button
      type="button"
      onClick={onClick}
      data-tier={tier}
      aria-label={ariaLabel}
      aria-pressed={tier !== 'off'}
      title={titleText}
      whileHover={shouldReduceMotion ? undefined : { y: -1.5, scale: 1.06 }}
      whileTap={shouldReduceMotion ? undefined : { scale: 0.92 }}
      transition={{ type: 'spring', stiffness: 480, damping: 28 }}
      className={`bb-turbo turbo-dial ${compact ? 'bb-turbo--compact turbo-dial--compact' : ''} ${tierClass} ${className}`.trim()}
    >
      <span className="bb-turbo__dial-wrap turbo-dial__wrap">
        {/* Precision SVG Metallic Rim & Animated Energy Arcs */}
        <svg
          viewBox="0 0 100 100"
          className="bb-turbo__ring-svg turbo-dial__ring-svg"
          aria-hidden="true"
          focusable="false"
        >
          <defs>
            <linearGradient id={ringGradId} x1="10%" y1="5%" x2="90%" y2="95%">
              {tier === 'ultra' ? (
                <>
                  <stop offset="0%" stopColor="#9efbff" />
                  <stop offset="48%" stopColor="#22e3f6" />
                  <stop offset="100%" stopColor="#ffe175" />
                </>
              ) : tier === 'turbo' ? (
                <>
                  <stop offset="0%" stopColor="#fff4b8" />
                  <stop offset="48%" stopColor="#ffc238" />
                  <stop offset="100%" stopColor="#e88a12" />
                </>
              ) : (
                <>
                  <stop offset="0%" stopColor="#fae5aa" />
                  <stop offset="52%" stopColor="#d8ab54" />
                  <stop offset="100%" stopColor="#a37628" />
                </>
              )}
            </linearGradient>

            <linearGradient id={arcGradId} x1="0%" y1="0%" x2="100%" y2="100%">
              {tier === 'ultra' ? (
                <>
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="1" />
                  <stop offset="50%" stopColor="#38f2ff" stopOpacity="0.95" />
                  <stop offset="100%" stopColor="#ffd866" stopOpacity="0.25" />
                </>
              ) : (
                <>
                  <stop offset="0%" stopColor="#ffffff" stopOpacity="0.98" />
                  <stop offset="50%" stopColor="#ffd454" stopOpacity="0.92" />
                  <stop offset="100%" stopColor="#e58e14" stopOpacity="0.2" />
                </>
              )}
            </linearGradient>
          </defs>

          {/* Outer warm contrast rim (always visible even in idle!) */}
          <circle
            cx="50"
            cy="50"
            r="46"
            fill="none"
            stroke={
              tier === 'ultra'
                ? 'rgba(56, 242, 255, 0.36)'
                : tier === 'turbo'
                ? 'rgba(255, 198, 64, 0.38)'
                : 'rgba(232, 194, 114, 0.45)'
            }
            strokeWidth={compact ? '3.2' : '2.6'}
          />

          {/* Energized metallic bezel ring */}
          <motion.circle
            cx="50"
            cy="50"
            r="46"
            fill="none"
            stroke={`url(#${ringGradId})`}
            strokeWidth={
              tier === 'ultra'
                ? compact
                  ? '3.8'
                  : '3.2'
                : tier === 'turbo'
                ? compact
                  ? '3.6'
                  : '3'
                : compact
                ? '2.8'
                : '2.4'
            }
            strokeLinecap="round"
            transform="rotate(-90 50 50)"
            initial={false}
            animate={{ pathLength: energyFill, opacity: 1 }}
            transition={
              shouldReduceMotion
                ? { duration: 0.08 }
                : { type: 'spring', stiffness: 280, damping: 24 }
            }
          />

          {/* Rotating luminous amber-gold energy sweep in TURBO */}
          {tier === 'turbo' && (
            <g className="bb-turbo__orbit-cw">
              <circle
                cx="50"
                cy="50"
                r="49.2"
                fill="none"
                stroke={`url(#${arcGradId})`}
                strokeWidth={compact ? '2.4' : '2'}
                strokeLinecap="round"
                strokeDasharray="34 58 18 92"
                opacity="0.95"
              />
            </g>
          )}

          {/* Blazing twin counter-rotating electric cyan & gold arcs in SUPER TURBO */}
          {tier === 'ultra' && (
            <>
              <g className="bb-turbo__orbit-fast-cw">
                <circle
                  cx="50"
                  cy="50"
                  r="49.4"
                  fill="none"
                  stroke="#7ef9ff"
                  strokeWidth={compact ? '2.8' : '2.2'}
                  strokeLinecap="round"
                  strokeDasharray="34 30 18 42"
                  opacity="1"
                />
              </g>
              <g className="bb-turbo__orbit-fast-ccw">
                <circle
                  cx="50"
                  cy="50"
                  r="42.6"
                  fill="none"
                  stroke="#ffe275"
                  strokeWidth={compact ? '2' : '1.6'}
                  strokeLinecap="round"
                  strokeDasharray="20 46 14 40"
                  opacity="0.92"
                />
              </g>
            </>
          )}
        </svg>

        {/* High-Contrast Sculpted Medallion Plate + Razor-Sharp Lightning Icon(s) */}
        <motion.span
          key={tier}
          className="turbo-dial__plate"
          initial={shouldReduceMotion ? false : { scale: 0.88, rotate: tier === 'off' ? -10 : 12 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={
            shouldReduceMotion
              ? { duration: 0.06 }
              : { type: 'spring', stiffness: 420, damping: 22 }
          }
        >
          <span className="turbo-dial__glow" aria-hidden="true" />

          {/* Crisp vector lightning silhouette — distinct per state */}
          <svg
            viewBox="0 0 36 36"
            className="turbo-dial__bolt-svg"
            aria-hidden="true"
            focusable="false"
          >
            <defs>
              <linearGradient id={boltGradId} x1="25%" y1="0%" x2="75%" y2="100%">
                {tier === 'ultra' ? (
                  <>
                    <stop offset="0%" stopColor="#ffffff" />
                    <stop offset="45%" stopColor="#7cfaff" />
                    <stop offset="100%" stopColor="#14d4f0" />
                  </>
                ) : tier === 'turbo' ? (
                  <>
                    <stop offset="0%" stopColor="#fffef0" />
                    <stop offset="45%" stopColor="#ffe175" />
                    <stop offset="100%" stopColor="#f59a16" />
                  </>
                ) : (
                  <>
                    <stop offset="0%" stopColor="#fffaf0" />
                    <stop offset="60%" stopColor="#f7dfa0" />
                    <stop offset="100%" stopColor="#d8a84e" />
                  </>
                )}
              </linearGradient>

              <linearGradient id={bolt2GradId} x1="20%" y1="0%" x2="80%" y2="100%">
                <stop offset="0%" stopColor="#fffef2" />
                <stop offset="50%" stopColor="#ffe57f" />
                <stop offset="100%" stopColor="#f5a623" />
              </linearGradient>
            </defs>

            {tier === 'ultra' ? (
              /* Super Turbo: Twin electric cyan-gold double bolts */
              <>
                <path
                  d="M15.8 4.2 7.2 18.8h6.2L11.6 31.4 22.8 15.8h-6.4l-.6-11.6Z"
                  fill={`url(#${boltGradId})`}
                  stroke="#052630"
                  strokeWidth="1.2"
                  strokeLinejoin="round"
                />
                <path
                  d="M24.6 5.4 16.4 18.4h5.4l-1.8 11.4 10.6-14.4h-5.6l-.4-10Z"
                  fill={`url(#${bolt2GradId})`}
                  stroke="#281604"
                  strokeWidth="1.1"
                  strokeLinejoin="round"
                />
              </>
            ) : tier === 'turbo' ? (
              /* Turbo: Lit glowing amber-gold bolt + crisp speed chevron */
              <>
                <path
                  d="M18.6 3.8 8.4 19.2h7.2L13.4 32.2 26.2 15.6h-7.4l-.2-11.8Z"
                  fill={`url(#${boltGradId})`}
                  stroke="#3b1e04"
                  strokeWidth="1.2"
                  strokeLinejoin="round"
                />
                <path
                  d="M25.6 10.4 30.2 15l-4.6 4.6"
                  fill="none"
                  stroke="#ffe484"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </>
            ) : (
              /* Idle (Normal): High-contrast bright ivory-gold lightning bolt */
              <path
                d="M20.2 4.2 9.4 19.4h7.4L14.4 31.8 26.8 15.8h-7.4l.8-11.6Z"
                fill={`url(#${boltGradId})`}
                stroke="#1c1408"
                strokeWidth="1.15"
                strokeLinejoin="round"
              />
            )}
          </svg>

          {!compact && (
            <span className="turbo-dial__micro-label" aria-hidden="true">
              {microLabel}
            </span>
          )}
        </motion.span>
      </span>
    </motion.button>
  );
}
