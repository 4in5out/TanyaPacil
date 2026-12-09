/**
 * PakChillAudio — Undertale-style talking voice blips + dual looping BGM
 * (separate tracks for the initial splash menu and the classroom).
 */
class PakChillAudio {
  constructor(customAssets = {}) {
    this.ctx = null;
    this.sfxEnabled = true;

    this.bgmTargetVolume = 0.28;
    this.currentTrack = 'menu';
    this.bgmEnabled = false;
    this.bgmUserMuted = false;
    this.bgmBlockedByAutoplay = false;
    this.bgmOpToken = 0;

    this.tracks = {
      menu: this._createTrack(customAssets.bgm_menu_audio || '', this.bgmTargetVolume),
      classroom: this._createTrack(
        customAssets.bgm_classroom_audio || customAssets.bgm_audio || '',
        this.bgmTargetVolume
      ),
    };

    this.customVoiceUrl = customAssets.voice_audio || '';
    this.voiceRawBytes = null;
    this.voiceBuffer = null;
    this.voiceDecoding = false;
    this.lastBlipTime = 0;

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

  _createTrack(url, targetVolume) {
    if (!url) {
      return { url: '', el: null, targetVolume, fadeRafId: null };
    }
    const el = new Audio(url);
    el.loop = true;
    el.preload = 'auto';
    el.volume = 0;
    return { url, el, targetVolume, fadeRafId: null };
  }

  _cancelFade(track) {
    if (track && track.fadeRafId !== null) {
      cancelAnimationFrame(track.fadeRafId);
      track.fadeRafId = null;
    }
  }

  _fadeTrack(track, targetVol, durationMs, { easeIn = false, onDone = null } = {}) {
    if (!track || !track.el) {
      if (onDone) onDone();
      return;
    }
    this._cancelFade(track);

    const clampedTarget = Math.max(0, Math.min(1, targetVol));
    if (durationMs <= 0) {
      track.el.volume = clampedTarget;
      if (onDone) onDone();
      return;
    }

    const startVol = track.el.volume;
    const startTime = performance.now();

    const step = (now) => {
      const elapsed = now - startTime;
      const t = Math.max(0, Math.min(1, elapsed / durationMs));
      const eased = easeIn ? t * t : t;
      track.el.volume = Math.max(0, Math.min(1, startVol + (clampedTarget - startVol) * eased));

      if (t < 1) {
        track.fadeRafId = requestAnimationFrame(step);
      } else {
        track.fadeRafId = null;
        if (onDone) onDone();
      }
    };

    track.fadeRafId = requestAnimationFrame(step);
  }

  _stopTrackImmediately(track, resetTime = false) {
    if (!track || !track.el) return;
    this._cancelFade(track);
    track.el.pause();
    track.el.volume = 0;
    if (resetTime) {
      try {
        track.el.currentTime = 0;
      } catch {
        // Ignore seek error before metadata loads
      }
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

  getBgmStatus() {
    const activeTrack = this.tracks[this.currentTrack];
    return {
      track: this.currentTrack,
      hasTrack: Boolean(activeTrack && activeTrack.el),
      playing: this.bgmEnabled && !this.bgmUserMuted && !this.bgmBlockedByAutoplay,
      muted: this.bgmUserMuted,
      blocked: this.bgmBlockedByAutoplay,
    };
  }

  /**
   * Attempt to start looping BGM for the given track ('menu' or 'classroom').
   * Resolves true if playback started, false if muted, missing, or blocked by autoplay policy.
   */
  async tryStartBgm(trackName = this.currentTrack, fadeMs = 350) {
    this.currentTrack = trackName;
    const token = ++this.bgmOpToken;

    if (this.bgmUserMuted) {
      this.bgmEnabled = false;
      this.bgmBlockedByAutoplay = false;
      return false;
    }

    const track = this.tracks[trackName];
    if (!track || !track.el) {
      this.bgmEnabled = false;
      this.bgmBlockedByAutoplay = false;
      return false;
    }

    // Stop any other track that might be playing
    Object.entries(this.tracks).forEach(([name, other]) => {
      if (name !== trackName) {
        this._stopTrackImmediately(other, true);
      }
    });

    track.el.loop = true;
    if (track.el.paused) {
      track.el.volume = fadeMs > 0 ? 0 : track.targetVolume;
    }

    try {
      await track.el.play();
      if (token !== this.bgmOpToken || this.bgmUserMuted) {
        this._stopTrackImmediately(track, false);
        return false;
      }
      this.bgmEnabled = true;
      this.bgmBlockedByAutoplay = false;
      this._fadeTrack(track, track.targetVolume, fadeMs);
      return true;
    } catch {
      if (token === this.bgmOpToken) {
        this.bgmEnabled = false;
        this.bgmBlockedByAutoplay = true;
      }
      return false;
    }
  }

  /**
   * Smoothly transition from the current BGM track to `nextTrack` ('menu' -> 'classroom').
   * Invokes nextTrack.play() synchronously so it preserves user-gesture activation on click/Enter.
   */
  async switchBgm(nextTrack, fadeMs = 450) {
    const prevTrackName = this.currentTrack;
    this.currentTrack = nextTrack;
    const token = ++this.bgmOpToken;

    const prevTrack = this.tracks[prevTrackName];
    const targetTrack = this.tracks[nextTrack];

    if (this.bgmUserMuted) {
      Object.values(this.tracks).forEach((tr) => this._stopTrackImmediately(tr, true));
      this.bgmEnabled = false;
      this.bgmBlockedByAutoplay = false;
      return false;
    }

    // Fade out previous track cleanly
    if (prevTrack && prevTrackName !== nextTrack && prevTrack.el) {
      if (!prevTrack.el.paused) {
        const outMs = Math.max(150, Math.round(fadeMs * 0.75));
        this._fadeTrack(prevTrack, 0, outMs, {
          onDone: () => {
            prevTrack.el.pause();
            try {
              prevTrack.el.currentTime = 0;
            } catch {
              // Ignore seek error
            }
          },
        });
      } else {
        this._stopTrackImmediately(prevTrack, true);
      }
    }

    if (!targetTrack || !targetTrack.el) {
      this.bgmEnabled = false;
      this.bgmBlockedByAutoplay = false;
      return false;
    }

    this._cancelFade(targetTrack);
    targetTrack.el.loop = true;
    try {
      targetTrack.el.currentTime = 0;
    } catch {
      // Ignore seek error
    }
    targetTrack.el.volume = 0;

    try {
      await targetTrack.el.play();
      if (token !== this.bgmOpToken || this.bgmUserMuted) {
        this._stopTrackImmediately(targetTrack, true);
        return false;
      }
      this.bgmEnabled = true;
      this.bgmBlockedByAutoplay = false;
      this._fadeTrack(targetTrack, targetTrack.targetVolume, fadeMs + 150, { easeIn: true });
      return true;
    } catch {
      if (token === this.bgmOpToken) {
        this.bgmEnabled = false;
        this.bgmBlockedByAutoplay = true;
      }
      return false;
    }
  }

  /**
   * Toggle BGM on/off for the active track (or unlock if previously blocked by autoplay).
   */
  async toggleBgm() {
    const status = this.getBgmStatus();

    // If blocked by browser autoplay or currently muted/stopped -> turn ON
    if (status.blocked || status.muted || !status.playing) {
      this.bgmUserMuted = false;
      this.bgmBlockedByAutoplay = false;
      return this.tryStartBgm(this.currentTrack, 220);
    }

    // Currently playing -> user explicitly mutes
    this.bgmUserMuted = true;
    this.bgmEnabled = false;
    this.bgmBlockedByAutoplay = false;
    const token = ++this.bgmOpToken;
    const activeTrack = this.tracks[this.currentTrack];

    if (activeTrack && activeTrack.el && !activeTrack.el.paused) {
      this._fadeTrack(activeTrack, 0, 180, {
        onDone: () => {
          if (token === this.bgmOpToken || this.bgmUserMuted) {
            activeTrack.el.pause();
          }
        },
      });
    }
    return false;
  }
}

window.PakChillAudio = PakChillAudio;
