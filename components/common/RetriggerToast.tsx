'use client';

import React from 'react';
import Image from 'next/image';
import { motion, AnimatePresence } from 'motion/react';

interface RetriggerToastProps {
  extraSpins: number;
}

/**
 * Compact, crisp studio scatter-retrigger alert toast shown briefly whenever
 * Scatters award extra Free Spins during an active bonus round.
 */
export default function RetriggerToast({ extraSpins }: RetriggerToastProps) {
  return (
    <AnimatePresence>
      {extraSpins > 0 && (
        <motion.div
          key={`retrigger-${extraSpins}`}
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: -14, scale: 0.92 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -10, scale: 0.95 }}
          transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
          className="pointer-events-none fixed left-1/2 top-14 sm:top-16 z-[65] -translate-x-1/2"
        >
          <div
            className="flex items-center gap-2.5 rounded-full px-4 py-1.5 sm:px-5 sm:py-2"
            style={{
              background: 'linear-gradient(180deg, rgba(16, 22, 34, 0.96) 0%, rgba(8, 12, 18, 0.98) 100%)',
              border: '1.5px solid rgba(218, 172, 84, 0.78)',
              boxShadow:
                '0 12px 32px rgba(0, 0, 0, 0.85), 0 0 22px rgba(218, 172, 84, 0.25), inset 0 1px 0 rgba(255, 245, 210, 0.25)',
            }}
          >
            <span className="relative h-6 w-6 sm:h-7 sm:w-7 shrink-0">
              <Image
                src="/assets/sea-raider/scatter.png"
                alt=""
                fill
                unoptimized
                sizes="28px"
                className="object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,0.85)]"
              />
            </span>
            <span className="text-xs sm:text-sm font-black uppercase tracking-[0.14em] text-amber-200 whitespace-nowrap tabular-nums">
              +{extraSpins} EXTRA {extraSpins === 1 ? 'SPIN' : 'SPINS'}
            </span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
