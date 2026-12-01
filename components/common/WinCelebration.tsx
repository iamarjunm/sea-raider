'use client';

import React, { useEffect, useState, useRef, useCallback } from 'react';
import { motion, useAnimationControls, useReducedMotion } from 'motion/react';
import Image from 'next/image';
import { formatMoney, toSocialText } from '../../lib/currency';
import { soundManager } from '../../lib/audio';
import Swashbuckler from '../scene/Swashbuckler';
import '../../app/styles/win.css';

interface WinCelebrationProps {
  winAmount: number;
  betAmount: number;
  currency: string;
  isSocial: boolean;
  onDismiss: () => void;
  isTotalWin?: boolean;
}

type WinTier = 'big' | 'huge' | 'mega' | 'epic' | 'legendary' | 'total';
type BurstMode = 'fountain' | 'radial' | 'finale';

interface TierConfig {
  title: string;
  accent: string;
  glow: string;
  glowStrong: string;
  beamPrimary: string;
  beamSecondary: string;
  titleFrom: string;
  titleMid: string;
  titleMid2: string;
  titleTo: string;
  rayOpacity: number;
}

const TIER_CONFIGS: Record<WinTier, TierConfig> = {
  big: {
    title: 'BIG WIN',
    accent: '#ffe27a',
    glow: 'rgba(255, 206, 92, 0.22)',
    glowStrong: 'rgba(255, 218, 108, 0.44)',
    beamPrimary: 'rgba(255, 224, 130, 0.14)',
    beamSecondary: 'rgba(255, 190, 72, 0.07)',
    titleFrom: '#ffffff',
    titleMid: '#fff2be',
    titleMid2: '#f5be48',
    titleTo: '#c87b16',
    rayOpacity: 0.72,
  },
  huge: {
    title: 'HUGE WIN',
    accent: '#ffeb99',
    glow: 'rgba(255, 214, 102, 0.25)',
    glowStrong: 'rgba(255, 228, 128, 0.5)',
    beamPrimary: 'rgba(255, 232, 144, 0.16)',
    beamSecondary: 'rgba(255, 196, 80, 0.08)',
    titleFrom: '#ffffff',
    titleMid: '#fff5ca',
    titleMid2: '#f7c54e',
    titleTo: '#cc7f18',
    rayOpacity: 0.78,
  },
  mega: {
    title: 'MEGA WIN',
    accent: '#ffd470',
    glow: 'rgba(255, 194, 72, 0.27)',
    glowStrong: 'rgba(255, 208, 92, 0.54)',
    beamPrimary: 'rgba(255, 216, 112, 0.17)',
    beamSecondary: 'rgba(255, 166, 52, 0.09)',
    titleFrom: '#ffffff',
    titleMid: '#ffeca8',
    titleMid2: '#f5b038',
    titleTo: '#c26910',
    rayOpacity: 0.84,
  },
  epic: {
    title: 'EPIC WIN',
    accent: '#fff2ba',
    glow: 'rgba(255, 226, 120, 0.3)',
    glowStrong: 'rgba(255, 236, 148, 0.58)',
    beamPrimary: 'rgba(255, 238, 160, 0.19)',
    beamSecondary: 'rgba(255, 200, 74, 0.1)',
    titleFrom: '#ffffff',
    titleMid: '#fff7d4',
    titleMid2: '#ffc84a',
    titleTo: '#cf8014',
    rayOpacity: 0.88,
  },
  legendary: {
    title: 'LEGENDARY WIN',
    accent: '#fff6cc',
    glow: 'rgba(255, 228, 130, 0.34)',
    glowStrong: 'rgba(148, 245, 236, 0.44)',
    beamPrimary: 'rgba(255, 236, 152, 0.2)',
    beamSecondary: 'rgba(130, 244, 234, 0.12)',
    titleFrom: '#ffffff',
    titleMid: '#e6fffb',
    titleMid2: '#ffd460',
    titleTo: '#cf8214',
    rayOpacity: 0.94,
  },
  total: {
    title: 'TOTAL WIN',
    accent: '#ffe68a',
    glow: 'rgba(255, 212, 98, 0.26)',
    glowStrong: 'rgba(255, 226, 124, 0.52)',
    beamPrimary: 'rgba(255, 228, 138, 0.16)',
    beamSecondary: 'rgba(255, 194, 76, 0.08)',
    titleFrom: '#ffffff',
    titleMid: '#fff2be',
    titleMid2: '#f5be48',
    titleTo: '#c87b16',
    rayOpacity: 0.8,
  },
};

