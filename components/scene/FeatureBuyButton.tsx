'use client';

import React from 'react';
import Image from 'next/image';
import { motion, useReducedMotion } from 'motion/react';
import { ChevronRight } from 'lucide-react';
import { toSocialText } from '../../lib/currency';
import '../../app/styles/bonus-buy.css';

interface FeatureBuyButtonProps {
  onClick: () => void;
  isSocial: boolean;
  activeModeName?: string | null;
  compact?: boolean;
}

/**
 * Modern AAA forged antique-gold & royal crimson/emerald Buy Bonus crest button.
 * Pure precision CSS/SVG metallic beveling (zero warped object-fill PNGs) with
 * generous inner safe padding so BUY BONUS and active feature names never touch
 * the frame edges or truncate with ellipsis.
 */
export default function FeatureBuyButton({
  onClick,
  isSocial,
  activeModeName,
  compact = false,
}: FeatureBuyButtonProps) {
  const shouldReduceMotion = useReducedMotion();
  const label = isSocial ? 'PLAY FEATURE' : 'BUY BONUS';
  const defaultSub = toSocialText('6 MODES', isSocial);
  const isActive = Boolean(activeModeName);
  const displaySub = activeModeName ? activeModeName.trim() : defaultSub;

  if (compact) {
    return (
      <motion.button
        type="button"
        onClick={onClick}
        title={isActive ? `${label} · ${displaySub}` : toSocialText('Buy Bonus & Feature Modes', isSocial)}
        aria-label={isActive ? `${label}: ${displaySub}` : toSocialText('Buy Bonus', isSocial)}
        whileHover={shouldReduceMotion ? undefined : { y: -1, scale: 1.02 }}
        whileTap={shouldReduceMotion ? undefined : { scale: 0.95 }}
        transition={{ type: 'spring', stiffness: 480, damping: 28 }}
        className={`bb-trigger bb-trigger--compact feature-buy-plaque feature-buy-plaque--compact ${
          isActive ? 'bb-trigger--active feature-buy-plaque--active' : ''
        }`}
      >
        <span className="bb-trigger__aura" aria-hidden="true" />
        <span className="bb-trigger__plaque feature-buy-plaque__body">
          <span className="bb-trigger__compact-chest" aria-hidden="true">
            <Image
              src="/assets/sea-raider/treasure-chest.png"
              alt=""
              fill
              unoptimized
              sizes="34px"
              className="object-contain"
            />
          </span>
          <span className="bb-trigger__compact-copy feature-buy-plaque__compact-copy">
            <span className="bb-trigger__title feature-buy-plaque__title">{label}</span>
            <span className="bb-trigger__compact-sub feature-buy-plaque__compact-sub">
              {isActive && <span className="bb-trigger__dot" aria-hidden="true" />}
              <span className="feature-buy-plaque__sub-text">{displaySub}</span>
            </span>
          </span>
          <span className="bb-trigger__sheen" aria-hidden="true" />
        </span>
      </motion.button>
    );
  }

  return (
    <motion.button
      type="button"
      onClick={onClick}
      title={isActive ? `${label} · ${displaySub}` : toSocialText('Buy Bonus & Feature Modes', isSocial)}
      aria-label={isActive ? `${label}: ${displaySub}` : toSocialText('Buy Bonus', isSocial)}
      whileHover={shouldReduceMotion ? undefined : { y: -2.5, scale: 1.03 }}
      whileTap={shouldReduceMotion ? undefined : { scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 460, damping: 26 }}
      className={`bb-trigger feature-buy-plaque ${
        isActive ? 'bb-trigger--active feature-buy-plaque--active' : ''
      }`}
    >
      <span className="bb-trigger__aura" aria-hidden="true" />

      {/* Treasure chest perched cleanly atop the sculpted crest */}
      <span className="bb-trigger__chest feature-buy-plaque__chest" aria-hidden="true">
        <Image
          src="/assets/sea-raider/treasure-chest.png"
          alt=""
          fill
          unoptimized
          sizes="104px"
          className="object-contain"
        />
      </span>

      {/* Sculpted Forged-Gold & Royal Crimson/Emerald Shield Plaque */}
      <span className="bb-trigger__plaque feature-buy-plaque__body">
        <span className="bb-trigger__stud bb-trigger__stud--tl" aria-hidden="true" />
        <span className="bb-trigger__stud bb-trigger__stud--tr" aria-hidden="true" />
        <span className="bb-trigger__stud bb-trigger__stud--bl" aria-hidden="true" />
        <span className="bb-trigger__stud bb-trigger__stud--br" aria-hidden="true" />
        <span className="bb-trigger__rim-glow" aria-hidden="true" />

        <span className="bb-trigger__title feature-buy-plaque__title">{label}</span>

        <span className="bb-trigger__chip feature-buy-plaque__chip">
          {isActive && <span className="bb-trigger__dot" aria-hidden="true" />}
          <span className="bb-trigger__chip-text feature-buy-plaque__chip-text">
            {displaySub}
          </span>
          {!isActive && (
            <ChevronRight size={10} strokeWidth={2.8} className="bb-trigger__chev shrink-0" aria-hidden="true" />
          )}
        </span>

        <span className="bb-trigger__sheen" aria-hidden="true" />
      </span>
    </motion.button>
  );
}
