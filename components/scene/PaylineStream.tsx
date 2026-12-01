'use client';

import React, { useId, useMemo } from 'react';
import { motion, useReducedMotion } from 'motion/react';

interface PaylineStreamProps {
  /** Payline cells as [reel, row]. */
  line: number[][];
  /** Cells that actually paid. */
  hitCells: number[][];
  /** Changes whenever a new line is shown, to replay the trace. */
  streamKey: string;
}

// True pixel aspect ratio of .reel-window-grid inside the 1672x941 cabinet
// (1672 * 0.6316 = 1056.04, 941 * 0.5685 = 534.96) so circles & diamonds stay 1:1 un-squashed.
const VB_W = 1056;
const VB_H = 535;

// Exact column proportions from .reel-window-grid (matches ReelFxCanvas.tsx pixel-for-pixel)
const COL_WEIGHTS = [19.44, 20.33, 20.34, 20.33, 19.56];
const COL_WEIGHT_SUM = COL_WEIGHTS.reduce((acc, w) => acc + w, 0);
const COL_GAP_FRAC = 0.0115;
const GRID_PAD_X = 0.0035;
const GRID_PAD_TOP = 0.004;
const GRID_PAD_BOTTOM = 0.006;

function cellCenter(col: number, row: number): [number, number] {
  const clampedCol = Math.max(0, Math.min(4, col));
  const clampedRow = Math.max(0, Math.min(2, row));

  const innerW = VB_W * (1 - GRID_PAD_X * 2);
  const innerH = VB_H * (1 - GRID_PAD_TOP - GRID_PAD_BOTTOM);
  const gapW = innerW * COL_GAP_FRAC;
  const usableW = innerW - gapW * 4;

  let xCursor = VB_W * GRID_PAD_X;
  for (let c = 0; c < clampedCol; c++) {
    xCursor += usableW * (COL_WEIGHTS[c] / COL_WEIGHT_SUM) + gapW;
  }
  const cellW = usableW * (COL_WEIGHTS[clampedCol] / COL_WEIGHT_SUM);
  const cellH = innerH / 3;

  return [xCursor + cellW * 0.5, VB_H * GRID_PAD_TOP + (clampedRow + 0.5) * cellH];
}

/**
 * Builds a sleek, generously rounded & beveled path through symbol centers so
 * diagonal and zig-zag paylines glide cleanly without harsh jagged polyline kinks.
 */