interface CoinParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  spinPhase: number;
  spinSpeed: number;
  rollAngle: number;
  rollSpeed: number;
  bounced: boolean;
  layer: 0 | 1 | 2;
  motif: 0 | 1 | 2;
}

interface EmberSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  maxLife: number;
  maxAlpha: number;
  swayPhase: number;
  swaySpeed: number;
  swayAmp: number;
  isBurst: boolean;
  isEthereal: boolean;
}

const IMPACT_SHARDS = Array.from({ length: 20 }, (_, i) => {
  const angleDeg = (i * 360) / 20 + (i % 2 === 0 ? 5 : -5);
  const dist = 148 + (i % 4) * 34;
  const size = i % 4 === 0 ? 8 : i % 2 === 0 ? 6 : 4;
  const kind: 'needle' | 'diamond' | 'orb' =
    i % 4 === 0 ? 'diamond' : i % 2 === 1 ? 'needle' : 'orb';
  return { id: i, angleDeg, dist, size, kind };
});

export default function WinCelebration({
  winAmount,
  betAmount,
  currency,
  isSocial,
  onDismiss,
  isTotalWin = false,
}: WinCelebrationProps) {
  const [displayedWin, setDisplayedWin] = useState<number>(0);
  const [isCountupFinished, setIsCountupFinished] = useState<boolean>(false);
  const [currentTier, setCurrentTier] = useState<WinTier>(isTotalWin ? 'total' : 'big');
  const [tierShake, setTierShake] = useState<number>(0);

  const shouldReduceMotion = useReducedMotion();
  const stageControls = useAnimationControls();
  const monumentControls = useAnimationControls();
  const multiplier = betAmount > 0 ? winAmount / betAmount : 0;
  const isFinishedRef = useRef(false);
  const dismissedRef = useRef(false);
  const onDismissRef = useRef(onDismiss);
  const currentTierRef = useRef<WinTier>(isTotalWin ? 'total' : 'big');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const spawnBurstRef = useRef<((count: number, intensity: number, mode?: BurstMode) => void) | null>(null);

  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  const safeDismiss = useCallback(() => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    onDismissRef.current();
  }, []);

  // Trigger crisp non-remounting stage impact shake & monument spring bounce on tier escalation
  useEffect(() => {
    if (shouldReduceMotion || tierShake === 0) return;

    void stageControls.start({
      x: [0, -7, 7, -4, 3, -1, 0],
      y: [0, 4, -3, 2, -1, 0],
      transition: { duration: 0.36, ease: [0.22, 1, 0.36, 1] },
    });

    void monumentControls.start({
      scale: [1, 1.07, 0.98, 1.015, 1],
      transition: { duration: 0.4, ease: [0.22, 1, 0.36, 1] },
    });
  }, [tierShake, shouldReduceMotion, stageControls, monumentControls]);

  // Crisp settle punch when count-up completes
  useEffect(() => {
    if (shouldReduceMotion || !isCountupFinished) return;

    void monumentControls.start({
      scale: [1, 1.045, 0.992, 1],
      transition: { duration: 0.38, ease: [0.22, 1, 0.36, 1] },
    });
  }, [isCountupFinished, shouldReduceMotion, monumentControls]);

  // Progressive tier transitions during count-up
  const updateTierForAmount = useCallback(
    (amount: number) => {
      if (isTotalWin) return;
      const currentMult = betAmount > 0 ? amount / betAmount : 0;

      let targetKey: WinTier = 'big';
      if (currentMult >= 80) {
        targetKey = 'legendary';
      } else if (currentMult >= 45) {
        targetKey = 'epic';
      } else if (currentMult >= 25) {
        targetKey = 'mega';
      } else if (currentMult >= 15) {
        targetKey = 'huge';
      } else {
        targetKey = 'big';
      }

      if (currentTierRef.current !== targetKey) {
        currentTierRef.current = targetKey;
        setCurrentTier(targetKey);
        setTierShake((s) => s + 1);
        soundManager.playWin(true);
        spawnBurstRef.current?.(36, 1.32, 'radial');
      }
    },
    [betAmount, isTotalWin]
  );

  const handleClickOrSpace = useCallback(() => {
    if (!isFinishedRef.current) {
      // First click/Space fast-forwards the count-up; second dismisses.
      isFinishedRef.current = true;
      setIsCountupFinished(true);
      setDisplayedWin(winAmount);
      updateTierForAmount(winAmount);
      spawnBurstRef.current?.(30, 1.2, 'finale');
      soundManager.playWin(true);
    } else {
      safeDismiss();
    }
  }, [winAmount, updateTierForAmount, safeDismiss]);

  // Smooth auto-dismiss ~2.5s after count-up completes (cleared on unmount or early click/Space)
  useEffect(() => {
    if (!isCountupFinished) return;
    const autoDismissTimer = window.setTimeout(() => {
      safeDismiss();
    }, 2500);
    return () => window.clearTimeout(autoDismissTimer);
  }, [isCountupFinished, safeDismiss]);

  // Keyboard shortcut listener (Space or Enter)
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.code === 'Space' || e.code === 'Enter') {
        e.preventDefault();
        if (e.repeat) return;
        handleClickOrSpace();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [handleClickOrSpace]);

  // Progressive rolling count-up effect using Date.now() for rock-solid timing
  useEffect(() => {
    const duration = isTotalWin ? 2200 : Math.min(1800 + multiplier * 15, 3000);
    const startTime = Date.now();

    const countTimer = setInterval(() => {
      if (isFinishedRef.current) {
        clearInterval(countTimer);
        return;
      }

      const elapsed = Date.now() - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const ease = progress === 1 ? 1 : 1 - Math.pow(2, -8 * progress);
      const currentVal = winAmount * ease;

      setDisplayedWin(currentVal);
      updateTierForAmount(currentVal);

      if (progress >= 1) {
        isFinishedRef.current = true;
        setIsCountupFinished(true);
        setDisplayedWin(winAmount);
        updateTierForAmount(winAmount);
        spawnBurstRef.current?.(28, 1.15, 'finale');
        clearInterval(countTimer);
        soundManager.playWin(true);
      }
    }, 20);

    return () => {
      clearInterval(countTimer);
    };
    // Do not restart the count-up when the parent recreates its dismiss handler.
  }, [winAmount, betAmount, isTotalWin, multiplier, updateTierForAmount]);

  // 2D Canvas Physics Spanish Gold Doubloon Fountain & Crisp Golden Sparkles
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || shouldReduceMotion) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    let width = window.innerWidth;
    let height = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const coins: CoinParticle[] = [];
    const embers: EmberSpark[] = [];
    const MAX_COINS = 104;
    const MAX_AMBIENT_EMBERS = 40;
    const MAX_TOTAL_EMBERS = 100;

    const pickLayer = (): 0 | 1 | 2 => {
      const r = Math.random();
      return r < 0.34 ? 0 : r < 0.76 ? 1 : 2;
    };

    const radiusForLayer = (layer: 0 | 1 | 2): number => {
      if (layer === 0) return 10 + Math.random() * 3.5;
      if (layer === 1) return 14.5 + Math.random() * 4.5;
      return 20 + Math.random() * 5.5;
    };

    const createFountainCoin = (intensity = 1): CoinParticle => {
      const layer = pickLayer();
      const baseR = radiusForLayer(layer);
      const side = Math.random() < 0.5 ? -1 : 1;
      const spreadX = side * (36 + Math.random() * Math.min(width * 0.18, 150));
      const angle = -Math.PI / 2 + side * (0.14 + Math.random() * 0.48);
      const speed = (540 + Math.random() * 480) * intensity * (0.86 + layer * 0.1);

      return {
        x: width * 0.5 + spreadX,
        y: height * 0.48 + (Math.random() - 0.5) * 40,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 110,
        radius: baseR,
        spinPhase: Math.random() * Math.PI * 2,
        spinSpeed: (6 + Math.random() * 7.5) * (Math.random() < 0.5 ? 1 : -1),
        rollAngle: (Math.random() - 0.5) * 0.65,
        rollSpeed: (Math.random() - 0.5) * 3.2,
        bounced: false,
        layer,
        motif: Math.floor(Math.random() * 3) as 0 | 1 | 2,
      };
    };

    const createRadialCoin = (intensity = 1): CoinParticle => {
      const layer = pickLayer();
      const baseR = radiusForLayer(layer);
      const angle = Math.random() * Math.PI * 2;
      const speed = (380 + Math.random() * 520) * intensity * (0.88 + layer * 0.1);

      return {
        x: width * 0.5 + Math.cos(angle) * 30,
        y: height * 0.44 + Math.sin(angle) * 24,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 210,
        radius: baseR,
        spinPhase: Math.random() * Math.PI * 2,
        spinSpeed: (7.5 + Math.random() * 8.5) * (Math.random() < 0.5 ? 1 : -1),
        rollAngle: (Math.random() - 0.5) * 0.9,
        rollSpeed: (Math.random() - 0.5) * 4.2,
        bounced: false,
        layer,
        motif: Math.floor(Math.random() * 3) as 0 | 1 | 2,
      };
    };

    const createShowerCoin = (): CoinParticle => {
      const layer = pickLayer();
      const baseR = radiusForLayer(layer);
      const x = width * (0.06 + Math.random() * 0.88);
      return {
        x,
        y: -baseR * 2.2 - Math.random() * 140,
        vx: (Math.random() - 0.5) * 140,
        vy: 90 + Math.random() * 185,
        radius: baseR,
        spinPhase: Math.random() * Math.PI * 2,
        spinSpeed: (5.2 + Math.random() * 7) * (Math.random() < 0.5 ? 1 : -1),
        rollAngle: (Math.random() - 0.5) * 0.5,
        rollSpeed: (Math.random() - 0.5) * 2.4,
        bounced: false,
        layer,
        motif: Math.floor(Math.random() * 3) as 0 | 1 | 2,
      };
    };

    const createAmbientEmber = (initialSpread = false): EmberSpark => {
      const isLegendary = currentTierRef.current === 'legendary';
      return {
        x: Math.random() * width,
        y: initialSpread ? Math.random() * height : height + 10 + Math.random() * 40,
        vx: (Math.random() - 0.5) * 16,
        vy: -(28 + Math.random() * 58),
        radius: 1.5 + Math.random() * 2.5,
        life: initialSpread ? Math.random() * 3.5 : 0,
        maxLife: 3.2 + Math.random() * 3.6,
        maxAlpha: 0.56 + Math.random() * 0.4,
        swayPhase: Math.random() * Math.PI * 2,
        swaySpeed: 1.2 + Math.random() * 1.9,
        swayAmp: 14 + Math.random() * 28,
        isBurst: false,
        isEthereal: isLegendary && Math.random() < 0.35,
      };
    };

    const createBurstEmber = (originY: number, intensity = 1): EmberSpark => {
      const angle = Math.random() * Math.PI * 2;
      const speed = (190 + Math.random() * 460) * intensity;
      const isLegendary = currentTierRef.current === 'legendary';
      return {
        x: width * 0.5 + Math.cos(angle) * 22,
        y: originY + Math.sin(angle) * 16,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 65,
        radius: 1.8 + Math.random() * 2.8,
        life: 0,
        maxLife: 0.6 + Math.random() * 0.7,
        maxAlpha: 0.85 + Math.random() * 0.15,
        swayPhase: 0,
        swaySpeed: 0,
        swayAmp: 0,
        isBurst: true,
        isEthereal: isLegendary && Math.random() < 0.42,
      };
    };

    for (let i = 0; i < MAX_AMBIENT_EMBERS; i++) {
      embers.push(createAmbientEmber(true));
    }

    const spawnBurst = (count: number, intensity = 1, mode: BurstMode = 'fountain') => {
      for (let i = 0; i < count; i++) {
        if (coins.length >= MAX_COINS) {
          coins.shift();
        }
        if (mode === 'radial') {
          coins.push(i % 3 === 0 ? createFountainCoin(intensity) : createRadialCoin(intensity));
        } else if (mode === 'finale') {
          coins.push(i % 2 === 0 ? createFountainCoin(intensity) : createRadialCoin(intensity * 0.92));
        } else {
          coins.push(createFountainCoin(intensity));
        }
      }

      const emberCount = mode === 'radial' ? 28 : 18;
      const originY = height * 0.44;
      for (let i = 0; i < emberCount; i++) {
        if (embers.length >= MAX_TOTAL_EMBERS) {
          const burstIdx = embers.findIndex((e) => e.isBurst);
          if (burstIdx >= 0) embers.splice(burstIdx, 1);
          else embers.shift();
        }
        embers.push(createBurstEmber(originY, intensity));
      }
    };

    spawnBurstRef.current = spawnBurst;
    // Initial celebratory eruption
    spawnBurst(38, 1.1, 'fountain');

    let lastTime = performance.now();
    let spawnAccumulator = 0;

    const drawSpecularStar = (cx: number, cy: number, size: number, alpha: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.fillStyle = `rgba(255, 253, 240, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      const inner = size * 0.22;
      ctx.moveTo(0, -size);
      ctx.lineTo(inner, -inner);
      ctx.lineTo(size, 0);
      ctx.lineTo(inner, inner);
      ctx.lineTo(0, size);
      ctx.lineTo(-inner, inner);
      ctx.lineTo(-size, 0);
      ctx.lineTo(-inner, -inner);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };

    const drawDoubloon = (c: CoinParticle) => {
      const scaleX = Math.cos(c.spinPhase);
      const absScaleX = Math.max(0.08, Math.abs(scaleX));
      const sinPhase = Math.sin(c.spinPhase);
      const r = c.radius;
      const rimDepth = Math.max(2.6, r * 0.26) * sinPhase;
      const layerAlpha = c.layer === 0 ? 0.68 : c.layer === 1 ? 0.92 : 1;

      ctx.save();
      ctx.globalAlpha = layerAlpha;
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rollAngle);

      // Soft drop shadow
      ctx.fillStyle = 'rgba(12, 6, 1, 0.32)';
      ctx.beginPath();
      ctx.ellipse(2, 5, r * absScaleX, r * 0.96, 0, 0, Math.PI * 2);
      ctx.fill();

      // 3D Coin Thickness Rim — milled Spanish gold edge
      ctx.fillStyle = '#6e3f08';
      ctx.beginPath();
      ctx.ellipse(rimDepth, 0, r * absScaleX, r, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ba7b18';
      ctx.beginPath();
      ctx.ellipse(rimDepth * 0.62, 0, r * absScaleX, r, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#ffe078';
      ctx.beginPath();
      ctx.ellipse(rimDepth * 0.28, 0, r * absScaleX, r * 0.98, 0, 0, Math.PI * 2);
      ctx.fill();

      if (c.layer >= 1 && Math.abs(sinPhase) > 0.28) {
        ctx.strokeStyle = 'rgba(255, 250, 215, 0.68)';
        ctx.lineWidth = 0.9;
        const edgeX = rimDepth * 0.55;
        for (let k = -2; k <= 2; k++) {
          const ny = k * r * 0.28;
          ctx.beginPath();
          ctx.moveTo(edgeX - rimDepth * 0.32, ny);
          ctx.lineTo(edgeX + rimDepth * 0.32, ny);
          ctx.stroke();
        }
      }

      // Main Coin Face with 3D perspective squash
      ctx.save();
      ctx.scale(absScaleX, 1);

      const faceGrad = ctx.createLinearGradient(-r, -r, r, r);
      if (scaleX >= 0) {
        faceGrad.addColorStop(0, '#ffffff');
        faceGrad.addColorStop(0.22, '#fff0a8');
        faceGrad.addColorStop(0.58, '#f5c042');
        faceGrad.addColorStop(1, '#9c5f0d');
      } else {
        faceGrad.addColorStop(0, '#fff3b8');
        faceGrad.addColorStop(0.32, '#e6a832');
        faceGrad.addColorStop(0.72, '#a86712');
        faceGrad.addColorStop(1, '#683b07');
      }

      ctx.fillStyle = faceGrad;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.lineWidth = Math.max(1.1, r * 0.075);
      ctx.strokeStyle = '#663a07';
      ctx.stroke();

      ctx.lineWidth = Math.max(0.95, r * 0.06);
      ctx.strokeStyle = 'rgba(255, 252, 224, 0.85)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.75, 0, Math.PI * 2);
      ctx.stroke();

      // Embossed Sea Raider doubloon crest
      ctx.fillStyle = 'rgba(116, 65, 8, 0.58)';
      ctx.beginPath();
      if (c.motif === 0) {
        const outer = r * 0.44;
        const inner = r * 0.14;
        ctx.moveTo(0, -outer);
        ctx.lineTo(inner, -inner);
        ctx.lineTo(outer, 0);
        ctx.lineTo(inner, inner);
        ctx.lineTo(0, outer);
        ctx.lineTo(-inner, inner);
        ctx.lineTo(-outer, 0);
        ctx.lineTo(-inner, -inner);
        ctx.closePath();
      } else if (c.motif === 1) {
        const d = r * 0.42;
        ctx.moveTo(0, -d);
        ctx.lineTo(d * 0.68, 0);
        ctx.lineTo(0, d);
        ctx.lineTo(-d * 0.68, 0);
        ctx.closePath();
      } else {
        const arm = r * 0.38;
        const w = r * 0.12;
        ctx.rect(-w, -arm, w * 2, arm * 2);
        ctx.rect(-arm, -w, arm * 2, w * 2);
      }
      ctx.fill();

      if (absScaleX > 0.68) {
        const glintAlpha = (absScaleX - 0.68) / 0.32;
        ctx.fillStyle = `rgba(255, 254, 245, ${(glintAlpha * 0.72).toFixed(2)})`;
        ctx.beginPath();
        ctx.ellipse(-r * 0.22, -r * 0.26, r * 0.38, r * 0.15, -0.58, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();

      if (c.layer >= 1 && absScaleX > 0.85 && scaleX > 0) {
        const starAlpha = ((absScaleX - 0.85) / 0.15) * 0.96;
        drawSpecularStar(-r * 0.42 * absScaleX, -r * 0.44, r * 0.54, starAlpha);
      }

      ctx.restore();
    };

    const drawEmber = (e: EmberSpark) => {
      const t = e.life / e.maxLife;
      const env = t < 0.18 ? t / 0.18 : 1 - (t - 0.18) / 0.82;
      const alpha = Math.max(0, env * e.maxAlpha);
      if (alpha <= 0.01) return;

      const glowR = e.radius * (e.isBurst ? 4.2 : 3.4);
      const grad = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, glowR);
      if (e.isEthereal) {
        grad.addColorStop(0, `rgba(250, 255, 255, ${alpha.toFixed(2)})`);
        grad.addColorStop(0.4, `rgba(148, 250, 240, ${(alpha * 0.76).toFixed(2)})`);
        grad.addColorStop(1, 'rgba(130, 245, 234, 0)');
      } else {
        grad.addColorStop(0, `rgba(255, 254, 242, ${alpha.toFixed(2)})`);
        grad.addColorStop(0.38, `rgba(255, 224, 118, ${(alpha * 0.8).toFixed(2)})`);
        grad.addColorStop(1, 'rgba(245, 178, 48, 0)');
      }

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(e.x, e.y, glowR, 0, Math.PI * 2);
      ctx.fill();

      if (e.isBurst || e.radius > 2.4) {
        drawSpecularStar(e.x, e.y, e.radius * 2.2, alpha * 0.9);
      }
    };

    const tick = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      ctx.clearRect(0, 0, width, height);

      spawnAccumulator += dt;
      const spawnInterval = isFinishedRef.current ? 0.105 : 0.044;
      while (spawnAccumulator >= spawnInterval) {
        spawnAccumulator -= spawnInterval;
        if (coins.length < MAX_COINS) {
          coins.push(createShowerCoin());
        }
      }

      let ambientCount = 0;
      for (let i = embers.length - 1; i >= 0; i--) {
        const e = embers[i];
        e.life += dt;
        if (e.life >= e.maxLife || e.y < -30) {
          embers.splice(i, 1);
          continue;
        }
        if (e.isBurst) {
          e.vx *= Math.max(0, 1 - 2.6 * dt);
          e.vy = e.vy * Math.max(0, 1 - 2.2 * dt) + 120 * dt;
          e.x += e.vx * dt;
          e.y += e.vy * dt;
        } else {
          ambientCount++;
          e.swayPhase += e.swaySpeed * dt;
          e.x += (e.vx + Math.sin(e.swayPhase) * e.swayAmp) * dt;
          e.y += e.vy * dt;
        }
      }

      while (ambientCount < MAX_AMBIENT_EMBERS) {
        embers.push(createAmbientEmber(false));
        ambientCount++;
      }

      const gravity = 1140;
      const bouncePlaneY = height * 0.88;

      for (let i = coins.length - 1; i >= 0; i--) {
        const c = coins[i];
        const depthScale = c.layer === 0 ? 0.78 : c.layer === 1 ? 0.94 : 1.06;
        c.vy += gravity * depthScale * dt;
        c.vx *= 1 - 0.16 * dt;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.spinPhase += c.spinSpeed * dt;
        c.rollAngle += c.rollSpeed * dt;

        if (!c.bounced && c.vy > 180 && c.y >= bouncePlaneY && c.y <= bouncePlaneY + 34) {
          c.bounced = true;
          c.y = bouncePlaneY;
          c.vy = -c.vy * (0.38 + Math.random() * 0.16);
          c.vx += (c.x < width * 0.5 ? -1 : 1) * (70 + Math.random() * 110);
          c.spinSpeed *= 1.24;
        }

        if (c.y - c.radius > height + 70 || c.x < -90 || c.x > width + 90) {
          coins.splice(i, 1);
        }
      }

      for (let i = 0; i < embers.length; i++) {
        if (!embers[i].isBurst) drawEmber(embers[i]);
      }
      for (let layer = 0; layer <= 2; layer++) {
        for (let i = 0; i < coins.length; i++) {
          if (coins[i].layer === layer) {
            drawDoubloon(coins[i]);
          }
        }
      }
      for (let i = 0; i < embers.length; i++) {
        if (embers[i].isBurst) drawEmber(embers[i]);
      }

      animId = requestAnimationFrame(tick);
    };

    animId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
      spawnBurstRef.current = null;
    };
  }, [shouldReduceMotion]);

  const cfg = TIER_CONFIGS[currentTier];
  const formattedAmount = formatMoney(displayedWin, currency);
  const liveMultiplier = displayedWin / Math.max(betAmount, 0.01);

  const amountDensityClass =
    formattedAmount.length > 13
      ? 'wc-amount--dense'
      : formattedAmount.length > 10
      ? 'wc-amount--compact'
      : '';

  const isLongTitle = cfg.title.length > 10;

  return (
    <div
      onClick={handleClickOrSpace}
      role="dialog"
      aria-modal="true"
      aria-label={`${cfg.title} ${formattedAmount}`}
      className="wc-root fixed inset-0 z-[85] flex flex-col items-center justify-center overflow-hidden backdrop-blur-[5px] p-2 sm:p-5 select-none"
      style={
        {
          '--wc-accent': cfg.accent,
          '--wc-glow': cfg.glow,
          '--wc-glow-strong': cfg.glowStrong,
          '--wc-beam-primary': cfg.beamPrimary,
          '--wc-beam-secondary': cfg.beamSecondary,
          '--wc-title-from': cfg.titleFrom,
          '--wc-title-mid': cfg.titleMid,
          '--wc-title-mid2': cfg.titleMid2,
          '--wc-title-to': cfg.titleTo,
          '--wc-ray-opacity': String(cfg.rayOpacity),
        } as React.CSSProperties
      }
    >
      {/* Crisp Deep-Sea Midnight Vignette + Focused Golden Sunbeams + Treasure Floor Glint */}
      <div className="wc-backdrop pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="wc-godrays-wrap pointer-events-none" aria-hidden="true">
        <div className="wc-godrays" />
        <div className="wc-godrays wc-godrays--counter" />
      </div>
      <div className="wc-stage-floor pointer-events-none absolute inset-x-0 bottom-0 h-[24%]" aria-hidden="true" />

      {/* Brief Theatrical Radial Light Pulse on Tier Escalation */}
      {!shouldReduceMotion && tierShake > 0 && (
        <div
          key={`flash-${currentTier}-${tierShake}`}
          className="wc-stage-flash pointer-events-none absolute inset-0 z-[8]"
          aria-hidden="true"
        />
      )}

      {/* 2D Canvas Physics Spanish Gold Doubloon Fountain & Crisp Golden Sparkles */}
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[12] h-full w-full"
      />

      {/* Articulated Swashbuckler Pirate Avatar Celebrating on the Right Flank */}
      <motion.div
        initial={shouldReduceMotion ? { opacity: 0 } : { x: '68%', y: '28%', rotate: 14, opacity: 0 }}
        animate={
          shouldReduceMotion
            ? { opacity: 1 }
            : { x: ['68%', '-2%', '0%'], y: ['28%', '-2%', '0%'], rotate: [14, -2, 0], opacity: [0, 1, 1] }
        }
        transition={
          shouldReduceMotion
            ? { duration: 0.25 }
            : { duration: 0.56, times: [0, 0.72, 1], ease: [0.22, 1, 0.36, 1] }
        }
        className="wc-swashbuckler pointer-events-none"
        aria-hidden="true"
      >
        <div className="wc-swashbuckler__aura" />
        <Swashbuckler
          key={`wc-swash-${tierShake}`}
          double={tierShake === 0}
          delay={tierShake === 0 ? 0.24 : 0.04}
          variant="cameo"
          className="wc-swashbuckler__figure"
        />
      </motion.div>

      {/* Unified Center Stage with Tier-Up Impact Shake */}
      <motion.div
        initial={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, y: 20, scale: 0.94 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.34, ease: [0.16, 1, 0.3, 1] }}
        className="relative z-20 flex w-full max-w-[760px] flex-col items-center"
      >
        <motion.div
          animate={stageControls}
          className="wc-stage-stack relative flex w-full flex-col items-center"
        >
          {/* Expanding Golden Shockwave Rings & Radial Sparkle Shards on Escalation */}
          {!shouldReduceMotion && (
            <div key={`impact-${currentTier}-${tierShake}`} className="wc-impact-burst" aria-hidden="true">
              <span className="wc-shockwave wc-shockwave--primary" />
              <span className="wc-shockwave wc-shockwave--echo" />
              {IMPACT_SHARDS.map((s) => (
                <span
                  key={s.id}
                  className={`wc-shard ${
                    s.kind === 'needle'
                      ? 'wc-shard--needle'
                      : s.kind === 'diamond'
                      ? 'wc-shard--diamond'
                      : ''
                  }`}
                  style={
                    {
                      '--shard-angle': `${s.angleDeg}deg`,
                      '--shard-dist': `${s.dist}px`,
                      '--shard-size': `${s.size}px`,
                    } as React.CSSProperties
                  }
                />
              ))}
            </div>
          )}

          {/* ONE Unified Hand-Painted Golden-Winged Monument Plaque (1280 x 611) */}
          <motion.div
            animate={monumentControls}
            className={`wc-monument relative z-20 ${isCountupFinished ? 'wc-monument--settled' : ''}`}
          >
            <span className="wc-monument__glow" aria-hidden="true" />

            <Image
              src="/assets/sea-raider/ui/win-monument-plaque.png"
              alt=""
              fill
              unoptimized
              priority
              sizes="(max-width: 640px) 94vw, 720px"
              className="object-contain pointer-events-none select-none z-0 drop-shadow-[0_24px_48px_rgba(0,0,0,0.72)]"
            />

            {/* Clipped Specular Sheen Sweep on Count-Up Completion */}
            {!shouldReduceMotion && isCountupFinished && (
              <div className="wc-monument__sheen-clip" aria-hidden="true">
                <span className="wc-monument__sheen" />
              </div>
            )}

            {/* Inner Recessed Burnished-Mahogany Typography Stage */}
            <div className="wc-monument__inner">
              <motion.div
                key={`headline-${currentTier}-${tierShake}`}
                initial={shouldReduceMotion ? { opacity: 1 } : { opacity: 0, scale: 1.18, y: -6 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                transition={
                  shouldReduceMotion
                    ? { duration: 0.08 }
                    : { type: 'spring', stiffness: 460, damping: 26, mass: 0.85 }
                }
                className={`wc-headline-stack ${isLongTitle ? 'wc-headline-stack--long' : ''}`}
              >
                <span className="wc-headline-shadow" aria-hidden="true">
                  {cfg.title}
                </span>
                <h2 className="wc-headline-text">{cfg.title}</h2>
              </motion.div>

              <div className="wc-divider" aria-hidden="true">
                <span className="wc-divider__line" />
                <span className="wc-divider__gem" />
                <span className="wc-divider__line wc-divider__line--right" />
              </div>

              <div className={`wc-amount ${amountDensityClass}`} aria-live="polite">
                <span className="wc-amount__shadow" aria-hidden="true">
                  {formattedAmount}
                </span>
                <span className="wc-amount__value">{formattedAmount}</span>
              </div>
            </div>

            {/* Multiplier Badge Perched at the Bottom Anchor Rim */}
            <div className="wc-mult-badge tabular-nums">
              <span className="wc-mult-badge__value">{liveMultiplier.toFixed(1)}×</span>
              <span className="wc-mult-badge__label">{toSocialText('BET', isSocial)}</span>
            </div>
          </motion.div>

          {/* Skip Prompt + Regulatory Disclaimer (Auto-dismisses ~2.5s after count-up finishes) */}
          <div className="wc-footer-wrap pointer-events-none relative z-20">
            <div className="wc-meta-row">
              {!isCountupFinished && (
                <span className="wc-skip-hint">
                  <span className="wc-skip-hint__pulse" aria-hidden="true" />
                  <span>CLICK OR PRESS SPACE TO SKIP</span>
                </span>
              )}

              <span className="wc-disclaimer">
                {toSocialText('The displayed total is the amount won.', isSocial)}
              </span>
            </div>
          </div>
        </motion.div>
      </motion.div>
    </div>
  );
}
