'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AudioLines,
  ChevronUp,
  Info,
  Menu as MenuIcon,
  Minus,
  Music2,
  Plus,
  Repeat,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { PlayMode, MODE_CONFIGS } from '../../lib/slot-engine';
import { formatMoney, toSocialText } from '../../lib/currency';
import { soundManager, AudioState } from '../../lib/audio';
import PixiSpinButton from './PixiSpinButton';

export interface ControlPanelProps {
  balance: number;
  betLevel: number;
  onIncreaseBet: () => void;
  onDecreaseBet: () => void;
  /** Optional list of allowed stake levels for 1-click bet selection popover. */
  betLevels?: number[];
  /** Optional index of the active stake level inside `betLevels`. */
  currentBetIndex?: number;
  /** Optional callback to jump directly to a stake level by index. */
  onSelectBetIndex?: (index: number) => void;
  lastWin: number;
  isSpinning: boolean;
  onSpin: () => void;
  isAutoActive: boolean;
  autoSpinsRemaining: number;
  onOpenAuto: () => void;
  onStopAuto: () => void;
  activeMode?: PlayMode;
  /** Optional direct cost multiplier override so this bar can be used across any game without mode coupling. */
  costMultiplier?: number;
  /** Optional direct total spin cost override. */
  totalBetCost?: number;
  onOpenPaytable: () => void;
  onOpenMenu: () => void;
  currency: string;
  isSocial: boolean;
  canBet: boolean;
  isBonusActive?: boolean;
  bonusSpinsRemaining?: number;
  bonusTotalSpins?: number;
  bonusFinale?: boolean;
  onSkipBonus?: () => void;
  isSimulationPaused?: boolean;
  isTurbo?: boolean;
  isSuperTurbo?: boolean;
  onCycleTurbo?: () => void;
  helmAssetSrc?: string;
}

const BUTTON_SPRING = {
  type: 'spring' as const,
  stiffness: 520,
  damping: 26,
  mass: 0.65,
};

const COLOR_ONLY_TRANSITION: React.CSSProperties = {
  transitionProperty: 'color, filter, opacity',
};

/** Monochrome speaker icon with animated equalizer bars while unmuted reels are spinning. */
function SpinningAudioEqualizerIcon() {
  return (
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <rect
        x="14.6"
        y="7"
        width="2"
        height="10"
        rx="1"
        fill="currentColor"
        stroke="none"
        className="bet-dock__eq-bar bet-dock__eq-bar--1"
      />
      <rect
        x="18"
        y="5"
        width="2"
        height="14"
        rx="1"
        fill="currentColor"
        stroke="none"
        className="bet-dock__eq-bar bet-dock__eq-bar--2"
      />
      <rect
        x="21.4"
        y="8"
        width="2"
        height="8"
        rx="1"
        fill="currentColor"
        stroke="none"
        className="bet-dock__eq-bar bet-dock__eq-bar--3"
      />
    </svg>
  );
}

/** Smoothly interpolates balance up OR down over ~320ms via requestAnimationFrame. */
function useSmoothBalance(target: number, reducedMotion: boolean) {
  const [value, setValue] = useState(target);
  const valueRef = useRef(target);

  useEffect(() => {
    const from = valueRef.current;
    if (reducedMotion || Math.abs(target - from) < 0.005) {
      valueRef.current = target;
      const t = setTimeout(() => setValue(target), 0);
      return () => clearTimeout(t);
    }

    const duration = 320;
    const start = performance.now();
    let frame = 0;

    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      const next = from + (target - from) * eased;
      valueRef.current = next;
      setValue(next);
      if (p < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        valueRef.current = target;
        setValue(target);
      }
    };

    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [target, reducedMotion]);

  return value;
}

/** Counts a win up smoothly over ~380ms using requestAnimationFrame; resets to 0 instantly. */
function useCountUp(target: number, reducedMotion: boolean) {
  const [value, setValue] = useState(target);
  const [isCounting, setIsCounting] = useState(false);
  const valueRef = useRef(target);

  useEffect(() => {
    const from = valueRef.current;
    if (reducedMotion || target <= from || target <= 0) {
      valueRef.current = target;
      const t = setTimeout(() => {
        setValue(target);
        setIsCounting(false);
      }, 0);
      return () => clearTimeout(t);
    }

    const duration = 380;
    const start = performance.now();
    let frame = 0;

    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      const next = from + (target - from) * eased;
      valueRef.current = next;
      setValue(next);
      if (p < 1) {
        frame = requestAnimationFrame(tick);
      } else {
        valueRef.current = target;
        setValue(target);
        setIsCounting(false);
      }
    };

    const startTimer = setTimeout(() => setIsCounting(true), 0);
    frame = requestAnimationFrame(tick);
    return () => {
      clearTimeout(startTimer);
      cancelAnimationFrame(frame);
      valueRef.current = target;
    };
  }, [target, reducedMotion]);

  return { value, isCounting };
}