function buildPaylinePath(points: [number, number][]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M${points[0][0].toFixed(1)},${points[0][1].toFixed(1)}`;

  const cornerRadius = 46;
  let d = `M${points[0][0].toFixed(1)},${points[0][1].toFixed(1)}`;

  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];

    const v1x = curr[0] - prev[0];
    const v1y = curr[1] - prev[1];
    const len1 = Math.hypot(v1x, v1y);

    const v2x = next[0] - curr[0];
    const v2y = next[1] - curr[1];
    const len2 = Math.hypot(v2x, v2y);

    if (len1 < 1 || len2 < 1) {
      d += ` L${curr[0].toFixed(1)},${curr[1].toFixed(1)}`;
      continue;
    }

    const r = Math.min(cornerRadius, len1 * 0.42, len2 * 0.42);
    const startX = curr[0] - (v1x / len1) * r;
    const startY = curr[1] - (v1y / len1) * r;
    const endX = curr[0] + (v2x / len2) * r;
    const endY = curr[1] + (v2y / len2) * r;

    d += ` L${startX.toFixed(1)},${startY.toFixed(1)} Q${curr[0].toFixed(1)},${curr[1].toFixed(1)} ${endX.toFixed(1)},${endY.toFixed(1)}`;
  }

  const last = points[points.length - 1];
  d += ` L${last[0].toFixed(1)},${last[1].toFixed(1)}`;
  return d;
}

/**
 * Modern AAA Slot Payline Energy Ribbon:
 * - Layered rounded/beveled golden ribbon (warm amber atmospheric glow + burnished bronze bevel
 *   + molten-gold ribbon body + crisp luminous ivory core)
 * - Fast left-to-right energy draw-in (~280ms) with ignition light surge
 * - Animated traveling molten-gold specular comet sweeping continuously left-to-right
 * - Radiant diamond/orb anchor medallions pulsing cleanly at each connected winning symbol
 */
export default function PaylineStream({ line, hitCells, streamKey }: PaylineStreamProps) {
  const uid = `pl${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const shouldReduceMotion = useReducedMotion();

  const allCenters = useMemo<[number, number][]>(
    () => line.map(([c, r]) => cellCenter(c, r)),
    [line]
  );

  const sortedHits = useMemo<number[][]>(
    () => [...hitCells].sort((a, b) => a[0] - b[0]),
    [hitCells]
  );

  const hitCenters = useMemo<[number, number][]>(
    () => sortedHits.map(([c, r]) => cellCenter(c, r)),
    [sortedHits]
  );

  const fullGuidePath = useMemo(() => buildPaylinePath(allCenters), [allCenters]);
  const hitTracePath = useMemo(
    () => buildPaylinePath(hitCenters.length >= 2 ? hitCenters : allCenters),
    [hitCenters, allCenters]
  );

  if (!fullGuidePath) return null;

  const drawDuration = shouldReduceMotion ? 0.01 : 0.3;
  const drawEase: [number, number, number, number] = [0.22, 1, 0.36, 1];

  return (
    <svg
      key={streamKey}
      className="payline-stream absolute inset-0 z-[32] h-full w-full overflow-visible pointer-events-none"
      viewBox={`0 0 ${VB_W} ${VB_H}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        {/* Warm atmospheric glow blur for outer ribbon halo */}
        <filter id={`pl-glow-${uid}`} x="-12%" y="-24%" width="124%" height="148%">
          <feGaussianBlur stdDeviation="6.5" />
        </filter>

        {/* Tighter specular blur for traveling molten-gold comet */}
        <filter id={`pl-comet-${uid}`} x="-10%" y="-20%" width="120%" height="140%">
          <feGaussianBlur stdDeviation="2.8" />
        </filter>

        {/* Warm amber atmospheric halo gradient */}
        <linearGradient id={`pl-amber-${uid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#d97706" stopOpacity="0.72" />
          <stop offset="30%" stopColor="#fbbf24" stopOpacity="0.95" />
          <stop offset="68%" stopColor="#fde68a" stopOpacity="1" />
          <stop offset="100%" stopColor="#d97706" stopOpacity="0.76" />
        </linearGradient>

        {/* Beveled molten-gold ribbon body gradient */}
        <linearGradient id={`pl-gold-${uid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#c57d18" />
          <stop offset="22%" stopColor="#f5c249" />
          <stop offset="50%" stopColor="#fff2bc" />
          <stop offset="78%" stopColor="#f4be42" />
          <stop offset="100%" stopColor="#c57d18" />
        </linearGradient>

        {/* Crisp luminous ivory-gold inner specular filament */}
        <linearGradient id={`pl-core-${uid}`} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stopColor="#fff7d6" stopOpacity="0.78" />
          <stop offset="50%" stopColor="#ffffff" stopOpacity="0.98" />
          <stop offset="100%" stopColor="#fff7d6" stopOpacity="0.78" />
        </linearGradient>

        {/* Anchor medallion radial halo */}
        <radialGradient id={`pl-orb-halo-${uid}`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fffbe0" stopOpacity="0.88" />
          <stop offset="42%" stopColor="#fbbf24" stopOpacity="0.46" />
          <stop offset="76%" stopColor="#d97706" stopOpacity="0.14" />
          <stop offset="100%" stopColor="#d97706" stopOpacity="0" />
        </radialGradient>

        {/* Sculpted antique-gold diamond bevel fill */}
        <linearGradient id={`pl-diamond-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="32%" stopColor="#ffe89c" />
          <stop offset="70%" stopColor="#eaa82e" />
          <stop offset="100%" stopColor="#8a4c08" />
        </linearGradient>
      </defs>

      {/* 1. Subtle continuation guide across non-paying tail reels */}
      <motion.path
        d={fullGuidePath}
        fill="none"
        stroke="#dfb154"
        strokeOpacity={0.22}
        strokeWidth={1.8}
        strokeDasharray="6 8"
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0, opacity: 0 }}
        animate={{ pathLength: 1, opacity: 1 }}
        transition={{ duration: shouldReduceMotion ? 0.01 : 0.34, ease: drawEase }}
      />

      {/* 2. Layered warm-amber atmospheric glow stroke */}
      <motion.path
        d={hitTracePath}
        fill="none"
        stroke={`url(#pl-amber-${uid})`}
        strokeWidth={15.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        filter={`url(#pl-glow-${uid})`}
        initial={{ pathLength: 0, opacity: 0 }}
        animate={
          shouldReduceMotion
            ? { pathLength: 1, opacity: 0.42 }
            : { pathLength: 1, opacity: [0, 0.56, 0.38, 0.5, 0.38] }
        }
        transition={{
          pathLength: { duration: drawDuration, ease: drawEase },
          opacity: shouldReduceMotion
            ? { duration: 0.01 }
            : { duration: 1.6, times: [0, 0.22, 0.5, 0.78, 1], repeat: Infinity, ease: 'easeInOut' },
        }}
      />

      {/* 3. Deep burnished-bronze bevel casing for razor contrast over bright symbol art */}
      <motion.path
        d={hitTracePath}
        fill="none"
        stroke="#1a0b02"
        strokeOpacity={0.82}
        strokeWidth={8.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: drawDuration * 0.94, ease: drawEase }}
      />

      {/* 4. Sculpted molten-gold ribbon body */}
      <motion.path
        d={hitTracePath}
        fill="none"
        stroke={`url(#pl-gold-${uid})`}
        strokeWidth={5.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: drawDuration, ease: drawEase }}
      />

      {/* 5. Crisp luminous ivory-gold core filament */}
      <motion.path
        d={hitTracePath}
        fill="none"
        stroke={`url(#pl-core-${uid})`}
        strokeWidth={1.85}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: drawDuration, ease: drawEase }}
      />

      {/* 6. Energetic one-shot directional ignition pulse racing left->right on highlight */}
      {!shouldReduceMotion && (
        <motion.path
          d={hitTracePath}
          fill="none"
          stroke="#fffef2"
          strokeWidth={5.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          pathLength={100}
          strokeDasharray="20 120"
          filter={`url(#pl-comet-${uid})`}
          initial={{ strokeDashoffset: 120, opacity: 0.95 }}
          animate={{ strokeDashoffset: -20, opacity: [0.95, 1, 0.9, 0] }}
          transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
        />
      )}

      {/* 7. Continuous animated traveling molten-gold specular comet sweeping left->right */}
      {!shouldReduceMotion && (
        <motion.g
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.2, delay: 0.22 }}
        >
          <path
            d={hitTracePath}
            fill="none"
            stroke="#ffe484"
            strokeOpacity={0.68}
            strokeWidth={8.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={100}
            strokeDasharray="16 84"
            filter={`url(#pl-comet-${uid})`}
            className="payline-stream__comet"
          />
          <path
            d={hitTracePath}
            fill="none"
            stroke="#ffffff"
            strokeOpacity={0.95}
            strokeWidth={3.1}
            strokeLinecap="round"
            strokeLinejoin="round"
            pathLength={100}
            strokeDasharray="10 90"
            className="payline-stream__comet"
          />
        </motion.g>
      )}

      {/* 8. Radiant diamond/orb anchor medallions pulsing cleanly at each connected winning symbol */}
      {sortedHits.map(([c, r], idx) => {
        const [cx, cy] = cellCenter(c, r);
        const arrivalDelay = shouldReduceMotion ? 0 : 0.03 + idx * 0.055;
        const outerD = 10.5;
        const innerStar = 6.2;
        const innerPin = 1.65;

        return (
          <g key={`${c}-${r}`} className="payline-stream__node">
            {/* Arrival shockwave ring as the energy ribbon locks onto each winning cell */}
            {!shouldReduceMotion && (
              <motion.circle
                cx={cx}
                cy={cy}
                r={7}
                fill="none"
                stroke="#ffe99c"
                strokeWidth={2.2}
                initial={{ opacity: 0, scale: 0.5 }}
                animate={{ opacity: [0, 0.85, 0], scale: [0.55, 2.3, 2.9] }}
                transition={{ duration: 0.44, delay: arrivalDelay, ease: drawEase }}
                style={{ transformOrigin: `${cx}px ${cy}px` }}
              />
            )}

            {/* Pulsing radial warm golden orb halo */}
            <motion.circle
              cx={cx}
              cy={cy}
              r={18}
              fill={`url(#pl-orb-halo-${uid})`}
              className="payline-stream__orb"
              initial={{ opacity: 0, scale: 0.45 }}
              animate={
                shouldReduceMotion
                  ? { opacity: 0.72, scale: 1 }
                  : { opacity: [0, 0.9, 0.62, 0.88], scale: [0.45, 1.15, 0.92, 1.08] }
              }
              transition={{
                duration: shouldReduceMotion ? 0.01 : 1.35,
                delay: arrivalDelay,
                repeat: shouldReduceMotion ? 0 : Infinity,
                repeatType: 'reverse',
                ease: 'easeInOut',
              }}
              style={{ transformOrigin: `${cx}px ${cy}px` }}
            />

            {/* Sculpted antique-gold beveled diamond medallion + 4-point star jewel core */}
            <motion.g
              initial={{ opacity: 0, scale: 0.3 }}
              animate={
                shouldReduceMotion
                  ? { opacity: 1, scale: 1 }
                  : { opacity: 1, scale: [0.3, 1.24, 0.96, 1.04, 1] }
              }
              transition={{
                duration: shouldReduceMotion ? 0.01 : 0.36,
                delay: arrivalDelay,
                ease: drawEase,
              }}
              style={{ transformOrigin: `${cx}px ${cy}px` }}
            >
              {/* Dark bronze contrast bezel + gold diamond facet */}
              <polygon
                points={`${cx},${cy - outerD} ${cx + outerD},${cy} ${cx},${cy + outerD} ${cx - outerD},${cy}`}
                fill={`url(#pl-diamond-${uid})`}
                stroke="#1d0c02"
                strokeWidth={2.2}
                strokeLinejoin="round"
              />

              {/* Inner bright chamfer highlight */}
              <polygon
                points={`${cx},${cy - outerD * 0.68} ${cx + outerD * 0.68},${cy} ${cx},${cy + outerD * 0.68} ${cx - outerD * 0.68},${cy}`}
                fill="none"
                stroke="#fff9de"
                strokeOpacity={0.78}
                strokeWidth={0.95}
              />

              {/* Crisp radiant 4-point specular star core */}
              <path
                d={`M${cx},${cy - innerStar} L${cx + innerPin},${cy - innerPin} L${cx + innerStar},${cy} L${cx + innerPin},${cy + innerPin} L${cx},${cy + innerStar} L${cx - innerPin},${cy + innerPin} L${cx - innerStar},${cy} L${cx - innerPin},${cy - innerPin} Z`}
                fill="#ffffff"
              />
            </motion.g>
          </g>
        );
      })}
    </svg>
  );
}
