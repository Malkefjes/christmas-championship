import type { SoundCueType } from '../../shared/types';

// MIDI note -> frequency helper
function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * 8-bar (64 eighth-note steps) cozy 16-bit SNES holiday chiptune loop
 * Inspired by classic Nintendo winter/character-select themes (C Major, 124 BPM)
 */
const SNES_LEAD_STEPS: Array<number | null> = [
  // Bar 1 (Cmaj7)
  76, null, 79, null, 83, 79, 76, null,
  // Bar 2 (Am7)
  72, null, 76, null, 79, null, 76, 74,
  // Bar 3 (Dm7)
  74, null, 77, null, 81, 77, 74, null,
  // Bar 4 (G7)
  79, null, 77, 76, 74, null, 71, null,
  // Bar 5 (Em7)
  76, null, 79, null, 83, null, 86, 83,
  // Bar 6 (Am7)
  84, null, 81, 79, 76, null, 72, null,
  // Bar 7 (Dm7 -> Fmaj7)
  74, 76, 77, null, 81, null, 84, 81,
  // Bar 8 (G7 turnaround)
  79, null, 83, null, 81, 79, 74, null,
];

const SNES_ARP_CHORDS: number[][] = [
  [60, 64, 67, 71], // Bar 1: Cmaj7
  [57, 60, 64, 67], // Bar 2: Am7
  [62, 65, 69, 72], // Bar 3: Dm7
  [55, 59, 62, 65], // Bar 4: G7
  [64, 67, 71, 74], // Bar 5: Em7
  [57, 60, 64, 67], // Bar 6: Am7
  [62, 65, 69, 72], // Bar 7: Dm7
  [55, 59, 62, 65], // Bar 8: G7
];

const SNES_BASS_STEPS: Array<number | null> = [
  // Bar 1: C
  48, null, 55, null, 48, null, 55, 52,
  // Bar 2: A
  45, null, 52, null, 45, null, 52, 48,
  // Bar 3: D
  50, null, 57, null, 50, null, 57, 53,
  // Bar 4: G
  43, null, 50, null, 43, 47, 50, null,
  // Bar 5: E
  52, null, 59, null, 52, null, 59, 55,
  // Bar 6: A
  45, null, 52, null, 45, null, 52, 48,
  // Bar 7: D -> F
  50, null, 57, null, 53, null, 60, null,
  // Bar 8: G turnaround
  43, null, 50, null, 55, null, 50, null,
];

/**
 * Pure Web Audio API studio game-show soundboard + 16-bit SNES Lobby Music Sequencer.
 * Zero external MP3 dependencies -> instant, crisp, and reliable on every TV browser.
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private enabled = true;
  private noiseBuffer: AudioBuffer | null = null;

  // SNES Lobby BGM state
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
    master.gain.linearRampToValueAtTime(0.42, now + 0.6);

    // Warm SNES SPC700-style low-pass filter so chiptune sounds lush, never harsh
    const lpf = this.ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(4200, now);

    master.connect(lpf);
    lpf.connect(this.ctx.destination);
    this.bgmMasterGain = master;

    this.bgmStepIndex = 0;
    this.bgmNextStepTime = now + 0.08;

    const stepDurationSec = 60 / 124 / 2; // 124 BPM, eighth notes

    this.bgmSchedulerId = setInterval(() => {
      if (!this.ctx || !this.bgmMasterGain || !this.enabled || !this.bgmWantPlaying) return;
      while (this.bgmNextStepTime < this.ctx.currentTime + 0.18) {
        this.scheduleSnesStep(this.bgmStepIndex, this.bgmNextStepTime, stepDurationSec);
        this.bgmNextStepTime += stepDurationSec;
        this.bgmStepIndex = (this.bgmStepIndex + 1) % 64;
      }
    }, 45);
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
        gainNode.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
        setTimeout(() => {
          try {
            gainNode.disconnect();
          } catch {
            // ignore
          }
        }, 420);
      } catch {
        // ignore
      }
    }
  }

  private scheduleSnesStep(step: number, time: number, stepDur: number): void {
    if (!this.ctx || !this.bgmMasterGain) return;
    const dest = this.bgmMasterGain;

    // 1. SNES Lead Voice (Warm filtered square + subtle vibrato)
    const leadMidi = SNES_LEAD_STEPS[step];
    if (leadMidi !== null) {
      const nextIsRest = SNES_LEAD_STEPS[(step + 1) % 64] === null;
      const dur = nextIsRest ? stepDur * 1.75 : stepDur * 0.88;
      this.bgmVoice(midiToFreq(leadMidi), time, dur, 'square', 0.13, dest, 1900);
      // Soft octave sparkle overlay for festive music-box sheen
      this.bgmVoice(midiToFreq(leadMidi + 12), time, dur * 0.55, 'sine', 0.035, dest);
    }

    // 2. Twinkling Holiday Arpeggio Chords (Triangle bells)
    const bar = Math.floor(step / 8);
    const chord = SNES_ARP_CHORDS[bar % SNES_ARP_CHORDS.length];
    const arpMidi = chord[step % chord.length];
    this.bgmVoice(midiToFreq(arpMidi), time, stepDur * 0.72, 'triangle', 0.085, dest);

    // 3. Bouncy SNES Bassline (Punchy triangle)
    const bassMidi = SNES_BASS_STEPS[step];
    if (bassMidi !== null) {
      this.bgmVoice(midiToFreq(bassMidi), time, stepDur * 1.15, 'triangle', 0.24, dest, 750);
    }

    // 4. Lo-Fi 16-bit Percussion + Sleigh Shaker
    const beatPos = step % 8;
    if (beatPos === 0 || beatPos === 4) {
      // Soft retro kick thump
      this.bgmKick(time, dest);
    }
    if (beatPos === 2 || beatPos === 6) {
      // Crisp SNES snare / sleigh clap
      this.bgmNoiseHit(time, 0.065, 2200, 0.055, dest);
    } else if (beatPos % 2 === 1) {
      // Subtle off-beat sleigh-bell hi-hat
      this.bgmNoiseHit(time, 0.03, 6200, 0.03, dest);
    }
  }

  private bgmVoice(
    freq: number,
    startTime: number,
    duration: number,
    type: OscillatorType,
    peakGain: number,
    dest: AudioNode,
    lowpassHz?: number
  ): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(peakGain * 0.65, startTime + duration * 0.55);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    if (lowpassHz) {
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(lowpassHz, startTime);
      osc.connect(filter);
      filter.connect(gain);
    } else {
      osc.connect(gain);
    }

    gain.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  private bgmKick(startTime: number, dest: AudioNode): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, startTime);
    osc.frequency.exponentialRampToValueAtTime(48, startTime + 0.09);

    gain.gain.setValueAtTime(0.22, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.11);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + 0.12);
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
    filter.Q.setValueAtTime(1.4, startTime);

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
    // Retro SNES "1-UP / Player Ready!" sparkle chime
    [659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
      this.tone(f, t + i * 0.055, 0.22, 'triangle', 0.15);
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
