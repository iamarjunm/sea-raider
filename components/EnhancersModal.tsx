'use client';

import React, { useEffect, useState } from 'react';
import Image from 'next/image';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { PlayMode, MODE_CONFIGS } from '../lib/slot-engine';
import { formatMoney, toSocialText } from '../lib/currency';
import { Check, Flame, Sparkles, X } from 'lucide-react';
import '../app/styles/bonus-buy.css';

interface EnhancersModalProps {
  isOpen: boolean;
  onClose: () => void;
  activeMode: PlayMode;
  onSelectMode: (mode: PlayMode) => void;
  betLevel: number;
  currency: string;
  isSocial: boolean;
}

type FeatureTier = 'emerald' | 'violet' | 'crimson' | 'gold' | 'amber' | 'ethereal';

interface StatPill {
  label: string;
  value: string;
  highlight?: boolean;
}

interface FeatureCardDef {
  mode: PlayMode;
  title: string;
  tier: FeatureTier;
  tag: string;
  multiplierBadge: string;
  summary: string;
  bannerSrc: string;
  bannerAlt: string;
  stats: StatPill[];
  ctaVerb: 'ACTIVATE' | 'BUY';
}

const FEATURE_CARDS: FeatureCardDef[] = [
  {
    mode: 'bonus_chance',
    title: 'BONUS CHANCE',
    tier: 'emerald',
    tag: 'BONUS BOOST',
    multiplierBadge: '5×',
    summary: 'Higher bonus frequency on every spin',
    bannerSrc: '/assets/sea-raider/ui/feature-bonus-chance.jpg',
    bannerAlt: 'Golden compass on pirate treasure map',
    stats: [
      { label: '3 SCAT', value: '96%' },
      { label: '4 SCAT', value: '3.5%' },
      { label: '5 SCAT', value: '0.5%', highlight: true },
    ],
    ctaVerb: 'ACTIVATE',
  },
  {
    mode: 'super_bonus',
    title: 'SUPER BONUS',
    tier: 'violet',
    tag: 'SUPER BOOST',
    multiplierBadge: '7×',
    summary: 'Elevated odds for 4 & 5 Scatter bonuses',
    bannerSrc: '/assets/sea-raider/ui/feature-super-bonus.jpg',
    bannerAlt: 'Ghost galleon sailing through purple storm lightning',
    stats: [
      { label: '3 SCAT', value: '55%' },
      { label: '4 SCAT', value: '40%', highlight: true },
      { label: '5 SCAT', value: '5%', highlight: true },
    ],
    ctaVerb: 'ACTIVATE',
  },
  {
    mode: 'pirates_chance',
    title: "PIRATES' CHANCE",
    tier: 'crimson',
    tag: 'LEGEND HUNT',
    multiplierBadge: '25×',
    summary: 'Massive 60% odds for 5-Scatter Legend',
    bannerSrc: '/assets/sea-raider/ui/feature-pirates-chance.jpg',
    bannerAlt: 'Captain Sea Raider raising his cutlass on moonlit deck',
    stats: [
      { label: '3 SCAT', value: '~15%' },
      { label: '4 SCAT', value: '~25%' },
      { label: '5 SCAT', value: '~60%', highlight: true },
    ],
    ctaVerb: 'ACTIVATE',
  },
  {
    mode: 'feature_spin',
    title: 'FEATURE SPIN',
    tier: 'gold',
    tag: 'INSTANT FEATURE',
    multiplierBadge: '10×',
    summary: 'Guaranteed Wild Surge with multiplier',
    bannerSrc: '/assets/sea-raider/ui/feature-spin.jpg',
    bannerAlt: 'Crowned golden skull medallion erupting with lightning',
    stats: [
      { label: 'WILD SURGE', value: '100%', highlight: true },
      { label: 'MULTIPLIER', value: 'UP TO 10×', highlight: true },
    ],
    ctaVerb: 'BUY',
  },
  {
    mode: 'unknown_bonus',
    title: 'UNKNOWN BONUS',
    tier: 'amber',
    tag: 'MYSTERY BONUS',
    multiplierBadge: '250×',
    summary: 'Instant Bonus · Chance at 50,000× Ethereal',
    bannerSrc: '/assets/sea-raider/ui/feature-unknown-bonus.jpg',
    bannerAlt: 'Pirate treasure chest bursting with golden amber light',
    stats: [
      { label: '3–4 SCAT', value: '88.9%' },
      { label: '5 SCAT', value: '11.0%', highlight: true },
      { label: 'ETHEREAL', value: '0.1%', highlight: true },
    ],
    ctaVerb: 'BUY',
  },
  {
    mode: 'unknown_extreme',
    title: 'UNKNOWN EXTREME',
    tier: 'ethereal',
    tag: 'EXTREME HUNT',
    multiplierBadge: '500×',
    summary: 'High-stakes hunt for Legend & Ethereal',
    bannerSrc: '/assets/sea-raider/ui/feature-unknown-extreme.jpg',
    bannerAlt: 'Phantom flagship over bioluminescent cyan-gold maelstrom',
    stats: [
      { label: '5 SCAT', value: '13%', highlight: true },
      { label: 'ETHEREAL', value: '2%', highlight: true },
      { label: 'NO BONUS', value: '85%' },
    ],
    ctaVerb: 'BUY',
  },
];

