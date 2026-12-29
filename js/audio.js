// Synthesized Web Audio SFX (zero external assets), haptics, and Screen Wake Lock

const PREFS_KEY = 'mahjong_compass_prefs_v1';

class SoundAndDeviceController {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.wakeLockEnabled = true;
    this.wakeLockSentinel = null;
    this.wakeLockSupported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
    this.loadPrefs();
  }

  loadPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (typeof parsed.muted === 'boolean') this.muted = parsed.muted;
        if (typeof parsed.wakeLockEnabled === 'boolean') this.wakeLockEnabled = parsed.wakeLockEnabled;
      }
    } catch {
      // Ignore storage errors
    }
  }

  savePrefs() {
    try {
      localStorage.setItem(
        PREFS_KEY,
        JSON.stringify({ muted: this.muted, wakeLockEnabled: this.wakeLockEnabled })
      );
    } catch {
      // Ignore storage errors
    }
  }

  ensureAudioContext() {
    if (this.muted) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  vibrate(pattern) {
    try {
      if (navigator.vibrate) navigator.vibrate(pattern);
    } catch {
      // Ignore unsupported vibrate
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    this.savePrefs();
    if (!this.muted) this.playTap();
    return this.muted;
  }

  playTap() {
    this.vibrate(12);
    const ctx = this.ensureAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(680, now);
    osc.frequency.exponentialRampToValueAtTime(220, now + 0.04);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  /** Crisp Riichi stick clack + warm harmonic chime */
  playRiichi() {
    this.vibrate([25, 30, 45]);
    const ctx = this.ensureAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Tactile acrylic stick click
    const clickOsc = ctx.createOscillator();
    const clickGain = ctx.createGain();
    clickOsc.type = 'square';
    clickOsc.frequency.setValueAtTime(1600, now);
    clickOsc.frequency.exponentialRampToValueAtTime(320, now + 0.035);
    clickGain.gain.setValueAtTime(0.11, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
    clickOsc.connect(clickGain).connect(ctx.destination);
    clickOsc.start(now);
    clickOsc.stop(now + 0.045);

    // Subtle two-note tension chime (E5 -> B5)
    [659.25, 987.77].forEach((freq, idx) => {
      const t = now + 0.03 + idx * 0.075;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.13, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.4);
    });
  }

  /** Ceramic mahjong dice clatter bursts */
  playDiceRoll() {
    this.vibrate([15, 35, 18, 45, 22, 55, 30]);
    const ctx = this.ensureAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const hitTimes = [0, 0.065, 0.14, 0.22, 0.31, 0.42, 0.55];
    hitTimes.forEach((offset, idx) => {
      const t = now + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const baseFreq = 920 + ((idx * 173) % 420);
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(baseFreq, t);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.42, t + 0.032);
      const amp = Math.max(0.04, 0.12 - idx * 0.01);
      gain.gain.setValueAtTime(amp, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.038);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.042);
    });
  }

  /** Rising victory chord for Ron / Tsumo */
  playWin(isBigHand = false) {
    this.vibrate(isBigHand ? [40, 35, 40, 35, 80] : [30, 30, 55]);
    const ctx = this.ensureAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = isBigHand
      ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
      : [523.25, 659.25, 783.99];

    notes.forEach((freq, idx) => {
      const t = now + idx * 0.07;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.13, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.48);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.5);
    });
  }

  /** Calm two-tone cadence for Ryuukyoku / Draw */
  playDraw() {
    this.vibrate([25, 40, 25]);
    const ctx = this.ensureAudioContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [440, 392].forEach((freq, idx) => {
      const t = now + idx * 0.12;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.1, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.38);
    });
  }

  /** Screen Wake Lock lifecycle */
  async requestWakeLock() {
    if (!this.wakeLockSupported || !this.wakeLockEnabled) return false;
    try {
      if (this.wakeLockSentinel && !this.wakeLockSentinel.released) return true;
      this.wakeLockSentinel = await navigator.wakeLock.request('screen');
      this.wakeLockSentinel.addEventListener('release', () => {
        if (this.onWakeLockChange) this.onWakeLockChange(false);
      });
      if (this.onWakeLockChange) this.onWakeLockChange(true);
      return true;
    } catch {
      if (this.onWakeLockChange) this.onWakeLockChange(false);
      return false;
    }
  }

  async releaseWakeLock() {
    try {
      if (this.wakeLockSentinel) {
        await this.wakeLockSentinel.release();
        this.wakeLockSentinel = null;
      }
    } catch {
      // Ignore release errors
    }
    if (this.onWakeLockChange) this.onWakeLockChange(false);
  }

  async toggleWakeLock() {
    this.wakeLockEnabled = !this.wakeLockEnabled;
    this.savePrefs();
    if (this.wakeLockEnabled) {
      await this.requestWakeLock();
    } else {
      await this.releaseWakeLock();
    }
    return this.isWakeLockActive();
  }

  isWakeLockActive() {
    return Boolean(this.wakeLockSentinel && !this.wakeLockSentinel.released);
  }
}

export const device = new SoundAndDeviceController();
