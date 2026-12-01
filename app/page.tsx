'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import Image from 'next/image';
import ReelGrid, { SpinSpeedMode } from '../components/ReelGrid';
import ControlDock from '../components/common/ControlDock';
import EnhancersModal from '../components/EnhancersModal';
import AutoplayModal, { SpinSpeed } from '../components/common/AutoplayModal';
import SimulationRunPanel, { SimulationRun } from '../components/common/SimulationRunPanel';
import PaytableModal from '../components/PaytableModal';
import WinCelebration from '../components/common/WinCelebration';
import MultiplierBanner from '../components/MultiplierBanner';
import BonusIntroModal from '../components/BonusIntroModal';
import BonusMultiplierRoller from '../components/BonusMultiplierRoller';
import GameMenuModal from '../components/GameMenuModal';
import StudioLoadingScreen from '../components/common/StudioLoadingScreen';
import OpeningModal from '../components/OpeningModal';
import ReplayScreen from '../components/ReplayScreen';
import { ExplosionItem } from '../components/common/ExplosionEffect';
import SeaBackdrop from '../components/scene/SeaBackdrop';
import FeatureBuyButton from '../components/scene/FeatureBuyButton';
import TurboToggle from '../components/scene/TurboToggle';
import CaptainCameo, { CaptainCameoState, CAMEO_DURATION_MS } from '../components/scene/CaptainCameo';
import {
  SymbolId,
  PlayMode,
  MODE_CONFIGS,
  playBonusFreeSpin,
  evaluateBonusSpinFrame,
  sampleBookSpin,
  rgsRoundToSpinResult,
  SpinResult,
  PaylineHit,
  BonusType,
  BonusSpinFrame,
  WildSurgeResult,
} from '../lib/slot-engine';
import { formatMoney, toSocialText, microToStandard } from '../lib/currency';
import { fetchRgsReplay, normalizeRgsUrl, rgsBetConfigToLevels, RgsReplay, rgsPlay, rgsEndRound } from '../lib/rgs-client';
import { soundManager } from '../lib/audio';
import { preloadGameAssets } from '../lib/preload-assets';
import { shouldShowCaptainReveal } from '../lib/captain-reveal';
import { advanceBonusPayoutProgress, createBonusPayoutProgress, sumLinePayouts } from '../lib/bonus-line-payout';
import WildSurgeMeter from '../components/common/WildSurgeMeter';
import WildSurgeAnnouncement from '../components/common/WildSurgeAnnouncement';
import RetriggerToast from '../components/common/RetriggerToast';
import bonusStartRanges from '../maths/bonus-multiplier-ranges.json';

// Default Bet Levels by Currency
const DEFAULT_BET_LEVELS: Record<string, number[]> = {
  USD: [0.1, 0.2, 0.4, 0.6, 0.8, 1.0, 1.5, 2.0, 3.0, 5.0, 10.0, 20.0, 50.0, 100.0],
  EUR: [0.1, 0.2, 0.4, 0.6, 0.8, 1.0, 1.5, 2.0, 3.0, 5.0, 10.0, 20.0, 50.0, 100.0],
  CAD: [0.1, 0.2, 0.4, 0.6, 0.8, 1.0, 1.5, 2.0, 3.0, 5.0, 10.0, 20.0, 50.0, 100.0],
  MXN: [2.0, 4.0, 8.0, 12.0, 16.0, 20.0, 30.0, 40.0, 60.0, 100.0, 200.0, 500.0, 1000.0],
  JPY: [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000],
  XSC: [0.1, 0.2, 0.4, 0.6, 0.8, 1.0, 1.5, 2.0, 3.0, 5.0, 10.0, 20.0, 50.0, 100.0],
  XEC: [0.1, 0.2, 0.4, 0.6, 0.8, 1.0, 1.5, 2.0, 3.0, 5.0, 10.0, 20.0, 50.0, 100.0],
  XGC: [1000, 2000, 5000, 10000, 20000, 50000, 100000, 250000, 500000, 1000000],
};

function getBonusStartMultiplier(scatterCount: number, frames?: BonusSpinFrame[]) {
  const savedStart = frames?.[0]?.multiplier;
  if (typeof savedStart === 'number' && Number.isFinite(savedStart)) return savedStart;
  const range = bonusStartRanges[String(scatterCount) as keyof typeof bonusStartRanges];
  return range?.min ?? bonusStartRanges['3'].min;
}
interface SpinTimingConfig {
  /** Initial spin travel before Reel 1 (index 0) stops */
  firstReelStopMs: number;
  /** Left-to-right stagger between subsequent reels (indices 1..4) */
  reelStaggerMs: number;
  /** Suspense anticipation duration per teased reel (2+ scatters) */
  teaseReelMs: number;
  /** Post-stop settle pause after Reel 5 stops before payline evaluation */
  postStopSettleMs: number;
  /** Slam-stop sequential left-to-right stagger between remaining unstopped reels */
  slamStopStaggerMs: number;
  /** Slam-stop deceleration & settle bounce pause after final reel stops */
  slamStopSettleMs: number;
  /** Minimum visible spin travel on Reel 1 before slam-stop begins cascading */
  slamStopMinTravelMs: number;
  /** Payline highlight step duration (100% identical in base, bonus & Wild Surge) */
  paylineStepMs: number;
  /** Pause before opening a Big Win celebration overlay */
  bigWinPreDelayMs: number;
  /** Pause before opening Bonus Intro modal after trigger spin */
  bonusIntroDelayMs: number;
  /** Pause for bonus retrigger toast */
  retriggerToastMs: number;
  /** Pause for Wild Surge finale announcement banner */
  wildSurgeAnnouncementMs: number;
  /** Pause between consecutive spins (Autoplay & Bonus Free Spins) on non-win */
  betweenSpinsNoWinMs: number;
  /** Pause between consecutive spins (Autoplay & Bonus Free Spins) on win */
  betweenSpinsWinMs: number;
  /** Pause before opening Bonus Total celebration after final bonus spin */
  bonusCompleteDelayMs: number;
  /** Captain scatter reveal choreography timings */
  captainRevealPreMs: number;
  captainRevealCutMs: number;
  captainRevealSettleMs: number;
}

/**
 * Single source of truth for spin & win cadence used identically in base game,
 * bonus free spins, and Wild Surge finale across Normal / Turbo / Super Turbo.
 */
const SPIN_TIMING: Record<SpinSpeedMode, SpinTimingConfig> = {
  normal: {
    firstReelStopMs: 560,
    reelStaggerMs: 145,       // 560 + 4×145 = 1140ms total 5-reel stop
    teaseReelMs: 1350,
    postStopSettleMs: 320,    // Matches full weighty 320ms landing bounce
    slamStopStaggerMs: 75,    // Smooth 75ms/reel left-to-right slam cascade (300ms for 5 reels)
    slamStopSettleMs: 200,    // Clean 200ms slam-stop landing settle
    slamStopMinTravelMs: 90,
    paylineStepMs: 1600,
    bigWinPreDelayMs: 850,
    bonusIntroDelayMs: 1200,
    retriggerToastMs: 1450,
    wildSurgeAnnouncementMs: 1350,
    betweenSpinsNoWinMs: 420,
    betweenSpinsWinMs: 650,
    bonusCompleteDelayMs: 850,
    captainRevealPreMs: 180,
    captainRevealCutMs: 820,
    captainRevealSettleMs: 950,
  },
  turbo: {
    firstReelStopMs: 370,
    reelStaggerMs: 90,        // 370 + 4×90 = 730ms total (~36% faster than normal)
    teaseReelMs: 820,
    postStopSettleMs: 240,    // Matches crisp weighty 240ms landing bounce
    slamStopStaggerMs: 70,    // Smooth 70ms/reel left-to-right slam cascade (280ms for 5 reels)
    slamStopSettleMs: 195,    // Clean 195ms slam-stop landing settle
    slamStopMinTravelMs: 80,
    paylineStepMs: 1050,
    bigWinPreDelayMs: 520,
    bonusIntroDelayMs: 800,
    retriggerToastMs: 950,
    wildSurgeAnnouncementMs: 900,
    betweenSpinsNoWinMs: 280,
    betweenSpinsWinMs: 420,
    bonusCompleteDelayMs: 580,
    captainRevealPreMs: 120,
    captainRevealCutMs: 620,
    captainRevealSettleMs: 720,
  },
  super_turbo: {
    firstReelStopMs: 280,
    reelStaggerMs: 55,        // 280 + 4×55 = 500ms total (fast arcade, clearly readable)
    teaseReelMs: 480,
    postStopSettleMs: 185,    // Matches crisp 185ms mini-bounce
    slamStopStaggerMs: 55,    // Matches super_turbo stagger (never slows down)
    slamStopSettleMs: 185,    // Clean 185ms slam-stop settle
    slamStopMinTravelMs: 70,
    paylineStepMs: 780,
    bigWinPreDelayMs: 360,
    bonusIntroDelayMs: 580,
    retriggerToastMs: 680,
    wildSurgeAnnouncementMs: 650,
    betweenSpinsNoWinMs: 190,
    betweenSpinsWinMs: 280,
    bonusCompleteDelayMs: 420,
    captainRevealPreMs: 90,
    captainRevealCutMs: 480,
    captainRevealSettleMs: 560,
  },
};

