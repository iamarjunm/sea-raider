'use client';

import React, { useEffect, useImperativeHandle, useRef, forwardRef } from 'react';
import { SymbolId, PaylineHit } from '../../lib/slot-engine';

export interface ReelFxCanvasHandle {
  emitColumnLand: (colIdx: number, symbols: SymbolId[]) => void;
  emitWinHit: (hit: PaylineHit, grid: SymbolId[][]) => void;
}

interface ReelFxCanvasProps {
  activeHit: PaylineHit | null;
  activeHitKey: string;
  grid: SymbolId[][];
  teaseReels: boolean[];
  anyReelSpinning: boolean;
}

// Match .reel-window-grid column proportions (19.44fr 20.33fr 20.34fr 20.33fr 19.56fr, gap 1.15%)
const COL_WEIGHTS = [19.44, 20.33, 20.34, 20.33, 19.56];
const COL_WEIGHT_SUM = COL_WEIGHTS.reduce((acc, w) => acc + w, 0);
const COL_GAP_FRAC = 0.0115;
const GRID_PAD_X = 0.0035;
const GRID_PAD_TOP = 0.004;
const GRID_PAD_BOTTOM = 0.006;

const ROYAL_GEM_COLORS: Record<string, { primary: string; secondary: string; core: string }> = {
  L1: { primary: '#fb7185', secondary: '#e11d48', core: '#fff1f2' }, // Ace — Ruby
  L2: { primary: '#60a5fa', secondary: '#2563eb', core: '#eff6ff' }, // King — Sapphire
  L3: { primary: '#c084fc', secondary: '#9333ea', core: '#faf5ff' }, // Queen — Amethyst
  L4: { primary: '#34d399', secondary: '#059669', core: '#ecfdf5' }, // Jack — Emerald
  L5: { primary: '#22d3ee', secondary: '#0891b2', core: '#ecfeff' }, // Ten — Aqua
};

type SparkShape = 'circle' | 'streak' | 'diamond4' | 'ember' | 'smoke' | 'coin' | 'gem' | 'dust';

interface Spark {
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
  shape: SparkShape;
  rot: number;
  rotSpeed: number;
  spinPhase: number;
  spinSpeed: number;
  swayAmp: number;
  swayFreq: number;
  delay?: number;
}

interface RingFx {
  x: number;
  y: number;
  r0: number;
  r1: number;
  color: string;
  secondaryColor?: string;
  lineWidth: number;
  life: number;
  maxLife: number;
  delay?: number;
}

interface SlashFx {
  x0: number;
  y0: number;
  cx: number;
  cy: number;
  x1: number;
  y1: number;
  color: string;
  coreColor: string;
  width: number;
  life: number;
  maxLife: number;
  delay: number;
}

interface FlareFx {
  x: number;
  y: number;
  rays: number;
  radius: number;
  rot: number;
  rotSpeed: number;
  color: string;
  innerColor: string;
  life: number;
  maxLife: number;
  kind: 'sunburst' | 'muzzle' | 'compass';
  delay: number;
}

interface VortexParticle {
  cx: number;
  cy: number;
  angle: number;
  angularVel: number;
  radius: number;
  radialVel: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
  delay?: number;
}

interface ArcCoin {
  x0: number;
  y0: number;
  cx: number;
  cy: number;
  x1: number;
  y1: number;
  size: number;
  life: number;
  maxLife: number;
  delay: number;
  spinPhase: number;
  spinSpeed: number;
}

interface CellRect {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  cx: number;
  cy: number;
  w: number;
  h: number;
}

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeOutCubic(t: number): number {
  const u = 1 - t;
  return 1 - u * u * u;
}

