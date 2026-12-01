'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import startRanges from '../maths/bonus-multiplier-ranges.json';
import { soundManager } from '../lib/audio';
import '../app/styles/screens.css';

interface BonusMultiplierRollerProps {
  isOpen: boolean;
  scatterCount: number;
  startMultiplier: number;
  onComplete: () => void;
}

const STRIP_LENGTH = 28;
const TARGET_IDX = 25;
const SPIN_DURATION_MS = 1850;
const OVERSHOOT_T = 0.84;
const OVERSHOOT_SLOTS = 0.12;
const SETTLE_HOLD_MS = 680;
const SLOT_HEIGHT_RATIO = 0.42;
const LOCK_SPARK_ANGLES = [0, 36, 72, 108, 144, 180, 216, 252, 288, 324];

function gcd(a: number, b: number): number {
  let x = Math.abs(a);
  let y = Math.abs(b);
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

/**
 * Builds a deterministic 28-item mechanical odometer strip drawn from `values`.
 * Guarantees index 25 (`TARGET_IDX`) equals `startMultiplier`, with adjacent
 * ordered neighbors at 24, 26, and 27 so authentic reel context remains visible
 * above and below the locked winning multiplier.
 */
function buildOdometerStrip(
  values: ReadonlyArray<number>,
  startMultiplier: number,
  scatterCount: number
): number[] {
  const pool = values.length > 0 ? values : [startMultiplier];
  const alternatives = pool.filter((v) => v !== startMultiplier);

  if (alternatives.length === 0) {
    return Array.from({ length: STRIP_LENGTH }, () => startMultiplier);
  }

  const strip = new Array<number>(STRIP_LENGTH);
  strip[TARGET_IDX] = startMultiplier;

  // Place ordered neighbors around the locked winner so the drum reads like a real calibrated wheel
  const targetPoolIdx = pool.indexOf(startMultiplier);
  if (targetPoolIdx >= 0 && pool.length >= 3) {
    strip[TARGET_IDX - 1] = pool[(targetPoolIdx - 1 + pool.length) % pool.length];
    strip[TARGET_IDX + 1] = pool[(targetPoolIdx + 1) % pool.length];
    strip[TARGET_IDX + 2] = pool[(targetPoolIdx + 2) % pool.length];
  } else {
    strip[TARGET_IDX - 1] = alternatives[0];
    strip[TARGET_IDX + 1] = alternatives[1 % alternatives.length];
    strip[TARGET_IDX + 2] = alternatives[2 % alternatives.length];
  }

  // Pick a stride coprime with alternatives.length to sample low, mid, and high range values
  const len = alternatives.length;
  let stride = Math.max(1, Math.round(len * 0.382));
  while (len > 1 && gcd(stride, len) !== 1) {
    stride += 1;
  }
  const seed = (scatterCount * 13 + startMultiplier * 7) % len;

  for (let i = 0; i < TARGET_IDX - 1; i += 1) {
    let candidate = alternatives[(seed + i * stride) % len];
    if (len > 1 && i > 0 && candidate === strip[i - 1]) {
      candidate = alternatives[(seed + i * stride + 1) % len];
    }
    strip[i] = candidate;
  }

  // Ensure index 23 never duplicates index 24
  if (len > 1 && strip[TARGET_IDX - 2] === strip[TARGET_IDX - 1]) {
    const alt = alternatives.find(
      (v) => v !== strip[TARGET_IDX - 1] && v !== strip[TARGET_IDX - 3]
    );
    if (alt !== undefined) {
      strip[TARGET_IDX - 2] = alt;
    }
  }

  return strip;
}

/**
 * Evaluates the mechanical drum slot position for normalized time t in [0, 1].
 * - [0, 0.84]: quartic ease-out deceleration reaching TARGET_IDX + 0.12 (authentic inertia overshoot)
 * - (0.84, 1]: zero-initial-slope damped spring rebound locking dead-center on TARGET_IDX
 */
function sampleOdometerSlot(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return TARGET_IDX;

  if (t <= OVERSHOOT_T) {
    const u = t / OVERSHOOT_T;
    const easeOutQuart = 1 - Math.pow(1 - u, 4);
    return (TARGET_IDX + OVERSHOOT_SLOTS) * easeOutQuart;
  }

  const v = (t - OVERSHOOT_T) / (1 - OVERSHOOT_T);
  const omega = Math.PI * 1.5;
  const damping = 4.0;
  const decay = Math.exp(-damping * v);
  // Zero-slope damped cosine+sine spring blended smoothly to exact 0 at v = 1
  const spring =
    decay * (Math.cos(omega * v) + (damping / omega) * Math.sin(omega * v)) * (1 - v * v * v);

  return TARGET_IDX + OVERSHOOT_SLOTS * spring;
}

interface RollerStageProps {
  scatterCount: number;
  startMultiplier: number;
  range: { min: number; max: number; values: number[] };
  shouldReduceMotion: boolean;
  onComplete: () => void;
}

function BonusMultiplierRollerStage({
  scatterCount,
  startMultiplier,
  range,
  shouldReduceMotion,
  onComplete,
}: RollerStageProps) {
  const [isSettled, setIsSettled] = useState(false);

  const windowRef = useRef<HTMLDivElement | null>(null);
  const stripRef = useRef<HTMLDivElement | null>(null);
  const progressFillRef = useRef<HTMLDivElement | null>(null);
  const windowHeightRef = useRef<number>(112);
  const rafRef = useRef<number | null>(null);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCompleteRef = useRef(onComplete);

  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  const stripValues = useMemo(
    () => buildOdometerStrip(range.values, startMultiplier, scatterCount),
    [range.values, startMultiplier, scatterCount]
  );

  // Track window height via ResizeObserver so the 60fps RAF loop performs zero layout reads
  useEffect(() => {
    const winEl = windowRef.current;
    if (!winEl) return;

    const updateHeight = () => {
      const h = winEl.clientHeight;
      if (h > 0) {
        windowHeightRef.current = h;
      }
    };
    updateHeight();

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateHeight);
    observer.observe(winEl);
    return () => observer.disconnect();
  }, []);

  // Pure 60fps requestAnimationFrame odometer physics loop (zero per-frame React state updates)
  useEffect(() => {
    let cancelled = false;

    const applyStripPosition = (slotFloat: number, blurPx: number) => {
      const stripEl = stripRef.current;
      if (!stripEl) return;
      const winH = windowHeightRef.current || 112;
      const slotH = winH * SLOT_HEIGHT_RATIO;
      const translateY = winH * 0.5 - (slotFloat + 0.5) * slotH;
      stripEl.style.transform = `translate3d(0, ${translateY.toFixed(2)}px, 0)`;
      if (blurPx > 0.08) {
        stripEl.style.filter = `blur(${blurPx.toFixed(2)}px)`;
      } else if (stripEl.style.filter !== 'none') {
        stripEl.style.filter = 'none';
      }
    };

    const settle = () => {
      if (cancelled) return;
      applyStripPosition(TARGET_IDX, 0);
      if (progressFillRef.current) {
        progressFillRef.current.style.width = '100%';
      }
      setIsSettled(true);
      soundManager.playGrandScatterBell?.(scatterCount);
      timeoutRef.current = setTimeout(() => {
        if (!cancelled) onCompleteRef.current();
      }, SETTLE_HOLD_MS);
    };

    if (shouldReduceMotion) {
      rafRef.current = requestAnimationFrame(() => {
        if (windowRef.current && windowRef.current.clientHeight > 0) {
          windowHeightRef.current = windowRef.current.clientHeight;
        }
        settle();
      });
      return () => {
        cancelled = true;
        if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
        if (timeoutRef.current !== null) clearTimeout(timeoutRef.current);
      };
    }

    let startTime: number | null = null;
    let prevTime = 0;
    let prevSlot = 0;
    let lastSlotFloor = 0;
    let lastClickAt = -Infinity;

    // Position strip cleanly at slot 0 before first frame
    if (windowRef.current && windowRef.current.clientHeight > 0) {
      windowHeightRef.current = windowRef.current.clientHeight;
    }
    applyStripPosition(0, 0);

    const step = (now: number) => {
      if (cancelled) return;
      if (startTime === null) {
        startTime = now;
        prevTime = now;
        if (windowRef.current && windowRef.current.clientHeight > 0) {
          windowHeightRef.current = windowRef.current.clientHeight;
        }
      }

      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / SPIN_DURATION_MS);
      const dtSec = Math.max(0.004, (now - prevTime) / 1000);
      prevTime = now;

      const currentSlot = sampleOdometerSlot(t);
      const velocitySlotsPerSec = Math.abs(currentSlot - prevSlot) / dtSec;
      prevSlot = currentSlot;

      // Subtle optical motion blur only during peak high-speed travel, crisp 0px well before lock-in
      const blurPx =
        t < OVERSHOOT_T * 0.72
          ? Math.min(1.6, Math.max(0, (velocitySlotsPerSec - 14) * 0.032))
          : 0;

      applyStripPosition(currentSlot, blurPx);

      if (progressFillRef.current) {
        progressFillRef.current.style.width = `${(t * 100).toFixed(2)}%`;
      }

      // Mechanical ratchet click whenever a new slot crosses center (naturally slows tick-tick... tick... TICK)
      const slotFloor = Math.min(TARGET_IDX, Math.floor(currentSlot));
      if (slotFloor > lastSlotFloor) {
        lastSlotFloor = slotFloor;
        const isFinalApproach = slotFloor >= TARGET_IDX - 6;
        if (isFinalApproach || now - lastClickAt >= 36) {
          lastClickAt = now;
          const progress = Math.min(1, slotFloor / TARGET_IDX);
          soundManager.playSpinClick?.(0.92 + progress * 0.48);
        }
      }

      if (t >= 1) {
        settle();
        return;
      }

      rafRef.current = requestAnimationFrame(step);
    };

    rafRef.current = requestAnimationFrame(step);

    return () => {
      cancelled = true;
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (timeoutRef.current !== null) clearTimeout(timeoutRef.current);
    };
  }, [scatterCount, shouldReduceMotion, stripValues]);

  // Keep locked target dead-center if the viewport resizes during the 680ms settle hold
  useEffect(() => {
    if (!isSettled) return;
    const winEl = windowRef.current;
    const stripEl = stripRef.current;
    if (!winEl || !stripEl) return;

    const recenter = () => {
      const winH = winEl.clientHeight;
      if (winH <= 0) return;
      windowHeightRef.current = winH;
      const slotH = winH * SLOT_HEIGHT_RATIO;
      const translateY = winH * 0.5 - (TARGET_IDX + 0.5) * slotH;
      stripEl.style.transform = `translate3d(0, ${translateY.toFixed(2)}px, 0)`;
    };

    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(recenter);
    observer.observe(winEl);
    return () => observer.disconnect();
  }, [isSettled]);

  return (
    <motion.section
      initial={shouldReduceMotion ? { opacity: 1 } : { y: 20, scale: 0.94, opacity: 0 }}
      animate={{ y: 0, scale: 1, opacity: 1 }}
      transition={{ duration: 0.36, ease: [0.16, 1, 0.3, 1] }}
      className={`scr-roller-console relative z-10 ${isSettled ? 'is-settled' : ''}`}
    >
      {/* Floating Engraved Pirate Header */}
      <div className="scr-roller-header">
        <div className="scr-roller-eyebrow">
          <span className="scr-diamond scr-diamond--sm" aria-hidden="true" />
          <span>{scatterCount} SCATTERS · BONUS INITIALIZATION</span>
          <span className="scr-diamond scr-diamond--sm" aria-hidden="true" />
        </div>

        <h2 className="scr-roller-title">STARTING MULTIPLIER</h2>

        <p className="scr-roller-range">
          <span>POSSIBLE RANGE</span>
          <span aria-hidden="true">·</span>
          <strong>
            {range.min.toLocaleString('en-US')}× — {range.max.toLocaleString('en-US')}×
          </strong>
        </p>
      </div>

      {/* Hand-Painted Compass-Crested Antique-Gold & Teal Odometer Drum Housing (1920x819) */}
      <div className="scr-drum-bezel">
        <div className="scr-drum-plate-glow" aria-hidden="true" />

        <Image
          src="/assets/sea-raider/bonus-multiplier-roller.png"
          alt=""
          fill
          priority
          unoptimized
          sizes="(max-width: 767px) 94vw, 660px"
          className="object-contain pointer-events-none select-none z-0"
        />

        {/* Recessed Oval Odometer Aperture Pixel-Locked Inside the Painted Inner Bevel */}
        <div ref={windowRef} className="scr-drum-window">
          {/* 60fps Hardware-Accelerated Vertical Odometer Strip */}
          <div ref={stripRef} className="scr-drum-strip">
            {stripValues.map((value, idx) => {
              const isWinner = idx === TARGET_IDX;
              const slotClass = isSettled
                ? isWinner
                  ? 'scr-drum-slot scr-drum-slot--settled-target'
                  : 'scr-drum-slot scr-drum-slot--settled-dim'
                : 'scr-drum-slot';
              return (
                <div
                  key={idx}
                  className={slotClass}
                  aria-hidden={!isWinner || !isSettled}
                >
                  <span className="scr-drum-slot__text">
                    {value.toLocaleString('en-US')}×
                  </span>
                </div>
              );
            })}
          </div>

          {/* Cylindrical Top/Bottom Drum Depth Shading + Antique-Gold Lock Rails & Pointers */}
          <div className="scr-drum-vignette" aria-hidden="true" />
          <div className="scr-drum-lock-lines" aria-hidden="true" />
          <span className="scr-drum-pointer scr-drum-pointer--left" aria-hidden="true" />
          <span className="scr-drum-pointer scr-drum-pointer--right" aria-hidden="true" />

          {/* Celebratory Gold Aperture Flash on Lock-In */}
          {isSettled && !shouldReduceMotion && (
            <div className="scr-roller-fx" aria-hidden="true">
              <span className="scr-roller-flash" />
            </div>
          )}
        </div>

        {/* Unclipped Lock-In Impact Shockwave Rings & Gold Spark Burst */}
        {isSettled && !shouldReduceMotion && (
          <div className="scr-roller-fx" aria-hidden="true">
            <span className="scr-roller-shockwave" />
            <span className="scr-roller-shockwave scr-roller-shockwave--outer" />
            {LOCK_SPARK_ANGLES.map((angle) => (
              <span
                key={angle}
                className="scr-roller-spark"
                style={{ '--scr-angle': `${angle}deg` } as React.CSSProperties}
              />
            ))}
          </div>
        )}
      </div>

      {/* Deceleration Gold Progress Rail & Status */}
      <div className="scr-roller-footer">
        <div className="scr-roller-progress" aria-hidden="true">
          <div
            ref={progressFillRef}
            className="scr-roller-progress__fill"
            style={{ width: '0%' }}
          />
        </div>

        <motion.p
          key={isSettled ? 'settled' : 'rolling'}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
          className={`scr-roller-status ${isSettled ? 'is-settled' : ''}`}
          aria-live="polite"
        >
          {isSettled ? (
            <>
              <span className="scr-diamond scr-diamond--sm" aria-hidden="true" />
              <span>MULTIPLIER LOCKED · ENTERING FREE SPINS</span>
              <span className="scr-diamond scr-diamond--sm" aria-hidden="true" />
            </>
          ) : (
            <>
              <span className="scr-pulse-dot" aria-hidden="true" />
              <span>ROLLING STARTING MULTIPLIER</span>
            </>
          )}
        </motion.p>
      </div>
    </motion.section>
  );
}

export default function BonusMultiplierRoller({
  isOpen,
  scatterCount,
  startMultiplier,
  onComplete,
}: BonusMultiplierRollerProps) {
  const shouldReduceMotion = Boolean(useReducedMotion());
  const range =
    startRanges[String(scatterCount) as keyof typeof startRanges] ??
    startRanges['3'];

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="scr-bonus-multiplier-roll"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.24 }}
          className="scr-roller-overlay fixed inset-0 z-[95] flex items-center justify-center overflow-hidden px-4 py-4"
          role="dialog"
          aria-modal="true"
          aria-label={`${scatterCount}-scatter bonus starting multiplier roll`}
        >
          <div className="scr-roller-ambient pointer-events-none absolute inset-0" />

          <BonusMultiplierRollerStage
            scatterCount={scatterCount}
            startMultiplier={startMultiplier}
            range={range}
            shouldReduceMotion={shouldReduceMotion}
            onComplete={onComplete}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}
