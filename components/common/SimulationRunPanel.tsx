'use client';

import React from 'react';
import { formatMoney } from '../../lib/currency';
import { PlayMode } from '../../lib/slot-engine';
import { SpinResult } from '../../lib/slot-engine';
import { SpinSpeed } from './AutoplayModal';

export interface SimulationRun {
  mode: PlayMode;
  total: number;
  completed: number;
  wins: number;
  bonuses: number;
  wagered: number;
  payout: number;
  best: number;
  netHistory: number[];
  speed: SpinSpeed;
  isRunning: boolean;
  isPaused: boolean;
  stopReason: string | null;
  foundBonus?: SpinResult | null;
}

interface SimulationRunPanelProps {
  run: SimulationRun | null;
  currency: string;
  onStop: () => void;
  onResume: () => void;
  onSpeedChange: (speed: SpinSpeed) => void;
  onDismiss: () => void;
  onPlayFoundBonus: () => void;
  onSkipFoundBonus: () => void;
  canResume: boolean;
}

const SPEEDS: SpinSpeed[] = [0.5, 1, 2, 4];

export default function SimulationRunPanel({
  run,
  currency,
  onStop,
  onResume,
  onSpeedChange,
  onDismiss,
  onPlayFoundBonus,
  onSkipFoundBonus,
  canResume,
}: SimulationRunPanelProps) {
  if (!run) return null;
  const maxY = Math.max(1, ...run.netHistory);
  const minY = Math.min(-1, ...run.netHistory);
  const points = run.netHistory
    .map((value, i) => {
      const x = run.netHistory.length < 2 ? 0 : (i / (run.netHistory.length - 1)) * 100;
      const y = 100 - ((value - minY) / (maxY - minY)) * 100;
      return `${x},${y}`;
    })
    .join(' ');
  const zeroY = 100 - ((0 - minY) / (maxY - minY)) * 100;
  const net = run.payout - run.wagered;
  const returnPercent = run.wagered > 0 ? (run.payout / run.wagered) * 100 : 0;

  return (
    <aside
      aria-live="polite"
      className="fixed right-2 top-2 z-[45] w-[min(350px,calc(100vw-16px))] rounded-xl border border-[#6e94ba]/20 bg-[#0a1524]/95 p-2.5 text-[#e8f0f8] shadow-[0_20px_48px_rgba(2,8,18,0.72)] backdrop-blur-md sm:right-4 sm:top-4 sm:p-3"
    >
      <header className="flex items-center justify-between gap-2 border-b border-[#6e94ba]/15 pb-2">
        <div className="min-w-0">
          <div className="truncate text-[10px] font-semibold uppercase tracking-[0.14em] text-[#eef4fb]">
            Voyage Simulator ·{' '}
            <span className={run.isRunning ? 'text-[#94bee6]' : 'text-[#d6b46c]'}>
              {run.isRunning ? 'Running' : run.isPaused ? 'Paused' : 'Complete'}
            </span>
          </div>
          <div className="mt-0.5 text-[10px] text-[#7f9bb8] tabular-nums">
            {run.completed.toLocaleString()} / {run.total.toLocaleString()} · {run.speed}× · wallet plays
          </div>
        </div>
        {!run.isRunning && !run.isPaused && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Close session summary"
            className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[#6e94ba]/20 bg-[#0f1f33] text-xs text-[#9db6d0] transition-colors hover:border-[#8bb3d9]/35 hover:bg-[#152942] hover:text-[#eef4fb]"
          >
            ✕
          </button>
        )}
      </header>

      <div className="mt-2 grid grid-cols-3 gap-1.5 text-[9px] sm:text-[10px]">
        <Metric
          label="Net"
          value={formatMoney(net, currency)}
          tone={net > 0 ? 'gold' : net < 0 ? 'muted' : 'primary'}
        />
        <Metric label="Wins / features" value={`${run.wins} / ${run.bonuses}`} />
        <Metric label="Live RTP" value={`${returnPercent.toFixed(1)}%`} />
      </div>

      <div className="mt-2 h-12 overflow-hidden rounded-lg border border-[#6e94ba]/15 bg-[#08111e] p-1.5">
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          role="img"
          aria-label="Live session net result after each completed spin"
          className="h-full w-full"
        >
          <line
            x1="0"
            x2="100"
            y1={zeroY}
            y2={zeroY}
            stroke="#36516e"
            strokeDasharray="2 2"
            vectorEffect="non-scaling-stroke"
          />
          <polyline
            points={points}
            fill="none"
            stroke={net >= 0 ? '#d6b46c' : '#7eaad4'}
            strokeWidth="1.6"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
      </div>

      {run.foundBonus && (
        <div className="mt-2 rounded-lg border border-[#d6b46c]/30 bg-[#0f1f33] p-2.5">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#d6b46c]">
            {run.foundBonus.scatterCount} scatters found · {run.foundBonus.bonusType} bonus
          </p>
          <p className="mt-0.5 text-[10px] text-[#8fa9c4]">Play this bonus round now?</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onPlayFoundBonus}
              className="cursor-pointer rounded-lg bg-[#c9a356] px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#08121f] transition-colors hover:bg-[#d4b168]"
            >
              Play bonus
            </button>
            <button
              type="button"
              onClick={onSkipFoundBonus}
              className="cursor-pointer rounded-lg border border-[#6e94ba]/25 bg-[#13263d] px-2.5 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#dbe8f5] transition-colors hover:border-[#8bb3d9]/40 hover:bg-[#1a3352]"
            >
              Continue voyage
            </button>
          </div>
        </div>
      )}

      {run.isPaused && !run.foundBonus && (
        <p className="mt-1.5 text-[10px] font-medium text-[#b4cbe0]">
          {run.stopReason ?? 'Paused.'} Resume when you’re ready.
        </p>
      )}

      <footer className="mt-2 flex items-center justify-between gap-1.5 border-t border-[#6e94ba]/15 pt-2">
        <div className="flex items-center gap-1" aria-label="Voyage speed">
          {SPEEDS.map((speed) => (
            <button
              key={speed}
              type="button"
              onClick={() => onSpeedChange(speed)}
              disabled={!run.isRunning}
              className={`cursor-pointer rounded-md border px-1.5 py-1 text-[10px] font-semibold tabular-nums transition-colors ${
                run.speed === speed
                  ? 'border-[#6093c8]/60 bg-[#29507a] text-[#eef4fb]'
                  : 'border-[#6e94ba]/18 bg-[#0f1f33] text-[#8fa9c4] hover:border-[#8bb3d9]/35 hover:bg-[#152942] hover:text-[#eef4fb]'
              } disabled:cursor-not-allowed disabled:opacity-40`}
            >
              {speed}×
            </button>
          ))}
        </div>

        {run.isRunning ? (
          <button
            type="button"
            onClick={onStop}
            className="cursor-pointer rounded-lg border border-[#6e94ba]/25 bg-[#152942] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#eef4fb] transition-colors hover:border-[#8bb3d9]/40 hover:bg-[#1d3859]"
          >
            Stop
          </button>
        ) : run.isPaused && !run.foundBonus ? (
          <button
            type="button"
            onClick={onResume}
            disabled={!canResume}
            className="cursor-pointer rounded-lg bg-[#c9a356] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#08121f] transition-colors hover:bg-[#d4b168] disabled:cursor-not-allowed disabled:opacity-40"
          >
            Resume · {run.total - run.completed}
          </button>
        ) : (
          <span className="text-[10px] font-medium text-[#7f9bb8] tabular-nums">
            Best <strong className="font-semibold text-[#d6b46c]">{formatMoney(run.best, currency)}</strong>
          </span>
        )}
      </footer>
    </aside>
  );
}

function Metric({
  label,
  value,
  tone = 'primary',
}: {
  label: string;
  value: string;
  tone?: 'primary' | 'gold' | 'muted';
}) {
  const valueColor =
    tone === 'gold'
      ? 'text-[#d6b46c]'
      : tone === 'muted'
        ? 'text-[#d4a6a0]'
        : 'text-[#eef4fb]';

  return (
    <div className="min-w-0 rounded-lg border border-[#6e94ba]/15 bg-[#0f1f33] px-2 py-1.5">
      <div className="truncate text-[9px] font-medium uppercase tracking-wider text-[#7f9bb8]">
        {label}
      </div>
      <div className={`mt-0.5 truncate text-[11px] font-semibold tabular-nums ${valueColor}`}>
        {value}
      </div>
    </div>
  );
}
