'use client';

import React, { useEffect, useRef } from 'react';

export interface ExplosionItem {
  id: string;
  xPercent: number; // 0..100% within grid
  yPercent: number; // 0..100% within grid
  type: 'wild' | 'bigwin';
  label?: string;
}

export interface ExplosionEffectProps {
  explosions: ExplosionItem[];
  onComplete?: (id: string) => void;
}

interface CoreFlash {
  x: number;
  y: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  isBigWin: boolean;
}

interface ShockRing {
  x: number;
  y: number;
  r0: number;
  r1: number;
  w0: number;
  w1: number;
  color: string;
  glowColor: string;
  delay: number;
  life: number;
  maxLife: number;
}

type ParticleKind = 'streak' | 'doubloon' | 'ember';

interface BurstParticle {
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  gravity: number;
  drag: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  coreColor: string;
  rot: number;
  rotSpeed: number;
  spinPhase: number;
  spinSpeed: number;
  swayAmp: number;
  swayFreq: number;
}

interface ActiveBurst {
  id: string;
  startTime: number;
  durationMs: number;
}

const BURST_COMPLETE_MS = 820;
const CANVAS_PAD_FRAC = 0.12; // 12% bleed around grid so bursts never clip at edges

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeOutCubic(t: number): number {
  const u = 1 - t;
  return 1 - u * u * u;
}

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function seededRand(seed: number, salt: number): number {
  const x = Math.sin(seed * 9137.13 + salt * 127.1 + 1.6180339) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * Draw a spinning 3D embossed Spanish gold doubloon with edge thickness,
 * stamped coin relief, and face-on specular glint.
 */
function drawDoubloon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  spinPhase: number,
  tilt: number,
  alpha: number
) {
  if (radius <= 0.4 || alpha <= 0.01) return;
  const cosSpin = Math.cos(spinPhase);
  const scaleX = Math.max(0.14, Math.abs(cosSpin));
  const rimShift = (cosSpin >= 0 ? -1 : 1) * Math.max(0.9, radius * 0.24) * (1 - scaleX * 0.55);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(tilt);

  // Burnished dark-gold coin rim edge for authentic 3D thickness
  ctx.beginPath();
  ctx.ellipse(rimShift, 0, radius * scaleX, radius, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#78350f';
  ctx.fill();

  // Main coin face with warm metallic gradient
  ctx.beginPath();
  ctx.ellipse(0, 0, radius * scaleX, radius, 0, 0, Math.PI * 2);
  const faceGrad = ctx.createRadialGradient(
    -radius * 0.28 * scaleX,
    -radius * 0.3,
    radius * 0.08,
    0,
    0,
    radius * 1.05
  );
  faceGrad.addColorStop(0, '#fff7cc');
  faceGrad.addColorStop(0.32, '#f6c84c');
  faceGrad.addColorStop(0.75, '#c98216');
  faceGrad.addColorStop(1, '#7c3f08');
  ctx.fillStyle = faceGrad;
  ctx.fill();

  // Crisp bevelled outer lip
  ctx.lineWidth = Math.max(0.65, radius * 0.13);
  ctx.strokeStyle = 'rgba(255, 243, 196, 0.85)';
  ctx.stroke();

  // Embossed inner milled ring & Spanish cross emblem when angled toward viewer
  if (scaleX > 0.32) {
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * 0.66 * scaleX, radius * 0.66, 0, 0, Math.PI * 2);
    ctx.lineWidth = Math.max(0.5, radius * 0.09);
    ctx.strokeStyle = 'rgba(120, 53, 15, 0.55)';
    ctx.stroke();

    const arm = radius * 0.38;
    ctx.beginPath();
    ctx.moveTo(0, -arm);
    ctx.lineTo(0, arm);
    ctx.moveTo(-arm * scaleX, 0);
    ctx.lineTo(arm * scaleX, 0);
    ctx.lineWidth = Math.max(0.55, radius * 0.11);
    ctx.strokeStyle = 'rgba(255, 246, 205, 0.72)';
    ctx.stroke();
  }

  // Face-on specular glint flash
  const faceGlint = clamp01((Math.abs(cosSpin) - 0.68) / 0.32);
  if (faceGlint > 0.01) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha * faceGlint * 0.72;
    const glintGrad = ctx.createRadialGradient(
      -radius * 0.25 * scaleX,
      -radius * 0.28,
      0,
      -radius * 0.25 * scaleX,
      -radius * 0.28,
      radius * 0.85
    );
    glintGrad.addColorStop(0, '#ffffff');
    glintGrad.addColorStop(0.4, 'rgba(254, 240, 138, 0.55)');
    glintGrad.addColorStop(1, 'rgba(254, 240, 138, 0)');
    ctx.fillStyle = glintGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, radius * scaleX, radius, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Draw a tapering calligraphic golden spark streak oriented along its velocity vector.
 */
function drawCalligraphicStreak(
  ctx: CanvasRenderingContext2D,
  p: BurstParticle,
  t: number,
  alpha: number
) {
  const speed = Math.hypot(p.vx, p.vy);
  const angle = Math.atan2(p.vy, p.vx);
  const headR = Math.max(0.7, p.size * 0.42 * (1 - t * 0.52));
  const tailLen = Math.max(p.size * 1.9, Math.min(p.size * 6.4, speed * 0.055)) * (1 - t * 0.28);

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = alpha;
  ctx.translate(p.x, p.y);
  ctx.rotate(angle);

  // Outer golden calligraphic teardrop body (pointed tail -> rounded head)
  const bodyGrad = ctx.createLinearGradient(-tailLen, 0, headR * 1.4, 0);
  bodyGrad.addColorStop(0, 'rgba(245, 158, 11, 0)');
  bodyGrad.addColorStop(0.45, p.color);
  bodyGrad.addColorStop(1, p.coreColor);

  ctx.beginPath();
  ctx.moveTo(-tailLen, 0);
  ctx.quadraticCurveTo(-tailLen * 0.22, -headR * 1.35, headR * 1.1, 0);
  ctx.quadraticCurveTo(-tailLen * 0.22, headR * 1.35, -tailLen, 0);
  ctx.closePath();
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  // Hot champagne-white pinpoint tip
  ctx.beginPath();
  ctx.arc(headR * 0.2, 0, headR * 0.72, 0, Math.PI * 2);
  ctx.fillStyle = p.coreColor;
  ctx.fill();

  ctx.restore();
}

export default function ExplosionEffect({
  explosions,
  onComplete,
}: ExplosionEffectProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef<{ w: number; h: number; dpr: number }>({ w: 0, h: 0, dpr: 1 });
  const rafIdRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);
  const reducedMotionRef = useRef<boolean>(false);

  const onCompleteRef = useRef<((id: string) => void) | undefined>(onComplete);
  useEffect(() => {
    onCompleteRef.current = onComplete;
  }, [onComplete]);

  // Mutable animation pools (zero React re-renders during 60fps playback)
  const flashesRef = useRef<CoreFlash[]>([]);
  const ringsRef = useRef<ShockRing[]>([]);
  const particlesRef = useRef<BurstParticle[]>([]);
  const burstsRef = useRef<ActiveBurst[]>([]);

  // Lifecycle guards so each ExplosionItem spawns once and completes once
  const firedIdsRef = useRef<Set<string>>(new Set());
  const completedIdsRef = useRef<Set<string>>(new Set());
  const fallbackTimersRef = useRef<Map<string, number>>(new Map());
  const startLoopRef = useRef<() => void>(() => {});

  const syncCanvasSize = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.round(rect.width * dpr);
    const ph = Math.round(rect.height * dpr);
    if (canvas.width !== pw || canvas.height !== ph) {
      canvas.width = pw;
      canvas.height = ph;
    }
    sizeRef.current = { w: rect.width, h: rect.height, dpr };
  };

  const completeBurst = (id: string) => {
    if (completedIdsRef.current.has(id)) return;
    completedIdsRef.current.add(id);

    const timer = fallbackTimersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      fallbackTimersRef.current.delete(id);
    }

    onCompleteRef.current?.(id);
  };

  // Mount ResizeObserver, reduced-motion listener, and RAF engine (idle = 0% CPU)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotionRef.current = mq.matches;
    const onMqChange = (e: MediaQueryListEvent) => {
      reducedMotionRef.current = e.matches;
    };
    mq.addEventListener('change', onMqChange);

    syncCanvasSize();
    const ro = new ResizeObserver(syncCanvasSize);
    ro.observe(canvas);

    const tick = (now: number) => {
      const dt =
        lastTimeRef.current > 0
          ? Math.min(0.05, Math.max(0.001, (now - lastTimeRef.current) / 1000))
          : 0.016;
      lastTimeRef.current = now;

      const { w, h, dpr } = sizeRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const flashes = flashesRef.current;
      const rings = ringsRef.current;
      const particles = particlesRef.current;
      const bursts = burstsRef.current;

      // 1. Silky additive radial golden-champagne core flashes (280ms)
      for (let i = flashes.length - 1; i >= 0; i--) {
        const f = flashes[i];
        f.life += dt;
        if (f.life >= f.maxLife) {
          flashes.splice(i, 1);
          continue;
        }
        const t = clamp01(f.life / f.maxLife);
        const expand = easeOutCubic(t);
        const rad = f.maxRadius * (0.28 + 0.72 * expand);
        // Smooth bell-in, silk-out envelope
        const fade = t < 0.14 ? t / 0.14 : Math.pow(1 - (t - 0.14) / 0.86, 1.55);
        const alpha = clamp01(fade) * (f.isBigWin ? 0.92 : 0.82);

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = alpha;

        // Multi-stop champagne-gold radial bloom (zero hard border ring)
        const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, rad);
        grad.addColorStop(0, 'rgba(255, 253, 240, 0.98)');
        grad.addColorStop(0.24, 'rgba(254, 236, 162, 0.72)');
        grad.addColorStop(0.58, f.isBigWin ? 'rgba(245, 174, 48, 0.32)' : 'rgba(238, 168, 44, 0.26)');
        grad.addColorStop(1, 'rgba(217, 119, 6, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(f.x, f.y, rad, 0, Math.PI * 2);
        ctx.fill();

        // Delicate rotating 4-point specular glint fused into the core
        const glintR = rad * 0.92;
        const glintW = Math.max(1.5, rad * 0.085 * (1 - t * 0.5));
        ctx.translate(f.x, f.y);
        ctx.rotate(t * 0.24);
        ctx.globalAlpha = alpha * 0.65;
        const glintGrad = ctx.createRadialGradient(0, 0, 0, 0, 0, glintR);
        glintGrad.addColorStop(0, '#ffffff');
        glintGrad.addColorStop(0.35, 'rgba(254, 243, 199, 0.75)');
        glintGrad.addColorStop(1, 'rgba(251, 191, 36, 0)');
        ctx.fillStyle = glintGrad;
        ctx.beginPath();
        ctx.moveTo(0, -glintR);
        ctx.quadraticCurveTo(glintW, -glintW, glintR, 0);
        ctx.quadraticCurveTo(glintW, glintW, 0, glintR);
        ctx.quadraticCurveTo(-glintW, glintW, -glintR, 0);
        ctx.quadraticCurveTo(-glintW, -glintW, 0, -glintR);
        ctx.closePath();
        ctx.fill();

        ctx.restore();
      }

      // 2. Dual thin luminous expanding antique-gold shockwave rings (easeOutCubic, 3px -> 0.4px)
      for (let i = rings.length - 1; i >= 0; i--) {
        const ring = rings[i];
        if (ring.delay > 0) {
          ring.delay -= dt;
          continue;
        }
        ring.life += dt;
        if (ring.life >= ring.maxLife) {
          rings.splice(i, 1);
          continue;
        }
        const t = clamp01(ring.life / ring.maxLife);
        const eased = easeOutCubic(t);
        const r = ring.r0 + (ring.r1 - ring.r0) * eased;
        const lineWidth = ring.w0 + (ring.w1 - ring.w0) * t;
        const alpha = (t < 0.08 ? t / 0.08 : 1) * Math.pow(1 - t, 1.45) * 0.88;

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = clamp01(alpha);
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, r, 0, Math.PI * 2);
        ctx.strokeStyle = ring.color;
        ctx.lineWidth = Math.max(0.4, lineWidth);
        ctx.shadowColor = ring.glowColor;
        ctx.shadowBlur = 10 * (1 - t * 0.55);
        ctx.stroke();
        ctx.restore();
      }

      // 3. Physically-simulated particles: calligraphic spark streaks, 3D doubloons, drifting embers
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life += dt;
        if (p.life >= p.maxLife) {
          particles.splice(i, 1);
          continue;
        }
        const t = clamp01(p.life / p.maxLife);
        const dragFactor = Math.pow(p.drag, dt * 60);
        p.vx *= dragFactor;
        p.vy = p.vy * dragFactor + p.gravity * dt;

        const sway =
          p.swayAmp > 0 ? Math.sin(p.life * p.swayFreq + p.spinPhase) * p.swayAmp * dt : 0;
        p.x += p.vx * dt + sway;
        p.y += p.vy * dt;
        p.rot += p.rotSpeed * dt;
        p.spinPhase += p.spinSpeed * dt;

        const alpha = t < 0.1 ? t / 0.1 : Math.pow(1 - (t - 0.1) / 0.9, 1.25);

        if (p.kind === 'doubloon') {
          const shrink = t > 0.72 ? 1 - ((t - 0.72) / 0.28) * 0.35 : 1;
          drawDoubloon(ctx, p.x, p.y, p.size * shrink, p.spinPhase, p.rot, clamp01(alpha));
        } else if (p.kind === 'streak') {
          drawCalligraphicStreak(ctx, p, t, clamp01(alpha));
        } else {
          // Warm drifting ember with soft radial glow
          const rad = Math.max(0.8, p.size * (1 - t * 0.45));
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = clamp01(alpha) * 0.92;
          const emberGrad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad * 2.1);
          emberGrad.addColorStop(0, p.coreColor);
          emberGrad.addColorStop(0.38, p.color);
          emberGrad.addColorStop(1, 'rgba(217, 119, 6, 0)');
          ctx.fillStyle = emberGrad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, rad * 2.1, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // 4. Fire burst completion cleanly at 820ms
      for (let i = bursts.length - 1; i >= 0; i--) {
        const b = bursts[i];
        if (now - b.startTime >= b.durationMs) {
          bursts.splice(i, 1);
          completeBurst(b.id);
        }
      }

      const hasWork =
        flashes.length > 0 ||
        rings.length > 0 ||
        particles.length > 0 ||
        bursts.length > 0;

      if (hasWork) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      } else {
        ctx.clearRect(0, 0, w, h);
        rafIdRef.current = null;
        lastTimeRef.current = 0;
      }
    };

    startLoopRef.current = () => {
      if (rafIdRef.current !== null || reducedMotionRef.current) return;
      lastTimeRef.current = 0;
      rafIdRef.current = window.requestAnimationFrame(tick);
    };

    const timersMap = fallbackTimersRef.current;

    return () => {
      ro.disconnect();
      mq.removeEventListener('change', onMqChange);
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
      timersMap.forEach((timerId) => window.clearTimeout(timerId));
      timersMap.clear();
    };
  }, []);

  // Spawn canvas burst effects once per incoming ExplosionItem id
  useEffect(() => {
    const activeIds = new Set((explosions || []).map((e) => e.id));

    // Prune tracking sets for IDs already removed by parent
    firedIdsRef.current.forEach((id) => {
      if (!activeIds.has(id)) {
        firedIdsRef.current.delete(id);
        completedIdsRef.current.delete(id);
      }
    });

    if (!explosions || explosions.length === 0) return;

    syncCanvasSize();

    for (const item of explosions) {
      if (firedIdsRef.current.has(item.id)) continue;
      firedIdsRef.current.add(item.id);

      // Immediately complete on prefers-reduced-motion
      if (reducedMotionRef.current) {
        const timerId = window.setTimeout(() => completeBurst(item.id), 0);
        fallbackTimersRef.current.set(item.id, timerId);
        continue;
      }

      const { w, h } = sizeRef.current;
      const gridScale = 1 + CANVAS_PAD_FRAC * 2;
      const gridW = w > 0 ? w / gridScale : 600;
      const gridH = h > 0 ? h / gridScale : 360;
      const padX = (w - gridW) * 0.5;
      const padY = (h - gridH) * 0.5;

      const cx = padX + (item.xPercent / 100) * gridW;
      const cy = padY + (item.yPercent / 100) * gridH;
      const isBigWin = item.type === 'bigwin';
      const scale = Math.max(0.6, Math.min(1.45, Math.min(gridW, gridH) / 380));
      const seed = hashSeed(item.id);

      // 1. Silky additive radial golden-champagne core flash (280ms)
      flashesRef.current.push({
        x: cx,
        y: cy,
        maxRadius: (isBigWin ? 96 : 66) * scale,
        life: 0,
        maxLife: 0.28,
        isBigWin,
      });

      // 2. Dual thin luminous expanding antique-gold shockwave rings (3px -> 0.4px)
      ringsRef.current.push(
        {
          x: cx,
          y: cy,
          r0: 6 * scale,
          r1: (isBigWin ? 124 : 84) * scale,
          w0: 3.0 * scale,
          w1: 0.4,
          color: isBigWin ? '#f7cf68' : '#f0bc4c',
          glowColor: 'rgba(245, 184, 56, 0.72)',
          delay: 0,
          life: 0,
          maxLife: isBigWin ? 0.58 : 0.48,
        },
        {
          x: cx,
          y: cy,
          r0: 4 * scale,
          r1: (isBigWin ? 88 : 60) * scale,
          w0: 2.2 * scale,
          w1: 0.4,
          color: '#fef3c7',
          glowColor: 'rgba(254, 240, 138, 0.58)',
          delay: 0.045,
          life: 0,
          maxLife: isBigWin ? 0.50 : 0.42,
        }
      );

      // 3. 18–26 physically-simulated particles (streaks + 3D doubloons + warm embers)
      const streakCount = isBigWin ? 11 : 8;
      const doubloonCount = isBigWin ? 7 : 5;
      const emberCount = isBigWin ? 8 : 5;

      // 3a. Calligraphic golden spark streaks
      for (let i = 0; i < streakCount; i++) {
        const r1 = seededRand(seed, i * 13 + 1);
        const r2 = seededRand(seed, i * 13 + 2);
        const r3 = seededRand(seed, i * 13 + 3);
        const r4 = seededRand(seed, i * 13 + 4);
        const angle = (i / streakCount) * Math.PI * 2 + (r1 - 0.5) * 0.44;
        const speed = (isBigWin ? 210 + r2 * 220 : 155 + r2 * 160) * scale;
        const warmGold = i % 3 === 0 ? '#fde68a' : i % 3 === 1 ? '#f5b93a' : '#eab308';

        particlesRef.current.push({
          kind: 'streak',
          x: cx + Math.cos(angle) * 6 * scale,
          y: cy + Math.sin(angle) * 6 * scale,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 18 * scale,
          gravity: (95 + r3 * 65) * scale,
          drag: 0.915 + r4 * 0.025,
          size: (2.8 + r3 * 2.4) * scale,
          life: 0,
          maxLife: 0.44 + r4 * 0.24,
          color: warmGold,
          coreColor: '#fffbeb',
          rot: angle,
          rotSpeed: 0,
          spinPhase: 0,
          spinSpeed: 0,
          swayAmp: 0,
          swayFreq: 0,
        });
      }

      // 3b. Embossed spinning 3D Spanish gold doubloons
      for (let i = 0; i < doubloonCount; i++) {
        const r1 = seededRand(seed, 200 + i * 17 + 1);
        const r2 = seededRand(seed, 200 + i * 17 + 2);
        const r3 = seededRand(seed, 200 + i * 17 + 3);
        const r4 = seededRand(seed, 200 + i * 17 + 4);
        const r5 = seededRand(seed, 200 + i * 17 + 5);
        // Upward-fanned ballistic burst so doubloons arc gracefully under gravity
        const angle = -Math.PI * 0.5 + (i / (doubloonCount - 1) - 0.5) * Math.PI * 1.45 + (r1 - 0.5) * 0.28;
        const speed = (isBigWin ? 145 + r2 * 135 : 115 + r2 * 105) * scale;

        particlesRef.current.push({
          kind: 'doubloon',
          x: cx + Math.cos(angle) * 5 * scale,
          y: cy + Math.sin(angle) * 5 * scale,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - (45 + r3 * 45) * scale,
          gravity: (330 + r4 * 90) * scale,
          drag: 0.976,
          size: (isBigWin ? 6.4 + r3 * 3.0 : 5.4 + r3 * 2.4) * scale,
          life: 0,
          maxLife: 0.68 + r5 * 0.14,
          color: '#f59e0b',
          coreColor: '#fef3c7',
          rot: (r1 - 0.5) * 0.8,
          rotSpeed: (r4 - 0.5) * 5.2,
          spinPhase: r2 * Math.PI * 2,
          spinSpeed: (r5 > 0.5 ? 1 : -1) * (10 + r3 * 7),
          swayAmp: 0,
          swayFreq: 0,
        });
      }

      // 3c. Warm drifting embers
      for (let i = 0; i < emberCount; i++) {
        const r1 = seededRand(seed, 400 + i * 19 + 1);
        const r2 = seededRand(seed, 400 + i * 19 + 2);
        const r3 = seededRand(seed, 400 + i * 19 + 3);
        const r4 = seededRand(seed, 400 + i * 19 + 4);
        const angle = (i / emberCount) * Math.PI * 2 + (r1 - 0.5) * 0.7;
        const speed = (isBigWin ? 65 + r2 * 95 : 48 + r2 * 74) * scale;
        const emberColor =
          i % 3 === 0
            ? 'rgba(251, 191, 36, 0.92)'
            : i % 3 === 1
            ? 'rgba(245, 158, 11, 0.88)'
            : 'rgba(234, 128, 42, 0.85)';

        particlesRef.current.push({
          kind: 'ember',
          x: cx + Math.cos(angle) * 8 * scale,
          y: cy + Math.sin(angle) * 8 * scale,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 12 * scale,
          gravity: (20 + r3 * 38) * scale,
          drag: 0.945 + r4 * 0.02,
          size: (2.2 + r3 * 2.2) * scale,
          life: 0,
          maxLife: 0.62 + r4 * 0.2,
          color: emberColor,
          coreColor: '#fffbeb',
          rot: 0,
          rotSpeed: 0,
          spinPhase: r1 * Math.PI * 2,
          spinSpeed: 0,
          swayAmp: (14 + r2 * 18) * scale,
          swayFreq: 7 + r3 * 5,
        });
      }

      burstsRef.current.push({
        id: item.id,
        startTime: performance.now(),
        durationMs: BURST_COMPLETE_MS,
      });

      // Fallback timer guarantees onComplete fires cleanly even if browser tab pauses RAF
      const fallbackTimer = window.setTimeout(() => completeBurst(item.id), BURST_COMPLETE_MS + 40);
      fallbackTimersRef.current.set(item.id, fallbackTimer);

      startLoopRef.current();
    }
  }, [explosions]);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none z-40"
      style={{
        position: 'absolute',
        inset: `-${CANVAS_PAD_FRAC * 100}%`,
        width: `${(1 + CANVAS_PAD_FRAC * 2) * 100}%`,
        height: `${(1 + CANVAS_PAD_FRAC * 2) * 100}%`,
        pointerEvents: 'none',
      }}
      aria-hidden="true"
    />
  );
}
