'use client';

import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Compass, Gauge, Play, Repeat, ShieldAlert, Sparkles, Trophy, X } from 'lucide-react';
import { BonusType, MODE_CONFIGS, PlayMode } from '../../lib/slot-engine';
import { formatMoney, toSocialText } from '../../lib/currency';

export type SpinSpeed = 0.5 | 1 | 2 | 4;

interface AutoplayModalProps {
  isOpen: boolean;
  onClose: () => void;
  onStartAuto: (options: { spins: number; stopOnWin: boolean; stopOnFeature: boolean }) => void;
  onStartSimulation: (options: { spins: number; stopOnBonuses: BonusType[]; speed: SpinSpeed }) => void;
  isSocial: boolean;
  activeMode: PlayMode;
  baseBet: number;
  balance: number;
  currency: string;
  canStartSimulation: boolean;
  isDemo: boolean;
}

const SPEEDS: SpinSpeed[] = [0.5, 1, 2, 4];
const BONUS_CHOICES: { key: BonusType; label: string; scatters: number }[] = [
  { key: 'curse', label: 'Curse', scatters: 3 },
  { key: 'ghost', label: 'Ghost', scatters: 4 },
  { key: 'legend', label: 'Legend', scatters: 5 },
  { key: 'ethereal', label: 'Ethereal', scatters: 6 },
];

type SpinCountOption = 10 | 25 | 50 | 100 | 250 | 'infinite';
const SPIN_COUNT_OPTIONS: { value: SpinCountOption; label: string; sub: string }[] = [
  { value: 10, label: '10', sub: 'SPINS' },
  { value: 25, label: '25', sub: 'SPINS' },
  { value: 50, label: '50', sub: 'SPINS' },
  { value: 100, label: '100', sub: 'SPINS' },
  { value: 250, label: '250', sub: 'SPINS' },
  { value: 'infinite', label: '∞', sub: 'UNTIL STOP' },
];

