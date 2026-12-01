'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { BonusType } from '../lib/slot-engine';
import { soundManager } from '../lib/audio';
import LivingCaptain from './scene/LivingCaptain';
import '../app/styles/screens.css';

interface BonusIntroModalProps {
  isOpen: boolean;
  bonusType: BonusType;
  scatterCount: number;
  spinsAwarded: number;
  onStart: () => void;
}

const BONUS_COPY: Record<string, { title: string; subtitle: string; accent: string }> = {
  curse: {
    title: 'CURSE OF THE HIGH SEAS',
    subtitle: 'THE TIDE HAS TURNED',
    accent: '#f1c76e',
  },
  ghost: {
    title: "GHOST CAPTAIN'S REVENGE",
    subtitle: 'THE FLEET ANSWERS YOUR CALL',
    accent: '#e5b152',
  },
  legend: {
    title: 'PIRATE LEGEND',
    subtitle: 'A LEGENDARY VOYAGE BEGINS',
    accent: '#f8dc92',
  },
  ethereal: {
    title: 'ETHEREAL CATACLYSM',
    subtitle: 'THE OCEAN REVEALS ITS POWER',
    accent: '#ffd884',
  },
};

const BONUS_EMBERS = [
  { x: '7%', size: 3.5, dur: 9.2, delay: -1.4, drift: 26, alpha: 0.78, bright: true },
  { x: '14%', size: 2.5, dur: 11.4, delay: -5.2, drift: -18, alpha: 0.6, bright: false },
  { x: '21%', size: 4, dur: 8.6, delay: -2.8, drift: 32, alpha: 0.82, bright: true },
  { x: '29%', size: 2.5, dur: 10.5, delay: -7.1, drift: 14, alpha: 0.62, bright: true },
  { x: '37%', size: 3, dur: 12.1, delay: -3.5, drift: -22, alpha: 0.56, bright: false },
  { x: '45%', size: 3.5, dur: 9.8, delay: -6.4, drift: 28, alpha: 0.72, bright: true },
  { x: '54%', size: 2.5, dur: 11.8, delay: -1.9, drift: -15, alpha: 0.54, bright: false },
  { x: '62%', size: 3, dur: 8.9, delay: -4.7, drift: 20, alpha: 0.68, bright: true },
  { x: '71%', size: 2.5, dur: 10.2, delay: -8.3, drift: -24, alpha: 0.58, bright: false },
  { x: '79%', size: 3.5, dur: 9.5, delay: -2.1, drift: 18, alpha: 0.76, bright: true },
  { x: '87%', size: 2.5, dur: 12.4, delay: -6.0, drift: -16, alpha: 0.56, bright: false },
  { x: '93%', size: 3.5, dur: 9.0, delay: -3.8, drift: -26, alpha: 0.74, bright: true },
];

function useCountUp(target: number, isActive: boolean, delayMs: number, durationMs: number, reduceMotion: boolean) {
  const [value, setValue] = useState(0);

  useEffect(() => {
    if (!isActive || reduceMotion) return;

    let rafId = requestAnimationFrame(() => setValue(0));
    const startTimer = setTimeout(() => {
      const startTime = performance.now();
      const tick = (now: number) => {
        const progress = Math.min(1, (now - startTime) / durationMs);
        const eased = 1 - Math.pow(1 - progress, 3);
        setValue(Math.round(eased * target));
        if (progress < 1) {
          rafId = requestAnimationFrame(tick);
        }
      };
      rafId = requestAnimationFrame(tick);
    }, delayMs);

    return () => {
      clearTimeout(startTimer);
      cancelAnimationFrame(rafId);
    };
  }, [target, isActive, delayMs, durationMs, reduceMotion]);

  return reduceMotion ? target : value;
}

