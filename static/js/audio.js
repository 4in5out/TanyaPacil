/**
 * PakChillAudio — Undertale-style talking voice blips + looping chill classroom BGM.
 * Works 100% out-of-the-box via Web Audio API, and automatically upgrades to custom
 * static/assets/audio/bgm.* or voice_blip.* files if present.
 */
class PakChillAudio {
  constructor(customAssets = {}) {
    this.ctx = null;
    this.sfxEnabled = true;
    this.bgmEnabled = false;
    this.customBgmUrl = customAssets.bgm_audio || '';
    this.customVoiceUrl = customAssets.voice_audio || '';

    this.bgmAudioEl = null;
    this.voiceRawBytes = null;
    this.voiceBuffer = null;
    this.voiceDecoding = false;
    this.synthTimer = null;
    this.chordIndex = 0;
    this.lastBlipTime = 0;

    if (this.customBgmUrl) {
      this.bgmAudioEl = new Audio(this.customBgmUrl);
      this.bgmAudioEl.loop = true;
      this.bgmAudioEl.volume = 0.26;
    }

    // Pre-fetch custom talking SFX bytes right away so it's ready on first click
    if (this.customVoiceUrl) {
      fetch(this.customVoiceUrl)
        .then((r) => r.arrayBuffer())
        .then((buf) => {
          this.voiceRawBytes = buf;
          this._decodeVoiceBuffer();
        })
        .catch(() => {});
    }
  }

  _decodeVoiceBuffer() {
    if (!this.ctx || !this.voiceRawBytes || this.voiceBuffer || this.voiceDecoding) return;
    this.voiceDecoding = true;
    // Clone buffer in case decodeAudioData detaches it
    this.ctx
      .decodeAudioData(this.voiceRawBytes.slice(0))
      .then((decoded) => {
        this.voiceBuffer = decoded;
      })
      .catch(() => {})
      .finally(() => {
        this.voiceDecoding = false;
      });
  }

  _ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this._decodeVoiceBuffer();
  }

  /**
   * Undertale/Deltarune-style character dialogue blip for Pak Chill.
   * Uses custom static/assets/audio/voice_blip.* when provided, with Web Audio fallback.
   */
  playVoiceBlip(char = 'a') {
    if (!this.sfxEnabled) return;
    if (!char || /[\s.,!?;:\-–—()[\]{}'"`\n]/.test(char)) return;

    const nowMs = performance.now();
    const minInterval = this.voiceBuffer ? 115 : 65;
    if (nowMs - this.lastBlipTime < minInterval) return;
    this.lastBlipTime = nowMs;

    this._ensureContext();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;

    // Play custom voice_blip file with subtle natural pitch variation
    if (this.voiceBuffer) {
      const src = this.ctx.createBufferSource();
      const gain = this.ctx.createGain();
      src.buffer = this.voiceBuffer;
      src.playbackRate.value = 0.88 + Math.random() * 0.08;
      gain.gain.value = 0.85;
      src.connect(gain);
      gain.connect(this.ctx.destination);
      const sliceDuration = Math.min(this.voiceBuffer.duration, 0.26);
      src.start(now, 0, sliceDuration);
      return;
    }

    // Web Audio Undertale-inspired chill panda blip
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    // Base frequency around 195-240Hz (warm & chill, never harsh)
    const charOffset = (char.charCodeAt(0) % 7) * 6;
    const freq = 195 + charOffset + (Math.random() * 14 - 7);

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.92, now + 0.048);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(950, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.052);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(now);
    osc.stop(now + 0.056);
  }

  /**
   * Bright 2-note "Aha! / Found Answer" chime played during the one-shot found animation.
   */
  playFoundSfx() {
    if (!this.sfxEnabled) return;
    this._ensureContext();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const notes = [523.25, 783.99]; // C5 -> G5 crisp "ding!"
    notes.forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.085);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.085);
      gain.gain.linearRampToValueAtTime(0.14, now + idx * 0.085 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.085 + 0.28);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + idx * 0.085);
      osc.stop(now + idx * 0.085 + 0.3);
    });
  }

  /**
   * Subtle door-click + warm welcome chime when entering the classroom splash screen.
   */
  playDoorEnterSfx() {
    if (!this.sfxEnabled) return;
    this._ensureContext();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const notes = [329.63, 392.0, 523.25]; // Warm Cmaj welcome arpeggio
    notes.forEach((freq, i) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.07);
      gain.gain.setValueAtTime(0.0001, now + i * 0.07);
      gain.gain.linearRampToValueAtTime(0.09, now + i * 0.07 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.07 + 0.42);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + i * 0.07);
      osc.stop(now + i * 0.07 + 0.45);
    });
  }

  toggleSfx() {
    this.sfxEnabled = !this.sfxEnabled;
    if (this.sfxEnabled) {
      this._ensureContext();
      this.playVoiceBlip('o');
    }
    return this.sfxEnabled;
  }

  toggleBgm() {
    this.bgmEnabled = !this.bgmEnabled;
    if (this.bgmEnabled) {
      this._startBgm();
    } else {
      this._stopBgm();
    }
    return this.bgmEnabled;
  }

  _startBgm() {
    this._ensureContext();
    if (this.bgmAudioEl) {
      this.bgmAudioEl.play().catch(() => {});
      return;
    }
    if (this.synthTimer) return;

    // Cozy lo-fi major-7th classroom chord loop (Fmaj7 -> Em7 -> Dm7 -> Cmaj7)
    const chords = [
      [174.61, 220.0, 261.63, 329.63],
      [164.81, 196.0, 246.94, 293.66],
      [146.83, 174.61, 220.0, 261.63],
      [130.81, 164.81, 196.0, 246.94],
    ];

    const playChord = () => {
      if (!this.bgmEnabled || !this.ctx) return;
      const now = this.ctx.currentTime;
      const notes = chords[this.chordIndex % chords.length];
      this.chordIndex += 1;

      notes.forEach((freq, idx) => {
        const osc = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();

        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.06);

        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(700, now);

        gain.gain.setValueAtTime(0.0001, now + idx * 0.06);
        gain.gain.linearRampToValueAtTime(0.028, now + idx * 0.06 + 0.35);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 3.4);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);

        osc.start(now + idx * 0.06);
        osc.stop(now + 3.5);
      });
    };

    playChord();
    this.synthTimer = setInterval(playChord, 3400);
  }

  _stopBgm() {
    if (this.bgmAudioEl) {
      this.bgmAudioEl.pause();
    }
    if (this.synthTimer) {
      clearInterval(this.synthTimer);
      this.synthTimer = null;
    }
  }
}

window.PakChillAudio = PakChillAudio;
