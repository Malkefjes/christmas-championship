import type { SoundCueType } from '../../shared/types';

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * 8-bar (64 eighth-note steps) cozy 16-bit SNES Winter Lounge theme
 * Key: F Major · Tempo: 96 BPM · Warm resonant synth bass + dreamy Rhodes/bell lead + SPC700 echo
 */
const SNES_BASS_STEPS: Array<number | null> = [
  // Bar 1: Fmaj7
  41, null, null, 48, 41, null, 43, null,
  // Bar 2: Em7 -> A7
  40, null, null, 47, 45, null, 43, null,
  // Bar 3: Dm7
  38, null, null, 45, 50, null, 48, null,
  // Bar 4: Cm7 -> F7
  36, null, null, 43, 41, null, 40, null,
  // Bar 5: Bbmaj7
  34, null, null, 41, 46, null, 45, null,
  // Bar 6: Am7 -> Dm7
  33, null, null, 40, 38, null, 45, null,
  // Bar 7: Gm7
  43, null, null, 38, 43, null, 45, null,
  // Bar 8: C9sus4 -> C7 turnaround
  36, null, null, 43, 46, null, 43, 40,
];

const SNES_PAD_CHORDS: number[][] = [
  [53, 57, 60, 64], // Bar 1: Fmaj7
  [52, 55, 59, 64], // Bar 2: Em7
  [50, 53, 57, 60], // Bar 3: Dm7
  [48, 53, 57, 62], // Bar 4: F6/C
  [46, 53, 57, 62], // Bar 5: Bbmaj7
  [45, 52, 55, 60], // Bar 6: Am7
  [43, 50, 53, 57], // Bar 7: Gm7
  [48, 53, 55, 58], // Bar 8: C9sus4
];

// Spacious, nostalgic SNES melody with room for the synth bass to breathe
const SNES_LEAD_STEPS: Array<{ midi: number; len: number } | null> = [
  // Bar 1 (Fmaj7)
  { midi: 72, len: 2 }, null, { midi: 76, len: 2 }, null, { midi: 77, len: 3 }, null, null, { midi: 76, len: 1 },
  // Bar 2 (Em7 -> A7)
  { midi: 74, len: 2 }, null, { midi: 72, len: 2 }, null, { midi: 69, len: 3 }, null, null, null,
  // Bar 3 (Dm7)
  { midi: 69, len: 2 }, null, { midi: 72, len: 2 }, null, { midi: 74, len: 3 }, null, null, { midi: 72, len: 1 },
  // Bar 4 (Cm7 -> F7)
  { midi: 70, len: 2 }, null, { midi: 69, len: 2 }, null, { midi: 65, len: 3 }, null, null, null,
  // Bar 5 (Bbmaj7)
  { midi: 74, len: 2 }, null, { midi: 77, len: 2 }, null, { midi: 81, len: 3 }, null, null, { midi: 79, len: 1 },
  // Bar 6 (Am7 -> Dm7)
  { midi: 77, len: 2 }, null, { midi: 76, len: 2 }, null, { midi: 72, len: 3 }, null, null, null,
  // Bar 7 (Gm7)
  { midi: 70, len: 2 }, null, { midi: 72, len: 2 }, null, { midi: 74, len: 2 }, null, { midi: 77, len: 2 }, null,
  // Bar 8 (C9sus4 -> C7)
  { midi: 76, len: 3 }, null, null, { midi: 74, len: 2 }, null, { midi: 72, len: 3 }, null, null,
];

