'use client';

import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Compass, Maximize2, ScrollText, X, Zap } from 'lucide-react';
import { toSocialText } from '../lib/currency';
import { MAX_RTP_PERCENT } from '../lib/slot-engine';

interface GameMenuModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenPaytable: () => void;
  turboLevel: 0 | 1 | 2;
  onToggleTurbo: () => void;
  onToggleFullscreen: () => void;
  isSocial: boolean;
}

export default function GameMenuModal({
  isOpen,
  onClose,
  onOpenPaytable,
  turboLevel,
  onToggleTurbo,
  onToggleFullscreen,
  isSocial,
}: GameMenuModalProps) {
  const turboLabel = turboLevel === 2 ? 'Ultra' : turboLevel === 1 ? 'Turbo' : 'Off';

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="captains-log"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#040a14]/80 p-2 sm:p-5 backdrop-blur-md select-none"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-labelledby="captains-log-title"
        >
          <motion.div
            initial={{ scale: 0.96, opacity: 0, y: 16 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.97, opacity: 0, y: 10, transition: { duration: 0.14 } }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className="flex w-full max-w-[460px] max-h-[calc(100dvh-16px)] flex-col overflow-hidden rounded-2xl border border-[#6e94ba]/20 bg-[#0a1524] text-[#e8f0f8] shadow-[0_24px_64px_rgba(2,8,18,0.72)]"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="flex shrink-0 items-center gap-3 border-b border-[#6e94ba]/15 bg-[#08111e] px-3.5 py-2.5 sm:px-5 sm:py-3.5">
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#6e94ba]/20 bg-[#0f1f33] text-[#d6b46c]"
                aria-hidden="true"
              >
                <Compass size={18} strokeWidth={2.1} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[9px] sm:text-[10px] font-semibold uppercase tracking-[0.18em] text-[#7f9bb8]">
                  SEA RAIDER
                </p>
                <h2
                  id="captains-log-title"
                  className="truncate text-sm sm:text-base font-semibold tracking-wide text-[#eef4fb]"
                >
                  Game Settings
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close game settings"
                className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[#6e94ba]/20 bg-[#0f1f33] text-[#9db6d0] transition-colors hover:border-[#8bb3d9]/35 hover:bg-[#152942] hover:text-[#eef4fb]"
              >
                <X size={17} strokeWidth={2.4} />
              </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4 space-y-3 custom-scrollbar">
              <ul className="flex flex-col gap-2">
                <li className="flex items-center gap-3 rounded-xl border border-[#6e94ba]/15 bg-[#0f1f33] px-3 py-2.5 transition-colors hover:border-[#8bb3d9]/30 hover:bg-[#152942]">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#6e94ba]/15 bg-[#091422] text-[#94bee6]">
                    <Zap size={16} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs sm:text-[13px] font-semibold text-[#eef4fb]">
                      Turbo Spins
                    </div>
                    <div className="text-[11px] leading-snug text-[#7f9bb8]">
                      Switch between Off, Turbo, and Ultra
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleTurbo}
                    className={`shrink-0 cursor-pointer rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                      turboLevel > 0
                        ? 'border-[#6093c8]/50 bg-[#29507a] text-[#eef4fb] hover:bg-[#325e8f]'
                        : 'border-[#6e94ba]/20 bg-[#091422] text-[#b4cbe0] hover:border-[#8bb3d9]/35 hover:bg-[#14273e] hover:text-[#eef4fb]'
                    }`}
                    aria-label={`Turbo: ${turboLabel}. Change speed`}
                  >
                    {turboLabel}
                  </button>
                </li>

                <li className="flex items-center gap-3 rounded-xl border border-[#6e94ba]/15 bg-[#0f1f33] px-3 py-2.5 transition-colors hover:border-[#8bb3d9]/30 hover:bg-[#152942]">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#6e94ba]/15 bg-[#091422] text-[#94bee6]">
                    <Maximize2 size={16} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs sm:text-[13px] font-semibold text-[#eef4fb]">
                      Full Screen
                    </div>
                    <div className="text-[11px] leading-snug text-[#7f9bb8]">
                      Expand game to fill your display
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onToggleFullscreen}
                    className="shrink-0 cursor-pointer rounded-lg border border-[#6e94ba]/20 bg-[#091422] px-3 py-1.5 text-xs font-semibold text-[#b4cbe0] transition-colors hover:border-[#8bb3d9]/35 hover:bg-[#14273e] hover:text-[#eef4fb]"
                  >
                    Toggle
                  </button>
                </li>

                <li className="flex items-center gap-3 rounded-xl border border-[#6e94ba]/15 bg-[#0f1f33] px-3 py-2.5 transition-colors hover:border-[#8bb3d9]/30 hover:bg-[#152942]">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#6e94ba]/15 bg-[#091422] text-[#d6b46c]">
                    <ScrollText size={16} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs sm:text-[13px] font-semibold text-[#eef4fb]">
                      {toSocialText('Paytable & Rules', isSocial)}
                    </div>
                    <div className="text-[11px] leading-snug text-[#7f9bb8]">
                      Symbols, paylines &amp; bonus rules
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPaytable();
                    }}
                    className="shrink-0 cursor-pointer rounded-lg border border-[#84add6]/35 bg-[#1d3a5c] px-3 py-1.5 text-xs font-semibold text-[#f2f7fc] transition-colors hover:bg-[#264b75]"
                  >
                    Open
                  </button>
                </li>
              </ul>

              <div className="grid grid-cols-3 gap-2 rounded-xl border border-[#6e94ba]/15 bg-[#08111e] px-3 py-2.5">
                <div className="min-w-0">
                  <span className="block truncate text-[9px] font-semibold uppercase tracking-[0.14em] text-[#7f9bb8]">
                    THEORETICAL RTP
                  </span>
                  <strong className="mt-0.5 block truncate text-xs sm:text-[13px] font-semibold text-[#eef4fb] tabular-nums">
                    {MAX_RTP_PERCENT.toFixed(2)}%
                  </strong>
                </div>
                <div className="min-w-0 text-center">
                  <span className="block truncate text-[9px] font-semibold uppercase tracking-[0.14em] text-[#7f9bb8]">
                    VOLATILITY
                  </span>
                  <strong className="mt-0.5 block truncate text-xs sm:text-[13px] font-semibold text-[#c5d7ea]">
                    Very High
                  </strong>
                </div>
                <div className="min-w-0 text-right">
                  <span className="block truncate text-[9px] font-semibold uppercase tracking-[0.14em] text-[#7f9bb8]">
                    MAX WIN
                  </span>
                  <strong className="mt-0.5 block truncate text-xs sm:text-[13px] font-semibold text-[#d6b46c] tabular-nums">
                    50,000×
                  </strong>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
