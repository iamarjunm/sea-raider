'use client';

import React from 'react';
import Image from 'next/image';
import { motion } from 'motion/react';
import {
  BonusType,
  WILD_SURGE_MAX_LINES,
  WILD_SURGE_WILDS_PER_LINE,
} from '../../maths/slot-engine';

interface WildSurgeMeterProps {
  bonusType: BonusType;
  wildCount: number;
  className?: string;
  orientation?: 'horizontal' | 'vertical';
}

const PIPS_PER_ROW = 5;

export default function WildSurgeMeter({
  bonusType,
  wildCount,
  className = '',
  orientation = 'horizontal',
}: WildSurgeMeterProps) {
  const threshold = WILD_SURGE_WILDS_PER_LINE[bonusType];
  const chargedRows = Math.min(
    WILD_SURGE_MAX_LINES,
    Math.floor(wildCount / threshold)
  );
  const maxWilds = threshold * WILD_SURGE_MAX_LINES;
  const isVertical = orientation === 'vertical';

  const footerCopy =
    chargedRows >= WILD_SURGE_MAX_LINES
      ? `ALL ${WILD_SURGE_MAX_LINES} WILD ROWS READY`
      : chargedRows > 0
      ? `${chargedRows} OF ${WILD_SURGE_MAX_LINES} WILD ROWS`
      : `COLLECT ${threshold} WILDS PER ROW`;

  return (
    <section
      className={`wild-surge-meter ${
        isVertical ? 'wild-surge-meter--vertical' : 'wild-surge-meter--horizontal'
      } ${chargedRows > 0 ? 'wild-surge-meter--charged' : ''} ${className}`.trim()}
      aria-label={`Wild Surge meter: ${wildCount} Wilds collected, ${chargedRows} of ${WILD_SURGE_MAX_LINES} wild rows ready`}
    >
      {/* Hammered-gold corner rivets */}
      <span className="wild-surge-meter__rivet wild-surge-meter__rivet--tl" aria-hidden="true" />
      <span className="wild-surge-meter__rivet wild-surge-meter__rivet--tr" aria-hidden="true" />
      <span className="wild-surge-meter__rivet wild-surge-meter__rivet--bl" aria-hidden="true" />
      <span className="wild-surge-meter__rivet wild-surge-meter__rivet--br" aria-hidden="true" />

      <div className="wild-surge-meter__chamber">
        {/* Header: Golden Wild Skull Emblem + Bold Title + Glowing Wild Counter */}
        <div className="wild-surge-meter__heading">
          {isVertical ? (
            <>
              <div className="wild-surge-meter__emblem" aria-hidden="true">
                <Image
                  src="/assets/sea-raider/wild.png"
                  alt=""
                  fill
                  unoptimized
                  sizes="48px"
                  className="object-contain"
                />
              </div>
              <span className="wild-surge-meter__title">WILD SURGE</span>
              <motion.div
                key={wildCount}
                initial={{ scale: 1.16 }}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 420, damping: 20 }}
                className="wild-surge-meter__count tabular-nums"
              >
                <span className="wild-surge-meter__count-value">{wildCount}</span>
                <small>WILDS</small>
              </motion.div>
            </>
          ) : (
            <>
              <div className="wild-surge-meter__brand">
                <span className="wild-surge-meter__skull" aria-hidden="true">
                  <Image
                    src="/assets/sea-raider/wild.png"
                    alt=""
                    fill
                    unoptimized
                    sizes="24px"
                    className="object-contain"
                  />
                </span>
                <span className="wild-surge-meter__title">WILD SURGE</span>
              </div>
              <motion.span
                key={wildCount}
                initial={{ scale: 1.18 }}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 420, damping: 20 }}
                className="wild-surge-meter__count tabular-nums"
              >
                <span className="wild-surge-meter__count-value">{wildCount}</span>
                <small>WILDS</small>
              </motion.span>
            </>
          )}
        </div>

        {/* 3 Chunky High-Contrast Tier Bars (ROW 1 fills bottom -> ROW 2 middle -> ROW 3 top) */}
        <div
          className="wild-surge-meter__track"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={maxWilds}
          aria-valuenow={Math.min(wildCount, maxWilds)}
        >
          {Array.from({ length: WILD_SURGE_MAX_LINES }, (_, index) => {
            const rowNumber = index + 1;
            const segmentWilds = Math.min(
              threshold,
              Math.max(0, wildCount - index * threshold)
            );
            const segmentProgress = segmentWilds / threshold;
            const isRowCharged = segmentProgress >= 1;
            const filledPips = Math.min(
              PIPS_PER_ROW,
              Math.floor(segmentProgress * PIPS_PER_ROW + 0.0001)
            );

            return (
              <div
                key={index}
                className={`wild-surge-meter__segment ${
                  isRowCharged ? 'is-charged' : segmentWilds > 0 ? 'is-filling' : ''
                }`}
              >
                {/* Bright glowing liquid progress fill */}
                <motion.span
                  className="wild-surge-meter__fill"
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: segmentProgress }}
                  transition={{ type: 'spring', stiffness: 210, damping: 24 }}
                />

                {isVertical ? (
                  <div className="wild-surge-meter__row-inner wild-surge-meter__row-inner--vertical">
                    <div className="wild-surge-meter__row-head">
                      <span className="wild-surge-meter__row-label">ROW {rowNumber}</span>
                      <span
                        className={`wild-surge-meter__row-stat tabular-nums ${
                          isRowCharged ? 'is-ready' : ''
                        }`}
                      >
                        {isRowCharged ? 'READY!' : `${segmentWilds}/${threshold}`}
                      </span>
                    </div>
                    <span className="wild-surge-meter__pips" aria-hidden="true">
                      {Array.from({ length: PIPS_PER_ROW }, (__, pipIdx) => {
                        const isPipLit = pipIdx < filledPips;
                        return (
                          <span
                            key={pipIdx}
                            className={`wild-surge-meter__pip ${
                              isPipLit ? 'is-lit' : ''
                            }`}
                          />
                        );
                      })}
                    </span>
                  </div>
                ) : (
                  <div className="wild-surge-meter__row-inner">
                    <span className="wild-surge-meter__row-label">ROW {rowNumber}</span>
                    <span
                      className={`wild-surge-meter__row-stat tabular-nums ${
                        isRowCharged ? 'is-ready' : ''
                      }`}
                    >
                      {isRowCharged ? 'READY!' : `${segmentWilds}/${threshold}`}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Clean Plain-English Footer (Zero coding shorthand) */}
        <div className="wild-surge-meter__foot">
          {isVertical ? (
            <span className={chargedRows > 0 ? 'wild-surge-meter__foot-rows' : ''}>
              {footerCopy}
            </span>
          ) : (
            <span className="wild-surge-meter__foot-rows tabular-nums">
              {chargedRows}/{WILD_SURGE_MAX_LINES} ROWS
            </span>
          )}
        </div>
      </div>

      <span className="sr-only">
        Collect {threshold} Wilds per row to unlock Wild Surge rows.
      </span>
    </section>
  );
}
