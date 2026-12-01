'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import { Award, Compass, Crown, Grid, ShieldCheck, Sliders, Sparkles, X } from 'lucide-react';
import { SYMBOL_METAS, PAYLINES, MODE_CONFIGS, MAX_RTP_PERCENT } from '../lib/slot-engine';
import { toSocialText } from '../lib/currency';
import bonusStartRanges from '../maths/bonus-multiplier-ranges.json';

interface PaytableModalProps {
  isOpen: boolean;
  onClose: () => void;
  isSocial: boolean;
}

type PaytableTab = 'paytable' | 'modes' | 'rules' | 'controls';

export default function PaytableModal({ isOpen, onClose, isSocial }: PaytableModalProps) {
  const [activeTab, setActiveTab] = useState<PaytableTab>('paytable');

  const startRangeLabel = (scatterCount: number) => {
    const range = bonusStartRanges[String(scatterCount) as keyof typeof bonusStartRanges];
    return range ? `${range.min}×–${range.max}×` : '—';
  };
  const startStopsLabel = (scatterCount: number) => {
    const range = bonusStartRanges[String(scatterCount) as keyof typeof bonusStartRanges];
    return range?.values.map((value) => `${value}×`).join(' · ') ?? '—';
  };

  if (!isOpen) return null;

  const tabs: { id: PaytableTab; label: string; shortLabel: string; icon: React.ReactNode }[] = [
    {
      id: 'paytable',
      label: toSocialText('Symbol Wins', isSocial),
      shortLabel: toSocialText('Symbols', isSocial),
      icon: <Crown size={14} />,
    },
    {
      id: 'modes',
      label: toSocialText('Modes & Features', isSocial),
      shortLabel: toSocialText('Modes', isSocial),
      icon: <Compass size={14} />,
    },
    {
      id: 'rules',
      label: toSocialText('Paylines & Free Spins', isSocial),
      shortLabel: toSocialText('Paylines', isSocial),
      icon: <Grid size={14} />,
    },
    {
      id: 'controls',
      label: toSocialText('Controls & Disclaimer', isSocial),
      shortLabel: toSocialText('Controls', isSocial),
      icon: <Sliders size={14} />,
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#040a14]/80 p-1.5 sm:p-4 backdrop-blur-md select-none"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="paytable-modal-title"
    >
      <div
        className="relative flex w-full max-w-[920px] max-h-[calc(100dvh-12px)] sm:max-h-[min(860px,calc(100dvh-32px))] flex-col overflow-hidden rounded-2xl border border-[#6e94ba]/20 bg-[#0a1524] text-[#e8f0f8] shadow-[0_24px_64px_rgba(2,8,18,0.72)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <header className="flex shrink-0 items-center justify-between gap-2.5 border-b border-[#6e94ba]/15 bg-[#08111e] px-3 py-2 sm:px-5 sm:py-3.5">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <div className="relative h-7 w-20 sm:h-9 sm:w-28 shrink-0">
              <Image
                src="/assets/aistudio/logo_37cf1416.webp"
                alt="Sea Raider Logo"
                fill
                sizes="112px"
                className="object-contain"
              />
            </div>
            <div className="min-w-0">
              <p className="truncate text-[9px] sm:text-[10px] font-semibold uppercase tracking-[0.16em] text-[#7f9bb8]">
                20 FIXED PAYLINES · UP TO 50,000× MAX WIN
              </p>
              <h2
                id="paytable-modal-title"
                className="truncate text-sm sm:text-base font-semibold tracking-wide text-[#eef4fb]"
              >
                {toSocialText('GAME RULES & PAYTABLE', isSocial)}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            title="Close"
            aria-label="Close game rules and paytable"
            className="flex h-8 w-8 sm:h-9 sm:w-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[#6e94ba]/20 bg-[#0f1f33] text-[#9db6d0] transition-colors hover:border-[#8bb3d9]/35 hover:bg-[#152942] hover:text-[#eef4fb]"
          >
            <X size={17} strokeWidth={2.4} />
          </button>
        </header>

        {/* Navigation Tabs */}
        <nav
          className="grid shrink-0 grid-cols-4 gap-1 sm:gap-1.5 border-b border-[#6e94ba]/15 bg-[#08111e] px-2.5 py-2 sm:px-5 sm:py-2.5"
          role="tablist"
          aria-label="Paytable sections"
        >
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`flex min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 sm:px-3 sm:py-2 text-[11px] sm:text-xs font-medium transition-colors ${
                  isActive
                    ? 'border-[#d6b46c]/45 bg-[#13263d] text-[#f2dfae]'
                    : 'border-[#6e94ba]/15 bg-[#0d1b2d]/75 text-[#8ea8c4] hover:border-[#8bb3d9]/30 hover:bg-[#152942] hover:text-[#e8f0f8]'
                }`}
              >
                <span className={`shrink-0 ${isActive ? 'text-[#d6b46c]' : 'text-[#7f9bb8]'}`}>
                  {tab.icon}
                </span>
                <span className="hidden truncate sm:inline">{tab.label}</span>
                <span className="truncate sm:hidden">{tab.shortLabel}</span>
              </button>
            );
          })}
        </nav>

        {/* Modal Body */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 py-3 sm:px-5 sm:py-5 custom-scrollbar">
          {/* TAB 1: SYMBOL WINS */}
          {activeTab === 'paytable' && (
            <div className="space-y-5">
              {/* Special Symbols */}
              <section>
                <div>
                  <h3 className="text-xs sm:text-[13px] font-semibold uppercase tracking-[0.14em] text-[#eef4fb]">
                    {toSocialText('SPECIAL SYMBOLS', isSocial)}
                  </h3>
                  <p className="mt-1 text-[11px] sm:text-xs leading-relaxed text-[#7f9bb8]">
                    {toSocialText(
                      'Payouts are per active line (total bet ÷ 20). Wins across separate lines are added together.',
                      isSocial
                    )}
                  </p>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                  {/* WILD */}
                  <div className="flex flex-col justify-between rounded-xl border border-[#6e94ba]/15 bg-[#0e1d30] p-3 sm:p-4">
                    <div className="flex items-start gap-3">
                      <div className="flex h-16 w-16 sm:h-20 sm:w-20 shrink-0 items-center justify-center rounded-xl border border-[#6e94ba]/15 bg-[#091422] p-1.5">
                        <div className="relative h-full w-full">
                          <Image
                            src={SYMBOL_METAS.WILD.asset}
                            alt="Wild"
                            fill
                            sizes="80px"
                            className="object-contain"
                          />
                        </div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="inline-flex items-center rounded-md border border-[#6093c8]/30 bg-[#152c47] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#9ec5ea]">
                          SUBSTITUTE &amp; SURGE
                        </span>
                        <h4 className="mt-1.5 text-sm font-semibold text-[#eef4fb]">
                          WILD (GOLDEN SKULL)
                        </h4>
                        <p className="mt-1 text-[11px] sm:text-xs leading-relaxed text-[#8fa9c4]">
                          {toSocialText(
                            'Substitutes for all symbols except Scatter. Active Wild Surge multipliers apply to every winning line.',
                            isSocial
                          )}
                        </p>
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-3 gap-1.5 border-t border-[#6e94ba]/15 pt-2.5">
                      {([5, 4, 3] as const).map((cnt) => (
                        <div
                          key={cnt}
                          className="flex flex-col items-center rounded-lg border border-[#6e94ba]/12 bg-[#091422] px-2 py-1.5"
                        >
                          <span className="text-[9px] font-medium uppercase tracking-wider text-[#7f9bb8]">
                            {cnt} OF A KIND
                          </span>
                          <strong className="mt-0.5 text-xs sm:text-[13px] font-semibold text-[#d6b46c] tabular-nums">
                            {SYMBOL_METAS.WILD.payouts[cnt]}×
                          </strong>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* SCATTER */}
                  <div className="flex flex-col justify-between rounded-xl border border-[#6e94ba]/15 bg-[#0e1d30] p-3 sm:p-4">
                    <div className="flex items-start gap-3">
                      <div className="flex h-16 w-16 sm:h-20 sm:w-20 shrink-0 items-center justify-center rounded-xl border border-[#6e94ba]/15 bg-[#091422] p-1.5">
                        <div className="relative h-full w-full">
                          <Image
                            src={SYMBOL_METAS.SCATTER.asset}
                            alt="Scatter"
                            fill
                            sizes="80px"
                            className="object-contain"
                          />
                        </div>
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="inline-flex items-center rounded-md border border-[#d6b46c]/30 bg-[#241f14] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#d6b46c]">
                          BONUS TRIGGER
                        </span>
                        <h4 className="mt-1.5 text-sm font-semibold text-[#eef4fb]">
                          SCATTER (PIRATE GALLEON)
                        </h4>
                        <p className="mt-1 text-[11px] sm:text-xs leading-relaxed text-[#8fa9c4]">
                          Land 3 or more Scatters anywhere on the reels to trigger Free Spins.
                        </p>
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-1.5 border-t border-[#6e94ba]/15 pt-2.5 text-[11px]">
                      <div className="flex items-center justify-between gap-1 rounded-lg border border-[#6e94ba]/12 bg-[#091422] px-2.5 py-1.5">
                        <span className="font-medium text-[#7f9bb8]">3 Scatters</span>
                        <strong className="font-semibold text-[#eef4fb] tabular-nums">10 Spins</strong>
                      </div>
                      <div className="flex items-center justify-between gap-1 rounded-lg border border-[#6e94ba]/12 bg-[#091422] px-2.5 py-1.5">
                        <span className="font-medium text-[#7f9bb8]">4 Scatters</span>
                        <strong className="font-semibold text-[#94bee6] tabular-nums">12 Super Spins</strong>
                      </div>
                      <div className="flex items-center justify-between gap-1 rounded-lg border border-[#6e94ba]/12 bg-[#091422] px-2.5 py-1.5">
                        <span className="font-medium text-[#7f9bb8]">5 Scatters</span>
                        <strong className="font-semibold text-[#d6b46c] tabular-nums">15 Legend Spins</strong>
                      </div>
                      <div className="flex items-center justify-between gap-1 rounded-lg border border-[#6e94ba]/12 bg-[#091422] px-2.5 py-1.5">
                        <span className="font-medium text-[#7f9bb8]">6 Scatters</span>
                        <strong className="font-semibold text-[#cbb8e2] tabular-nums">10 Ethereal Spins</strong>
                      </div>
                    </div>
                  </div>
                </div>
              </section>

              {/* High-Tier Pirate Symbols */}
              <section>
                <h3 className="mb-2.5 text-xs sm:text-[13px] font-semibold uppercase tracking-[0.14em] text-[#eef4fb]">
                  {toSocialText('HIGH-TIER PIRATE SYMBOLS', isSocial)}
                </h3>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
                  {(['H1', 'H2', 'H3', 'H4'] as const).map((id) => {
                    const meta = SYMBOL_METAS[id];
                    return (
                      <div
                        key={id}
                        className="flex flex-col items-center rounded-xl border border-[#6e94ba]/15 bg-[#0e1d30] p-2.5 sm:p-3 transition-colors hover:border-[#8bb3d9]/30 hover:bg-[#14273e]"
                      >
                        <div className="flex h-16 w-16 sm:h-[72px] sm:w-[72px] items-center justify-center rounded-lg border border-[#6e94ba]/12 bg-[#091422] p-1.5">
                          <div className="relative h-full w-full">
                            <Image
                              src={meta.asset}
                              alt={meta.name}
                              fill
                              sizes="72px"
                              className="object-contain"
                            />
                          </div>
                        </div>
                        <div className="mt-2 text-center text-xs font-semibold leading-tight text-[#eef4fb]">
                          {meta.name}
                        </div>
                        <div className="mt-2 w-full space-y-1 border-t border-[#6e94ba]/12 pt-2">
                          {([5, 4, 3] as const).map((cnt) => (
                            <div key={cnt} className="flex items-center justify-between px-1 text-[11px]">
                              <span className="font-medium text-[#7f9bb8] tabular-nums">{cnt}×</span>
                              <strong
                                className={`font-semibold tabular-nums ${
                                  cnt === 5 ? 'text-[#d6b46c]' : 'text-[#e8f0f8]'
                                }`}
                              >
                                {meta.payouts[cnt]}×
                              </strong>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Low-Tier Royals */}
              <section>
                <h3 className="mb-2.5 text-xs sm:text-[13px] font-semibold uppercase tracking-[0.14em] text-[#eef4fb]">
                  {toSocialText('LOW-TIER ROYALS', isSocial)}
                </h3>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                  {(['L1', 'L2', 'L3', 'L4', 'L5'] as const).map((id) => {
                    const meta = SYMBOL_METAS[id];
                    return (
                      <div
                        key={id}
                        className="flex flex-col items-center rounded-xl border border-[#6e94ba]/15 bg-[#0e1d30] p-2.5 transition-colors hover:border-[#8bb3d9]/30 hover:bg-[#14273e]"
                      >
                        <div className="flex h-12 w-12 sm:h-14 sm:w-14 items-center justify-center rounded-lg border border-[#6e94ba]/12 bg-[#091422] p-1.5">
                          <div className="relative h-full w-full">
                            <Image
                              src={meta.asset}
                              alt={meta.name}
                              fill
                              sizes="56px"
                              className="object-contain"
                            />
                          </div>
                        </div>
                        <div className="mt-2 text-center text-[11px] font-semibold leading-tight text-[#eef4fb]">
                          {meta.name}
                        </div>
                        <div className="mt-2 w-full space-y-1 border-t border-[#6e94ba]/12 pt-2">
                          {([5, 4, 3] as const).map((cnt) => (
                            <div key={cnt} className="flex items-center justify-between px-1 text-[11px]">
                              <span className="font-medium text-[#7f9bb8] tabular-nums">{cnt}×</span>
                              <strong
                                className={`font-semibold tabular-nums ${
                                  cnt === 5 ? 'text-[#d6b46c]' : 'text-[#d7e5f3]'
                                }`}
                              >
                                {meta.payouts[cnt]}×
                              </strong>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* How Line Wins Are Calculated */}
              <section className="rounded-xl border border-[#6e94ba]/15 bg-[#0f1f33] p-3.5 sm:p-4">
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#d6b46c]">
                  {toSocialText('HOW LINE WINS ARE CALCULATED', isSocial)}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#9db5ce]">
                  {toSocialText(
                    'Base game: symbol payout × (total spin bet ÷ 20) × active multiplier. Free Spins: symbol payout × (base bet ÷ 20) × bonus multiplier. All winning lines and Wild Surge wins add up to the round total.',
                    isSocial
                  )}
                </p>
              </section>
            </div>
          )}

          {/* TAB 2: MODES & FEATURES */}
          {activeTab === 'modes' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-[#6e94ba]/15 bg-[#0f1f33] px-3.5 py-3 text-xs leading-relaxed text-[#9db5ce]">
                Theoretical Return to Player (RTP) is up to{' '}
                <strong className="font-semibold text-[#d6b46c] tabular-nums">
                  {MAX_RTP_PERCENT.toFixed(2)}%
                </strong>{' '}
                across all game modes, with capped maximum wins.
              </div>

              <div className="grid grid-cols-1 gap-2.5">
                {Object.values(MODE_CONFIGS).map((cfg) => (
                  <div
                    key={cfg.id}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-[#6e94ba]/15 bg-[#0f1f33] p-3 sm:flex-row sm:items-center sm:p-4"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-sm font-semibold text-[#eef4fb]">
                          {toSocialText(cfg.name, isSocial)}
                        </h4>
                        <span className="inline-flex items-center rounded-md border border-[#d6b46c]/30 bg-[#241f14] px-2 py-0.5 text-[10px] font-semibold text-[#d6b46c] tabular-nums">
                          {toSocialText('Cost', isSocial)}: {cfg.costMultiplier}×
                        </span>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#8fa9c4]">
                        {toSocialText(cfg.description, isSocial)}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <div className="flex-1 sm:flex-none min-w-[82px] rounded-lg border border-[#6e94ba]/15 bg-[#091422] px-2.5 py-1.5 text-center">
                        <span className="block text-[9px] font-semibold uppercase tracking-[0.14em] text-[#7f9bb8]">
                          RTP
                        </span>
                        <strong className="mt-0.5 block text-xs font-semibold text-[#94bee6] tabular-nums">
                          {cfg.rtp.toFixed(2)}%
                        </strong>
                      </div>
                      <div className="flex-1 sm:flex-none min-w-[88px] rounded-lg border border-[#6e94ba]/15 bg-[#091422] px-2.5 py-1.5 text-center">
                        <span className="block text-[9px] font-semibold uppercase tracking-[0.14em] text-[#7f9bb8]">
                          MAX WIN
                        </span>
                        <strong className="mt-0.5 block text-xs font-semibold text-[#d6b46c] tabular-nums">
                          {cfg.maxWin}
                        </strong>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Exact Mystery Odds Table */}
              <section className="rounded-xl border border-[#6e94ba]/15 bg-[#0f1f33] p-3.5 sm:p-4">
                <h4 className="mb-3 flex items-center gap-2 text-xs sm:text-[13px] font-semibold uppercase tracking-[0.14em] text-[#eef4fb]">
                  <Sparkles size={14} className="text-[#d6b46c]" />
                  MYSTERY BONUS ODDS
                </h4>
                <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                  <div className="rounded-lg border border-[#6e94ba]/15 bg-[#091422] p-3">
                    <strong className="text-xs font-semibold text-[#d6b46c]">
                      Unknown Bonus (250×):
                    </strong>
                    <ul className="mt-2 space-y-1.5">
                      <li className="flex items-center justify-between border-b border-[#6e94ba]/10 pb-1 text-[#9db5ce]">
                        <span>3 Scatters (Curse)</span>
                        <strong className="font-semibold text-[#eef4fb] tabular-nums">~52.0%</strong>
                      </li>
                      <li className="flex items-center justify-between border-b border-[#6e94ba]/10 pb-1 text-[#9db5ce]">
                        <span>4 Scatters (Ghost)</span>
                        <strong className="font-semibold text-[#eef4fb] tabular-nums">~36.9%</strong>
                      </li>
                      <li className="flex items-center justify-between border-b border-[#6e94ba]/10 pb-1 text-[#9db5ce]">
                        <span>5 Scatters (Legend)</span>
                        <strong className="font-semibold text-[#eef4fb] tabular-nums">~11.0%</strong>
                      </li>
                      <li className="flex items-center justify-between text-[#9db5ce]">
                        <span>Ethereal Bonus (6 Scatters)</span>
                        <strong className="font-semibold text-[#94bee6] tabular-nums">~0.1%</strong>
                      </li>
                    </ul>
                  </div>

                  <div className="rounded-lg border border-[#6e94ba]/15 bg-[#091422] p-3">
                    <strong className="text-xs font-semibold text-[#d9a88f]">
                      Unknown Extreme (500×):
                    </strong>
                    <ul className="mt-2 space-y-1.5">
                      <li className="flex items-center justify-between border-b border-[#6e94ba]/10 pb-1 text-[#9db5ce]">
                        <span>No Bonus (Bust)</span>
                        <strong className="font-semibold text-[#eef4fb] tabular-nums">~85.0%</strong>
                      </li>
                      <li className="flex items-center justify-between border-b border-[#6e94ba]/10 pb-1 text-[#9db5ce]">
                        <span>Hidden Bonus (5 Scatters)</span>
                        <strong className="font-semibold text-[#d6b46c] tabular-nums">~13.0%</strong>
                      </li>
                      <li className="flex items-center justify-between text-[#9db5ce]">
                        <span>Ethereal Bonus (6 Scatters)</span>
                        <strong className="font-semibold text-[#94bee6] tabular-nums">~2.0%</strong>
                      </li>
                    </ul>
                  </div>
                </div>
              </section>
            </div>
          )}

          {/* TAB 3: PAYLINES & FREE SPINS */}
          {activeTab === 'rules' && (
            <div className="space-y-5">
              {/* Free Spins & Bonus Rounds Explained */}
              <section className="space-y-3.5 rounded-xl border border-[#6e94ba]/15 bg-[#0f1f33] p-3.5 sm:p-4">
                <div>
                  <h3 className="flex items-center gap-2 text-xs sm:text-[13px] font-semibold uppercase tracking-[0.14em] text-[#eef4fb]">
                    <Award size={15} className="text-[#d6b46c]" />
                    FREE SPINS &amp; BONUS ROUNDS
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#8fa9c4]">
                    Before Free Spins start, the multiplier reel reveals your starting multiplier. On each spin, the multiplier can rise or hold—it never decreases—and applies to every winning line.
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-2.5 text-xs md:grid-cols-2">
                  <div className="rounded-lg border border-[#6e94ba]/15 bg-[#091422] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong className="text-[13px] font-semibold text-[#d6b46c]">
                        1. Curse of the High Seas
                      </strong>
                      <span className="rounded-md border border-[#d6b46c]/30 bg-[#241f14] px-2 py-0.5 text-[10px] font-semibold text-[#d6b46c]">
                        3 SCATTERS · 10 SPINS
                      </span>
                    </div>
                    <p className="mt-1.5 leading-relaxed text-[#8fa9c4]">
                      Awards 10 Free Spins. Starting range:{' '}
                      <strong className="font-semibold text-[#eef4fb] tabular-nums">
                        {startRangeLabel(3)}
                      </strong>
                      . Available starting stops:{' '}
                      <span className="text-[#c5d7ea] tabular-nums">{startStopsLabel(3)}</span>. Wilds land randomly; every Wild revealed fills the Wild Surge meter.
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#6e94ba]/15 bg-[#091422] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong className="text-[13px] font-semibold text-[#94bee6]">
                        2. Ghost Captain&apos;s Revenge
                      </strong>
                      <span className="rounded-md border border-[#6093c8]/30 bg-[#152c47] px-2 py-0.5 text-[10px] font-semibold text-[#9ec5ea]">
                        4 SCATTERS · 12 SPINS
                      </span>
                    </div>
                    <p className="mt-1.5 leading-relaxed text-[#8fa9c4]">
                      Awards 12 Free Spins. Starting range:{' '}
                      <strong className="font-semibold text-[#eef4fb] tabular-nums">
                        {startRangeLabel(4)}
                      </strong>
                      . Available starting stops:{' '}
                      <span className="text-[#c5d7ea] tabular-nums">{startStopsLabel(4)}</span>. At least one Wild lands on reel 2 each spin.
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#6e94ba]/15 bg-[#091422] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong className="text-[13px] font-semibold text-[#d9a88f]">
                        3. Pirate Legend Jackpot
                      </strong>
                      <span className="rounded-md border border-[#d6b46c]/30 bg-[#241f14] px-2 py-0.5 text-[10px] font-semibold text-[#d6b46c]">
                        5 SCATTERS · 15 SPINS
                      </span>
                    </div>
                    <p className="mt-1.5 leading-relaxed text-[#8fa9c4]">
                      {toSocialText(
                        `Awards 15 Free Spins. Starting range: ${startRangeLabel(5)}. Available starting stops: ${startStopsLabel(5)}. One Wild lands on each of reels 2, 3, and 4 per spin. Standard five-scatter rounds return at least 1,500× the base play; Unknown Extreme five-scatter rounds at least 750×. Both can reach 25,000×.`,
                        isSocial
                      )}
                    </p>
                  </div>

                  <div className="rounded-lg border border-[#6e94ba]/15 bg-[#091422] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <strong className="text-[13px] font-semibold text-[#cbb8e2]">
                        4. Ethereal Cataclysm
                      </strong>
                      <span className="rounded-md border border-[#6093c8]/30 bg-[#152c47] px-2 py-0.5 text-[10px] font-semibold text-[#9ec5ea]">
                        6 SCATTERS · 10 SPINS
                      </span>
                    </div>
                    <p className="mt-1.5 leading-relaxed text-[#8fa9c4]">
                      {toSocialText(
                        `Awards 10 Ethereal Spins. Starting range: ${startRangeLabel(6)}. Available starting stops: ${startStopsLabel(6)}. Each reel can receive a Wild. Six-scatter rounds return at least 8,000× the base play and can reach 50,000×.`,
                        isSocial
                      )}
                    </p>
                  </div>
                </div>

                <div className="rounded-lg border border-[#d6b46c]/25 bg-[#091422] p-3">
                  <strong className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#d6b46c]">
                    Wild Surge Finale:
                  </strong>
                  <p className="mt-1 text-xs leading-relaxed text-[#9db5ce]">
                    Every Wild during Free Spins adds 1 to the meter (Wilds do not stick between spins). When Free Spins end, each charged tier adds a full horizontal Wild row on one final Surge Spin (up to 3 rows). Thresholds: 5 Wilds per row in Curse, 20 in Ghost, 45 in Legend, and 30 in Ethereal.
                  </p>
                </div>

                <div className="rounded-lg border border-[#6093c8]/30 bg-[#0d2036] px-3.5 py-2.5 text-xs text-[#b7d3ee]">
                  <strong className="font-semibold text-[#94bee6]">Retriggers:</strong> Land 2 Scatters during Free Spins for +3 extra spins, or 3+ Scatters for +5 spins.
                </div>
              </section>

              {/* 20 Fixed Paylines Diagrams */}
              <section>
                <div className="mb-3">
                  <h3 className="text-xs sm:text-[13px] font-semibold uppercase tracking-[0.14em] text-[#eef4fb]">
                    20 FIXED PAYLINES (LEFT-TO-RIGHT)
                  </h3>
                  <p className="mt-1 text-[11px] sm:text-xs leading-relaxed text-[#7f9bb8]">
                    {toSocialText(
                      'Winning combinations pay from left to right, starting from the leftmost reel on adjacent reels along the 20 predefined paylines. Only the highest win per active line is awarded.',
                      isSocial
                    )}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-5">
                  {PAYLINES.map((line, idx) => {
                    const ordered = [...line].sort((a, b) => a[0] - b[0]);
                    const polylinePoints = ordered
                      .map(([c, r]) => `${c * 22 + 11},${r * 16 + 8}`)
                      .join(' ');
                    return (
                      <div
                        key={idx}
                        className="rounded-lg border border-[#6e94ba]/15 bg-[#0e1d30] p-2"
                      >
                        <div className="mb-1.5 flex items-center justify-between">
                          <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#7f9bb8] tabular-nums">
                            LINE {String(idx + 1).padStart(2, '0')}
                          </span>
                        </div>
                        <svg
                          viewBox="0 0 110 48"
                          className="h-auto w-full"
                          aria-label={`Payline ${idx + 1}`}
                        >
                          {/* Background 5x3 grid cells */}
                          {[0, 1, 2].map((r) =>
                            [0, 1, 2, 3, 4].map((c) => {
                              const active = line.some(([lc, lr]) => lc === c && lr === r);
                              return (
                                <rect
                                  key={`${c}-${r}`}
                                  x={c * 22 + 3}
                                  y={r * 16 + 2}
                                  width={16}
                                  height={12}
                                  rx={2.5}
                                  fill={active ? 'rgba(216, 182, 108, 0.24)' : '#14273e'}
                                  stroke={active ? '#d8b66c' : 'rgba(110, 148, 186, 0.16)'}
                                  strokeWidth={active ? 1.15 : 0.8}
                                />
                              );
                            })
                          )}
                          {/* Connected payline path */}
                          <polyline
                            points={polylinePoints}
                            fill="none"
                            stroke="#d8b66c"
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                          {/* Active nodes */}
                          {ordered.map(([c, r]) => (
                            <circle
                              key={`dot-${c}-${r}`}
                              cx={c * 22 + 11}
                              cy={r * 16 + 8}
                              r="3"
                              fill="#f4e6c0"
                              stroke="#8a6c2d"
                              strokeWidth="1.1"
                            />
                          ))}
                        </svg>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {/* TAB 4: CONTROLS & DISCLAIMER */}
          {activeTab === 'controls' && (
            <div className="space-y-5">
              <section>
                <h3 className="mb-3 text-xs sm:text-[13px] font-semibold uppercase tracking-[0.14em] text-[#eef4fb]">
                  GAME CONTROLS
                </h3>
                <div className="grid grid-cols-1 gap-2.5 text-xs sm:grid-cols-2">
                  <div className="rounded-lg border border-[#6e94ba]/15 bg-[#0f1f33] p-3">
                    <strong className="block text-xs font-semibold text-[#eef4fb]">Spin</strong>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#8fa9c4]">
                      {toSocialText('Starts a round at your selected bet and active mode.', isSocial)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#6e94ba]/15 bg-[#0f1f33] p-3">
                    <strong className="block text-xs font-semibold text-[#eef4fb]">Spacebar</strong>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#8fa9c4]">
                      {toSocialText('Spins the reels or fast-skips animations.', isSocial)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#6e94ba]/15 bg-[#0f1f33] p-3">
                    <strong className="block text-xs font-semibold text-[#eef4fb]">
                      {toSocialText('Bet + / -', isSocial)}
                    </strong>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#8fa9c4]">
                      {toSocialText('Adjusts your base bet size.', isSocial)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#6e94ba]/15 bg-[#0f1f33] p-3">
                    <strong className="block text-xs font-semibold text-[#eef4fb]">Autoplay</strong>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#8fa9c4]">
                      {toSocialText('Runs 10–250 or unlimited spins with optional stop rules. Press Stop anytime to end the run.', isSocial)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#6e94ba]/15 bg-[#0f1f33] p-3">
                    <strong className="block text-xs font-semibold text-[#eef4fb]">Turbo Speed</strong>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#8fa9c4]">
                      Cycles between Normal, Turbo, and Ultra spin speeds.
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#6e94ba]/15 bg-[#0f1f33] p-3">
                    <strong className="block text-xs font-semibold text-[#eef4fb]">
                      {toSocialText('Voyage Simulator', isSocial)}
                    </strong>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#8fa9c4]">
                      {toSocialText('Runs paced spins using your session balance, pausing on selected bonuses to play or settle.', isSocial)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#6e94ba]/15 bg-[#0f1f33] p-3">
                    <strong className="block text-xs font-semibold text-[#eef4fb]">Skip Bonus</strong>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#8fa9c4]">
                      Skips remaining bonus spins and jumps straight to the final total.
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#6e94ba]/15 bg-[#0f1f33] p-3">
                    <strong className="block text-xs font-semibold text-[#eef4fb]">
                      {toSocialText('Feature Buy', isSocial)}
                    </strong>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#8fa9c4]">
                      {toSocialText('Opens the Feature Buy menu to activate bonus boosts or buy features directly.', isSocial)}
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#6e94ba]/15 bg-[#0f1f33] p-3">
                    <strong className="block text-xs font-semibold text-[#eef4fb]">Audio</strong>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#8fa9c4]">
                      Mute all sound or adjust music and sound effects separately.
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#6e94ba]/15 bg-[#0f1f33] p-3">
                    <strong className="block text-xs font-semibold text-[#eef4fb]">Settings</strong>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#8fa9c4]">
                      Quick access to Turbo, Full Screen, and Game Rules.
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#6e94ba]/15 bg-[#0f1f33] p-3">
                    <strong className="block text-xs font-semibold text-[#eef4fb]">Info</strong>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#8fa9c4]">
                      Opens the paytable, bonus guide, and paylines.
                    </p>
                  </div>
                  <div className="rounded-lg border border-[#6e94ba]/15 bg-[#0f1f33] p-3">
                    <strong className="block text-xs font-semibold text-[#eef4fb]">Full Screen</strong>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#8fa9c4]">
                      Expands or exits full-screen view from the Settings menu.
                    </p>
                  </div>
                </div>
              </section>

              {/* Official Engine Disclaimer Verbatim */}
              <section className="rounded-xl border border-[#6e94ba]/15 bg-[#0f1f33] p-3.5 sm:p-4">
                <h4 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-[#d6b46c]">
                  <ShieldCheck size={14} className="text-[#d6b46c]" />
                  GENERAL DISCLAIMER &amp; REGULATIONS
                </h4>
                <p className="mt-1.5 text-xs leading-relaxed text-[#8fa9c4]">
                  Malfunction voids all wins and plays. A consistent internet connection is required. In the event of a disconnection, reload the game to finish any uncompleted rounds. The expected return is calculated over many plays. The game display is not representative of any physical device and is for illustrative purposes only. Winnings are settled according to the amount received from the Remote Game Server and not from events within the web browser. TM and © 2026 Engine.
                </p>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
