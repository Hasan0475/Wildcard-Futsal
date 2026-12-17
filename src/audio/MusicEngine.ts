import type { StadiumTheme } from '../sim/types.ts';

interface TrackSpec {
  bpm: number;
  bassWave: OscillatorType;
  leadWave: OscillatorType;
  leadFilterHz: number;
  /** 16-step MIDI notes (0 = rest) */
  bass: readonly number[];
  lead: readonly number[];
  /** 16-step drum pattern: 1 = kick, 2 = snare/clap, 3 = tom/hat */
  drums: readonly number[];
}

function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const TRACKS: Record<StadiumTheme, TrackSpec> = {
  // Tropical upbeat FIFA Street / marimba groove (C major / A minor)
  grass_jungle: {
    bpm: 124,
    bassWave: 'triangle',
    leadWave: 'sine',
    leadFilterHz: 2400,
    bass: [48, 0, 48, 55, 57, 0, 55, 0, 53, 0, 53, 55, 48, 0, 55, 52],
    lead: [72, 76, 0, 79, 81, 0, 79, 76, 77, 0, 76, 72, 74, 79, 0, 76],
    drums: [1, 3, 2, 3, 1, 1, 2, 3, 1, 3, 2, 3, 1, 3, 2, 2],
  },
  // Driving intense volcanic synth-rock in D Phrygian
  fire_volcano: {
    bpm: 140,
    bassWave: 'sawtooth',
    leadWave: 'sawtooth',
    leadFilterHz: 1550,
    bass: [38, 38, 39, 38, 41, 0, 39, 38, 38, 38, 45, 43, 41, 39, 38, 0],
    lead: [62, 0, 63, 62, 69, 0, 67, 65, 62, 63, 65, 0, 69, 70, 69, 65],
    drums: [1, 3, 1, 2, 1, 3, 1, 2, 1, 1, 3, 2, 1, 3, 2, 2],
  },
  // Shimmering crystalline glacial synthwave (A minor / F / C / G)
  ice_water: {
    bpm: 112,
    bassWave: 'sine',
    leadWave: 'triangle',
    leadFilterHz: 3200,
    bass: [45, 0, 0, 45, 41, 0, 0, 41, 48, 0, 0, 48, 43, 0, 43, 0],
    lead: [76, 81, 84, 88, 77, 81, 84, 86, 72, 76, 79, 84, 74, 79, 83, 86],
    drums: [1, 0, 3, 0, 2, 0, 3, 3, 1, 0, 3, 0, 2, 3, 3, 0],
  },
  // Rhythmic desert canyon stomp in E Hijaz
  earth_ground: {
    bpm: 118,
    bassWave: 'triangle',
    leadWave: 'sawtooth',
    leadFilterHz: 1400,
    bass: [40, 0, 40, 41, 40, 0, 47, 45, 40, 0, 41, 44, 45, 44, 41, 40],
    lead: [64, 65, 68, 0, 69, 68, 65, 64, 68, 69, 71, 69, 68, 0, 65, 64],
    drums: [1, 3, 3, 1, 2, 3, 1, 3, 1, 3, 2, 1, 3, 2, 3, 1],
  },
  // Bright euphoric sky-cloud arcade anthem (F major / G / Em / Am)
  sky_cloud: {
    bpm: 128,
    bassWave: 'triangle',
    leadWave: 'square',
    leadFilterHz: 2100,
    bass: [41, 0, 53, 0, 43, 0, 55, 0, 40, 0, 52, 0, 45, 0, 57, 55],
    lead: [77, 81, 84, 88, 79, 83, 86, 88, 76, 79, 83, 86, 81, 84, 88, 91],
    drums: [1, 3, 2, 3, 1, 3, 2, 3, 1, 3, 2, 3, 1, 1, 2, 3],
  },
};

/**
 * Zero-asset procedural Web Audio step-sequencer providing a distinct looping soundtrack
 * for each of the 5 stadium themes with clean theme-switching and pause ducking.
 */
