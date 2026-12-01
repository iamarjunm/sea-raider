'use client';

import React, { useId } from 'react';
import { motion } from 'motion/react';

const W = 1199;
const H = 1312;

interface StageMascotProps {
  isSpinning: boolean;
  hasWin: boolean;
  isAnticipating: boolean;
}

/**
 * Desktop Right-Rail Stage Mascot ("Captain Vane"):
 * - Uses the multi-layer mascot rig (swashbuckler-body.webp + resting swashbuckler-arm.webp)
 *   WITHOUT the sword-swing slash animation.
 * - Continuously breathes with the ship deck, flutters his red bandana in the sea wind,
 *   flips & catches a gleaming 3D spinning gold doubloon from his hand, and reacts lively
 *   when reels spin, tease scatters, or land a winning line!
 */
export default function StageMascot({
  isSpinning,
  hasWin,
  isAnticipating,
}: StageMascotProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');

  return (
    <div
      className="stage-mascot relative flex flex-col items-center justify-end pointer-events-none select-none"
      style={{
        width: 'clamp(175px, 14.5vw, 255px)',
        height: 'clamp(250px, 44vh, 430px)',
        marginLeft: '-18%',
      }}
      aria-hidden="true"
    >
      {/* Ambient deck-lantern & treasure floor glow under his boots */}
      <motion.div
        className="absolute bottom-[4%] left-1/2 -translate-x-1/2 w-[78%] h-[12%] rounded-full"
        style={{
          background: hasWin
            ? 'radial-gradient(ellipse at center, rgba(250, 204, 21, 0.52) 0%, rgba(245, 158, 11, 0.18) 55%, transparent 78%)'
            : isAnticipating
            ? 'radial-gradient(ellipse at center, rgba(45, 212, 191, 0.48) 0%, rgba(250, 204, 21, 0.18) 55%, transparent 78%)'
            : 'radial-gradient(ellipse at center, rgba(251, 191, 36, 0.24) 0%, rgba(15, 23, 42, 0.45) 65%, transparent 80%)',
        }}
        animate={{
          scaleX: hasWin ? [1, 1.18, 1] : [0.96, 1.06, 0.96],
          opacity: hasWin ? [0.8, 1, 0.8] : [0.55, 0.85, 0.55],
        }}
        transition={{ duration: hasWin ? 0.8 : 2.8, repeat: Infinity, ease: 'easeInOut' }}
      />

      {/* Main Articulated Mascot SVG (No Sword Swing — Coin Toss, Breathing, Coat & Bandana Sway) */}
      <motion.svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMax meet"
        className="w-full h-full overflow-visible drop-shadow-[0_14px_24px_rgba(0,0,0,0.85)]"
        animate={
          hasWin
            ? {
                y: [0, -14, 0, -9, 0],
                rotate: [0, -2.2, 1.8, -1.2, 0],
                scale: [1, 1.045, 0.99, 1.03, 1],
              }
            : isAnticipating
            ? {
                y: [0, -8, 0],
                rotate: [0, -1.8, 1.2, 0],
                scale: [1, 1.028, 1],
              }
            : isSpinning
            ? {
                y: [0, -6, 0],
                rotate: [-0.8, 1.2, -0.8],
                scale: [1, 1.015, 1],
              }
            : {
                y: [0, -5, 0],
                rotate: [-0.6, 0.9, -0.6],
                scaleY: [1, 1.014, 1],
              }
        }
        transition={{
          duration: hasWin ? 0.95 : isAnticipating ? 0.75 : isSpinning ? 1.1 : 3.2,
          repeat: Infinity,
          ease: 'easeInOut',
        }}
      >
        <defs>
          {/* Separate clip for the fluttering red bandana tails on the left of his head */}
          <clipPath id={`mascot-bandana-${uid}`} clipPathUnits="userSpaceOnUse">
            <polygon points="340,235 555,235 530,430 340,430" />
          </clipPath>
          <clipPath id={`mascot-body-${uid}`} clipPathUnits="userSpaceOnUse">
            <polygon points={`0,0 ${W},0 ${W},${H} 0,${H} 0,430 530,430 555,235 340,235 340,430 0,430`} />
          </clipPath>
          <linearGradient id={`coin-gold-${uid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#fffbeb" />
            <stop offset="35%" stopColor="#fde047" />
            <stop offset="70%" stopColor="#d97706" />
            <stop offset="100%" stopColor="#78350f" />
          </linearGradient>
        </defs>

        {/* Resting Right Arm (Lowered Poised Cutlass — Gentle Breathing Only, No Swing) */}
        <motion.g
          style={{ transformOrigin: '480px 545px' }}
          animate={
            hasWin
              ? { rotate: [-4, 6, -2, 4, -4], y: [0, -8, 0] }
              : isSpinning
              ? { rotate: [-3, 3, -3] }
              : { rotate: [-2.5, 2.5, -2.5] }
          }
          transition={{
            duration: hasWin ? 0.95 : isSpinning ? 1.1 : 3.2,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
        >
          <image href="/assets/sea-raider/scene/swashbuckler-arm.webp" width={W} height={H} />
        </motion.g>

        {/* Fluttering Red Bandana Tails in the Sea Wind */}
        <motion.g
          clipPath={`url(#mascot-bandana-${uid})`}
          style={{ transformOrigin: '525px 285px' }}
          animate={{
            rotate: isSpinning || hasWin ? [-5, 7, -4, 6, -5] : [-3, 4.5, -3],
            skewY: isSpinning || hasWin ? [-2, 3, -2] : [-1, 1.8, -1],
          }}
          transition={{
            duration: isSpinning || hasWin ? 0.85 : 2.1,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
        >
          <image href="/assets/sea-raider/scene/swashbuckler-body.webp" width={W} height={H} />
        </motion.g>

        {/* Main Pirate Captain Body */}
        <g clipPath={`url(#mascot-body-${uid})`}>
          <image href="/assets/sea-raider/scene/swashbuckler-body.webp" width={W} height={H} />
        </g>

        {/* Interactive Non-Sword Action: Tossing & Catching a Spinning 3D Gold Doubloon from His Left Hand (855, 725) */}
        <g>
          {/* Upward coin toss arc from left hand (855, 715) up to (865, 360) and back */}
          <motion.g
            animate={{
              y: [0, -330, 0, 0],
              x: [0, 14, 0, 0],
              scaleX: [1, -1, 1, -1, 1, 1, 1],
              opacity: [1, 1, 1, 0.92],
            }}
            transition={{
              duration: isSpinning ? 1.35 : 2.6,
              times: [0, 0.38, 0.76, 1],
              repeat: Infinity,
              ease: 'easeInOut',
            }}
          >
            {/* Spinning Gold Doubloon */}
            <circle
              cx="858"
              cy="705"
              r="34"
              fill={`url(#coin-gold-${uid})`}
              stroke="#fffbeb"
              strokeWidth="4"
            />
            <circle
              cx="858"
              cy="705"
              r="24"
              fill="none"
              stroke="#92400e"
              strokeWidth="2.5"
              strokeDasharray="8 6"
            />
            {/* Skull / Star emblem stamped on the doubloon */}
            <polygon
              points="858,686 863,699 877,699 866,707 870,720 858,712 846,720 850,707 839,699 853,699"
              fill="#fffbeb"
              opacity="0.9"
            />
          </motion.g>

          {/* Catch / Toss Sparkle Glint at Hand (858, 705) */}
          <motion.g
            style={{ transformOrigin: '858px 705px' }}
            animate={{
              scale: [0.2, 1.45, 0.1, 0.1],
              opacity: [0, 1, 0, 0],
              rotate: [0, 60, 120, 120],
            }}
            transition={{
              duration: isSpinning ? 1.35 : 2.6,
              times: [0, 0.08, 0.25, 1],
              repeat: Infinity,
              ease: 'easeOut',
            }}
          >
            <path
              d="M858 665 L865 696 L896 705 L865 714 L858 745 L851 714 L820 705 L851 696 Z"
              fill="#fef08a"
            />
          </motion.g>

          {/* Apex Sparkle Glint at Top of Coin Toss (872, 375) */}
          <motion.g
            style={{ transformOrigin: '872px 375px' }}
            animate={{
              scale: [0.1, 0.2, 1.55, 0.1],
              opacity: [0, 0, 1, 0],
              rotate: [0, 0, 90, 180],
            }}
            transition={{
              duration: isSpinning ? 1.35 : 2.6,
              times: [0, 0.3, 0.4, 0.6],
              repeat: Infinity,
              ease: 'easeOut',
            }}
          >
            <path
              d="M872 338 L879 367 L908 375 L879 383 L872 412 L865 383 L836 375 L865 367 Z"
              fill="#ffffff"
            />
          </motion.g>
        </g>

        {/* Celebration Gold Doubloon Shower when a Line Wins */}
        {hasWin && (
          <g>
            {[
              { cx: 340, cy: 520, tx: -75, ty: -140, d: 0 },
              { cx: 580, cy: 420, tx: -30, ty: -165, d: 0.12 },
              { cx: 780, cy: 460, tx: 65, ty: -150, d: 0.24 },
              { cx: 890, cy: 580, tx: 90, ty: -120, d: 0.36 },
            ].map((p, idx) => (
              <motion.circle
                key={idx}
                cx={p.cx}
                cy={p.cy}
                r="18"
                fill={`url(#coin-gold-${uid})`}
                stroke="#fffbeb"
                strokeWidth="3"
                animate={{
                  x: [0, p.tx],
                  y: [0, p.ty, p.ty + 65],
                  opacity: [0, 1, 0],
                  scale: [0.5, 1.15, 0.6],
                }}
                transition={{
                  duration: 0.85,
                  delay: p.d,
                  repeat: Infinity,
                  ease: 'easeOut',
                }}
              />
            ))}
          </g>
        )}
      </motion.svg>
    </div>
  );
}
