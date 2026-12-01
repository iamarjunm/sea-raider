// Studio Acoustic & Foley Web Audio DSP Engine for "Sea Raider — Echoes of the Warrior"
// Complies with Stake Engine [107]: Master sound control and granular volume/mute sliders

export interface AudioState {
  masterMuted: boolean;
  musicVolume: number;
  musicMuted: boolean;
  sfxVolume: number;
  sfxMuted: boolean;
}

type NoiseColor = 'pink' | 'brown' | 'white';

interface VoiceRoutingOptions {
  pan?: number;
  reverb?: number;
}

interface FilteredNoiseOptions extends VoiceRoutingOptions {
  color?: NoiseColor;
  type?: BiquadFilterType;
  freq: number;
  sweepTo?: number;
  q?: number;
  gain: number;
  attack?: number;
  decay: number;
}

interface AcousticToneOptions extends VoiceRoutingOptions {
  type?: OscillatorType;
  gain: number;
  attack?: number;
  decay: number;
  slideTo?: number;
  slideTime?: number;
  lpFreq?: number;
  lpEndFreq?: number;
  detuneCents?: number;
}

interface ActiveReelRush {
  source: AudioBufferSourceNode;
  gain: GainNode;
}

class SoundManager {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterLowShelf: BiquadFilterNode | null = null;
  private masterHighShelf: BiquadFilterNode | null = null;
  private masterCompressor: DynamicsCompressorNode | null = null;

  private sfxGain: GainNode | null = null;
  private sfxDryGain: GainNode | null = null;
  private sfxReverbSend: GainNode | null = null;
  private convolver: ConvolverNode | null = null;
  private reverbReturnGain: GainNode | null = null;

  private musicGain: GainNode | null = null;
  private bgMusic: HTMLAudioElement | null = null;

  private isMasterMuted: boolean = false;
  private musicVolume: number = 0.48;
  private isMusicMuted: boolean = false;
  private sfxVolume: number = 0.78;
  private isSfxMuted: boolean = false;

  private isMusicPlaying: boolean = false;

  // Dynamic music ducking envelope state
  private musicDuckMultiplier: number = 1.0;
  private duckRafId: number | null = null;
  private duckHoldTimer: ReturnType<typeof setTimeout> | null = null;

  // Pre-baked noise buffers
  private whiteNoiseBuffer: AudioBuffer | null = null;
  private pinkNoiseBuffer: AudioBuffer | null = null;
  private brownNoiseBuffer: AudioBuffer | null = null;

  // Mechanical reel spin state
  private reelLoopTimer: ReturnType<typeof setInterval> | null = null;
  private reelsSpinning: number = 0;
  private reelRush: ActiveReelRush | null = null;

  // Deduplication guards (prevents ReelGrid + page double triggers)
  private lastSymbolWinAt: number = 0;
  private lastSymbolWinTag: string = '';
  private lastLineWinAt: number = 0;
  private lastLineWinIdx: number = -1;

  private listeners: Set<(state: AudioState) => void> = new Set();