export class MusicEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private theme: StadiumTheme = 'grass_jungle';
  private muted = false;
  private playing = false;
  private ducked = false;
  private stepIndex = 0;
  private nextNoteTime = 0;
  private timerId: number | null = null;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.targetVolume();
      this.masterGain.connect(this.ctx.destination);
      this.noiseBuffer = this.createNoise(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public start(theme: StadiumTheme): void {
    this.unlock();
    this.theme = theme;
    if (!this.ctx) return;
    if (!this.playing) {
      this.playing = true;
      this.stepIndex = 0;
      this.nextNoteTime = this.ctx.currentTime + 0.06;
      this.timerId = window.setInterval(() => this.scheduler(), 40);
    }
    this.updateGain();
  }

  public setTheme(theme: StadiumTheme): void {
    if (this.theme === theme) return;
    this.theme = theme;
    this.stepIndex = 0;
    // Brief smooth dip and swell on theme switch
    if (this.ctx && this.masterGain && !this.muted) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(0.01, now + 0.12);
      this.masterGain.gain.linearRampToValueAtTime(
        this.targetVolume(),
        now + 0.45,
      );
    }
  }

  public setDucked(ducked: boolean): void {
    this.ducked = ducked;
    this.updateGain();
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    this.updateGain();
    return this.muted;
  }

  public dispose(): void {
    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    this.playing = false;
  }

  private targetVolume(): number {
    if (this.muted) return 0.0001;
    return this.ducked ? 0.09 : 0.24;
  }

  private updateGain(): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setTargetAtTime(this.targetVolume(), now, 0.08);
  }

  private createNoise(ctx: AudioContext): AudioBuffer {
    const len = Math.floor(ctx.sampleRate * 0.25);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) ch[i] = Math.random() * 2 - 1;
    return buf;
  }

  private scheduler(): void {
    if (!this.playing || !this.ctx || !this.masterGain) return;
    if (this.ctx.state !== 'running') return;

    const track = TRACKS[this.theme];
    const stepDur = 60 / track.bpm / 4; // 16th-note step

    // Catch up cleanly if tab was backgrounded
    if (this.nextNoteTime < this.ctx.currentTime - 0.25) {
      this.nextNoteTime = this.ctx.currentTime + 0.04;
    }

    while (this.nextNoteTime < this.ctx.currentTime + 0.14) {
      this.scheduleStep(this.stepIndex, this.nextNoteTime, stepDur, track);
      this.nextNoteTime += stepDur;
      this.stepIndex = (this.stepIndex + 1) % 16;
    }
  }

  private scheduleStep(
    step: number,
    time: number,
    stepDur: number,
    track: TrackSpec,
  ): void {
    const ctx = this.ctx!;
    const out = this.masterGain!;

    // 1) Bass voice
    const bassNote = track.bass[step] ?? 0;
    if (bassNote > 0) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = track.bassWave;
      osc.frequency.setValueAtTime(midiToHz(bassNote), time);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(
        this.theme === 'fire_volcano' ? 680 : 480,
        time,
      );

      gain.gain.setValueAtTime(0.001, time);
      gain.gain.linearRampToValueAtTime(0.28, time + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, time + stepDur * 1.45);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(out);
      osc.start(time);
      osc.stop(time + stepDur * 1.5);
    }

    // 2) Lead / arpeggio melody voice
    const leadNote = track.lead[step] ?? 0;
    if (leadNote > 0) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = track.leadWave;
      osc.frequency.setValueAtTime(midiToHz(leadNote), time);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(track.leadFilterHz, time);

      const amp = this.theme === 'ice_water' ? 0.12 : 0.15;
      gain.gain.setValueAtTime(0.001, time);
      gain.gain.linearRampToValueAtTime(amp, time + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, time + stepDur * 1.25);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(out);
      osc.start(time);
      osc.stop(time + stepDur * 1.3);
    }

    // 3) Percussion voice
    const drum = track.drums[step] ?? 0;
    if (drum === 1) {
      // Kick
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(125, time);
      osc.frequency.exponentialRampToValueAtTime(42, time + 0.09);
      gain.gain.setValueAtTime(0.36, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.11);
      osc.connect(gain);
      gain.connect(out);
      osc.start(time);
      osc.stop(time + 0.12);
    } else if (drum === 2 && this.noiseBuffer) {
      // Snare / clap
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1600, time);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.16, time);
      gain.gain.exponentialRampToValueAtTime(0.001, time + 0.09);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(out);
      src.start(time);
      src.stop(time + 0.1);
    } else if (drum === 3 && this.noiseBuffer) {
      // Hi-hat / shaker (or tribal tom for earth_ground)
      if (this.theme === 'earth_ground') {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(165, time);
        osc.frequency.exponentialRampToValueAtTime(92, time + 0.07);
        gain.gain.setValueAtTime(0.18, time);
        gain.gain.exponentialRampToValueAtTime(0.001, time + 0.08);
        osc.connect(gain);
        gain.connect(out);
        osc.start(time);
        osc.stop(time + 0.09);
      } else {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const filter = ctx.createBiquadFilter();
        filter.type = 'highpass';
        filter.frequency.setValueAtTime(5500, time);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.07, time);
        gain.gain.exponentialRampToValueAtTime(0.001, time + 0.04);
        src.connect(filter);
        filter.connect(gain);
        gain.connect(out);
        src.start(time);
        src.stop(time + 0.045);
      }
    }
  }
}