/**
 * Pure Web Audio API studio game-show soundboard + Chill 16-bit SNES Lobby Music Sequencer.
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private enabled = true;
  private noiseBuffer: AudioBuffer | null = null;

  private bgmWantPlaying = false;
  private bgmMasterGain: GainNode | null = null;
  private bgmSchedulerId: ReturnType<typeof setInterval> | null = null;
  private bgmNextStepTime = 0;
  private bgmStepIndex = 0;

  unlock(): boolean {
    if (typeof window === 'undefined') return false;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx
        .resume()
        .then(() => {
          if (this.bgmWantPlaying && this.enabled) {
            this.ensureBgmRunning();
          }
        })
        .catch(() => {});
    }
    if (this.ctx.state === 'running' && this.bgmWantPlaying && this.enabled) {
      this.ensureBgmRunning();
    }
    return this.ctx.state === 'running';
  }

  isUnlocked(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.pauseBgmOutput();
    } else if (this.bgmWantPlaying && this.ctx?.state === 'running') {
      this.ensureBgmRunning();
    }
  }

  startLobbyMusic(): void {
    this.bgmWantPlaying = true;
    if (!this.enabled) return;
    if (this.ctx?.state === 'running') {
      this.ensureBgmRunning();
    }
  }

  stopLobbyMusic(): void {
    this.bgmWantPlaying = false;
    this.pauseBgmOutput();
  }

  private ensureBgmRunning(): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    if (this.bgmSchedulerId !== null) return;

    const now = this.ctx.currentTime;
    const master = this.ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.linearRampToValueAtTime(0.48, now + 0.8);

    // Warm SPC700-style master low-pass warmth
    const lpf = this.ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(3800, now);

    master.connect(lpf);
    lpf.connect(this.ctx.destination);
    this.bgmMasterGain = master;

    this.bgmStepIndex = 0;
    this.bgmNextStepTime = now + 0.1;

    // Chill 96 BPM eighth-note step (~0.3125s per step)
    const stepDurationSec = 60 / 96 / 2;

    this.bgmSchedulerId = setInterval(() => {
      if (!this.ctx || !this.bgmMasterGain || !this.enabled || !this.bgmWantPlaying) return;
      while (this.bgmNextStepTime < this.ctx.currentTime + 0.22) {
        this.scheduleSnesStep(this.bgmStepIndex, this.bgmNextStepTime, stepDurationSec);
        this.bgmNextStepTime += stepDurationSec;
        this.bgmStepIndex = (this.bgmStepIndex + 1) % 64;
      }
    }, 50);
  }

  private pauseBgmOutput(): void {
    if (this.bgmSchedulerId !== null) {
      clearInterval(this.bgmSchedulerId);
      this.bgmSchedulerId = null;
    }
    if (this.bgmMasterGain && this.ctx) {
      const gainNode = this.bgmMasterGain;
      this.bgmMasterGain = null;
      const now = this.ctx.currentTime;
      try {
        gainNode.gain.cancelScheduledValues(now);
        gainNode.gain.setValueAtTime(Math.max(gainNode.gain.value, 0.0001), now);
        gainNode.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
        setTimeout(() => {
          try {
            gainNode.disconnect();
          } catch {
            // ignore
          }
        }, 460);
      } catch {
        // ignore
      }
    }
  }

  private scheduleSnesStep(step: number, time: number, stepDur: number): void {
    if (!this.ctx || !this.bgmMasterGain) return;
    const dest = this.bgmMasterGain;
    const beatPos = step % 8;

    // 1. Signature Lush Resonant Synth Bass (Sawtooth + Sub-Triangle with plucky LPF sweep!)
    const bassMidi = SNES_BASS_STEPS[step];
    if (bassMidi !== null) {
      const nextStepIsRest = SNES_BASS_STEPS[(step + 1) % 64] === null;
      const dur = nextStepIsRest ? stepDur * 1.85 : stepDur * 0.95;
      this.scheduleSynthBass(midiToFreq(bassMidi), time, dur, dest);
    }

    // 2. Warm Sustained Rhodes/Pad Chords on beat 1 of each bar
    if (beatPos === 0) {
      const bar = Math.floor(step / 8);
      const chord = SNES_PAD_CHORDS[bar % SNES_PAD_CHORDS.length];
      chord.forEach((midi, idx) => {
        // Subtle strum stagger for lush retro electric piano feel
        this.scheduleWarmPadNote(midiToFreq(midi), time + idx * 0.018, stepDur * 7.6, dest);
      });
    }

    // 3. Dreamy SNES Bell/Flute Lead + subtle SPC700 Echo repeat
    const lead = SNES_LEAD_STEPS[step];
    if (lead !== null) {
      const freq = midiToFreq(lead.midi);
      const dur = stepDur * (lead.len * 0.9);
      this.scheduleLeadBell(freq, time, dur, 0.13, dest);
      // Classic SNES SPC700 delayed echo tap (3/4 beat later, softer)
      this.scheduleLeadBell(freq, time + stepDur * 1.5, dur * 0.75, 0.04, dest);
    }

    // 4. Chill Lo-Fi 16-bit Groove Percussion
    if (beatPos === 0 || beatPos === 5) {
      this.bgmKick(time, dest);
    }
    if (beatPos === 2 || beatPos === 6) {
      // Soft brushed retro snare
      this.bgmNoiseHit(time, 0.075, 1900, 0.042, dest);
    } else if (beatPos % 2 === 1) {
      // Whisper-soft sleigh shaker
      this.bgmNoiseHit(time, 0.028, 5600, 0.018, dest);
    }
  }

  /**
   * Warm 16-bit analog-style resonant synth bass:
   * - Rich sawtooth oscillator + clean triangle sub-layer
   * - Resonant low-pass filter envelope sweeping 980Hz -> 210Hz for juicy groove
   */
  private scheduleSynthBass(
    freq: number,
    startTime: number,
    duration: number,
    dest: AudioNode
  ): void {
    if (!this.ctx) return;

    const saw = this.ctx.createOscillator();
    const sub = this.ctx.createOscillator();
    saw.type = 'sawtooth';
    sub.type = 'triangle';
    saw.frequency.setValueAtTime(freq, startTime);
    sub.frequency.setValueAtTime(freq, startTime);

    const sawGain = this.ctx.createGain();
    const subGain = this.ctx.createGain();
    sawGain.gain.setValueAtTime(0.65, startTime);
    subGain.gain.setValueAtTime(0.55, startTime);

    // Resonant low-pass filter sweep ("bwow" synth bass pluck)
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.setValueAtTime(3.6, startTime);
    filter.frequency.setValueAtTime(980, startTime);
    filter.frequency.exponentialRampToValueAtTime(220, startTime + Math.min(0.24, duration * 0.7));

    const amp = this.ctx.createGain();
    amp.gain.setValueAtTime(0.0001, startTime);
    amp.gain.linearRampToValueAtTime(0.32, startTime + 0.014);
    amp.gain.exponentialRampToValueAtTime(0.22, startTime + duration * 0.55);
    amp.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    saw.connect(sawGain);
    sub.connect(subGain);
    sawGain.connect(filter);
    subGain.connect(filter);
    filter.connect(amp);
    amp.connect(dest);

    saw.start(startTime);
    sub.start(startTime);
    saw.stop(startTime + duration + 0.02);
    sub.stop(startTime + duration + 0.02);
  }

  private scheduleWarmPadNote(
    freq: number,
    startTime: number,
    duration: number,
    dest: AudioNode
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, startTime);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1350, startTime);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(0.055, startTime + 0.09);
    gain.gain.exponentialRampToValueAtTime(0.028, startTime + duration * 0.7);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(dest);

    osc.start(startTime);
    osc.stop(startTime + duration + 0.03);
  }

  private scheduleLeadBell(
    freq: number,
    startTime: number,
    duration: number,
    peakGain: number,
    dest: AudioNode
  ): void {
    if (!this.ctx) return;
    const body = this.ctx.createOscillator();
    const sparkle = this.ctx.createOscillator();
    body.type = 'triangle';
    sparkle.type = 'sine';
    body.frequency.setValueAtTime(freq, startTime);
    sparkle.frequency.setValueAtTime(freq * 2, startTime);

    const bodyGain = this.ctx.createGain();
    bodyGain.gain.setValueAtTime(0.0001, startTime);
    bodyGain.gain.linearRampToValueAtTime(peakGain, startTime + 0.018);
    bodyGain.gain.exponentialRampToValueAtTime(peakGain * 0.55, startTime + duration * 0.5);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    const sparkleGain = this.ctx.createGain();
    sparkleGain.gain.setValueAtTime(0.0001, startTime);
    sparkleGain.gain.linearRampToValueAtTime(peakGain * 0.28, startTime + 0.01);
    sparkleGain.gain.exponentialRampToValueAtTime(0.0001, startTime + Math.min(0.22, duration));

    body.connect(bodyGain);
    sparkle.connect(sparkleGain);
    bodyGain.connect(dest);
    sparkleGain.connect(dest);

    body.start(startTime);
    sparkle.start(startTime);
    body.stop(startTime + duration + 0.03);
    sparkle.stop(startTime + duration + 0.03);
  }

  private bgmKick(startTime: number, dest: AudioNode): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(125, startTime);
    osc.frequency.exponentialRampToValueAtTime(44, startTime + 0.11);

    gain.gain.setValueAtTime(0.24, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.13);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + 0.14);
  }

  private bgmNoiseHit(
    startTime: number,
    duration: number,
    bandpassHz: number,
    peakGain: number,
    dest: AudioNode
  ): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(bandpassHz, startTime);
    filter.Q.setValueAtTime(1.5, startTime);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(peakGain, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    src.start(startTime);
    src.stop(startTime + duration + 0.01);
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * 0.2);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  /* ===================== STUDIO SFX CUES ===================== */

  playCue(cue: SoundCueType): void {
    if (!this.enabled) return;
    if (!this.ctx) this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return;

    switch (cue) {
      case 'join':
        this.playJoin();
        break;
      case 'round_start':
        this.playRoundStart();
        break;
      case 'question_start':
        this.playQuestionStart();
        break;
      case 'lock_in':
        this.playLockIn();
        break;
      case 'bet_phase':
        this.playBetPhase();
        break;
      case 'reveal_good':
        this.playRevealGood();
        break;
      case 'reveal_drama':
        this.playRevealDrama();
        break;
      case 'leaderboard':
        this.playLeaderboard();
        break;
      case 'podium':
        this.playPodium();
        break;
    }
  }

  playTick(urgent = false): void {
    if (!this.enabled || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    this.tone(urgent ? 980 : 660, now, 0.05, 'triangle', urgent ? 0.14 : 0.07);
  }

  private tone(
    freq: number,
    startTime: number,
    duration: number,
    type: OscillatorType = 'sine',
    gainPeak = 0.15
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(gainPeak, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private playJoin(): void {
    const t = this.ctx!.currentTime;
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.tone(f, t + i * 0.06, 0.24, 'triangle', 0.15);
    });
  }

  private playRoundStart(): void {
    const t = this.ctx!.currentTime;
    const notes = [261.63, 329.63, 392.0, 523.25, 659.25];
    notes.forEach((f, i) => {
      this.tone(f, t + i * 0.075, 0.45, 'sawtooth', 0.06);
      this.tone(f * 2, t + i * 0.075, 0.35, 'triangle', 0.06);
    });
  }

  private playQuestionStart(): void {
    const t = this.ctx!.currentTime;
    this.tone(440, t, 0.14, 'triangle', 0.12);
    this.tone(587.33, t + 0.09, 0.26, 'triangle', 0.14);
  }

  private playLockIn(): void {
    const t = this.ctx!.currentTime;
    this.tone(880, t, 0.08, 'sine', 0.09);
    this.tone(1174.66, t + 0.04, 0.12, 'triangle', 0.07);
  }

  private playBetPhase(): void {
    const t = this.ctx!.currentTime;
    [587.33, 739.99, 880, 1174.66].forEach((f, i) => {
      this.tone(f, t + i * 0.06, 0.22, 'sine', 0.11);
    });
  }

  private playRevealGood(): void {
    const t = this.ctx!.currentTime;
    [392.0, 493.88, 587.33, 783.99].forEach((f) => {
      this.tone(f, t, 0.55, 'triangle', 0.09);
    });
    this.tone(987.77, t + 0.12, 0.5, 'sine', 0.08);
  }

  private playRevealDrama(): void {
    const t = this.ctx!.currentTime;
    for (let i = 0; i < 6; i++) {
      this.tone(160 + i * 28, t + i * 0.06, 0.06, 'triangle', 0.08);
    }
    const hit = t + 0.4;
    [261.63, 329.63, 392.0, 523.25, 659.25].forEach((f) => {
      this.tone(f, hit, 0.75, 'sawtooth', 0.055);
      this.tone(f, hit, 0.75, 'triangle', 0.09);
    });
  }

  private playLeaderboard(): void {
    const t = this.ctx!.currentTime;
    const seq = [392.0, 440.0, 523.25, 659.25];
    seq.forEach((f, i) => {
      this.tone(f, t + i * 0.08, 0.3, 'triangle', 0.11);
    });
  }

  private playPodium(): void {
    const t = this.ctx!.currentTime;
    const fanfare = [
      { f: 523.25, dt: 0, dur: 0.18 },
      { f: 523.25, dt: 0.18, dur: 0.18 },
      { f: 523.25, dt: 0.36, dur: 0.18 },
      { f: 659.25, dt: 0.54, dur: 0.45 },
      { f: 587.33, dt: 0.98, dur: 0.22 },
      { f: 659.25, dt: 1.2, dur: 0.22 },
      { f: 783.99, dt: 1.42, dur: 0.9 },
    ];
    for (const n of fanfare) {
      this.tone(n.f, t + n.dt, n.dur, 'triangle', 0.14);
      this.tone(n.f / 2, t + n.dt, n.dur, 'sawtooth', 0.05);
    }
    [523.25, 659.25, 783.99, 1046.5].forEach((f) => {
      this.tone(f, t + 1.42, 1.1, 'sine', 0.08);
    });
  }
}

export const soundEngine = new SoundEngine();