export default function SlotGamePage() {
  // 1. Session & Stake Engine Configuration
  const [sessionParams, setSessionParams] = useState({
    sessionId: 'demo-session-001',
    rgsUrl: '',
    currency: 'USD',
    lang: 'en',
    device: 'desktop',
    isSocial: false,
    isDemo: true,
    isReplay: false,
  });

  const [isLoading, setIsLoading] = useState(true);
  const [loadProgress, setLoadProgress] = useState(0);
  const [loadStatus, setLoadStatus] = useState('Preparing Sea Raider…');
  const [isOpeningOpen, setIsOpeningOpen] = useState(true);
  const [isRgsAuthenticated, setIsRgsAuthenticated] = useState(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [replayData, setReplayData] = useState<{ replay: RgsReplay; mode: PlayMode; amount: number } | null>(null);

  // 2. Wallet & Bet State
  const [balance, setBalance] = useState<number>(1000.0);
  const [betLevels, setBetLevels] = useState<number[]>(DEFAULT_BET_LEVELS.USD);
  const [currentBetIndex, setCurrentBetIndex] = useState<number>(5); // defaults to $1.00
  const [lastWin, setLastWin] = useState<number>(0);
  const [warningMessage, setWarningMessage] = useState<string | null>(null);

  // 3. Game & Reel Grid State
  const [activeMode, setActiveMode] = useState<PlayMode>('base');
  const [grid, setGrid] = useState<SymbolId[][]>([
    ['H1', 'L1', 'L4'],
    ['H3', 'WILD', 'L2'],
    ['H2', 'SCATTER', 'L3'],
    ['L2', 'H4', 'L5'],
    ['L5', 'H1', 'L1'],
  ]);
  const [spinningReels, setSpinningReels] = useState<boolean[]>([false, false, false, false, false]);
  const [teaseReels, setTeaseReels] = useState<boolean[]>([false, false, false, false, false]);
  const [landedScatterCount, setLandedScatterCount] = useState<number>(0);
  const [captainReveal, setCaptainReveal] = useState<{
    count: number;
    reel: number;
    row: number;
    phase: 'cut' | 'scatter';
  } | null>(null);
  const [winningHits, setWinningHits] = useState<PaylineHit[]>([]);
  const [activeHitIndex, setActiveHitIndex] = useState<number | null>(null);
  const [wildMultiplier, setWildMultiplier] = useState<number>(1);
  const [isSpinning, setIsSpinning] = useState<boolean>(false);
  const [isTurbo, setIsTurbo] = useState<boolean>(false);
  const [isSuperTurbo, setIsSuperTurbo] = useState<boolean>(false);
  const [isSlamStopping, setIsSlamStopping] = useState<boolean>(false);
  const spinSpeed: SpinSpeedMode = isSuperTurbo ? 'super_turbo' : isTurbo ? 'turbo' : 'normal';
  const spinSpeedRef = useRef<SpinSpeedMode>(spinSpeed);
  useEffect(() => {
    spinSpeedRef.current = spinSpeed;
  }, [spinSpeed]);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [mysteryText, setMysteryText] = useState<string | null>(null);

  // Captain swings in on decent (non big-win) wins.
  const [captainCameo, setCaptainCameo] = useState<CaptainCameoState | null>(null);
  const showCaptainCameo = useCallback((amount: number, multiple: number) => {
    setCaptainCameo((prev) => ({ id: (prev?.id ?? 0) + 1, amount, multiple }));
  }, []);
  useEffect(() => {
    if (!captainCameo) return;
    const t = setTimeout(() => setCaptainCameo(null), CAMEO_DURATION_MS);
    return () => clearTimeout(t);
  }, [captainCameo]);

  // 4. Particle Explosions
  const [explosions, setExplosions] = useState<ExplosionItem[]>([]);

  // 5. Autoplay State
  const [isAutoActive, setIsAutoActive] = useState<boolean>(false);
  const [autoSpinsRemaining, setAutoSpinsRemaining] = useState<number>(0);
  const [autoStopOnWin, setAutoStopOnWin] = useState<boolean>(false);
  const [autoStopOnFeature, setAutoStopOnFeature] = useState<boolean>(false);
  const [simulationRun, setSimulationRun] = useState<SimulationRun | null>(null);
  const [isSimulationBonusPreview, setIsSimulationBonusPreview] = useState(false);
  const [isSimulationSettlementPending, setIsSimulationSettlementPending] = useState(false);

  // 6. Free Spins Bonus State
  const [isBonusActive, setIsBonusActive] = useState<boolean>(false);
  const [bonusType, setBonusType] = useState<BonusType>('curse');
  const [bonusSpinsRemaining, setBonusSpinsRemaining] = useState<number>(0);
  const [bonusTotalSpins, setBonusTotalSpins] = useState<number>(0);
  const [bonusMultiplier, setBonusMultiplier] = useState<number>(1);
  const [bonusMultiplierRollId, setBonusMultiplierRollId] = useState(0);
  const [bonusMultiplierRollCue, setBonusMultiplierRollCue] = useState<'start' | 'rise' | 'hold' | null>(null);
  const [retriggerSpins, setRetriggerSpins] = useState<number>(0);
  const [bonusWildCount, setBonusWildCount] = useState(0);
  const [wildSurgeAnnouncement, setWildSurgeAnnouncement] = useState<{ wildCount: number; linesAwarded: number } | null>(null);
  const [wildSurgeFinaleActive, setWildSurgeFinaleActive] = useState(false);

  // Bonus Intro Popover State
  const [isBonusIntroOpen, setIsBonusIntroOpen] = useState<boolean>(false);
  const [isBonusMultiplierRollOpen, setIsBonusMultiplierRollOpen] = useState(false);
  const [pendingBonus, setPendingBonus] = useState<{
    bonusType: BonusType;
    scatterCount: number;
    spinsAwarded: number;
    startMultiplier: number;
  } | null>(null);

  // 7. Modals
  const [isEnhancersOpen, setIsEnhancersOpen] = useState<boolean>(false);
  const [isAutoOpen, setIsAutoOpen] = useState<boolean>(false);
  const [isPaytableOpen, setIsPaytableOpen] = useState<boolean>(false);
  const [isMenuOpen, setIsMenuOpen] = useState<boolean>(false);
  const [isCelebrationOpen, setIsCelebrationOpen] = useState<boolean>(false);
  const [celebrationAmount, setCelebrationAmount] = useState<number>(0);
  const [isCelebrationTotal, setIsCelebrationTotal] = useState<boolean>(false);
  const [isSkipBonusConfirmOpen, setIsSkipBonusConfirmOpen] = useState<boolean>(false);
  const [skipBonusHasBigWin, setSkipBonusHasBigWin] = useState<boolean>(false);

  const isExecutingRef = useRef<boolean>(false);
  const executeSpinRef = useRef<(mode?: PlayMode, previewOutcome?: SpinResult) => void>(() => { });
  const isBonusSpinExecutingRef = useRef<boolean>(false);
  const bonusSpinsRemainingRef = useRef<number>(0);
  const bonusAccumulatedWinRef = useRef<number>(0);
  const bonusMultiplierRef = useRef<number>(1);
  const bonusTotalSpinsRef = useRef<number>(0);
  const bonusSpinFramesRef = useRef<BonusSpinFrame[]>([]);
  const wildSurgeRef = useRef<WildSurgeResult | undefined>(undefined);
  const wildSurgePhaseRef = useRef<'pending' | 'announcement' | 'spin' | 'done'>('done');
  const bonusWildCountRef = useRef(0);
  const bonusTypeRef = useRef<BonusType>('curse');
  const bonusPayoutPrepaidRef = useRef<number>(0);
  const bonusLinePayoutTotalRef = useRef<number>(0);
  const bonusPayoutProgressRef = useRef(createBonusPayoutProgress(0, 0));
  const bonusPayoutBigWinRef = useRef<boolean>(false);
  const skipBonusNowRef = useRef<boolean>(false);
  const skipCurrentSpinRef = useRef<boolean>(false);
  const spinSkipWakeRef = useRef<(() => void) | null>(null);
  const spinPhaseRef = useRef<'idle' | 'fetching' | 'reels' | 'settling' | 'post'>('idle');
  const slamStopActiveRef = useRef<boolean>(false);
  const reelWaitWakeRef = useRef<((interruptedBySlam: boolean) => void) | null>(null);
  const strictWaitWakeRef = useRef<(() => void) | null>(null);
  const bonusNextSpinTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const usingRgsRef = useRef<boolean>(false);
  const runNextFreeSpinRef = useRef<() => void>(() => { });

  const waitOrSkip = useCallback((ms: number) => {
    if (skipCurrentSpinRef.current || ms <= 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        if (spinSkipWakeRef.current === wake) spinSkipWakeRef.current = null;
        resolve();
      }, ms);
      const wake = () => {
        clearTimeout(timer);
        if (spinSkipWakeRef.current === wake) spinSkipWakeRef.current = null;
        resolve();
      };
      spinSkipWakeRef.current = wake;
    });
  }, []);

  /**
   * Waits during active reel spin. Resolves `true` if woken early by a slam-stop
   * trigger, or `false` if the timer completed naturally (or bonus skip aborted).
   */
  const waitReelTimer = useCallback((ms: number, abortOnBonusSkip = false) => {
    if (abortOnBonusSkip && skipBonusNowRef.current) return Promise.resolve(false);
    if (slamStopActiveRef.current) return Promise.resolve(true);
    if (ms <= 0) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        if (reelWaitWakeRef.current === wake) reelWaitWakeRef.current = null;
        resolve(false);
      }, ms);
      const wake = (interruptedBySlam: boolean) => {
        clearTimeout(timer);
        if (reelWaitWakeRef.current === wake) reelWaitWakeRef.current = null;
        resolve(interruptedBySlam);
      };
      reelWaitWakeRef.current = wake;
    });
  }, []);

  /**
   * Unskippable smooth cadence wait used for the sequential slam-stop cascade
   * and final reel landing settle bounce. Only interrupted by an explicit Skip Bonus.
   */
  const waitStrict = useCallback((ms: number, abortOnBonusSkip = false) => {
    if ((abortOnBonusSkip && skipBonusNowRef.current) || ms <= 0) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        if (strictWaitWakeRef.current === wake) strictWaitWakeRef.current = null;
        resolve();
      }, ms);
      const wake = () => {
        clearTimeout(timer);
        if (strictWaitWakeRef.current === wake) strictWaitWakeRef.current = null;
        resolve();
      };
      if (abortOnBonusSkip) {
        strictWaitWakeRef.current = wake;
      }
    });
  }, []);

  const abortBonusWaits = useCallback(() => {
    if (bonusNextSpinTimerRef.current) {
      clearTimeout(bonusNextSpinTimerRef.current);
      bonusNextSpinTimerRef.current = null;
    }
    if (reelWaitWakeRef.current) {
      const wake = reelWaitWakeRef.current;
      reelWaitWakeRef.current = null;
      wake(false);
    }
    if (strictWaitWakeRef.current) {
      const wake = strictWaitWakeRef.current;
      strictWaitWakeRef.current = null;
      wake();
    }
    if (spinSkipWakeRef.current) {
      const wake = spinSkipWakeRef.current;
      spinSkipWakeRef.current = null;
      wake();
    }
  }, []);

  const requestSkipCurrentAnimation = useCallback(() => {
    const phase = spinPhaseRef.current;
    // Phase 1: Reels actively spinning — trigger smooth sequential slam-stop once (idempotent)
    if (phase === 'reels') {
      if (slamStopActiveRef.current) return;
      slamStopActiveRef.current = true;
      setIsSlamStopping(true);
      setTeaseReels([false, false, false, false, false]);
      if (reelWaitWakeRef.current) {
        const wake = reelWaitWakeRef.current;
        reelWaitWakeRef.current = null;
        wake(true);
      }
      return;
    }

    // While fetching or waiting on Reel 5's landing settle bounce, ignore extra clicks
    // so symbols never pop into win state mid-bounce and double-clicks stay safe.
    if (phase === 'fetching' || phase === 'settling') return;

    // Phase 2: Post-reel animations (payline stepping, captain reveal, retrigger toast)
    if (phase === 'post') {
      skipCurrentSpinRef.current = true;
      if (spinSkipWakeRef.current) {
        const wake = spinSkipWakeRef.current;
        spinSkipWakeRef.current = null;
        wake();
      }
    }
  }, []);

  /**
   * Unified 5-reel spin, stop, tease, slam-stop cascade, and settle sequence.
   * Shared 100% identically across base game, bonus free spins, and Wild Surge finale.
   */
  const animateReelStops = useCallback(
    async ({
      targetGrid,
      stagedScatter = null,
      enableScatterTease = false,
      nearMissMode = false,
      abortOnBonusSkip = false,
      onAllReelsStopped,
    }: {
      targetGrid: SymbolId[][];
      stagedScatter?: { reel: number; row: number } | null;
      enableScatterTease?: boolean;
      nearMissMode?: boolean;
      abortOnBonusSkip?: boolean;
      onAllReelsStopped?: () => void;
    }): Promise<{ aborted: boolean; landedScatters: number; wasSlamStopped: boolean }> => {
      const initialSpeed = spinSpeedRef.current;

      slamStopActiveRef.current = false;
      setIsSlamStopping(false);
      skipCurrentSpinRef.current = false;
      spinPhaseRef.current = 'reels';
      const spinStartAt = performance.now();

      setLandedScatterCount(0);
      setSpinningReels([true, true, true, true, true]);
      setTeaseReels([false, false, false, false, false]);
      soundManager.startReelSpin(initialSpeed !== 'normal');

      let currentScatters = 0;
      let teaseActive = false;

      for (let reelIdx = 0; reelIdx < 5; reelIdx++) {
        if (abortOnBonusSkip && skipBonusNowRef.current) {
          spinPhaseRef.current = 'idle';
          slamStopActiveRef.current = false;
          setIsSlamStopping(false);
          return { aborted: true, landedScatters: currentScatters, wasSlamStopped: false };
        }

        const timing = SPIN_TIMING[spinSpeedRef.current];

        if (slamStopActiveRef.current) {
          // Smooth, controlled left-to-right slam-stop finish across remaining reels
          const cascadeWait = reelIdx === 0
            ? Math.max(0, timing.slamStopMinTravelMs - (performance.now() - spinStartAt))
            : timing.slamStopStaggerMs;
          await waitStrict(cascadeWait, abortOnBonusSkip);
        } else {
          let reelDelay: number;
          if (reelIdx === 0) {
            reelDelay = timing.firstReelStopMs;
          } else if (!teaseActive) {
            reelDelay = timing.reelStaggerMs;
          } else {
            reelDelay = timing.teaseReelMs;
            soundManager.playTeaseRiser(reelDelay / 1000);
            soundManager.playTeaseHeartbeat();
          }

          const interruptedBySlam = await waitReelTimer(reelDelay, abortOnBonusSkip);
          if (interruptedBySlam && reelIdx === 0) {
            const remainingMinTravel = Math.max(
              0,
              timing.slamStopMinTravelMs - (performance.now() - spinStartAt)
            );
            if (remainingMinTravel > 0) {
              await waitStrict(remainingMinTravel, abortOnBonusSkip);
            }
          }
        }

        if (abortOnBonusSkip && skipBonusNowRef.current) {
          spinPhaseRef.current = 'idle';
          slamStopActiveRef.current = false;
          setIsSlamStopping(false);
          return { aborted: true, landedScatters: currentScatters, wasSlamStopped: slamStopActiveRef.current };
        }

        // Stop this reel & clear its tease highlight
        setSpinningReels((prev) => {
          const next = [...prev];
          next[reelIdx] = false;
          return next;
        });
        setTeaseReels((prev) => {
          const next = [...prev];
          next[reelIdx] = false;
          return next;
        });

        // Snap symbols into place (holding back staged scatter behind a natural decoy when booked)
        const isStagedScatterReel = stagedScatter?.reel === reelIdx;
        const landedColumn = [...targetGrid[reelIdx]];
        if (isStagedScatterReel && stagedScatter) {
          const royalDecoys: SymbolId[] = ['L1', 'L2', 'L3', 'L4', 'L5'];
          const decoy =
            royalDecoys.find((sym) => !landedColumn.includes(sym)) ??
            royalDecoys[(reelIdx + stagedScatter.row) % royalDecoys.length];
          landedColumn[stagedScatter.row] = decoy;
        }
        setGrid((prev) => {
          const next = [...prev];
          next[reelIdx] = landedColumn;
          return next;
        });

        soundManager.playReelStop(reelIdx);

        if (enableScatterTease) {
          const colScatters = landedColumn.filter((s) => s === 'SCATTER').length;
          if (colScatters > 0) {
            currentScatters += colScatters;
            setLandedScatterCount(currentScatters);
            if (currentScatters >= 3) {
              soundManager.playGrandScatterBell(currentScatters);
            } else {
              soundManager.playScatterLand(currentScatters);
            }
          }

          if (
            !slamStopActiveRef.current &&
            (currentScatters >= 2 || (nearMissMode && currentScatters >= 1)) &&
            reelIdx < 4
          ) {
            teaseActive = true;
            setTeaseReels((prev) => {
              const next = [...prev];
              for (let r = reelIdx + 1; r < 5; r++) next[r] = true;
              return next;
            });
          }
        }
      }

      // All 5 reels have stopped: allow HUD updates (e.g. bonus multiplier/wild count)
      // to animate in sync while Reel 5 completes its smooth landing bounce settle.
      spinPhaseRef.current = 'settling';
      onAllReelsStopped?.();

      const wasSlamStopped = slamStopActiveRef.current;
      const settleTiming = SPIN_TIMING[spinSpeedRef.current];
      const settleMs = wasSlamStopped ? settleTiming.slamStopSettleMs : settleTiming.postStopSettleMs;
      await waitStrict(settleMs, abortOnBonusSkip);

      setTeaseReels([false, false, false, false, false]);
      slamStopActiveRef.current = false;
      setIsSlamStopping(false);
      skipCurrentSpinRef.current = false;

      if (abortOnBonusSkip && skipBonusNowRef.current) {
        spinPhaseRef.current = 'idle';
        return { aborted: true, landedScatters: currentScatters, wasSlamStopped };
      }

      spinPhaseRef.current = 'post';
      return { aborted: false, landedScatters: currentScatters, wasSlamStopped };
    },
    [waitReelTimer, waitStrict]
  );

  // Robust Autoplay Refs to prevent stale closure loops
  const isAutoActiveRef = useRef<boolean>(false);
  const autoSpinsRemainingRef = useRef<number>(0);
  const autoStopOnWinRef = useRef<boolean>(false);
  const autoStopOnFeatureRef = useRef<boolean>(false);
  const autoResumeAfterCelebrationRef = useRef<boolean>(false);
  const celebrationPendingRef = useRef<boolean>(false);
  const isSimulationRunRef = useRef<boolean>(false);
  const isSimulationBonusPreviewRef = useRef<boolean>(false);
  const simulationRunRef = useRef<SimulationRun | null>(null);
  const simulationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const simulationTickRef = useRef<() => void>(() => { });
  const simulationModeRef = useRef<PlayMode>('base');
  const simulationStopBonusesRef = useRef<BonusType[]>([]);

  const stopAutoplay = useCallback((reason = 'Stopped by player.') => {
    if (simulationTimerRef.current) clearTimeout(simulationTimerRef.current);
    simulationTimerRef.current = null;
    isAutoActiveRef.current = false;
    autoSpinsRemainingRef.current = 0;
    setIsAutoActive(false);
    setAutoSpinsRemaining(0);
    if (isSimulationRunRef.current) {
      isSimulationRunRef.current = false;
      setSimulationRun((current) => {
        if (!current) return current;
        const finished = { ...current, isRunning: false, isPaused: false, stopReason: reason };
        simulationRunRef.current = finished;
        return finished;
      });
    }
  }, []);

  const settlePausedSimulation = useCallback((reason: string) => {
    const current = simulationRunRef.current;
    if (!current?.isPaused || current.foundBonus) return;
    const hasMoreSpins = autoSpinsRemainingRef.current > 0;
    const settled: SimulationRun = {
      ...current,
      isRunning: false,
      isPaused: hasMoreSpins,
      stopReason: hasMoreSpins ? reason : 'Voyage complete.',
    };
    simulationRunRef.current = settled;
    setSimulationRun(settled);
    isSimulationRunRef.current = false;
  }, []);

  // Current Bet Value
  const currentBet = betLevels[currentBetIndex] || 1.0;
  const currentModeConfig = MODE_CONFIGS[activeMode];
  const totalSpinCost = currentBet * currentModeConfig.costMultiplier;
  // Lanterns blaze while a win is on the board, and hardest during celebrations.
  const isWinShowing = winningHits.length > 0 && lastWin > 0;
  const sceneGlow = isCelebrationOpen ? 1 : isWinShowing ? (lastWin >= totalSpinCost * 10 ? 0.9 : 0.6) : 0;

  // Add Particle Explosion
  const triggerExplosion = useCallback(
    (xPercent: number, yPercent: number, type: 'wild' | 'bigwin', label?: string) => {
      const id = `${Date.now()}-${Math.random()}`;
      setExplosions((prev) => [...prev, { id, xPercent, yPercent, type, label }]);
    },
    []
  );

  const handleExplosionComplete = useCallback((id: string) => {
    setExplosions((prev) => prev.filter((e) => e.id !== id));
  }, []);

  // ----------------------------------------------------
  // Initialize Session & Authenticate (Stake Engine [181])
  // ----------------------------------------------------
  useEffect(() => {
    soundManager.startMusic();

    const unlockAudio = () => {
      soundManager.startMusic();
    };

    window.addEventListener('pointerdown', unlockAudio, { once: true });
    window.addEventListener('keydown', unlockAudio, { once: true });

    return () => {
      window.removeEventListener('pointerdown', unlockAudio);
      window.removeEventListener('keydown', unlockAudio);
    };
  }, []);

  useEffect(() => {
    const initTimer = setTimeout(() => {
      const finishLoading = () => {
        void preloadGameAssets((percent, label) => {
          setLoadProgress(percent);
          setLoadStatus(label);
        })
          .then(() => setIsLoading(false))
          .catch((error) => {
            setConnectionError(error instanceof Error ? error.message : 'Game assets could not be loaded.');
            setIsLoading(false);
          });
      };
      const params = new URLSearchParams(window.location.search);
      const sessionId = params.get('sessionID') || 'demo-session-001';
      const rgsUrlParam = params.get('rgs_url') || '';
      const currencyParam = params.get('currency')?.toUpperCase() || 'USD';
      const langParam = params.get('lang') || 'en';
      const deviceParam = params.get('device') || 'desktop';
      const socialParam = params.get('social') === 'true' || ['XSC', 'XGC', 'XEC'].includes(currencyParam);
      const demoParam = params.get('demo') !== 'false';
      const replayParam = params.get('replay') === 'true';

      setSessionParams({
        sessionId,
        rgsUrl: rgsUrlParam,
        currency: currencyParam,
        lang: langParam,
        device: deviceParam,
        isSocial: socialParam,
        isDemo: demoParam,
        isReplay: replayParam,
      });

      const levels = DEFAULT_BET_LEVELS[currencyParam] || DEFAULT_BET_LEVELS.USD;
      setBetLevels(levels);
      setCurrentBetIndex(Math.min(5, levels.length - 1));

      if (currencyParam === 'XGC') {
        setBalance(5000000);
      } else if (currencyParam === 'JPY') {
        setBalance(100000);
      } else {
        setBalance(1000.0);
      }

      if (replayParam) {
        const requestedMode = params.get('mode') as PlayMode | null;
        const supportedMode = requestedMode && Object.prototype.hasOwnProperty.call(MODE_CONFIGS, requestedMode) ? requestedMode : null;
        const amount = Number(params.get('amount'));
        const replayAmount = Number.isSafeInteger(amount) && amount > 0 ? amount : 1_000_000;
        if (!supportedMode || !params.get('game') || !params.get('version') || !params.get('event') || !rgsUrlParam) {
          setConnectionError(toSocialText('This replay link is incomplete or invalid.', socialParam));
          finishLoading();
          return;
        }
        fetchRgsReplay({ rgsUrl: rgsUrlParam, game: params.get('game')!, version: params.get('version')!, mode: supportedMode, event: params.get('event')! })
          .then((replay) => {
            setReplayData({ replay, mode: supportedMode, amount: replayAmount });
            finishLoading();
          })
          .catch((err) => {
            setConnectionError(toSocialText(err instanceof Error ? err.message : 'Replay could not be loaded.', socialParam));
            finishLoading();
          });
        return;
      }

      if (rgsUrlParam) {
        let normalizedUrl: string;
        let authErrorIsSocial = socialParam;
        try {
          normalizedUrl = normalizeRgsUrl(rgsUrlParam);
        } catch (error) {
          setConnectionError(toSocialText(error instanceof Error ? error.message : 'Invalid RGS URL.', socialParam));
          finishLoading();
          return;
        }
        fetch(`${normalizedUrl}/wallet/authenticate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionID: sessionId }),
        })
          .then((res) => {
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return res.json();
          })
          .then((data) => {
            const config = data.config || {};
            const socialFromRgs = Boolean(config.jurisdiction?.socialCasino);
            authErrorIsSocial = socialParam || socialFromRgs;
            setSessionParams((current) => ({ ...current, isSocial: current.isSocial || socialFromRgs }));
            const openRound = data.round?.active ? data.round : undefined;
            const activeAmountMicro = openRound?.amount != null ? Number(openRound.amount) : undefined;
            if (openRound && (!Number.isSafeInteger(activeAmountMicro) || activeAmountMicro! <= 0)) {
              throw new Error('The active RGS round did not include its bet amount, so it cannot be resumed safely.');
            }
            const configured = rgsBetConfigToLevels(config, activeAmountMicro);
            setIsRgsAuthenticated(true);
            const authCurrency = String(data.balance?.currency || currencyParam).toUpperCase();
            setSessionParams((current) => ({ ...current, currency: authCurrency, isSocial: current.isSocial || socialFromRgs }));
            const authenticatedBalance = typeof data.balance === 'number'
              ? data.balance
              : typeof data.balance?.amount === 'number'
                ? data.balance.amount
                : undefined;
            if (authenticatedBalance !== undefined) {
              setBalance(microToStandard(authenticatedBalance));
            }
            setBetLevels(configured.levels);
            setCurrentBetIndex(configured.defaultIndex);
            if (openRound) {
              const rawRoundState = openRound.state || openRound.events || [];
              const roundEvents = (Array.isArray(rawRoundState) ? rawRoundState
                : rawRoundState && typeof rawRoundState === 'object' && Array.isArray((rawRoundState as { events?: unknown[] }).events)
                  ? (rawRoundState as { events: unknown[] }).events
                  : []) as Array<{ mode?: string }>;
              const responseMode = openRound.mode || roundEvents.find((event) => event?.mode)?.mode;
              const activeMode = (responseMode && Object.prototype.hasOwnProperty.call(MODE_CONFIGS, responseMode) ? responseMode : 'base') as PlayMode;
              const resumed = rgsRoundToSpinResult(openRound, activeMode, microToStandard(activeAmountMicro!));
              bonusSpinFramesRef.current = resumed.bonusSpinFrames ? [...resumed.bonusSpinFrames] : [];
              wildSurgeRef.current = resumed.wildSurge;
              wildSurgePhaseRef.current = resumed.wildSurge ? 'pending' : 'done';
              bonusWildCountRef.current = 0;
              setBonusWildCount(0);
              bonusLinePayoutTotalRef.current = (resumed.bonusSpinFrames || []).reduce(
                (sum, frame) => {
                  const evaluated = evaluateBonusSpinFrame(frame, microToStandard(activeAmountMicro!));
                  return sum + evaluated.spinWin;
                },
                0
              );
              if (resumed.wildSurge?.linesAwarded) {
                const evaluatedSurge = evaluateBonusSpinFrame(
                  resumed.wildSurge.frame,
                  microToStandard(activeAmountMicro!),
                );
                bonusLinePayoutTotalRef.current += evaluatedSurge.spinWin;
              }
              bonusPayoutProgressRef.current = createBonusPayoutProgress(bonusLinePayoutTotalRef.current, resumed.totalWin);
              setActiveMode(activeMode);
              setGrid(resumed.grid);
              setWinningHits(resumed.lineHits);
              setLastWin(resumed.bonusTriggered ? 0 : resumed.totalWin);
              usingRgsRef.current = true;
              if (resumed.bonusTriggered && resumed.bonusType) {
                if (authenticatedBalance !== undefined) {
                  setBalance(Math.max(0, microToStandard(authenticatedBalance) - resumed.totalWin));
                }
                bonusPayoutPrepaidRef.current = resumed.totalWin;
                bonusPayoutBigWinRef.current = resumed.totalWin >= microToStandard(activeAmountMicro!) * MODE_CONFIGS[activeMode].costMultiplier * 5;
                setPendingBonus({
                  bonusType: resumed.bonusType,
                  scatterCount: resumed.scatterCount,
                  spinsAwarded: resumed.bonusSpinsAwarded,
                  startMultiplier: getBonusStartMultiplier(resumed.scatterCount, resumed.bonusSpinFrames),
                });
                setIsBonusIntroOpen(true);
              } else if (resumed.totalWin > 0) {
                setCelebrationAmount(resumed.totalWin);
                setIsCelebrationTotal(true);
                setIsCelebrationOpen(true);
                rgsEndRound({ rgsUrl: normalizedUrl, sessionID: sessionId })
                  .then((ended) => { if (ended.balance !== undefined) setBalance(ended.balance); })
                  .catch(() => { });
              }
            }
            finishLoading();
          })
          .catch((err) => {
            setIsRgsAuthenticated(false);
            setConnectionError(toSocialText(
              `Unable to authenticate with the Remote Game Server: ${err instanceof Error ? err.message : 'connection failed'}. Check the session or try again.`,
              authErrorIsSocial
            ));
            finishLoading();
          });
      } else {
        setTimeout(finishLoading, 500);
      }
    }, 0);

    return () => clearTimeout(initTimer);
  }, []);

  // ----------------------------------------------------
  // Cycle active payline highlights
  useEffect(() => {
    // During a spin, the spin/bonus sequence controls the active line and its
    // readable hold time. Do not let the idle-cycle timer override that pace.
    if (isSpinning) return;
    if (winningHits.length === 0) {
      const t = setTimeout(() => setActiveHitIndex(null), 0);
      return () => clearTimeout(t);
    }
    if (winningHits.length === 1) {
      const t = setTimeout(() => setActiveHitIndex(0), 0);
      return () => clearTimeout(t);
    }

    let currentIndex = 0;
    const initialT = setTimeout(() => setActiveHitIndex(0), 0);
    const interval = setInterval(() => {
      currentIndex = (currentIndex + 1) % winningHits.length;
      setActiveHitIndex(currentIndex);
    }, 2100);

    return () => {
      clearTimeout(initialT);
      clearInterval(interval);
    };
  }, [winningHits, isSpinning]);

  const handleIncreaseBet = () => {
    if (currentBetIndex < betLevels.length - 1) {
      setCurrentBetIndex(currentBetIndex + 1);
      soundManager.playSpinClick(1.2);
    }
  };

  const handleDecreaseBet = () => {
    if (currentBetIndex > 0) {
      setCurrentBetIndex(currentBetIndex - 1);
      soundManager.playSpinClick(0.9);
    }
  };

  // ----------------------------------------------------
  // Execute a Regular or Enhancer Spin with Proper Buildup
  // ----------------------------------------------------
  const executeSpin = useCallback(
    async (overrideMode?: PlayMode, previewOutcome?: SpinResult) => {
      const modeToUse = overrideMode || activeMode;
      const config = MODE_CONFIGS[modeToUse];
      const spinCost = currentBet * config.costMultiplier;

      // Stake Engine Rule [222]: Insufficient balance check
      const isBonusPreview = Boolean(previewOutcome);
      if (!isBonusPreview && balance < spinCost) {
        setWarningMessage(
          toSocialText(
            `Insufficient balance for ${config.name} (${formatMoney(spinCost, sessionParams.currency)}). Please lower bet.`,
            sessionParams.isSocial
          )
        );
        setTimeout(() => setWarningMessage(null), 3500);
        stopAutoplay();
        return;
      }

      if (isExecutingRef.current) return;
      if (isBonusIntroOpen || pendingBonus || isBonusActive || isCelebrationOpen || isMenuOpen || isPaytableOpen || isEnhancersOpen || isAutoOpen || isSkipBonusConfirmOpen) return;
      isExecutingRef.current = true;
      spinPhaseRef.current = 'fetching';
      skipCurrentSpinRef.current = false;
      setIsSpinning(true);
      setWinningHits([]);
      setActiveHitIndex(null);
      setWildMultiplier(1);
      setLastWin(0);
      setMysteryText(null);
      setLandedScatterCount(0);
      bonusPayoutPrepaidRef.current = 0;
      bonusPayoutBigWinRef.current = false;

      const useRgs = Boolean(sessionParams.rgsUrl) && (!isBonusPreview || isSimulationBonusPreviewRef.current);
      usingRgsRef.current = useRgs;

      let outcome: SpinResult;
      try {
        if (previewOutcome) {
          outcome = previewOutcome;
        } else if (useRgs) {
          // Stake RGS is source of truth for debit + published math outcome
          const play = await rgsPlay({
            rgsUrl: sessionParams.rgsUrl,
            sessionID: sessionParams.sessionId,
            baseBet: currentBet,
            mode: modeToUse,
          });
          outcome = rgsRoundToSpinResult(play.round, modeToUse, currentBet, true);
          // Keep the feature return out of the visible wallet until the bonus
          // has completed and /end-round settles the booked total.
          if (outcome.bonusTriggered) setBalance((prev) => Math.max(0, prev - spinCost));
          else if (play.balance !== undefined) setBalance(play.balance);
          else setBalance((prev) => Math.max(0, prev - spinCost));
        } else {
          // Local/demo: sample the same weighted books uploaded to Stake
          if (!isBonusPreview) setBalance((prev) => Math.max(0, prev - spinCost));
          outcome = sampleBookSpin(modeToUse, currentBet);
        }
      } catch (err) {
        spinPhaseRef.current = 'idle';
        isExecutingRef.current = false;
        setIsSpinning(false);
        setWarningMessage(
          toSocialText(err instanceof Error ? err.message : 'Spin failed. Please try again.', sessionParams.isSocial)
        );
        setTimeout(() => setWarningMessage(null), 3500);
        stopAutoplay();
        return;
      }

      // Stage one scatter that is already part of the booked result. The reel
      // briefly lands without it, then the captain reveals it with a sword slash.
      const bookedScatterCells = outcome.grid.flatMap((column, reel) =>
        column.flatMap((symbol, row) => symbol === 'SCATTER' ? [{ reel, row }] : [])
      );
      const stagedScatter = outcome.bonusTriggered && shouldShowCaptainReveal(outcome.grid) && bookedScatterCells.length >= 3
        ? bookedScatterCells[Math.min(4, bookedScatterCells.length - 1)]
        : null;
      let captainRevealShown = false;

      const nearMissMode = modeToUse === 'bonus_chance' || modeToUse === 'unknown_extreme';
      const reelResult = await animateReelStops({
        targetGrid: outcome.grid,
        stagedScatter,
        enableScatterTease: true,
        nearMissMode,
      });
      let currentScatters = reelResult.landedScatters;

      // Only on ~30% of bonus boards (stagedScatter !== null): the final scatter
      // was held back behind a decoy symbol. Once reels settle, Swashbuckler leaps in,
      // slashes that decoy cleanly in two, and reveals the Scatter underneath.
      // On the other ~70% of bonus boards, all scatters land naturally with no pirate cut.
      if (stagedScatter) {
        captainRevealShown = true;
        const revealTiming = SPIN_TIMING[spinSpeedRef.current];
        await waitOrSkip(revealTiming.captainRevealPreMs);
        setCaptainReveal({ count: outcome.scatterCount, reel: stagedScatter.reel, row: stagedScatter.row, phase: 'cut' });
        soundManager.playTeaseRiser(0.45);
        await waitOrSkip(revealTiming.captainRevealCutMs);
        setCaptainReveal({ count: outcome.scatterCount, reel: stagedScatter.reel, row: stagedScatter.row, phase: 'scatter' });
        triggerExplosion((stagedScatter.reel + 0.5) * 20, (stagedScatter.row + 0.5) * 33.33, 'wild');
        setGrid((prev) => {
          const next = [...prev];
          next[stagedScatter.reel] = outcome.grid[stagedScatter.reel];
          return next;
        });
        currentScatters += 1;
        setLandedScatterCount(currentScatters);
        soundManager.playGrandScatterBell(currentScatters);
        await waitOrSkip(revealTiming.captainRevealSettleMs);
        setCaptainReveal(null);
      }

      // All 5 reels have stopped & settled cleanly! Complete spin evaluation.
      setTeaseReels([false, false, false, false, false]);
      if (!captainRevealShown) setCaptainReveal(null);

      const isBigWinOutcome =
        outcome.totalWin >= currentBet * 100 ||
        outcome.totalWin / spinCost >= 30 ||
        outcome.isMaxWin;

      // Handle win — published books already include full feature value when a bonus triggers.
      if (outcome.totalWin > 0) {
        // Bonus totals are revealed connection by connection below; standard
        // outcomes continue to show their complete booked win immediately.
        setLastWin(outcome.bonusTriggered ? 0 : outcome.totalWin);
        setWinningHits(outcome.lineHits);
        setWildMultiplier(outcome.wildMultiplier);
        // Bring Swashbuckler out to celebrate notable base-game wins (>= 3x bet; guaranteed >= 5x)
        if (
          !outcome.bonusTriggered &&
          !isBigWinOutcome &&
          outcome.totalWin >= currentBet * 3 &&
          (outcome.totalWin >= currentBet * 5 || Math.random() < 0.65)
        ) {
          showCaptainCameo(outcome.totalWin, outcome.totalWin / currentBet);
        }
        if (outcome.bonusTriggered) {
          let bonusLineWins = (outcome.bonusSpinFrames || []).reduce((sum, frame) => {
            const evaluated = evaluateBonusSpinFrame(frame, currentBet);
            return sum + sumLinePayouts(evaluated.lineHits);
          }, 0);
          if (outcome.wildSurge?.linesAwarded) {
            const evaluatedSurge = evaluateBonusSpinFrame(outcome.wildSurge.frame, currentBet);
            bonusLineWins += sumLinePayouts(evaluatedSurge.lineHits);
          }
          bonusLinePayoutTotalRef.current = bonusLineWins;
          bonusPayoutProgressRef.current = createBonusPayoutProgress(bonusLineWins, outcome.totalWin);
        } else {
          bonusLinePayoutTotalRef.current = 0;
        }

        skipCurrentSpinRef.current = false;
        for (let idx = 0; idx < outcome.lineHits.length; idx++) {
          setActiveHitIndex(idx);
          if (!skipCurrentSpinRef.current) {
            soundManager.playLineWin(idx);
            await waitOrSkip(SPIN_TIMING[spinSpeedRef.current].paylineStepMs);
          }
        }

        if (outcome.bonusTriggered) {
          // Prepaid: free-spin sequence is cosmetic; do not credit again at bonus end.
          bonusPayoutPrepaidRef.current = outcome.totalWin;
          bonusSpinFramesRef.current = outcome.bonusSpinFrames ? [...outcome.bonusSpinFrames] : [];
          wildSurgeRef.current = outcome.wildSurge;
          wildSurgePhaseRef.current = outcome.wildSurge ? 'pending' : 'done';
          bonusWildCountRef.current = 0;
          setBonusWildCount(0);
          // Treat a booked return of at least 5x the feature cost as a big win
          // for the skip confirmation, including the guaranteed 5-scatter floor.
          bonusPayoutBigWinRef.current = outcome.totalWin >= spinCost * 5;
        } else if (!useRgs && !isBonusPreview) {
          setBalance((prev) => prev + outcome.totalWin);
        }
        if (isBigWinOutcome && !outcome.bonusTriggered) {
          await waitOrSkip(SPIN_TIMING[spinSpeedRef.current].bigWinPreDelayMs);
          setIsCelebrationTotal(false);
          setCelebrationAmount(outcome.totalWin);
          celebrationPendingRef.current = true;
          setIsCelebrationOpen(true);
          soundManager.playWin(true);
        } else if (!outcome.bonusTriggered) {
          soundManager.playWin(false);
        }

        // Rule [221]: finalize winning round on Stake (skip if bonus intro will play — end after feature)
        if (useRgs && !outcome.bonusTriggered) {
          try {
            const ended = await rgsEndRound({
              rgsUrl: sessionParams.rgsUrl,
              sessionID: sessionParams.sessionId,
            });
            if (ended.balance !== undefined) setBalance(ended.balance);
          } catch {
            /* non-fatal for UX; wallet may still settle */
          }
        }
      } else {
        setWinningHits([]);
        setLastWin(0);
      }

      setIsSpinning(false);
      spinPhaseRef.current = 'idle';
      // Hold the input lock until the awarded bonus is entered.
      isExecutingRef.current = Boolean(outcome.bonusTriggered);

      // Mystery text if Unknown Bonus or Extreme (only if bonus not triggered)
      if (outcome.mysteryOutcomeText && !outcome.bonusTriggered) {
        setMysteryText(outcome.mysteryOutcomeText);
      } else if (outcome.bonusTriggered) {
        setMysteryText(null);
      }

      // Trigger Bonus Free Spins Intro Screen if awarded!
      if (outcome.bonusTriggered && outcome.bonusType) {
        const introDelay = SPIN_TIMING[spinSpeedRef.current].bonusIntroDelayMs;
        setTimeout(() => {
          const finalScatters =
            currentScatters >= 3
              ? currentScatters
              : outcome.bonusType === 'ethereal'
                ? 6
                : outcome.bonusType === 'legend'
                  ? 5
                  : outcome.bonusType === 'ghost'
                    ? 4
                    : 3;
          setPendingBonus({
            bonusType: outcome.bonusType!,
            scatterCount: finalScatters,
            spinsAwarded: Math.max(10, outcome.bonusSpinsAwarded || 10),
            startMultiplier: getBonusStartMultiplier(finalScatters, outcome.bonusSpinFrames),
          });
          setIsBonusIntroOpen(true);
        }, introDelay);
      }

      // Autoplay loop continuation using robust refs
      if (isAutoActiveRef.current) {
        if (autoStopOnWinRef.current && outcome.totalWin > 0) {
          stopAutoplay();
        } else if (autoStopOnFeatureRef.current && outcome.bonusTriggered) {
          stopAutoplay();
        } else if (
          isSimulationRunRef.current &&
          outcome.bonusTriggered &&
          outcome.bonusType &&
          simulationStopBonusesRef.current.includes(outcome.bonusType)
        ) {
          // Keep the session alive but paused so the player can choose to play
          // this bonus before continuing the remaining real spins.
          autoSpinsRemainingRef.current -= 1;
          setAutoSpinsRemaining(autoSpinsRemainingRef.current);
          isAutoActiveRef.current = false;
          setIsAutoActive(false);
          setSimulationRun((current) => {
            if (!current) return current;
            const remaining = autoSpinsRemainingRef.current;
            const paused = {
              ...current,
              isRunning: false,
              isPaused: remaining > 0,
              stopReason: `${outcome.scatterCount} scatter bonus reached.`,
            };
            simulationRunRef.current = paused;
            return paused;
          });
          if (autoSpinsRemainingRef.current <= 0) isSimulationRunRef.current = false;
        } else if (outcome.bonusTriggered) {
          // Count the trigger wager now, then resume remaining auto spins
          // after the bonus total screen is dismissed.
          autoSpinsRemainingRef.current -= 1;
          setAutoSpinsRemaining(autoSpinsRemainingRef.current);
          if (autoSpinsRemainingRef.current <= 0) stopAutoplay('Voyage complete.');
        } else if (autoSpinsRemainingRef.current > 1) {
          autoSpinsRemainingRef.current -= 1;
          setAutoSpinsRemaining(autoSpinsRemainingRef.current);
          if (isBigWinOutcome && !outcome.bonusTriggered && celebrationPendingRef.current) {
            // The celebration owns the pause. Resume only after the player closes it.
            autoResumeAfterCelebrationRef.current = true;
          } else {
            const nextTiming = SPIN_TIMING[spinSpeedRef.current];
            const pauseTime = outcome.totalWin > 0
              ? nextTiming.betweenSpinsWinMs
              : nextTiming.betweenSpinsNoWinMs;
            setTimeout(() => {
              if (isAutoActiveRef.current && !isBonusActive) executeSpinRef.current();
            }, pauseTime);
          }
        } else {
          stopAutoplay('Voyage complete.');
        }
      }
    },
    [
      activeMode,
      balance,
      currentBet,
      isMenuOpen,
      isPaytableOpen,
      isEnhancersOpen,
      isAutoOpen,
      isSkipBonusConfirmOpen,
      sessionParams,
      isBonusActive,
      isBonusIntroOpen,
      pendingBonus,
      isCelebrationOpen,
      animateReelStops,
      stopAutoplay,
      showCaptainCameo,
      triggerExplosion,
      waitOrSkip,
    ]
  );

  // Sync ref with latest executeSpin callback
  useEffect(() => {
    executeSpinRef.current = executeSpin;
  }, [executeSpin]);

  // ----------------------------------------------------
  // Spacebar Keydown Listener (Stake Engine [228])
  // ----------------------------------------------------
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        if (e.repeat || (e.target instanceof HTMLElement && (e.target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)))) return;
        if (isSpinning || isExecutingRef.current || isBonusSpinExecutingRef.current) {
          requestSkipCurrentAnimation();
          return;
        }
        if (
          !isOpeningOpen &&
          !isSpinning &&
          !isAutoActive &&
          !isBonusActive &&
          !isBonusIntroOpen &&
          !pendingBonus &&
          !isMenuOpen &&
          !isSkipBonusConfirmOpen &&
          !isEnhancersOpen &&
          !isAutoOpen &&
          !isPaytableOpen &&
          !isCelebrationOpen
        ) {
          executeSpin();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpeningOpen,
    isSpinning,
    isAutoActive,
    isBonusActive,
    isBonusIntroOpen,
    pendingBonus,
    isMenuOpen,
    isSkipBonusConfirmOpen,
    isEnhancersOpen,
    isAutoOpen,
    isPaytableOpen,
    isCelebrationOpen,
    executeSpin,
    requestSkipCurrentAnimation,
  ]);
  // ----------------------------------------------------
  // Controlled Sequential Free Spins Executor (100% speed parity with base game)
  // ----------------------------------------------------
  const runNextFreeSpin = useCallback(async () => {
    if (skipBonusNowRef.current) return;
    if (isBonusSpinExecutingRef.current) return;
    if (bonusNextSpinTimerRef.current) {
      clearTimeout(bonusNextSpinTimerRef.current);
      bonusNextSpinTimerRef.current = null;
    }

    if (bonusSpinsRemainingRef.current <= 0) {
      const surge = wildSurgeRef.current;
      if (surge && surge.linesAwarded > 0 && wildSurgePhaseRef.current === 'pending') {
        isBonusSpinExecutingRef.current = true;
        skipCurrentSpinRef.current = false;
        spinPhaseRef.current = 'post';
        setIsSpinning(true);
        wildSurgePhaseRef.current = 'announcement';
        setWildSurgeAnnouncement({ wildCount: surge.wildCount, linesAwarded: surge.linesAwarded });
        await waitOrSkip(SPIN_TIMING[spinSpeedRef.current].wildSurgeAnnouncementMs);
        if (skipBonusNowRef.current) return;

        setWildSurgeAnnouncement(null);
        wildSurgePhaseRef.current = 'spin';
        setWildSurgeFinaleActive(true);
        setBonusWildCount(surge.wildCount);
        setWinningHits([]);
        setActiveHitIndex(null);

        const surgeResult = evaluateBonusSpinFrame(surge.frame, currentBet);
        const surgeStopResult = await animateReelStops({
          targetGrid: surgeResult.grid,
          enableScatterTease: false,
          abortOnBonusSkip: true,
          onAllReelsStopped: () => {
            const previousMultiplier = bonusMultiplierRef.current;
            setBonusMultiplierRollCue(surgeResult.multiplier > previousMultiplier ? 'rise' : 'hold');
            setBonusMultiplierRollId((rollId) => rollId + 1);
            bonusMultiplierRef.current = surgeResult.multiplier;
            setBonusMultiplier(surgeResult.multiplier);
            setWildMultiplier(surgeResult.multiplier);
          },
        });
        if (surgeStopResult.aborted || skipBonusNowRef.current) return;

        const surgeHits = surgeResult.lineHits;
        setWinningHits(surgeHits);
        const spinWinBeforeConnections = bonusAccumulatedWinRef.current;
        let finalWinShown = false;
        skipCurrentSpinRef.current = false;
        for (let index = 0; index < surgeHits.length; index++) {
          setActiveHitIndex(index);
          setLastWin(advanceBonusPayoutProgress(
            surgeHits[index].winAmount,
            bonusPayoutProgressRef.current,
            index === surgeHits.length - 1,
          ));
          if (!skipCurrentSpinRef.current) {
            soundManager.playLineWin(index);
            await waitOrSkip(SPIN_TIMING[spinSpeedRef.current].paylineStepMs);
          }
          if (skipBonusNowRef.current) return;
          finalWinShown = true;
        }
        const surgeLineWin = sumLinePayouts(surgeHits);
        bonusAccumulatedWinRef.current = spinWinBeforeConnections + surgeLineWin;
        if (!finalWinShown) setLastWin(advanceBonusPayoutProgress(0, bonusPayoutProgressRef.current, true));
        setActiveHitIndex(null);
        setWildSurgeFinaleActive(false);
        setIsSpinning(false);
        spinPhaseRef.current = 'idle';
        isBonusSpinExecutingRef.current = false;
        wildSurgePhaseRef.current = 'done';
        bonusNextSpinTimerRef.current = setTimeout(
          () => runNextFreeSpinRef.current(),
          SPIN_TIMING[spinSpeedRef.current].betweenSpinsNoWinMs
        );
        return;
      }

      // Completed bonus round!
      const prepaid = bonusPayoutPrepaidRef.current;
      const finalBonusTotal = prepaid > 0 ? prepaid : bonusAccumulatedWinRef.current;
      setLastWin(finalBonusTotal);
      // Books/RGS already paid the feature value on the trigger spin.
      if (!usingRgsRef.current && !isSimulationBonusPreviewRef.current) {
        setBalance((prev) => prev + finalBonusTotal);
      }
      if (finalBonusTotal > 0 && usingRgsRef.current && sessionParams.rgsUrl) {
        rgsEndRound({
          rgsUrl: sessionParams.rgsUrl,
          sessionID: sessionParams.sessionId,
        })
          .then((ended) => {
            if (ended.balance !== undefined) setBalance(ended.balance);
          })
          .catch(() => { });
      }
      bonusPayoutPrepaidRef.current = 0;
      isSimulationBonusPreviewRef.current = false;
      setIsSimulationBonusPreview(false);
      isSimulationRunRef.current = false;
      setWildSurgeFinaleActive(false);
      wildSurgeRef.current = undefined;
      wildSurgePhaseRef.current = 'done';
      setIsSpinning(false);
      spinPhaseRef.current = 'idle';
      isBonusSpinExecutingRef.current = false;
      bonusNextSpinTimerRef.current = setTimeout(() => {
        setIsBonusActive(false);
        setBonusMultiplierRollCue(null);
        setIsCelebrationTotal(true);
        setCelebrationAmount(finalBonusTotal);
        setIsCelebrationOpen(true);
        settlePausedSimulation('Bonus round complete. Resume the remaining simulation spins.');
      }, SPIN_TIMING[spinSpeedRef.current].bonusCompleteDelayMs);
      return;
    }

    isBonusSpinExecutingRef.current = true;
    skipCurrentSpinRef.current = false;
    setIsSpinning(true);
    setWinningHits([]);
    setActiveHitIndex(null);

    // Compute free spin result
    const recordedFrame = bonusSpinFramesRef.current.shift();
    const freeRes = recordedFrame
      ? evaluateBonusSpinFrame(recordedFrame, currentBet)
      : playBonusFreeSpin(
        bonusTypeRef.current,
        currentBet,
        bonusMultiplierRef.current
      );

    // Run the EXACT same 5-reel spin, stop, tease, slam-stop & settle sequence as base game!
    const stopResult = await animateReelStops({
      targetGrid: freeRes.grid,
      enableScatterTease: true,
      abortOnBonusSkip: true,
      onAllReelsStopped: () => {
        const previousMultiplier = bonusMultiplierRef.current;
        setBonusMultiplierRollCue(freeRes.multiplier > previousMultiplier ? 'rise' : 'hold');
        setBonusMultiplierRollId((rollId) => rollId + 1);
        bonusMultiplierRef.current = freeRes.multiplier;
        // Keep the published frame multiplier and paytable line values intact.
        setBonusMultiplier(freeRes.multiplier);
        const wildsOnBoard = freeRes.grid.reduce(
          (count, reel) => count + reel.filter((symbol) => symbol === 'WILD').length,
          0
        );
        bonusWildCountRef.current += wildsOnBoard;
        setBonusWildCount(bonusWildCountRef.current);
      },
    });
    if (stopResult.aborted || skipBonusNowRef.current) return;

    // Deduct 1 spin from remaining
    bonusSpinsRemainingRef.current -= 1;

    // Handle retriggers
    if (freeRes.retriggerSpins > 0) {
      bonusSpinsRemainingRef.current += freeRes.retriggerSpins;
      bonusTotalSpinsRef.current += freeRes.retriggerSpins;
      setBonusTotalSpins(bonusTotalSpinsRef.current);
      setRetriggerSpins(freeRes.retriggerSpins);
      soundManager.playScatterLand(3);
      await waitOrSkip(SPIN_TIMING[spinSpeedRef.current].retriggerToastMs);
      if (skipBonusNowRef.current) return;
      setRetriggerSpins(0);
    }

    setBonusSpinsRemaining(bonusSpinsRemainingRef.current);

    // Show each exact paytable connection and add that same amount to the
    // running round total (using the exact same paylineStepMs as base game).
    const lineHitsToShow = freeRes.lineHits;
    const hasAnotherFrame = bonusSpinFramesRef.current.length > 0;
    const hasSurge = Boolean(wildSurgeRef.current?.linesAwarded);
    const isFinalBonusFrame = !hasAnotherFrame && !hasSurge;
    setWinningHits(lineHitsToShow);
    skipCurrentSpinRef.current = false;
    for (let idx = 0; idx < lineHitsToShow.length; idx++) {
      setActiveHitIndex(idx);
      setLastWin(advanceBonusPayoutProgress(
        lineHitsToShow[idx].winAmount,
        bonusPayoutProgressRef.current,
        isFinalBonusFrame && idx === lineHitsToShow.length - 1,
      ));
      if (!skipCurrentSpinRef.current) {
        soundManager.playLineWin(idx);
        await waitOrSkip(SPIN_TIMING[spinSpeedRef.current].paylineStepMs);
      }
      if (skipBonusNowRef.current) return;
    }

    if (lineHitsToShow.length === 0 && isFinalBonusFrame) {
      setLastWin(advanceBonusPayoutProgress(0, bonusPayoutProgressRef.current, true));
    }

    bonusAccumulatedWinRef.current += freeRes.spinWin;
    const spinWin = freeRes.spinWin;
    const isBig = spinWin >= currentBet * 30;
    soundManager.playWin(isBig);
    // Bring Swashbuckler out on strong free-spin wins (>= 5x bet; guaranteed >= 10x) when not opening Big Win modal
    if (!isBig && spinWin >= currentBet * 5 && (spinWin >= currentBet * 10 || Math.random() < 0.6)) {
      showCaptainCameo(spinWin, spinWin / currentBet);
    }
    if (isBig) {
      await waitOrSkip(SPIN_TIMING[spinSpeedRef.current].bigWinPreDelayMs);
      if (skipBonusNowRef.current) return;
      setActiveHitIndex(null);
      setIsCelebrationTotal(false);
      setCelebrationAmount(spinWin);
      setIsCelebrationOpen(true);
      isBonusSpinExecutingRef.current = false;
      spinPhaseRef.current = 'idle';
      setIsSpinning(false);
      return;
    }

    setActiveHitIndex(null);
    setIsSpinning(false);
    spinPhaseRef.current = 'idle';
    isBonusSpinExecutingRef.current = false;

    // Schedule next free spin using the exact same inter-spin pacing as base Autoplay
    const nextTiming = SPIN_TIMING[spinSpeedRef.current];
    const nextDelayMs = bonusSpinsRemainingRef.current > 0
      ? (lineHitsToShow.length > 0 ? nextTiming.betweenSpinsWinMs : nextTiming.betweenSpinsNoWinMs)
      : nextTiming.betweenSpinsNoWinMs;
    bonusNextSpinTimerRef.current = setTimeout(() => {
      runNextFreeSpinRef.current();
    }, nextDelayMs);
  }, [animateReelStops, currentBet, sessionParams.rgsUrl, sessionParams.sessionId, settlePausedSimulation, showCaptainCameo, waitOrSkip]);

  // Keep runNextFreeSpinRef synced
  useEffect(() => {
    runNextFreeSpinRef.current = runNextFreeSpin;
  }, [runNextFreeSpin]);

  const handleStartBonus = () => {
    if (!pendingBonus || isBonusMultiplierRollOpen) return;
    setIsBonusIntroOpen(false);
    setIsBonusMultiplierRollOpen(true);
  };

  const handleMultiplierRollComplete = () => {
    if (!pendingBonus) return;
    setIsBonusMultiplierRollOpen(false);
    isExecutingRef.current = false;
    setMysteryText(null);
    setIsBonusActive(true);
    setBonusType(pendingBonus.bonusType);
    bonusTypeRef.current = pendingBonus.bonusType;
    setBonusSpinsRemaining(pendingBonus.spinsAwarded);
    bonusSpinsRemainingRef.current = pendingBonus.spinsAwarded;
    setBonusTotalSpins(pendingBonus.spinsAwarded);
    bonusTotalSpinsRef.current = pendingBonus.spinsAwarded;
    bonusWildCountRef.current = 0;
    setBonusWildCount(0);
    const startMultiplier = pendingBonus.startMultiplier;
    setBonusMultiplier(startMultiplier);
    bonusMultiplierRef.current = startMultiplier;
    setBonusMultiplierRollCue('start');
    setBonusMultiplierRollId((rollId) => rollId + 1);
    bonusAccumulatedWinRef.current = 0;
    setLastWin(0);
    skipBonusNowRef.current = false;
    setPendingBonus(null);

    // Start the feature only after the saved opening multiplier has settled.
    bonusNextSpinTimerRef.current = setTimeout(() => {
      runNextFreeSpinRef.current();
    }, SPIN_TIMING[spinSpeedRef.current].betweenSpinsNoWinMs);
  };

  const handleConfirmSkipBonus = () => {
    setIsSkipBonusConfirmOpen(false);
    skipBonusNowRef.current = true;
    abortBonusWaits();
    spinPhaseRef.current = 'idle';
    slamStopActiveRef.current = false;
    setIsSlamStopping(false);
    wildSurgePhaseRef.current = 'done';
    wildSurgeRef.current = undefined;
    setWildSurgeAnnouncement(null);
    setWildSurgeFinaleActive(false);
    bonusSpinsRemainingRef.current = 0;
    setBonusSpinsRemaining(0);
    isBonusSpinExecutingRef.current = false;
    soundManager.stopReelLoop();
    setIsSpinning(false);
    setSpinningReels([false, false, false, false, false]);
    setTeaseReels([false, false, false, false, false]);
    const isSimulationRgsBonus = isSimulationBonusPreviewRef.current && usingRgsRef.current;
    const prepaid = bonusPayoutPrepaidRef.current;
    const finalBonusTotal = prepaid > 0 ? prepaid : bonusAccumulatedWinRef.current;
    setLastWin(finalBonusTotal);
    if (!usingRgsRef.current && !isSimulationBonusPreviewRef.current) setBalance((prev) => prev + finalBonusTotal);
    if (finalBonusTotal > 0 && usingRgsRef.current && sessionParams.rgsUrl) {
      if (isSimulationRgsBonus) setIsSimulationSettlementPending(true);
      rgsEndRound({ rgsUrl: sessionParams.rgsUrl, sessionID: sessionParams.sessionId })
        .then((ended) => { if (ended.balance !== undefined) setBalance(ended.balance); })
        .catch((error) => {
          if (isSimulationRgsBonus) {
            setWarningMessage(toSocialText(error instanceof Error ? error.message : 'Could not settle the bonus round.', sessionParams.isSocial));
            setTimeout(() => setWarningMessage(null), 3500);
          }
        })
        .finally(() => { if (isSimulationRgsBonus) setIsSimulationSettlementPending(false); });
    }
    bonusPayoutPrepaidRef.current = 0;
    isSimulationBonusPreviewRef.current = false;
    setIsSimulationBonusPreview(false);
    isSimulationRunRef.current = false;
    setIsBonusActive(false);
    setIsCelebrationTotal(true);
    setCelebrationAmount(finalBonusTotal);
    setIsCelebrationOpen(true);
    settlePausedSimulation('Bonus skipped. Resume the remaining simulation spins.');
  };

  const handleCelebrationDismiss = () => {
    celebrationPendingRef.current = false;
    setIsCelebrationOpen(false);
    const resumeDelay = SPIN_TIMING[spinSpeedRef.current].betweenSpinsNoWinMs;

    if (!isCelebrationTotal && autoResumeAfterCelebrationRef.current) {
      autoResumeAfterCelebrationRef.current = false;
      if (isAutoActiveRef.current && autoSpinsRemainingRef.current > 0) {
        setTimeout(() => {
          if (isAutoActiveRef.current && autoSpinsRemainingRef.current > 0) executeSpinRef.current();
        }, resumeDelay);
      }
    }

    if (isCelebrationTotal) {
      // Total win celebration dismissed: clean up bonus state completely
      setIsCelebrationTotal(false);
      setIsBonusActive(false);
      setBonusSpinsRemaining(0);
      bonusSpinsRemainingRef.current = 0;
      bonusTotalSpinsRef.current = 0;
      isBonusSpinExecutingRef.current = false;
      skipBonusNowRef.current = false;
      bonusPayoutBigWinRef.current = false;
      if (isAutoActiveRef.current && autoSpinsRemainingRef.current > 0) {
        setTimeout(() => {
          if (isAutoActiveRef.current && autoSpinsRemainingRef.current > 0) {
            executeSpinRef.current();
          }
        }, resumeDelay);
      }
      return;
    }

    // If inside active free spins
    if (isBonusActive) {
      bonusNextSpinTimerRef.current = setTimeout(() => {
        runNextFreeSpinRef.current();
      }, resumeDelay);
    }
  };

  const handleToggleMute = () => {
    const nextMuted = soundManager.toggleMute();
    setIsMuted(nextMuted);
  };

  const handleToggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => { });
    } else {
      document.exitFullscreen().catch(() => { });
    }
  };

  const handleStartAuto = (opts: { spins: number; stopOnWin: boolean; stopOnFeature: boolean }) => {
    isSimulationRunRef.current = false;
    simulationRunRef.current = null;
    setSimulationRun(null);
    isAutoActiveRef.current = true;
    autoSpinsRemainingRef.current = opts.spins;
    autoStopOnWinRef.current = opts.stopOnWin;
    autoStopOnFeatureRef.current = opts.stopOnFeature;
    setIsAutoActive(true);
    setAutoSpinsRemaining(opts.spins);
    setAutoStopOnWin(opts.stopOnWin);
    setAutoStopOnFeature(opts.stopOnFeature);
    setIsAutoOpen(false);
    setTimeout(() => {
      executeSpinRef.current();
    }, 200);
  };

  const cycleTurbo = () => {
    if (!isTurbo) {
      setIsTurbo(true);
      setIsSuperTurbo(false);
    } else if (!isSuperTurbo) {
      setIsSuperTurbo(true);
    } else {
      setIsTurbo(false);
      setIsSuperTurbo(false);
    }
  };

  const handleStartSimulation = (opts: { spins: number; stopOnBonuses: BonusType[]; speed: SpinSpeed }) => {
    const mode = activeMode;
    const costPerSpin = currentBet * MODE_CONFIGS[mode].costMultiplier;
    if (!isRgsAuthenticated || !sessionParams.rgsUrl) {
      setWarningMessage(toSocialText('Voyage Simulator needs a successfully authenticated RGS session. Launch through Engine Play Game with a session ID and RGS URL. Demo and live sessions are supported.', sessionParams.isSocial));
      setTimeout(() => setWarningMessage(null), 3500);
      return;
    }
    if (balance < costPerSpin) {
      setWarningMessage(toSocialText('Insufficient balance for one spin in the current mode.', sessionParams.isSocial));
      setTimeout(() => setWarningMessage(null), 3500);
      return;
    }
    const initial: SimulationRun = {
      mode,
      total: opts.spins,
      completed: 0,
      wins: 0,
      bonuses: 0,
      wagered: 0,
      payout: 0,
      best: 0,
      netHistory: [0],
      speed: opts.speed,
      isRunning: true,
      isPaused: false,
      stopReason: null,
      foundBonus: null,
    };
    simulationModeRef.current = mode;
    simulationStopBonusesRef.current = opts.stopOnBonuses;
    isSimulationRunRef.current = true;
    simulationRunRef.current = initial;
    setSimulationRun(initial);
    setIsSimulationSettlementPending(false);
    autoSpinsRemainingRef.current = opts.spins;
    setAutoSpinsRemaining(0);
    autoStopOnWinRef.current = false;
    autoStopOnFeatureRef.current = false;
    isAutoActiveRef.current = false;
    setIsAutoActive(false);
    setIsAutoOpen(false);
    setTimeout(() => simulationTickRef.current(), 120);
  };

  const handleResumeSimulation = () => {
    const current = simulationRunRef.current;
    if (!current?.isPaused || current.foundBonus || autoSpinsRemainingRef.current <= 0 || isBonusActive || isBonusIntroOpen || isCelebrationOpen) return;
    const resumed = { ...current, isRunning: true, isPaused: false, stopReason: null };
    simulationRunRef.current = resumed;
    setSimulationRun(resumed);
    isSimulationRunRef.current = true;
    simulationTimerRef.current = setTimeout(() => simulationTickRef.current(), 120);
  };

  const handlePlayFoundBonus = () => {
    const current = simulationRunRef.current;
    const outcome = current?.foundBonus;
    if (!current?.isPaused || !outcome || isBonusActive || isSpinning) return;
    const updated = { ...current, foundBonus: null, stopReason: 'Bonus preview in progress.' };
    simulationRunRef.current = updated;
    setSimulationRun(updated);
    isSimulationRunRef.current = true;
    isSimulationBonusPreviewRef.current = true;
    setIsSimulationBonusPreview(true);
    executeSpinRef.current(current.mode, outcome);
  };

  const handleSkipFoundBonus = () => {
    const current = simulationRunRef.current;
    if (!current?.foundBonus || isSimulationSettlementPending) return;
    const updated = { ...current, foundBonus: null, stopReason: 'Bonus skipped. Resume to continue.' };
    simulationRunRef.current = updated;
    setSimulationRun(updated);
    setIsSimulationSettlementPending(true);
    if (current.foundBonus.totalWin > 0) {
      rgsEndRound({ rgsUrl: sessionParams.rgsUrl, sessionID: sessionParams.sessionId })
        .then((ended) => {
          if (ended.balance !== undefined) setBalance(ended.balance);
          setIsSimulationSettlementPending(false);
          settlePausedSimulation('Bonus skipped. Resume the remaining simulation spins.');
        })
        .catch((error) => {
          setWarningMessage(toSocialText(error instanceof Error ? error.message : 'Could not settle the bonus round.', sessionParams.isSocial));
          setTimeout(() => setWarningMessage(null), 3500);
          const failed = { ...updated, isRunning: false, isPaused: true, stopReason: 'Could not settle the bonus round.' };
          simulationRunRef.current = failed;
          setSimulationRun(failed);
          setIsSimulationSettlementPending(false);
        });
    } else {
      setIsSimulationSettlementPending(false);
      settlePausedSimulation('Bonus skipped. Resume the remaining simulation spins.');
    }
  };

  useEffect(() => {
    simulationTickRef.current = async () => {
      const current = simulationRunRef.current;
      if (!current?.isRunning || current.foundBonus) return;
      const wager = currentBet * MODE_CONFIGS[current.mode].costMultiplier;
      if (balance < wager) {
        setWarningMessage(toSocialText('Insufficient balance for the next simulated spin.', sessionParams.isSocial));
        setTimeout(() => setWarningMessage(null), 3500);
        stopAutoplay('Stopped: balance is too low for the next spin.');
        return;
      }

      let outcome: SpinResult;
      let playBalanceForSimulation: number | undefined;
      try {
        const play = await rgsPlay({ rgsUrl: sessionParams.rgsUrl, sessionID: sessionParams.sessionId, baseBet: currentBet, mode: current.mode });
        playBalanceForSimulation = play.balance;
        outcome = rgsRoundToSpinResult(play.round, current.mode, currentBet);
      } catch (error) {
        setWarningMessage(toSocialText(error instanceof Error ? error.message : 'Voyage spin failed.', sessionParams.isSocial));
        setTimeout(() => setWarningMessage(null), 3500);
        stopAutoplay('Stopped: RGS play failed.');
        return;
      }

      const latest = simulationRunRef.current ?? current;
      const completed = latest.completed + 1;
      const nextPayout = latest.payout + outcome.totalWin;
      const net = nextPayout - latest.wagered - wager;
      const hitSelectedBonus = Boolean(outcome.bonusTriggered && outcome.bonusType && simulationStopBonusesRef.current.includes(outcome.bonusType));
      if (hitSelectedBonus) setBalance((previous) => Math.max(0, previous - wager));
      else if (playBalanceForSimulation !== undefined) setBalance(playBalanceForSimulation);
      else setBalance((previous) => Math.max(0, previous - wager));
      const isFinished = completed >= latest.total;
      const updated: SimulationRun = {
        ...latest,
        completed,
        wins: latest.wins + Number(outcome.totalWin > 0),
        bonuses: latest.bonuses + Number(outcome.bonusTriggered),
        wagered: latest.wagered + wager,
        payout: nextPayout,
        best: Math.max(latest.best, outcome.totalWin),
        netHistory: [...latest.netHistory, net].slice(-160),
        isRunning: latest.isRunning && !hitSelectedBonus && !isFinished,
        isPaused: hitSelectedBonus,
        stopReason: hitSelectedBonus ? `${outcome.scatterCount} scatter bonus found.` : isFinished ? 'Voyage complete.' : null,
        foundBonus: hitSelectedBonus ? outcome : null,
      };
      simulationRunRef.current = updated;
      setSimulationRun(updated);
      autoSpinsRemainingRef.current = current.total - completed;
      isSimulationRunRef.current = updated.isRunning;
      if (hitSelectedBonus) return;

      if (outcome.totalWin > 0) {
        try {
          const ended = await rgsEndRound({ rgsUrl: sessionParams.rgsUrl, sessionID: sessionParams.sessionId });
          if (ended.balance !== undefined) setBalance(ended.balance);
        } catch (error) {
          setWarningMessage(toSocialText(error instanceof Error ? error.message : 'Could not settle this voyage round.', sessionParams.isSocial));
          setTimeout(() => setWarningMessage(null), 3500);
          stopAutoplay('Stopped: RGS round could not be settled.');
          return;
        }
      }

      if (simulationRunRef.current?.isRunning) {
        simulationTimerRef.current = setTimeout(() => simulationTickRef.current(), Math.max(35, Math.round(650 / latest.speed)));
      }
    };
  }, [balance, currentBet, sessionParams, stopAutoplay]);

  const handleSimulationSpeedChange = (speed: SpinSpeed) => {
    setSimulationRun((current) => {
      if (!current) return current;
      const updated = { ...current, speed };
      simulationRunRef.current = updated;
      return updated;
    });
  };

  const handleDismissSimulation = () => {
    if (isSimulationRunRef.current) return;
    simulationRunRef.current = null;
    setSimulationRun(null);
  };

  const handleStopAuto = () => {
    stopAutoplay('Stopped by player.');
  };

  // Loader Screen (Stake Engine [275])
  if (isLoading) {
    return (
      <StudioLoadingScreen
        gameName="Loading Sea Raider…"
        progress={loadProgress}
        statusText={loadStatus}
      />
    );
  }

  if (connectionError) {
    return (
      <main id="game-surface" className="flex h-screen w-screen items-center justify-center bg-[#05070d] p-5 text-white">
        <section role="alert" className="max-w-md rounded-2xl border border-amber-500/40 bg-slate-950 p-6 text-center shadow-2xl">
          <h1 className="text-xl font-black text-amber-300">Connection unavailable</h1>
          <p className="mt-3 text-sm text-slate-300">{connectionError}</p>
        </section>
      </main>
    );
  }

  if (sessionParams.isReplay && replayData) {
    return <ReplayScreen replay={replayData.replay} mode={replayData.mode} amountMicro={replayData.amount} currency={sessionParams.currency} isSocial={sessionParams.isSocial} />;
  }

  return (
    <main
      id="game-surface"
      className="relative w-screen h-screen overflow-hidden flex flex-col justify-between select-none bg-black"
    >
      {/* Living backdrop: rolling ocean, ship sway, flickering lanterns & bonus tempest */}
      <SeaBackdrop glow={sceneGlow} isBonusActive={isBonusActive} />

      {/* Feature mode selector */}
      {isEnhancersOpen ? (
        <EnhancersModal
          isOpen={isEnhancersOpen}
          onClose={() => setIsEnhancersOpen(false)}
          activeMode={activeMode}
          onSelectMode={(mode) => setActiveMode(mode)}
          betLevel={currentBet}
          currency={sessionParams.currency}
          isSocial={sessionParams.isSocial}
        />
      ) : (
        <>
          {/* Top Header Bar with Scalable Logos */}
          <header className="game-header relative z-20 flex items-center justify-between px-2 sm:px-6 py-1 sm:py-2 w-full shrink-0">
            {/* Left: Sea Raider Logo */}
            <div className="flex items-center gap-2 sm:gap-3">
              <div className="relative w-28 sm:w-48 md:w-64 h-8 sm:h-14 md:h-20 hover:scale-105 transition-transform">
                <Image
                  src="/assets/aistudio/logo_37cf1416.webp"
                  alt="Sea Raider"
                  fill
                  priority
                  unoptimized
                  sizes="(max-width: 640px) 112px, 256px"
                  className="object-contain drop-shadow-[0_4px_12px_rgba(0,0,0,0.95)]"
                />
              </div>
              <span className="hidden xl:inline-block text-[10px] sm:text-xs text-amber-300 font-extrabold tracking-widest drop-shadow-md">
                25,000x MAX · 50,000x ETHEREAL
              </span>
            </div>

            {/* Center: Alerts or Mystery Outcome text */}
            {warningMessage ? (
              <div className="px-3 py-1 bg-red-600/90 border border-red-300 text-white font-black text-[10px] sm:text-xs rounded-full shadow-lg animate-bounce">
                {warningMessage}
              </div>
            ) : (!isBonusActive && mysteryText) ? (
              <div className="px-3 py-1 bg-purple-900/90 border border-purple-400 text-purple-200 font-extrabold text-[10px] sm:text-xs rounded-full shadow-lg animate-pulse">
                {mysteryText}
              </div>
            ) : null}

            {/* Right: Provider Logo & Social Casino Badge */}
            <div className="flex items-center gap-2 sm:gap-4">
              {sessionParams.isSocial && (
                <span className="px-2 py-0.5 bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 text-[9px] font-black rounded-full uppercase tracking-wider">
                  SOCIAL
                </span>
              )}

              <div className="relative w-20 sm:w-36 md:w-48 h-6 sm:h-10 md:h-14 opacity-95 hover:opacity-100 transition-opacity">
                <Image
                  src="/assets/aistudio/provider_logo_ee1a8c04.webp"
                  alt="Ethereal Gold Studios"
                  fill
                  priority
                  unoptimized
                  sizes="(max-width: 640px) 80px, 192px"
                  className="object-contain drop-shadow-[0_2px_10px_rgba(255,255,255,0.4)]"
                />
              </div>
            </div>
          </header>

          {/* Center Stage: symmetric 3-column grid on desktop/laptop/landscape popouts (keeps reels dead-center 50.0% X)
              and a tight centered vertical stack on portrait mobile */}
          <section className={`game-stage relative z-10 flex-1 w-full min-h-0 ${isBonusActive ? 'game-stage--wild-surge' : ''}`}>
            {/* Left Rail (Desktop, Laptop, Popout L & Popout S): GET BONUS + TURBO cleanly stacked in Col 1 */}
            <div className="game-left-rail hidden sm:flex flex-col items-center justify-center shrink-0">
              <FeatureBuyButton
                onClick={() => setIsEnhancersOpen(true)}
                isSocial={sessionParams.isSocial}
                activeModeName={activeMode !== 'base' ? MODE_CONFIGS[activeMode].name : null}
              />
              <TurboToggle
                isTurbo={isTurbo}
                isSuperTurbo={isSuperTurbo}
                onClick={cycleTurbo}
                className="game-left-rail__turbo mt-3"
              />
            </div>

            {/* Portrait-Only Compact Action Row: GET BONUS + TURBO cleanly side-by-side right above the reels */}
            <div className="game-mobile-actions sm:hidden relative z-20 flex items-center justify-center shrink-0">
              <FeatureBuyButton
                compact
                onClick={() => setIsEnhancersOpen(true)}
                isSocial={sessionParams.isSocial}
                activeModeName={activeMode !== 'base' ? MODE_CONFIGS[activeMode].name : null}
              />

              <TurboToggle
                compact
                isTurbo={isTurbo}
                isSuperTurbo={isSuperTurbo}
                onClick={cycleTurbo}
              />
            </div>

            {/* Central 5x3 Reel Grid Frame — Click/tap during active spin or win animation to fast-forward/finish */}
            <div
              onPointerDown={(e) => {
                if ((e.target as HTMLElement)?.closest('button, a, input, select')) return;
                if (isSpinning || isExecutingRef.current || isBonusSpinExecutingRef.current) {
                  requestSkipCurrentAnimation();
                }
              }}
              className="game-reel-shell relative flex items-center justify-center min-h-0"
            >
              {/* Round line multiplier banner pinned above the reel frame */}
              <div className="game-multiplier-anchor absolute left-1/2 z-30 pointer-events-none">
                <MultiplierBanner
                  multiplier={isBonusActive ? bonusMultiplier : wildMultiplier}
                  label={isBonusActive ? 'BONUS MULTIPLIER' : 'GAME MULTIPLIER'}
                  isBonusActive={isBonusActive}
                  rollId={bonusMultiplierRollId}
                  rollCue={bonusMultiplierRollCue}
                />
              </div>

              <ReelGrid
                grid={grid}
                spinningReels={spinningReels}
                teaseReels={teaseReels}
                winningHits={winningHits}
                activeHitIndex={activeHitIndex}
                wildMultiplier={isBonusActive ? bonusMultiplier : wildMultiplier}
                isBonusActive={isBonusActive}
                explosions={explosions}
                onExplosionComplete={handleExplosionComplete}
                landedScatterCount={landedScatterCount}
                captainRevealCount={captainReveal?.count ?? null}
                captainRevealReel={captainReveal?.reel ?? null}
                captainRevealRow={captainReveal?.row ?? null}
                captainRevealPhase={captainReveal?.phase ?? null}
                isTurbo={isTurbo}
                spinSpeed={spinSpeed}
                isSlamStopping={isSlamStopping}
                baseBet={currentBet}
                currency={sessionParams.currency}
                lanternBlaze={isCelebrationOpen}
              />
            </div>

            {/* Right Rail (Col 3 on Desktop/Laptop/Popouts): symmetric 1fr track keeps reels dead-center even when empty */}
            <div className="game-wild-surge-rail hidden sm:flex shrink-0 items-center justify-center">
              {isBonusActive && <WildSurgeMeter bonusType={bonusType} wildCount={bonusWildCount} orientation="vertical" />}
            </div>

            {/* Portrait Mobile Horizontal Wild Surge Meter (shown cleanly below reels during bonus mode) */}
            <div className="game-wild-surge-rail-compact">
              {isBonusActive && <WildSurgeMeter bonusType={bonusType} wildCount={bonusWildCount} orientation="horizontal" />}
            </div>
          </section>

          {/* Bottom Control Bar Panel with Integrated Free Spins Dock */}
          <footer className="game-footer relative z-20 pb-2 sm:pb-3 w-full">
            <ControlDock
              balance={balance}
              betLevel={currentBet}
              betLevels={betLevels}
              currentBetIndex={currentBetIndex}
              onSelectBetIndex={(idx) => {
                setCurrentBetIndex(idx);
                soundManager.playSpinClick(1.08);
              }}
              onIncreaseBet={handleIncreaseBet}
              onDecreaseBet={handleDecreaseBet}
              lastWin={lastWin}
              isSpinning={isSpinning}
              onSpin={() => {
                if (isSpinning || isExecutingRef.current || isBonusSpinExecutingRef.current) {
                  requestSkipCurrentAnimation();
                  return;
                }
                executeSpin();
              }}
              isAutoActive={isAutoActive}
              autoSpinsRemaining={autoSpinsRemaining}
              onOpenAuto={() => setIsAutoOpen(true)}
              onStopAuto={handleStopAuto}
              activeMode={activeMode}
              onOpenPaytable={() => setIsPaytableOpen(true)}
              onOpenMenu={() => setIsMenuOpen(true)}
              currency={sessionParams.currency}
              isSocial={sessionParams.isSocial}
              canBet={balance >= totalSpinCost}
              isBonusActive={isBonusActive}
              bonusSpinsRemaining={bonusSpinsRemaining}
              bonusTotalSpins={bonusTotalSpins}
              bonusFinale={isBonusActive && isSpinning && bonusSpinsRemaining === 0 && wildSurgeFinaleActive}
              isSimulationPaused={Boolean(simulationRun?.isPaused || simulationRun?.isRunning)}
              isTurbo={isTurbo}
              isSuperTurbo={isSuperTurbo}
              onCycleTurbo={cycleTurbo}
              onSkipBonus={() => {
                setSkipBonusHasBigWin(bonusPayoutBigWinRef.current);
                setIsSkipBonusConfirmOpen(true);
              }}
            />
          </footer>
        </>
      )}

      {/* Bonus Intro Screen Modal */}
      {isBonusIntroOpen && pendingBonus && (
        <BonusIntroModal
          isOpen={isBonusIntroOpen}
          bonusType={pendingBonus.bonusType}
          scatterCount={pendingBonus.scatterCount}
          spinsAwarded={pendingBonus.spinsAwarded}
          onStart={handleStartBonus}
        />
      )}

      {isBonusMultiplierRollOpen && pendingBonus && (
        <BonusMultiplierRoller
          key={`${pendingBonus.scatterCount}-${pendingBonus.startMultiplier}`}
          isOpen={isBonusMultiplierRollOpen}
          scatterCount={pendingBonus.scatterCount}
          startMultiplier={pendingBonus.startMultiplier}
          onComplete={handleMultiplierRollComplete}
        />
      )}

      {isSkipBonusConfirmOpen && isBonusActive && (
        <div className="ship-overlay fixed inset-0 z-[70] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="skip-bonus-title">
          <div className="ship-dialog ship-dialog-enter w-full max-w-sm p-6 text-center">
            <h2 id="skip-bonus-title" className="ship-heading text-2xl sm:text-3xl">Skip the remaining spins?</h2>
            <p className="ship-body mt-3 text-sm">{skipBonusHasBigWin ? 'A big win is already booked for this bonus and will still be shown.' : 'Skipping now ends the remaining bonus spins and shows the round total.'}</p>
            <div className="mt-6 flex gap-3">
              <button onClick={() => setIsSkipBonusConfirmOpen(false)} className="ship-button ship-button--ghost flex-1">Keep sailing</button>
              <button onClick={handleConfirmSkipBonus} className="ship-button flex-1">Skip bonus</button>
            </div>
          </div>
        </div>
      )}

      {/* Autoplay Dialog */}
      <AutoplayModal
        isOpen={isAutoOpen}
        onClose={() => setIsAutoOpen(false)}
        onStartAuto={handleStartAuto}
        onStartSimulation={handleStartSimulation}
        isSocial={sessionParams.isSocial}
        activeMode={activeMode}
        baseBet={currentBet}
        balance={balance}
        currency={sessionParams.currency}
        canStartSimulation={isRgsAuthenticated}
        isDemo={sessionParams.isDemo}
      />

      {isSimulationBonusPreview && <div role="status" className="fixed left-1/2 top-2 z-[80] -translate-x-1/2 rounded-full border border-emerald-300/70 bg-emerald-950/95 px-3 py-1.5 text-center text-[9px] font-black uppercase tracking-wide text-emerald-100 shadow-lg sm:text-[10px]">Voyage bonus · RGS win · wallet settles at round end</div>}

      <SimulationRunPanel
        run={simulationRun}
        currency={sessionParams.currency}
        onStop={() => stopAutoplay('Stopped by player.')}
        onResume={handleResumeSimulation}
        onPlayFoundBonus={handlePlayFoundBonus}
        onSkipFoundBonus={handleSkipFoundBonus}
        onSpeedChange={handleSimulationSpeedChange}
        onDismiss={handleDismissSimulation}
        canResume={!isSimulationSettlementPending && !isBonusActive && !isBonusIntroOpen && !pendingBonus && !isCelebrationOpen && !isSpinning}
      />

      {/* Paytable & Rules Modal */}
      <PaytableModal
        isOpen={isPaytableOpen}
        onClose={() => setIsPaytableOpen(false)}
        isSocial={sessionParams.isSocial}
      />

      {/* Game Menu Modal (Settings, Stats, Turbo, Fullscreen) */}
      <GameMenuModal
        isOpen={isMenuOpen}
        onClose={() => setIsMenuOpen(false)}
        onOpenPaytable={() => {
          setIsMenuOpen(false);
          setIsPaytableOpen(true);
        }}
        turboLevel={isSuperTurbo ? 2 : isTurbo ? 1 : 0}
        onToggleTurbo={cycleTurbo}
        onToggleFullscreen={handleToggleFullscreen}
        isSocial={sessionParams.isSocial}
      />

      {/* Big Win Particle Celebration */}
      {isCelebrationOpen && (
        <WinCelebration
          winAmount={celebrationAmount}
          betAmount={totalSpinCost}
          currency={sessionParams.currency}
          isSocial={sessionParams.isSocial}
          onDismiss={handleCelebrationDismiss}
          isTotalWin={isCelebrationTotal}
        />
      )}
      <CaptainCameo cameo={captainCameo} elevated={isCelebrationOpen} currency={sessionParams.currency} />
      <RetriggerToast extraSpins={retriggerSpins} />
      {wildSurgeAnnouncement && (
        <WildSurgeAnnouncement
          wildCount={wildSurgeAnnouncement.wildCount}
          linesAwarded={wildSurgeAnnouncement.linesAwarded}
        />
      )}

      {isOpeningOpen && !sessionParams.isReplay && (
        <OpeningModal isSocial={sessionParams.isSocial} onContinue={() => setIsOpeningOpen(false)} />
      )}
    </main>
  );
}