export default function BonusIntroModal({
  isOpen,
  bonusType,
  scatterCount,
  spinsAwarded,
  onStart,
}: BonusIntroModalProps) {
  const shouldReduceMotion = Boolean(useReducedMotion());
  const hasTriggeredRef = useRef(false);

  useEffect(() => {
    if (isOpen) {
      hasTriggeredRef.current = false;
    }
  }, [isOpen]);

  const handleStart = useCallback(() => {
    if (hasTriggeredRef.current) return;
    hasTriggeredRef.current = true;
    soundManager.playSpinClick?.(1.18);
    onStart();
  }, [onStart]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.code === 'Space' || event.code === 'Enter') {
        event.preventDefault();
        handleStart();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, handleStart]);

  const displayedScatters = useCountUp(scatterCount, isOpen, 290, 420, shouldReduceMotion);
  const displayedSpins = useCountUp(spinsAwarded, isOpen, 370, 520, shouldReduceMotion);

  const copy = BONUS_COPY[bonusType] || BONUS_COPY.curse;

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="scr-bonus-intro"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.28, ease: 'easeOut' }}
          className="scr-bonus-overlay fixed inset-0 z-[80] overflow-hidden"
          onClick={handleStart}
          role="dialog"
          aria-modal="true"
          aria-label={`${copy.title}, ${spinsAwarded} free spins`}
          style={{ '--scr-tier-accent': copy.accent } as React.CSSProperties}
        >
          {/* Full-screen Night Watch Harbor with slow Ken Burns push-in */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden">
            <Image
              src="/assets/sea-raider/night-watch-background.jpg"
              alt=""
              fill
              priority
              unoptimized
              sizes="100vw"
              className="scr-ken-burns scr-bonus-bg-img object-cover object-center"
            />
          </div>

          {/* Warm Lantern-Lit Atmospheric Staging Wash */}
          <div className="scr-bonus-vignette pointer-events-none absolute inset-0" />

          {/* Sweeping Golden Lantern Sunbeams */}
          <div className="scr-bonus-beams" aria-hidden="true">
            <span className="scr-bonus-beam scr-bonus-beam--a" />
            <span className="scr-bonus-beam scr-bonus-beam--b" />
          </div>

          {/* Rising Warm Lantern Embers */}
          <div className="scr-embers" aria-hidden="true">
            {BONUS_EMBERS.map((ember, idx) => (
              <span
                key={idx}
                className="scr-ember"
                style={
                  {
                    '--scr-x': ember.x,
                    '--scr-size': `${ember.size}px`,
                    '--scr-dur': `${ember.dur}s`,
                    '--scr-delay': `${ember.delay}s`,
                    '--scr-drift': `${ember.drift}px`,
                    '--scr-alpha': ember.alpha,
                    '--scr-ember-color': ember.bright ? '#ffe6a3' : '#f0a647',
                    '--scr-ember-glow': ember.bright
                      ? 'rgba(250, 198, 96, 0.72)'
                      : 'rgba(232, 146, 52, 0.56)',
                  } as React.CSSProperties
                }
              />
            ))}
          </div>

          {/* Split Stage: Warm-Lit LivingCaptain on Port Side + Hand-Painted Charter Plaque */}
          <div className="scr-bonus-stage">
            <div className="scr-bonus-captain-wrap">
              <div className="scr-bonus-captain-rim" aria-hidden="true" />
              <motion.div
                className="scr-bonus-captain-svg h-full w-full"
                initial={
                  shouldReduceMotion
                    ? { opacity: 1 }
                    : { x: -110, opacity: 0, scale: 0.94 }
                }
                animate={{ x: 0, opacity: 1, scale: 1 }}
                transition={{
                  type: 'spring',
                  stiffness: 78,
                  damping: 17,
                  mass: 1.05,
                }}
              >
                <LivingCaptain label="Pirate captain raising his cutlass" />
              </motion.div>
              <div className="scr-bonus-captain-fade" aria-hidden="true" />
            </div>

            <div className="scr-bonus-plaque-col">
              <motion.section
                className="scr-bonus-card"
                initial={
                  shouldReduceMotion
                    ? { opacity: 1 }
                    : { opacity: 0, y: 24, scale: 0.96 }
                }
                animate={{ opacity: 1, y: 0, scale: 1 }}
                transition={{ duration: 0.44, ease: [0.16, 1, 0.3, 1] }}
                onClick={(event) => event.stopPropagation()}
              >
                {/* Warm Golden Lantern Glow Behind the Charter Plaque */}
                <div className="scr-bonus-plaque-glow" aria-hidden="true" />

                {/* Hand-Painted Ship Mahogany, Wrought-Iron & Hammered-Gold Charter Plaque */}
                <Image
                  src="/assets/sea-raider/ui/bonus-charter-plaque.png"
                  alt=""
                  fill
                  priority
                  unoptimized
                  sizes="(max-width: 767px) 95vw, 620px"
                  className="object-fill pointer-events-none select-none z-0"
                />

                <div className="scr-bonus-card__content">
                  {/* 1. Engraved Nautical Charter Header */}
                  <motion.div
                    className="scr-bonus-eyebrow-wrap"
                    initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.1, duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <span className="scr-bonus-eyebrow">
                      <span className="scr-diamond scr-diamond--sm" aria-hidden="true" />
                      <span>BONUS TRIGGERED</span>
                      <span className="scr-diamond scr-diamond--sm" aria-hidden="true" />
                    </span>
                  </motion.div>

                  {/* 2. Engraved Gold Title & Subtitle */}
                  <motion.div
                    className="scr-bonus-title-block"
                    initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 14 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.18, duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <h2 className="scr-bonus-title">{copy.title}</h2>
                    <div className="scr-bonus-sub-wrap">
                      <span className="scr-bonus-rule" aria-hidden="true" />
                      <p className="scr-bonus-subtitle">{copy.subtitle}</p>
                      <span className="scr-bonus-rule scr-bonus-rule--right" aria-hidden="true" />
                    </div>
                  </motion.div>

                  {/* 3. Twin Recessed Antique-Gold Stat Medallions */}
                  <div className="scr-bonus-stats">
                    <motion.div
                      className="scr-stat-tile"
                      initial={
                        shouldReduceMotion
                          ? { opacity: 1 }
                          : { opacity: 0, scale: 1.16, y: 12 }
                      }
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      transition={{
                        delay: 0.28,
                        type: 'spring',
                        stiffness: 260,
                        damping: 20,
                      }}
                    >
                      <div className="scr-stat-tile__head">
                        <span className="scr-stat-tile__icon">
                          <Image
                            src="/assets/sea-raider/scatter.png"
                            alt=""
                            fill
                            unoptimized
                            sizes="38px"
                            className="object-contain"
                          />
                        </span>
                        <span className="scr-stat-tile__value">{displayedScatters}</span>
                      </div>
                      <span className="scr-stat-tile__label">SCATTERS</span>
                    </motion.div>

                    <motion.div
                      className="scr-stat-tile scr-stat-tile--gold"
                      initial={
                        shouldReduceMotion
                          ? { opacity: 1 }
                          : { opacity: 0, scale: 1.16, y: 12 }
                      }
                      animate={{ opacity: 1, scale: 1, y: 0 }}
                      transition={{
                        delay: 0.36,
                        type: 'spring',
                        stiffness: 260,
                        damping: 20,
                      }}
                    >
                      <div className="scr-stat-tile__head">
                        <span className="scr-stat-tile__icon">
                          <Image
                            src="/assets/sea-raider/scene/helm-wheel.png"
                            alt=""
                            fill
                            unoptimized
                            sizes="38px"
                            className="object-contain"
                          />
                        </span>
                        <span className="scr-stat-tile__value">{displayedSpins}</span>
                      </div>
                      <span className="scr-stat-tile__label">FREE SPINS</span>
                    </motion.div>
                  </div>

                  {/* 4. Warm Engraved Multiplier Charter Note */}
                  <motion.p
                    className="scr-bonus-note"
                    initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.44, duration: 0.32, ease: 'easeOut' }}
                  >
                    <span className="scr-diamond scr-diamond--sm" aria-hidden="true" />
                    <span>Starting multiplier rolls next</span>
                    <span className="scr-diamond scr-diamond--sm" aria-hidden="true" />
                  </motion.p>

                  {/* 5. Hammered-Gold Plate CTA Button */}
                  <motion.div
                    className="scr-bonus-cta-wrap"
                    initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: 0.52, duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <motion.button
                      type="button"
                      onClick={(event) => {
                        event.stopPropagation();
                        handleStart();
                      }}
                      whileHover={shouldReduceMotion ? undefined : { y: -2, scale: 1.02 }}
                      whileTap={shouldReduceMotion ? undefined : { scale: 0.975 }}
                      transition={{ type: 'spring', stiffness: 420, damping: 24 }}
                      className="scr-cta-plate scr-bonus-cta"
                    >
                      <Image
                        src="/assets/sea-raider/ui/gold-cta-plate.png"
                        alt=""
                        fill
                        priority
                        unoptimized
                        sizes="360px"
                        className="object-fill pointer-events-none select-none z-0"
                      />
                      <span className="scr-cta-sheen z-[5]" aria-hidden="true" />
                      <span className="scr-cta-plate__label relative z-10">
                        <span>START BONUS</span>
                        <svg
                          width="15"
                          height="15"
                          viewBox="0 0 16 16"
                          fill="none"
                          aria-hidden="true"
                        >
                          <path
                            d="M3.5 8H12.5M9 4.5L12.5 8L9 11.5"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                      </span>
                    </motion.button>
                  </motion.div>
                </div>
              </motion.section>

              <motion.p
                className="scr-bonus-hint"
                initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.6, duration: 0.3, ease: 'easeOut' }}
              >
                CLICK OR PRESS SPACE
              </motion.p>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
