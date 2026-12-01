import { soundManager } from './audio';

// Tier 1 (CRITICAL_IMAGES): blocks the splash screen ONLY for assets visible on
// the Opening Screen and initial Base Game viewport so players enter the voyage fast.
const CRITICAL_IMAGES: ReadonlyArray<{ src: string; label: string }> = [
  { src: '/assets/sea-raider/night-watch-background.jpg', label: 'Charting the horizon…' },
  { src: '/assets/sea-raider/scene/sea-mask.png', label: 'Charting the horizon…' },
  { src: '/assets/sea-raider/scene/frame-no-wheel.webp', label: 'Raising the sails…' },
  { src: '/assets/sea-raider/scene/helm-wheel.png', label: 'Rigging the helm…' },
  { src: '/assets/sea-raider/sword-captain.png', label: 'Summoning the captain…' },
  { src: '/assets/sea-raider/ui/gold-cta-plate.png', label: 'Polishing pirate gold…' },
  { src: '/assets/sea-raider/ui/multiplier-banner-frame.png', label: 'Polishing pirate gold…' },
  { src: '/assets/sea-raider/opening/card-bonus.png', label: 'Setting the voyage…' },
  { src: '/assets/sea-raider/opening/card-max-win.png', label: 'Setting the voyage…' },
  { src: '/assets/sea-raider/opening/card-paylines.png', label: 'Setting the voyage…' },
  { src: '/assets/aistudio/logo_37cf1416.webp', label: 'Setting the voyage…' },
  { src: '/assets/aistudio/provider_logo_ee1a8c04.webp', label: 'Setting the voyage…' },
  { src: '/assets/sea-raider/captain.png', label: 'Preparing the reels…' },
  { src: '/assets/sea-raider/flintlocks.png', label: 'Preparing the reels…' },
  { src: '/assets/sea-raider/treasure-chest.png', label: 'Preparing the reels…' },
  { src: '/assets/sea-raider/compass.png', label: 'Preparing the reels…' },
  { src: '/assets/sea-raider/ace.png', label: 'Preparing the reels…' },
  { src: '/assets/sea-raider/king.png', label: 'Preparing the reels…' },
  { src: '/assets/sea-raider/queen.png', label: 'Preparing the reels…' },
  { src: '/assets/sea-raider/jack.png', label: 'Preparing the reels…' },
  { src: '/assets/sea-raider/ten.png', label: 'Preparing the reels…' },
  { src: '/assets/sea-raider/wild.png', label: 'Preparing the reels…' },
  { src: '/assets/sea-raider/scatter.png', label: 'Preparing the reels…' },
];

// Tier 2 (DEFERRED_IMAGES): non-blocking background warm-up triggered after Tier 1
// completes so modals, celebrations, bonus features, and soundtrack are already warm
// without slowing down initial load or competing for critical startup bandwidth.
const DEFERRED_IMAGES: ReadonlyArray<{ src: string; defer: true }> = [
  { src: '/assets/sea-raider/scene/swashbuckler-body.webp', defer: true },
  { src: '/assets/sea-raider/scene/swashbuckler-arm.webp', defer: true },
  { src: '/assets/sea-raider/ui/win-monument-plaque.png', defer: true },
  { src: '/assets/sea-raider/ui/win-banner-crest.png', defer: true },
  { src: '/assets/sea-raider/ui/bonus-charter-plaque.png', defer: true },
  { src: '/assets/sea-raider/ui/feature-bonus-chance.jpg', defer: true },
  { src: '/assets/sea-raider/ui/feature-super-bonus.jpg', defer: true },
  { src: '/assets/sea-raider/ui/feature-pirates-chance.jpg', defer: true },
  { src: '/assets/sea-raider/ui/feature-spin.jpg', defer: true },
  { src: '/assets/sea-raider/ui/feature-unknown-bonus.jpg', defer: true },
  { src: '/assets/sea-raider/ui/feature-unknown-extreme.jpg', defer: true },
  { src: '/assets/sea-raider/ui/wild-surge-meter-frame.png', defer: true },
  { src: '/assets/sea-raider/bonus-multiplier-roller.png', defer: true },
];

const CRITICAL_CONCURRENCY = 8;
const DEFERRED_CONCURRENCY = 8;
const DEFERRED_START_DELAY_MS = 300;

let preloadPromise: Promise<void> | undefined;
let deferredStarted = false;
const warmCache: HTMLImageElement[] = [];

type PriorityHint = 'high' | 'low';

function preloadImage(
  source: string,
  timeoutMs = 15_000,
  priority: PriorityHint = 'high'
): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeout);
      resolve();
    };
    const timeout = window.setTimeout(done, timeoutMs);
    const image = new Image();
    image.decoding = 'async';
    if ('fetchPriority' in image) {
      (image as HTMLImageElement & { fetchPriority: PriorityHint }).fetchPriority = priority;
    }
    warmCache.push(image);
    const handleLoaded = () => {
      if (typeof image.decode === 'function') {
        image.decode().then(done).catch(done);
      } else {
        done();
      }
    };
    image.onload = handleLoaded;
    image.onerror = done;
    image.src = source;
    if (image.complete && image.naturalWidth > 0) {
      handleLoaded();
    }
  });
}

function scheduleDeferredWarmup(): void {
  if (deferredStarted || typeof window === 'undefined') return;
  deferredStarted = true;

  const runWarmup = () => {
    const queue = DEFERRED_IMAGES.map(item => item.src);
    const worker = async () => {
      while (queue.length > 0) {
        const src = queue.shift();
        if (!src) break;
        await preloadImage(src, 20_000, 'low');
      }
    };
    for (let i = 0; i < DEFERRED_CONCURRENCY; i += 1) {
      void worker();
    }
    void soundManager.preloadMusic();
  };

  window.setTimeout(() => {
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    };
    if (typeof win.requestIdleCallback === 'function') {
      win.requestIdleCallback(runWarmup, { timeout: 1_500 });
    } else {
      runWarmup();
    }
  }, DEFERRED_START_DELAY_MS);
}

export type PreloadProgressCallback = (percent: number, label: string) => void;

export function preloadGameAssets(onProgress?: PreloadProgressCallback): Promise<void> {
  if (!preloadPromise) {
    const queue = [...CRITICAL_IMAGES];
    const total = queue.length + 1; // +1 for web fonts
    let completed = 0;
    onProgress?.(0, CRITICAL_IMAGES[0]?.label ?? 'Setting sail…');

    const bump = (label: string) => {
      completed += 1;
      const pct = Math.min(100, Math.round((completed / total) * 100));
      onProgress?.(pct, completed >= total ? 'Ready to set sail!' : label);
    };

    const worker = async () => {
      while (queue.length > 0) {
        const item = queue.shift();
        if (!item) break;
        await preloadImage(item.src, 15_000, 'high');
        bump(item.label);
      }
    };

    const fontsTask = (
      typeof document !== 'undefined' && document.fonts?.ready
        ? Promise.race([
            document.fonts.ready.then(() => undefined).catch(() => undefined),
            new Promise<void>((resolve) => window.setTimeout(resolve, 1_500)),
          ])
        : Promise.resolve()
    ).finally(() => bump('Charting the horizon…'));

    const workers = Array.from({ length: CRITICAL_CONCURRENCY }, () => worker());

    preloadPromise = Promise.all([fontsTask, ...workers])
      .then(() => {
        onProgress?.(100, 'Ready to set sail!');
        scheduleDeferredWarmup();
      })
      .catch((error) => {
        preloadPromise = undefined;
        throw error;
      });
  }
  return preloadPromise;
}
