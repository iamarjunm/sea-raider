'use client';

import React from 'react';
import Image from 'next/image';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';

interface MultiplierBannerProps {
  multiplier: number;
  label?: string;
  isBonusActive?: boolean;
  rollId?: number;
  rollCue?: 'start' | 'rise' | 'hold' | null;
}

export default function MultiplierBanner({
  multiplier,
  label = 'WIN MULTIPLIER',
  isBonusActive = false,
  rollId = 0,
  rollCue = null,
}: MultiplierBannerProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const isSurge = multiplier > 1;
  const isRising = rollCue === 'rise' && multiplier > 1;
  const escalationKey = `${isBonusActive ? rollId : 0}-${multiplier}`;
  const formattedMultiplier = new Intl.NumberFormat('en-US', {
    maximumSignificantDigits: 5,
  }).format(multiplier);

  return (
    <div
      className={`game-multiplier-banner relative select-none ${
        isSurge ? 'game-multiplier-banner--surge' : ''
      } ${isBonusActive ? 'game-multiplier-banner--bonus' : ''}`}
    >
      {/* Carved Pirate Brass, Rope & Mahogany Banner Asset */}
      <Image
        src="/assets/sea-raider/ui/multiplier-banner-frame.png"
        alt=""
        fill
        priority
        unoptimized
        sizes="(max-width: 640px) 160px, 240px"
        className="object-contain pointer-events-none select-none"
        aria-hidden="true"
      />

      {/* Centered Engraved Readout seated inside the dark timber inner plank */}
      <div className="game-multiplier-banner__inner absolute inset-x-[24%] top-[25%] bottom-[24%] z-[2] flex flex-col items-center justify-center text-center">
        <span className="game-multiplier-banner__label">{label}</span>

        <div className="game-multiplier-banner__value-wrap relative w-full flex items-center justify-center overflow-hidden">
          <AnimatePresence mode="popLayout">
            <motion.div
              key={escalationKey}
              initial={reducedMotion ? { opacity: 0 } : { y: '-90%', opacity: 0 }}
              animate={
                reducedMotion
                  ? { opacity: 1 }
                  : {
                      y: '0%',
                      opacity: 1,
                      scale: isRising ? [0.88, 1.16, 1] : rollCue === 'rise' ? [0.92, 1.12, 1] : 1,
                    }
              }
              exit={reducedMotion ? { opacity: 0 } : { y: '90%', opacity: 0 }}
              transition={{ duration: isRising ? 0.46 : 0.42, ease: [0.22, 1, 0.36, 1] }}
              className="relative flex items-center justify-center"
              title={`${multiplier}×`}
              aria-label={`${isBonusActive ? 'Bonus multiplier' : 'Game multiplier'} ${multiplier} times`}
            >
              <span
                className={`game-multiplier-banner__value tabular-nums ${
                  isSurge ? 'is-surge' : ''
                }`}
              >
                {formattedMultiplier}×
              </span>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      {/* Restrained golden burst pulse ring + metallic sheen sweep across the dark timber plank on multiplier rise */}
      <div
        className="pointer-events-none absolute inset-x-[23.5%] top-[24.5%] bottom-[23.5%] z-[1] overflow-hidden rounded-[6px]"
        aria-hidden="true"
      >
        <AnimatePresence>
          {isRising && !reducedMotion && (
            <React.Fragment key={`rise-fx-${escalationKey}`}>
              {/* Soft warm antique-gold radial bloom behind the rolling readout */}
              <motion.span
                initial={{ opacity: 0, scale: 0.55 }}
                animate={{ opacity: [0, 0.78, 0], scale: [0.55, 1.25, 1.45] }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.72, ease: [0.16, 1, 0.3, 1] }}
                className="pointer-events-none absolute inset-0"
                style={{
                  background:
                    'radial-gradient(ellipse 68% 72% at 50% 58%, rgba(255, 224, 136, 0.34) 0%, rgba(217, 152, 42, 0.14) 48%, rgba(160, 98, 22, 0) 76%)',
                }}
              />

              {/* Primary luminous antique-gold expanding burst pulse ring */}
              <motion.span
                initial={{ opacity: 0, scale: 0.42 }}
                animate={{ opacity: [0, 0.72, 0], scale: [0.42, 1.42, 1.85] }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.74, ease: [0.16, 1, 0.3, 1] }}
                className="pointer-events-none absolute left-1/2 top-[56%] h-[74%] w-[44%] -translate-x-1/2 -translate-y-1/2 rounded-full"
                style={{
                  border: '1.5px solid rgba(247, 214, 126, 0.75)',
                  boxShadow:
                    '0 0 10px rgba(235, 178, 62, 0.36), inset 0 0 8px rgba(255, 232, 160, 0.25)',
                }}
              />

              {/* Secondary fine brass echo ring */}
              <motion.span
                initial={{ opacity: 0, scale: 0.56 }}
                animate={{ opacity: [0, 0.42, 0], scale: [0.56, 1.65, 2.05] }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.84, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
                className="pointer-events-none absolute left-1/2 top-[56%] h-[70%] w-[40%] -translate-x-1/2 -translate-y-1/2 rounded-full"
                style={{
                  border: '1px solid rgba(253, 230, 156, 0.48)',
                }}
              />

              {/* Sleek diagonal metallic gold sheen sweeping cleanly across the timber plank */}
              <motion.span
                initial={{ x: '-130%', opacity: 0 }}
                animate={{ x: '135%', opacity: [0, 0.95, 0.85, 0] }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.68, ease: [0.22, 1, 0.36, 1] }}
                className="pointer-events-none absolute inset-y-[-18%] left-0 w-[68%]"
                style={{
                  background:
                    'linear-gradient(108deg, rgba(255, 232, 166, 0) 0%, rgba(255, 232, 166, 0.08) 30%, rgba(255, 245, 212, 0.32) 48%, rgba(236, 182, 72, 0.16) 60%, rgba(236, 182, 72, 0) 78%)',
                }}
              />

              {/* Subtle warm gilded inset bevel catch-light along the timber recess */}
              <motion.span
                initial={{ opacity: 0 }}
                animate={{ opacity: [0, 0.72, 0] }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.7, ease: 'easeOut' }}
                className="pointer-events-none absolute inset-0 rounded-[6px]"
                style={{
                  boxShadow:
                    'inset 0 0 11px rgba(245, 198, 86, 0.34), inset 0 1px 0 rgba(255, 236, 178, 0.28)',
                }}
              />
            </React.Fragment>
          )}
        </AnimatePresence>
      </div>

      {/* Bonus Roll Status Micro-Plate docked cleanly at the lower brass medallion */}
      <div className="game-multiplier-banner__cue-slot absolute left-1/2 -bottom-[4%] -translate-x-1/2 z-[3] pointer-events-none">
        <AnimatePresence mode="wait">
          {isBonusActive && rollCue && (
            <motion.span
              key={`${rollId}-${rollCue}`}
              initial={{ opacity: 0, y: -3 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 3 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className={`game-multiplier-banner__cue game-multiplier-banner__cue--${rollCue}`}
            >
              {rollCue === 'rise'
                ? '▲ RISING'
                : rollCue === 'hold'
                ? '◆ LOCKED'
                : '★ START'}
            </motion.span>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
