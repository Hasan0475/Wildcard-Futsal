import type { MatchEvent } from '../sim/types.ts';

/**
 * Zero-asset procedural Web Audio API sound effects engine.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private noiseBuffer: AudioBuffer | null = null;
  private quakeOsc: OscillatorNode | null = null;
  private quakeSubOsc: OscillatorNode | null = null;
  private quakeLfo: OscillatorNode | null = null;
  private quakeNoise: AudioBufferSourceNode | null = null;
  private quakeGain: GainNode | null = null;
  private quakeJoltTimer: number | null = null;
  private quakeActive = false;
  private rainNoiseMain: AudioBufferSourceNode | null = null;
  private rainNoisePatter: AudioBufferSourceNode | null = null;
  private rainGain: GainNode | null = null;
  private rainActive = false;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.setEarthquakeActive(false);
      this.setRainActive(false);
    }
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.muted) {
      this.setEarthquakeActive(false);
      this.setRainActive(false);
    }
    return this.muted;
  }

  /** Heavy layered rainfall ambience blended into the stadium music during Acid Rain. */
  public setRainActive(active: boolean): void {
    const want = active && !this.muted;
    if (want === this.rainActive) return;
    this.rainActive = want;

    if (!want) {
      if (this.rainGain && this.ctx) {
        const now = this.ctx.currentTime;
        this.rainGain.gain.cancelScheduledValues(now);
        this.rainGain.gain.setTargetAtTime(0.0001, now, 0.14);
      }
      const oldMain = this.rainNoiseMain;
      const oldPatter = this.rainNoisePatter;
      this.rainNoiseMain = null;
      this.rainNoisePatter = null;
      this.rainGain = null;
      window.setTimeout(() => {
        try {
          oldMain?.stop();
          oldPatter?.stop();
        } catch {
          // already stopped
        }
      }, 360);
      return;
    }

    if (!this.ctx || this.ctx.state !== 'running' || !this.noiseBuffer) {
      this.rainActive = false;
      return;
    }
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.001, now);
    master.gain.linearRampToValueAtTime(0.32, now + 0.45);
    master.connect(ctx.destination);

    // Layer 1: Dense mid-low downpour rush
    const mainSrc = ctx.createBufferSource();
    mainSrc.buffer = this.noiseBuffer;
    mainSrc.loop = true;
    const mainFilter = ctx.createBiquadFilter();
    mainFilter.type = 'bandpass';
    mainFilter.frequency.setValueAtTime(920, now);
    mainFilter.Q.setValueAtTime(0.55, now);
    mainSrc.connect(mainFilter);
    mainFilter.connect(master);
    mainSrc.start(now);

    // Layer 2: Crisp high-frequency heavy raindrop hiss/patter
    const patterSrc = ctx.createBufferSource();
    patterSrc.buffer = this.noiseBuffer;
    patterSrc.loop = true;
    const patterFilter = ctx.createBiquadFilter();
    patterFilter.type = 'highpass';
    patterFilter.frequency.setValueAtTime(3200, now);
    const patterGain = ctx.createGain();
    patterGain.gain.setValueAtTime(0.55, now);
    patterSrc.connect(patterFilter);
    patterFilter.connect(patterGain);
    patterGain.connect(master);
    patterSrc.start(now);

    this.rainNoiseMain = mainSrc;
    this.rainNoisePatter = patterSrc;
    this.rainGain = master;
  }

  /** Aggressive multi-layer seismic rumble + rock cracks during Earthquake weather. */
  public setEarthquakeActive(active: boolean): void {
    const want = active && !this.muted;
    if (want === this.quakeActive) return;
    this.quakeActive = want;

    if (!want) {
      if (this.quakeJoltTimer !== null) {
        clearInterval(this.quakeJoltTimer);
        this.quakeJoltTimer = null;
      }
      if (this.quakeGain && this.ctx) {
        const now = this.ctx.currentTime;
        this.quakeGain.gain.cancelScheduledValues(now);
        this.quakeGain.gain.setTargetAtTime(0.0001, now, 0.08);
      }
      const oldOsc = this.quakeOsc;
      const oldSub = this.quakeSubOsc;
      const oldLfo = this.quakeLfo;
      const oldNoise = this.quakeNoise;
      this.quakeOsc = null;
      this.quakeSubOsc = null;
      this.quakeLfo = null;
      this.quakeNoise = null;
      this.quakeGain = null;
      window.setTimeout(() => {
        try {
          oldOsc?.stop();
          oldSub?.stop();
          oldLfo?.stop();
          oldNoise?.stop();
        } catch {
          // already stopped
        }
      }, 280);
      return;
    }

    if (!this.ctx || this.ctx.state !== 'running') {
      this.quakeActive = false;
      return;
    }
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.001, now);
    master.gain.linearRampToValueAtTime(0.46, now + 0.25);
    master.connect(ctx.destination);

    // Layer 1: Aggressive low sawtooth growl
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(38, now);
    const oscFilter = ctx.createBiquadFilter();
    oscFilter.type = 'lowpass';
    oscFilter.frequency.setValueAtTime(145, now);
    oscFilter.Q.setValueAtTime(3.2, now);
    osc.connect(oscFilter);
    oscFilter.connect(master);
    osc.start(now);

    // Layer 2: Detuned deep sub rumble modulated by rough seismic LFO
    const sub = ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(53, now);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.7, now);
    sub.connect(subGain);
    subGain.connect(master);
    sub.start(now);

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(5.5, now);
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.setValueAtTime(18, now);
    lfo.connect(lfoDepth);
    lfoDepth.connect(osc.frequency);
    lfo.start(now);

    // Layer 3: Heavy grinding rock & debris roar
    let noiseSrc: AudioBufferSourceNode | null = null;
    if (this.noiseBuffer) {
      noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = this.noiseBuffer;
      noiseSrc.loop = true;
      const nFilter = ctx.createBiquadFilter();
      nFilter.type = 'lowpass';
      nFilter.frequency.setValueAtTime(280, now);
      nFilter.Q.setValueAtTime(2.0, now);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.9, now);
      noiseSrc.connect(nFilter);
      nFilter.connect(nGain);
      nGain.connect(master);
      noiseSrc.start(now);
    }

    // Layer 4: Periodic deep seismic cracks & aftershock thuds
    this.playSeismicCrack();
    this.quakeJoltTimer = window.setInterval(() => {
      if (this.quakeActive && !this.muted) this.playSeismicCrack();
    }, 850);

    this.quakeOsc = osc;
    this.quakeSubOsc = sub;
    this.quakeLfo = lfo;
    this.quakeNoise = noiseSrc;
    this.quakeGain = master;
  }

  private playSeismicCrack(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;

    // Deep earth-shift thump
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(92, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.34);
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.4);

    // Sharp stone-fracture crackle
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(740, now);
      filter.Q.setValueAtTime(1.5, now);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.22, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      src.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.18);
    }
  }

  public handleEvents(events: readonly MatchEvent[]): void {
    if (this.muted || events.length === 0) return;
    if (!this.ctx || this.ctx.state !== 'running') return;

    for (const ev of events) {
      const intensity = Math.max(0.15, Math.min(1, ev.intensity ?? 0.7));
      switch (ev.type) {
        case 'pass':
          this.playKick(intensity * 0.65, 195, 72);
          break;
        case 'shot':
          this.playKick(Math.max(0.55, intensity), 160, 48);
          break;
        case 'wall_hit':
          this.playWallHit(intensity);
          break;
        case 'post_hit':
          this.playPostPing(intensity);
          break;
        case 'tackle_attempt':
          this.playWhoosh(0.28);
          break;
        case 'tackle_win':
          this.playKick(0.5, 240, 95);
          break;
        case 'switch_player':
          this.playUiTick();
          break;
        case 'kickoff':
        case 'overtime_start':
          this.playWhistle(0.26);
          break;
        case 'halftime':
          this.playWhistle(0.2, 0);
          this.playWhistle(0.32, 0.28);
          break;
        case 'full_time':
          this.playWhistle(0.18, 0);
          this.playWhistle(0.18, 0.24);
          this.playWhistle(0.45, 0.5);
          break;
        case 'goal':
          this.playGoalHornAndCrowd();
          break;
        case 'wildcard_spawn':
          this.playWildcardChime();
          break;
        case 'wildcard_pickup':
          this.playWildcardPickup();
          break;
        case 'shield_push':
          this.playShieldPush();
          break;
        case 'theme_shift':
          this.playThemeShiftRumble();
          if (ev.theme === 'mystic') this.playMysticFanfare();
          break;
        case 'weather_start':
          this.playWeatherStart();
          break;
        case 'fireball_impact':
          this.playFireballImpact();
          break;
        case 'lava_burn':
          this.playLavaBurn();
          break;
        case 'ball_splash':
          this.playWaterSplash();
          break;
        case 'ball_burn':
          this.playBallBurn();
          break;
        case 'extra_ball_spawn':
          this.playWildcardChime();
          break;
        case 'tackle_foul':
          this.playWhistle(0.16);
          break;
        case 'keeper_save':
          this.playKick(Math.max(0.6, intensity), 130, 55);
          this.playWallHit(intensity * 0.8);
          break;
        case 'keeper_catch':
          this.playKick(0.5, 300, 140);
          break;
        case 'keeper_throw':
          this.playKick(0.35, 210, 90);
          break;
      }
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 1.5;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private playKick(intensity: number, startFreq: number, endFreq: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + 0.085);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.32 * intensity, now + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);

    // Subtle leather slap transient
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(950, now);
      filter.Q.setValueAtTime(1.4, now);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.16 * intensity, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);

      src.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.05);
    }
  }

  private playWallHit(intensity: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(58, now + 0.09);

    gain.gain.setValueAtTime(0.24 * intensity, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  private playPostPing(intensity: number): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;

    const freqs = [910, 1835, 2740];
    freqs.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, now);

      const amp = (0.22 / (idx + 1)) * intensity;
      gain.gain.setValueAtTime(amp, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.42 - idx * 0.08);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.45);
    });
  }

  private playWhoosh(volume: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(450, now);
    filter.frequency.exponentialRampToValueAtTime(1500, now + 0.12);
    filter.Q.setValueAtTime(1.8, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + 0.18);
  }

  private playUiTick(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(760, now);
    osc.frequency.exponentialRampToValueAtTime(1040, now + 0.045);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  private playWhistle(duration: number, delay = 0): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const start = ctx.currentTime + delay;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const gain = ctx.createGain();

    osc1.type = 'sine';
    osc2.type = 'sine';
    osc1.frequency.setValueAtTime(2860, start);
    osc2.frequency.setValueAtTime(3090, start);

    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(34, start);
    lfoGain.gain.setValueAtTime(85, start);
    lfo.connect(lfoGain);
    lfoGain.connect(osc1.frequency);

    gain.gain.setValueAtTime(0.001, start);
    gain.gain.linearRampToValueAtTime(0.11, start + 0.02);
    gain.gain.setValueAtTime(0.1, start + Math.max(0.03, duration - 0.04));
    gain.gain.exponentialRampToValueAtTime(0.001, start + duration);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(start);
    osc2.start(start);
    lfo.start(start);
    osc1.stop(start + duration + 0.02);
    osc2.stop(start + duration + 0.02);
    lfo.stop(start + duration + 0.02);
  }

  private playGoalHornAndCrowd(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;

    // Stadium horn triad
    const chord = [220, 277.18, 329.63];
    for (const freq of chord) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();

      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(1100, now);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.085, now + 0.04);
      gain.gain.setValueAtTime(0.075, now + 0.55);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 1.05);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 1.08);
    }

    // Crowd roar swell
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(680, now);
      filter.Q.setValueAtTime(0.7, now);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.18, now + 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 1.45);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
      src.stop(now + 1.48);
    }
  }

  private playWildcardChime(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.065);
      gain.gain.setValueAtTime(0.001, now + idx * 0.065);
      gain.gain.linearRampToValueAtTime(0.15, now + idx * 0.065 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.065 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.065);
      osc.stop(now + idx * 0.065 + 0.3);
    });
  }

  /** Shimmering rising harp sweep into a bright chord for the secret stadium. */
  private playMysticFanfare(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime + 0.35;
    // D minor add9 arpeggio climbing three octaves.
    const sweep = [293.66, 349.23, 440, 659.25, 587.33, 698.46, 880, 1318.5, 1174.7, 1396.9, 1760, 2637];
    sweep.forEach((f, idx) => {
      const t = now + idx * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.09, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.9);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.95);
    });
    // Sustained bright chord swelling in underneath.
    const chordAt = now + sweep.length * 0.055;
    for (const f of [587.33, 698.46, 880, 1174.7]) {
      for (const detune of [-7, 7]) {
        const osc = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(f, chordAt);
        osc.detune.setValueAtTime(detune, chordAt);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(2600, chordAt);
        gain.gain.setValueAtTime(0.001, chordAt);
        gain.gain.linearRampToValueAtTime(0.026, chordAt + 0.25);
        gain.gain.exponentialRampToValueAtTime(0.001, chordAt + 2.2);
        osc.connect(filter);
        filter.connect(gain);
        gain.connect(ctx.destination);
        osc.start(chordAt);
        osc.stop(chordAt + 2.3);
      }
    }
  }

  private playWildcardPickup(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(2200, now);
      osc.frequency.setValueAtTime(f, now + idx * 0.045);
      gain.gain.setValueAtTime(0.001, now + idx * 0.045);
      gain.gain.linearRampToValueAtTime(0.12, now + idx * 0.045 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.045 + 0.48);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.045);
      osc.stop(now + idx * 0.045 + 0.5);
    });
  }

  private playShieldPush(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(360, now);
    osc.frequency.exponentialRampToValueAtTime(75, now + 0.22);
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  private playThemeShiftRumble(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(68, now);
    osc.frequency.exponentialRampToValueAtTime(32, now + 0.85);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.32, now + 0.25);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.98);

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(340, now);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.001, now);
      nGain.gain.linearRampToValueAtTime(0.24, now + 0.35);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 1.0);
      src.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      src.start(now);
      src.stop(now + 1.02);
    }
  }

  private playWeatherStart(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [293.66, 349.23, 440, 587.33];
    notes.forEach((f, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, now + idx * 0.055);
      gain.gain.setValueAtTime(0.001, now + idx * 0.055);
      gain.gain.linearRampToValueAtTime(0.16, now + idx * 0.055 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.055 + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.055);
      osc.stop(now + idx * 0.055 + 0.48);
    });
  }

  private playFireballImpact(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.3);
    gain.gain.setValueAtTime(0.28, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.36);

    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(620, now);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.24, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      src.connect(filter);
      filter.connect(nGain);
      nGain.connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.3);
    }
  }

  private playLavaBurn(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(2200, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.28);
    }
    this.playShieldPush();
  }

  private playWaterSplash(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;

    // Splash burst noise sweep
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1400, now);
      filter.frequency.exponentialRampToValueAtTime(480, now + 0.35);
      filter.Q.setValueAtTime(1.1, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.28, now + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.42);
    }

    // Plop / bubble droplets
    const plops = [
      { delay: 0, f0: 420, f1: 180 },
      { delay: 0.06, f0: 680, f1: 960 },
      { delay: 0.13, f0: 540, f1: 820 },
    ];
    for (const p of plops) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.f0, now + p.delay);
      osc.frequency.exponentialRampToValueAtTime(p.f1, now + p.delay + 0.09);
      gain.gain.setValueAtTime(0.14, now + p.delay);
      gain.gain.exponentialRampToValueAtTime(0.001, now + p.delay + 0.11);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + p.delay);
      osc.stop(now + p.delay + 0.12);
    }
  }

  private playBallBurn(): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;

    // Fiery incineration fwoosh + high sizzle
    if (this.noiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(900, now);
      filter.frequency.exponentialRampToValueAtTime(2800, now + 0.25);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.28, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(now);
      src.stop(now + 0.38);
    }

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.28);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.32);
  }
}