export default function AutoplayModal({
  isOpen,
  onClose,
  onStartAuto,
  onStartSimulation,
  isSocial,
  activeMode,
  baseBet,
  balance,
  currency,
  canStartSimulation,
  isDemo,
}: AutoplayModalProps) {
  const [tab, setTab] = useState<'auto' | 'simulate'>('auto');
  const [selectedOption, setSelectedOption] = useState<SpinCountOption>(50);
  const [stopOnWin, setStopOnWin] = useState(false);
  const [stopOnFeature, setStopOnFeature] = useState(true);
  const [stopOnLossGuard, setStopOnLossGuard] = useState(true);
  const [speed, setSpeed] = useState<SpinSpeed>(1);
  const [stopBonuses, setStopBonuses] = useState<BonusType[]>([]);

  const spinCost = baseBet * MODE_CONFIGS[activeMode].costMultiplier;
  const resolvedSpins =
    selectedOption === 'infinite'
      ? tab === 'auto'
        ? Number.POSITIVE_INFINITY
        : 500
      : selectedOption;
  const isInfinite = selectedOption === 'infinite' && tab === 'auto';
  const maxOutlay = isInfinite ? balance : spinCost * resolvedSpins;
  const canAffordOneSpin = balance >= spinCost;
  const startDisabled = tab === 'auto' ? !canAffordOneSpin : !canStartSimulation || !canAffordOneSpin;

  const start = () => {
    if (startDisabled) return;
    if (tab === 'auto') {
      onStartAuto({ spins: resolvedSpins, stopOnWin, stopOnFeature });
    } else {
      onStartSimulation({ spins: resolvedSpins, stopOnBonuses: stopBonuses, speed });
    }
    onClose();
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="autoplay-modal-backdrop"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#040a14]/80 p-1.5 sm:p-4 backdrop-blur-md select-none"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-labelledby="autoplay-modal-title"
        >
          <motion.div
            className="flex w-full max-w-[520px] max-h-[calc(100dvh-12px)] sm:max-h-[calc(100dvh-32px)] flex-col overflow-hidden rounded-2xl border border-[#6e94ba]/20 bg-[#0a1524] text-[#e8f0f8] shadow-[0_24px_64px_rgba(2,8,18,0.72)]"
            initial={{ y: 18, scale: 0.96, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: 12, scale: 0.97, opacity: 0, transition: { duration: 0.14 } }}
            transition={{ type: 'spring', stiffness: 440, damping: 34 }}
            onClick={(event) => event.stopPropagation()}
          >
            {/* Header */}
            <header className="flex shrink-0 items-center gap-3 border-b border-[#6e94ba]/15 bg-[#08111e] px-3.5 py-2.5 sm:px-5 sm:py-3.5">
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#6e94ba]/20 bg-[#0f1f33] text-[#d6b46c]"
                aria-hidden="true"
              >
                <Repeat size={17} strokeWidth={2.2} />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[9px] sm:text-[10px] font-semibold uppercase tracking-[0.18em] text-[#7f9bb8]">
                  SEA RAIDER
                </p>
                <h2
                  id="autoplay-modal-title"
                  className="truncate text-sm sm:text-base font-semibold tracking-wide text-[#eef4fb]"
                >
                  {toSocialText('Autoplay', isSocial)}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close autoplay settings"
                className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[#6e94ba]/20 bg-[#0f1f33] text-[#9db6d0] transition-colors hover:border-[#8bb3d9]/35 hover:bg-[#152942] hover:text-[#eef4fb]"
              >
                <X size={17} strokeWidth={2.4} />
              </button>
            </header>

            {/* Mode Switcher */}
            <div className="shrink-0 border-b border-[#6e94ba]/15 bg-[#08111e] px-3.5 py-2 sm:px-5 sm:py-2.5">
              <div
                className="relative grid grid-cols-2 gap-1 rounded-xl border border-[#6e94ba]/15 bg-[#060e19] p-1"
                role="tablist"
              >
                {(['auto', 'simulate'] as const).map((key) => {
                  const active = tab === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setTab(key)}
                      className={`relative cursor-pointer rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                        active ? 'text-[#eef4fb]' : 'text-[#7f9bb8] hover:text-[#c9dced]'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="autoplay-seg-pill"
                          className="absolute inset-0 rounded-lg border border-[#6093c8]/40 bg-[#162d47]"
                          transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                        />
                      )}
                      <span className="relative z-10 flex items-center justify-center gap-1.5">
                        {key === 'auto' ? <Repeat size={13} /> : <Compass size={13} />}
                        {key === 'auto' ? 'Autoplay' : 'Voyage Simulator'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Body */}
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4 space-y-3 custom-scrollbar">
              {/* Spin Count Chips */}
              <section>
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#7f9bb8]">
                    NUMBER OF SPINS
                  </h3>
                  <span className="text-[10px] font-semibold tracking-wider text-[#9db6d0] tabular-nums">
                    {isInfinite ? 'UNTIL STOPPED' : `${resolvedSpins} SPINS`}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6 sm:gap-2">
                  {SPIN_COUNT_OPTIONS.map((opt) => {
                    const active = selectedOption === opt.value;
                    const displayLabel =
                      opt.value === 'infinite' && tab === 'simulate' ? '500' : opt.label;
                    const displaySub =
                      opt.value === 'infinite' && tab === 'simulate' ? 'MAX SIM' : opt.sub;
                    return (
                      <button
                        key={String(opt.value)}
                        type="button"
                        onClick={() => setSelectedOption(opt.value)}
                        aria-pressed={active}
                        className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border px-2 py-2 transition-colors ${
                          active
                            ? 'border-[#6093c8]/60 bg-[#1a3758] text-[#eef4fb]'
                            : 'border-[#6e94ba]/15 bg-[#0f1f33] text-[#c4d6e8] hover:border-[#8bb3d9]/30 hover:bg-[#152942]'
                        }`}
                      >
                        <span className="text-sm sm:text-base font-semibold leading-none tabular-nums">
                          {displayLabel}
                        </span>
                        <span
                          className={`mt-1 text-[8px] font-semibold uppercase tracking-[0.12em] ${
                            active ? 'text-[#a8ccef]' : 'text-[#7f9bb8]'
                          }`}
                        >
                          {displaySub}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Stop Conditions / Simulator Options */}
              <AnimatePresence mode="wait" initial={false}>
                {tab === 'auto' ? (
                  <motion.section
                    key="auto-panel"
                    className="rounded-xl border border-[#6e94ba]/15 bg-[#0f1f33] p-3 sm:p-3.5"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.14 }}
                  >
                    <h3 className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#7f9bb8]">
                      STOP CONDITIONS
                    </h3>
                    <div className="flex flex-col divide-y divide-[#6e94ba]/12">
                      <ToggleRow
                        icon={<Sparkles size={14} className="text-[#d6b46c]" />}
                        title={toSocialText('Stop on Bonus Feature', isSocial)}
                        subtitle="Pause when 3+ Scatters trigger Free Spins"
                        checked={stopOnFeature}
                        onChange={setStopOnFeature}
                      />
                      <ToggleRow
                        icon={<Trophy size={14} className="text-[#94bee6]" />}
                        title={toSocialText('Stop on Any Win', isSocial)}
                        subtitle="Pause as soon as a winning spin lands"
                        checked={stopOnWin}
                        onChange={setStopOnWin}
                      />
                      <ToggleRow
                        icon={<ShieldAlert size={14} className="text-[#94bee6]" />}
                        title="Stop on Low Balance"
                        subtitle="Stops automatically if balance cannot cover a spin"
                        checked={stopOnLossGuard}
                        onChange={setStopOnLossGuard}
                      />
                    </div>
                  </motion.section>
                ) : (
                  <motion.section
                    key="sim-panel"
                    className="space-y-3 rounded-xl border border-[#6e94ba]/15 bg-[#0f1f33] p-3 sm:p-3.5"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={{ duration: 0.14 }}
                  >
                    <div>
                      <h3 className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#7f9bb8]">
                        <Gauge size={12} className="text-[#94bee6]" /> SIMULATION SPEED
                      </h3>
                      <div className="grid grid-cols-4 gap-1.5 sm:gap-2">
                        {SPEEDS.map((value) => (
                          <button
                            key={value}
                            type="button"
                            onClick={() => setSpeed(value)}
                            aria-pressed={speed === value}
                            className={`cursor-pointer rounded-lg border py-1.5 text-xs font-semibold tabular-nums transition-colors ${
                              speed === value
                                ? 'border-[#6093c8]/60 bg-[#29507a] text-[#eef4fb]'
                                : 'border-[#6e94ba]/18 bg-[#091422] text-[#9db6d0] hover:border-[#8bb3d9]/35 hover:bg-[#152942] hover:text-[#eef4fb]'
                            }`}
                          >
                            {value}×
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <h3 className="mb-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#7f9bb8]">
                        PAUSE ON BONUS TIERS
                      </h3>
                      <div className="grid grid-cols-1 gap-x-4 divide-y divide-[#6e94ba]/12 sm:grid-cols-2 sm:divide-y-0">
                        {BONUS_CHOICES.map(({ key, label, scatters }) => (
                          <ToggleRow
                            key={key}
                            compact
                            title={
                              <span>
                                <strong className="font-semibold text-[#eef4fb] tabular-nums">
                                  {scatters} Scatters
                                </strong>{' '}
                                <span className="text-[#8fa9c4]">· {label}</span>
                              </span>
                            }
                            checked={stopBonuses.includes(key)}
                            onChange={(checked) =>
                              setStopBonuses((old) =>
                                checked ? [...old, key] : old.filter((item) => item !== key)
                              )
                            }
                          />
                        ))}
                      </div>
                      <p className="mt-2 text-[11px] leading-snug text-[#7f9bb8]">
                        {toSocialText(
                          `Each spin uses your ${isDemo ? 'demo' : 'live'} balance and pauses on selected bonuses.`,
                          isSocial
                        )}
                      </p>
                    </div>
                  </motion.section>
                )}
              </AnimatePresence>

              {/* Summary Ledger */}
              <div className="grid grid-cols-3 gap-2 rounded-xl border border-[#6e94ba]/15 bg-[#08111e] px-3 py-2.5">
                <div className="min-w-0">
                  <span className="block truncate text-[9px] font-semibold uppercase tracking-[0.14em] text-[#7f9bb8]">
                    MODE
                  </span>
                  <strong className="mt-0.5 block truncate text-xs font-semibold text-[#eef4fb]">
                    {toSocialText(MODE_CONFIGS[activeMode].name, isSocial)}
                  </strong>
                </div>
                <div className="min-w-0">
                  <span className="block truncate text-[9px] font-semibold uppercase tracking-[0.14em] text-[#7f9bb8]">
                    {toSocialText('BET / SPIN', isSocial)}
                  </span>
                  <strong className="mt-0.5 block truncate text-xs font-semibold text-[#eef4fb] tabular-nums">
                    {formatMoney(spinCost, currency)}
                  </strong>
                </div>
                <div className="min-w-0 text-right">
                  <span className="block truncate text-[9px] font-semibold uppercase tracking-[0.14em] text-[#7f9bb8]">
                    {isInfinite ? 'LIMIT' : 'TOTAL'}
                  </span>
                  <strong className="mt-0.5 block truncate text-xs font-semibold text-[#d6b46c] tabular-nums">
                    {isInfinite ? 'Until Stopped' : formatMoney(maxOutlay, currency)}
                  </strong>
                </div>
              </div>
            </div>

            {/* Footer & Start Button */}
            <footer className="shrink-0 space-y-2 border-t border-[#6e94ba]/15 bg-[#08111e] px-3.5 py-2.5 sm:px-5 sm:py-3.5">
              {tab === 'simulate' && !canStartSimulation && (
                <p className="rounded-lg border border-[#d6b46c]/30 bg-[#231c12] px-3 py-2 text-[11px] leading-snug text-[#dfc489]">
                  {toSocialText(
                    'Connect a demo or live game session to run Voyage Simulator.',
                    isSocial
                  )}
                </p>
              )}
              {!canAffordOneSpin && (
                <p className="rounded-lg border border-[#d6b46c]/30 bg-[#231c12] px-3 py-2 text-[11px] leading-snug text-[#dfc489]">
                  Your balance cannot cover one spin at {formatMoney(spinCost, currency)}.
                </p>
              )}

              <button
                type="button"
                onClick={start}
                disabled={startDisabled}
                className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl bg-[#c9a356] px-4 py-2.5 sm:py-3 text-xs sm:text-sm font-semibold tracking-wide text-[#08121f] transition-colors hover:bg-[#d4b168] active:bg-[#bb9549] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <span className="flex items-center gap-2">
                  <Play size={15} fill="currentColor" />
                  <span>{tab === 'auto' ? 'START AUTOPLAY' : 'START VOYAGE'}</span>
                </span>
                <span className="rounded-md bg-[#08121f]/15 px-2 py-0.5 text-[10px] sm:text-[11px] font-semibold text-[#08121f] tabular-nums">
                  {isInfinite ? '∞ SPINS' : `${resolvedSpins} SPINS`}
                </span>
              </button>
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function ToggleRow({
  icon,
  title,
  subtitle,
  checked,
  onChange,
  compact = false,
}: {
  icon?: React.ReactNode;
  title: React.ReactNode;
  subtitle?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  compact?: boolean;
}) {
  return (
    <label
      className={`flex cursor-pointer items-center justify-between gap-3 ${
        compact ? 'py-2' : 'py-2.5'
      }`}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        {icon && (
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#6e94ba]/15 bg-[#091422]">
            {icon}
          </span>
        )}
        <div className="min-w-0">
          <div className="text-xs font-semibold leading-snug text-[#eef4fb]">{title}</div>
          {subtitle && (
            <div className="mt-0.5 text-[11px] leading-snug text-[#7f9bb8]">{subtitle}</div>
          )}
        </div>
      </div>
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="sr-only"
      />
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors ${
          checked
            ? 'border-[#6093c8]/60 bg-[#3b6ea5]'
            : 'border-[#6e94ba]/25 bg-[#091422]'
        }`}
        aria-hidden="true"
      >
        <span
          className={`inline-block h-3.5 w-3.5 rounded-full bg-[#eef4fb] transition-transform ${
            checked ? 'translate-x-[18px]' : 'translate-x-[2px]'
          }`}
        />
      </span>
    </label>
  );
}
