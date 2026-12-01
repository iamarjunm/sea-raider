'use client';

import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import Swashbuckler from './Swashbuckler';
import { formatMoney } from '../../lib/currency';

export interface CaptainCameoState {
  id: number;
  amount: number;
  multiple: number;
}

interface CaptainCameoProps {
  cameo: CaptainCameoState | null;
  currency: string;
  /** Sit above the big-win celebration instead of behind the console. */
  elevated?: boolean;
}

const SHOUTS = [
  'Arr! Fine plunder!',
  'Haul it aboard!',
  'Treasure, me hearties!',
  'Now that be a prize!',
  'Gold on the deck!',
];

const FLARE_SPARKS = [
  { dx: -92, dy: -66, size: 12, delay: 0.48 },
  { dx: -116, dy: 8, size: 10, delay: 0.51 },
  { dx: -74, dy: 72, size: 9, delay: 0.54 },
  { dx: 18, dy: -98, size: 11, delay: 0.5 },
  { dx: 82, dy: -56, size: 10, delay: 0.53 },
  { dx: 70, dy: 44, size: 8, delay: 0.56 },
];

/** How long the cameo stays on screen (page.tsx clears it after this). */
export const CAMEO_DURATION_MS = 3800;

/**
 * When money is won the Swashbuckler vaults up from the bottom-right corner
 * (facing left toward the reels, clear of the Get Bonus control on the left),
 * swings his cutlass with a golden-cyan slash arc, flare burst, and steel SFX,
 * presents a dark obsidian & antique-gold prize pill, then vaults smoothly back
 * off-stage to the right.
 */
export default function CaptainCameo({ cameo, currency, elevated = false }: CaptainCameoProps) {
  const reducedMotion = Boolean(useReducedMotion());
  const isBigHaul = (cameo?.multiple ?? 0) >= 10;
  const showMultChip = (cameo?.multiple ?? 0) >= 5;

  return (
    <AnimatePresence>
      {cameo && (
        <motion.div
          key={cameo.id}
          className={`captain-cameo pointer-events-none fixed bottom-0 right-0 ${elevated ? 'z-[90]' : 'z-[15]'}`}
          initial={
            reducedMotion
              ? { opacity: 0 }
              : { x: '72%', y: '34%', scaleX: 0.88, scaleY: 0.84, rotate: 16, opacity: 0 }
          }
          animate={
            reducedMotion
              ? { opacity: 1 }
              : {
                  x: ['72%', '-2.5%', '0%'],
                  y: ['34%', '-2.5%', '0%'],
                  scaleX: [0.88, 1.03, 1],
                  scaleY: [0.84, 1.035, 1],
                  rotate: [16, -2.5, 0],
                  opacity: [0, 1, 1],
                }
          }
          exit={
            reducedMotion
              ? { opacity: 0, transition: { duration: 0.25 } }
              : {
                  x: ['0%', '-4%', '82%'],
                  y: ['0%', '3%', '34%'],
                  scaleX: [1, 1.02, 0.9],
                  scaleY: [1, 0.95, 0.94],
                  rotate: [0, -3.5, 18],
                  opacity: [1, 1, 0],
                  transition: { duration: 0.48, times: [0, 0.24, 1], ease: [0.45, 0, 0.82, 0.32] },
                }
          }
          transition={
            reducedMotion
              ? { duration: 0.25 }
              : { duration: 0.52, times: [0, 0.72, 1], ease: [0.22, 1, 0.36, 1] }
          }
          aria-hidden="true"
        >
          {/* Ambient antique-gold rim aura behind the Captain */}
          <motion.div
            className="captain-cameo__aura"
            initial={{ opacity: 0, scale: 0.75 }}
            animate={{ opacity: isBigHaul ? 0.95 : 0.72, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8, transition: { duration: 0.28 } }}
            transition={{ duration: 0.5, ease: 'easeOut' }}
          />

          {/* Gold flare burst synced to his landing & cutlass slash */}
          {!reducedMotion && (
            <div className="captain-cameo__flare">
              <motion.span
                className="captain-cameo__flare-ring"
                initial={{ scale: 0.24, opacity: 0 }}
                animate={{ scale: [0.24, 1.58], opacity: [0, 0.9, 0] }}
                transition={{ delay: 0.44, duration: 0.68, times: [0, 0.25, 1], ease: [0.16, 1, 0.3, 1] }}
              />
              <motion.span
                className="captain-cameo__flare-core"
                initial={{ scale: 0.2, opacity: 0, rotate: -18 }}
                animate={{ scale: [0.2, 1.18, 0.84], opacity: [0, 0.95, 0.16], rotate: [-18, 12, 26] }}
                transition={{ delay: 0.45, duration: 0.82, times: [0, 0.32, 1], ease: [0.22, 1, 0.36, 1] }}
              />
              {FLARE_SPARKS.map((sp, idx) => (
                <motion.span
                  key={idx}
                  className="captain-cameo__flare-spark"
                  style={{ width: sp.size, height: sp.size }}
                  initial={{ x: 0, y: 0, scale: 0.2, opacity: 0, rotate: 0 }}
                  animate={{
                    x: sp.dx * (isBigHaul ? 1.18 : 1),
                    y: sp.dy * (isBigHaul ? 1.18 : 1),
                    scale: [0.2, 1.15, 0.15],
                    opacity: [0, 1, 0],
                    rotate: 90,
                  }}
                  transition={{
                    delay: sp.delay,
                    duration: 0.72,
                    times: [0, 0.35, 1],
                    ease: [0.16, 1, 0.3, 1],
                  }}
                />
              ))}
            </div>
          )}

          <Swashbuckler
            double={isBigHaul}
            delay={0.32}
            variant="cameo"
            className="captain-cameo__figure"
          />

          {/* Clean Dark Obsidian & Antique-Gold Studio Pill */}
          <motion.div
            className={`captain-cameo__shout ${isBigHaul ? 'captain-cameo__shout--big' : ''}`}
            initial={
              reducedMotion
                ? { opacity: 0 }
                : { scale: 0.62, y: 14, x: 18, opacity: 0 }
            }
            animate={
              reducedMotion
                ? { opacity: 1 }
                : { scale: 1, y: 0, x: 0, opacity: 1 }
            }
            exit={
              reducedMotion
                ? { opacity: 0, transition: { duration: 0.18 } }
                : { scale: 0.82, y: -8, x: 14, opacity: 0, transition: { duration: 0.22, ease: [0.4, 0, 1, 1] } }
            }
            transition={
              reducedMotion
                ? { duration: 0.2 }
                : { delay: 0.52, type: 'spring', stiffness: 420, damping: 24 }
            }
          >
            {!reducedMotion && (
              <motion.span
                className="captain-cameo__sheen"
                initial={{ x: '-130%', opacity: 0 }}
                animate={{ x: '240%', opacity: [0, 0.85, 0] }}
                transition={{ delay: 0.68, duration: 0.85, ease: [0.22, 1, 0.36, 1] }}
              />
            )}
            <span className="captain-cameo__kicker-row">
              <span className="captain-cameo__diamond" />
              <span className="captain-cameo__line">{SHOUTS[cameo.id % SHOUTS.length]}</span>
              <span className="captain-cameo__diamond" />
            </span>
            <span className="captain-cameo__payout-row">
              <span className="captain-cameo__amount tabular-nums">
                +{formatMoney(cameo.amount, currency)}
              </span>
              {showMultChip && (
                <span className="captain-cameo__mult tabular-nums">
                  {Math.round(cameo.multiple)}×
                </span>
              )}
            </span>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
