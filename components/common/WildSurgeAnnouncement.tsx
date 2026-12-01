'use client';

import React from 'react';
import Image from 'next/image';
import { motion, useReducedMotion } from 'motion/react';
import '../../app/styles/screens.css';

interface WildSurgeAnnouncementProps {
  wildCount: number;
  linesAwarded: number;
}

export default function WildSurgeAnnouncement({
  wildCount,
  linesAwarded,
}: WildSurgeAnnouncementProps) {
  const shouldReduceMotion = Boolean(useReducedMotion());

  return (
    <motion.div
      className="scr-surge-overlay fixed inset-0 z-[85] flex items-center justify-center overflow-hidden px-4 py-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      role="status"
      aria-live="assertive"
      aria-label={`Wild Surge Activated: ${wildCount} Wilds, ${linesAwarded} guaranteed winning ${linesAwarded === 1 ? 'line' : 'lines'}`}
    >
      {/* Warm Lantern-Lit Atmospheric Backdrop */}
      <div className="scr-surge-backdrop pointer-events-none absolute inset-0" />

      {/* Expanding Treasure-Gold Shockwave Rings & Warm Horizon Flare */}
      {!shouldReduceMotion && (
        <>
          <span className="scr-surge-shockwave" aria-hidden="true" />
          <span className="scr-surge-shockwave scr-surge-shockwave--gold" aria-hidden="true" />
          <motion.span
            className="scr-surge-flare-beam"
            aria-hidden="true"
            initial={{ scaleX: 0.08, opacity: 0.92 }}
            animate={{ scaleX: [0.08, 1.12, 1], opacity: [0.92, 0.68, 0.22] }}
            transition={{ duration: 0.52, ease: [0.16, 1, 0.3, 1] }}
          />
        </>
      )}

      {/* Wild Crest Stage: Crowning Wild Emblem + Hand-Painted Mahogany & Gold Banner Crest */}
      <div className="scr-surge-stage relative z-10">
        {/* Crowning Wild Symbol Medallion */}
        <motion.div
          className="scr-surge-emblem-wrap"
          initial={shouldReduceMotion ? { opacity: 1 } : { scale: 0.42, rotate: -10, opacity: 0 }}
          animate={
            shouldReduceMotion
              ? { opacity: 1 }
              : { scale: [0.42, 1.16, 1], rotate: [-10, 3, 0], opacity: 1 }
          }
          transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
        >
          <span className="scr-surge-emblem-halo" aria-hidden="true" />
          <div className="scr-surge-emblem">
            <Image
              src="/assets/sea-raider/wild.png"
              alt=""
              fill
              priority
              unoptimized
              sizes="112px"
              className="object-contain"
            />
          </div>
        </motion.div>

        {/* Forged Mahogany & Hammered-Gold Banner Crest */}
        <motion.section
          className="scr-surge-banner"
          initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, scale: 0.88, y: 14 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.32, ease: [0.16, 1, 0.3, 1] }}
        >
          <div className="scr-surge-crest-glow" aria-hidden="true" />

          <Image
            src="/assets/sea-raider/ui/win-banner-crest.png"
            alt=""
            fill
            priority
            unoptimized
            sizes="(max-width: 767px) 94vw, 640px"
            className="object-fill pointer-events-none select-none z-0"
          />

          <div className="scr-surge-banner__content relative z-10">
            <motion.p
              className="scr-surge-kicker"
              initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.08, duration: 0.24 }}
            >
              <span className="scr-diamond scr-diamond--sm" aria-hidden="true" />
              <span>BONUS FINALE</span>
              <span className="scr-diamond scr-diamond--sm" aria-hidden="true" />
            </motion.p>

            <motion.h2
              className="scr-surge-title"
              initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 10, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ delay: 0.12, duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            >
              WILD SURGE ACTIVATED
            </motion.h2>

            {/* Recessed Mahogany & Gold Stat Strip */}
            <motion.div
              className="scr-surge-strip"
              initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.18, duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            >
              <div className="scr-surge-metric">
                <span className="scr-surge-metric__num">{wildCount}</span>
                <span className="scr-surge-metric__text">
                  {wildCount === 1 ? 'Wild' : 'Wilds'}
                </span>
              </div>

              <svg
                className="scr-surge-arrow"
                width="18"
                height="14"
                viewBox="0 0 18 14"
                fill="none"
                aria-hidden="true"
              >
                <path
                  d="M1 7H16M11 2L16 7L11 12"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>

              <div className="scr-surge-metric">
                <span className="scr-surge-metric__num scr-surge-metric__num--highlight">
                  {linesAwarded}
                </span>
                <span className="scr-surge-metric__text">
                  Guaranteed Winning {linesAwarded === 1 ? 'Line' : 'Lines'}
                </span>
              </div>
            </motion.div>
          </div>
        </motion.section>

        <p className="scr-surge-foot">SURGE SPIN INCOMING</p>
      </div>
    </motion.div>
  );
}