/** Formats a win-to-bet multiplier cleanly (e.g. `14.5×`, `2×`, `250×`). */
function formatWinMultiplier(win: number, baseBet: number): string | null {
  if (win <= 0 || baseBet <= 0) return null;
  const mult = win / baseBet;
  if (!Number.isFinite(mult) || mult < 0.05) return null;
  if (mult >= 100) return `${Math.round(mult).toLocaleString('en-US')}×`;
  if (mult >= 10) return `${Number(mult.toFixed(1))}×`;
  return `${Number(mult.toFixed(2))}×`;
}

export function ControlDock(props: ControlPanelProps) {
  const {
    balance,
    betLevel,
    onIncreaseBet,
    onDecreaseBet,
    betLevels,
    currentBetIndex,
    onSelectBetIndex,
    lastWin,
    isSpinning,
    onSpin,
    isAutoActive,
    autoSpinsRemaining,
    onOpenAuto,
    onStopAuto,
    activeMode = 'base',
    costMultiplier,
    totalBetCost,
    onOpenPaytable,
    onOpenMenu,
    currency,
    isSocial,
    canBet,
    isBonusActive = false,
    bonusSpinsRemaining = 0,
    bonusTotalSpins = 0,
    bonusFinale = false,
    onSkipBonus,
    isSimulationPaused = false,
    isTurbo = false,
    helmAssetSrc,
  } = props;

  const reducedMotion = Boolean(useReducedMotion());
  const [isAudioMenuOpen, setIsAudioMenuOpen] = useState(false);
  const [isBetMenuOpen, setIsBetMenuOpen] = useState(false);
  const [audioState, setAudioState] = useState<AudioState>(soundManager.getAudioState());
  const audioMenuRef = useRef<HTMLDivElement>(null);
  const betMenuRef = useRef<HTMLDivElement>(null);

  // Track betLevel changes for directional spring tick (never animates on first mount)
  const [prevBetLevel, setPrevBetLevel] = useState(betLevel);
  const [betDirection, setBetDirection] = useState(0);
  if (betLevel !== prevBetLevel) {
    setBetDirection(betLevel > prevBetLevel ? 1 : -1);
    setPrevBetLevel(betLevel);
  }

  // Track lastWin increases to trigger subtle antique-gold sheen sweep on the win display
  const [prevLastWin, setPrevLastWin] = useState(lastWin);
  const [winPulseKey, setWinPulseKey] = useState(0);
  if (lastWin !== prevLastWin) {
    setPrevLastWin(lastWin);
    if (lastWin > prevLastWin && lastWin > 0) {
      setWinPulseKey((k) => k + 1);
    }
  }

  const modeConfig = MODE_CONFIGS[activeMode];
  const resolvedMultiplier =
    typeof costMultiplier === 'number'
      ? costMultiplier
      : modeConfig?.costMultiplier ?? 1;
  const activeBetCost =
    typeof totalBetCost === 'number' ? totalBetCost : betLevel * resolvedMultiplier;
  const showModeCostNote =
    activeMode !== 'base' ||
    resolvedMultiplier !== 1 ||
    (typeof totalBetCost === 'number' && totalBetCost !== betLevel);
  const modeMultiplierLabel =
    resolvedMultiplier !== 1 ? `${Number(resolvedMultiplier.toFixed(1))}×` : null;

  const shownBalance = useSmoothBalance(balance, reducedMotion);
  const { value: shownWin, isCounting } = useCountUp(lastWin, reducedMotion);
  const winMultBadge = formatWinMultiplier(lastWin, betLevel);

  const betLocked = isSpinning || isAutoActive || isBonusActive || isSimulationPaused;
  const spinDisabled = isSimulationPaused || (!isSpinning && (!canBet || isAutoActive || isBonusActive));
  const autoDisabled = isSpinning || isSimulationPaused;
  const isReady = !isSpinning && !spinDisabled;
  const isInfiniteAuto = !Number.isFinite(autoSpinsRemaining) || autoSpinsRemaining > 9999;
  const autoCountDisplay = isInfiniteAuto ? '∞' : String(autoSpinsRemaining);
  const showAudioEqualizer = !audioState.masterMuted && isSpinning && !reducedMotion;

  const hasBetSelector = Boolean(betLevels && betLevels.length > 0 && onSelectBetIndex);
  const betPopoverOpen = isBetMenuOpen && hasBetSelector && !betLocked;
  const resolvedBetIndex =
    typeof currentBetIndex === 'number'
      ? currentBetIndex
      : betLevels
      ? betLevels.findIndex((lvl) => Math.abs(lvl - betLevel) < 1e-6)
      : -1;
  const canDecreaseBet = !betLocked && (resolvedBetIndex < 0 || resolvedBetIndex > 0);
  const canIncreaseBet =
    !betLocked &&
    (!betLevels || betLevels.length === 0 || resolvedBetIndex < 0 || resolvedBetIndex < betLevels.length - 1);

  // Close bet selector cleanly whenever betting becomes locked
  const [prevBetLocked, setPrevBetLocked] = useState(betLocked);
  if (betLocked !== prevBetLocked) {
    setPrevBetLocked(betLocked);
    if (betLocked && isBetMenuOpen) {
      setIsBetMenuOpen(false);
    }
  }

  useEffect(() => soundManager.subscribe(setAudioState), []);

  useEffect(() => {
    if (!isAudioMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (audioMenuRef.current && !audioMenuRef.current.contains(event.target as Node)) {
        setIsAudioMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsAudioMenuOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [isAudioMenuOpen]);

  useEffect(() => {
    if (!betPopoverOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (betMenuRef.current && !betMenuRef.current.contains(event.target as Node)) {
        setIsBetMenuOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsBetMenuOpen(false);
    };
    window.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [betPopoverOpen]);

  const betReadoutContent = (
    <>
      <span className="bet-dock__bet-label-row flex items-center justify-center gap-1 leading-none">
        <span className="bet-dock__label bet-dock__bet-label leading-none">
          {toSocialText('BET', isSocial)}
        </span>
        {showModeCostNote && modeMultiplierLabel && (
          <span className="bet-dock__mode-chip tabular-nums">{modeMultiplierLabel}</span>
        )}
        {hasBetSelector && (
          <ChevronUp
            size={10}
            strokeWidth={2.5}
            aria-hidden="true"
            className={`bet-dock__bet-chevron shrink-0 transition-transform duration-150 ${
              betPopoverOpen ? 'rotate-180' : ''
            }`}
          />
        )}
      </span>
      <strong className="bet-dock__bet-val bet-dock__bet-value mt-0.5 whitespace-nowrap font-extrabold leading-none tracking-tight tabular-nums">
        <motion.span
          key={betLevel}
          className="inline-block"
          initial={
            betDirection !== 0 && !reducedMotion
              ? { y: betDirection > 0 ? 5 : -5, scale: 0.88, opacity: 0.65 }
              : false
          }
          animate={{ y: 0, scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 560, damping: 24, mass: 0.6 }}
        >
          {formatMoney(betLevel, currency)}
        </motion.span>
      </strong>
      {showModeCostNote && (
        <span className="bet-dock__bet-total mt-0.5 whitespace-nowrap font-bold uppercase tracking-[0.06em] tabular-nums leading-none">
          {toSocialText('TOTAL', isSocial)} {formatMoney(activeBetCost, currency)}
        </span>
      )}
    </>
  );

  return (
    <section
      className={`bet-dock relative isolate w-full overflow-visible select-none ${
        isBonusActive ? 'bet-dock--bonus' : ''
      }`}
      aria-label="Game controls"
    >
      {/* Sleek full-width smoked obsidian-charcoal glass bar + sculpted antique-brass rail */}
      <div className="bet-dock__bg pointer-events-none absolute inset-0 z-0" aria-hidden="true">
        <span className="bet-dock__rail-crest" />
      </div>

      {/* Modern 3-Zone Smoked Obsidian Slot Control Deck */}
      <div className="bet-dock__inner relative z-10 mx-auto flex h-[64px] w-full max-w-[1680px] items-center justify-between gap-3 px-4 sm:h-[68px] sm:px-7">
        {/* LEFT ZONE: Utility Buttons (Menu, Paytable/Info, Sound) + Hairline Divider + Balance */}
        <div className="bet-dock__left flex h-full shrink-0 items-center justify-start gap-2.5 sm:gap-3.5">
          <div className="bet-dock__utils relative flex shrink-0 items-center gap-1.5 sm:gap-2">
            <motion.button
              type="button"
              onClick={onOpenMenu}
              title="Settings"
              aria-label="Settings"
              whileHover={!reducedMotion ? { scale: 1.06, y: -1 } : undefined}
              whileTap={!reducedMotion ? { scale: 0.92, y: 0.5 } : undefined}
              transition={BUTTON_SPRING}
              style={COLOR_ONLY_TRANSITION}
              className="bet-dock__icon-btn"
            >
              <MenuIcon size={17} strokeWidth={2.1} />
            </motion.button>

            <motion.button
              type="button"
              onClick={onOpenPaytable}
              title="Paytable & Rules"
              aria-label="Paytable and rules"
              whileHover={!reducedMotion ? { scale: 1.06, y: -1 } : undefined}
              whileTap={!reducedMotion ? { scale: 0.92, y: 0.5 } : undefined}
              transition={BUTTON_SPRING}
              style={COLOR_ONLY_TRANSITION}
              className="bet-dock__icon-btn"
            >
              <Info size={17} strokeWidth={2.1} />
            </motion.button>

            {/* Sound Button + Left-Anchored Audio Mix Popover */}
            <div className="bet-dock__audio-anchor static sm:relative" ref={audioMenuRef}>
              <motion.button
                type="button"
                onClick={() => {
                  soundManager.startMusic();
                  setIsAudioMenuOpen((open) => !open);
                }}
                title="Sound"
                aria-label="Sound settings"
                aria-expanded={isAudioMenuOpen}
                whileHover={!reducedMotion ? { scale: 1.06, y: -1 } : undefined}
                whileTap={!reducedMotion ? { scale: 0.92, y: 0.5 } : undefined}
                transition={BUTTON_SPRING}
                style={COLOR_ONLY_TRANSITION}
                className={`bet-dock__icon-btn ${
                  audioState.masterMuted ? 'bet-dock__icon-btn--muted is-muted' : ''
                } ${isAudioMenuOpen ? 'bet-dock__icon-btn--open' : ''}`}
              >
                <AnimatePresence mode="wait" initial={false}>
                  {audioState.masterMuted ? (
                    <motion.span
                      key="muted"
                      className="flex items-center justify-center"
                      initial={!reducedMotion ? { scale: 0.72, opacity: 0 } : false}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={!reducedMotion ? { scale: 0.72, opacity: 0 } : undefined}
                      transition={{ duration: 0.14 }}
                    >
                      <VolumeX size={17} strokeWidth={2.1} />
                    </motion.span>
                  ) : showAudioEqualizer ? (
                    <motion.span
                      key="equalizer"
                      className="flex items-center justify-center"
                      initial={{ scale: 0.78, opacity: 0 }}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={{ scale: 0.78, opacity: 0 }}
                      transition={{ duration: 0.16 }}
                    >
                      <SpinningAudioEqualizerIcon />
                    </motion.span>
                  ) : (
                    <motion.span
                      key="volume"
                      className="flex items-center justify-center"
                      initial={!reducedMotion ? { scale: 0.78, opacity: 0 } : false}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={!reducedMotion ? { scale: 0.78, opacity: 0 } : undefined}
                      transition={{ duration: 0.14 }}
                    >
                      <Volume2 size={17} strokeWidth={2.1} />
                    </motion.span>
                  )}
                </AnimatePresence>
              </motion.button>

              <AnimatePresence>
                {isAudioMenuOpen && (
                  <motion.div
                    initial={!reducedMotion ? { opacity: 0, y: 8, scale: 0.96 } : false}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={!reducedMotion ? { opacity: 0, y: 6, scale: 0.96 } : undefined}
                    transition={{ type: 'spring', stiffness: 520, damping: 32 }}
                    style={{ transformOrigin: 'bottom left' }}
                    className="hud-audio-popover bet-dock__popover absolute bottom-[calc(100%+14px)] left-0 z-50 flex w-60 flex-col gap-3 p-4 sm:w-64"
                  >
                    <div className="flex items-center justify-between border-b border-[#cfa85e]/20 pb-2.5">
                      <span className="hud-audio-popover__title">Audio Mix</span>
                      <motion.button
                        type="button"
                        onClick={() => soundManager.toggleMute()}
                        whileHover={!reducedMotion ? { scale: 1.04 } : undefined}
                        whileTap={!reducedMotion ? { scale: 0.94 } : undefined}
                        transition={BUTTON_SPRING}
                        style={COLOR_ONLY_TRANSITION}
                        className={`hud-audio-popover__mute ${audioState.masterMuted ? 'is-muted' : ''}`}
                      >
                        {audioState.masterMuted ? 'MUTED' : 'SOUND ON'}
                      </motion.button>
                    </div>
                    <label className="flex flex-col gap-1.5 text-[11px] font-bold text-[#e9d8b4]">
                      <span className="flex justify-between">
                        <span className="flex items-center gap-1.5 text-[#c8aa6e]">
                          <Music2 size={13} /> MUSIC
                        </span>
                        <span className="tabular-nums text-[#f4ebd8]">
                          {audioState.musicMuted ? 'MUTED' : `${Math.round(audioState.musicVolume * 100)}%`}
                        </span>
                      </span>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={audioState.musicMuted ? 0 : audioState.musicVolume}
                        onChange={(event) => {
                          const value = Number(event.target.value);
                          soundManager.setMusicVolume(value);
                          if (audioState.musicMuted) soundManager.setMusicMuted(false);
                          soundManager.startMusic();
                        }}
                        className="hud-audio-range w-full"
                      />
                    </label>
                    <label className="flex flex-col gap-1.5 text-[11px] font-bold text-[#e9d8b4]">
                      <span className="flex justify-between">
                        <span className="flex items-center gap-1.5 text-[#c8aa6e]">
                          <AudioLines size={13} /> SOUND EFFECTS
                        </span>
                        <span className="tabular-nums text-[#f4ebd8]">
                          {audioState.sfxMuted ? 'MUTED' : `${Math.round(audioState.sfxVolume * 100)}%`}
                        </span>
                      </span>
                      <input
                        type="range"
                        min="0"
                        max="1"
                        step="0.05"
                        value={audioState.sfxMuted ? 0 : audioState.sfxVolume}
                        onChange={(event) => {
                          const value = Number(event.target.value);
                          soundManager.setSfxVolume(value);
                          if (audioState.sfxMuted) soundManager.setSfxMuted(false);
                        }}
                        className="hud-audio-range w-full"
                      />
                    </label>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          <span className="bet-dock__divider bet-dock__divider--left h-7 w-px shrink-0" aria-hidden="true" />

          {/* Spacious Open Balance Telemetry */}
          <div className="bet-dock__balance bet-dock__stat flex min-w-0 flex-col items-start justify-center text-left">
            <span className="bet-dock__label bet-dock__stat-label leading-none">
              {toSocialText('BALANCE', isSocial)}
            </span>
            <strong className="bet-dock__balance-val bet-dock__stat-value mt-1 truncate font-extrabold leading-none tracking-tight tabular-nums">
              {formatMoney(shownBalance, currency)}
            </strong>
          </div>
        </div>

        {/* CENTER FOCAL ZONE: Win Display (+ Multiplier Badge) OR Free Spins + Skip */}
        <div className="bet-dock__center relative flex min-w-0 flex-1 items-center justify-center gap-2 sm:gap-3">
          {isBonusActive ? (
            <>
              <div className="bet-dock__bonus bet-dock__stat flex items-center justify-center gap-3 sm:gap-4">
                <div className="flex flex-col items-center justify-center text-center">
                  <span className="bet-dock__label bet-dock__stat-label leading-none">
                    {bonusFinale ? 'WILD SURGE' : 'FREE SPINS'}
                  </span>
                  <strong className="bet-dock__bonus-count mt-1 whitespace-nowrap font-black leading-none tracking-tight tabular-nums">
                    <motion.span
                      key={bonusFinale ? 'final' : bonusSpinsRemaining}
                      className="inline-block"
                      initial={!reducedMotion ? { scale: 1.12, opacity: 0.7 } : false}
                      animate={{ scale: 1, opacity: 1 }}
                      transition={{ type: 'spring', stiffness: 520, damping: 24 }}
                    >
                      {bonusFinale ? 'FINAL' : `${bonusSpinsRemaining} / ${bonusTotalSpins}`}
                    </motion.span>
                  </strong>
                </div>

                <span className="bet-dock__bonus-divider hidden h-7 w-px shrink-0 md:block" aria-hidden="true" />

                <div className="hidden flex-col items-center justify-center text-center md:flex">
                  <span className="flex items-center justify-center gap-1.5 leading-none">
                    <span className="bet-dock__label bet-dock__stat-label leading-none">
                      {toSocialText('WIN', isSocial)}
                    </span>
                    {winMultBadge && (
                      <span className="bet-dock__win-mult tabular-nums">{winMultBadge}</span>
                    )}
                  </span>
                  <strong
                    className={`bet-dock__bonus-win mt-1 whitespace-nowrap font-black leading-none tracking-tight tabular-nums ${
                      lastWin > 0 ? 'bet-dock__win-val--hot' : ''
                    }`}
                  >
                    {formatMoney(shownWin, currency)}
                  </strong>
                </div>
              </div>

              {onSkipBonus && (
                <motion.button
                  type="button"
                  onClick={onSkipBonus}
                  aria-label="Skip remaining free spins"
                  title="Skip remaining free spins"
                  whileHover={!reducedMotion ? { scale: 1.045, y: -1 } : undefined}
                  whileTap={!reducedMotion ? { scale: 0.93, y: 0.5 } : undefined}
                  transition={BUTTON_SPRING}
                  style={COLOR_ONLY_TRANSITION}
                  className="bet-dock__skip-btn"
                >
                  <span>SKIP</span>
                </motion.button>
              )}
            </>
          ) : (
            <div
              className={`bet-dock__win bet-dock__stat relative flex flex-col items-center justify-center text-center ${
                lastWin > 0 ? 'bet-dock__win--hot' : ''
              } ${isCounting ? 'bet-dock__win--counting' : ''}`}
            >
              {/* Soft warm golden radiance behind win value when lastWin > 0 */}
              <span
                aria-hidden="true"
                className={`bet-dock__win-glow pointer-events-none absolute -inset-x-5 -inset-y-2 z-0 transition-opacity duration-300 ${
                  lastWin > 0 ? 'opacity-100' : 'opacity-0'
                }`}
              />

              {/* Celebratory antique-gold shimmer sweep when win increments */}
              {!reducedMotion && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 inset-y-0 z-0 overflow-hidden rounded-full"
                >
                  <AnimatePresence>
                    {winPulseKey > 0 && lastWin > 0 && (
                      <motion.span
                        key={`win-sheen-${winPulseKey}`}
                        className="pointer-events-none absolute inset-y-0 left-0 w-1/2"
                        initial={{ x: '-130%', opacity: 0.72 }}
                        animate={{ x: '270%', opacity: 0 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.58, ease: [0.22, 1, 0.36, 1] }}
                        style={{
                          background:
                            'linear-gradient(105deg, transparent 0%, rgba(248, 212, 118, 0.32) 50%, transparent 100%)',
                        }}
                      />
                    )}
                  </AnimatePresence>
                </span>
              )}

              <span className="bet-dock__win-label-row relative z-10 flex items-center justify-center gap-1.5 leading-none">
                <span className="bet-dock__label bet-dock__stat-label bet-dock__win-label leading-none">
                  {toSocialText('WIN', isSocial)}
                </span>
                <AnimatePresence>
                  {winMultBadge && (
                    <motion.span
                      key={winMultBadge}
                      initial={!reducedMotion ? { scale: 0.72, opacity: 0 } : false}
                      animate={{ scale: 1, opacity: 1 }}
                      exit={!reducedMotion ? { scale: 0.72, opacity: 0 } : undefined}
                      transition={{ type: 'spring', stiffness: 520, damping: 24 }}
                      className="bet-dock__win-mult tabular-nums"
                    >
                      {winMultBadge}
                    </motion.span>
                  )}
                </AnimatePresence>
              </span>

              <strong
                className={`bet-dock__win-val relative z-10 mt-1 block whitespace-nowrap font-black leading-none tracking-tight tabular-nums ${
                  lastWin > 0 ? 'bet-dock__win-val--hot' : ''
                }`}
              >
                <motion.span
                  key={`win-val-${winPulseKey}`}
                  className="inline-block"
                  initial={winPulseKey > 0 && lastWin > 0 && !reducedMotion ? { scale: 1.08 } : false}
                  animate={{ scale: 1 }}
                  transition={{ type: 'spring', stiffness: 460, damping: 24 }}
                >
                  {formatMoney(shownWin, currency)}
                </motion.span>
              </strong>
            </div>
          )}
        </div>

        {/* Mobile-only antique-brass hairline rule separating Row 1 telemetry from Row 2 controls */}
        <span className="bet-dock__mobile-rule" aria-hidden="true" />

        {/* RIGHT ACTION CLUSTER: Tactile [ − | BET | + ] Pill + Auto Pill + Ship's Helm Spin */}
        <div className="bet-dock__right flex h-full shrink-0 items-center justify-end gap-2.5 sm:gap-3.5">
          {/* Integrated Recessed Dark-Glass Bet Stepper Pill + 1-Click Quick-Bet Popover */}
          <div
            ref={betMenuRef}
            className={`bet-dock__bet bet-dock__bet-group bet-dock__bet-pod relative flex shrink-0 items-center ${
              showModeCostNote ? 'bet-dock__bet-pod--feature' : ''
            } ${betPopoverOpen ? 'bet-dock__bet-pod--open' : ''}`}
            title={
              showModeCostNote
                ? `${modeConfig?.name ?? 'Feature Mode'} · ${toSocialText('Total', isSocial)} ${formatMoney(activeBetCost, currency)}`
                : undefined
            }
          >
            <motion.button
              type="button"
              onClick={onDecreaseBet}
              disabled={!canDecreaseBet}
              aria-label={toSocialText('Decrease bet', isSocial)}
              whileHover={canDecreaseBet && !reducedMotion ? { scale: 1.07 } : undefined}
              whileTap={canDecreaseBet && !reducedMotion ? { scale: 0.9 } : undefined}
              transition={BUTTON_SPRING}
              style={COLOR_ONLY_TRANSITION}
              className="bet-dock__stepper bet-dock__step"
            >
              <Minus size={14} strokeWidth={2.6} />
            </motion.button>

            {hasBetSelector ? (
              <button
                type="button"
                onClick={() => setIsBetMenuOpen((open) => !open)}
                disabled={betLocked}
                aria-label={toSocialText('Select bet', isSocial)}
                aria-haspopup="listbox"
                aria-expanded={betPopoverOpen}
                className={`bet-dock__bet-readout bet-dock__bet-readout--interactive flex flex-col items-center justify-center text-center ${
                  showModeCostNote ? 'bet-dock__bet-readout--with-total' : ''
                }`}
              >
                {betReadoutContent}
              </button>
            ) : (
              <div
                className={`bet-dock__bet-readout flex flex-col items-center justify-center text-center ${
                  showModeCostNote ? 'bet-dock__bet-readout--with-total' : ''
                }`}
              >
                {betReadoutContent}
              </div>
            )}

            <motion.button
              type="button"
              onClick={onIncreaseBet}
              disabled={!canIncreaseBet}
              aria-label={toSocialText('Increase bet', isSocial)}
              whileHover={canIncreaseBet && !reducedMotion ? { scale: 1.07 } : undefined}
              whileTap={canIncreaseBet && !reducedMotion ? { scale: 0.9 } : undefined}
              transition={BUTTON_SPRING}
              style={COLOR_ONLY_TRANSITION}
              className="bet-dock__stepper bet-dock__step"
            >
              <Plus size={14} strokeWidth={2.6} />
            </motion.button>

            {/* Optional 1-Click Bet Level Selector Popover */}
            <AnimatePresence>
              {betPopoverOpen && betLevels && onSelectBetIndex && (
                <motion.div
                  role="listbox"
                  aria-label={toSocialText('Select bet amount', isSocial)}
                  initial={!reducedMotion ? { opacity: 0, y: 8, scale: 0.96 } : false}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={!reducedMotion ? { opacity: 0, y: 6, scale: 0.96 } : undefined}
                  transition={{ type: 'spring', stiffness: 520, damping: 32 }}
                  style={{ transformOrigin: 'bottom center' }}
                  className="bet-dock__bet-popover absolute bottom-[calc(100%+12px)] left-1/2 z-50 -translate-x-1/2 p-3"
                >
                  <div className="mb-2 flex items-center justify-between border-b border-[#cfa85e]/20 pb-1.5">
                    <span className="bet-dock__bet-popover-title">
                      {toSocialText('SELECT BET', isSocial)}
                    </span>
                    {showModeCostNote && modeMultiplierLabel && (
                      <span className="bet-dock__mode-chip tabular-nums">{modeMultiplierLabel}</span>
                    )}
                  </div>
                  <div className="bet-dock__bet-grid grid grid-cols-3 gap-1.5">
                    {betLevels.map((level, index) => {
                      const isActiveLevel = index === resolvedBetIndex;
                      return (
                        <button
                          key={`${level}-${index}`}
                          type="button"
                          role="option"
                          aria-selected={isActiveLevel}
                          onClick={() => {
                            onSelectBetIndex(index);
                            setIsBetMenuOpen(false);
                          }}
                          className={`bet-dock__bet-option tabular-nums ${
                            isActiveLevel ? 'is-active' : ''
                          }`}
                        >
                          {formatMoney(level, currency)}
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <span className="bet-dock__divider bet-dock__divider--right hidden h-7 w-px shrink-0 sm:block" aria-hidden="true" />

          {/* Tactile Autoplay Capsule + Grounded Forged Ship's Helm Spin Wheel */}
          <div className="bet-dock__actions flex h-full shrink-0 items-center gap-2.5 sm:gap-3.5">
            {!isBonusActive &&
              (isAutoActive ? (
                <motion.button
                  type="button"
                  onClick={onStopAuto}
                  whileHover={!reducedMotion ? { scale: 1.045, y: -1 } : undefined}
                  whileTap={!reducedMotion ? { scale: 0.92, y: 0.5 } : undefined}
                  transition={BUTTON_SPRING}
                  style={COLOR_ONLY_TRANSITION}
                  className="bet-dock__auto-btn bet-dock__autoplay bet-dock__auto-btn--stop is-on"
                  title="Stop autoplay"
                  aria-label={`Stop autoplay, ${autoCountDisplay} spins left`}
                >
                  <span className="bet-dock__auto-dot shrink-0" aria-hidden="true" />
                  <Square size={9} strokeWidth={0} fill="currentColor" className="shrink-0" />
                  <motion.span
                    key={autoCountDisplay}
                    initial={!reducedMotion ? { scale: 0.86, opacity: 0.65 } : false}
                    animate={{ scale: 1, opacity: 1 }}
                    transition={{ type: 'spring', stiffness: 520, damping: 24 }}
                    className="bet-dock__auto-label inline-block tabular-nums"
                  >
                    <span className="bet-dock__auto-stop-full">STOP · {autoCountDisplay}</span>
                    <span className="bet-dock__auto-stop-compact">{autoCountDisplay}</span>
                  </motion.span>
                </motion.button>
              ) : (
                <motion.button
                  type="button"
                  onClick={onOpenAuto}
                  disabled={autoDisabled}
                  title="Autoplay"
                  aria-label="Autoplay"
                  whileHover={!autoDisabled && !reducedMotion ? { scale: 1.045, y: -1 } : undefined}
                  whileTap={!autoDisabled && !reducedMotion ? { scale: 0.92, y: 0.5 } : undefined}
                  transition={BUTTON_SPRING}
                  style={COLOR_ONLY_TRANSITION}
                  className="bet-dock__auto-btn bet-dock__autoplay group"
                >
                  <Repeat
                    size={13}
                    strokeWidth={2.3}
                    className="shrink-0 transition-transform duration-300 group-hover:rotate-90"
                  />
                  <span className="bet-dock__auto-label">AUTO</span>
                </motion.button>
              ))}

            <div className="bet-dock__spin-slot relative flex shrink-0 items-center justify-center">
              <PixiSpinButton
                onSpin={onSpin}
                isSpinning={isSpinning}
                disabled={spinDisabled}
                isBonusActive={isBonusActive}
                bonusSpinsRemaining={bonusSpinsRemaining}
                bonusTotalSpins={bonusTotalSpins}
                bonusFinale={bonusFinale}
                isAutoActive={isAutoActive}
                isTurbo={isTurbo}
                isReady={isReady}
                isSocial={isSocial}
                assetSrc={helmAssetSrc}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export default ControlDock;
