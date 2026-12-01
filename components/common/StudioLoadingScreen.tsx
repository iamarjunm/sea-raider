'use client';

import Image from 'next/image';

interface StudioLoadingScreenProps {
  studioName?: string;
  gameName?: string;
  logoSrc?: string;
  progress?: number;
  statusText?: string;
}

export default function StudioLoadingScreen({
  studioName = 'ETHEREAL GOLD STUDIOS',
  gameName = 'Setting sail…',
  logoSrc = '/assets/aistudio/provider_logo_ee1a8c04.webp',
  progress,
  statusText,
}: StudioLoadingScreenProps) {
  const hasProgress = typeof progress === 'number' && Number.isFinite(progress);
  const clamped = hasProgress ? Math.max(0, Math.min(100, Math.round(progress))) : 0;
  const displayLabel = statusText || gameName;

  return (
    <div className="studio-loader" role="status" aria-live="polite">
      <div className="studio-loader__halo" aria-hidden="true" />
      <div className="studio-loader__logo-wrap">
        <div className="studio-loader__orbit" aria-hidden="true" />
        <Image src={logoSrc} alt={studioName} fill priority unoptimized sizes="min(72vw, 360px)" className="object-contain" />
      </div>
      <div className="studio-loader__name">{studioName}</div>
      <div className="studio-loader__game">{displayLabel}</div>
      {hasProgress ? (
        <div className="mt-4 flex w-[min(64vw,280px)] flex-col items-center gap-2">
          <div
            className="relative h-2 w-full overflow-hidden rounded-full border border-[#c8983e]/50 bg-[#0e0a05] shadow-[inset_0_1px_4px_rgba(0,0,0,0.85)]"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={clamped}
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#8f5b14] via-[#e2ac4a] to-[#fff1be] shadow-[0_0_10px_rgba(242,196,100,0.65)] transition-[width] duration-100 ease-out"
              style={{ width: `${clamped}%` }}
            />
          </div>
          <span className="text-[11px] font-bold tracking-[0.18em] text-[#f2d28a] tabular-nums">
            {clamped}%
          </span>
        </div>
      ) : (
        <div className="studio-loader__track" aria-hidden="true"><span /></div>
      )}
      <span className="sr-only">Loading {hasProgress ? `${clamped}%` : ''}</span>
    </div>
  );
}