function easeInOutQuad(t: number): number {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

const MAX_SPARKS = 360;
const MAX_VORTEX = 90;

const ReelFxCanvas = forwardRef<ReelFxCanvasHandle, ReelFxCanvasProps>(function ReelFxCanvas(
  { activeHit, activeHitKey, grid, teaseReels, anyReelSpinning },
  ref
) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sizeRef = useRef<{ w: number; h: number; dpr: number }>({ w: 0, h: 0, dpr: 1 });
  const rafIdRef = useRef<number | null>(null);
  const lastTimeRef = useRef<number>(0);
  const reducedMotionRef = useRef<boolean>(false);

  const teaseReelsRef = useRef<boolean[]>(teaseReels);
  const teaseSpawnAccRef = useRef<number>(0);

  // Mutable particle & effect pools (zero React re-renders)
  const sparksRef = useRef<Spark[]>([]);
  const ringsRef = useRef<RingFx[]>([]);
  const slashesRef = useRef<SlashFx[]>([]);
  const flaresRef = useRef<FlareFx[]>([]);
  const vorticesRef = useRef<VortexParticle[]>([]);
  const arcCoinsRef = useRef<ArcCoin[]>([]);

  // Compute grid cell rectangle in canvas CSS pixel coordinates (canvas has inset: -6%, width/height: 112%)
  const getGridBounds = () => {
    const { w, h } = sizeRef.current;
    const gridW = w / 1.12;
    const gridH = h / 1.12;
    const padX = (w - gridW) * 0.5;
    const padY = (h - gridH) * 0.5;
    return { padX, padY, gridW, gridH };
  };

  const getCellRect = (col: number, row: number): CellRect => {
    const { padX, padY, gridW, gridH } = getGridBounds();
    const innerW = gridW * (1 - GRID_PAD_X * 2);
    const innerH = gridH * (1 - GRID_PAD_TOP - GRID_PAD_BOTTOM);
    const totalGapW = innerW * COL_GAP_FRAC * 4;
    const usableW = innerW - totalGapW;

    let xCursor = padX + gridW * GRID_PAD_X;
    for (let c = 0; c < col; c++) {
      xCursor += usableW * (COL_WEIGHTS[c] / COL_WEIGHT_SUM) + innerW * COL_GAP_FRAC;
    }
    const cellW = usableW * (COL_WEIGHTS[col] / COL_WEIGHT_SUM);
    const cellH = innerH / 3;
    const y0 = padY + gridH * GRID_PAD_TOP + row * cellH;
    return {
      x0: xCursor,
      x1: xCursor + cellW,
      y0,
      y1: y0 + cellH,
      cx: xCursor + cellW * 0.5,
      cy: y0 + cellH * 0.5,
      w: cellW,
      h: cellH,
    };
  };

  const pushSpark = (s: Spark) => {
    const arr = sparksRef.current;
    if (arr.length >= MAX_SPARKS) {
      arr.shift();
    }
    arr.push(s);
  };

  const pushVortex = (v: VortexParticle) => {
    const arr = vorticesRef.current;
    if (arr.length >= MAX_VORTEX) {
      arr.shift();
    }
    arr.push(v);
  };

  const startLoopRef = useRef<() => void>(() => {});

  // Emit impact particles when a column slams into its resting stop
  const emitColumnLand = (colIdx: number, symbols: SymbolId[]) => {
    if (reducedMotionRef.current) return;
    if (sizeRef.current.w <= 0 || sizeRef.current.h <= 0) return;

    const bottomCell = getCellRect(colIdx, 2);
    const scale = Math.max(0.55, Math.min(1.35, bottomCell.w / 145));

    // 1. Subtle golden dust puffs along bottom of landed column
    for (let i = 0; i < 8; i++) {
      const t = (i + 0.5) / 8;
      const px = bottomCell.x0 + bottomCell.w * (0.12 + t * 0.76) + rand(-6, 6) * scale;
      const py = bottomCell.y1 - rand(2, 9) * scale;
      const spreadDir = (t - 0.5) * 2;
      pushSpark({
        x: px,
        y: py,
        vx: spreadDir * rand(28, 74) * scale,
        vy: rand(-26, -6) * scale,
        gravity: 34 * scale,
        drag: 0.92,
        size: rand(4.5, 9.5) * scale,
        life: 0,
        maxLife: rand(0.32, 0.52),
        color: i % 2 === 0 ? 'rgba(255, 214, 118, 0.55)' : 'rgba(222, 168, 72, 0.42)',
        coreColor: 'rgba(255, 246, 214, 0.45)',
        shape: 'dust',
        rot: rand(0, Math.PI * 2),
        rotSpeed: rand(-1.8, 1.8),
        spinPhase: 0,
        spinSpeed: 0,
        swayAmp: 0,
        swayFreq: 0,
      });
    }

    // 2. Per-symbol landing impact flourishes
    for (let row = 0; row < 3; row++) {
      const sym = symbols[row];
      if (!sym) continue;
      const cell = getCellRect(colIdx, row);

      if (sym === 'WILD') {
        // Radial burst of gleaming golden sparks + brief emerald ember arcs
        ringsRef.current.push({
          x: cell.cx,
          y: cell.cy,
          r0: cell.w * 0.14,
          r1: cell.w * 0.68,
          color: '#34d399',
          secondaryColor: '#fde047',
          lineWidth: 3.2 * scale,
          life: 0,
          maxLife: 0.48,
        });
        for (let i = 0; i < 16; i++) {
          const angle = (i / 16) * Math.PI * 2 + rand(-0.18, 0.18);
          const speed = rand(110, 240) * scale;
          const isEmerald = i % 3 === 0;
          pushSpark({
            x: cell.cx + Math.cos(angle) * cell.w * 0.12,
            y: cell.cy + Math.sin(angle) * cell.h * 0.12,
            vx: Math.cos(angle) * speed,
            vy: Math.sin(angle) * speed - 24 * scale,
            gravity: isEmerald ? -60 * scale : 180 * scale,
            drag: 0.93,
            size: rand(3, 6.2) * scale,
            life: 0,
            maxLife: rand(0.36, 0.62),
            color: isEmerald ? '#34d399' : '#facc15',
            coreColor: isEmerald ? '#d1fae5' : '#fffbeb',
            shape: isEmerald ? 'ember' : 'streak',
            rot: angle,
            rotSpeed: 0,
            spinPhase: rand(0, Math.PI * 2),
            spinSpeed: 0,
            swayAmp: isEmerald ? 16 * scale : 0,
            swayFreq: 8,
          });
        }
      } else if (sym === 'SCATTER') {
        // Expanding luminous golden-teal shockwave ring + upward-rising treasure sparks
        ringsRef.current.push({
          x: cell.cx,
          y: cell.cy,
          r0: cell.w * 0.16,
          r1: cell.w * 0.86,
          color: '#fde047',
          secondaryColor: '#2dd4bf',
          lineWidth: 4 * scale,
          life: 0,
          maxLife: 0.64,
        });
        ringsRef.current.push({
          x: cell.cx,
          y: cell.cy,
          r0: cell.w * 0.08,
          r1: cell.w * 0.58,
          color: '#5eead4',
          lineWidth: 2.2 * scale,
          life: 0,
          maxLife: 0.52,
        });
        for (let i = 0; i < 16; i++) {
          const isTeal = i % 3 === 0;
          pushSpark({
            x: cell.cx + rand(-cell.w * 0.34, cell.w * 0.34),
            y: cell.cy + rand(-cell.h * 0.18, cell.h * 0.28),
            vx: rand(-52, 52) * scale,
            vy: rand(-195, -75) * scale,
            gravity: -28 * scale,
            drag: 0.95,
            size: rand(3.2, 6.5) * scale,
            life: 0,
            maxLife: rand(0.48, 0.82),
            color: isTeal ? '#2dd4bf' : '#fde047',
            coreColor: '#ffffff',
            shape: i % 4 === 0 ? 'diamond4' : 'ember',
            rot: rand(0, Math.PI),
            rotSpeed: rand(-2.5, 2.5),
            spinPhase: rand(0, Math.PI * 2),
            spinSpeed: 0,
            swayAmp: 14 * scale,
            swayFreq: rand(5, 9),
          });
        }
      } else if (sym === 'H1' || sym === 'H2' || sym === 'H3' || sym === 'H4') {
        // Refined subtle gold glint particles on premium lands
        for (let i = 0; i < 6; i++) {
          const angle = rand(0, Math.PI * 2);
          const dist = rand(0.14, 0.36);
          pushSpark({
            x: cell.cx + Math.cos(angle) * cell.w * dist,
            y: cell.cy + Math.sin(angle) * cell.h * dist,
            vx: Math.cos(angle) * rand(24, 62) * scale,
            vy: Math.sin(angle) * rand(24, 62) * scale - 18 * scale,
            gravity: 50 * scale,
            drag: 0.93,
            size: rand(3.5, 6.5) * scale,
            life: 0,
            maxLife: rand(0.32, 0.54),
            color: '#fcd34d',
            coreColor: '#fffbeb',
            shape: 'diamond4',
            rot: rand(0, Math.PI),
            rotSpeed: rand(-3, 3),
            spinPhase: 0,
            spinSpeed: 0,
            swayAmp: 0,
            swayFreq: 0,
          });
        }
      }
    }

    startLoopRef.current();
  };

  // Per-symbol living win choreography + Win-to-Dock coin arcs (staggered left-to-right by baseDelay)
  const emitSymbolWinBurst = (cell: CellRect, sym: SymbolId, scale: number, baseDelay = 0) => {
    switch (sym) {
      case 'WILD': {
        // Twin crossed antique-gold & emerald-teal cutlass slash arcs + rising sea-emerald embers + gold sparks
        slashesRef.current.push({
          x0: cell.x0 + cell.w * 0.1,
          y0: cell.y1 - cell.h * 0.14,
          cx: cell.cx - cell.w * 0.06,
          cy: cell.cy - cell.h * 0.12,
          x1: cell.x1 - cell.w * 0.1,
          y1: cell.y0 + cell.h * 0.14,
          color: '#34d399',
          coreColor: '#fffbeb',
          width: 4.8 * scale,
          life: 0,
          maxLife: 0.44,
          delay: baseDelay,
        });
        slashesRef.current.push({
          x0: cell.x1 - cell.w * 0.1,
          y0: cell.y1 - cell.h * 0.14,
          cx: cell.cx + cell.w * 0.06,
          cy: cell.cy - cell.h * 0.12,
          x1: cell.x0 + cell.w * 0.1,
          y1: cell.y0 + cell.h * 0.14,
          color: '#fbbf24',
          coreColor: '#fffbeb',
          width: 4.8 * scale,
          life: 0,
          maxLife: 0.44,
          delay: baseDelay + 0.09,
        });
        for (let i = 0; i < 12; i++) {
          const isFlame = i < 6;
          pushSpark({
            x: cell.cx + rand(-cell.w * 0.28, cell.w * 0.28),
            y: cell.cy + rand(-cell.h * 0.1, cell.h * 0.28),
            vx: rand(-36, 36) * scale,
            vy: isFlame ? rand(-130, -62) * scale : rand(-115, 75) * scale,
            gravity: isFlame ? -42 * scale : 140 * scale,
            drag: 0.94,
            size: (isFlame ? rand(3.8, 6.6) : rand(2.4, 4.6)) * scale,
            life: 0,
            maxLife: rand(0.44, 0.74),
            color: isFlame ? '#2dd4bf' : '#fbbf24',
            coreColor: isFlame ? '#d1fae5' : '#fffbeb',
            shape: isFlame ? 'ember' : 'streak',
            rot: 0,
            rotSpeed: 0,
            spinPhase: rand(0, Math.PI * 2),
            spinSpeed: 0,
            swayAmp: isFlame ? 18 * scale : 0,
            swayFreq: rand(7, 11),
            delay: baseDelay,
          });
        }
        break;
      }

      case 'H3': {
        // Treasure Chest: fountain of tumbling miniature gleaming 3D gold doubloons + emerald/ruby gem sparkles
        for (let i = 0; i < 9; i++) {
          const spread = (i / 8 - 0.5) * 2;
          pushSpark({
            x: cell.cx + rand(-cell.w * 0.14, cell.w * 0.14),
            y: cell.cy - cell.h * 0.04,
            vx: spread * rand(85, 160) * scale,
            vy: rand(-225, -135) * scale,
            gravity: 460 * scale,
            drag: 0.985,
            size: rand(5.2, 7.6) * scale,
            life: 0,
            maxLife: rand(0.62, 0.88),
            color: '#fbbf24',
            coreColor: '#fffbeb',
            shape: 'coin',
            rot: rand(-0.4, 0.4),
            rotSpeed: rand(-5, 5),
            spinPhase: rand(0, Math.PI * 2),
            spinSpeed: rand(11, 18),
            swayAmp: 0,
            swayFreq: 0,
            delay: baseDelay,
          });
        }
        for (let i = 0; i < 7; i++) {
          const isEmerald = i % 2 === 0;
          pushSpark({
            x: cell.cx + rand(-cell.w * 0.24, cell.w * 0.24),
            y: cell.cy + rand(-cell.h * 0.18, cell.h * 0.1),
            vx: rand(-90, 90) * scale,
            vy: rand(-175, -80) * scale,
            gravity: 250 * scale,
            drag: 0.96,
            size: rand(4.2, 7.0) * scale,
            life: 0,
            maxLife: rand(0.45, 0.7),
            color: isEmerald ? '#34d399' : '#fbbf24',
            coreColor: '#fffbeb',
            shape: 'diamond4',
            rot: rand(0, Math.PI),
            rotSpeed: rand(-4, 4),
            spinPhase: 0,
            spinSpeed: 0,
            swayAmp: 0,
            swayFreq: 0,
            delay: baseDelay,
          });
        }
        break;
      }

      case 'H2': {
        // Gold-Filigree Flintlocks: refined warm antique-gold flint flashes + champagne spark streaks + curling translucent smoke puffs
        const leftMuzzleX = cell.x0 + cell.w * 0.24;
        const rightMuzzleX = cell.x0 + cell.w * 0.76;
        const muzzleY = cell.y0 + cell.h * 0.29;

        flaresRef.current.push({
          x: leftMuzzleX,
          y: muzzleY,
          rays: 8,
          radius: cell.w * 0.2,
          rot: rand(0, Math.PI),
          rotSpeed: 3.4,
          color: '#fbbf24',
          innerColor: '#fffbeb',
          life: 0,
          maxLife: 0.28,
          kind: 'muzzle',
          delay: baseDelay,
        });
        flaresRef.current.push({
          x: rightMuzzleX,
          y: muzzleY,
          rays: 8,
          radius: cell.w * 0.2,
          rot: rand(0, Math.PI),
          rotSpeed: -3.4,
          color: '#fbbf24',
          innerColor: '#fffbeb',
          life: 0,
          maxLife: 0.28,
          kind: 'muzzle',
          delay: baseDelay + 0.1,
        });
        // Warm antique-gold tracer arcs
        slashesRef.current.push({
          x0: leftMuzzleX,
          y0: muzzleY,
          cx: leftMuzzleX - cell.w * 0.2,
          cy: muzzleY - cell.h * 0.16,
          x1: leftMuzzleX - cell.w * 0.4,
          y1: muzzleY - cell.h * 0.32,
          color: '#fbbf24',
          coreColor: '#fffbeb',
          width: 2.8 * scale,
          life: 0,
          maxLife: 0.3,
          delay: baseDelay,
        });
        slashesRef.current.push({
          x0: rightMuzzleX,
          y0: muzzleY,
          cx: rightMuzzleX + cell.w * 0.2,
          cy: muzzleY - cell.h * 0.16,
          x1: rightMuzzleX + cell.w * 0.4,
          y1: muzzleY - cell.h * 0.32,
          color: '#fbbf24',
          coreColor: '#fffbeb',
          width: 2.8 * scale,
          life: 0,
          maxLife: 0.3,
          delay: baseDelay + 0.1,
        });
        // Crisp champagne & antique-gold flintlock spark streaks
        for (let i = 0; i < 8; i++) {
          const isLeft = i % 2 === 0;
          const mx = isLeft ? leftMuzzleX : rightMuzzleX;
          const spreadAngle = (isLeft ? Math.PI * 0.75 : Math.PI * 0.25) + rand(-0.48, 0.48);
          const speed = rand(85, 175) * scale;
          pushSpark({
            x: mx,
            y: muzzleY,
            vx: Math.cos(spreadAngle) * speed,
            vy: -Math.abs(Math.sin(spreadAngle) * speed) - 18 * scale,
            gravity: 165 * scale,
            drag: 0.93,
            size: rand(2.2, 4.2) * scale,
            life: 0,
            maxLife: rand(0.28, 0.46),
            color: i % 3 === 0 ? '#fde68a' : '#fbbf24',
            coreColor: '#fffbeb',
            shape: 'streak',
            rot: 0,
            rotSpeed: 0,
            spinPhase: 0,
            spinSpeed: 0,
            swayAmp: 0,
            swayFreq: 0,
            delay: baseDelay + (isLeft ? 0 : 0.1),
          });
        }
        // Subtle curling gunsmoke wisps
        for (let i = 0; i < 6; i++) {
          const isLeft = i % 2 === 0;
          const mx = isLeft ? leftMuzzleX : rightMuzzleX;
          pushSpark({
            x: mx + rand(-4, 4) * scale,
            y: muzzleY + rand(-4, 4) * scale,
            vx: (isLeft ? -1 : 1) * rand(16, 42) * scale,
            vy: rand(-52, -22) * scale,
            gravity: -14 * scale,
            drag: 0.94,
            size: rand(6, 11) * scale,
            life: 0,
            maxLife: rand(0.46, 0.72),
            color: 'rgba(226, 232, 240, 0.34)',
            coreColor: 'rgba(255, 251, 235, 0.26)',
            shape: 'smoke',
            rot: rand(0, Math.PI * 2),
            rotSpeed: rand(-1.4, 1.4),
            spinPhase: 0,
            spinSpeed: 0,
            swayAmp: 10 * scale,
            swayFreq: 5,
            delay: baseDelay + (isLeft ? 0 : 0.1),
          });
        }
        break;
      }

      case 'H1': {
        // Captain: heroic rotating warm antique-gold sunburst shimmer + drifting champagne embers
        flaresRef.current.push({
          x: cell.cx,
          y: cell.cy,
          rays: 12,
          radius: cell.w * 0.52,
          rot: rand(0, Math.PI),
          rotSpeed: 1.7,
          color: '#fbbf24',
          innerColor: '#fffbeb',
          life: 0,
          maxLife: 0.74,
          kind: 'sunburst',
          delay: baseDelay,
        });
        for (let i = 0; i < 10; i++) {
          pushSpark({
            x: cell.cx + rand(-cell.w * 0.32, cell.w * 0.32),
            y: cell.cy + rand(-cell.h * 0.1, cell.h * 0.34),
            vx: rand(-32, 32) * scale,
            vy: rand(-125, -52) * scale,
            gravity: -20 * scale,
            drag: 0.95,
            size: rand(2.6, 5.0) * scale,
            life: 0,
            maxLife: rand(0.5, 0.82),
            color: i % 2 === 0 ? '#fde68a' : '#fbbf24',
            coreColor: '#fffbeb',
            shape: i % 3 === 0 ? 'diamond4' : 'ember',
            rot: rand(0, Math.PI),
            rotSpeed: rand(-2, 2),
            spinPhase: rand(0, Math.PI * 2),
            spinSpeed: 0,
            swayAmp: 13 * scale,
            swayFreq: rand(5, 8),
            delay: baseDelay,
          });
        }
        break;
      }

      case 'H4': {
        // Golden Compass: luminous antique-gold compass-rose star flare + warm gilded ripple ring
        flaresRef.current.push({
          x: cell.cx,
          y: cell.cy,
          rays: 8,
          radius: cell.w * 0.48,
          rot: 0,
          rotSpeed: 2.4,
          color: '#fbbf24',
          innerColor: '#fffbeb',
          life: 0,
          maxLife: 0.66,
          kind: 'compass',
          delay: baseDelay,
        });
        ringsRef.current.push({
          x: cell.cx,
          y: cell.cy,
          r0: cell.w * 0.08,
          r1: cell.w * 0.54,
          color: '#fbbf24',
          secondaryColor: '#fde68a',
          lineWidth: 2.6 * scale,
          life: 0,
          maxLife: 0.54,
          delay: baseDelay,
        });
        for (let i = 0; i < 8; i++) {
          const angle = (i / 8) * Math.PI * 2;
          pushSpark({
            x: cell.cx + Math.cos(angle) * cell.w * 0.12,
            y: cell.cy + Math.sin(angle) * cell.h * 0.12,
            vx: Math.cos(angle) * rand(72, 125) * scale,
            vy: Math.sin(angle) * rand(72, 125) * scale,
            gravity: 0,
            drag: 0.92,
            size: rand(3.4, 5.8) * scale,
            life: 0,
            maxLife: rand(0.36, 0.54),
            color: i % 2 === 0 ? '#fbbf24' : '#34d399',
            coreColor: '#fffbeb',
            shape: 'diamond4',
            rot: angle,
            rotSpeed: 2.8,
            spinPhase: 0,
            spinSpeed: 0,
            swayAmp: 0,
            swayFreq: 0,
            delay: baseDelay,
          });
        }
        break;
      }

      case 'SCATTER': {
        // Swirling spectral emerald-teal & antique-gold maelstrom vortex particles
        ringsRef.current.push({
          x: cell.cx,
          y: cell.cy,
          r0: cell.w * 0.12,
          r1: cell.w * 0.72,
          color: '#2dd4bf',
          secondaryColor: '#fbbf24',
          lineWidth: 3.2 * scale,
          life: 0,
          maxLife: 0.64,
          delay: baseDelay,
        });
        for (let i = 0; i < 16; i++) {
          pushVortex({
            cx: cell.cx,
            cy: cell.cy,
            angle: (i / 16) * Math.PI * 2 + rand(-0.2, 0.2),
            angularVel: rand(5.2, 8.5),
            radius: rand(cell.w * 0.12, cell.w * 0.44),
            radialVel: rand(12, 34) * scale,
            size: rand(2.6, 5.0) * scale,
            color: i % 2 === 0 ? '#2dd4bf' : '#fbbf24',
            life: 0,
            maxLife: rand(0.54, 0.82),
            delay: baseDelay,
          });
        }
        break;
      }

      default: {
        // Royals (A, K, Q, J, 10): crisp diamond 4-point crystal star glints colored to each royal's gem
        const palette = ROYAL_GEM_COLORS[sym] || {
          primary: '#fbbf24',
          secondary: '#d97706',
          core: '#fffbeb',
        };
        for (let i = 0; i < 7; i++) {
          const angle = rand(0, Math.PI * 2);
          const dist = rand(0.1, 0.36);
          pushSpark({
            x: cell.cx + Math.cos(angle) * cell.w * dist,
            y: cell.cy + Math.sin(angle) * cell.h * dist,
            vx: Math.cos(angle) * rand(28, 70) * scale,
            vy: Math.sin(angle) * rand(28, 70) * scale - 15 * scale,
            gravity: 30 * scale,
            drag: 0.93,
            size: rand(4.2, 7.8) * scale,
            life: 0,
            maxLife: rand(0.4, 0.66),
            color: i % 2 === 0 ? palette.primary : palette.secondary,
            coreColor: palette.core,
            shape: 'diamond4',
            rot: rand(0, Math.PI),
            rotSpeed: rand(-3.5, 3.5),
            spinPhase: 0,
            spinSpeed: 0,
            swayAmp: 0,
            swayFreq: 0,
            delay: baseDelay,
          });
        }
        break;
      }
    }
  };

  // Synchronized subtle gold-sparkle accents tracing left->right along the winning payline ribbon
  // (keeps symbol artwork 100% crisp while harmonizing with PaylineStream's 280ms draw-in & comet)
  const emitPaylineRibbonSparks = (hit: PaylineHit, scale: number, isInitial: boolean) => {
    const validNodes = [...hit.positions]
      .filter(([col, row]) => col >= 0 && col <= 4 && row >= 0 && row <= 2)
      .sort((a, b) => a[0] - b[0])
      .map(([col, row]) => getCellRect(col, row));

    if (validNodes.length === 0) return;

    // 1. Crisp molten-gold diamond glints blooming around each connected anchor medallion
    for (let i = 0; i < validNodes.length; i++) {
      const node = validNodes[i];
      const arrivalDelay = i * 0.055;
      const nodeSparks = isInitial ? 3 : 2;
      for (let k = 0; k < nodeSparks; k++) {
        const angle = (k / nodeSparks) * Math.PI * 2 + rand(-0.45, 0.45);
        const offsetR = rand(5, 13) * scale;
        const speed = rand(18, 44) * scale;
        pushSpark({
          x: node.cx + Math.cos(angle) * offsetR,
          y: node.cy + Math.sin(angle) * offsetR,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - rand(8, 20) * scale,
          gravity: -16 * scale,
          drag: 0.93,
          size: rand(2.6, 4.4) * scale,
          life: 0,
          maxLife: rand(0.36, 0.56),
          color: k % 2 === 0 ? '#fde047' : '#f59e0b',
          coreColor: '#fffef5',
          shape: 'diamond4',
          rot: rand(0, Math.PI),
          rotSpeed: rand(-2.8, 2.8),
          spinPhase: 0,
          spinSpeed: 0,
          swayAmp: 0,
          swayFreq: 0,
          delay: arrivalDelay + rand(0, 0.035),
        });
      }
    }

    // 2. Delicate gold sparkles shed left->right along each connecting payline segment
    const segSamples = isInitial ? 4 : 3;
    for (let i = 0; i < validNodes.length - 1; i++) {
      const a = validNodes[i];
      const b = validNodes[i + 1];
      const dx = b.cx - a.cx;
      const dy = b.cy - a.cy;
      const len = Math.max(1, Math.hypot(dx, dy));
      const nx = -dy / len;
      const ny = dx / len;
      const segBaseDelay = i * 0.062;

      for (let s = 0; s < segSamples; s++) {
        const u = (s + 0.5) / segSamples;
        const side = s % 2 === 0 ? 1 : -1;
        const jitter = side * rand(2, 6) * scale;
        const px = a.cx + dx * u + nx * jitter;
        const py = a.cy + dy * u + ny * jitter;
        const isGlint = s % 2 === 0;

        pushSpark({
          x: px,
          y: py,
          vx: (dx / len) * rand(14, 36) * scale + nx * side * rand(8, 22) * scale,
          vy: (dy / len) * rand(14, 36) * scale + ny * side * rand(8, 22) * scale - rand(10, 24) * scale,
          gravity: -18 * scale,
          drag: 0.94,
          size: (isGlint ? rand(2.4, 3.8) : rand(1.8, 3.0)) * scale,
          life: 0,
          maxLife: rand(0.32, 0.52),
          color: isGlint ? '#fef08a' : '#fbbf24',
          coreColor: '#ffffff',
          shape: isGlint ? 'diamond4' : 'ember',
          rot: rand(0, Math.PI),
          rotSpeed: rand(-3.2, 3.2),
          spinPhase: rand(0, Math.PI * 2),
          spinSpeed: 0,
          swayAmp: isGlint ? 0 : 7 * scale,
          swayFreq: 7,
          delay: segBaseDelay + u * 0.062,
        });
      }
    }
  };

  const emitWinHit = (hit: PaylineHit, currentGrid: SymbolId[][], launchCoins = true) => {
    if (reducedMotionRef.current) return;
    if (sizeRef.current.w <= 0 || sizeRef.current.h <= 0) return;

    const { padX, padY, gridW, gridH } = getGridBounds();
    const refCell = getCellRect(0, 0);
    const scale = Math.max(0.55, Math.min(1.35, refCell.w / 145));

    // Synchronized subtle molten-gold sparkle accents tracing along the active payline ribbon
    emitPaylineRibbonSparks(hit, scale, launchCoins);

    // Per-symbol choreography cascading left-to-right (col * 0.06s) in sync with CSS/motion win ripple
    for (const [col, row] of hit.positions) {
      if (col < 0 || col > 4 || row < 0 || row > 2) continue;
      const cell = getCellRect(col, row);
      const cellSym = currentGrid[col]?.[row] || hit.symbol;
      emitSymbolWinBurst(cell, cellSym, scale, col * 0.06);
    }

    // Launch 6-8 gleaming miniature 3D gold coins arcing downward toward the bottom WIN counter
    if (launchCoins && hit.positions.length > 0) {
      const coinCount = Math.min(8, Math.max(5, hit.positions.length + 2));
      const targetX = padX + gridW * 0.5;
      const targetY = padY + gridH * 1.1;

      for (let i = 0; i < coinCount; i++) {
        const [col, row] = hit.positions[i % hit.positions.length];
        const cell = getCellRect(col, row);
        const startX = cell.cx + rand(-cell.w * 0.16, cell.w * 0.16);
        const startY = cell.cy + rand(-cell.h * 0.12, cell.h * 0.12);
        const midX = (startX + targetX) * 0.5 + rand(-gridW * 0.14, gridW * 0.14);
        const midY = Math.min(startY, padY + gridH * 0.25) - rand(28, 72) * scale;

        arcCoinsRef.current.push({
          x0: startX,
          y0: startY,
          cx: midX,
          cy: midY,
          x1: targetX + rand(-gridW * 0.06, gridW * 0.06),
          y1: targetY,
          size: rand(5.5, 7.8) * scale,
          life: 0,
          maxLife: rand(0.68, 0.92),
          delay: i * 0.055,
          spinPhase: rand(0, Math.PI * 2),
          spinSpeed: rand(12, 19),
        });
      }
    }

    startLoopRef.current();
  };

  useImperativeHandle(
    ref,
    () => ({
      emitColumnLand,
      emitWinHit: (hit, currentGrid) => emitWinHit(hit, currentGrid, true),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // Keep teaseReelsRef synced & wake loop whenever any reel enters tease
  useEffect(() => {
    teaseReelsRef.current = teaseReels;
    if (teaseReels.some(Boolean) && !reducedMotionRef.current) {
      startLoopRef.current();
    }
  }, [teaseReels]);

  // Reactive win-hit effect + periodic pulse while highlighted
  useEffect(() => {
    if (anyReelSpinning || !activeHit || reducedMotionRef.current) return;

    emitWinHit(activeHit, grid, true);

    const pulseInterval = window.setInterval(() => {
      emitWinHit(activeHit, grid, false);
    }, 920);

    return () => window.clearInterval(pulseInterval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeHitKey, anyReelSpinning]);

  // Main high-DPI Canvas sizing & demand-driven 60fps RAF loop (0% idle CPU!)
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

    const updateCanvasSize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = rect.width;
      const h = rect.height;
      if (w <= 0 || h <= 0) return;
      sizeRef.current = { w, h, dpr };
      const bw = Math.round(w * dpr);
      const bh = Math.round(h * dpr);
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw;
        canvas.height = bh;
      }
    };

    updateCanvasSize();
    const ro = new ResizeObserver(updateCanvasSize);
    ro.observe(canvas);

    const drawDiamond4 = (c: CanvasRenderingContext2D, r: number) => {
      const inner = r * 0.24;
      c.beginPath();
      c.moveTo(0, -r);
      c.lineTo(inner, -inner);
      c.lineTo(r, 0);
      c.lineTo(inner, inner);
      c.lineTo(0, r);
      c.lineTo(-inner, inner);
      c.lineTo(-r, 0);
      c.lineTo(-inner, -inner);
      c.closePath();
    };

    const drawCoin = (c: CanvasRenderingContext2D, x: number, y: number, r: number, spinPhase: number, rot: number, alpha: number) => {
      const flipScale = Math.max(0.18, Math.abs(Math.cos(spinPhase)));
      c.save();
      c.globalAlpha = alpha;
      c.translate(x, y);
      c.rotate(rot);
      c.scale(flipScale, 1);

      // Outer warm antique-gold doubloon rim
      c.beginPath();
      c.arc(0, 0, r, 0, Math.PI * 2);
      const grad = c.createRadialGradient(-r * 0.3, -r * 0.3, r * 0.1, 0, 0, r);
      grad.addColorStop(0, '#fffbeb');
      grad.addColorStop(0.36, '#fbbf24');
      grad.addColorStop(0.78, '#b45309');
      grad.addColorStop(1, '#451a03');
      c.fillStyle = grad;
      c.fill();

      c.lineWidth = Math.max(0.8, r * 0.16);
      c.strokeStyle = '#fde68a';
      c.stroke();

      // Inner coin stamp glint
      c.beginPath();
      c.arc(-r * 0.2, -r * 0.22, r * 0.26, 0, Math.PI * 2);
      c.fillStyle = 'rgba(255, 255, 255, 0.72)';
      c.fill();
      c.restore();
    };

    const spawnTeaseParticles = (dt: number) => {
      const activeCols: number[] = [];
      const reels = teaseReelsRef.current;
      for (let c = 0; c < reels.length; c++) {
        if (reels[c]) activeCols.push(c);
      }
      if (activeCols.length === 0) return false;

      teaseSpawnAccRef.current += dt * 36 * activeCols.length;
      const toSpawn = Math.min(6, Math.floor(teaseSpawnAccRef.current));
      teaseSpawnAccRef.current -= toSpawn;

      for (let i = 0; i < toSpawn; i++) {
        const colIdx = activeCols[i % activeCols.length];
        const topCell = getCellRect(colIdx, 0);
        const botCell = getCellRect(colIdx, 2);
        const scale = Math.max(0.55, Math.min(1.3, topCell.w / 145));
        const isLeftRail = Math.random() < 0.5;
        const railX = isLeftRail ? topCell.x0 + 2 * scale : topCell.x1 - 2 * scale;
        const railY = rand(topCell.y0 + topCell.h * 0.15, botCell.y1);
        const isLightning = Math.random() < 0.42;

        pushSpark({
          x: railX + rand(-3, 3) * scale,
          y: railY,
          vx: (isLeftRail ? -1 : 1) * rand(4, 24) * scale,
          vy: rand(-260, -135) * scale,
          gravity: -40 * scale,
          drag: 0.97,
          size: (isLightning ? rand(3.5, 6.2) : rand(2.2, 4.4)) * scale,
          life: 0,
          maxLife: rand(0.32, 0.62),
          color: isLightning ? '#fef08a' : '#f59e0b',
          coreColor: '#ffffff',
          shape: isLightning ? 'streak' : 'ember',
          rot: 0,
          rotSpeed: 0,
          spinPhase: rand(0, Math.PI * 2),
          spinSpeed: 0,
          swayAmp: isLightning ? 0 : 12 * scale,
          swayFreq: 10,
        });
      }
      return true;
    };

    const tick = (now: number) => {
      const dt = lastTimeRef.current > 0 ? Math.min(0.05, (now - lastTimeRef.current) / 1000) : 0.016;
      lastTimeRef.current = now;

      const { w, h, dpr } = sizeRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const hasTease = !reducedMotionRef.current && spawnTeaseParticles(dt);

      const sparks = sparksRef.current;
      const rings = ringsRef.current;
      const slashes = slashesRef.current;
      const flares = flaresRef.current;
      const vortices = vorticesRef.current;
      const arcCoins = arcCoinsRef.current;

      // 1. Render Shockwave Rings
      for (let i = rings.length - 1; i >= 0; i--) {
        const ring = rings[i];
        if (ring.delay && ring.delay > 0) {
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
        const alpha = (1 - t) * (1 - t * 0.35);

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(ring.x, ring.y, r, 0, Math.PI * 2);
        ctx.strokeStyle = ring.color;
        ctx.lineWidth = ring.lineWidth * (1 - t * 0.65);
        ctx.shadowColor = ring.color;
        ctx.shadowBlur = 14;
        ctx.stroke();

        if (ring.secondaryColor) {
          ctx.beginPath();
          ctx.arc(ring.x, ring.y, r * 0.86, 0, Math.PI * 2);
          ctx.strokeStyle = ring.secondaryColor;
          ctx.lineWidth = Math.max(1, ring.lineWidth * 0.45 * (1 - t * 0.5));
          ctx.stroke();
        }
        ctx.restore();
      }

      // 2. Render Sunburst / Muzzle / Compass Flares
      for (let i = flares.length - 1; i >= 0; i--) {
        const f = flares[i];
        if (f.delay > 0) {
          f.delay -= dt;
          continue;
        }
        f.life += dt;
        if (f.life >= f.maxLife) {
          flares.splice(i, 1);
          continue;
        }
        const t = clamp01(f.life / f.maxLife);
        const pop = t < 0.22 ? easeOutCubic(t / 0.22) : 1 - (t - 0.22) / 0.78;
        const alpha = clamp01(pop);
        const rad = f.radius * (0.45 + 0.65 * easeOutCubic(Math.min(1, t * 1.4)));
        f.rot += f.rotSpeed * dt;

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.translate(f.x, f.y);
        ctx.rotate(f.rot);
        ctx.globalAlpha = alpha * 0.85;

        const innerR = f.kind === 'sunburst' ? rad * 0.22 : f.kind === 'compass' ? rad * 0.16 : rad * 0.32;
        ctx.beginPath();
        for (let rIdx = 0; rIdx < f.rays * 2; rIdx++) {
          const a = (rIdx / (f.rays * 2)) * Math.PI * 2;
          const dist = rIdx % 2 === 0 ? rad : innerR;
          const px = Math.cos(a) * dist;
          const py = Math.sin(a) * dist;
          if (rIdx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();

        const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, rad);
        grad.addColorStop(0, f.innerColor);
        grad.addColorStop(0.45, f.color);
        grad.addColorStop(1, 'rgba(255, 210, 90, 0)');
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.restore();
      }

      // 3. Render Quadratic Slash / Bullet Tracer Arcs
      for (let i = slashes.length - 1; i >= 0; i--) {
        const sl = slashes[i];
        if (sl.delay > 0) {
          sl.delay -= dt;
          continue;
        }
        sl.life += dt;
        if (sl.life >= sl.maxLife) {
          slashes.splice(i, 1);
          continue;
        }
        const t = clamp01(sl.life / sl.maxLife);
        const head = Math.min(1, easeOutCubic(t * 1.6));
        const tail = Math.max(0, (t - 0.28) / 0.72);
        const alpha = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.lineCap = 'round';
        ctx.globalAlpha = clamp01(alpha);

        const steps = 14;
        ctx.beginPath();
        for (let s = 0; s <= steps; s++) {
          const u = tail + (head - tail) * (s / steps);
          const inv = 1 - u;
          const px = inv * inv * sl.x0 + 2 * inv * u * sl.cx + u * u * sl.x1;
          const py = inv * inv * sl.y0 + 2 * inv * u * sl.cy + u * u * sl.y1;
          if (s === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.strokeStyle = sl.color;
        ctx.lineWidth = sl.width * (1.25 - t * 0.5);
        ctx.shadowColor = sl.color;
        ctx.shadowBlur = 12;
        ctx.stroke();

        ctx.strokeStyle = sl.coreColor;
        ctx.lineWidth = Math.max(1.2, sl.width * 0.42 * (1 - t * 0.45));
        ctx.shadowBlur = 4;
        ctx.stroke();
        ctx.restore();
      }

      // 4. Render Swirling Vortex Particles (SCATTER)
      for (let i = vortices.length - 1; i >= 0; i--) {
        const v = vortices[i];
        if (v.delay && v.delay > 0) {
          v.delay -= dt;
          continue;
        }
        v.life += dt;
        if (v.life >= v.maxLife) {
          vortices.splice(i, 1);
          continue;
        }
        const t = clamp01(v.life / v.maxLife);
        v.angle += v.angularVel * dt;
        v.radius += v.radialVel * dt;

        const px = v.cx + Math.cos(v.angle) * v.radius;
        const py = v.cy + Math.sin(v.angle) * v.radius * 0.86;
        const prevAngle = v.angle - v.angularVel * 0.025;
        const tx = v.cx + Math.cos(prevAngle) * Math.max(2, v.radius - v.radialVel * 0.025);
        const ty = v.cy + Math.sin(prevAngle) * Math.max(2, v.radius - v.radialVel * 0.025) * 0.86;
        const alpha = t < 0.2 ? t / 0.2 : 1 - (t - 0.2) / 0.8;

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = clamp01(alpha);
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(px, py);
        ctx.strokeStyle = v.color;
        ctx.lineWidth = v.size * (1 - t * 0.45);
        ctx.lineCap = 'round';
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(px, py, v.size * 0.42, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.restore();
      }

      // 5. Render Sparks, Dust, Embers, Coins, Diamonds, Smoke
      for (let i = sparks.length - 1; i >= 0; i--) {
        const p = sparks[i];
        if (p.delay && p.delay > 0) {
          p.delay -= dt;
          continue;
        }
        p.life += dt;
        if (p.life >= p.maxLife) {
          sparks.splice(i, 1);
          continue;
        }
        const t = clamp01(p.life / p.maxLife);
        const dragFactor = Math.pow(p.drag, dt * 60);
        p.vx *= dragFactor;
        p.vy = p.vy * dragFactor + p.gravity * dt;

        const sway = p.swayAmp > 0 ? Math.sin(p.life * p.swayFreq + p.spinPhase) * p.swayAmp * dt : 0;
        p.x += p.vx * dt + sway;
        p.y += p.vy * dt;
        p.rot += p.rotSpeed * dt;
        p.spinPhase += p.spinSpeed * dt;

        const alpha = t < 0.16 ? t / 0.16 : 1 - (t - 0.16) / 0.84;

        if (p.shape === 'coin') {
          drawCoin(ctx, p.x, p.y, p.size * (1 - t * 0.22), p.spinPhase, p.rot, clamp01(alpha));
        } else if (p.shape === 'smoke' || p.shape === 'dust') {
          const expand = p.shape === 'smoke' ? 1 + t * 1.65 : 1 + t * 0.9;
          const rad = p.size * expand;
          ctx.save();
          ctx.globalAlpha = clamp01(alpha) * (p.shape === 'smoke' ? 0.55 : 0.65);
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad);
          grad.addColorStop(0, p.coreColor);
          grad.addColorStop(0.55, p.color);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (p.shape === 'diamond4') {
          const pulse = t < 0.35 ? easeOutCubic(t / 0.35) : 1 - (t - 0.35) / 0.65;
          const r = p.size * (0.45 + 0.85 * pulse);
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = clamp01(alpha);
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          drawDiamond4(ctx, r);
          ctx.fillStyle = p.color;
          ctx.fill();
          drawDiamond4(ctx, r * 0.52);
          ctx.fillStyle = p.coreColor;
          ctx.fill();
          ctx.restore();
        } else if (p.shape === 'streak') {
          const speed = Math.hypot(p.vx, p.vy);
          const len = Math.max(p.size * 1.4, Math.min(p.size * 5.2, speed * 0.042));
          const angle = Math.atan2(p.vy, p.vx);
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = clamp01(alpha);
          ctx.translate(p.x, p.y);
          ctx.rotate(angle);
          ctx.beginPath();
          ctx.moveTo(-len, 0);
          ctx.lineTo(len * 0.25, 0);
          ctx.strokeStyle = p.color;
          ctx.lineWidth = p.size * 0.62 * (1 - t * 0.4);
          ctx.lineCap = 'round';
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(-len * 0.5, 0);
          ctx.lineTo(len * 0.25, 0);
          ctx.strokeStyle = p.coreColor;
          ctx.lineWidth = Math.max(1, p.size * 0.28 * (1 - t * 0.4));
          ctx.stroke();
          ctx.restore();
        } else {
          // ember / circle
          const rad = p.size * (1 - t * 0.48);
          ctx.save();
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = clamp01(alpha);
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, rad * 1.6);
          grad.addColorStop(0, p.coreColor);
          grad.addColorStop(0.45, p.color);
          grad.addColorStop(1, 'rgba(0,0,0,0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, rad * 1.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // 6. Render Win-to-Dock Gold Coin Arcs
      for (let i = arcCoins.length - 1; i >= 0; i--) {
        const c = arcCoins[i];
        if (c.delay > 0) {
          c.delay -= dt;
          continue;
        }
        c.life += dt;
        if (c.life >= c.maxLife) {
          arcCoins.splice(i, 1);
          continue;
        }
        const t = clamp01(c.life / c.maxLife);
        const u = easeInOutQuad(t);
        const inv = 1 - u;
        const px = inv * inv * c.x0 + 2 * inv * u * c.cx + u * u * c.x1;
        const py = inv * inv * c.y0 + 2 * inv * u * c.cy + u * u * c.y1;

        // Subtle golden comet trail behind flying coin
        const uPrev = Math.max(0, u - 0.08);
        const invP = 1 - uPrev;
        const tx = invP * invP * c.x0 + 2 * invP * uPrev * c.cx + uPrev * uPrev * c.x1;
        const ty = invP * invP * c.y0 + 2 * invP * uPrev * c.cy + uPrev * uPrev * c.y1;

        c.spinPhase += c.spinSpeed * dt;
        const alpha = t < 0.12 ? t / 0.12 : t > 0.82 ? (1 - t) / 0.18 : 1;

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = clamp01(alpha) * 0.5;
        ctx.beginPath();
        ctx.moveTo(tx, ty);
        ctx.lineTo(px, py);
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = c.size * 0.55;
        ctx.lineCap = 'round';
        ctx.stroke();
        ctx.restore();

        drawCoin(ctx, px, py, c.size * (0.85 + Math.sin(t * Math.PI) * 0.3), c.spinPhase, t * 4, clamp01(alpha));
      }

      const hasActiveWork =
        hasTease ||
        sparks.length > 0 ||
        rings.length > 0 ||
        slashes.length > 0 ||
        flares.length > 0 ||
        vortices.length > 0 ||
        arcCoins.length > 0;

      if (hasActiveWork) {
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

    if (teaseReelsRef.current.some(Boolean) && !reducedMotionRef.current) {
      startLoopRef.current();
    }

    return () => {
      ro.disconnect();
      mq.removeEventListener('change', onMqChange);
      if (rafIdRef.current !== null) {
        window.cancelAnimationFrame(rafIdRef.current);
        rafIdRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="reel-fx-canvas pointer-events-none"
      style={{
        position: 'absolute',
        inset: '-6%',
        width: '112%',
        height: '112%',
        pointerEvents: 'none',
        zIndex: 42,
      }}
      aria-hidden="true"
    />
  );
});

export default ReelFxCanvas;
