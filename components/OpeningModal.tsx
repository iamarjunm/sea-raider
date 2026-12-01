'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import { motion, useReducedMotion } from 'motion/react';
import { toSocialText } from '../lib/currency';
import { soundManager } from '../lib/audio';
import LivingCaptain from './scene/LivingCaptain';
import '../app/styles/screens.css';

interface OpeningModalProps {
  isSocial: boolean;
  onContinue: () => void;
}

interface FeatureCardConfig {
  id: string;
  cardImage: string;
  kicker: string;
  title: string;
  detail: string;
  metric: string;
  exitX: number;
  exitRotate: number;
}

const EXIT_DURATION_MS = 1050;

const FEATURE_CARDS: ReadonlyArray<FeatureCardConfig> = [
  {
    id: 'voyages',
    cardImage: '/assets/sea-raider/opening/card-paylines.png',
    kicker: 'FREE SPINS',
    title: '4 BONUS MODES',
    detail: 'Land 3–6 Scatters for Free Spins with rising win multipliers.',
    metric: '10 · 12 · 15 SPINS',
    exitX: -28,
    exitRotate: -2.5,
  },
  {
    id: 'surge',
    cardImage: '/assets/sea-raider/opening/card-max-win.png',
    kicker: 'WILD SURGE',
    title: 'WILD SURGE',
    detail: 'Collect Wilds in Free Spins to unlock guaranteed Wild rows.',
    metric: 'UP TO 3 WILD ROWS',
    exitX: 0,
    exitRotate: 0,
  },
  {
    id: 'potential',
    cardImage: '/assets/sea-raider/opening/card-bonus.png',
    kicker: 'MAX WIN',
    title: '50,000× MAX WIN',
    detail: '20 fixed paylines with up to 50,000× in Ethereal Cataclysm.',
    metric: '20 FIXED PAYLINES',
    exitX: 28,
    exitRotate: 2.5,
  },
];

const OPENING_EMBERS = [
  { x: '6%', size: 3, dur: 10.2, delay: -2.0, drift: 22, alpha: 0.65, warm: true },
  { x: '15%', size: 2.5, dur: 12.0, delay: -6.4, drift: -16, alpha: 0.45, warm: false },
  { x: '24%', size: 3.5, dur: 9.4, delay: -3.1, drift: 26, alpha: 0.72, warm: true },
  { x: '35%', size: 2, dur: 11.6, delay: -8.2, drift: -14, alpha: 0.44, warm: false },
  { x: '48%', size: 3, dur: 9.8, delay: -1.5, drift: 18, alpha: 0.56, warm: true },
  { x: '59%', size: 2.5, dur: 11.0, delay: -5.0, drift: -20, alpha: 0.46, warm: false },
  { x: '70%', size: 3.5, dur: 9.2, delay: -4.2, drift: 24, alpha: 0.68, warm: true },
  { x: '81%', size: 2.5, dur: 12.2, delay: -7.5, drift: -18, alpha: 0.48, warm: false },
  { x: '91%', size: 3, dur: 8.8, delay: -2.7, drift: -22, alpha: 0.7, warm: true },
];