export default function EnhancersModal({
  isOpen,
  onClose,
  activeMode,
  onSelectMode,
  betLevel,
  currency,
  isSocial,
}: EnhancersModalProps) {
  const [confirmBuyMode, setConfirmBuyMode] = useState<PlayMode | null>(null);
  const shouldReduceMotion = useReducedMotion();

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        if (confirmBuyMode) {
          setConfirmBuyMode(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, confirmBuyMode, onClose]);

  if (!isOpen) return null;

  const handleCardSelect = (mode: PlayMode) => {
    const config = MODE_CONFIGS[mode];
    if (activeMode === mode) {
      onSelectMode('base');
      onClose();
      return;
    }
    if (config.costMultiplier > 2) {
      setConfirmBuyMode(mode);
    } else {
      onSelectMode(mode);
      onClose();
    }
  };

  const handleConfirmPurchase = () => {
    if (!confirmBuyMode) return;
    onSelectMode(confirmBuyMode);
    setConfirmBuyMode(null);
    onClose();
  };

  const confirmCard = confirmBuyMode
    ? FEATURE_CARDS.find((card) => card.mode === confirmBuyMode) ?? null
    : null;
  const confirmConfig = confirmBuyMode ? MODE_CONFIGS[confirmBuyMode] : null;
  const confirmCost = confirmConfig ? betLevel * confirmConfig.costMultiplier : 0;

  return (
    <div
      className="bb-overlay fixed inset-0 z-50 flex flex-col select-none overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label={toSocialText('Feature Buy', isSocial)}
    >
      {/* Atmospheric Night-Watch Backdrop */}
      <div className="bb-overlay__stage" aria-hidden="true">
        <Image
          src="/assets/sea-raider/night-watch-background.jpg"
          alt=""
          fill
          unoptimized
          sizes="100vw"
          className="bb-overlay__bg-img object-cover pointer-events-none select-none"
        />
        <div className="bb-overlay__vignette" />
      </div>

      <div className="bb-shell relative z-10 flex flex-1 min-h-0 flex-col">
        {/* Top Header Bar */}
        <header className="bb-header shrink-0">
          <div className="bb-bet-pill">
            <span className="bb-bet-pill__label">{toSocialText('BASE BET', isSocial)}</span>
            <strong className="bb-bet-pill__val">{formatMoney(betLevel, currency)}</strong>
          </div>

          <motion.div
            className="bb-title-block"
            initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="bb-title-row">
              <span className="bb-title-ornament bb-title-ornament--left" aria-hidden="true" />
              <h1 className="bb-title">{toSocialText('BUY BONUS', isSocial)}</h1>
              <span className="bb-title-ornament bb-title-ornament--right" aria-hidden="true" />
            </div>
          </motion.div>

          <button
            type="button"
            onClick={onClose}
            aria-label={toSocialText('Close Feature Buy', isSocial)}
            className="bb-close shrink-0"
          >
            <X size={18} strokeWidth={2.5} />
          </button>
        </header>

        {/* 6-Card Painterly Pirate Feature Grid */}
        <div className="bb-grid-scroll custom-scrollbar flex flex-1 min-h-0 w-full flex-col overflow-y-auto overflow-x-hidden">
          <div className="bb-grid">
            {FEATURE_CARDS.map((card, idx) => {
              const config = MODE_CONFIGS[card.mode];
              const isCardActive = activeMode === card.mode;
              const cost = betLevel * config.costMultiplier;
              const ctaText = toSocialText(card.ctaVerb, isSocial);

              return (
                <motion.article
                  key={card.mode}
                  data-mode={card.mode}
                  data-tier={card.tier}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isCardActive}
                  title={
                    isCardActive
                      ? `${toSocialText(card.title, isSocial)} — Turn off`
                      : `${ctaText} ${toSocialText(card.title, isSocial)}`
                  }
                  initial={
                    shouldReduceMotion
                      ? { opacity: 1 }
                      : { opacity: 0, y: 12, scale: 0.98 }
                  }
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  whileHover={shouldReduceMotion ? undefined : { y: -3 }}
                  whileTap={shouldReduceMotion ? undefined : { scale: 0.985 }}
                  transition={{
                    duration: 0.22,
                    delay: shouldReduceMotion ? 0 : idx * 0.03,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  onClick={() => handleCardSelect(card.mode)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleCardSelect(card.mode);
                    }
                  }}
                  className={`bb-card bb-card--${card.tier} ${isCardActive ? 'bb-card--active' : ''}`}
                >
                  {/* Carved Brass Corner Studs */}
                  <span className="bb-card__rivet bb-card__rivet--tl" aria-hidden="true" />
                  <span className="bb-card__rivet bb-card__rivet--tr" aria-hidden="true" />
                  <span className="bb-card__rivet bb-card__rivet--bl" aria-hidden="true" />
                  <span className="bb-card__rivet bb-card__rivet--br" aria-hidden="true" />

                  {/* Full-Bleed Painterly Pirate Hero Scene */}
                  <div className="bb-card__hero">
                    <Image
                      src={card.bannerSrc}
                      alt={card.bannerAlt}
                      fill
                      unoptimized
                      sizes="(max-width: 600px) 92vw, (max-width: 1024px) 46vw, 380px"
                      className="bb-card__hero-img"
                    />
                    <div className="bb-card__hero-scrim" aria-hidden="true" />

                    {/* Top Floating Tag + Gold Multiplier Seal */}
                    <div className="bb-card__hero-top">
                      {isCardActive ? (
                        <span className="bb-card__status-chip">
                          <span className="bb-card__status-dot" aria-hidden="true" />
                          ACTIVE
                        </span>
                      ) : (
                        <span className="bb-card__tier-chip">
                          {card.tier === 'ethereal' && (
                            <Sparkles size={10} strokeWidth={2.5} aria-hidden="true" />
                          )}
                          {card.tier === 'crimson' && (
                            <Flame size={10} strokeWidth={2.5} aria-hidden="true" />
                          )}
                          <span>{toSocialText(card.tag, isSocial)}</span>
                        </span>
                      )}

                      <span
                        className="bb-card__mult"
                        aria-label={`${config.costMultiplier} times ${toSocialText('base bet', isSocial)}`}
                      >
                        {card.multiplierBadge}
                      </span>
                    </div>

                    {/* Engraved Pirate-Gold Title Seated on Artwork Horizon */}
                    <div className="bb-card__hero-bottom">
                      <h2 className="bb-card__title">{toSocialText(card.title, isSocial)}</h2>
                    </div>
                  </div>

                  {/* Lower Smoked-Mahogany Deck: Summary + Crisp Odds Tiles + Price/CTA */}
                  <div className="bb-card__body">
                    <p className="bb-card__summary">{toSocialText(card.summary, isSocial)}</p>

                    <div
                      className="bb-card__stats"
                      style={{
                        gridTemplateColumns: `repeat(${card.stats.length}, minmax(0, 1fr))`,
                      }}
                    >
                      {card.stats.map((stat) => (
                        <div
                          key={stat.label}
                          className={`bb-card__stat ${stat.highlight ? 'bb-card__stat--hi' : ''}`}
                        >
                          <span className="bb-card__stat-label">
                            {toSocialText(stat.label, isSocial)}
                          </span>
                          <strong className="bb-card__stat-val">{stat.value}</strong>
                        </div>
                      ))}
                    </div>

                    <div className="bb-card__dock">
                      <div className="bb-card__price-col">
                        <span className="bb-card__price-label">
                          {toSocialText('COST', isSocial)}
                        </span>
                        <span className="bb-card__price">{formatMoney(cost, currency)}</span>
                      </div>

                      {isCardActive ? (
                        <span className="bb-card__cta bb-card__cta--active">
                          <Check size={14} strokeWidth={2.8} aria-hidden="true" />
                          <span>TURN OFF</span>
                        </span>
                      ) : (
                        <span className={`bb-card__cta bb-card__cta--${card.tier}`}>
                          <span className="bb-card__cta-sheen" aria-hidden="true" />
                          <span className="relative z-10">{ctaText}</span>
                        </span>
                      )}
                    </div>
                  </div>
                </motion.article>
              );
            })}
          </div>
        </div>
      </div>

      {/* Cohesive Carved-Gold Confirmation Dialog */}
      <AnimatePresence>
        {confirmBuyMode && confirmConfig && confirmCard && (
          <motion.div
            className="bb-confirm-backdrop fixed inset-0 z-60 flex items-center justify-center p-3"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setConfirmBuyMode(null)}
            role="dialog"
            aria-modal="true"
            aria-labelledby="bb-confirm-heading"
          >
            <motion.div
              data-tier={confirmCard.tier}
              className={`bb-confirm-dialog bb-confirm-dialog--${confirmCard.tier}`}
              initial={shouldReduceMotion ? { opacity: 0 } : { scale: 0.94, y: 12, opacity: 0 }}
              animate={{ scale: 1, y: 0, opacity: 1 }}
              exit={shouldReduceMotion ? { opacity: 0 } : { scale: 0.96, y: 8, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 460, damping: 34 }}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Hero Painting Banner */}
              <div className="bb-confirm-hero">
                <Image
                  src={confirmCard.bannerSrc}
                  alt={confirmCard.bannerAlt}
                  fill
                  unoptimized
                  sizes="420px"
                  className="bb-confirm-hero__img"
                />
                <div className="bb-confirm-hero__scrim" aria-hidden="true" />
                <span className="bb-confirm-hero__tag">
                  {toSocialText(confirmCard.tag, isSocial)}
                </span>
                <span className="bb-confirm-hero__mult">{confirmCard.multiplierBadge}</span>
                <h3 id="bb-confirm-heading" className="bb-confirm-title">
                  {toSocialText(confirmCard.title, isSocial)}
                </h3>
              </div>

              <div className="bb-confirm-body">
                <p className="bb-confirm-desc">
                  {toSocialText(confirmCard.summary, isSocial)}
                </p>

                <div
                  className="bb-card__stats bb-confirm-stats"
                  style={{
                    gridTemplateColumns: `repeat(${confirmCard.stats.length}, minmax(0, 1fr))`,
                  }}
                >
                  {confirmCard.stats.map((stat) => (
                    <div
                      key={stat.label}
                      className={`bb-card__stat ${stat.highlight ? 'bb-card__stat--hi' : ''}`}
                    >
                      <span className="bb-card__stat-label">
                        {toSocialText(stat.label, isSocial)}
                      </span>
                      <strong className="bb-card__stat-val">{stat.value}</strong>
                    </div>
                  ))}
                </div>

                <div className="bb-confirm-price-box">
                  <span className="bb-confirm-price-sub">
                    {confirmConfig.costMultiplier}× {toSocialText('BASE BET', isSocial)}
                  </span>
                  <span className="bb-confirm-price">{formatMoney(confirmCost, currency)}</span>
                </div>

                <div className="bb-confirm-actions">
                  <button
                    type="button"
                    onClick={() => setConfirmBuyMode(null)}
                    className="bb-confirm-btn bb-confirm-btn--ghost"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmPurchase}
                    className="bb-confirm-btn bb-confirm-btn--primary"
                  >
                    {toSocialText(confirmCard.ctaVerb === 'BUY' ? 'Buy Now' : 'Activate', isSocial)}
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
