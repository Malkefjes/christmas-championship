import type { SoundCueType } from '../../shared/types';

/**
 * Pure Web Audio API studio game-show sound synthesizer.
 * Zero external MP3 dependencies -> instant, reliable, and punchy on any laptop/TV.
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  private enabled = true;

  unlock(): boolean {
    if (typeof window === 'undefined') return false;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return false;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx.state === 'running';
  }

  isUnlocked(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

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
    [523.25, 659.25, 783.99].forEach((f, i) => {
      this.tone(f, t + i * 0.065, 0.24, 'triangle', 0.12);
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
    // Crisp chord swell
    [392.0, 493.88, 587.33, 783.99].forEach((f) => {
      this.tone(f, t, 0.55, 'triangle', 0.09);
    });
    this.tone(987.77, t + 0.12, 0.5, 'sine', 0.08);
  }

  private playRevealDrama(): void {
    const t = this.ctx!.currentTime;
    // Quick drumroll build -> brassy gold reveal chord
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
    // Celebratory championship fanfare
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
    // Final shimmer chord
    [523.25, 659.25, 783.99, 1046.5].forEach((f) => {
      this.tone(f, t + 1.42, 1.1, 'sine', 0.08);
    });
  }
}

export const soundEngine = new SoundEngine();