export default function OpeningModal({ isSocial, onContinue }: OpeningModalProps) {
  const shouldReduceMotion = Boolean(useReducedMotion());
  const [isExiting, setIsExiting] = useState(false);
  const exitingRef = useRef(false);
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
    };
  }, []);

  const triggerContinue = useCallback(() => {
    if (exitingRef.current) return;
    exitingRef.current = true;

    soundManager.playSpinClick?.(1.14);
    soundManager.startMusic?.();

    if (shouldReduceMotion) {
      onContinue();
      return;
    }

    soundManager.playSwordSlash?.();
    setIsExiting(true);

    exitTimerRef.current = setTimeout(() => {
      onContinue();
    }, EXIT_DURATION_MS);
  }, [onContinue, shouldReduceMotion]);

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if (event.code === 'Space' || event.code === 'Enter') {
        event.preventDefault();
        triggerContinue();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [triggerContinue]);

  return (
    <motion.div
      className="scr-open-overlay fixed inset-0 z-[90] flex items-center justify-center overflow-hidden"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.35, ease: 'easeOut' }}
      onClick={triggerContinue}
      role="dialog"
      aria-modal="true"
      aria-labelledby="scr-opening-title"
    >
      {/* Night Watch Ocean Backdrop (zooms gently & dissolves smoothly on exit) */}
      <motion.div
        className="scr-open-bg-layer"
        animate={
          isExiting
            ? { opacity: 0, scale: 1.1 }
            : { opacity: 1, scale: 1 }
        }
        transition={
          isExiting
            ? { delay: 0.3, duration: 0.52, ease: [0.32, 0, 0.2, 1] }
            : { duration: 0.3 }
        }
      >
        <Image
          src="/assets/sea-raider/night-watch-background.jpg"
          alt=""
          fill
          priority
          unoptimized
          sizes="100vw"
          className="scr-ken-burns object-cover object-center"
        />
        <div className="scr-open-vignette" />

        {/* Subtle Floating Lantern & Moonlight Embers */}
        <div className="scr-embers" aria-hidden="true">
          {OPENING_EMBERS.map((ember, idx) => (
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
                  '--scr-ember-color': ember.warm ? '#f1cf82' : '#9fd8e8',
                  '--scr-ember-glow': ember.warm
                    ? 'rgba(230, 155, 69, 0.6)'
                    : 'rgba(159, 216, 232, 0.45)',
                } as React.CSSProperties
              }
            />
          ))}
        </div>
      </motion.div>

      {/* Theatrical Parting Dark-Obsidian Curtains (split open during exit to reveal live stage) */}
      {isExiting && (
        <>
          <motion.div
            className="scr-exit-shutter scr-exit-shutter--left"
            aria-hidden="true"
            initial={{ opacity: 0, x: '0%' }}
            animate={{
              opacity: [0, 0.94, 0.94, 0],
              x: ['0%', '0%', '-104%', '-106%'],
            }}
            transition={{
              duration: 0.9,
              delay: 0.14,
              times: [0, 0.28, 0.92, 1],
              ease: [0.76, 0, 0.24, 1],
            }}
          />
          <motion.div
            className="scr-exit-shutter scr-exit-shutter--right"
            aria-hidden="true"
            initial={{ opacity: 0, x: '0%' }}
            animate={{
              opacity: [0, 0.94, 0.94, 0],
              x: ['0%', '0%', '104%', '106%'],
            }}
            transition={{
              duration: 0.9,
              delay: 0.14,
              times: [0, 0.28, 0.92, 1],
              ease: [0.76, 0, 0.24, 1],
            }}
          />

          {/* Dramatic Golden-Teal Sea-Mist & Light-Curtain Wipe */}
          <motion.div
            className="scr-exit-curtain"
            aria-hidden="true"
            initial={{ x: '-135vw', opacity: 0 }}
            animate={{ x: '115vw', opacity: [0, 0.95, 0.85, 0] }}
            transition={{
              duration: 0.84,
              delay: 0.06,
              times: [0, 0.25, 0.72, 1],
              ease: [0.22, 1, 0.36, 1],
            }}
          />

          {/* Bright Cresting Flare Behind Dissolving Logo */}
          <motion.div
            className="scr-exit-flare"
            aria-hidden="true"
            initial={{ opacity: 0, scaleX: 0.3, scaleY: 0.55 }}
            animate={{
              opacity: [0, 0.95, 0],
              scaleX: [0.3, 1.32, 1.6],
              scaleY: [0.55, 1.15, 0.4],
            }}
            transition={{
              duration: 0.66,
              delay: 0.12,
              times: [0, 0.38, 1],
              ease: [0.16, 1, 0.3, 1],
            }}
          />
        </>
      )}

      {/* Subtle Desktop Port & Starboard Nautical Framing (LivingCaptain + Antique Ship Helm) */}
      <motion.div
        className="scr-open-flank scr-open-flank--left"
        aria-hidden="true"
        initial={shouldReduceMotion ? { opacity: 0.9 } : { x: -64, opacity: 0 }}
        animate={
          isExiting
            ? { x: -115, opacity: 0, scale: 0.96 }
            : { x: 0, opacity: 0.92, scale: 1 }
        }
        transition={
          isExiting
            ? { duration: 0.42, ease: [0.4, 0, 0.2, 1] }
            : { delay: 0.12, duration: 0.72, ease: [0.16, 1, 0.3, 1] }
        }
      >
        <div className="scr-open-flank__rim" />
        <div className="scr-open-flank__captain">
          <LivingCaptain />
        </div>
        <div className="scr-open-flank__fade" />
      </motion.div>

      <motion.div
        className="scr-open-flank scr-open-flank--right"
        aria-hidden="true"
        initial={shouldReduceMotion ? { opacity: 0.56 } : { x: 64, opacity: 0, rotate: -14 }}
        animate={
          isExiting
            ? { x: 96, opacity: 0, rotate: 24, scale: 0.92 }
            : { x: 0, opacity: 0.56, rotate: 0, scale: 1 }
        }
        transition={
          isExiting
            ? { duration: 0.44, ease: [0.4, 0, 0.2, 1] }
            : { delay: 0.16, duration: 0.78, ease: [0.16, 1, 0.3, 1] }
        }
      >
        <div className="scr-open-flank__wheel-glow" />
        <div className="scr-open-flank__wheel">
          <Image
            src="/assets/sea-raider/scene/helm-wheel.png"
            alt=""
            fill
            priority
            unoptimized
            sizes="360px"
            className="object-contain select-none pointer-events-none"
          />
        </div>
      </motion.div>

      {/* Subtle Studio Mark */}
      <motion.div
        className="scr-open-provider hidden md:block"
        animate={isExiting ? { opacity: 0, y: -12 } : { opacity: 0.72, y: 0 }}
        transition={{ duration: 0.28 }}
      >
        <Image
          src="/assets/aistudio/provider_logo_ee1a8c04.webp"
          alt="Ethereal Gold Studios"
          fill
          unoptimized
          sizes="140px"
          className="object-contain"
        />
      </motion.div>

      {/* Main Opening Stage */}
      <div className="scr-open-stage">
        {/* TOP: Sea Raider Logo & Subtitle */}
        <header className="scr-open-header">
          <motion.div
            className="scr-open-logo-shell"
            initial={
              shouldReduceMotion
                ? { opacity: 1 }
                : { y: -22, opacity: 0, scale: 0.88 }
            }
            animate={
              isExiting
                ? {
                    y: -14,
                    scale: 1.18,
                    opacity: [1, 1, 0],
                    filter: ['brightness(1)', 'brightness(1.45)', 'brightness(1.8)'],
                  }
                : {
                    y: 0,
                    opacity: 1,
                    scale: 1,
                    filter: 'brightness(1)',
                  }
            }
            transition={
              isExiting
                ? {
                    duration: 0.62,
                    delay: 0.08,
                    times: [0, 0.45, 1],
                    ease: [0.16, 1, 0.3, 1],
                  }
                : {
                    duration: 0.64,
                    ease: [0.16, 1, 0.3, 1],
                  }
            }
          >
            <Image
              src="/assets/aistudio/logo_37cf1416.webp"
              alt="Sea Raider"
              fill
              priority
              unoptimized
              sizes="390px"
              className="scr-open-logo-img"
            />
          </motion.div>

          <motion.div
            className="scr-open-sub-row"
            initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 8 }}
            animate={isExiting ? { opacity: 0, y: -6 } : { opacity: 1, y: 0 }}
            transition={
              isExiting
                ? { duration: 0.24, ease: 'easeIn' }
                : { delay: 0.2, duration: 0.42, ease: [0.16, 1, 0.3, 1] }
            }
          >
            <span className="scr-open-sub-rule" aria-hidden="true" />
            <p id="scr-opening-title" className="scr-open-sub">
              {toSocialText('ECHOES OF THE WARRIOR', isSocial)}
            </p>
            <span className="scr-open-sub-rule scr-open-sub-rule--right" aria-hidden="true" />
          </motion.div>
        </header>

        {/* CENTER: 3 Hand-Painted Carved Gold-Rope Feature Cards (exact 4:3 museum artwork) */}
        <section
          className="scr-open-cards"
          aria-label="Game highlights"
        >
          {FEATURE_CARDS.map((card, index) => (
            <motion.article
              key={card.id}
              className="scr-feature-card"
              initial={
                shouldReduceMotion
                  ? { opacity: 1 }
                  : { opacity: 0, y: 26, scale: 0.95 }
              }
              animate={
                isExiting
                  ? {
                      opacity: 0,
                      y: index === 1 ? 52 : 42,
                      x: card.exitX,
                      rotate: card.exitRotate,
                      scale: 0.92,
                    }
                  : {
                      opacity: 1,
                      y: 0,
                      x: 0,
                      rotate: 0,
                      scale: 1,
                    }
              }
              whileHover={
                shouldReduceMotion || isExiting ? undefined : { y: -4 }
              }
              transition={
                isExiting
                  ? {
                      delay: index * 0.035,
                      duration: 0.38,
                      ease: [0.4, 0, 0.2, 1],
                    }
                  : {
                      delay: 0.14 + index * 0.09,
                      duration: 0.46,
                      ease: [0.16, 1, 0.3, 1],
                    }
              }
            >
              {/* Hand-Painted 1000x750 (4:3) Pirate Feature Card — Upper Art 100% Unobstructed */}
              <Image
                src={card.cardImage}
                alt=""
                fill
                priority
                unoptimized
                sizes="(max-width: 767px) 86vw, 360px"
                className="scr-feature-card__art-img pointer-events-none select-none z-0"
              />

              {/* Lower Dark-Teal Slate Panel Typography (54.5%..91.5% Y) */}
              <div className="scr-feature-card__panel">
                <span className="scr-feature-card__kicker">
                  {toSocialText(card.kicker, isSocial)}
                </span>
                <h2 className="scr-feature-card__title">
                  {toSocialText(card.title, isSocial)}
                </h2>
                <p className="scr-feature-card__desc">
                  {toSocialText(card.detail, isSocial)}
                </p>
                <span className="scr-feature-card__pill">
                  <span className="scr-diamond scr-diamond--sm" aria-hidden="true" />
                  <span>{toSocialText(card.metric, isSocial)}</span>
                  <span className="scr-diamond scr-diamond--sm" aria-hidden="true" />
                </span>
              </div>
            </motion.article>
          ))}
        </section>

        {/* BOTTOM: Hammered Antique-Gold Plate CONTINUE Button */}
        <motion.div
          className="scr-open-footer"
          initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 16 }}
          animate={
            isExiting
              ? { opacity: 0, y: 24, scale: 0.94 }
              : { opacity: 1, y: 0, scale: 1 }
          }
          transition={
            isExiting
              ? { duration: 0.28, ease: [0.4, 0, 1, 1] }
              : { delay: 0.36, duration: 0.4, ease: [0.16, 1, 0.3, 1] }
          }
        >
          <motion.button
            type="button"
            disabled={isExiting}
            onClick={(event) => {
              event.stopPropagation();
              triggerContinue();
            }}
            whileHover={
              shouldReduceMotion || isExiting ? undefined : { y: -2, scale: 1.025 }
            }
            whileTap={
              shouldReduceMotion || isExiting ? undefined : { scale: 0.975 }
            }
            transition={{ type: 'spring', stiffness: 420, damping: 24 }}
            className="scr-cta-plate scr-open-cta"
          >
            <Image
              src="/assets/sea-raider/ui/gold-cta-plate.png"
              alt=""
              fill
              priority
              unoptimized
              sizes="340px"
              className="object-fill pointer-events-none select-none z-0"
            />
            <span className="scr-cta-sheen z-[5]" aria-hidden="true" />
            <span className="scr-cta-plate__label relative z-10">
              <span>{toSocialText('CONTINUE', isSocial)}</span>
              <svg
                width="16"
                height="16"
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

          <p className="scr-open-hint">
            {toSocialText('CLICK OR PRESS SPACE TO PLAY', isSocial)}
          </p>
        </motion.div>
      </div>
    </motion.div>
  );
}
