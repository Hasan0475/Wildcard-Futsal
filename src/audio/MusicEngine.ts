import type { BaseStadiumTheme, StadiumTheme } from '../sim/types.ts';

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

const TRACKS: Record<BaseStadiumTheme, TrackSpec> = {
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

    if (this.theme === 'mystic') {
      this.scheduleMystic();
      return;
    }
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

  // ---------------------------------------------------------------------------
  // Mystic Realm score: a 4-bar epic in D minor (Dm – Bb – F – C) with lush
  // detuned pads, a delayed bell arpeggio, a brass-like hook every other pass,
  // taiko-style drums and a cymbal swell at the top of each phrase.
  // ---------------------------------------------------------------------------

  private mysticLoop = 0;
  private mysticDelayIn: GainNode | null = null;
  private mysticDelay: DelayNode | null = null;

  private mysticEcho(stepDur: number): GainNode {
    const ctx = this.ctx!;
    if (!this.mysticDelayIn) {
      const input = ctx.createGain();
      const delay = ctx.createDelay(2);
      const feedback = ctx.createGain();
      const tone = ctx.createBiquadFilter();
      const wet = ctx.createGain();
      tone.type = 'lowpass';
      tone.frequency.value = 3200;
      feedback.gain.value = 0.42;
      wet.gain.value = 0.55;
      input.connect(delay);
      delay.connect(tone);
      tone.connect(feedback);
      feedback.connect(delay);
      tone.connect(wet);
      wet.connect(this.masterGain!);
      this.mysticDelayIn = input;
      this.mysticDelay = delay;
    }
    // Dotted-eighth echo locked to the tempo.
    this.mysticDelay!.delayTime.value = stepDur * 3;
    return this.mysticDelayIn;
  }

  private voice(
    type: OscillatorType,
    midi: number,
    time: number,
    dur: number,
    peak: number,
    attack: number,
    filterHz: number,
    dest: AudioNode,
    detuneCents = 0,
  ): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(midiToHz(midi), time);
    osc.detune.setValueAtTime(detuneCents, time);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterHz, time);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(peak, time + attack);
    gain.gain.setValueAtTime(peak, time + Math.max(attack, dur * 0.6));
    gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    osc.start(time);
    osc.stop(time + dur + 0.05);
  }

  private noiseHit(time: number, dur: number, peak: number, type: BiquadFilterType, hz: number, swell = false): void {
    if (!this.noiseBuffer) return;
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(hz, time);
    const gain = ctx.createGain();
    if (swell) {
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.exponentialRampToValueAtTime(peak, time + dur * 0.85);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    } else {
      gain.gain.setValueAtTime(peak, time);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + dur);
    }
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain!);
    src.start(time);
    src.stop(time + dur + 0.02);
  }

  private drumBoom(time: number, from: number, to: number, peak: number, len: number): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(from, time);
    osc.frequency.exponentialRampToValueAtTime(to, time + len * 0.7);
    gain.gain.setValueAtTime(peak, time);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + len);
    osc.connect(gain);
    gain.connect(this.masterGain!);
    osc.start(time);
    osc.stop(time + len + 0.02);
  }

  private scheduleMystic(): void {
    const ctx = this.ctx!;
    const stepDur = 60 / 92 / 4;
    if (this.nextNoteTime < ctx.currentTime - 0.25) {
      this.nextNoteTime = ctx.currentTime + 0.04;
    }
    while (this.nextNoteTime < ctx.currentTime + 0.14) {
      this.scheduleMysticStep(this.stepIndex % 64, this.nextNoteTime, stepDur);
      this.nextNoteTime += stepDur;
      this.stepIndex = (this.stepIndex + 1) % 64;
      if (this.stepIndex === 0) this.mysticLoop += 1;
    }
  }

  private scheduleMysticStep(step: number, time: number, stepDur: number): void {
    const out = this.masterGain!;
    const echo = this.mysticEcho(stepDur);
    const bar = Math.floor(step / 16);
    const s = step % 16;
    // Dm, Bb, F, C — pad voicings, bass roots and arpeggio tones.
    const pads = [
      [62, 65, 69, 74],
      [58, 62, 65, 70],
      [60, 65, 69, 72],
      [60, 64, 67, 72],
    ] as const;
    const roots = [38, 34, 41, 36] as const;
    const pad = pads[bar]!;
    const root = roots[bar]!;

    // Pads: slow-swelling detuned saws, one chord per bar.
    if (s === 0) {
      for (const note of pad) {
        this.voice('sawtooth', note, time, stepDur * 16.5, 0.022, stepDur * 5, 1500, out, -9);
        this.voice('sawtooth', note, time, stepDur * 16.5, 0.022, stepDur * 5, 1500, out, 9);
      }
      // Deep sub root under each chord.
      this.voice('sine', root, time, stepDur * 16, 0.16, 0.08, 400, out);
    }

    // Pulsing octave bass on 8ths.
    if (s % 2 === 0) {
      const note = s % 4 === 0 ? root + 12 : root + 24;
      this.voice('triangle', note, time, stepDur * 1.8, 0.12, 0.01, 700, out);
    }

    // Bell arpeggio through the echo, sparkling two octaves up.
    const arpOrder = [0, 1, 2, 3, 1, 2, 3, 2, 0, 2, 1, 3, 2, 3, 1, 2] as const;
    const arpNote = pad[arpOrder[s]!]! + 12;
    this.voice('sine', arpNote, time, stepDur * 2.4, 0.07, 0.004, 6000, out);
    this.voice('sine', arpNote, time, stepDur * 2.4, 0.05, 0.004, 6000, echo);
    if (s % 4 === 2) this.voice('triangle', arpNote + 12, time, stepDur * 1.5, 0.025, 0.004, 7000, echo);

    // Brass-like hook every other pass of the phrase.
    if (this.mysticLoop % 2 === 1) {
      const hook: ReadonlyArray<readonly [number, number, number]> = [
        [0, 74, 6], [6, 76, 2], [8, 77, 4], [12, 81, 4],
        [16, 82, 8], [24, 81, 4], [28, 77, 4],
        [32, 77, 6], [38, 79, 2], [40, 81, 4], [44, 84, 4],
        [48, 84, 6], [54, 83, 2], [56, 79, 8],
      ];
      for (const [at, note, len] of hook) {
        if (at !== step) continue;
        this.voice('sawtooth', note, time, stepDur * len, 0.05, 0.06, 2300, out, -6);
        this.voice('sawtooth', note, time, stepDur * len, 0.05, 0.06, 2300, out, 6);
        this.voice('square', note - 12, time, stepDur * len, 0.025, 0.06, 1400, echo);
      }
    }

    // Taiko-style drums: big boom, mid hits, a long snare, and a roll into each phrase.
    if (s === 0 || s === 6 || s === 10) this.drumBoom(time, s === 0 ? 110 : 90, 38, 0.42, 0.32);
    if (s === 8) {
      this.noiseHit(time, 0.38, 0.16, 'bandpass', 1300);
      this.drumBoom(time, 220, 120, 0.12, 0.12);
    }
    if (s % 2 === 1) this.noiseHit(time, 0.04, 0.035, 'highpass', 7000);
    if (bar === 3 && s >= 12) this.drumBoom(time, 160 - (s - 12) * 10, 70, 0.22 + (s - 12) * 0.05, 0.16);

    // Cymbal swell into the top of the phrase, then a crash on the downbeat.
    if (step === 48) this.noiseHit(time, stepDur * 16, 0.12, 'highpass', 4500, true);
    if (step === 0) this.noiseHit(time, 1.6, 0.13, 'highpass', 3800);

    // Occasional shooting-star chime high above everything.
    if (s === 15 && (bar === 1 || bar === 3)) this.voice('sine', 96 + (bar === 1 ? 2 : 4), time, 1.2, 0.03, 0.005, 9000, echo);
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