  // ----------------------------------------------------
  // Studio Mastering Chain & Stereo Hall/Cabin Reverb Bus
  // ----------------------------------------------------
  private init() {
    if (this.ctx) return;
    if (typeof window === 'undefined') return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      // Master output stage
      const masterGain = ctx.createGain();
      masterGain.gain.setValueAtTime(this.isMasterMuted ? 0 : 1.0, ctx.currentTime);
      masterGain.connect(ctx.destination);
      this.masterGain = masterGain;

      // Master Dynamics Compressor / Limiter (prevents clipping & ear fatigue on overlapping wins)
      const compressor = ctx.createDynamicsCompressor();
      compressor.threshold.setValueAtTime(-14, ctx.currentTime);
      compressor.knee.setValueAtTime(18, ctx.currentTime);
      compressor.ratio.setValueAtTime(4, ctx.currentTime);
      compressor.attack.setValueAtTime(0.004, ctx.currentTime);
      compressor.release.setValueAtTime(0.14, ctx.currentTime);
      compressor.connect(masterGain);
      this.masterCompressor = compressor;

      // Gentle anti-harshness high-shelf EQ (8500 Hz, -2.5 dB)
      const highShelf = ctx.createBiquadFilter();
      highShelf.type = 'highshelf';
      highShelf.frequency.setValueAtTime(8500, ctx.currentTime);
      highShelf.gain.setValueAtTime(-2.5, ctx.currentTime);
      highShelf.connect(compressor);
      this.masterHighShelf = highShelf;

      // Warm low-shelf EQ (95 Hz, +2.0 dB)
      const lowShelf = ctx.createBiquadFilter();
      lowShelf.type = 'lowshelf';
      lowShelf.frequency.setValueAtTime(95, ctx.currentTime);
      lowShelf.gain.setValueAtTime(2.0, ctx.currentTime);
      lowShelf.connect(highShelf);
      this.masterLowShelf = lowShelf;

      // SFX Master Bus (controls dry + wet SFX together)
      const sfxGain = ctx.createGain();
      sfxGain.gain.setValueAtTime(this.isSfxMuted ? 0 : this.sfxVolume, ctx.currentTime);
      sfxGain.connect(lowShelf);
      this.sfxGain = sfxGain;

      // Dry SFX Sub-bus
      const sfxDryGain = ctx.createGain();
      sfxDryGain.gain.setValueAtTime(0.86, ctx.currentTime);
      sfxDryGain.connect(sfxGain);
      this.sfxDryGain = sfxDryGain;

      // Stereo Algorithmic Hall / Wooden Ship-Cabin Convolution Reverb Bus
      const sfxReverbSend = ctx.createGain();
      sfxReverbSend.gain.setValueAtTime(0.28, ctx.currentTime);

      const convolver = ctx.createConvolver();
      convolver.normalize = false;
      convolver.buffer = this.buildCabinHallImpulseResponse(ctx, 1.25);

      const reverbReturnGain = ctx.createGain();
      reverbReturnGain.gain.setValueAtTime(1.0, ctx.currentTime);

      sfxReverbSend.connect(convolver);
      convolver.connect(reverbReturnGain);
      reverbReturnGain.connect(sfxGain);

      this.sfxReverbSend = sfxReverbSend;
      this.convolver = convolver;
      this.reverbReturnGain = reverbReturnGain;

      // Music Bus (retained for graph symmetry)
      const musicGain = ctx.createGain();
      musicGain.gain.setValueAtTime(
        this.isMusicMuted ? 0 : this.musicVolume * this.musicDuckMultiplier,
        ctx.currentTime
      );
      musicGain.connect(masterGain);
      this.musicGain = musicGain;

      // Pre-bake studio noise buffers once on init
      this.buildNoiseBuffers(ctx);
    } catch {
      // AudioContext not supported or autoplay blocked
    }
  }

  /**
   * Generates a 1.25s stereo impulse response simulating an oak ship's cabin / warm harbor hall:
   * - Subtle wooden early reflections at 12ms, 26ms, 43ms
   * - Smooth exponentially decaying decorrelated stereo diffused tail
   * - Warm 1-pole progressive lowpass damping (air & timber absorption)
   */
  private buildCabinHallImpulseResponse(ctx: AudioContext, durationSec: number): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * durationSec);
    const ir = ctx.createBuffer(2, length, sampleRate);

    const earlyReflections: Array<{ ms: number; gainL: number; gainR: number }> = [
      { ms: 12, gainL: 0.3, gainR: 0.22 },
      { ms: 26, gainL: 0.19, gainR: 0.27 },
      { ms: 43, gainL: 0.15, gainR: 0.12 },
    ];

    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);

      // Smoothly diffused exponentially decaying stereo tail
      const attackSamples = Math.floor(sampleRate * 0.032);
      const decayRate = 4.9;
      let lpState = 0;

      for (let i = 0; i < length; i++) {
        const tNorm = i / length;
        const fadeIn = i < attackSamples ? i / attackSamples : 1.0;
        const env = fadeIn * Math.exp(-decayRate * tNorm);
        const raw = (Math.random() * 2 - 1) * env;

        // Progressive 1-pole lowpass: starts warm (~4.8kHz) and darkens (~1.1kHz) over tail
        const cutoffHz = 4800 * Math.pow(0.24, tNorm);
        const alpha = Math.min(1, (2 * Math.PI * cutoffHz) / (2 * Math.PI * cutoffHz + sampleRate));
        lpState += alpha * (raw - lpState);

        data[i] = lpState * 0.42;
      }

      // Layer warm wooden early reflections with a 3-sample smoothed tap
      for (const ref of earlyReflections) {
        const idx = Math.floor((ref.ms / 1000) * sampleRate);
        const amp = ch === 0 ? ref.gainL : ref.gainR;
        if (idx + 2 < length) {
          data[idx] += amp * 0.55;
          data[idx + 1] += amp * 0.32;
          data[idx + 2] += amp * 0.13;
        }
      }
    }

    return ir;
  }

  private buildNoiseBuffers(ctx: AudioContext) {
    const sampleRate = ctx.sampleRate;

    // White noise (2.0s)
    const whiteLen = Math.floor(sampleRate * 2.0);
    const whiteBuf = ctx.createBuffer(1, whiteLen, sampleRate);
    const white = whiteBuf.getChannelData(0);
    for (let i = 0; i < whiteLen; i++) {
      white[i] = Math.random() * 2 - 1;
    }
    this.whiteNoiseBuffer = whiteBuf;

    // Pink noise (-3 dB/oct via Paul Kellet's filter, 2.0s)
    const pinkLen = Math.floor(sampleRate * 2.0);
    const pinkBuf = ctx.createBuffer(1, pinkLen, sampleRate);
    const pink = pinkBuf.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    let b5 = 0;
    let b6 = 0;
    for (let i = 0; i < pinkLen; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      const sample = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
      pink[i] = Math.max(-1, Math.min(1, sample));
    }
    this.pinkNoiseBuffer = pinkBuf;

    // Brown noise (-6 dB/oct leaky integrator + gentle DC trim, 2.5s)
    const brownLen = Math.floor(sampleRate * 2.5);
    const brownBuf = ctx.createBuffer(1, brownLen, sampleRate);
    const brown = brownBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < brownLen; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.024 * w) / 1.024;
      brown[i] = Math.max(-1, Math.min(1, last * 3.1));
    }
    this.brownNoiseBuffer = brownBuf;
  }

  private getNoiseBuffer(color: NoiseColor): AudioBuffer | null {
    if (!this.ctx) return null;
    if (!this.pinkNoiseBuffer) this.buildNoiseBuffers(this.ctx);
    if (color === 'brown') return this.brownNoiseBuffer;
    if (color === 'white') return this.whiteNoiseBuffer;
    return this.pinkNoiseBuffer;
  }

  // ----------------------------------------------------
  // State Subscription & Volume Controls
  // ----------------------------------------------------
  public subscribe(cb: (state: AudioState) => void) {
    this.listeners.add(cb);
    cb(this.getAudioState());
    return () => {
      this.listeners.delete(cb);
    };
  }

  private notify() {
    const st = this.getAudioState();
    this.listeners.forEach((cb) => cb(st));
  }

  public getAudioState(): AudioState {
    return {
      masterMuted: this.isMasterMuted,
      musicVolume: this.musicVolume,
      musicMuted: this.isMusicMuted,
      sfxVolume: this.sfxVolume,
      sfxMuted: this.isSfxMuted,
    };
  }

  public setMasterMuted(muted: boolean) {
    this.isMasterMuted = muted;
    this.init();
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 1.0, this.ctx.currentTime, 0.015);
    }
    this.applyMusicVolume();
    this.notify();
  }

  public toggleMute(): boolean {
    this.setMasterMuted(!this.isMasterMuted);
    return this.isMasterMuted;
  }

  public setMusicVolume(val: number) {
    this.musicVolume = Math.max(0, Math.min(1, val));
    this.init();
    this.applyMusicVolume();
    this.notify();
  }

  public setMusicMuted(muted: boolean) {
    this.isMusicMuted = muted;
    this.init();
    this.applyMusicVolume();
    this.notify();
  }

  public setSfxVolume(val: number) {
    this.sfxVolume = Math.max(0, Math.min(1, val));
    this.init();
    if (this.sfxGain && this.ctx && !this.isSfxMuted) {
      this.sfxGain.gain.setTargetAtTime(this.sfxVolume, this.ctx.currentTime, 0.015);
    }
    this.notify();
  }

  public setSfxMuted(muted: boolean) {
    this.isSfxMuted = muted;
    this.init();
    if (this.sfxGain && this.ctx) {
      this.sfxGain.gain.setTargetAtTime(muted ? 0 : this.sfxVolume, this.ctx.currentTime, 0.015);
    }
    this.notify();
  }

  // ----------------------------------------------------
  // Bundled Studio Background Music + Dynamic Ducking
  // ----------------------------------------------------
  private applyMusicVolume() {
    const effective = Math.max(0, Math.min(1, this.musicVolume * this.musicDuckMultiplier));
    if (this.musicGain && this.ctx) {
      this.musicGain.gain.setTargetAtTime(
        this.isMusicMuted || this.isMasterMuted ? 0 : effective,
        this.ctx.currentTime,
        0.02
      );
    }
    if (this.bgMusic) {
      this.bgMusic.muted = this.isMasterMuted || this.isMusicMuted;
      this.bgMusic.volume = effective;
    }
  }

  private cancelDuckAnimation() {
    if (this.duckRafId !== null && typeof window !== 'undefined') {
      window.cancelAnimationFrame(this.duckRafId);
      this.duckRafId = null;
    }
    if (this.duckHoldTimer !== null) {
      clearTimeout(this.duckHoldTimer);
      this.duckHoldTimer = null;
    }
  }

  /**
   * Smoothly dips background music so orchestral wins, bells, and risers breathe,
   * then glides seamlessly back to full user-set musicVolume.
   */
  public duckMusic(duckFactor: number = 0.65, holdMs: number = 900, releaseMs: number = 700) {
    if (typeof window === 'undefined') return;
    if (!this.bgMusic || this.bgMusic.paused) return;

    const clampedTarget = Math.max(0.2, Math.min(1.0, duckFactor));
    this.cancelDuckAnimation();

    const startVal = this.musicDuckMultiplier;
    const attackTarget = Math.min(startVal, clampedTarget);
    const attackMs = 110;
    const startTime = performance.now();

    const animateRamp = (
      from: number,
      to: number,
      durationMs: number,
      onComplete?: () => void
    ) => {
      const rampStart = performance.now();
      const step = (now: number) => {
        const progress = durationMs <= 0 ? 1 : Math.min(1, (now - rampStart) / durationMs);
        // Smooth ease-out curve
        const eased = 1 - Math.pow(1 - progress, 2.2);
        this.musicDuckMultiplier = from + (to - from) * eased;
        this.applyMusicVolume();

        if (progress < 1) {
          this.duckRafId = window.requestAnimationFrame(step);
        } else {
          this.duckRafId = null;
          onComplete?.();
        }
      };
      this.duckRafId = window.requestAnimationFrame(step);
    };

    const elapsedSinceStart = performance.now() - startTime;
    const remainingAttack = Math.max(16, attackMs - elapsedSinceStart);
    animateRamp(startVal, attackTarget, remainingAttack, () => {
      this.duckHoldTimer = setTimeout(() => {
        this.duckHoldTimer = null;
        animateRamp(this.musicDuckMultiplier, 1.0, releaseMs);
      }, Math.max(0, holdMs));
    });
  }

  private ensureMusicElement() {
    if (typeof window === 'undefined') return null;
    if (!this.bgMusic) {
      this.bgMusic = new Audio(
        new URL('assets/ebunny-pirate-jolly-roger-loop-369969.mp3', document.baseURI).toString()
      );
      this.bgMusic.loop = true;
      this.bgMusic.preload = 'auto';
      this.bgMusic.volume = Math.max(0, Math.min(1, this.musicVolume * this.musicDuckMultiplier));
      this.bgMusic.muted = this.isMasterMuted || this.isMusicMuted;
    }
    return this.bgMusic;
  }

  public preloadMusic(): Promise<void> {
    const audio = this.ensureMusicElement();
    if (!audio || audio.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) return Promise.resolve();
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        audio.removeEventListener('loadeddata', finish);
        audio.removeEventListener('canplaythrough', finish);
        audio.removeEventListener('error', finish);
        clearTimeout(timeout);
        resolve();
      };
      const timeout = setTimeout(finish, 10_000);
      audio.addEventListener('loadeddata', finish, { once: true });
      audio.addEventListener('canplaythrough', finish, { once: true });
      audio.addEventListener('error', finish, { once: true });
      audio.load();
    });
  }

  public startMusic() {
    if (typeof window === 'undefined') return;
    const audio = this.ensureMusicElement();
    if (!audio) return;
    this.applyMusicVolume();
    this.isMusicPlaying = true;
    if (audio.paused) {
      audio.play().catch(() => {
        // Autoplay may be blocked until the first user gesture.
      });
    }
  }

  public stopMusic() {
    this.isMusicPlaying = false;
    this.cancelDuckAnimation();
    this.musicDuckMultiplier = 1.0;
    this.bgMusic?.pause();
    this.applyMusicVolume();
  }

  // ----------------------------------------------------
  // Acoustic & Foley DSP Primitives
  // ----------------------------------------------------
  private canPlaySfx(): boolean {
    if (this.isMasterMuted || this.isSfxMuted) return false;
    this.init();
    if (this.ctx?.state === 'suspended') {
      void this.ctx.resume();
    }
    return Boolean(this.ctx && this.sfxDryGain && this.sfxReverbSend);
  }

  private clampFreq(freq: number): number {
    const maxHz = this.ctx ? this.ctx.sampleRate * 0.45 : 20000;
    return Math.max(20, Math.min(maxHz, freq));
  }

  private connectVoice(node: AudioNode, opts?: VoiceRoutingOptions) {
    const ctx = this.ctx!;
    const pan = opts?.pan ?? 0;
    const reverb = opts?.reverb ?? 0.25;

    let out: AudioNode = node;
    if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), ctx.currentTime);
      node.connect(panner);
      out = panner;
    }

    out.connect(this.sfxDryGain!);

    if (reverb > 0.001 && this.sfxReverbSend) {
      const send = ctx.createGain();
      send.gain.setValueAtTime(Math.min(1.4, reverb), ctx.currentTime);
      out.connect(send);
      send.connect(this.sfxReverbSend);
    }
  }

  private filteredNoise(at: number, opts: FilteredNoiseOptions) {
    const ctx = this.ctx!;
    const buffer = this.getNoiseBuffer(opts.color ?? 'pink');
    if (!buffer) return;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = opts.type ?? 'bandpass';
    filter.frequency.setValueAtTime(this.clampFreq(opts.freq), at);
    if (opts.sweepTo !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(
        this.clampFreq(opts.sweepTo),
        at + Math.max(0.01, opts.decay)
      );
    }
    filter.Q.setValueAtTime(opts.q ?? 1.2, at);

    const attack = Math.max(0.002, opts.attack ?? 0.004);
    const decay = Math.max(0.012, opts.decay);
    const peakGain = Math.max(0.0002, opts.gain);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(peakGain, at + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);

    src.connect(filter);
    filter.connect(env);
    this.connectVoice(env, opts);

    const offset = Math.random() * Math.max(0.1, buffer.duration - 0.1);
    src.start(at, offset);
    src.stop(at + attack + decay + 0.03);
  }

  private acousticTone(at: number, freq: number, opts: AcousticToneOptions) {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = opts.type ?? 'sine';
    osc.frequency.setValueAtTime(this.clampFreq(freq), at);
    if (opts.detuneCents) {
      osc.detune.setValueAtTime(opts.detuneCents, at);
    }
    const attack = Math.max(0.002, opts.attack ?? 0.005);
    const decay = Math.max(0.015, opts.decay);

    if (opts.slideTo !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        this.clampFreq(opts.slideTo),
        at + (opts.slideTime ?? decay)
      );
    }

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, opts.gain), at + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);

    if (opts.lpFreq !== undefined) {
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(this.clampFreq(opts.lpFreq), at);
      if (opts.lpEndFreq !== undefined) {
        lp.frequency.exponentialRampToValueAtTime(
          this.clampFreq(opts.lpEndFreq),
          at + attack + decay
        );
      }
      lp.Q.setValueAtTime(0.7, at);
      osc.connect(lp);
      lp.connect(env);
    } else {
      osc.connect(env);
    }

    this.connectVoice(env, opts);
    osc.start(at);
    osc.stop(at + attack + decay + 0.03);
  }

  /**
   * Authentic bronze ship's bell using real inharmonic modal ratios (1.0, 2.0, 2.756, 3.92)
   * plus a subtle bronze clapper strike transient.
   */
  private bronzeBell(
    at: number,
    fundamental: number,
    opts: { gain?: number; decay?: number; pan?: number; reverb?: number } = {}
  ) {
    const gain = opts.gain ?? 0.22;
    const decay = opts.decay ?? 1.15;
    const pan = opts.pan ?? 0;
    const reverb = opts.reverb ?? 0.85;

    const partials: Array<{ ratio: number; amp: number; decayMult: number }> = [
      { ratio: 1.0, amp: 1.0, decayMult: 1.0 },
      { ratio: 2.0, amp: 0.52, decayMult: 0.72 },
      { ratio: 2.756, amp: 0.26, decayMult: 0.46 },
      { ratio: 3.92, amp: 0.13, decayMult: 0.28 },
    ];

    partials.forEach((p, idx) => {
      this.acousticTone(at, fundamental * p.ratio, {
        type: 'sine',
        gain: gain * p.amp,
        attack: 0.004,
        decay: decay * p.decayMult,
        detuneCents: idx % 2 === 0 ? -1.5 : 1.5,
        pan,
        reverb,
      });
    });

    // Bronze clapper strike transient
    this.filteredNoise(at, {
      color: 'pink',
      type: 'bandpass',
      freq: Math.min(7200, fundamental * 3.4),
      q: 3.8,
      gain: gain * 0.38,
      attack: 0.002,
      decay: 0.018,
      pan,
      reverb: reverb * 0.7,
    });
  }

  /**
   * Physically-modeled struck gold doubloon with realistic metallic inharmonic partials
   * (1.0, 1.586, 2.14, 2.89) and crisp 3ms metallic strike transient.
   */
  private goldDoubloon(
    at: number,
    baseFreq: number,
    opts: { gain?: number; decay?: number; pan?: number; reverb?: number } = {}
  ) {
    const gain = opts.gain ?? 0.11;
    const decay = opts.decay ?? 0.18;
    const pan = opts.pan ?? (Math.random() - 0.5) * 0.65;
    const reverb = opts.reverb ?? 0.42;

    const partials: Array<{ ratio: number; amp: number; decayMult: number }> = [
      { ratio: 1.0, amp: 1.0, decayMult: 1.0 },
      { ratio: 1.586, amp: 0.52, decayMult: 0.72 },
      { ratio: 2.14, amp: 0.28, decayMult: 0.5 },
      { ratio: 2.89, amp: 0.14, decayMult: 0.32 },
    ];

    for (const p of partials) {
      const f = baseFreq * p.ratio;
      if (f > 14500) continue;
      this.acousticTone(at, f, {
        type: 'sine',
        gain: gain * p.amp,
        attack: 0.002,
        decay: decay * p.decayMult,
        pan,
        reverb,
      });
    }

    // Crisp 3ms gold-on-gold strike transient
    this.filteredNoise(at, {
      color: 'pink',
      type: 'bandpass',
      freq: 6200,
      q: 2.8,
      gain: gain * 0.55,
      attack: 0.0015,
      decay: 0.006,
      pan,
      reverb: reverb * 0.6,
    });
  }

  /**
   * Warm plucked pirate harp / celesta voice with dynamic low-pass string damping.
   */
  private pluckedHarp(
    at: number,
    freq: number,
    opts: { gain?: number; decay?: number; pan?: number; reverb?: number; bright?: number } = {}
  ) {
    const gain = opts.gain ?? 0.14;
    const decay = opts.decay ?? 0.55;
    const pan = opts.pan ?? 0;
    const reverb = opts.reverb ?? 0.65;
    const bright = opts.bright ?? 4.8;

    // Warm string body (triangle filtered with dynamic damping)
    this.acousticTone(at, freq, {
      type: 'triangle',
      gain,
      attack: 0.004,
      decay,
      lpFreq: Math.min(7800, freq * bright),
      lpEndFreq: Math.max(400, freq * 1.6),
      pan,
      reverb,
    });

    // Delicate octave shimmer
    this.acousticTone(at, freq * 2, {
      type: 'sine',
      gain: gain * 0.28,
      attack: 0.003,
      decay: decay * 0.55,
      pan,
      reverb,
    });

    // Soft pluck transient
    this.filteredNoise(at, {
      color: 'pink',
      type: 'bandpass',
      freq: Math.min(5400, freq * 2.5),
      q: 2.2,
      gain: gain * 0.16,
      attack: 0.002,
      decay: 0.012,
      pan,
      reverb: reverb * 0.5,
    });
  }

  /**
   * Warm orchestral French horn / brass voice: detuned low-passed sawtooth + triangle blend
   * with a smooth breath-driven filter bloom (never raw or buzzy).
   */
  private warmBrass(
    at: number,
    freq: number,
    opts: { gain?: number; attack?: number; decay?: number; pan?: number; reverb?: number } = {}
  ) {
    const ctx = this.ctx!;
    const gain = opts.gain ?? 0.11;
    const attack = opts.attack ?? 0.065;
    const decay = opts.decay ?? 0.65;
    const pan = opts.pan ?? 0;
    const reverb = opts.reverb ?? 0.72;

    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    const body = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscB.type = 'sawtooth';
    body.type = 'triangle';

    oscA.frequency.setValueAtTime(this.clampFreq(freq), at);
    oscB.frequency.setValueAtTime(this.clampFreq(freq), at);
    body.frequency.setValueAtTime(this.clampFreq(freq), at);
    oscA.detune.setValueAtTime(-4.5, at);
    oscB.detune.setValueAtTime(4.5, at);

    const sawMix = ctx.createGain();
    sawMix.gain.setValueAtTime(0.45, at);
    const bodyMix = ctx.createGain();
    bodyMix.gain.setValueAtTime(0.65, at);

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.setValueAtTime(0.85, at);
    const startCut = this.clampFreq(Math.max(260, freq * 1.25));
    const peakCut = this.clampFreq(Math.min(2200, freq * 4.2));
    const endCut = this.clampFreq(Math.max(320, freq * 1.7));
    lp.frequency.setValueAtTime(startCut, at);
    lp.frequency.exponentialRampToValueAtTime(peakCut, at + attack * 1.2);
    lp.frequency.exponentialRampToValueAtTime(endCut, at + attack + decay);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, at);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), at + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);

    oscA.connect(sawMix);
    oscB.connect(sawMix);
    body.connect(bodyMix);
    sawMix.connect(lp);
    bodyMix.connect(lp);
    lp.connect(env);
    this.connectVoice(env, { pan, reverb });

    const stopAt = at + attack + decay + 0.04;
    oscA.start(at);
    oscB.start(at);
    body.start(at);
    oscA.stop(stopAt);
    oscB.stop(stopAt);
    body.stop(stopAt);
  }

  // ----------------------------------------------------
  // Public Sound Effects API (100% Backwards Compatible)
  // ----------------------------------------------------

  /** Crisp weighted mahogany-and-brass mechanical detent click. */
  public playSpinClick(pitchFactor: number = 1.0) {
    if (!this.canPlaySfx()) return;
    const now = this.ctx!.currentTime;
    const p = Math.max(0.6, Math.min(1.6, pitchFactor));
    try {
      // Short band-passed oak click
      this.filteredNoise(now, {
        color: 'pink',
        type: 'bandpass',
        freq: 1450 * p,
        q: 3.2,
        gain: 0.16,
        attack: 0.002,
        decay: 0.026,
        reverb: 0.14,
      });
      // Subtle damped 320Hz wooden marimba tap
      this.acousticTone(now, 320 * p, {
        type: 'triangle',
        gain: 0.14,
        attack: 0.002,
        decay: 0.048,
        slideTo: 245 * p,
        lpFreq: 1100,
        reverb: 0.16,
      });
      // Fine brass detent settle
      this.filteredNoise(now + 0.008, {
        color: 'pink',
        type: 'bandpass',
        freq: 3100 * p,
        q: 5.0,
        gain: 0.045,
        attack: 0.002,
        decay: 0.014,
        reverb: 0.12,
      });
    } catch {
      // Ignore transient Web Audio scheduling errors
    }
  }

  /** Smooth ship's helm release + gentle stereo wooden-brass pawl ticks while reels spin. */
  public startReelSpin(isTurbo: boolean = false) {
    this.stopReelLoop();
    if (!this.canPlaySfx()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;

    try {
      // Oiled teak creak
      this.filteredNoise(now, {
        color: 'pink',
        type: 'bandpass',
        freq: 680,
        sweepTo: 310,
        q: 4.5,
        gain: 0.11,
        attack: 0.008,
        decay: 0.12,
        pan: -0.15,
        reverb: 0.22,
      });
      // Weighted mahogany helm weight
      this.acousticTone(now + 0.01, 152, {
        type: 'sine',
        gain: 0.15,
        attack: 0.005,
        decay: 0.12,
        slideTo: 68,
        reverb: 0.18,
      });
      // Muted brass latch click
      this.filteredNoise(now + 0.055, {
        color: 'pink',
        type: 'bandpass',
        freq: 2450,
        q: 3.8,
        gain: 0.13,
        attack: 0.002,
        decay: 0.03,
        pan: 0.12,
        reverb: 0.18,
      });

      // Gentle low filtered ocean-wood spin rush (brown noise, zero sawtooth buzz)
      const brown = this.getNoiseBuffer('brown');
      if (brown) {
        const src = ctx.createBufferSource();
        src.buffer = brown;
        src.loop = true;

        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(260, now);
        lp.frequency.exponentialRampToValueAtTime(isTurbo ? 520 : 410, now + 0.22);
        lp.Q.setValueAtTime(0.8, now);

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.058, now + 0.16);

        src.connect(lp);
        lp.connect(gain);
        this.connectVoice(gain, { reverb: 0.22 });

        src.start(now, Math.random() * 1.5);
        this.reelRush = { source: src, gain };
      }
    } catch {
      // Ignore scheduling errors
    }

    this.reelsSpinning = 5;
    let tick = 0;
    const interval = isTurbo ? 46 : 62;

    this.reelLoopTimer = setInterval(() => {
      if (!this.ctx || !this.sfxDryGain || this.isMasterMuted || this.isSfxMuted) return;
      if (this.reelsSpinning <= 0) {
        this.stopReelLoop();
        return;
      }
      const at = this.ctx.currentTime + 0.006;
      const density = this.reelsSpinning / 5;
      tick++;

      // Gently sweep wooden-brass pawl ticks across the stereo field
      const pan = Math.sin(tick * 0.65) * 0.42;

      try {
        // Soft wooden-brass pawl tick
        this.filteredNoise(at, {
          color: 'pink',
          type: 'bandpass',
          freq: 1750 + (tick % 3) * 240 + Math.random() * 140,
          q: 3.8,
          gain: 0.024 + density * 0.042,
          attack: 0.002,
          decay: 0.02,
          pan,
          reverb: 0.14,
        });

        // Subtle alternating oak body tap
        if (tick % 2 === 0) {
          this.acousticTone(at, 380 + (tick % 4) * 28, {
            type: 'triangle',
            gain: 0.014 + density * 0.022,
            attack: 0.002,
            decay: 0.024,
            slideTo: 240,
            lpFreq: 900,
            pan: -pan * 0.6,
            reverb: 0.1,
          });
        }
      } catch {
        // Ignore transient timer tick errors
      }
    }, interval);
  }

  public stopReelLoop() {
    if (this.reelLoopTimer) {
      clearInterval(this.reelLoopTimer);
      this.reelLoopTimer = null;
    }
    this.reelsSpinning = 0;

    if (this.reelRush && this.ctx) {
      const { source, gain } = this.reelRush;
      const now = this.ctx.currentTime;
      try {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(Math.max(0.0001, gain.gain.value), now);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
        source.stop(now + 0.13);
      } catch {
        // Ignore if already stopped
      }
    }
    this.reelRush = null;
  }

  /** Stereo-panned heavy oak-cabinet mechanical reel lock across the 5 reels. */
  public playReelStop(reelIndex: number = 0) {
    if (this.reelsSpinning > 0) {
      this.reelsSpinning -= 1;
      if (this.reelsSpinning <= 0 || reelIndex >= 4) {
        this.stopReelLoop();
      }
    }
    if (!this.canPlaySfx()) return;
    const now = this.ctx!.currentTime;
    const clampedIdx = Math.max(0, Math.min(4, reelIndex));
    const pan = (clampedIdx - 2) * 0.26;

    try {
      // Damped low mahogany cabinet resonance
      this.acousticTone(now, 102 + clampedIdx * 7, {
        type: 'sine',
        gain: 0.34,
        attack: 0.003,
        decay: 0.15,
        slideTo: 44,
        pan,
        reverb: 0.18,
      });
      // Subtle oak resonance overtone
      this.acousticTone(now, 210 + clampedIdx * 16, {
        type: 'triangle',
        gain: 0.11,
        attack: 0.003,
        decay: 0.065,
        slideTo: 115,
        lpFreq: 900,
        pan,
        reverb: 0.16,
      });
      // Band-passed oak woodblock knock
      this.filteredNoise(now, {
        color: 'pink',
        type: 'bandpass',
        freq: 720 + clampedIdx * 75,
        sweepTo: 420 + clampedIdx * 35,
        q: 2.6,
        gain: 0.23,
        attack: 0.002,
        decay: 0.055,
        pan,
        reverb: 0.2,
      });
      // Subtle fine brass detent settle
      this.filteredNoise(now + 0.026, {
        color: 'pink',
        type: 'bandpass',
        freq: 2600,
        q: 5.5,
        gain: 0.055,
        attack: 0.002,
        decay: 0.024,
        pan,
        reverb: 0.18,
      });
    } catch {
      // Ignore scheduling errors
    }
  }

  /** Authentic Ship's Brass Bell + Dark Pirate Horn Swell in D Dorian/Minor. */
  public playScatterLand(scatterNumber: number = 1) {
    if (!this.canPlaySfx()) return;
    const now = this.ctx!.currentTime;
    const scale = [293.66, 440.0, 587.33, 698.46, 880.0, 1174.66]; // D4, A4, D5, F5, A5, D6
    const idx = Math.max(0, Math.min(scatterNumber - 1, scale.length - 1));
    const freq = scale[idx];
    const pan = (idx - 2) * 0.14;

    try {
      // Ship's bronze bell with real inharmonic modal ratios
      this.bronzeBell(now, freq, {
        gain: 0.21,
        decay: 1.05 + idx * 0.08,
        pan,
        reverb: 0.88,
      });

      // Dark pirate horn fifth swell underneath (D3 + A3)
      this.warmBrass(now + 0.02, 146.83, {
        gain: 0.095,
        attack: 0.08,
        decay: 0.52,
        pan: -0.2,
        reverb: 0.78,
      });
      this.warmBrass(now + 0.04, 220.0, {
        gain: 0.07,
        attack: 0.09,
        decay: 0.48,
        pan: 0.2,
        reverb: 0.78,
      });

      // Subtle deep hull boom underneath
      this.acousticTone(now, 73.42, {
        type: 'sine',
        gain: 0.25,
        attack: 0.006,
        decay: 0.34,
        slideTo: 40,
        reverb: 0.45,
      });
    } catch {
      // Ignore scheduling errors
    }
  }

  /** Cinematic taiko / ship-hull double-thump heartbeat ("lub-dub"). */
  public playTeaseHeartbeat() {
    if (!this.canPlaySfx()) return;
    const now = this.ctx!.currentTime;

    try {
      // "Lub" (primary deep hull thump)
      this.acousticTone(now, 62, {
        type: 'sine',
        gain: 0.38,
        attack: 0.008,
        decay: 0.19,
        slideTo: 36,
        reverb: 0.38,
      });
      this.filteredNoise(now, {
        color: 'pink',
        type: 'lowpass',
        freq: 240,
        sweepTo: 90,
        q: 1.1,
        gain: 0.16,
        attack: 0.006,
        decay: 0.075,
        reverb: 0.35,
      });

      // "Dub" (softer rebound at +140ms)
      const dubAt = now + 0.14;
      this.acousticTone(dubAt, 54, {
        type: 'sine',
        gain: 0.27,
        attack: 0.008,
        decay: 0.17,
        slideTo: 32,
        reverb: 0.38,
      });
      this.filteredNoise(dubAt, {
        color: 'pink',
        type: 'lowpass',
        freq: 195,
        sweepTo: 80,
        q: 1.0,
        gain: 0.11,
        attack: 0.006,
        decay: 0.065,
        reverb: 0.35,
      });
    } catch {
      // Ignore scheduling errors
    }
  }

  /** Cinematic orchestral string/brass tension swell + rolling sea-wind (zero siren). */
  public playTeaseRiser(durationSec: number = 2.0) {
    if (!this.canPlaySfx()) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const dur = Math.max(0.4, Math.min(6.0, durationSec));

    // Gently duck music so the tension swell sits center stage
    this.duckMusic(0.68, Math.round(dur * 850), 650);

    try {
      // Shared filter bus for warm orchestral fifth/minor tension chord
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.setValueAtTime(1.15, now);
      filter.frequency.setValueAtTime(220, now);
      filter.frequency.exponentialRampToValueAtTime(1850, now + dur * 0.88);
      filter.frequency.exponentialRampToValueAtTime(620, now + dur);

      const chordGain = ctx.createGain();
      chordGain.gain.setValueAtTime(0.0001, now);
      chordGain.gain.linearRampToValueAtTime(0.16, now + dur * 0.82);
      chordGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

      filter.connect(chordGain);
      this.connectVoice(chordGain, { reverb: 0.85 });

      // D3, A3, D4, F4 warm detuned string/brass ensemble
      const chord = [146.83, 220.0, 293.66, 349.23];
      chord.forEach((freq, idx) => {
        [-5, 5].forEach((detune) => {
          const osc = ctx.createOscillator();
          osc.type = idx < 2 ? 'sawtooth' : 'triangle';
          osc.frequency.setValueAtTime(freq, now);
          // Subtle musical micro-lift (1.5% pitch warmth) rather than a siren sweep
          osc.frequency.linearRampToValueAtTime(freq * 1.012, now + dur);
          osc.detune.setValueAtTime(detune, now);

          const voiceGain = ctx.createGain();
          voiceGain.gain.setValueAtTime(idx < 2 ? 0.19 : 0.14, now);

          osc.connect(voiceGain);
          voiceGain.connect(filter);
          osc.start(now);
          osc.stop(now + dur + 0.05);
        });
      });

      // Grounding sub pedal (D2)
      this.acousticTone(now, 73.42, {
        type: 'sine',
        gain: 0.15,
        attack: dur * 0.55,
        decay: dur * 0.45,
        reverb: 0.4,
      });

      // Rolling brown-noise ocean storm wind swell
      this.filteredNoise(now, {
        color: 'brown',
        type: 'bandpass',
        freq: 170,
        sweepTo: 740,
        q: 1.05,
        gain: 0.17,
        attack: dur * 0.72,
        decay: dur * 0.28,
        reverb: 0.75,
      });
    } catch {
      // Ignore scheduling errors
    }
  }

  /** Majestic Harbor Brass Bell Toll + Heroic Horn Fifth Chord + Shimmering Harp Glissando. */
  public playGrandScatterBell(scatterCount: number = 3) {
    if (!this.canPlaySfx()) return;
    const now = this.ctx!.currentTime;
    const count = Math.max(3, Math.min(6, scatterCount));

    // Duck music generously for the grand trigger
    this.duckMusic(0.62, 1450, 850);

    try {
      // Majestic harbor bronze bell toll (D4 + D5 octave)
      this.bronzeBell(now, 293.66, { gain: 0.24, decay: 1.65, pan: -0.18, reverb: 0.95 });
      this.bronzeBell(now + 0.03, 587.33, { gain: 0.18, decay: 1.45, pan: 0.18, reverb: 0.95 });
      if (count >= 4) {
        this.bronzeBell(now + 0.34, 880.0, { gain: 0.15, decay: 1.35, pan: 0.0, reverb: 0.95 });
      }

      // Deep harbor cannon/hull resonance
      this.acousticTone(now, 73.42, {
        type: 'sine',
        gain: 0.3,
        attack: 0.01,
        decay: 0.7,
        slideTo: 36.71,
        reverb: 0.65,
      });

      // Heroic French Horn fifth chord (D3, A3, D4, F#4, A4)
      const hornChord = [
        { f: 146.83, pan: -0.35, g: 0.11 },
        { f: 220.0, pan: -0.18, g: 0.1 },
        { f: 293.66, pan: 0.0, g: 0.11 },
        { f: 369.99, pan: 0.2, g: 0.085 },
        { f: 440.0, pan: 0.35, g: 0.09 },
      ];
      hornChord.forEach((n, idx) => {
        this.warmBrass(now + 0.04 + idx * 0.03, n.f, {
          gain: n.g,
          attack: 0.09,
          decay: 1.05,
          pan: n.pan,
          reverb: 0.85,
        });
      });

      // Shimmering D Major harp glissando sweeping left -> right
      const harpNotes = [293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 659.25, 739.99, 880.0, 1174.66];
      const stepSec = count >= 4 ? 0.042 : 0.052;
      harpNotes.forEach((f, idx) => {
        const pan = -0.52 + (idx / (harpNotes.length - 1)) * 1.04;
        this.pluckedHarp(now + 0.12 + idx * stepSec, f, {
          gain: 0.11,
          decay: 0.72,
          pan,
          reverb: 0.82,
          bright: 5.2,
        });
      });
    } catch {
      // Ignore scheduling errors
    }
  }

  /** Physically-modeled struck gold doubloon with inharmonic metallic partials. */
  public playCoin() {
    if (!this.canPlaySfx()) return;
    const now = this.ctx!.currentTime;
    try {
      const baseFreq = 2400 + Math.random() * 1000;
      this.goldDoubloon(now, baseFreq, {
        gain: 0.115,
        decay: 0.16 + Math.random() * 0.06,
        pan: (Math.random() - 0.5) * 0.65,
        reverb: 0.42,
      });
    } catch {
      // Ignore scheduling errors
    }
  }

  /** Orchestral Pirate Harp & Warm Brass Fanfare in D Major + staggered doubloon cascade. */
  public playWin(isBig: boolean = false) {
    if (!this.canPlaySfx()) return;
    const now = this.ctx!.currentTime;

    if (isBig) {
      this.duckMusic(0.62, 1550, 900);
    }

    try {
      // D Major harp/celesta voicings: D4, F#4, A4, D5, E5, F#5, A5 (+ D6 climax for big wins)
      const harpPhrase = isBig
        ? [293.66, 369.99, 440.0, 587.33, 659.25, 739.99, 880.0, 1174.66]
        : [293.66, 369.99, 440.0, 587.33];

      harpPhrase.forEach((freq, idx) => {
        const pan = -0.38 + (idx / Math.max(1, harpPhrase.length - 1)) * 0.76;
        this.pluckedHarp(now + idx * (isBig ? 0.068 : 0.062), freq, {
          gain: isBig ? 0.145 : 0.13,
          decay: isBig ? 0.78 : 0.52,
          pan,
          reverb: 0.72,
        });
      });

      // Warm French horn pad underneath
      const brassPad = isBig
        ? [
            { f: 146.83, pan: -0.32, g: 0.11 },
            { f: 220.0, pan: -0.14, g: 0.095 },
            { f: 293.66, pan: 0.0, g: 0.105 },
            { f: 369.99, pan: 0.18, g: 0.08 },
            { f: 440.0, pan: 0.34, g: 0.085 },
          ]
        : [
            { f: 146.83, pan: -0.22, g: 0.08 },
            { f: 220.0, pan: 0.0, g: 0.07 },
            { f: 293.66, pan: 0.22, g: 0.075 },
          ];

      brassPad.forEach((n, idx) => {
        this.warmBrass(now + 0.02 + idx * 0.025, n.f, {
          gain: n.g,
          attack: isBig ? 0.08 : 0.055,
          decay: isBig ? 1.15 : 0.55,
          pan: n.pan,
          reverb: 0.78,
        });
      });

      // Warm timpani hit on big wins
      if (isBig) {
        this.acousticTone(now, 73.42, {
          type: 'sine',
          gain: 0.3,
          attack: 0.008,
          decay: 0.65,
          slideTo: 48,
          reverb: 0.55,
        });
        this.filteredNoise(now, {
          color: 'brown',
          type: 'lowpass',
          freq: 260,
          sweepTo: 110,
          gain: 0.16,
          attack: 0.006,
          decay: 0.18,
          reverb: 0.5,
        });
      }

      // Realistic staggered gold doubloon cascade
      const coinCount = isBig ? 16 : 6;
      const spreadSec = isBig ? 1.05 : 0.42;
      for (let i = 0; i < coinCount; i++) {
        const at = now + 0.08 + (i / coinCount) * spreadSec + Math.random() * 0.045;
        const baseFreq = 2450 + Math.random() * 950;
        this.goldDoubloon(at, baseFreq, {
          gain: isBig ? 0.082 : 0.075,
          decay: 0.15 + Math.random() * 0.06,
          pan: (Math.random() - 0.5) * 0.78,
          reverb: 0.46,
        });
      }
    } catch {
      // Ignore scheduling errors
    }
  }

  /**
   * Clean, restrained ascending warm marimba/harp chord interval in D Major Pentatonic.
   * Coordinates with playSymbolWin via shared dedupe so ReelGrid and page never clash.
   */
  public playLineWin(lineIndex: number = 0, symId?: string) {
    if (!this.canPlaySfx()) return;
    const now = this.ctx!.currentTime;

    // Guard against duplicate back-to-back calls for the same line
    if (lineIndex === this.lastLineWinIdx && now - this.lastLineWinAt < 0.06) {
      if (symId) this.playSymbolWin(symId, lineIndex);
      return;
    }
    this.lastLineWinAt = now;
    this.lastLineWinIdx = lineIndex;

    // D Major Pentatonic scale climbing gracefully with lineIndex
    const pentatonic = [293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 659.25, 739.99, 880.0];
    const idx = Math.max(0, Math.min(lineIndex, pentatonic.length - 1));
    const root = pentatonic[idx];
    const fifth = pentatonic[Math.min(idx + 2, pentatonic.length - 1)];
    const pan = ((lineIndex % 5) - 2) * 0.16;

    try {
      // Warm rosewood marimba root
      this.acousticTone(now, root, {
        type: 'triangle',
        gain: 0.125,
        attack: 0.004,
        decay: 0.28,
        lpFreq: root * 3.2,
        lpEndFreq: root * 1.4,
        pan: pan - 0.08,
        reverb: 0.42,
      });

      // Soft harp upper interval
      this.pluckedHarp(now + 0.045, fifth, {
        gain: 0.095,
        decay: 0.36,
        pan: pan + 0.1,
        reverb: 0.55,
        bright: 4.0,
      });
    } catch {
      // Ignore scheduling errors
    }

    if (symId) {
      this.playSymbolWin(symId, lineIndex);
    }
  }

  /**
   * Studio-mixed acoustic symbol signatures routed into the stereo hall/cabin reverb bus.
   * Shared dedupe window prevents double-triggering between ReelGrid.tsx and page.tsx.
   */
  public playSymbolWin(symId: string, lineIdx: number = 0) {
    if (!this.canPlaySfx()) return;
    const now = this.ctx!.currentTime;
    const tag = `${symId}-${lineIdx}`;
    if (tag === this.lastSymbolWinTag && now - this.lastSymbolWinAt < 0.12) {
      return;
    }
    this.lastSymbolWinAt = now;
    this.lastSymbolWinTag = tag;

    const linePan = ((lineIdx % 5) - 2) * 0.16;

    try {
      switch (symId) {
        case 'H2': {
          // Dual Flintlocks: Crisp twin black-powder cracks (115ms apart) + refined metallic ring
          [0, 0.115].forEach((offset, shotIdx) => {
            const t = now + offset;
            const shotPan = shotIdx === 0 ? -0.24 : 0.24;
            // Flint hammer snap
            this.filteredNoise(t, {
              color: 'pink',
              type: 'bandpass',
              freq: 3200,
              q: 4.2,
              gain: 0.14,
              attack: 0.002,
              decay: 0.02,
              pan: shotPan,
              reverb: 0.28,
            });
            // Warm brown-noise black-powder punch
            this.filteredNoise(t + 0.005, {
              color: 'brown',
              type: 'lowpass',
              freq: 680 - shotIdx * 60,
              sweepTo: 115,
              q: 0.9,
              gain: 0.34,
              attack: 0.003,
              decay: 0.18,
              pan: shotPan,
              reverb: 0.52,
            });
            // Crisp pink-noise flintlock crack
            this.filteredNoise(t + 0.004, {
              color: 'pink',
              type: 'bandpass',
              freq: 2150,
              sweepTo: 650,
              q: 1.5,
              gain: 0.22,
              attack: 0.002,
              decay: 0.068,
              pan: shotPan,
              reverb: 0.45,
            });
            // Warm chest-thump body
            this.acousticTone(t + 0.004, 138 - shotIdx * 12, {
              type: 'sine',
              gain: 0.24,
              attack: 0.003,
              decay: 0.13,
              slideTo: 44,
              pan: shotPan,
              reverb: 0.3,
            });
          });

          // Refined metallic breech/barrel ring
          this.acousticTone(now + 0.22, 1760, {
            type: 'sine',
            gain: 0.085,
            attack: 0.003,
            decay: 0.34,
            pan: 0.12,
            reverb: 0.72,
          });
          this.acousticTone(now + 0.22, 2790, {
            type: 'sine',
            gain: 0.045,
            attack: 0.003,
            decay: 0.24,
            pan: -0.1,
            reverb: 0.72,
          });
          break;
        }

        case 'WILD': {
          // Skull & Cutlasses: Silky damascus-steel draw + harmonic steel shimmer + deep taiko pulse
          this.filteredNoise(now, {
            color: 'pink',
            type: 'bandpass',
            freq: 3600,
            sweepTo: 920,
            q: 1.8,
            gain: 0.22,
            attack: 0.006,
            decay: 0.22,
            pan: -0.2,
            reverb: 0.68,
          });
          // Harmonic damascus steel shimmer partials
          [
            { f: 1480, g: 0.11, d: 0.52, p: -0.18 },
            { f: 2349, g: 0.085, d: 0.45, p: 0.18 },
            { f: 3520, g: 0.05, d: 0.34, p: 0.05 },
          ].forEach((partial) => {
            this.acousticTone(now + 0.025, partial.f, {
              type: 'sine',
              gain: partial.g,
              attack: 0.004,
              decay: partial.d,
              pan: partial.p,
              reverb: 0.82,
            });
          });
          // Deep taiko bass pulse
          this.acousticTone(now + 0.02, 73.42, {
            type: 'sine',
            gain: 0.34,
            attack: 0.006,
            decay: 0.34,
            slideTo: 38,
            reverb: 0.44,
          });
          this.filteredNoise(now + 0.02, {
            color: 'pink',
            type: 'lowpass',
            freq: 260,
            sweepTo: 95,
            gain: 0.14,
            attack: 0.005,
            decay: 0.08,
            reverb: 0.38,
          });
          break;
        }

        case 'H1': {
          // Captain Sea Raider: Warm orchestral French horn fifth chord (D4 + A4 + D5) + steel gleam
          const hornNotes = [
            { f: 293.66, pan: -0.22, g: 0.105 },
            { f: 440.0, pan: 0.0, g: 0.095 },
            { f: 587.33, pan: 0.22, g: 0.085 },
          ];
          hornNotes.forEach((n, idx) => {
            this.warmBrass(now + idx * 0.028, n.f, {
              gain: n.g,
              attack: 0.055,
              decay: 0.54,
              pan: n.pan,
              reverb: 0.78,
            });
          });
          // Subtle gleaming steel chime
          this.acousticTone(now + 0.12, 1760, {
            type: 'sine',
            gain: 0.075,
            attack: 0.004,
            decay: 0.42,
            pan: 0.18,
            reverb: 0.82,
          });
          this.acousticTone(now + 0.135, 2637, {
            type: 'sine',
            gain: 0.045,
            attack: 0.004,
            decay: 0.32,
            pan: -0.14,
            reverb: 0.82,
          });
          break;
        }

        case 'H3': {
          // Treasure Chest: Warm heavy oak chest-lid latch + stereo cascade of 5 gold doubloons
          this.acousticTone(now, 104, {
            type: 'sine',
            gain: 0.28,
            attack: 0.004,
            decay: 0.17,
            slideTo: 48,
            pan: linePan,
            reverb: 0.26,
          });
          this.filteredNoise(now, {
            color: 'pink',
            type: 'bandpass',
            freq: 640,
            sweepTo: 290,
            q: 2.2,
            gain: 0.2,
            attack: 0.003,
            decay: 0.075,
            pan: linePan,
            reverb: 0.28,
          });
          const coinFreqs = [2480, 2690, 2940, 3160, 3360];
          coinFreqs.forEach((f, idx) => {
            const pan = -0.36 + idx * 0.18;
            this.goldDoubloon(now + 0.065 + idx * 0.046, f, {
              gain: 0.092,
              decay: 0.19,
              pan,
              reverb: 0.52,
            });
          });
          break;
        }

        case 'H4': {
          // Golden Compass: 3 delicate watchmaker brass escapement ticks + crystalline celesta fifth (A5 + E6)
          for (let i = 0; i < 3; i++) {
            const at = now + i * 0.052;
            const tickPan = -0.18 + i * 0.18;
            this.filteredNoise(at, {
              color: 'pink',
              type: 'bandpass',
              freq: 3350 + i * 240,
              q: 5.5,
              gain: 0.11,
              attack: 0.0015,
              decay: 0.015,
              pan: tickPan,
              reverb: 0.22,
            });
            this.acousticTone(at, 1850 + i * 160, {
              type: 'sine',
              gain: 0.035,
              attack: 0.0015,
              decay: 0.022,
              pan: tickPan,
              reverb: 0.24,
            });
          }
          // Crystalline celesta fifth (A5 + E6)
          this.pluckedHarp(now + 0.165, 880.0, {
            gain: 0.125,
            decay: 0.56,
            pan: -0.16,
            reverb: 0.78,
            bright: 4.5,
          });
          this.pluckedHarp(now + 0.205, 1318.51, {
            gain: 0.105,
            decay: 0.52,
            pan: 0.2,
            reverb: 0.82,
            bright: 4.5,
          });
          break;
        }

        case 'SCATTER': {
          // Ghost Galleon: Warm distant broadside cannon boom + authentic bronze ship's bell toll
          this.acousticTone(now, 84, {
            type: 'sine',
            gain: 0.34,
            attack: 0.008,
            decay: 0.48,
            slideTo: 32,
            reverb: 0.65,
          });
          this.filteredNoise(now, {
            color: 'brown',
            type: 'lowpass',
            freq: 360,
            sweepTo: 95,
            q: 0.85,
            gain: 0.28,
            attack: 0.008,
            decay: 0.38,
            reverb: 0.72,
          });
          this.bronzeBell(now + 0.06, 587.33, {
            gain: 0.19,
            decay: 1.05,
            pan: linePan,
            reverb: 0.88,
          });
          break;
        }

        default: {
          // Royals L1..L5: Delicate crystal-celesta harmonic dyad ascending cleanly by rank (10 < J < Q < K < A)
          const rankBaseMap: Record<string, number> = {
            L5: 587.33, // D5 (10)
            L4: 659.25, // E5 (J)
            L3: 739.99, // F#5 (Q)
            L2: 880.0, // A5 (K)
            L1: 1174.66, // D6 (A)
          };
          const base = rankBaseMap[symId] ?? 739.99;
          this.pluckedHarp(now, base, {
            gain: 0.105,
            decay: 0.42,
            pan: linePan - 0.1,
            reverb: 0.62,
            bright: 3.8,
          });
          this.pluckedHarp(now + 0.04, base * 1.5, {
            gain: 0.068,
            decay: 0.36,
            pan: linePan + 0.12,
            reverb: 0.68,
            bright: 3.4,
          });
          break;
        }
      }
    } catch {
      // Ignore scheduling errors
    }
  }

  /** Silky blade air-slice + shimmering multi-partial steel ring in stereo hall reverb. */
  public playSwordSlash() {
    if (!this.canPlaySfx()) return;
    const now = this.ctx!.currentTime;
    try {
      // Silky blade air-slice
      this.filteredNoise(now, {
        color: 'pink',
        type: 'bandpass',
        freq: 3800,
        sweepTo: 720,
        q: 1.6,
        gain: 0.24,
        attack: 0.008,
        decay: 0.24,
        pan: -0.18,
        reverb: 0.68,
      });
      // Warm air displacement whoosh
      this.filteredNoise(now + 0.015, {
        color: 'brown',
        type: 'lowpass',
        freq: 680,
        sweepTo: 210,
        q: 0.85,
        gain: 0.18,
        attack: 0.01,
        decay: 0.22,
        pan: 0.16,
        reverb: 0.55,
      });
      // Shimmering multi-partial steel ring
      const steelPartials = [
        { f: 1480, g: 0.09, d: 0.58, p: -0.22 },
        { f: 2349, g: 0.075, d: 0.52, p: 0.22 },
        { f: 3520, g: 0.045, d: 0.4, p: -0.1 },
        { f: 4698, g: 0.025, d: 0.3, p: 0.12 },
      ];
      steelPartials.forEach((p) => {
        this.acousticTone(now + 0.045, p.f, {
          type: 'sine',
          gain: p.g,
          attack: 0.005,
          decay: p.d,
          pan: p.p,
          reverb: 0.78,
        });
      });
    } catch {
      // Ignore scheduling errors
    }
  }

  /** Deep cinematic naval cannon boom: sub drop + black-powder blast + ocean-cavern echo. */
  public playExplosion() {
    if (!this.canPlaySfx()) return;
    const now = this.ctx!.currentTime;
    try {
      // Filtered sub drop
      this.acousticTone(now, 96, {
        type: 'sine',
        gain: 0.46,
        attack: 0.006,
        decay: 0.64,
        slideTo: 28,
        reverb: 0.55,
      });
      this.acousticTone(now, 145, {
        type: 'triangle',
        gain: 0.18,
        attack: 0.005,
        decay: 0.26,
        slideTo: 42,
        lpFreq: 340,
        reverb: 0.48,
      });

      // Warm low-passed black-powder blast
      this.filteredNoise(now, {
        color: 'brown',
        type: 'lowpass',
        freq: 520,
        sweepTo: 85,
        q: 0.9,
        gain: 0.42,
        attack: 0.005,
        decay: 0.58,
        reverb: 0.72,
      });

      // Initial muzzle crack
      this.filteredNoise(now, {
        color: 'pink',
        type: 'bandpass',
        freq: 1750,
        sweepTo: 320,
        q: 1.2,
        gain: 0.22,
        attack: 0.002,
        decay: 0.15,
        reverb: 0.58,
      });

      // Distant ocean-cavern echo tail
      this.filteredNoise(now + 0.15, {
        color: 'brown',
        type: 'lowpass',
        freq: 290,
        sweepTo: 75,
        q: 0.75,
        gain: 0.2,
        attack: 0.04,
        decay: 0.72,
        pan: 0.22,
        reverb: 0.95,
      });
    } catch {
      // Ignore scheduling errors
    }
  }
}

export const soundManager = typeof window !== 'undefined' ? new SoundManager() : ({} as SoundManager);
