'use client';

import React, { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { motion } from 'motion/react';
import { SymbolId, SYMBOL_METAS, PAYLINES, PaylineHit } from '../lib/slot-engine';
import { soundManager } from '../lib/audio';
import { formatMoney } from '../lib/currency';
import ExplosionEffect, { ExplosionItem } from './common/ExplosionEffect';
import HelmWheel from './scene/HelmWheel';
import Swashbuckler from './scene/Swashbuckler';
import PaylineStream from './scene/PaylineStream';
import ReelFxCanvas, { ReelFxCanvasHandle } from './scene/ReelFxCanvas';

export type SpinSpeedMode = 'normal' | 'turbo' | 'super_turbo';

interface ReelGridProps {
  grid: SymbolId[][];
  spinningReels: boolean[];
  teaseReels: boolean[];
  winningHits: PaylineHit[];
  activeHitIndex: number | null;
  wildMultiplier: number;
  isBonusActive: boolean;
  explosions?: ExplosionItem[];
  onExplosionComplete?: (id: string) => void;
  landedScatterCount?: number;
  captainRevealCount?: number | null;
  captainRevealReel?: number | null;
  captainRevealRow?: number | null;
  captainRevealPhase?: 'cut' | 'scatter' | null;
  isTurbo?: boolean;
  spinSpeed?: SpinSpeedMode;
  isSlamStopping?: boolean;
  baseBet?: number;
  currency?: string;
  /** Force the frame lanterns to blaze (e.g. while a big-win celebration plays). */
  lanternBlaze?: boolean;
}

// Distinct per-reel 12-symbol loops so all 5 reels never roll in lockstep
const REEL_STRIPS_BASE: SymbolId[][] = [
  ['H1', 'L2', 'H3', 'WILD', 'L1', 'H2', 'L4', 'SCATTER', 'H4', 'L3', 'L5', 'H2'],
  ['H3', 'L4', 'H1', 'L3', 'SCATTER', 'H4', 'L1', 'WILD', 'H2', 'L5', 'L2', 'H4'],
  ['H2', 'L1', 'H4', 'SCATTER', 'L5', 'H1', 'WILD', 'L2', 'H3', 'L4', 'L3', 'H1'],
  ['H4', 'L5', 'H2', 'L1', 'H3', 'SCATTER', 'L3', 'H1', 'L4', 'WILD', 'L2', 'H3'],
  ['H1', 'L3', 'H4', 'L2', 'H2', 'L5', 'H3', 'L1', 'SCATTER', 'L4', 'WILD', 'H2'],
];

// 16-cell seamless physics strips: 12-cell loop + 3 visible wrap cells + 1 bottom wind-up buffer cell
const LOOP_CELL_COUNT = 12;
const PHYSICS_REEL_STRIPS: SymbolId[][] = REEL_STRIPS_BASE.map((strip): SymbolId[] => [
  ...strip,
  strip[0],
  strip[1],
  strip[2],
  strip[3],
]);

// Subtle top-trailing symbol rendered just above row 0 during Phase 3 roll-in so -62% has zero blank top gap
const LANDING_GHOST_SYMBOLS: SymbolId[] = ['H2', 'H4', 'H1', 'H3', 'H2'];

type BlurTier = 0 | 1 | 2 | 3;

function getBlurFilter(tier: BlurTier): string {
  switch (tier) {
    case 1:
      return 'url(#reel-vblur-light)';
    case 2:
      return 'url(#reel-vblur-med)';
    case 3:
      return 'url(#reel-vblur-fast)';
    default:
      return 'none';
  }
}

function easeOutCubic(t: number): number {
  const u = 1 - t;
  return 1 - u * u * u;
}

function easeOutQuart(t: number): number {
  const u = 1 - t;
  return 1 - u * u * u * u;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

interface PhysicsReelColumnProps {
  colIdx: number;
  isSpinning: boolean;
  isTeasing: boolean;
  colSymbols: SymbolId[];
  spinSpeed: SpinSpeedMode;
  isSlamStopping: boolean;
  columnClassName: string;
  onColumnLanded: (colIdx: number, symbols: SymbolId[]) => void;
  children: React.ReactNode;
}

/**
 * True 60fps continuous physics reel column driven via direct DOM refs & requestAnimationFrame
 * (zero React re-renders per frame):
 *  - Phase 1 (Anticipation Wind-Up): crisp tactile upward tug (-10px) before smooth downward launch
 *  - Phase 2 (Continuous High-Speed Roll): seamless wrapping strip (2180-2840 px/s) + crisp vertical-only motion blur & subtle cruising stretch
 *  - Phase 3 (Zero-Gap 6-Cell Target Roll-In & Damped Spring Landing):
 *      -1.65*cellH (with topGhost + bottomGhost1 + bottomGhost2 matched to exiting strip symbols)
 *      -> +overshootY impact squash -> -reboundY elastic recovery -> 0px magnetic lock-in
 */
function PhysicsReelColumn({
  colIdx,
  isSpinning,
  isTeasing,
  colSymbols,
  spinSpeed,
  isSlamStopping,
  columnClassName,
  onColumnLanded,
  children,
}: PhysicsReelColumnProps) {
  const columnRef = useRef<HTMLDivElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const landingRef = useRef<HTMLDivElement | null>(null);
  const topGhostRef = useRef<HTMLDivElement | null>(null);
  const bottomGhost1Ref = useRef<HTMLDivElement | null>(null);
  const bottomGhost2Ref = useRef<HTMLDivElement | null>(null);

  const wasSpinningRef = useRef<boolean>(false);
  const rafRef = useRef<number | null>(null);
  // Tracks the top visible symbol index of the spinning strip right before stop for seamless exit continuity
  const lastStripIdxRef = useRef<number>((colIdx * 3) % LOOP_CELL_COUNT);

  // Live reactive refs read inside the RAF loop without restarting animations
  const isTeasingRef = useRef<boolean>(isTeasing);
  const spinSpeedRef = useRef<SpinSpeedMode>(spinSpeed);
  const isSlamStoppingRef = useRef<boolean>(isSlamStopping);
  const colSymbolsRef = useRef<SymbolId[]>(colSymbols);
  const onColumnLandedRef = useRef(onColumnLanded);

  useEffect(() => {
    isTeasingRef.current = isTeasing;
    spinSpeedRef.current = spinSpeed;
    isSlamStoppingRef.current = isSlamStopping;
    colSymbolsRef.current = colSymbols;
    onColumnLandedRef.current = onColumnLanded;
  }, [isTeasing, spinSpeed, isSlamStopping, colSymbols, onColumnLanded]);

  useLayoutEffect(() => {
    const colEl = columnRef.current;
    if (!colEl) return;

    const cancelActiveRaf = () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (isSpinning) {
      cancelActiveRaf();
      wasSpinningRef.current = true;
      colEl.style.overflow = 'hidden';

      const stripEl = stripRef.current;
      if (!stripEl) return;

      const colH = Math.max(120, colEl.clientHeight || 360);
      const cellH = colH / 3;
      const loopH = LOOP_CELL_COUNT * cellH;
      const baseY = -loopH;

      const mode = spinSpeedRef.current;
      const windupMs = reducedMotion
        ? 0
        : mode === 'super_turbo'
          ? 28
          : mode === 'turbo'
            ? 40
            : 65;
      const windupPx = reducedMotion ? 0 : Math.min(10, cellH * 0.105);

      let offset = ((colIdx * 0.31) % 1) * cellH;
      let velocity = 0;
      let elapsedMs = 0;
      let lastTs = 0;
      let activeBlurTier: BlurTier = 0;
      let isCruisingStretch = false;

      // Apply immediate pre-paint transform so frame 0 has zero visual jump
      stripEl.style.transform = `translate3d(0, ${(baseY + offset).toFixed(2)}px, 0)`;
      stripEl.style.filter = 'none';
      stripEl.classList.remove('reel-physics-strip--cruising');

      const stepSpin = (now: number) => {
        const dtSec = lastTs > 0 ? Math.min(0.05, (now - lastTs) / 1000) : 0.016;
        lastTs = now;
        elapsedMs += dtSec * 1000;

        const liveColH = Math.max(120, colEl.clientHeight || colH);
        const liveCellH = liveColH / 3;
        const liveLoopH = LOOP_CELL_COUNT * liveCellH;
        const liveBaseY = -liveLoopH;

        let renderOffset = offset;
        let nextBlurTier: BlurTier = 0;

        if (windupMs > 0 && elapsedMs < windupMs) {
          // Phase 1: Crisp tactile upward anticipation tug (-10px) then reversal into downward launch
          const u = elapsedMs / windupMs;
          const tug = Math.sin(u * Math.PI) * -windupPx;
          renderOffset = offset + tug;
          velocity = u > 0.7 ? (u - 0.7) * 2800 : 0;
          nextBlurTier = velocity > 520 ? 1 : 0;
        } else {
          // Phase 2: Smooth acceleration up to high-speed cruising velocity (2180-2840 px/s)
          const liveMode = spinSpeedRef.current;
          const baseCruise = reducedMotion
            ? 920
            : liveMode === 'super_turbo'
              ? 2740 + colIdx * 24
              : liveMode === 'turbo'
                ? 2480 + colIdx * 36
                : 2180 + colIdx * 48;
          const teaseBonus = isTeasingRef.current && !reducedMotion ? 320 : 0;
          const targetCruise = baseCruise + teaseBonus;
          const accel = reducedMotion ? 6000 : liveMode === 'super_turbo' ? 24000 : 15500;

          if (velocity < targetCruise) {
            velocity = Math.min(targetCruise, velocity + accel * dtSec);
          } else if (velocity > targetCruise) {
            velocity = Math.max(targetCruise, velocity - accel * 0.5 * dtSec);
          }

          offset += velocity * dtSec;
          if (offset >= liveLoopH) {
            offset = offset % liveLoopH;
          }
          renderOffset = offset;

          if (!reducedMotion) {
            if (velocity >= 2050) nextBlurTier = 3;
            else if (velocity >= 1200) nextBlurTier = 2;
            else if (velocity >= 480) nextBlurTier = 1;
            else nextBlurTier = 0;
          }
        }

        // Capture current top visible strip index so Phase 3 exit ghosts match the spinning strip seamlessly
        const rawIdx = Math.floor(LOOP_CELL_COUNT - offset / liveCellH);
        lastStripIdxRef.current = ((rawIdx % LOOP_CELL_COUNT) + LOOP_CELL_COUNT) % LOOP_CELL_COUNT;

        // Subtle vertical motion stretch at peak cruising velocity (zero per-frame class churn)
        const shouldStretch = !reducedMotion && velocity >= 1250;
        if (shouldStretch !== isCruisingStretch) {
          isCruisingStretch = shouldStretch;
          stripEl.classList.toggle('reel-physics-strip--cruising', shouldStretch);
        }

        stripEl.style.transform = `translate3d(0, ${(liveBaseY + renderOffset).toFixed(2)}px, 0)`;

        if (nextBlurTier !== activeBlurTier) {
          activeBlurTier = nextBlurTier;
          stripEl.style.filter = getBlurFilter(activeBlurTier);
        }

        rafRef.current = window.requestAnimationFrame(stepSpin);
      };

      rafRef.current = window.requestAnimationFrame(stepSpin);

      return () => {
        cancelActiveRaf();
      };
    }

    // Transition from spinning -> stopped: Phase 3 Zero-Gap 6-Cell Physical Roll-In & Damped Spring Landing
    if (wasSpinningRef.current) {
      cancelActiveRaf();
      wasSpinningRef.current = false;

      const landingEl = landingRef.current;
      const topGhostEl = topGhostRef.current;
      const bottomGhost1El = bottomGhost1Ref.current;
      const bottomGhost2El = bottomGhost2Ref.current;

      const setGhostsOpacity = (val: string) => {
        if (topGhostEl) topGhostEl.style.opacity = val;
        if (bottomGhost1El) bottomGhost1El.style.opacity = val;
        if (bottomGhost2El) bottomGhost2El.style.opacity = val;
      };

      if (!landingEl) {
        colEl.style.overflow = '';
        return;
      }

      if (reducedMotion) {
        colEl.style.overflow = '';
        landingEl.style.transform = '';
        landingEl.style.filter = '';
        setGhostsOpacity('0');
        onColumnLandedRef.current(colIdx, colSymbolsRef.current);
        return;
      }

      // Sync ghost artwork directly to the exact strip symbols exiting out the bottom + trailing top
      const baseStrip = REEL_STRIPS_BASE[colIdx] || REEL_STRIPS_BASE[0];
      const visTopIdx = lastStripIdxRef.current;
      const exitSym1 = baseStrip[(visTopIdx + 1) % LOOP_CELL_COUNT];
      const exitSym2 = baseStrip[(visTopIdx + 2) % LOOP_CELL_COUNT];
      let trailTopSym = baseStrip[(visTopIdx + LOOP_CELL_COUNT - 1) % LOOP_CELL_COUNT];
      if (trailTopSym === colSymbolsRef.current[0]) {
        trailTopSym = baseStrip[(visTopIdx + LOOP_CELL_COUNT - 2) % LOOP_CELL_COUNT];
      }

      const applyGhostAsset = (ghostContainer: HTMLDivElement | null, symId: SymbolId) => {
        if (!ghostContainer) return;
        const img = ghostContainer.querySelector('img');
        const meta = SYMBOL_METAS[symId] || SYMBOL_METAS.H2;
        if (img && meta && img.getAttribute('src') !== meta.asset) {
          img.setAttribute('src', meta.asset);
        }
      };

      applyGhostAsset(topGhostEl, trailTopSym);
      applyGhostAsset(bottomGhost1El, exitSym1);
      applyGhostAsset(bottomGhost2El, exitSym2);

      const colH = Math.max(120, colEl.clientHeight || 360);
      const cellH = colH / 3;
      // 1.65-cell continuous drum travel: row2 + bottomGhost1 + bottomGhost2 fill 100% of viewport at t=0
      const startY = -1.65 * cellH;
      const overshootY = Math.min(16, cellH * 0.145);
      const reboundY = -Math.min(4.2, cellH * 0.038);

      const mode = spinSpeedRef.current;
      const slam = isSlamStoppingRef.current;
      const durationMs = slam
        ? 210
        : mode === 'super_turbo'
          ? 200
          : mode === 'turbo'
            ? 255
            : 320;

      // Clip ghosts cleanly to reel aperture during roll-in & spring settle, then restore overflow-visible at lock
      colEl.style.overflow = 'hidden';
      setGhostsOpacity('1');

      let activeBlurTier: BlurTier = 2;
      landingEl.style.transform = `translate3d(0, ${startY.toFixed(2)}px, 0) scale(0.988, 1.032)`;
      landingEl.style.filter = getBlurFilter(activeBlurTier);

      let startTs = 0;
      let impactFired = false;

      const stepLand = (now: number) => {
        if (startTs === 0) startTs = now;
        const elapsed = now - startTs;
        const t = Math.min(1, elapsed / durationMs);

        let y = 0;
        let sx = 1;
        let sy = 1;
        let nextBlurTier: BlurTier = 0;

        if (t < 0.54) {
          // 0.00 -> 0.54: Silky high-speed drum entry (-1.65*cellH -> +overshootY) with impact compression squash
          const u = t / 0.54;
          const eased = easeOutQuart(u);
          y = startY + (overshootY - startY) * eased;

          const stretchFade = Math.max(0, 1 - u * 1.6);
          const impactSquash = u > 0.62 ? easeInOutCubic((u - 0.62) / 0.38) : 0;
          sx = 1 - 0.012 * stretchFade + 0.016 * impactSquash;
          sy = 1 + 0.032 * stretchFade - 0.022 * impactSquash;

          // Sharpen target symbols crisply BEFORE hitting the bottom stop (tier 2 -> 1 -> 0 by t = 0.30)
          nextBlurTier = t < 0.14 ? 2 : t < 0.3 ? 1 : 0;
        } else if (t < 0.8) {
          // 0.54 -> 0.80: Exact impact peak callback + crisp elastic mechanical rebound (+overshootY -> -reboundY)
          if (!impactFired) {
            impactFired = true;
            onColumnLandedRef.current(colIdx, colSymbolsRef.current);
          }
          const u = (t - 0.54) / 0.26;
          const eased = easeInOutCubic(u);
          y = overshootY + (reboundY - overshootY) * eased;
          sx = 1.016 + (0.995 - 1.016) * eased;
          sy = 0.978 + (1.008 - 0.978) * eased;
          nextBlurTier = 0;
        } else {
          // 0.80 -> 1.00: Silky magnetic lock-in (-reboundY -> 0) settling cleanly to scale(1, 1)
          if (!impactFired) {
            impactFired = true;
            onColumnLandedRef.current(colIdx, colSymbolsRef.current);
          }
          const u = (t - 0.8) / 0.2;
          const eased = easeOutCubic(u);
          y = reboundY * (1 - eased);
          sx = 0.995 + (1 - 0.995) * eased;
          sy = 1.008 + (1 - 1.008) * eased;
          nextBlurTier = 0;
        }

        landingEl.style.transform = `translate3d(0, ${y.toFixed(2)}px, 0) scale(${sx.toFixed(4)}, ${sy.toFixed(4)})`;

        if (nextBlurTier !== activeBlurTier) {
          activeBlurTier = nextBlurTier;
          landingEl.style.filter = getBlurFilter(activeBlurTier);
        }

        if (t < 1) {
          rafRef.current = window.requestAnimationFrame(stepLand);
        } else {
          setGhostsOpacity('0');
          landingEl.style.transform = '';
          landingEl.style.filter = '';
          colEl.style.overflow = '';
          rafRef.current = null;
        }
      };

      rafRef.current = window.requestAnimationFrame(stepLand);

      return () => {
        cancelActiveRaf();
        setGhostsOpacity('0');
        landingEl.style.transform = '';
        landingEl.style.filter = '';
        colEl.style.overflow = '';
      };
    }

    return undefined;
  }, [isSpinning, colIdx]);

  const baseStrip = REEL_STRIPS_BASE[colIdx] || REEL_STRIPS_BASE[0];
  const stripSymbols = PHYSICS_REEL_STRIPS[colIdx] || PHYSICS_REEL_STRIPS[0];
  const topGhostMeta = SYMBOL_METAS[LANDING_GHOST_SYMBOLS[colIdx] || baseStrip[0]] || SYMBOL_METAS.H2;
  const bottomGhost1Meta = SYMBOL_METAS[baseStrip[(colIdx * 3 + 4) % LOOP_CELL_COUNT]] || SYMBOL_METAS.L2;
  const bottomGhost2Meta = SYMBOL_METAS[baseStrip[(colIdx * 3 + 7) % LOOP_CELL_COUNT]] || SYMBOL_METAS.H4;

  return (
    <div ref={columnRef} className={columnClassName}>
      {isSpinning ? (
        <div
          ref={stripRef}
          className="reel-physics-strip w-full flex flex-col"
          style={{ height: '533.333333%' }}
        >
          {stripSymbols.map((symId, stripIdx) => {
            const meta = SYMBOL_METAS[symId] || SYMBOL_METAS.L1;
            return (
              <div
                key={stripIdx}
                className="w-full min-h-0 flex items-center justify-center p-[3%]"
                style={{ height: '6.25%' }}
              >
                <div className="reel-symbol-art reel-symbol-art--physics-rolling relative w-full h-full flex items-center justify-center">
                  <Image
                    src={meta.asset}
                    alt={meta.name}
                    fill
                    unoptimized
                    sizes="(max-width: 640px) 120px, 240px"
                    className="object-contain"
                  />
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div
          ref={landingRef}
          className="reel-physics-landing relative w-full h-full grid grid-rows-3"
        >
          {/* Trailing top-edge symbol peeks seamlessly during downward overshoot */}
          <div
            ref={topGhostRef}
            className="pointer-events-none absolute inset-x-0 flex items-center justify-center p-[3%]"
            style={{ top: '-33.333333%', height: '33.333333%', opacity: 0 }}
            aria-hidden="true"
          >
            <div className="reel-symbol-art relative w-full h-full flex items-center justify-center">
              <Image
                src={topGhostMeta.asset}
                alt=""
                fill
                unoptimized
                sizes="(max-width: 640px) 120px, 240px"
                className="object-contain"
              />
            </div>
          </div>
          {children}
          {/* Exiting bottom-edge ghost symbols fill 100% of aperture during -1.65*cellH roll-in (zero black gap!) */}
          <div
            ref={bottomGhost1Ref}
            className="pointer-events-none absolute inset-x-0 flex items-center justify-center p-[3%]"
            style={{ top: '100%', height: '33.333333%', opacity: 0 }}
            aria-hidden="true"
          >
            <div className="reel-symbol-art relative w-full h-full flex items-center justify-center">
              <Image
                src={bottomGhost1Meta.asset}
                alt=""
                fill
                unoptimized
                sizes="(max-width: 640px) 120px, 240px"
                className="object-contain"
              />
            </div>
          </div>
          <div
            ref={bottomGhost2Ref}
            className="pointer-events-none absolute inset-x-0 flex items-center justify-center p-[3%]"
            style={{ top: '133.333333%', height: '33.333333%', opacity: 0 }}
            aria-hidden="true"
          >
            <div className="reel-symbol-art relative w-full h-full flex items-center justify-center">
              <Image
                src={bottomGhost2Meta.asset}
                alt=""
                fill
                unoptimized
                sizes="(max-width: 640px) 120px, 240px"
                className="object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Grounded, rock-solid idle resting state:
 * - Normal idle symbols stay completely still, crisp, and authoritative (zero seasick wobble).
 * - Only SCATTER pulses with restrained tension while scatter anticipation tease is active.
 */
function getIdleAnimation(symId: SymbolId, isAnticipationActive: boolean) {
  if (symId === 'SCATTER' && isAnticipationActive) {
    return {
      scale: [1, 1.08, 1],
      rotate: 0,
      y: [0, -3, 0],
    };
  }
  return {
    scaleX: 1,
    scaleY: 1,
    rotate: 0,
    y: 0,
  };
}

/**
 * Weighty, sculpted AAA slot win choreography (7 keyframes matching `times: [0, 0.14, 0.3, 0.5, 0.68, 0.85, 1]`):
 * Crisp anticipation dip -> proud luminous lift -> refined settle with subtle noble tilt (±2deg to ±3.5deg).
 */
function getWinAnimation(symId: SymbolId) {
  switch (symId) {
    case 'WILD': // Golden Skull & Cutlasses — commanding lift & poised flare
      return {
        scaleX: [1, 0.96, 1.13, 1.06, 1.1, 1.04, 1.03],
        scaleY: [1, 0.96, 1.13, 1.06, 1.1, 1.04, 1.03],
        rotate: [0, -2.5, 3, -1.8, 1.2, -0.5, 0],
        y: [0, 2, -5.5, -2.5, -4, -1.5, -1],
      };
    case 'SCATTER': // Ghost Galleon — proud swell crest & settle
      return {
        scaleX: [1, 0.96, 1.13, 1.06, 1.1, 1.04, 1.03],
        scaleY: [1, 0.96, 1.13, 1.06, 1.1, 1.04, 1.03],
        rotate: [0, -3, 3.2, -2, 1.2, -0.5, 0],
        y: [0, 2, -5.5, -2.5, -4, -1.5, -1],
      };
    case 'H1': // Captain Sea Raider — authoritative lift
      return {
        scaleX: [1, 0.965, 1.12, 1.06, 1.095, 1.04, 1.03],
        scaleY: [1, 0.965, 1.12, 1.06, 1.095, 1.04, 1.03],
        rotate: [0, -2, 2.4, -1.4, 0.9, -0.4, 0],
        y: [0, 2, -5, -2, -3.5, -1.5, -1],
      };
    case 'H2': // Dual Flintlocks — taut recoil poise
      return {
        scaleX: [1, 0.96, 1.12, 1.055, 1.09, 1.04, 1.03],
        scaleY: [1, 0.96, 1.12, 1.055, 1.09, 1.04, 1.03],
        rotate: [0, 2.5, -3.2, 2, -1.2, 0.5, 0],
        y: [0, 2, -5, -2, -3.5, -1.5, -1],
      };
    case 'H3': // Treasure Chest — heavy gold-laden lift
      return {
        scaleX: [1, 0.96, 1.125, 1.055, 1.095, 1.04, 1.03],
        scaleY: [1, 0.96, 1.125, 1.055, 1.095, 1.04, 1.03],
        rotate: [0, -2, 2.2, -1.4, 0.8, -0.4, 0],
        y: [0, 2.5, -5.5, -2, -3.5, -1.5, -1],
      };
    case 'H4': // Golden Compass — poised cardinal tilt
      return {
        scaleX: [1, 0.965, 1.12, 1.055, 1.09, 1.04, 1.03],
        scaleY: [1, 0.965, 1.12, 1.055, 1.09, 1.04, 1.03],
        rotate: [0, -3.2, 3.5, -2.2, 1.2, -0.5, 0],
        y: [0, 2, -4.5, -2, -3, -1.5, -1],
      };
    default: // Low-tier Royals (Ace, King, Queen, Jack, Ten) — crisp sculpted lift
      return {
        scaleX: [1, 0.97, 1.105, 1.05, 1.08, 1.035, 1.025],
        scaleY: [1, 0.97, 1.105, 1.05, 1.08, 1.035, 1.025],
        rotate: [0, -1.8, 2.2, -1.2, 0.8, -0.3, 0],
        y: [0, 1.5, -4.5, -1.8, -3, -1.2, -0.8],
      };
  }
}

/**
 * Ultra-refined optical specular glint accent ONLY on winning symbols or scatter anticipation.
 * Zero cartoon vector doodles — all rich gold sparks, dust, tease plasma, and coin bursts
 * are rendered at 60fps by ReelFxCanvas.
 */
function SymbolActionOverlay({
  symId,
  isWinning,
  isAnticipationActive,
}: {
  symId: SymbolId;
  isWinning: boolean;
  isAnticipationActive: boolean;
}) {
  const haloId = `sym-specular-halo-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const showAccent = isWinning || (symId === 'SCATTER' && isAnticipationActive);
  if (!showAccent) return null;

  const glints = isWinning
    ? [
      { x: 28, y: 26, size: 7.5, delay: 0 },
      { x: 74, y: 68, size: 5.5, delay: 0.34 },
    ]
    : [{ x: 50, y: 26, size: 7, delay: 0 }];

  return (
    <svg
      viewBox="0 0 100 100"
      className="absolute inset-0 w-full h-full z-[15] pointer-events-none overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={haloId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fff9df" stopOpacity="0.62" />
          <stop offset="45%" stopColor="#f2c45a" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#f2c45a" stopOpacity="0" />
        </radialGradient>
      </defs>
      {glints.map((g, idx) => {
        const s = g.size;
        const inner = s * 0.22;
        return (
          <motion.g
            key={idx}
            style={{ transformOrigin: `${g.x}px ${g.y}px` }}
            initial={{ opacity: 0, scale: 0.35 }}
            animate={{
              opacity: [0, 0.92, 0],
              scale: [0.35, 1.12, 0.4],
              rotate: [0, 18, 36],
            }}
            transition={{
              duration: 1.05,
              delay: g.delay,
              repeat: Infinity,
              repeatDelay: 0.35,
              ease: 'easeInOut',
            }}
          >
            <circle cx={g.x} cy={g.y} r={s * 1.45} fill={`url(#${haloId})`} />
            <path
              d={`M${g.x} ${g.y - s} L${g.x + inner} ${g.y - inner} L${g.x + s} ${g.y} L${g.x + inner} ${g.y + inner} L${g.x} ${g.y + s} L${g.x - inner} ${g.y + inner} L${g.x - s} ${g.y} L${g.x - inner} ${g.y - inner} Z`}
              fill="#fffdf2"
            />
          </motion.g>
        );
      })}
    </svg>
  );
}

export default function ReelGrid({
  grid,
  spinningReels,
  teaseReels,
  winningHits,
  activeHitIndex,
  explosions = [],
  onExplosionComplete,
  landedScatterCount = 0,
  captainRevealCount = null,
  captainRevealReel = null,
  captainRevealRow = null,
  captainRevealPhase = null,
  isTurbo = false,
  spinSpeed,
  isSlamStopping = false,
  baseBet,
  currency = 'USD',
  lanternBlaze = false,
}: ReelGridProps) {
  const resolvedSpinSpeed: SpinSpeedMode = spinSpeed ?? (isTurbo ? 'turbo' : 'normal');
  const cabinetRef = useRef<HTMLDivElement | null>(null);
  const fxCanvasRef = useRef<ReelFxCanvasHandle | null>(null);
  const thumpTimerRef = useRef<number | null>(null);
  const specialLandTimersRef = useRef<Record<number, number>>({});
  const [specialLandCols, setSpecialLandCols] = useState<Record<number, boolean>>({});

  // Active hit for connection detail
  const activeHit = activeHitIndex !== null ? winningHits[activeHitIndex] : null;

  // Collect coordinates of winning symbols for current highlighted hit (or all hits)
  const winningCoords = useMemo(() => {
    const coords = new Set<string>();
    if (activeHitIndex !== null && winningHits[activeHitIndex]) {
      for (const [c, r] of winningHits[activeHitIndex].positions) {
        coords.add(`${c},${r}`);
      }
    } else {
      for (const hit of winningHits) {
        for (const [c, r] of hit.positions) {
          coords.add(`${c},${r}`);
        }
      }
    }
    return coords;
  }, [winningHits, activeHitIndex]);

  // Current active line definition for SVG path drawing
  const currentLinePath = useMemo(() => {
    if (activeHitIndex === null || !winningHits[activeHitIndex]) return null;
    const hit = winningHits[activeHitIndex];
    const lineDef = PAYLINES[hit.lineIndex - 1];
    if (!lineDef) return null;
    return lineDef;
  }, [winningHits, activeHitIndex]);

  const isAnticipationActive = landedScatterCount >= 1 && teaseReels.some((t) => t);
  const anyReelSpinning = spinningReels.some((s) => s);
  const isWinOnBoard = winningHits.length > 0 && !anyReelSpinning;
  const lanternState = lanternBlaze || isWinOnBoard ? 'is-blazing' : isAnticipationActive ? 'is-tense' : '';

  const triggerCabinetThump = useCallback(() => {
    const el = cabinetRef.current;
    if (!el) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (thumpTimerRef.current !== null) {
      window.clearTimeout(thumpTimerRef.current);
      thumpTimerRef.current = null;
    }
    el.classList.remove('reel-cabinet--slam-thump');
    // Force reflow so consecutive Scatter/Wild landings retrigger the 180ms micro-thump cleanly
    void el.offsetWidth;
    el.classList.add('reel-cabinet--slam-thump');
    thumpTimerRef.current = window.setTimeout(() => {
      el.classList.remove('reel-cabinet--slam-thump');
      thumpTimerRef.current = null;
    }, 190);
  }, []);

  useEffect(() => {
    const timersMap = specialLandTimersRef.current;
    return () => {
      if (thumpTimerRef.current !== null) {
        window.clearTimeout(thumpTimerRef.current);
      }
      for (const timerId of Object.values(timersMap)) {
        window.clearTimeout(timerId);
      }
    };
  }, []);

  // Subtle cabinet micro-thump on big wins once reels settle
  useEffect(() => {
    if (isWinOnBoard && (lanternBlaze || winningHits.some((h) => h.count >= 4))) {
      triggerCabinetThump();
    }
  }, [isWinOnBoard, lanternBlaze, winningHits, triggerCabinetThump]);

  // Fired at exact Phase 3 landing impact peak for each reel column
  const handleColumnLanded = useCallback(
    (colIdx: number, colSymbols: SymbolId[]) => {
      fxCanvasRef.current?.emitColumnLand(colIdx, colSymbols);
      const hasScatter = colSymbols.includes('SCATTER');
      const hasWild = colSymbols.includes('WILD');
      if (hasScatter) {
        triggerCabinetThump();
      }
      if (hasScatter || hasWild) {
        const existing = specialLandTimersRef.current[colIdx];
        if (existing !== undefined) {
          window.clearTimeout(existing);
        }
        setSpecialLandCols((prev) => ({ ...prev, [colIdx]: true }));
        specialLandTimersRef.current[colIdx] = window.setTimeout(() => {
          delete specialLandTimersRef.current[colIdx];
          setSpecialLandCols((prev) => {
            if (!prev[colIdx]) return prev;
            const next = { ...prev };
            delete next[colIdx];
            return next;
          });
        }, 420);
      }
    },
    [triggerCabinetThump]
  );

  // Trigger distinct per-symbol win audio whenever a winning line highlights on the board
  useEffect(() => {
    if (anyReelSpinning || !activeHit) return;
    soundManager.playSymbolWin(activeHit.symbol, activeHitIndex ?? 0);
  }, [activeHit, activeHitIndex, anyReelSpinning]);

  // Key that replays symbol win choreography whenever a new active line cycles in
  const winCycleKey = activeHit
    ? `hit-${activeHitIndex}-${activeHit.lineIndex}-${activeHit.winAmount}`
    : isWinOnBoard
      ? 'win-all'
      : 'idle';

  return (
    <div
      ref={cabinetRef}
      className={`reel-cabinet relative w-full max-w-[1600px] aspect-[1672/941] flex items-center justify-center select-none ${isWinOnBoard ? 'reel-cabinet--win' : ''
        }`}
    >
      {/* Inline SVG directional vertical-only motion-blur filters (razor-sharp subtle directional streak, zero horizontal blur) */}
      <svg
        width="0"
        height="0"
        aria-hidden="true"
        className="absolute w-0 h-0 overflow-hidden pointer-events-none"
      >
        <defs>
          <filter id="reel-vblur-light" x="-5%" y="-10%" width="110%" height="120%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="0 1.1" />
          </filter>
          <filter id="reel-vblur-med" x="-5%" y="-15%" width="110%" height="130%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="0 2.2" />
          </filter>
          <filter id="reel-vblur-fast" x="-5%" y="-20%" width="110%" height="140%">
            <feGaussianBlur in="SourceGraphic" stdDeviation="0 3.6" />
          </filter>
        </defs>
      </svg>

      <div className="frame-box relative w-full h-full">
        {/* 1. Spinning Pirate Ship Helm Wheel tucked behind the carved mahogany top arch */}
        <HelmWheel
          isSpinning={anyReelSpinning}
          isTurbo={resolvedSpinSpeed !== 'normal'}
          className="absolute left-1/2 top-[10.8%] w-[16.2%] z-[2]"
        />

        {/* 2. Hand-Painted 1672x941 Weathered Mahogany, Wrought-Iron & Antique-Brass Pirate Captain's Reel Cabinet */}
        <Image
          src="/assets/sea-raider/scene/frame-no-wheel.webp"
          alt="Slot Frame"
          fill
          priority
          unoptimized
          sizes="(max-width: 1600px) 100vw, 1600px"
          className="object-contain z-[3] pointer-events-none"
        />

        {/* 3. Subtle Living Ship-Lantern Glow Halos aligned to the painted hanging lanterns */}
        <div
          className={`frame-lantern frame-lantern--left ${lanternState} z-[25]`}
          aria-hidden="true"
        >
          <span className="frame-lantern__halo" />
          <span className="frame-lantern__core" />
          <span className="frame-lantern__rays" />
        </div>
        <div
          className={`frame-lantern frame-lantern--right ${lanternState} z-[25]`}
          aria-hidden="true"
        >
          <span className="frame-lantern__halo" />
          <span className="frame-lantern__core" />
          <span className="frame-lantern__rays" />
        </div>

        {/* 4. 5-Column Reel Interior aligned to the 5 deep abyssal reel wells (18.42%..81.58% X, 23.70%..80.55% Y) */}
        <div className="reel-window-grid absolute left-[18.42%] top-[23.70%] w-[63.16%] h-[56.85%] z-[10]">
          {/* 60fps High-DPI 2D Canvas FX Engine (impact sparks, per-symbol win FX, tease plasma, coin arcs) */}
          <ReelFxCanvas
            ref={fxCanvasRef}
            activeHit={activeHit}
            activeHitKey={winCycleKey}
            grid={grid}
            teaseReels={teaseReels}
            anyReelSpinning={anyReelSpinning}
          />

          {/* Particle Explosions Overlay on the Grid */}
          <ExplosionEffect explosions={explosions} onComplete={onExplosionComplete} />

          {captainRevealCount !== null && (() => {
            const revealDurationSec =
              resolvedSpinSpeed === 'super_turbo'
                ? 1.04
                : resolvedSpinSpeed === 'turbo'
                  ? 1.34
                  : 1.77;
            return (
              <div
                className="captain-scatter-reveal animate-captain-reveal absolute -left-[14%] -top-[20%] z-50 h-[145%] w-[52%] pointer-events-none"
                style={{ '--reveal-dur': `${revealDurationSec}s` } as React.CSSProperties}
                aria-hidden="true"
              >
                <Swashbuckler
                  variant="scatter"
                  durationSec={revealDurationSec}
                  className="captain-scatter-figure"
                />
                {captainRevealPhase === 'scatter' && (
                  <motion.div
                    className="captain-scatter-badge"
                    initial={{ opacity: 0, scale: 0.72, y: 8 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    transition={{ type: 'spring', stiffness: 460, damping: 24 }}
                  >
                    <span className="captain-scatter-badge__diamond" />
                    <span>{captainRevealCount} SCATTERS ABOARD</span>
                    <span className="captain-scatter-badge__diamond" />
                  </motion.div>
                )}
              </div>
            );
          })()}

          {captainRevealCount !== null &&
            captainRevealReel !== null &&
            captainRevealRow !== null &&
            (() => {
              const revealDurationSec =
                resolvedSpinSpeed === 'super_turbo'
                  ? 1.04
                  : resolvedSpinSpeed === 'turbo'
                    ? 1.34
                    : 1.77;
              const targetX = (captainRevealReel + 0.5) * 200;
              const targetY = (captainRevealRow + 0.5) * 200;
              const originX = 165;
              const originY = 230;
              const dx = targetX - originX;
              const controlX = originX + dx * 0.48;
              const controlY = Math.min(targetY, originY - 55);
              return (
                <div
                  className="captain-sword-slash absolute inset-0 z-[60] pointer-events-none"
                  style={{ '--reveal-dur': `${revealDurationSec}s` } as React.CSSProperties}
                  aria-hidden="true"
                >
                  <svg viewBox="0 0 1000 600" preserveAspectRatio="none" className="h-full w-full overflow-visible">
                    <defs>
                      <linearGradient id="captain-slash-gradient" x1="0" y1="0" x2="1" y2="0">
                        <stop offset="0" stopColor="#6cc9ef" stopOpacity="0" />
                        <stop offset=".45" stopColor="#e8ffff" />
                        <stop offset="1" stopColor="#fff0a2" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <motion.path
                      d={`M${originX} ${originY} Q${controlX} ${controlY} ${targetX} ${targetY}`}
                      className="captain-slash-trail"
                      initial={{ pathLength: 0, opacity: 0 }}
                      animate={{ pathLength: [0, 1, 1], opacity: [0, 1, 0] }}
                      transition={{
                        delay: revealDurationSec * 0.21,
                        duration: revealDurationSec * 0.25,
                        times: [0, 0.48, 1],
                        ease: 'easeOut',
                      }}
                    />
                    <g className="captain-strike-flare" transform={`translate(${targetX} ${targetY})`}>
                      <circle r="34" fill="url(#captain-slash-gradient)" opacity=".92" />
                      <path
                        d="M-38 0H38M0-38V38M-26-26L26 26M26-26L-26 26"
                        stroke="#fff6c5"
                        strokeWidth="4.5"
                        strokeLinecap="round"
                      />
                    </g>
                  </svg>
                </div>
              );
            })()}

          {/* Progressive molten-gold payline trace through winning cell centres */}
          {currentLinePath && activeHit && !anyReelSpinning && (
            <PaylineStream
              line={currentLinePath}
              hitCells={activeHit.positions}
              streamKey={`${activeHitIndex}-${activeHit.lineIndex}-${activeHit.winAmount}`}
            />
          )}

          {/* 5 Continuous-Physics Reels */}
          {[0, 1, 2, 3, 4].map((colIdx) => {
            const isSpinning = spinningReels[colIdx];
            const isTeasing = teaseReels[colIdx];
            const colSymbols = grid[colIdx] || ['L1', 'L2', 'L3'];
            const colHasWinning =
              !isSpinning &&
              [0, 1, 2].some((r) => winningCoords.has(`${colIdx},${r}`));
            const colHasWild =
              !isSpinning &&
              colSymbols.some((sym) => sym === 'WILD');

            const columnClassName = `reel-column relative h-full ${isSpinning ? 'overflow-hidden z-[10]' : 'overflow-visible'
              } ${captainRevealCount !== null && captainRevealReel === colIdx
                ? 'captain-scatter-impact ring-2 ring-amber-200 bg-amber-300/20 z-[35]'
                : isTeasing
                  ? 'reel-column--tease z-[25]'
                  : colHasWinning
                    ? 'z-[28]'
                    : colHasWild
                      ? 'z-[22]'
                      : 'z-[12]'
              }`;

            return (
              <PhysicsReelColumn
                key={colIdx}
                colIdx={colIdx}
                isSpinning={isSpinning}
                isTeasing={isTeasing}
                colSymbols={colSymbols}
                spinSpeed={resolvedSpinSpeed}
                isSlamStopping={isSlamStopping}
                columnClassName={columnClassName}
                onColumnLanded={handleColumnLanded}
              >
                {[0, 1, 2].map((rowIdx) => {
                  const symId = colSymbols[rowIdx] || 'L5';
                  const meta = SYMBOL_METAS[symId] || SYMBOL_METAS.L5;
                  const isWinning = winningCoords.has(`${colIdx},${rowIdx}`);
                  const isDimmed = isWinOnBoard && !isWinning;
                  const isScatter = symId === 'SCATTER';
                  const isWild = symId === 'WILD';
                  const isCaptainRevealCell =
                    captainRevealReel === colIdx && captainRevealRow === rowIdx;
                  const isCaptainCut =
                    isCaptainRevealCell && captainRevealPhase === 'cut';
                  const isCaptainScatterReveal =
                    isCaptainRevealCell &&
                    captainRevealPhase === 'scatter' &&
                    isScatter;

                  // Ensure Wild (Golden Skull) & winning symbols ALWAYS stack above neighbours
                  const cellZClass =
                    isWinning && isWild
                      ? 'z-[38]'
                      : isWinning
                        ? 'z-[34]'
                        : isWild
                          ? 'z-[26]'
                          : isScatter
                            ? 'z-[24]'
                            : 'z-[10]';

                  const staggerDelay = colIdx * 0.06;
                  const isSpecialLand =
                    !isSpinning && Boolean(specialLandCols[colIdx]) && (isScatter || isWild);

                  return (
                    <div
                      key={rowIdx}
                      className={`reel-cell relative w-full h-full min-h-0 min-w-0 flex items-center justify-center p-[3%] ${cellZClass} ${isDimmed ? 'reel-cell--dimmed' : ''
                        } ${isWinning ? 'reel-cell--winning' : ''} ${isWild ? 'reel-cell--wild' : ''
                        } ${isSpecialLand
                          ? `reel-cell--special-land ${isScatter ? 'reel-cell--special-land-scatter' : 'reel-cell--special-land-wild'}`
                          : ''
                        }`}
                    >
                      {/* Winning cell: crisp gold frame sweep + warm spotlight */}
                      {isWinning && (
                        <div
                          key={`frame-${winCycleKey}-${colIdx}-${rowIdx}`}
                          className="win-cell-frame pointer-events-none"
                          style={{ '--win-delay': `${staggerDelay}s` } as React.CSSProperties}
                          aria-hidden="true"
                        >
                          <span className="win-cell-frame__spotlight" />
                          <svg
                            className="win-cell-frame__svg"
                            viewBox="0 0 100 100"
                            preserveAspectRatio="none"
                          >
                            <rect
                              x="4"
                              y="4"
                              width="92"
                              height="92"
                              rx="10"
                              ry="10"
                              className="win-cell-frame__Casing"
                            />
                            <rect
                              x="4"
                              y="4"
                              width="92"
                              height="92"
                              rx="10"
                              ry="10"
                              pathLength="100"
                              className="win-cell-frame__sweep"
                            />
                          </svg>
                          <span className="win-cell-frame__corner win-cell-frame__corner--tl" />
                          <span className="win-cell-frame__corner win-cell-frame__corner--tr" />
                          <span className="win-cell-frame__corner win-cell-frame__corner--bl" />
                          <span className="win-cell-frame__corner win-cell-frame__corner--br" />
                        </div>
                      )}

                      {/* Scatter aura during anticipation */}
                      {isScatter && isAnticipationActive && (
                        <div className="reel-scatter-aura absolute inset-1 rounded-full pointer-events-none" />
                      )}

                      {/* Wild Golden Skull subtle win spotlight (ONLY on winning hits — zero idle highlight) */}
                      {isWild && isWinning && (
                        <div
                          className="reel-wild-aura reel-wild-aura--winning absolute inset-1 rounded-full pointer-events-none"
                          aria-hidden="true"
                        />
                      )}

                      {/* Grounded, Weighty Symbol Artwork (rock-solid in idle; sculpted win lift & anticipation pulse only) */}
                      <motion.div
                        key={`${symId}-${isWinning ? winCycleKey : 'rest'}`}
                        className={`reel-symbol-art reel-symbol-art--${symId.toLowerCase()} relative w-full h-full min-h-0 min-w-0 flex items-center justify-center ${isCaptainScatterReveal ? 'captain-scatter-appearance' : ''
                          } ${isWinning ? 'symbol-win-flash' : ''}`}
                        style={
                          {
                            '--flash-delay': `${staggerDelay}s`,
                          } as React.CSSProperties
                        }
                        animate={
                          isCaptainCut
                            ? { opacity: 1, scale: 1 }
                            : isWinning
                              ? getWinAnimation(symId)
                              : isDimmed
                                ? { scaleX: 1, scaleY: 1, rotate: 0, y: 0 }
                                : getIdleAnimation(symId, isAnticipationActive)
                        }
                        transition={
                          isWinning
                            ? {
                              duration: 1.05,
                              delay: staggerDelay,
                              repeat: Infinity,
                              repeatDelay: 0.22,
                              times: [0, 0.14, 0.3, 0.5, 0.68, 0.85, 1],
                              ease: [0.22, 1, 0.36, 1],
                            }
                            : isScatter && isAnticipationActive && !isDimmed
                              ? { duration: 0.78, repeat: Infinity, ease: 'easeInOut' }
                              : { duration: 0.22, ease: 'easeOut' }
                        }
                      >
                        {!isCaptainCut && (
                          <Image
                            src={meta.asset}
                            alt={meta.name}
                            fill
                            unoptimized
                            sizes="(max-width: 640px) 120px, 240px"
                            className={`object-contain ${isWinning
                                ? 'reel-symbol-img--winning'
                                : isWild
                                  ? 'reel-symbol-img--wild'
                                  : isScatter
                                    ? 'reel-symbol-img--scatter'
                                    : symId.startsWith('H')
                                      ? 'reel-symbol-img--high'
                                      : 'reel-symbol-img--low'
                              }`}
                          />
                        )}
                        {/* Animated Specular Glint / Character FX Overlay — ONLY on Winning Symbols (never in idle) */}
                        {!isCaptainCut && isWinning && (
                          <span
                            className={`symbol-fx-overlay symbol-fx-overlay--win symbol-fx-overlay--${symId.toLowerCase()}`}
                            aria-hidden="true"
                          />
                        )}
                        {!isCaptainCut && !isDimmed && (
                          <SymbolActionOverlay
                            symId={symId}
                            isWinning={isWinning}
                            isAnticipationActive={isAnticipationActive}
                          />
                        )}
                        {isCaptainCut && (
                          <div
                            className="captain-sliced-symbol absolute inset-[5%] z-20"
                            style={
                              {
                                '--reveal-dur': `${
                                  resolvedSpinSpeed === 'super_turbo'
                                    ? 1.04
                                    : resolvedSpinSpeed === 'turbo'
                                      ? 1.34
                                      : 1.77
                                }s`,
                              } as React.CSSProperties
                            }
                            aria-hidden="true"
                          >
                            <Image
                              src={meta.asset}
                              alt=""
                              fill
                              unoptimized
                              sizes="240px"
                              className="captain-slice-upper object-contain"
                            />
                            <Image
                              src={meta.asset}
                              alt=""
                              fill
                              unoptimized
                              sizes="240px"
                              className="captain-slice-lower object-contain"
                            />
                            <div className="captain-cut-flash absolute left-[6%] top-1/2 h-[4px] w-[88%] -rotate-[42deg] rounded-full" />
                          </div>
                        )}
                        {isCaptainScatterReveal && (
                          <div
                            className="captain-scatter-burst absolute inset-[-20%] z-20 rounded-full"
                            aria-hidden="true"
                          />
                        )}
                      </motion.div>
                    </div>
                  );
                })}
              </PhysicsReelColumn>
            );
          })}
        </div>

        {/* 5. Crafted Win-Line Plaque anchored strictly along the bottom cabinet rail (never overflows or overlaps Row 3) */}
        {activeHit && !anyReelSpinning && (
          <div
            className="payout-plaque-anchor absolute inset-x-0 top-[84.5%] bottom-[1.5%] z-[55] flex items-center justify-center pointer-events-none"
            style={{ containerType: 'inline-size' }}
          >
            <style>{`
              @container (max-width: 360px) {
                .payout-plaque__rivet { display: none !important; }
              }
              @media (max-height: 310px) {
                html #game-surface .payout-plaque-anchor {
                  top: 85.2% !important;
                  bottom: 0.6% !important;
                }
                html #game-surface .payout-plaque {
                  max-width: 92% !important;
                  max-height: 100% !important;
                  gap: 3px !important;
                  padding: 1.5px 6px !important;
                  border-width: 1px !important;
                  box-shadow: 0 3px 10px rgba(0, 0, 0, 0.85), inset 0 1px 0 rgba(255, 242, 200, 0.22) !important;
                }
                html #game-surface .payout-plaque__rivet { display: none !important; }
                html #game-surface .payout-plaque__line {
                  padding: 1px 3.5px !important;
                  font-size: 5.5px !important;
                  letter-spacing: 0.04em !important;
                }
                html #game-surface .payout-plaque__sep { font-size: 4.5px !important; }
                html #game-surface .payout-plaque__symbol { gap: 2.5px !important; }
                html #game-surface .payout-plaque__icon {
                  width: 9px !important;
                  height: 9px !important;
                  flex-basis: 9px !important;
                }
                html #game-surface .payout-plaque__combo {
                  font-size: 6px !important;
                  letter-spacing: 0.02em !important;
                }
                html #game-surface .payout-plaque__amount {
                  font-size: 6.5px !important;
                  letter-spacing: 0.02em !important;
                }
                html #game-surface .payout-plaque__mult {
                  padding: 1px 3.5px !important;
                  font-size: 5.5px !important;
                }
              }
              @media (max-width: 480px) and (min-height: 311px) {
                html #game-surface .payout-plaque-anchor {
                  top: 84.8% !important;
                  bottom: 1% !important;
                }
                html #game-surface .payout-plaque {
                  max-width: 92% !important;
                  max-height: 100% !important;
                }
              }
            `}</style>
            <motion.div
              key={`${activeHit.lineIndex}-${activeHit.winAmount}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="payout-plaque"
              style={{
                maxWidth: '92%',
                maxHeight: '100%',
                boxSizing: 'border-box',
                overflow: 'hidden',
                gap: 'clamp(3px, 1cqw, 8px)',
                padding: 'clamp(1.5px, 0.7cqw, 6px) clamp(6px, 1.9cqw, 16px)',
                fontSize: 'clamp(6px, 1.85cqw, 13px)',
                letterSpacing: 'clamp(0.02em, 0.06cqw, 0.06em)',
                borderWidth: 'clamp(1px, 0.2cqw, 1.5px)',
              }}
            >
              <span
                className="payout-plaque__rivet payout-plaque__rivet--tl"
                style={{ width: 'clamp(3px, 0.6cqw, 5px)', height: 'clamp(3px, 0.6cqw, 5px)' }}
                aria-hidden="true"
              />
              <span
                className="payout-plaque__rivet payout-plaque__rivet--tr"
                style={{ width: 'clamp(3px, 0.6cqw, 5px)', height: 'clamp(3px, 0.6cqw, 5px)' }}
                aria-hidden="true"
              />
              <span
                className="payout-plaque__rivet payout-plaque__rivet--bl"
                style={{ width: 'clamp(3px, 0.6cqw, 5px)', height: 'clamp(3px, 0.6cqw, 5px)' }}
                aria-hidden="true"
              />
              <span
                className="payout-plaque__rivet payout-plaque__rivet--br"
                style={{ width: 'clamp(3px, 0.6cqw, 5px)', height: 'clamp(3px, 0.6cqw, 5px)' }}
                aria-hidden="true"
              />

              <span
                className="payout-plaque__line"
                style={{
                  flexShrink: 0,
                  padding: 'clamp(1px, 0.35cqw, 3px) clamp(3.5px, 0.85cqw, 7px)',
                  fontSize: 'clamp(5.5px, 1.55cqw, 11px)',
                  letterSpacing: 'clamp(0.04em, 0.14cqw, 0.12em)',
                }}
              >
                LINE {String(activeHit.lineIndex).padStart(2, '0')}
              </span>

              <span
                className="payout-plaque__sep"
                style={{ flexShrink: 0, fontSize: 'clamp(4.5px, 1.1cqw, 9px)' }}
                aria-hidden="true"
              >
                ◆
              </span>

              <span
                className="payout-plaque__symbol"
                style={{
                  minWidth: 0,
                  overflow: 'hidden',
                  gap: 'clamp(2.5px, 0.7cqw, 6px)',
                }}
              >
                <span
                  className="payout-plaque__icon"
                  style={{
                    width: 'clamp(9px, 2.85cqw, 22px)',
                    height: 'clamp(9px, 2.85cqw, 22px)',
                    flex: '0 0 auto',
                  }}
                >
                  <Image
                    src={SYMBOL_METAS[activeHit.symbol]?.asset || '/assets/sea-raider/ace.png'}
                    alt=""
                    fill
                    sizes="28px"
                    className="object-contain"
                  />
                </span>
                <span
                  className="payout-plaque__combo"
                  style={{
                    fontSize: 'clamp(6px, 1.85cqw, 13px)',
                    letterSpacing: 'clamp(0.02em, 0.06cqw, 0.05em)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {activeHit.count}× {(SYMBOL_METAS[activeHit.symbol]?.name || activeHit.symbol).toUpperCase()}
                </span>
              </span>

              <span
                className="payout-plaque__sep"
                style={{ flexShrink: 0, fontSize: 'clamp(4.5px, 1.1cqw, 9px)' }}
                aria-hidden="true"
              >
                ◆
              </span>

              <span
                className="payout-plaque__amount tabular-nums"
                style={{
                  flexShrink: 0,
                  fontSize: 'clamp(6.5px, 1.95cqw, 14px)',
                  letterSpacing: 'clamp(0.02em, 0.05cqw, 0.04em)',
                }}
              >
                +{formatMoney(activeHit.winAmount, currency)}
              </span>

              {(() => {
                const lineMult =
                  baseBet && baseBet > 0
                    ? activeHit.winAmount / baseBet
                    : activeHit.multiplier / PAYLINES.length;
                if (!Number.isFinite(lineMult) || lineMult < 0.01) return null;
                const formattedMult =
                  lineMult >= 100
                    ? Math.round(lineMult).toLocaleString('en-US')
                    : String(Number(lineMult.toFixed(2)));
                return (
                  <span
                    className="payout-plaque__mult tabular-nums"
                    style={{
                      flexShrink: 0,
                      padding: 'clamp(1px, 0.28cqw, 2px) clamp(3.5px, 0.75cqw, 6px)',
                      fontSize: 'clamp(5.5px, 1.55cqw, 11px)',
                    }}
                  >
                    {formattedMult}×
                  </span>
                );
              })()}
            </motion.div>
          </div>
        )}
      </div>
    </div>
  );
}
